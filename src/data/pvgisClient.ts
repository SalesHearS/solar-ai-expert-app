import type { PvgisParams, YieldResult } from '../domain/pvgis';

/** Browser entry point (Firebase mode): calls the server function; never throws. */
export async function fetchYieldWithFallback(p: PvgisParams): Promise<YieldResult> {
  try {
    const [{ httpsCallable }, { getFirebase }] = await Promise.all([import('firebase/functions'), import('./firebase')]);
    const r = await httpsCallable<PvgisParams, YieldResult>(getFirebase().fns, 'pvgisYield')(p);
    return r.data;
  } catch (e) {
    return { ok: false, message: `Yield service unavailable (${e instanceof Error ? e.message : String(e)}).` };
  }
}
