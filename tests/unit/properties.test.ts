/**
 * Property-based tests (fast-check): invariants that must hold for every input, not just the golden cases.
 * Seeds are fixed so CI runs are reproducible.
 */
import fc from 'fast-check';
import { allocateStringable, cashflows, generateOptions, intervalBalance, irr, monthlyEnergyCharge, npv, packModules, rectsOverlap, roundVnd, simulateBess, stringableCounts, zonedTimeToUtc, localParts, type EngineInput } from '../../src/engine';
import { canonicalJson } from '../../src/domain/canonical';
import { buildEngineInput } from '../../src/domain/survey';
import { DEMO_BESS, DEMO_BOS_SKU, DEMO_INVERTERS, DEMO_MODULES, DEMO_MOUNTING_SKU, DEMO_PRICEBOOK, DEMO_TARIFF_TIERED, DEFAULT_FINANCE, DEFAULT_TEMPS } from '../../src/fixtures/demo';
import { surveyFor } from './helpers';

const cfg = { seed: 20261221, numRuns: 200 };
const energy = fc.double({ min: 0, max: 50, noNaN: true, noDefaultInfinity: true });

describe('properties: energy balance', () => {
  it('closes energy, never self-consumes more than PV or load, and respects the export cap', () => {
    fc.assert(fc.property(fc.array(fc.tuple(energy, energy), { minLength: 1, maxLength: 96 }), fc.double({ min: 0.5, max: 30, noNaN: true }), fc.double({ min: 80, max: 100, noNaN: true }), fc.option(fc.double({ min: 0, max: 20, noNaN: true })), fc.constantFrom(15, 30, 60), (pairs, acKw, eff, cap, dt) => {
      const pv = pairs.map((p) => p[0]);
      const load = pairs.map((p) => p[1]);
      const b = intervalBalance(pv, load, dt, { acKw, efficiencyPct: eff, exportLimitKw: cap });
      expect(b.issues.filter((i) => i.severity === 'error')).toEqual([]);
      const tol = 1e-6 * Math.max(1, b.totals.pvDc, b.totals.load);
      expect(Math.abs(b.totals.pvDc - b.totals.pvAc - b.totals.clipped - b.totals.conversionLoss - b.totals.curtailed)).toBeLessThanOrEqual(tol);
      b.self.forEach((s, i) => {
        expect(s).toBeLessThanOrEqual(load[i]! + 1e-9);
        expect(s).toBeLessThanOrEqual(b.pvAc[i]! + 1e-9);
        expect(b.pvAc[i]!).toBeLessThanOrEqual(acKw * (dt / 60) + 1e-9);
        if (cap !== null) expect(b.gridExport[i]!).toBeLessThanOrEqual(cap * (dt / 60) + 1e-9);
      });
    }), cfg);
  });
});

describe('properties: battery dispatch', () => {
  const spec = DEMO_BESS[0]!;
  it('keeps SOC in bounds, closes energy and never exports above the cap', () => {
    fc.assert(fc.property(fc.array(fc.tuple(energy, energy), { minLength: 1, maxLength: 72 }), fc.integer({ min: 10, max: 95 }), fc.integer({ min: 10, max: 60 }), fc.option(fc.double({ min: 0, max: 10, noNaN: true })), (pairs, soc0, reserve, cap) => {
      const r = simulateBess(pairs.map((p) => p[0]), pairs.map((p) => p[1]), 60, spec, { initialSocPct: soc0, reservePct: reserve, ageYears: 0, exportLimitKw: cap });
      expect(r.ok).toBe(true);
      const maxStore = (r.capacityKwh * spec.maxSocPct) / 100;
      const floor = Math.min((r.capacityKwh * Math.max(spec.minSocPct, reserve)) / 100, (r.capacityKwh * soc0) / 100);
      for (const s of r.socKwh) { expect(s).toBeLessThanOrEqual(maxStore + 1e-6); expect(s).toBeGreaterThanOrEqual(floor - 1e-6); }
      r.chargeKwh.forEach((c, i) => { expect(c).toBeLessThanOrEqual(spec.maxChargeKw + 1e-9); expect(r.dischargeKwh[i]!).toBeLessThanOrEqual(spec.maxDischargeKw + 1e-9); });
      if (cap !== null) for (const e of r.gridExport) expect(e).toBeLessThanOrEqual(cap + 1e-9);
      expect(r.totals.charge - r.totals.discharge - r.totals.losses - r.totals.deltaStored).toBeCloseTo(0, 6);
    }), cfg);
  });
});

