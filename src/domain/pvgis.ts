/**
 * PVGIS adapter (European Commission JRC). Runs SERVER-SIDE (browser CORS and rate limits), with timeout,
 * bounded retries and a cache key; every result records dataset, API version, inputs and fetch time.
 * Any failure returns {ok:false}; callers keep the saved survey and fall back to manual entry.
 * Verify the endpoint/version against the current PVGIS documentation before production use.
 */
import type { YieldSource } from '../engine/yieldModel';

export const PVGIS_BASE = 'https://re.jrc.ec.europa.eu/api/v5_3';

export interface PvgisParams { lat: number; lon: number; tiltDeg: number; azimuthDeg: number; lossesPct: number }

/** Our azimuth: 0=N, 90=E, 180=S, 270=W. PVGIS "aspect": 0=S, -90=E, 90=W, ±180=N. */
export function toPvgisAspect(azimuthDeg: number): number {
  let a = azimuthDeg - 180;
  if (a <= -180) a += 360;
  if (a > 180) a -= 360;
  return a;
}

export function pvgisUrl(p: PvgisParams, base = PVGIS_BASE): string {
  const q = new URLSearchParams({ lat: p.lat.toFixed(5), lon: p.lon.toFixed(5), peakpower: '1', loss: String(p.lossesPct), angle: String(p.tiltDeg), aspect: String(toPvgisAspect(p.azimuthDeg)), mountingplace: 'building', outputformat: 'json' });
  return `${base}/PVcalc?${q.toString()}`;
}

export function cacheKey(p: PvgisParams): string {
  return `pvgis:v5_3:${p.lat.toFixed(4)}:${p.lon.toFixed(4)}:${p.tiltDeg}:${p.azimuthDeg}:${p.lossesPct}`;
}

export function validateParams(p: PvgisParams): string | null {
  if (!(p.lat >= -90 && p.lat <= 90) || !(p.lon >= -180 && p.lon <= 180)) return 'Site coordinates are missing or out of range.';
  if (!(p.tiltDeg >= 0 && p.tiltDeg <= 90) || !(Number.isInteger(p.azimuthDeg) && p.azimuthDeg >= 0 && p.azimuthDeg <= 359)) return 'Tilt/azimuth out of range.';
  if (!(p.lossesPct >= 0 && p.lossesPct < 100)) return 'Losses must be 0–99 %.';
  return null;
}

/** Parse a PVcalc JSON response into a YieldSource. Throws on any structural problem (never guesses). */
export function parsePvcalc(json: unknown, p: PvgisParams, fetchedAt: string): YieldSource {
  const j = json as { outputs?: { monthly?: { fixed?: Array<{ month: number; E_m: number }> } }; inputs?: { meteo_data?: { radiation_db?: string; year_min?: number; year_max?: number } }; meta?: unknown };
  const rows = j.outputs?.monthly?.fixed;
  if (!Array.isArray(rows) || rows.length !== 12) throw new Error('PVGIS response has no 12-month series.');
  const monthly = Array.from({ length: 12 }, (_, i) => {
    const r = rows.find((x) => x.month === i + 1);
    if (!r || !(typeof r.E_m === 'number' && r.E_m >= 0)) throw new Error(`PVGIS month ${i + 1} missing or invalid.`);
    return r.E_m;
  });
  const md = j.inputs?.meteo_data;
  const dataset = md?.radiation_db ? `${md.radiation_db}${md.year_min ? ` ${md.year_min}-${md.year_max}` : ''}` : 'unknown dataset';
  return { kind: 'pvgis', monthlyKwhPerKwp: monthly, lossesPct: p.lossesPct, datasetVersion: `PVGIS v5.3 ${dataset}`, fetchedAt, cacheKey: cacheKey(p), inputs: { lat: p.lat, lon: p.lon, tiltDeg: p.tiltDeg, azimuthDeg: p.azimuthDeg }, note: `PVGIS PVcalc, ${p.lossesPct}% system loss, building-integrated mounting`, state: 'VERIFIED' };
}

export type FetchLike = (url: string, init: { signal: AbortSignal }) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;
export type YieldResult = { ok: true; yield: YieldSource; fromCache: boolean } | { ok: false; message: string };

export interface PvgisCache { get(key: string): Promise<YieldSource | null>; set(key: string, v: YieldSource): Promise<void> }

export async function fetchPvgis(p: PvgisParams, deps: { fetch: FetchLike; now: () => string; cache?: PvgisCache; timeoutMs?: number; retries?: number; sleep?: (ms: number) => Promise<void> }): Promise<YieldResult> {
  const invalid = validateParams(p);
  if (invalid) return { ok: false, message: invalid };
  const key = cacheKey(p);
  const cached = await deps.cache?.get(key);
  if (cached) return { ok: true, yield: cached, fromCache: true };
  const retries = deps.retries ?? 2;
  const sleep = deps.sleep ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)));
  let last = 'unknown error';
  for (let attempt = 0; attempt <= retries; attempt++) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), deps.timeoutMs ?? 10_000);
    try {
      const res = await deps.fetch(pvgisUrl(p), { signal: ctl.signal });
      if (res.status === 429 || res.status >= 500) { last = `PVGIS HTTP ${res.status}`; }
      else if (!res.ok) return { ok: false, message: `PVGIS rejected the request (HTTP ${res.status}).` };
      else {
        const y = parsePvcalc(await res.json(), p, deps.now());
        await deps.cache?.set(key, y);
        return { ok: true, yield: y, fromCache: false };
      }
    } catch (e) {
      last = ctl.signal.aborted ? 'PVGIS timed out' : e instanceof Error ? e.message : String(e);
      if (!ctl.signal.aborted && e instanceof Error && /PVGIS (response|month)/.test(e.message)) return { ok: false, message: e.message };
    } finally {
      clearTimeout(timer);
    }
    if (attempt < retries) await sleep(500 * 2 ** attempt);
  }
  return { ok: false, message: `PVGIS unavailable (${last}). Yield remains UNVERIFIED.` };
}

/** Browser entry point (Firebase mode): calls the server function; never throws. */
export async function fetchYieldWithFallback(p: PvgisParams): Promise<YieldResult> {
  try {
    const [{ httpsCallable }, { getFirebase }] = await Promise.all([import('firebase/functions'), import('../data/firebase')]);
    const r = await httpsCallable<PvgisParams, YieldResult>(getFirebase().fns, 'pvgisYield')(p);
    return r.data;
  } catch (e) {
    return { ok: false, message: `Yield service unavailable (${e instanceof Error ? e.message : String(e)}).` };
  }
}
