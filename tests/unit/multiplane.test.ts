import { allocateStringable, designMultiPlane, generateOptions, stringLimits, stringableCounts, type EngineInput } from '../../src/engine';
import { buildEngineInput } from '../../src/domain/survey';
import { DEMO_BESS, DEMO_BOS_SKU, DEMO_INVERTERS, DEMO_MODULES, DEMO_MOUNTING_SKU, DEMO_PRICEBOOK, DEMO_TARIFF_TIERED, DEFAULT_FINANCE, DEFAULT_TEMPS, demoYield } from '../../src/fixtures/demo';
import { surveyFor } from './helpers';

const m = DEMO_MODULES[0]!;
const inv5 = DEMO_INVERTERS[0]!;
const inv10 = DEMO_INVERTERS[1]!;
const temps = DEFAULT_TEMPS;

describe('per-plane string and MPPT wiring', () => {
  it('lists only module counts that form equal strings within limits', () => {
    expect(stringableCounts(20, { min: 6, max: 10 })).toEqual([6, 7, 8, 9, 10, 12, 14, 16, 18, 20]);
    expect(stringableCounts(5, { min: 6, max: 10 })).toEqual([]);
  });
  it('gives each plane its own MPPT and never mixes orientations on one MPPT', () => {
    const lim = stringLimits(m, inv10, temps);
    const d = designMultiPlane(m, inv10, 1, [{ planeId: 'E', modules: lim.min }, { planeId: 'W', modules: lim.min + 1 }], temps);
    expect(d).not.toBeNull();
    expect(d!.planes.map((p) => p.planeId)).toEqual(['E', 'W']);
    expect(d!.planes.every((p) => p.mppts >= 1)).toBe(true);
    expect(d!.planes.reduce((s, p) => s + p.mppts, 0)).toBeLessThanOrEqual(d!.totalMppts);
  });
  it('rejects more planes than MPPT inputs', () => {
    const lim = stringLimits(m, inv5, temps);
    const planes = Array.from({ length: inv5.mpptCount + 1 }, (_, i) => ({ planeId: `P${i}`, modules: lim.min }));
    expect(designMultiPlane(m, inv5, 1, planes, temps)).toBeNull();
  });
  it('rejects a plane whose count cannot form equal strings', () => {
    const lim = stringLimits(m, inv10, temps);
    expect(designMultiPlane(m, inv10, 1, [{ planeId: 'A', modules: lim.min - 1 }], temps)).toBeNull();
  });
  it('allocates a stringable split, best yield first, or returns null', () => {
    const lim = { min: 6, max: 10 };
    const planes = [{ id: 'S', max: 9, specific: 1400 }, { id: 'N', max: 20, specific: 1100 }];
    const a = allocateStringable(15, planes, lim)!;
    expect(a.find((x) => x.planeId === 'S')!.modules).toBe(9);
    expect(a.find((x) => x.planeId === 'N')!.modules).toBe(6);
    expect(allocateStringable(5, planes, lim)).toBeNull();
    expect(allocateStringable(29, planes, lim)!.reduce((s, x) => s + x.modules, 0)).toBe(29);
    expect(allocateStringable(30, planes, lim)).toBeNull();
  });
});

describe('two-plane roof (east/west)', () => {
  function twoPlane(): EngineInput {
    const base = surveyFor('L', 'u', '2026-12-21T03:00:00Z');
    const east = { ...base.roofPlanes[0]!, id: 'E', label: 'East roof', azimuthDeg: 90, geometry: { kind: 'rect' as const, lengthM: 8, widthM: 5 } };
    const west = { ...base.roofPlanes[0]!, id: 'W', label: 'West roof', azimuthDeg: 270, geometry: { kind: 'rect' as const, lengthM: 8, widthM: 5 } };
    const survey = { ...base, roofPlanes: [east, west], yields: { E: demoYield(10.78, 106.7, 10, 90), W: demoYield(10.78, 106.7, 10, 270) } };
    const { input } = buildEngineInput({ survey, asOfDate: '2026-12-21', catalog: { modules: DEMO_MODULES, inverters: DEMO_INVERTERS, bess: DEMO_BESS, mountingSkuPerModule: DEMO_MOUNTING_SKU, bosSkuPerKwp: DEMO_BOS_SKU }, pricebook: DEMO_PRICEBOOK, tariff: DEMO_TARIFF_TIERED, finance: DEFAULT_FINANCE, temps: DEFAULT_TEMPS, hourlyPvPerKwp: null });
    return input;
  }
  it('every option wires each used plane separately with equal strings', () => {
    const out = generateOptions(twoPlane());
    expect(out.blocked).toBe(false);
    for (const o of out.options) {
      const c = o.candidate!;
      expect(c.stringPlan.planes.map((p) => p.planeId).sort()).toEqual(c.perPlane.map((p) => p.planeId).sort());
      for (const p of c.stringPlan.planes) {
        expect(p.modulesPerString * p.strings).toBe(p.modules);
        const lim = stringLimits(c.module, c.inverter, DEFAULT_TEMPS);
        expect(p.modulesPerString).toBeGreaterThanOrEqual(lim.min);
        expect(p.modulesPerString).toBeLessThanOrEqual(lim.max);
        expect(Math.ceil(p.strings / p.mppts)).toBeLessThanOrEqual(c.inverter.maxStringsPerMppt);
      }
      expect(c.stringPlan.planes.length).toBeLessThanOrEqual(c.inverter.mpptCount * c.inverterCount);
    }
  });
});
