/** Firebase wiring for production/staging. Only loaded when VITE_FIREBASE_API_KEY is configured. */
import { initializeApp, type FirebaseApp } from 'firebase/app';
import { GoogleAuthProvider, connectAuthEmulator, getAuth, onAuthStateChanged, signInWithPopup, signInWithRedirect, signOut, type Auth, type User } from 'firebase/auth';
import { connectFirestoreEmulator, doc, getDoc, initializeFirestore, type Firestore } from 'firebase/firestore';
import { connectFunctionsEmulator, getFunctions, httpsCallable, type Functions } from 'firebase/functions';
import type { Session, ServerApi } from './service';
import type { DispatchResult } from '../domain/notify';
import type { DocSyncResult } from '../domain/server';
import type { Member } from '../domain/types';
import type { QuoteVersion } from '../domain/quote';
import type { ReminderRunResult } from '../domain/server';

export const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY as string | undefined,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN as string | undefined,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID as string | undefined,
  appId: import.meta.env.VITE_FIREBASE_APP_ID as string | undefined,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET as string | undefined,
};

export interface FirebaseHandles { app: FirebaseApp; auth: Auth; db: Firestore; fns: Functions }
let handles: FirebaseHandles | null = null;

export function getFirebase(): FirebaseHandles {
  if (handles) return handles;
  const app = initializeApp(firebaseConfig);
  const auth = getAuth(app);
  // No offline persistence: customer PII must not be cached on shared devices (03_DATA_SECURITY).
  const db = initializeFirestore(app, {});
  const fns = getFunctions(app, 'asia-southeast1');
  if (import.meta.env.VITE_USE_EMULATORS === 'true') {
    connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
    connectFirestoreEmulator(db, '127.0.0.1', 8080);
    connectFunctionsEmulator(fns, '127.0.0.1', 5001);
  }
  handles = { app, auth, db, fns };
  return handles;
}

export async function googleSignIn(): Promise<void> {
  const { auth } = getFirebase();
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  const mobile = typeof navigator !== 'undefined' && /Android|iPhone|iPad/i.test(navigator.userAgent);
  if (mobile) await signInWithRedirect(auth, provider);
  else await signInWithPopup(auth, provider);
}

export async function firebaseSignOut(): Promise<void> { await signOut(getFirebase().auth); }

export type ResolveResult = { kind: 'ok'; session: Session } | { kind: 'not_provisioned'; email: string } | { kind: 'signed_out' };

/** Resolve tenant and role from userTenants/{uid} and the membership document (never from the client). */
export async function resolveSession(user: User | null): Promise<ResolveResult> {
  if (!user) return { kind: 'signed_out' };
  const { db } = getFirebase();
  const pointer = await getDoc(doc(db, `userTenants/${user.uid}`));
  const tenantId = pointer.exists() ? (pointer.data().tenant_id as string) : null;
  if (!tenantId) return { kind: 'not_provisioned', email: user.email ?? '' };
  const m = await getDoc(doc(db, `tenants/${tenantId}/members/${user.uid}`));
  if (!m.exists() || !(m.data() as Member).active) return { kind: 'not_provisioned', email: user.email ?? '' };
  const member = m.data() as Member;
  return { kind: 'ok', session: { uid: user.uid, tenantId, role: member.role, displayName: member.display_name || user.displayName || user.email || user.uid, email: user.email ?? '' } };
}

export function watchAuth(cb: (u: User | null) => void): () => void {
  return onAuthStateChanged(getFirebase().auth, cb);
}

export function firebaseServerApi(): ServerApi {
  const { fns } = getFirebase();
  return {
    issueQuote: async (leadId, validityDays, finance, discount) => (await httpsCallable<unknown, QuoteVersion>(fns, 'issueQuote')({ leadId, validityDays, finance, discount: discount ?? null })).data,
    runReminders: async () => (await httpsCallable<unknown, ReminderRunResult>(fns, 'runRemindersNow')({})).data,
    audit: async () => { /* written server-side by Firestore triggers */ },
    onEvent: async () => { /* notification fan-out runs in Firestore triggers */ },
    dispatchOutbox: async () => (await httpsCallable<unknown, DispatchResult>(fns, 'dispatchOutboxNow')({})).data,
    syncDocuments: async (leadId) => (await httpsCallable<unknown, DocSyncResult>(fns, 'syncLeadDocuments')({ leadId })).data,
  };
}
