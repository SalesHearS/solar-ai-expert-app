import { packModules, polygonArea, rectInsidePolygon, validateRoofPlane, type RoofPlaneInput } from '../../src/engine';

const mod = { moduleLengthM: 2.278, moduleWidthM: 1.134, setbackM: 0.5, moduleGapM: 0.02, rowGapM: 0.3, obstacles: [], corridors: [] };
const plane = (over: Partial<RoofPlaneInput> = {}): RoofPlaneInput => ({ id: 'p1', label: 'Main', geometry: { kind: 'rect', lengthM: 10, widthM: 6 }, tiltDeg: 10, azimuthDeg: 180, material: 'metal', setbackM: 0.5, obstacles: [], corridors: [], shadingLoss: 0, measurementSource: 'tape_measured', confidence: 0.9, ...over });

describe('roof validation (golden cases)', () => {
  it('rejects a 0 m² roof', () => {
    const codes = validateRoofPlane(plane({ geometry: { kind: 'rect', lengthM: 0, widthM: 6 } })).map((i) => i.code);
    expect(codes).toContain('ROOF_LENGTH_INVALID');
  });
  it('rejects negative dimensions', () => {
    expect(validateRoofPlane(plane({ geometry: { kind: 'rect', lengthM: 10, widthM: -2 } })).map((i) => i.code)).toContain('ROOF_WIDTH_INVALID');
  });
  it('rejects tilt 91 and accepts 0 and 90', () => {
    expect(validateRoofPlane(plane({ tiltDeg: 91 })).map((i) => i.code)).toContain('TILT_OUT_OF_RANGE');
    expect(validateRoofPlane(plane({ tiltDeg: 0 })).filter((i) => i.severity === 'error')).toEqual([]);
    expect(validateRoofPlane(plane({ tiltDeg: 90 })).filter((i) => i.severity === 'error')).toEqual([]);
  });
  it('rejects azimuth 360 and -1, accepts 0 and 359', () => {
    expect(validateRoofPlane(plane({ azimuthDeg: 360 })).map((i) => i.code)).toContain('AZIMUTH_OUT_OF_RANGE');
    expect(validateRoofPlane(plane({ azimuthDeg: -1 })).map((i) => i.code)).toContain('AZIMUTH_OUT_OF_RANGE');
    expect(validateRoofPlane(plane({ azimuthDeg: 0 })).filter((i) => i.severity === 'error')).toEqual([]);
    expect(validateRoofPlane(plane({ azimuthDeg: 359 })).filter((i) => i.severity === 'error')).toEqual([]);
  });
  it('flags unscaled vision measurements as unconfirmed', () => {
    expect(validateRoofPlane(plane({ measurementSource: 'vision_unscaled' })).map((i) => i.code)).toContain('MEASUREMENT_UNCONFIRMED');
  });
  it('rejects a degenerate polygon', () => {
    expect(validateRoofPlane(plane({ geometry: { kind: 'polygon', points: [{ x: 0, y: 0 }, { x: 1, y: 1 }, { x: 2, y: 2 }] } })).map((i) => i.code)).toContain('ROOF_POLYGON_ZERO_AREA');
  });
});

describe('module packing', () => {
  it('packs by real dimensions, not floor(area / module area)', () => {
    const r = packModules({ kind: 'rect', lengthM: 10, widthM: 6 }, mod);
    // usable 9 × 5 m. Portrait (1.134 wide, 2.278 tall): 7 per row (7*1.154-0.02 ≤ 9), rows: 2 (2.278*2+0.3 ≤ 5) → 14
    // Landscape (2.278 wide, 1.134 tall): 3 per row, rows 3 (3*1.434-0.3=4.002 ≤ 5) → 9
    expect(r.orientation).toBe('portrait');
    expect(r.count).toBe(14);
    expect(Math.floor((9 * 5) / (2.278 * 1.134))).toBe(17); // naive answer would overstate capacity
  });
  it('never yields negative capacity when obstructions exceed the roof', () => {
    const r = packModules({ kind: 'rect', lengthM: 10, widthM: 6 }, { ...mod, obstacles: [{ x: -5, y: -5, w: 30, h: 30 }] });
    expect(r.count).toBe(0);
    expect(r.usableAreaM2).toBe(0);
    expect(r.issues.map((i) => i.code)).toContain('EXCLUSIONS_COVER_ROOF');
  });
  it('removes modules overlapping an obstacle and a maintenance corridor', () => {
    const free = packModules({ kind: 'rect', lengthM: 10, widthM: 6 }, mod).count;
    const blocked = packModules({ kind: 'rect', lengthM: 10, widthM: 6 }, { ...mod, obstacles: [{ x: 4, y: 1, w: 1, h: 1 }], corridors: [{ x: 0, y: 2.9, w: 10, h: 0.6 }] });
    expect(blocked.count).toBeLessThan(free);
    for (const p of blocked.placements) expect(p.x < 5 && p.x + p.w > 4 && p.y < 2 && p.y + p.h > 1).toBe(false);
    expect(blocked.excludedAreaM2).toBeCloseTo(1 + 6, 0);
  });
  it('respects a concave L-shaped polygon', () => {
    const L = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 3 }, { x: 4, y: 3 }, { x: 4, y: 8 }, { x: 0, y: 8 }];
    expect(polygonArea(L)).toBeCloseTo(10 * 3 + 4 * 5, 6);
    const r = packModules({ kind: 'polygon', points: L }, mod);
    expect(r.count).toBeGreaterThan(0);
    for (const p of r.placements) expect(rectInsidePolygon(p, L)).toBe(true);
  });
  it('is deterministic', () => {
    const a = packModules({ kind: 'rect', lengthM: 12.3, widthM: 7.1 }, mod);
    const b = packModules({ kind: 'rect', lengthM: 12.3, widthM: 7.1 }, mod);
    expect(a).toEqual(b);
  });
});
