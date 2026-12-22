import { useEffect } from 'react';

import { idleExpired } from './idle';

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
