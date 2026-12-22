import { yieldFromGrid, type PvgisGrid } from '../../src/domain/pvgisGrid';

// Synthetic grid for the maths only: value = 1000 + 10*tilt + aspect index, same every month.
const tilts = [0, 10, 20];
const aspects = [-180, -135, -90, -45, 0, 45, 90, 135];
const series = tilts.flatMap((t) => aspects.map((_, ai) => Array(12).fill(1000 + 10 * t + ai)));
const grid: PvgisGrid = { meta: { source: 't', dataset: 'X', lossPct: 14, builtAt: '2026-12-22T00:00:00Z', gridStepDeg: 0.5 }, tilts, aspects, points: { '10.5,106.5': series, '21,105.5': series } };

describe('cached PVGIS grid', () => {
  it('nearest point and exact grid values (south-facing = aspect 0)', () => {
    const r = yieldFromGrid(grid, { lat: 10.6, lon: 106.6, tiltDeg: 10, azimuthDeg: 180, lossesPct: 14 }, 'now');
    expect(r.ok).toBe(true);
    if (r.ok) { expect(r.yield.monthlyKwhPerKwp[0]).toBe((1000 + 100 + 4) / 10); expect(r.yield.note).toMatch(/10\.5,106\.5 \(\d+ km away\)/); expect(r.yield.kind).toBe('pvgis'); }
  });
  it('interpolates tilt and wraps azimuth around north', () => {
    const r = yieldFromGrid(grid, { lat: 10.5, lon: 106.5, tiltDeg: 15, azimuthDeg: 337.5, lossesPct: 14 }, 'now');
    // tilt 15 = halfway 10..20 (1150); azimuth 337.5 -> aspect 157.5, halfway between 135 (idx 7) and -180 (idx 0) -> 3.5
    if (r.ok) expect(Math.abs(r.yield.monthlyKwhPerKwp[5]! - (1150 + 3.5) / 10)).toBeLessThanOrEqual(0.051); else throw new Error(r.message);
  });
  it('refuses sites far from any point and other loss settings', () => {
    expect(yieldFromGrid(grid, { lat: 16, lon: 108, tiltDeg: 10, azimuthDeg: 180, lossesPct: 14 }, 'now').ok).toBe(false);
    expect(yieldFromGrid(grid, { lat: 10.5, lon: 106.5, tiltDeg: 10, azimuthDeg: 180, lossesPct: 10 }, 'now').ok).toBe(false);
  });
});
