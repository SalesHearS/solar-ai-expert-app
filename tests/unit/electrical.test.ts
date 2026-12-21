import { checkStringDesign, coldVoc, findStringDesign, hotVmp, stringLimits } from '../../src/engine';
import { DEMO_INVERTERS, DEMO_MODULES } from '../../src/fixtures/demo';

const m = DEMO_MODULES[0]!;
const inv5 = DEMO_INVERTERS[0]!;
const inv10 = DEMO_INVERTERS[1]!;
const temps = { minCellTempC: 10, maxCellTempC: 70 };

describe('string sizing', () => {
  it('computes cold Voc and hot Vmp from temperature coefficients', () => {
    expect(coldVoc(m, temps)).toBeCloseTo(49.6 * (1 + (-0.27 / 100) * (10 - 25)), 9);
    expect(hotVmp(m, temps)).toBeCloseTo(41.9 * (1 + (-0.35 / 100) * (70 - 25)), 9);
  });
  it('detects cold Voc exceedance', () => {
    const tooMany = { modulesPerString: 12, strings: 1, inverterCount: 1 };
    const codes = checkStringDesign(m, inv5, tooMany, temps).issues.map((i) => i.code);
    expect(codes).toContain('COLD_VOC_EXCEEDS_MAX');
  });
  it('detects hot Vmp below the MPPT window (MPPT mismatch)', () => {
    const tooFew = { modulesPerString: 3, strings: 1, inverterCount: 1 };
    expect(checkStringDesign(m, inv10, tooFew, temps).issues.map((i) => i.code)).toContain('HOT_VMP_BELOW_MPPT');
  });
  it('detects MPPT current exceedance', () => {
    const d = { modulesPerString: 8, strings: 4, inverterCount: 1 }; // 2 strings per MPPT × 13.13 A > 16 A? inv5 allows 1 string/MPPT
    const codes = checkStringDesign(m, inv5, d, temps).issues.map((i) => i.code);
    expect(codes).toContain('MPPT_STRING_COUNT');
    expect(codes).toContain('MPPT_CURRENT_EXCEEDED');
  });
  it('detects DC/AC ratio above the datasheet maximum', () => {
    const d = { modulesPerString: 10, strings: 2, inverterCount: 1 }; // 11 kWp on 5 kW
    expect(checkStringDesign(m, inv5, d, temps).issues.map((i) => i.code)).toContain('DC_AC_RATIO_HIGH');
  });
  it('finds a valid equal-string design and returns null when impossible', () => {
    const { min, max } = stringLimits(m, inv5, temps);
    expect(min).toBeGreaterThanOrEqual(1);
    expect(max).toBeGreaterThanOrEqual(min);
    const d = findStringDesign(m, inv5, 10, 1, temps);
    expect(d).not.toBeNull();
    expect(checkStringDesign(m, inv5, d!, temps).issues.filter((i) => i.severity === 'error')).toEqual([]);
    expect(findStringDesign(m, inv5, 1, 1, temps)).toBeNull(); // 1 module cannot reach the MPPT minimum
  });
});
