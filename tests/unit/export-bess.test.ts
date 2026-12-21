import { annualChargeFromHourly, bankOf, cashflows, generateOptions, intervalBalance, monthlyEnergyCharge, simulateBess, type EngineInput } from '../../src/engine';
import { buildEngineInput } from '../../src/domain/survey';
import { syntheticHourlyProfile } from '../../src/engine/yieldModel';
import { DEMO_BESS, DEMO_BOS_SKU, DEMO_INVERTERS, DEMO_MODULES, DEMO_MOUNTING_SKU, DEMO_PRICEBOOK, DEMO_TARIFF_TIERED, DEFAULT_FINANCE, DEFAULT_TEMPS } from '../../src/fixtures/demo';
import { surveyFor } from './helpers';

const spec = DEMO_BESS[0]!;

function input(over: Partial<EngineInput> = {}): EngineInput {
  const { input } = buildEngineInput({ survey: surveyFor('L', 'u', '2026-12-21T03:00:00Z'), asOfDate: '2026-12-21', catalog: { modules: DEMO_MODULES, inverters: DEMO_INVERTERS, bess: DEMO_BESS, mountingSkuPerModule: DEMO_MOUNTING_SKU, bosSkuPerKwp: DEMO_BOS_SKU }, pricebook: DEMO_PRICEBOOK, tariff: DEMO_TARIFF_TIERED, finance: DEFAULT_FINANCE, temps: DEFAULT_TEMPS, hourlyPvPerKwp: null });
  return { ...input, ...over };
}

describe('export limit and curtailment', () => {
  it('zero-export curtails all surplus and conserves energy', () => {
    const b = intervalBalance([0, 3, 5, 1], [1, 1, 1, 1], 60, { acKw: 10, efficiencyPct: 100, exportLimitKw: 0 });
    expect(b.issues).toEqual([]);
    expect(b.gridExport).toEqual([0, 0, 0, 0]);
    expect(b.totals.curtailed).toBeCloseTo(6, 9);
    expect(b.totals.self).toBeCloseTo(3, 9);
    expect(b.totals.pvDc).toBeCloseTo(b.totals.pvAc + b.totals.curtailed + b.totals.clipped + b.totals.conversionLoss, 9);
  });
  it('a partial export cap exports up to the cap per interval', () => {
    const b = intervalBalance([6], [1], 30, { acKw: 20, efficiencyPct: 100, exportLimitKw: 4 }); // cap 2 kWh in 30 min
    expect(b.gridExport[0]).toBeCloseTo(2, 9);
    expect(b.totals.curtailed).toBeCloseTo(3, 9);
  });
  it('rejects a negative export limit', () => {
    expect(intervalBalance([1], [1], 60, { acKw: 5, efficiencyPct: 100, exportLimitKw: -1 }).issues.map((i) => i.code)).toContain('EXPORT_LIMIT_INVALID');
  });
  it('zero-export in the monthly path keeps savings and reports curtailment instead of export', () => {
    const free = generateOptions(input());
    const zero = generateOptions(input({ exportLimitKw: 0 }));
    const a = free.options[2]!.candidate!;
    const z = zero.options[2]!.candidate!;
    expect(z.year1SavingsVnd).toBe(a.year1SavingsVnd);
    expect(z.annualExportKwh).toBe(0);
    expect(z.annualCurtailedKwh).toBeCloseTo(a.annualExportKwh, 6);
    expect(zero.options[2]!.explanation.join(' ')).toMatch(/Zero-export/);
  });
  it('warns that the export/curtailment split is unknown with a partial cap and no interval data', () => {
    expect(generateOptions(input({ exportLimitKw: 2 })).issues.map((i) => i.code)).toContain('EXPORT_SPLIT_UNVERIFIED');
  });
});

