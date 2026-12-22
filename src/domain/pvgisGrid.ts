/**
 * Real PVGIS yields from a cached 0.5° grid over Vietnam (built by .github/workflows/pvgis-grid.yml with the same
 * PVcalc request as src/domain/pvgis.ts). Used by the free plan, which has no server to call PVGIS from.
 * Nearest grid point (within 0.36°, about 40 km), then linear interpolation in tilt and azimuth.
 */
import type { YieldSource } from '../engine/yieldModel';
import { toPvgisAspect, type PvgisParams, type YieldResult } from './pvgis';

export interface PvgisGrid {
  meta: { source: string; dataset: string | null; lossPct: number; builtAt: string; gridStepDeg: number };
  tilts: number[];
  aspects: number[];
  points: Record<string, number[][]>;
}

const MAX_DEG = 0.36;
const km = (dLat: number, dLon: number, lat: number) => Math.round(Math.hypot(dLat * 111, dLon * 111 * Math.cos((lat * Math.PI) / 180)));

function bracket(xs: number[], x: number): [number, number, number] {
  if (x <= xs[0]!) return [0, 0, 0];
  for (let i = 0; i < xs.length - 1; i++) if (x <= xs[i + 1]!) return [i, i + 1, (x - xs[i]!) / (xs[i + 1]! - xs[i]!)];
  return [xs.length - 1, xs.length - 1, 0];
}

/** Aspects are on a circle (−180…135 in steps); returns the two neighbours and the weight of the second. */
function bracketAspect(aspects: number[], a: number): [number, number, number] {
  const n = aspects.length;
  for (let i = 0; i < n; i++) {
    const lo = aspects[i]!; const hi = i + 1 < n ? aspects[i + 1]! : aspects[0]! + 360;
    const x = a < lo ? a + 360 : a;
    if (x >= lo && x <= hi) return [i, (i + 1) % n, hi === lo ? 0 : (x - lo) / (hi - lo)];
  }
  return [0, 0, 0];
}

export function yieldFromGrid(grid: PvgisGrid, p: PvgisParams, fetchedAt: string): YieldResult {
  if (Math.abs(p.lossesPct - grid.meta.lossPct) > 1e-9) return { ok: false, message: `Cached PVGIS grid uses ${grid.meta.lossPct}% losses.` };
  let best: { key: string; d: number; lat: number; lon: number } | null = null;
  for (const key of Object.keys(grid.points)) {
    const [la, lo] = key.split(',').map(Number) as [number, number];
    const d = Math.hypot(la - p.lat, lo - p.lon);
    if (!best || d < best.d) best = { key, d, lat: la, lon: lo };
  }
  if (!best || best.d > MAX_DEG) return { ok: false, message: 'No cached PVGIS point within about 40 km of this site. Enter the yield manually from a PVGIS printout.' };
  const series = grid.points[best.key]!;
  const nA = grid.aspects.length;
  const at = (ti: number, ai: number) => series[ti * nA + ai]!;
  const tilt = Math.max(grid.tilts[0]!, Math.min(grid.tilts[grid.tilts.length - 1]!, p.tiltDeg));
  const [t0, t1, wt] = bracket(grid.tilts, tilt);
  const [a0, a1, wa] = bracketAspect(grid.aspects, toPvgisAspect(p.azimuthDeg));
  const monthly = Array.from({ length: 12 }, (_, m) => {
    const v = (1 - wt) * ((1 - wa) * at(t0, a0)[m]! + wa * at(t0, a1)[m]!) + wt * ((1 - wa) * at(t1, a0)[m]! + wa * at(t1, a1)[m]!);
    return Math.round(v) / 10;
  });
  const dist = km(best.lat - p.lat, best.lon - p.lon, p.lat);
  const y: YieldSource = {
    kind: 'pvgis', monthlyKwhPerKwp: monthly, lossesPct: p.lossesPct,
    datasetVersion: `PVGIS v5.3 ${grid.meta.dataset ?? ''} (cached grid ${grid.meta.builtAt.slice(0, 10)})`.replace('  ', ' '),
    fetchedAt, cacheKey: `pvgis-grid:${best.key}`, inputs: { lat: p.lat, lon: p.lon, tiltDeg: p.tiltDeg, azimuthDeg: p.azimuthDeg },
    note: `PVGIS PVcalc from the cached ${grid.meta.gridStepDeg}° grid: point ${best.key} (${dist} km away), tilt and azimuth interpolated; ${p.lossesPct}% system loss.`,
    state: 'VERIFIED',
  };
  return { ok: true, yield: y, fromCache: true };
}
