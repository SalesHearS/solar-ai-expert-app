import { intervalBalance, monthlyScenario, simulateBess, bessUnitsForBackup } from '../../src/engine';
import { DEMO_BESS } from '../../src/fixtures/demo';

const inv = { acKw: 5, efficiencyPct: 100 };

describe('interval energy balance', () => {
  it('PV greater than load: self ≤ load and export ≥ 0, balance closes', () => {
    const pv = [0, 2, 4, 6, 3, 0];
    const load = [1, 1, 1, 1, 1, 1];
    const b = intervalBalance(pv, load, 60, inv);
    b.self.forEach((s, i) => { expect(s).toBeLessThanOrEqual(load[i]!); expect(b.gridExport[i]).toBeGreaterThanOrEqual(0); });
    expect(b.totals.pvAc).toBeCloseTo(b.totals.self + b.totals.gridExport, 9);
    expect(b.totals.load).toBeCloseTo(b.totals.self + b.totals.gridImport, 9);
    expect(b.issues).toEqual([]);
  });
  it('applies inverter AC clipping', () => {
    const b = intervalBalance([7], [10], 60, inv);
    expect(b.pvAc[0]).toBe(5);
    expect(b.totals.clipped).toBe(2);
  });
  it('handles zero load: everything is exported, self-sufficiency undefined', () => {
    const b = intervalBalance([1, 2], [0, 0], 60, inv);
    expect(b.totals.self).toBe(0);
    expect(b.totals.gridExport).toBe(3);
    expect(b.selfSufficiencyRatio).toBeNull();
  });
  it('15-minute data clips at acKw × 0.25 h', () => {
    const b = intervalBalance([2], [0], 15, inv);
    expect(b.pvAc[0]).toBe(1.25);
  });
  it('rejects negative energy and mismatched series', () => {
    expect(intervalBalance([-1], [1], 60, inv).issues.map((i) => i.code)).toContain('NEGATIVE_ENERGY');
    expect(intervalBalance([1, 2], [1], 60, inv).issues.map((i) => i.code)).toContain('SERIES_LENGTH_MISMATCH');
  });
});

describe('monthly-only scenario', () => {
  it('one bill without hourly load: self-use is marked UNVERIFIED', () => {
    const s = monthlyScenario(Array(12).fill(500), Array(12).fill(400), 0.5);
    expect(s.state).toBe('UNVERIFIED');
    expect(s.issues.map((i) => i.code)).toContain('SELF_USE_UNVERIFIED');
    expect(s.monthlySelfKwh[0]).toBe(200);
  });
});

describe('BESS simulation', () => {
  const spec = DEMO_BESS[0]!;
  const pv = [0, 0, 6, 6, 6, 0, 0, 0];
  const load = [2, 2, 1, 1, 1, 3, 3, 3];
  it('conserves energy and stays inside SOC limits', () => {
    const r = simulateBess(pv, load, 60, spec, { initialSocPct: 20, reservePct: 20, ageYears: 0 });
    expect(r.ok).toBe(true);
    const t = r.totals;
    expect(t.pvAc).toBeCloseTo(t.directSelf + t.charge + t.gridExport, 9);
    expect(t.load).toBeCloseTo(t.directSelf + t.discharge + t.gridImport, 9);
    expect(t.charge - t.discharge - t.losses).toBeCloseTo(t.deltaStored, 9);
    for (const s of r.socKwh) { expect(s).toBeGreaterThanOrEqual(r.capacityKwh * 0.2 - 1e-9); expect(s).toBeLessThanOrEqual(r.capacityKwh * 0.95 + 1e-9); }
    for (const c of r.chargeKwh) expect(c).toBeLessThanOrEqual(spec.maxChargeKw + 1e-9);
  });
  it('follows SOC_next = SOC + charge·ηc·dt − discharge/ηd·dt', () => {
    const r = simulateBess([5, 0], [0, 2], 60, spec, { initialSocPct: 20, reservePct: 10, ageYears: 0 });
    expect(r.socKwh[0]).toBeCloseTo(2 + 5 * 0.96, 9);
    expect(r.socKwh[1]).toBeCloseTo(2 + 5 * 0.96 - 2 / 0.96, 9);
    const capped = simulateBess([20], [0], 60, spec, { initialSocPct: 90, reservePct: 10, ageYears: 0 });
    expect(capped.socKwh[0]).toBeCloseTo(9.5, 9); // max SOC 95 %
  });
  it('rejects an initial SOC outside bounds, or clamps with a reason when asked', () => {
    expect(simulateBess(pv, load, 60, spec, { initialSocPct: 99, reservePct: 20, ageYears: 0 }).issues.map((i) => i.code)).toContain('BESS_INITIAL_SOC_OUT_OF_BOUNDS');
    const c = simulateBess(pv, load, 60, spec, { initialSocPct: 5, reservePct: 20, ageYears: 0, clampInitialSoc: true });
    expect(c.ok).toBe(true);
    expect(c.issues.map((i) => i.code)).toContain('BESS_INITIAL_SOC_CLAMPED');
  });
  it('applies calendar degradation', () => {
    const r = simulateBess(pv, load, 60, spec, { initialSocPct: 50, reservePct: 20, ageYears: 5 });
    expect(r.capacityKwh).toBeCloseTo(10 * 0.98 ** 5, 9);
  });
  it('sizes units for a backup objective by energy and power', () => {
    expect(bessUnitsForBackup(spec, 3, 4, 50)).toBe(Math.ceil(12 / (10 * 0.4 * 0.96)));
    expect(bessUnitsForBackup(spec, 12, 0.1, 50)).toBe(3); // power-limited: 12 kW / 5 kW
  });
});
