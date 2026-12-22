/** Firebase wiring for production/staging. Only loaded when VITE_FIREBASE_API_KEY is configured. */
import { initializeApp, type FirebaseApp } from 'firebase/app';
import { GoogleAuthProvider, connectAuthEmulator, getAuth, getRedirectResult, onAuthStateChanged, signInWithPopup, signInWithRedirect, signOut, type Auth, type User } from 'firebase/auth';
import { authErrorCode } from './authErrors';
import { connectFirestoreEmulator, doc, getDoc, initializeFirestore, writeBatch, type Firestore } from 'firebase/firestore';
import { connectFunctionsEmulator, getFunctions, httpsCallable, type Functions } from 'firebase/functions';
import { browserServerApi, type Session, type ServerApi } from './service';
import { FirestoreStore } from './firestoreStore';
import { allowDemoQuotes, defaultTenantId } from './config';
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

/**
 * Google sign-in. The popup works on desktop and on phones (Safari iOS, Chrome Android): it opens a tab and returns.
 * The redirect flow is only a fallback, because with the default authDomain (project.firebaseapp.com) on another
 * host, Safari and Chrome's storage partitioning lose the redirect result and the user lands back on the sign-in page.
 */
export async function googleSignIn(): Promise<void> {
  const { auth } = getFirebase();
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  // A fresh sign-in resets the idle clock, so an old "last active" time cannot sign the user straight out again.
  try { localStorage.setItem('sae.lastActive', String(Date.now())); } catch { /* storage blocked */ }
  try {
    await signInWithPopup(auth, provider);
  } catch (e) {
    const code = authErrorCode(e);
    if (code === 'auth/popup-blocked' || code === 'auth/operation-not-supported-in-this-environment') { await signInWithRedirect(auth, provider); return; }
    if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request' || code === 'auth/user-cancelled') return;
    throw e;
  }
}

/** Error left by a redirect sign-in (if one was used), so it is shown instead of silently returning to sign-in. */
export async function pendingRedirectError(): Promise<unknown> {
  try { await getRedirectResult(getFirebase().auth); return null; } catch (e) { return e; }
}

export async function firebaseSignOut(): Promise<void> { await signOut(getFirebase().auth); }

export type ResolveResult = { kind: 'ok'; session: Session } | { kind: 'not_provisioned'; email: string } | { kind: 'signed_out' };

/** Resolve tenant and role from userTenants/{uid} and the membership document (never from the client). */
export async function resolveSession(user: User | null, tenantForInvites: string = defaultTenantId): Promise<ResolveResult> {
  if (!user) return { kind: 'signed_out' };
  const { db } = getFirebase();
  const pointer = await getDoc(doc(db, `userTenants/${user.uid}`));
  let tenantId = pointer.exists() ? (pointer.data().tenant_id as string) : null;
  if (!tenantId && user.email && user.emailVerified) tenantId = await claimInvite(db, user, tenantForInvites);
  if (!tenantId) return { kind: 'not_provisioned', email: user.email ?? '' };
  const m = await getDoc(doc(db, `tenants/${tenantId}/members/${user.uid}`));
  if (!m.exists() || !(m.data() as Member).active) return { kind: 'not_provisioned', email: user.email ?? '' };
  const member = m.data() as Member;
  return { kind: 'ok', session: { uid: user.uid, tenantId, role: member.role, displayName: member.display_name || user.displayName || user.email || user.uid, email: user.email ?? '' } };
}

/**
 * First sign-in of an invited Google account: create the membership with the invited role, the tenant pointer,
 * and mark the invitation accepted, in one batch. Firestore rules check every field against the invitation.
 */
export async function claimInvite(db: Firestore, user: User, tenantId: string): Promise<string | null> {
  const email = (user.email ?? '').toLowerCase();
  const inviteRef = doc(db, `tenants/${tenantId}/invites/${email}`);
  const inv = await getDoc(inviteRef).catch(() => null);
  if (!inv?.exists()) return null;
  const data = inv.data() as { role: Member['role']; display_name?: string; accepted_uid: string | null };
  if (data.accepted_uid) return null;
  const now = new Date().toISOString();
  const b = writeBatch(db);
  b.set(doc(db, `tenants/${tenantId}/members/${user.uid}`), { uid: user.uid, tenant_id: tenantId, role: data.role, active: true, email, display_name: data.display_name || user.displayName || email, joined_at: now });
  b.set(doc(db, `userTenants/${user.uid}`), { tenant_id: tenantId });
  b.update(inviteRef, { accepted_uid: user.uid, accepted_at: now });
  await b.commit();
  return tenantId;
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

/** Free Spark plan: server steps run in this browser against Firestore, guarded by firestore.spark.rules. */
export function sparkServerApi(session: () => Session): ServerApi {
  return browserServerApi(new FirestoreStore(getFirebase().db), session, () => new Date().toISOString(), { allowDemo: allowDemoQuotes, discountsNeedCfo: true, scopedReminders: true });
}
