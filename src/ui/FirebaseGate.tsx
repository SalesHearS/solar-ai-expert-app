import { useEffect, useState, type ReactNode } from 'react';
import { t } from '../i18n';
import type { AppCtx } from './AppContext';
import { firebaseServerApi, firebaseSignOut, getFirebase, googleSignIn, resolveSession, sparkServerApi, watchAuth, type ResolveResult } from '../data/firebase';
import { firebasePlan } from '../data/config';
import { FirestoreStore } from '../data/firestoreStore';
import { SalesService } from '../data/service';
import { ErrorBox } from './components';
import { draftVault } from './offline';
import { HearsWordmark } from './BrandLogo';

/** Google sign-in gate for Firebase mode. Tenant and role are read from Firestore, never chosen by the client. */
export function FirebaseGate({ render }: { render: (ctx: AppCtx) => ReactNode }) {
  const [state, setState] = useState<ResolveResult | { kind: 'loading' }>({ kind: 'loading' });
  const [error, setError] = useState<unknown>(null);
  useEffect(() => watchAuth((u) => { resolveSession(u).then(setState, (e: unknown) => { setError(e); setState({ kind: 'signed_out' }); }); }), []);
  if (state.kind === 'loading') return <p>{t('app.loading')}</p>;
  if (state.kind === 'ok') {
    const session = state.session;
    const service = new SalesService(new FirestoreStore(getFirebase().db), session, firebasePlan === 'spark' ? sparkServerApi(() => session) : firebaseServerApi());
    return <>{render({ service, session: state.session, mode: 'firebase', signOut: () => { void draftVault.wipe(); void firebaseSignOut(); } })}</>;
  }
  return (
    <main>
      <h1 className="brand-title"><HearsWordmark height={40} className="brand-mark" /><span>{t('app.name')}</span></h1>
      <div className="card">
        <h2>{t('auth.title')}</h2>
        {state.kind === 'not_provisioned' && <div className="alert warn">{t('auth.notProvisioned', { email: state.email })}</div>}
        <ErrorBox error={error} />
        <button className="primary" onClick={() => googleSignIn().catch(setError)}>{t('auth.google')}</button>
        {state.kind === 'not_provisioned' && <button onClick={() => void firebaseSignOut()}>{t('nav.signOut')}</button>}
      </div>
    </main>
  );
}