describe('properties: geometry', () => {
  it('placements stay inside the setback rectangle, never overlap each other or obstacles', () => {
    fc.assert(fc.property(fc.double({ min: 2, max: 25, noNaN: true }), fc.double({ min: 2, max: 15, noNaN: true }), fc.double({ min: 0, max: 1, noNaN: true }), fc.array(fc.record({ x: fc.double({ min: 0, max: 20, noNaN: true }), y: fc.double({ min: 0, max: 12, noNaN: true }), w: fc.double({ min: 0.2, max: 3, noNaN: true }), h: fc.double({ min: 0.2, max: 3, noNaN: true }) }), { maxLength: 3 }), (L, W, setback, obstacles) => {
      const r = packModules({ kind: 'rect', lengthM: L, widthM: W }, { moduleLengthM: 2.278, moduleWidthM: 1.134, setbackM: setback, moduleGapM: 0.02, rowGapM: 0.3, obstacles, corridors: [] });
      expect(r.count).toBe(r.placements.length);
      for (const p of r.placements) {
        expect(p.x).toBeGreaterThanOrEqual(setback - 1e-9);
        expect(p.y).toBeGreaterThanOrEqual(setback - 1e-9);
        expect(p.x + p.w).toBeLessThanOrEqual(L - setback + 1e-9);
        expect(p.y + p.h).toBeLessThanOrEqual(W - setback + 1e-9);
        for (const o of obstacles) expect(rectsOverlap(p, o)).toBe(false);
      }
      for (let i = 0; i < r.placements.length; i++) for (let j = i + 1; j < r.placements.length; j++) expect(rectsOverlap(r.placements[i]!, r.placements[j]!)).toBe(false);
    }), { ...cfg, numRuns: 80 });
  });
});

describe('properties: stringing', () => {
  it('allocations sum to n, respect plane capacity and are wireable as equal strings', () => {
    fc.assert(fc.property(fc.integer({ min: 1, max: 60 }), fc.array(fc.integer({ min: 0, max: 30 }), { minLength: 1, maxLength: 4 }), fc.integer({ min: 2, max: 8 }), fc.integer({ min: 0, max: 8 }), (n, maxes, min, extra) => {
      const lim = { min, max: min + extra };
      const planes = maxes.map((m, i) => ({ id: `P${i}`, max: m, specific: 1000 + i }));
      const a = allocateStringable(n, planes, lim);
      if (a === null) return;
      expect(a.reduce((s, x) => s + x.modules, 0)).toBe(n);
      for (const x of a) {
        expect(x.modules).toBeLessThanOrEqual(planes.find((p) => p.id === x.planeId)!.max);
        if (x.modules > 0) expect(stringableCounts(x.modules, lim)).toContain(x.modules);
      }
    }), cfg);
  });
});

describe('properties: money', () => {
  it('rounding gives integers; cash flows are integers; NPV falls as the discount rate rises for positive flows', () => {
    fc.assert(fc.property(fc.double({ min: -1e12, max: 1e12, noNaN: true }), (v) => { const r = roundVnd(v); expect(Number.isInteger(r)).toBe(true); expect(Math.abs(r - v)).toBeLessThanOrEqual(0.5); }), cfg);
    fc.assert(fc.property(fc.integer({ min: 1_000_000, max: 2_000_000_000 }), fc.integer({ min: 100_000, max: 400_000_000 }), fc.integer({ min: 1, max: 25 }), fc.double({ min: 0, max: 5, noNaN: true }), (capex, s1, years, esc) => {
      const flows = cashflows({ years, year1SavingsVnd: s1, priceEscalationPct: esc, pvDegradationPctPerYear: 0.5, opexYear1Vnd: 0, opexEscalationPct: 0, replacements: [] });
      expect(flows.every(Number.isInteger)).toBe(true);
      expect(npv(5, capex, flows)).toBeGreaterThanOrEqual(npv(10, capex, flows));
      const r = irr(capex, flows);
      // the reported IRR is rounded to 0.0001 percentage points, so NPV at it is within ~1e-4 of CAPEX of zero
      if (r.irrPct !== null) expect(Math.abs(npv(r.irrPct, capex, flows))).toBeLessThanOrEqual(Math.max(5, capex * 1e-4));
    }), cfg);
  });
  it('tiered bills never fall when consumption rises', () => {
    fc.assert(fc.property(fc.double({ min: 0, max: 5000, noNaN: true }), fc.double({ min: 0, max: 500, noNaN: true }), (a, d) => {
      expect(monthlyEnergyCharge(DEMO_TARIFF_TIERED, a + d)).toBeGreaterThanOrEqual(monthlyEnergyCharge(DEMO_TARIFF_TIERED, a));
    }), cfg);
  });
});

