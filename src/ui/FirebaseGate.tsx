import { useEffect, useState, type ReactNode } from 'react';
import { t } from '../i18n';
import type { AppCtx } from './AppContext';
import { firebaseServerApi, firebaseSignOut, getFirebase, googleSignIn, pendingRedirectError, resolveSession, sparkServerApi, watchAuth, type ResolveResult } from '../data/firebase';
import { authErrorCode, authErrorKey, chromeIntentUrl, inAppBrowser, isAndroid } from '../data/authErrors';
import { firebasePlan } from '../data/config';
import { FirestoreStore } from '../data/firestoreStore';
import { SalesService } from '../data/service';
import { draftVault } from './offline';
import { HearsWordmark } from './BrandLogo';

/** Google sign-in gate for Firebase mode. Tenant and role are read from Firestore, never chosen by the client. */
export function FirebaseGate({ render }: { render: (ctx: AppCtx) => ReactNode }) {
  const [state, setState] = useState<ResolveResult | { kind: 'loading' }>({ kind: 'loading' });
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  useEffect(() => watchAuth((u) => { resolveSession(u).then(setState, (e: unknown) => { setError(e); setState({ kind: 'signed_out' }); }); }), []);
  useEffect(() => { void pendingRedirectError().then((e) => { if (e) setError(e); }); }, []);
  const ua = typeof navigator === 'undefined' ? '' : navigator.userAgent;
  const inApp = inAppBrowser(ua);
  const signIn = () => { setError(null); setBusy(true); googleSignIn().catch(setError).finally(() => setBusy(false)); };
  const copy = () => { void navigator.clipboard?.writeText(window.location.href).then(() => setCopied(true), () => setCopied(false)); };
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
        {inApp && (
          <div className="alert warn" role="alert">
            <p>{t('auth.inApp', { app: inApp })}</p>
            <div className="actions">
              {isAndroid(ua) && <a className="btn primary" href={chromeIntentUrl(window.location.href)}>{t('auth.openChrome')}</a>}
              <button onClick={copy}>{copied ? t('auth.copied') : t('auth.copyLink')}</button>
            </div>
            <p className="muted">{window.location.origin}</p>
          </div>
        )}
        {Boolean(error) && <div className="alert error" role="alert">{t(authErrorKey(error), { code: authErrorCode(error) || String(error instanceof Error ? error.message : error) })}</div>}
        <button className={inApp ? undefined : 'primary'} onClick={signIn} disabled={busy}>{busy ? t('app.loading') : t('auth.google')}</button>
        <p className="muted">{t('auth.mobileHint')}</p>
        {state.kind === 'not_provisioned' && <button onClick={() => void firebaseSignOut()}>{t('nav.signOut')}</button>}
      </div>
    </main>
  );
}
