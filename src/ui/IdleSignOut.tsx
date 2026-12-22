import { useEffect } from 'react';

import { idleExpired } from './idle';
import { useApp } from './AppContext';

const KEY = 'sae.lastActive';

/** Signs out after 8 hours with no input in any tab. */

export function IdleSignOut({ signOut }: { signOut: () => void }) {
  useEffect(() => {
    const read = () => { const v = Number(localStorage.getItem(KEY)); return Number.isFinite(v) && v > 0 ? v : null; };
    if (idleExpired(read(), Date.now())) { localStorage.removeItem(KEY); signOut(); return; }
    let last = 0;
    const touch = () => { const now = Date.now(); if (now - last > 30_000) { last = now; localStorage.setItem(KEY, String(now)); } };
    touch();
    const events = ['keydown', 'pointerdown', 'scroll', 'visibilitychange'] as const;
    for (const e of events) window.addEventListener(e, touch, { passive: true });
    const timer = window.setInterval(() => { if (idleExpired(read(), Date.now())) { localStorage.removeItem(KEY); signOut(); } }, 60_000);
    return () => { for (const e of events) window.removeEventListener(e, touch); window.clearInterval(timer); };
  }, [signOut]);
  return null;
}

/** Records one sign-in event per browser session in the audit log. */
export function SignInLog() {
  const { service, session } = useApp();
  useEffect(() => {
    const k = `sae.signinLogged.${session.uid}`;
    try { if (sessionStorage.getItem(k)) return; sessionStorage.setItem(k, '1'); } catch { /* private mode */ }
    void service.recordSignIn().catch(() => undefined);
  }, [service, session.uid]);
  return null;
}