describe('properties: time and hashing', () => {
  it('local wall time in Asia/Ho_Chi_Minh round-trips through UTC', () => {
    fc.assert(fc.property(fc.integer({ min: 2020, max: 2035 }), fc.integer({ min: 1, max: 12 }), fc.integer({ min: 1, max: 28 }), fc.integer({ min: 0, max: 23 }), fc.integer({ min: 0, max: 59 }), (y, mo, d, h, mi) => {
      const p = localParts(zonedTimeToUtc(y, mo, d, h, mi));
      expect([p.year, p.month, p.day, p.hour, p.minute]).toEqual([y, mo, d, h, mi]);
    }), cfg);
  });
  it('canonical JSON ignores key order', () => {
    fc.assert(fc.property(fc.dictionary(fc.string({ maxLength: 6 }), fc.jsonValue({ maxDepth: 2 })), (o) => {
      const reversed = Object.fromEntries(Object.entries(o).reverse());
      expect(canonicalJson(reversed)).toBe(canonicalJson(o));
    }), cfg);
  });
});

describe('properties: whole engine', () => {
  function input(L: number, W: number, kwh: number): EngineInput {
    const base = surveyFor('L', 'u', '2026-12-21T03:00:00Z');
    const survey = { ...base, roofPlanes: [{ ...base.roofPlanes[0]!, geometry: { kind: 'rect' as const, lengthM: L, widthM: W } }], bills: base.bills.map((b) => ({ ...b, kwh })) };
    return buildEngineInput({ survey, asOfDate: '2026-12-21', catalog: { modules: DEMO_MODULES, inverters: DEMO_INVERTERS, bess: DEMO_BESS, mountingSkuPerModule: DEMO_MOUNTING_SKU, bosSkuPerKwp: DEMO_BOS_SKU }, pricebook: DEMO_PRICEBOOK, tariff: DEMO_TARIFF_TIERED, finance: DEFAULT_FINANCE, temps: DEFAULT_TEMPS, hourlyPvPerKwp: null }).input;
  }
  it('every option is technically valid, fits the roof, and Economy respects any budget it can meet', () => {
    fc.assert(fc.property(fc.double({ min: 3, max: 14, noNaN: true }), fc.double({ min: 2.5, max: 8, noNaN: true }), fc.integer({ min: 0, max: 3000 }), fc.option(fc.integer({ min: 10_000_000, max: 300_000_000 })), (L, W, kwh, budget) => {
      const inp = input(L, W, kwh);
      inp.goals = { ...inp.goals, budgetVnd: budget };
      const out = generateOptions(inp);
      if (out.blocked) { expect(out.options.every((o) => o.candidate === null)).toBe(true); return; }
      const maxN = out.maxModulesByModule;
      for (const o of out.options) {
        const c = o.candidate!;
        expect(c.moduleCount).toBeLessThanOrEqual(maxN.find((m) => m.sku === c.module.sku)!.count);
        expect(c.stringPlan.planes.reduce((s, p) => s + p.modules, 0)).toBe(c.moduleCount);
        expect(c.annualSelfKwh).toBeLessThanOrEqual(c.annualPvKwh + 1e-6);
        expect(c.year1SavingsVnd).toBeGreaterThanOrEqual(0);
        expect(Number.isInteger(c.capex.totalVnd)).toBe(true);
      }
      const eco = out.options[0]!.candidate!;
      if (budget !== null && !out.issues.some((i) => i.code === 'BUDGET_TOO_LOW')) expect(eco.capex.totalVnd).toBeLessThanOrEqual(budget);
    }), { ...cfg, numRuns: 25 });
  });
});
