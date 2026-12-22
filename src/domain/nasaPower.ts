/**
 * Yield from NASA POWER monthly climatology (GHI, diffuse, air temperature) and a transposition model.
 * Used when PVGIS cannot be reached (the free plan has no server, and PVGIS does not allow browser calls).
 * NASA POWER allows browser calls. The result is a model estimate, so it is always labelled UNVERIFIED.
 */
import type { YieldSource } from '../engine/yieldModel';
import type { FetchLike, PvgisParams, YieldResult } from './pvgis';

export const NASA_POWER_URL = 'https://power.larc.nasa.gov/api/temporal/climatology/point';
const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'] as const;
const DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const MID_DOY = [17, 47, 75, 105, 135, 162, 198, 228, 258, 288, 318, 344]; // Klein's recommended mean days
const ALBEDO = 0.2;
const TEMP_COEFF = 0.0037; // per °C, crystalline silicon
const CELL_RISE = 25; // °C above daytime ambient for roof-mounted modules (assumption)
const DAYTIME_WARMER = 3; // daytime ambient above the 24-hour mean (assumption)

export interface Climatology { ghi: number[]; dif: number[]; t2m: number[] }

const rad = (d: number) => (d * Math.PI) / 180;

/** Mean daily irradiation on a tilted plane (kWh/m²/day) for one month, integrating a representative day. */
export function planeIrradiation(latDeg: number, doy: number, ghi: number, dif: number, tiltDeg: number, azimuthDeg: number): number {
  if (!(ghi > 0)) return 0;
  const phi = rad(latDeg); const beta = rad(tiltDeg); const gamma = rad(azimuthDeg - 180); // 0 = south, east negative
  const delta = rad(23.45 * Math.sin(rad((360 * (284 + doy)) / 365)));
  const ws = Math.acos(Math.max(-1, Math.min(1, -Math.tan(phi) * Math.tan(delta))));
  const steps = 240;
  const dw = (2 * ws) / steps;
  let sumCosZ = 0;
  const pts: Array<{ cz: number; ci: number }> = [];
  for (let k = 0; k < steps; k++) {
    const w = -ws + (k + 0.5) * dw;
    const cz = Math.sin(phi) * Math.sin(delta) + Math.cos(phi) * Math.cos(delta) * Math.cos(w);
    if (cz <= 0) continue;
    const ci = Math.sin(delta) * Math.sin(phi) * Math.cos(beta) - Math.sin(delta) * Math.cos(phi) * Math.sin(beta) * Math.cos(gamma)
      + Math.cos(delta) * Math.cos(phi) * Math.cos(beta) * Math.cos(w) + Math.cos(delta) * Math.sin(phi) * Math.sin(beta) * Math.cos(gamma) * Math.cos(w)
      + Math.cos(delta) * Math.sin(beta) * Math.sin(gamma) * Math.sin(w);
    sumCosZ += cz; pts.push({ cz, ci });
  }
  if (sumCosZ === 0) return 0;
  const beamH = Math.max(0, ghi - dif);
  let beamPlane = 0;
  for (const p of pts) beamPlane += (beamH * p.cz) / sumCosZ * (Math.max(0, p.ci) / Math.max(p.cz, 0.087)); // cap at ~85° zenith
  return beamPlane + dif * (1 + Math.cos(beta)) / 2 + ghi * ALBEDO * (1 - Math.cos(beta)) / 2;
}

/** Monthly kWh/kWp after the system loss and a temperature loss from the site's air temperature. */
export function yieldFromClimatology(c: Climatology, p: PvgisParams, fetchedAt: string): YieldSource {
  const monthly = MONTHS.map((_, m) => {
    const h = planeIrradiation(p.lat, MID_DOY[m]!, c.ghi[m]!, c.dif[m]!, p.tiltDeg, p.azimuthDeg);
    const tempLoss = Math.max(0, TEMP_COEFF * (c.t2m[m]! + DAYTIME_WARMER + CELL_RISE - 25));
    return Math.round(h * DAYS[m]! * (1 - p.lossesPct / 100) * (1 - tempLoss) * 10) / 10;
  });
  return {
    kind: 'nasa_power', monthlyKwhPerKwp: monthly, lossesPct: p.lossesPct,
    datasetVersion: 'NASA POWER climatology (ALLSKY_SFC_SW_DWN, ALLSKY_SFC_SW_DIFF, T2M)', fetchedAt,
    cacheKey: `nasa-power:${p.lat.toFixed(3)}:${p.lon.toFixed(3)}`, inputs: { lat: p.lat, lon: p.lon, tiltDeg: p.tiltDeg, azimuthDeg: p.azimuthDeg },
    note: `NASA POWER monthly climatology with an isotropic-sky transposition model; ${p.lossesPct}% system loss, temperature loss ${TEMP_COEFF * 100}%/°C with cells ${CELL_RISE}°C above daytime air. Model estimate: check against PVGIS before signing.`,
    state: 'UNVERIFIED',
  };
}

export function parseClimatology(json: unknown): Climatology {
  const par = (json as { properties?: { parameter?: Record<string, Record<string, number>> } }).properties?.parameter;
  const get = (k: string) => MONTHS.map((m) => { const v = par?.[k]?.[m]; if (typeof v !== 'number' || v < -900) throw new Error(`NASA POWER ${k} ${m} missing.`); return v; });
  return { ghi: get('ALLSKY_SFC_SW_DWN'), dif: get('ALLSKY_SFC_SW_DIFF'), t2m: get('T2M') };
}

export async function fetchNasaPowerYield(p: PvgisParams, deps: { fetch: FetchLike; now: () => string; timeoutMs?: number }): Promise<YieldResult> {
  if (!(p.lat >= -90 && p.lat <= 90 && p.lon >= -180 && p.lon <= 180)) return { ok: false, message: 'Site coordinates are missing or invalid.' };
  const q = new URLSearchParams({ parameters: 'ALLSKY_SFC_SW_DWN,ALLSKY_SFC_SW_DIFF,T2M', community: 'RE', latitude: p.lat.toFixed(4), longitude: p.lon.toFixed(4), format: 'JSON' });
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), deps.timeoutMs ?? 20_000);
  try {
    const res = await deps.fetch(`${NASA_POWER_URL}?${q}`, { signal: ctl.signal });
    if (!res.ok) return { ok: false, message: `NASA POWER HTTP ${res.status}.` };
    return { ok: true, yield: yieldFromClimatology(parseClimatology(await res.json()), p, deps.now()), fromCache: false };
  } catch (e) {
    return { ok: false, message: ctl.signal.aborted ? 'NASA POWER timed out.' : `NASA POWER unavailable (${e instanceof Error ? e.message : String(e)}).` };
  } finally { clearTimeout(timer); }
}
