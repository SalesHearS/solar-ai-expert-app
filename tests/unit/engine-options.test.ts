import { generateOptions, type EngineInput } from '../../src/engine';
import { buildEngineInput, monthlyLoadFromBills } from '../../src/domain/survey';
import { DEMO_BESS, DEMO_BOS_SKU, DEMO_INVERTERS, DEMO_MODULES, DEMO_MOUNTING_SKU, DEMO_PRICEBOOK, DEMO_TARIFF_TIERED, DEFAULT_FINANCE, DEFAULT_TEMPS } from '../../src/fixtures/demo';
import { syntheticHourlyProfile, flatHourlyFromMonthly } from '../../src/engine/yieldModel';
import { surveyFor } from './helpers';

function input(over: Partial<EngineInput> = {}, surveyOver = {}): EngineInput {
  const { input } = buildEngineInput({ survey: surveyFor('L', 'u', '2026-12-21T03:00:00Z', surveyOver), asOfDate: '2026-12-21', catalog: { modules: DEMO_MODULES, inverters: DEMO_INVERTERS, bess: DEMO_BESS, mountingSkuPerModule: DEMO_MOUNTING_SKU, bosSkuPerKwp: DEMO_BOS_SKU }, pricebook: DEMO_PRICEBOOK, tariff: DEMO_TARIFF_TIERED, finance: DEFAULT_FINANCE, temps: DEFAULT_TEMPS, hourlyPvPerKwp: null });
  return { ...input, ...over };
}

describe('three options', () => {
  it('generates Economy, Balanced and Premium from technically valid candidates', () => {
    const out = generateOptions(input());
    expect(out.blocked).toBe(false);
    expect(out.options.map((o) => o.tier)).toEqual(['economy', 'balanced', 'premium']);
    for (const o of out.options) {
      const c = o.candidate!;
      expect(c.moduleCount).toBeGreaterThan(0);
      expect(c.dcKwp).toBeCloseTo((c.moduleCount * c.module.stcWp) / 1000, 9);
      expect(c.capex.totalVnd).toBeGreaterThan(0);
      expect(c.selfUseState).toBe('UNVERIFIED'); // monthly bills only
      expect(o.explanation.length).toBeGreaterThan(0);
    }
    const [eco, bal, prem] = out.options.map((o) => o.candidate!);
    // Balanced: within 10% of the best NPV (which is at least Economy's and Premium's NPV)
    expect(bal!.finance.npvVnd).toBeGreaterThanOrEqual(0.9 * Math.max(eco!.finance.npvVnd, prem!.finance.npvVnd));
    expect(prem!.dcKwp).toBeGreaterThanOrEqual(bal!.dcKwp);
    expect(out.missingData.join(' ')).toMatch(/Hourly/);
  });
  it('is deterministic', () => {
    expect(JSON.stringify(generateOptions(input()))).toBe(JSON.stringify(generateOptions(input())));
  });
  it('respects the budget for Economy, and says so when nothing fits', () => {
    const all = generateOptions(input());
    const budget = all.options[1]!.candidate!.capex.totalVnd;
    const goals = (b: number) => ({ goals: { budgetVnd: b, priority: 'savings' as const, criticalLoadKw: null, backupHours: null, wantsExpansion: false } });
    expect(generateOptions(input(goals(budget))).options[0]!.candidate!.capex.totalVnd).toBeLessThanOrEqual(budget);
    const tiny = generateOptions(input(goals(1_000_000)));
    expect(tiny.issues.map((i) => i.code)).toContain('BUDGET_TOO_LOW');
    expect(tiny.options[0]!.explanation[0]).toMatch(/No valid design fits the budget/);
  });
  it('proposes a battery only for a stated backup objective', () => {
    expect(generateOptions(input()).options[2]!.candidate!.bess).toBeNull();
    const out = generateOptions(input({ goals: { budgetVnd: null, priority: 'backup', criticalLoadKw: 2, backupHours: 4, wantsExpansion: false } }));
    expect(out.options[2]!.candidate!.bess).not.toBeNull();
    expect(out.options[2]!.candidate!.capex.totalVnd).toBeGreaterThan(out.options[1]!.candidate!.capex.totalVnd);
  });
  it('blocks without a pricebook, without bills, without yield, and with an invalid roof', () => {
    expect(generateOptions(input({ pricebook: null })).issues.map((i) => i.code)).toContain('PRICEBOOK_MISSING');
    expect(generateOptions(input({ pricebook: { ...DEMO_PRICEBOOK, validTo: '2026-01-31' } })).blocked).toBe(true);
    expect(generateOptions(input({ load: { monthlyKwh: Array(12).fill(0), billsCount: 0, hourlyKwh: null } })).issues.map((i) => i.code)).toContain('NO_BILLS');
    expect(generateOptions(input({ planeYields: [] })).issues.map((i) => i.code)).toContain('YIELD_MISSING');
    const bad = input();
    bad.planes = [{ ...bad.planes[0]!, tiltDeg: 91 }];
    expect(generateOptions(bad).blocked).toBe(true);
  });
  it('zero load: no savings counted (no export revenue)', () => {
    const out = generateOptions(input({ load: { monthlyKwh: Array(12).fill(0), billsCount: 1, hourlyKwh: null } }));
    expect(out.blocked).toBe(false);
    for (const o of out.options) expect(o.candidate!.year1SavingsVnd).toBe(0);
  });
  it('with hourly load and PV shape the self-use is computed per hour and never exceeds load', () => {
    const base = input();
    const monthlyPerKwp = base.planeYields[0]!.yieldSource.monthlyKwhPerKwp;
    const shape = syntheticHourlyProfile(monthlyPerKwp).values;
    const load = flatHourlyFromMonthly(Array(12).fill(600));
    const out = generateOptions({ ...base, hourlyPvPerKwp: shape, load: { ...base.load, hourlyKwh: load } });
    const c = out.options[1]!.candidate!;
    expect(c.annualSelfKwh).toBeLessThanOrEqual(load.reduce((a, v) => a + v, 0) + 1e-6);
    expect(c.annualSelfKwh + c.annualExportKwh).toBeCloseTo(c.annualPvKwh, 3);
    expect(c.selfUseState).toBe('DEMO'); // synthetic yield stays labelled
  });
});

describe('bills to monthly load', () => {
  it('spreads a bill across months by days and fills missing months with a labelled assumption', () => {
    const r = monthlyLoadFromBills([{ id: '1', periodStart: '2026-01-15', periodEnd: '2026-02-14', kwh: 310, totalVnd: 1, tariffId: 'x', source: 'manual', ocrConfidence: null, confirmedBy: 'u', confirmedAt: 'x' }]);
    expect(r.load.billsCount).toBe(1);
    expect(r.load.monthlyKwh[0]).toBeCloseTo(17 * 10 + 14 * 10, 6); // 17 billed days + 14 estimated days at 10 kWh/day
    expect(r.filledMonths).toEqual([3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    expect(r.assumption).toMatch(/average daily consumption/);
  });
  it('excludes unconfirmed OCR bills', () => {
    const r = monthlyLoadFromBills([{ id: '1', periodStart: '2026-01-01', periodEnd: '2026-01-31', kwh: 500, totalVnd: 1, tariffId: 'x', source: 'ocr', ocrConfidence: 0.9, confirmedBy: null, confirmedAt: null }]);
    expect(r.load.billsCount).toBe(0);
    expect(r.issues.map((i) => i.code)).toContain('BILLS_EXCLUDED');
  });
});
