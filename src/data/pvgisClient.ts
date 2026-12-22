import type { PvgisParams, YieldResult } from '../domain/pvgis';
import { fetchNasaPowerYield } from '../domain/nasaPower';
import { firebasePlan } from './config';
import { gridYield } from './pvgisGridClient';

const nasa = (p: PvgisParams) => fetchNasaPowerYield(p, { fetch: (u, i) => fetch(u, i), now: () => new Date().toISOString() });

/**
 * Browser entry point (official app). Order: PVGIS via the server (paid plan only) → cached PVGIS grid →
 * NASA POWER climatology with a transposition model (labelled UNVERIFIED). Never throws.
 */
export async function fetchYieldWithFallback(p: PvgisParams): Promise<YieldResult> {
  const messages: string[] = [];
  if (firebasePlan !== 'spark') {
    try {
      const [{ httpsCallable }, { getFirebase }] = await Promise.all([import('firebase/functions'), import('./firebase')]);
      const r = await httpsCallable<PvgisParams, YieldResult>(getFirebase().fns, 'pvgisYield')(p);
      if (r.data.ok) return r.data;
      messages.push(r.data.message);
    } catch (e) { messages.push(`Yield service unavailable (${e instanceof Error ? e.message : String(e)}).`); }
  }
  const g = await gridYield(p);
  if (g.ok) return g;
  const n = await nasa(p);
  if (n.ok) return n;
  return { ok: false, message: [...messages, n.message].join(' ') };
}