describe('battery bank dispatch', () => {
  it('scales capacity and power, not SOC limits', () => {
    const b = bankOf(spec, 3);
    expect(b.usableKwh).toBe(spec.usableKwh * 3);
    expect(b.maxChargeKw).toBe(spec.maxChargeKw * 3);
    expect(b.minSocPct).toBe(spec.minSocPct);
  });
  it('conserves energy with a zero-export cap and curtails what the battery cannot take', () => {
    const pv = [0, 0, 8, 8, 8, 0, 0];
    const load = [1, 1, 1, 1, 1, 2, 2];
    const r = simulateBess(pv, load, 60, spec, { initialSocPct: 10, reservePct: 10, ageYears: 0, exportLimitKw: 0 });
    expect(r.ok).toBe(true);
    expect(r.totals.gridExport).toBe(0);
    expect(r.totals.curtailed).toBeGreaterThan(0);
    expect(r.totals.pvAc).toBeCloseTo(r.totals.directSelf + r.totals.charge + r.totals.gridExport + r.totals.curtailed, 9);
  });
  it('rejects negative energy values', () => {
    expect(simulateBess([-1], [1], 60, spec, { initialSocPct: 50, reservePct: 10, ageYears: 0 }).issues.map((i) => i.code)).toContain('NEGATIVE_ENERGY');
  });
});

describe('battery in finance', () => {
  const base = { years: 12, year1SavingsVnd: 0, priceEscalationPct: 0, pvDegradationPctPerYear: 0, opexYear1Vnd: 0, opexEscalationPct: 0, replacements: [] };
  it('fades battery savings with degradation and resets after replacement', () => {
    const f = cashflows({ ...base, bess: { year1SavingsVnd: 1_000_000, degradationPctPerYear: 10, replacementYear: 10 }, replacements: [{ year: 10, costVnd: 5_000_000, label: 'battery' }] });
    expect(f[0]).toBe(1_000_000);
    expect(f[1]).toBe(900_000);
    expect(f[9]).toBe(Math.round(1_000_000 * 0.9 ** 9) - 5_000_000);
    expect(f[10]).toBe(1_000_000); // year 11: new battery
    expect(f[11]).toBe(900_000);
  });
});

describe('hourly billing', () => {
  it('bills flat and tiered tariffs per calendar month from 8760 hourly values', () => {
    const hourly = Array.from({ length: 8760 }, () => 1);
    const days = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
    expect(annualChargeFromHourly(DEMO_TARIFF_TIERED, hourly)).toBe(days.reduce((a, d) => a + monthlyEnergyCharge(DEMO_TARIFF_TIERED, d * 24), 0));
  });
});

describe('premium battery choice', () => {
  it('backup objective: battery with hourly SOC dispatch summary, labelled UNVERIFIED without interval data', () => {
    const out = generateOptions(input({ goals: { budgetVnd: null, priority: 'backup', criticalLoadKw: 2, backupHours: 4, wantsExpansion: false } }));
    const c = out.options[2]!.candidate!;
    expect(c.bess).not.toBeNull();
    expect(c.bessDispatch!.state).toBe('UNVERIFIED');
    expect(c.bessDispatch!.avgSocByHourKwh).toHaveLength(24);
    expect(c.bessDispatch!.annualDischargeKwh).toBeGreaterThan(0);
    expect(c.bessDispatch!.annualDischargeKwh).toBeLessThan(c.bessDispatch!.annualChargeKwh);
    expect(c.finance.flows).toHaveLength(DEFAULT_FINANCE.years);
  });
  it('with interval data a battery is proposed only when it adds NPV, and the explanation says which', () => {
    const shape = syntheticHourlyProfile(Array(12).fill(120)).values;
    const evening = Array.from({ length: 8760 }, (_, i) => ((i % 24) >= 18 && (i % 24) < 23 ? 3 : 0.4));
    const out = generateOptions(input({ hourlyPvPerKwp: shape, load: { monthlyKwh: [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31].map((d) => d * (3 * 5 + 0.4 * 19)), billsCount: 12, hourlyKwh: evening } }));
    const prem = out.options[2]!;
    if (prem.candidate!.bess) expect(prem.candidate!.bessDispatch!.incrementalNpvVnd).toBeGreaterThan(0);
    else expect(prem.explanation.join(' ')).toMatch(/would not pay/);
  });
});
