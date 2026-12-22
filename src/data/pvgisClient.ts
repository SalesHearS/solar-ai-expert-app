import type { PvgisParams, YieldResult } from '../domain/pvgis';
import { firebasePlan } from './config';
import { gridYield } from './pvgisGridClient';

/**
 * Browser entry point (official app). The free plan has no server, so it uses the cached PVGIS grid; the paid
 * plan calls the server function and falls back to the grid if PVGIS is down. Never throws.
 */
export async function fetchYieldWithFallback(p: PvgisParams): Promise<YieldResult> {
  if (firebasePlan === 'spark') return gridYield(p);
  try {
    const [{ httpsCallable }, { getFirebase }] = await Promise.all([import('firebase/functions'), import('./firebase')]);
    const r = await httpsCallable<PvgisParams, YieldResult>(getFirebase().fns, 'pvgisYield')(p);
    if (r.data.ok) return r.data;
    const g = await gridYield(p);
    return g.ok ? g : r.data;
  } catch (e) {
    const g = await gridYield(p);
    return g.ok ? g : { ok: false, message: `Yield service unavailable (${e instanceof Error ? e.message : String(e)}).` };
  }
}
