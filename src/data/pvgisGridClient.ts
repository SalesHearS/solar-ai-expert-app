import type { PvgisParams, YieldResult } from '../domain/pvgis';
import { yieldFromGrid, type PvgisGrid } from '../domain/pvgisGrid';

let grid: Promise<PvgisGrid> | null = null;
/** Loads the cached Vietnam grid on first use (a separate download, only in the survey). */
export async function gridYield(p: PvgisParams): Promise<YieldResult> {
  try {
    grid ??= import('../fixtures/pvgis-grid-vn.json').then((m) => (m.default ?? m) as unknown as PvgisGrid);
    return yieldFromGrid(await grid, p, new Date().toISOString());
  } catch (e) {
    grid = null;
    return { ok: false, message: `Cached PVGIS data could not load (${e instanceof Error ? e.message : String(e)}).` };
  }
}
