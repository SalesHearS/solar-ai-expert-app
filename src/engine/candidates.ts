/**
 * Candidate generation and ranking for the three preliminary options.
 *
 * Every candidate is a concrete, technically screened design: a module count that fits the measured
 * roof planes, an inverter configuration that passes the preliminary string checks, a BOM priced from the
 * approved pricebook, and a cash-flow model. Options are then selected by explicit objectives:
 *  - Economy:  shortest simple payback among candidates within the customer's budget.
 *  - Balanced: highest NPV (no export revenue is counted, so oversizing is penalised naturally).
 *  - Premium:  largest roof-fitting array that still passes checks, plus BESS only when the customer has a
 *              backup objective with stated critical load and hours, and a BESS is in the catalog.
 */
import { issue, hasErrors, type EngineIssue, type VerificationState } from './issues';
import type { BessSpec, InverterSpec, ModuleSpec } from './equipment';
import { packModules, type Rect } from './geometry';
import { validateRoofPlane, type RoofPlaneInput } from './roof';
import { designMultiPlane, stringLimits, stringableCounts, type MultiPlaneDesign, type SiteTemperatures, type StringDesign } from './electrical';
import { flatHourlyFromMonthly, monthlyProduction, syntheticHourlyProfile, type YieldSource } from './yieldModel';
import { intervalBalance, monthlyScenario } from './energy';
import { checkPricebook, priceOf, type Pricebook } from './pricebook';
import { computeCapex, sensitivity, summarise, type BomLine, type CapexResult, type CashflowInput, type FinanceSummary, type SensitivityRow } from './finance';
import { annualChargeFromHourly, monthlyEnergyCharge, validateTariff, type Tariff } from './tariff';
import { bankOf, bessUnitsForBackup, simulateBess } from './bess';
import { ENGINE_VERSION } from './version';

export interface Goals {
  budgetVnd: number | null;
  priority: 'savings' | 'balanced' | 'backup';
  criticalLoadKw: number | null;
  backupHours: number | null;
  wantsExpansion: boolean;
}

export interface FinanceAssumptions {
  years: number;
  discountRatePct: number;
  /** Electricity-price escalation scenario, clearly labelled as a scenario. */
  priceEscalationPct: number;
  pvDegradationPctPerYear: number;
  opexPctOfCapexPerYear: number;
  opexEscalationPct: number;
  inverterReplacementYear: number | null;
  /** Year (end of) in which a battery is replaced at today's price; null = no replacement in the period. */
  bessReplacementYear?: number | null;
  contingencyPct: number;
  approvedDiscountVnd: number;
  /** Share of monthly load assumed to occur during PV hours when no interval data exists (scenario). */
  assumedDaytimeLoadShare: number;
}

export interface LoadData {
  /** 12 monthly kWh values (Jan..Dec). Missing months must be filled by the caller with an explicit method. */
  monthlyKwh: number[];
  billsCount: number;
  /** Optional hourly interval load for one year (8760 values, kWh). */
  hourlyKwh: number[] | null;
}

export interface PlaneYield { planeId: string; yieldSource: YieldSource }

export interface EngineInput {
  asOfDate: string;
  planes: RoofPlaneInput[];
  planeYields: PlaneYield[];
  /** Optional hourly PV shape per kWp (8760 values) from PVGIS hourly; enables verified interval balance. */
  hourlyPvPerKwp: number[] | null;
  modules: ModuleSpec[];
  inverters: InverterSpec[];
  bess: BessSpec[];
  /** Optional per-module mounting kit SKU and per-kWp balance-of-system SKU priced in the pricebook. */
  mountingSkuPerModule: string | null;
  bosSkuPerKwp: string | null;
  pricebook: Pricebook | null;
  tariff: Tariff;
  load: LoadData;
  goals: Goals;
  finance: FinanceAssumptions;
  temps: SiteTemperatures;
  /** Grid export cap at the connection point in kW: 0 = zero-export, null/undefined = no cap. */
  exportLimitKw?: number | null;
  packing: { moduleGapM: number; rowGapM: number };
}

export interface Candidate {
  module: ModuleSpec;
  moduleCount: number;
  dcKwp: number;
  inverter: InverterSpec;
  inverterCount: number;
  strings: StringDesign;
  /** Per-plane string/MPPT wiring: planes of different orientation never share an MPPT. */
  stringPlan: MultiPlaneDesign;
  bess: { spec: BessSpec; units: number } | null;
  perPlane: Array<{ planeId: string; modules: number; kwp: number }>;
  /** Preliminary module placements per plane (metres in the roof plane), for layout drawings. */
  layout: Array<{ planeId: string; orientation: 'portrait' | 'landscape' | 'none'; placements: Rect[] }>;
  annualPvKwh: number;
  monthlyPvKwh: number[];
  annualSelfKwh: number;
  annualExportKwh: number;
  /** PV energy thrown away because of the export limit (0 when there is no limit). */
  annualCurtailedKwh: number;
  /** Share of the annual load met by PV (and battery) on site. */
  selfSufficiencyRatio: number | null;
  selfConsumptionRatio: number | null;
  selfUseState: VerificationState;
  year1SavingsVnd: number;
  bessDispatch: BessDispatchSummary | null;
  capex: CapexResult;
  finance: FinanceSummary;
  sensitivity: SensitivityRow[];
}

export interface BessDispatchSummary {
  units: number;
  capacityKwh: number;
  reservePct: number;
  annualChargeKwh: number;
  annualDischargeKwh: number;
  lossesKwh: number;
  /** Year-1 bill savings attributable to the battery alone (in addition to the PV savings). */
  year1SavingsVnd: number;
  incrementalNpvVnd: number;
  /** Average stored energy (kWh) for each hour of the day over the year, for charts. */
  avgSocByHourKwh: number[];
  state: VerificationState;
}

export type OptionTier = 'economy' | 'balanced' | 'premium';

export interface Option {
  tier: OptionTier;
  candidate: Candidate | null;
  objective: string;
  explanation: string[];
}

export interface EngineOutput {
  engineVersion: string;
  options: Option[];
  candidatesEvaluated: number;
  validCandidates: number;
  maxModulesByModule: Array<{ sku: string; count: number }>;
  yieldState: VerificationState;
  selfUseState: VerificationState;
  issues: EngineIssue[];
  blocked: boolean;
  missingData: string[];
}

const sum = (a: readonly number[]) => a.reduce((s, v) => s + v, 0);

function worstState(states: VerificationState[]): VerificationState {
  const order: VerificationState[] = ['BLOCKED_REAL_DATA', 'DEMO', 'UNVERIFIED', 'VERIFIED'];
  for (const s of order) if (states.includes(s)) return s;
  return 'VERIFIED';
}

/**
 * Build an allocator for a fixed set of planes and string limits: allocate n modules to planes, best specific yield
 * first, so that every plane's count can be wired as equal strings within the string-length limits. The reachable
 * sums are computed once (O(planes × capacity × options)); each call is then O(planes × options).
 */
export function makeStringableAllocator(planes: Array<{ id: string; max: number; specific: number }>, limits: { min: number; max: number }): (n: number) => Array<{ planeId: string; modules: number }> | null {
  const sorted = [...planes].sort((a, b) => b.specific - a.specific || a.id.localeCompare(b.id));
  const options = sorted.map((p) => [...stringableCounts(p.max, limits)].sort((a, b) => b - a).concat(0));
  const cap = sorted.reduce((s, p) => s + p.max, 0);
  // reach[i][v] = v modules can be placed on planes i..end
  const reach: Uint8Array[] = Array.from({ length: sorted.length + 1 }, () => new Uint8Array(cap + 1));
  reach[sorted.length]![0] = 1;
  for (let i = sorted.length - 1; i >= 0; i--) {
    const next = reach[i + 1]!;
    const cur = reach[i]!;
    for (let v = 0; v <= cap; v++) if (next[v]) for (const c of options[i]!) if (v + c <= cap) cur[v + c] = 1;
  }
  return (n: number) => {
    if (n < 0 || n > cap || !reach[0]![n]) return null;
    let left = n;
    return sorted.map((p, i) => {
      const pick = options[i]!.find((c) => c <= left && reach[i + 1]![left - c] === 1) ?? 0;
      left -= pick;
      return { planeId: p.id, modules: pick };
    });
  };
}

/** One-off allocation (see makeStringableAllocator). */
export function allocateStringable(n: number, planes: Array<{ id: string; max: number; specific: number }>, limits: { min: number; max: number }): Array<{ planeId: string; modules: number }> | null {
  return makeStringableAllocator(planes, limits)(n);
}

export function generateOptions(input: EngineInput): EngineOutput {
  const issues: EngineIssue[] = [];
  const missingData: string[] = [];
  const planeIssues = input.planes.flatMap((p) => validateRoofPlane(p).map((i) => ({ ...i, message: `${p.label}: ${i.message}` })));
  issues.push(...planeIssues);
  if (input.planes.length === 0) issues.push(issue('NO_ROOF_PLANES', 'error', 'At least one roof plane is required.'));
  const skus = [...input.modules.map((m) => m.sku), ...input.inverters.map((i) => i.sku), ...(input.mountingSkuPerModule ? [input.mountingSkuPerModule] : []), ...(input.bosSkuPerKwp ? [input.bosSkuPerKwp] : [])];
  issues.push(...checkPricebook(input.pricebook, input.asOfDate, skus));
  issues.push(...validateTariff(input.tariff, input.asOfDate));
  if (input.load.billsCount < 1) { issues.push(issue('NO_BILLS', 'error', 'At least one electricity bill is required.')); missingData.push('Electricity bill (at least 1, 12 recommended)'); }
  else if (input.load.billsCount < 12) issues.push(issue('FEW_BILLS', 'warning', `Only ${input.load.billsCount} bill(s) provided; 12 are recommended. Missing months are estimated.`));
  if (input.load.monthlyKwh.length !== 12 || input.load.monthlyKwh.some((v) => !(v >= 0))) issues.push(issue('MONTHLY_LOAD_INVALID', 'error', 'Monthly load must have 12 non-negative values.'));
  if (sum(input.load.monthlyKwh) === 0) issues.push(issue('ZERO_LOAD', 'warning', 'Total load is zero: PV would produce no bill savings (no export revenue is counted).'));
  if (input.modules.length === 0) { issues.push(issue('NO_MODULES_IN_CATALOG', 'error', 'No approved PV modules in the catalog.')); missingData.push('Approved module datasheets'); }
  if (input.inverters.length === 0) { issues.push(issue('NO_INVERTERS_IN_CATALOG', 'error', 'No approved inverters in the catalog.')); missingData.push('Approved inverter datasheets'); }
  if (!input.mountingSkuPerModule) issues.push(issue('NO_MOUNTING_SKU', 'warning', 'No mounting kit priced: CAPEX excludes mounting.'));
  if (!input.bosSkuPerKwp) issues.push(issue('NO_BOS_SKU', 'warning', 'No balance-of-system item priced: CAPEX excludes cables/protection.'));
  const yields = new Map(input.planeYields.map((y) => [y.planeId, y.yieldSource]));
  for (const p of input.planes) {
    const y = yields.get(p.id);
    if (!y || y.state === 'BLOCKED_REAL_DATA') { issues.push(issue('YIELD_MISSING', 'error', `${p.label}: no PV yield source (PVGIS or sourced manual figure).`)); missingData.push(`PV yield for ${p.label}`); }
    else if (y.monthlyKwhPerKwp.length !== 12 || y.monthlyKwhPerKwp.some((v) => !(v >= 0))) issues.push(issue('YIELD_INVALID', 'error', `${p.label}: yield must be 12 non-negative monthly values.`));
  }
  const yieldState = worstState(input.planes.map((p) => yields.get(p.id)?.state ?? 'BLOCKED_REAL_DATA'));
  const hasInterval = !!(input.load.hourlyKwh && input.hourlyPvPerKwp && input.load.hourlyKwh.length === 8760 && input.hourlyPvPerKwp.length === 8760);
  const selfUseState: VerificationState = hasInterval ? (yieldState === 'VERIFIED' ? 'VERIFIED' : yieldState) : 'UNVERIFIED';
  if (!hasInterval) missingData.push('Hourly/15-minute load data (self-consumption is a scenario until provided)');

  const emptyOut = (): EngineOutput => ({ engineVersion: ENGINE_VERSION, options: (['economy', 'balanced', 'premium'] as OptionTier[]).map((tier) => ({ tier, candidate: null, objective: objectiveText(tier), explanation: ['Blocked: resolve the errors listed before options can be generated.'] })), candidatesEvaluated: 0, validCandidates: 0, maxModulesByModule: [], yieldState, selfUseState, issues, blocked: true, missingData });
  if (hasErrors(issues)) return emptyOut();

  const pb = input.pricebook!;
  const candidates: Candidate[] = [];
  let evaluated = 0;
  const maxByModule: Array<{ sku: string; count: number }> = [];

  for (const mod of input.modules) {
    const planeMax = input.planes.map((p) => {
      const pk = packModules(p.geometry, { moduleLengthM: mod.lengthMm / 1000, moduleWidthM: mod.widthMm / 1000, setbackM: p.setbackM, moduleGapM: input.packing.moduleGapM, rowGapM: input.packing.rowGapM, obstacles: p.obstacles, corridors: p.corridors });
      const y = yields.get(p.id)!;
      return { id: p.id, max: pk.count, specific: sum(y.monthlyKwhPerKwp) * (1 - p.shadingLoss), plane: p, pack: pk };
    });
    const maxN = sum(planeMax.map((p) => p.max));
    maxByModule.push({ sku: mod.sku, count: maxN });
    const allocators = new Map(input.inverters.map((inv) => [inv.sku, makeStringableAllocator(planeMax, stringLimits(mod, inv, input.temps))]));
    for (let n = 1; n <= maxN; n++) {
      // cheapest technically valid inverter configuration for n modules, wired per roof plane
      let best: { inv: InverterSpec; count: number; design: StringDesign; plan: MultiPlaneDesign; alloc: Array<{ planeId: string; modules: number }>; price: number } | null = null;
      for (const inv of input.inverters) {
        const alloc = allocators.get(inv.sku)!(n);
        if (!alloc) { evaluated++; continue; }
        for (let count = 1; count <= 4; count++) {
          evaluated++;
          const plan = designMultiPlane(mod, inv, count, alloc, input.temps);
          if (!plan) continue;
          const price = (priceOf(pb, inv.sku)?.unitSell ?? Infinity) * count;
          const design: StringDesign = { modulesPerString: Math.max(...plan.planes.map((x) => x.modulesPerString)), strings: plan.planes.reduce((a, x) => a + x.strings, 0), inverterCount: count };
          if (!best || price < best.price) best = { inv, count, design, plan, alloc, price };
          break; // more inverters of the same type only increase cost
        }
      }
      if (!best) continue;
      const perPlane = best.alloc.filter((a) => a.modules > 0).map((a) => ({ planeId: a.planeId, modules: a.modules, kwp: (a.modules * mod.stcWp) / 1000 }));
      const monthly = Array.from({ length: 12 }, () => 0);
      for (const pp of perPlane) {
        const plane = input.planes.find((p) => p.id === pp.planeId)!;
        monthlyProduction(pp.kwp, yields.get(pp.planeId)!, plane.shadingLoss).forEach((v, i) => { monthly[i] = monthly[i]! + v; });
      }
      const dcKwp = (n * mod.stcWp) / 1000;
      const exportLimit = input.exportLimitKw ?? null;
      const annualLoad = sum(input.load.monthlyKwh);
      let annualSelf: number;
      let annualExport: number;
      let annualCurtailed: number;
      let scr: number | null;
      let year1Savings: number;
      if (hasInterval) {
        const pvDc = scaleShape(input.hourlyPvPerKwp!, sum(monthly));
        // Monthly yields already include inverter losses; pass efficiency 100% and apply only AC clipping and the export cap.
        const bal = intervalBalance(pvDc, input.load.hourlyKwh!, 60, { acKw: best.inv.acKw * best.count, efficiencyPct: 100, exportLimitKw: exportLimit }, yieldState);
        if (hasErrors(bal.issues)) continue;
        annualSelf = bal.totals.self;
        annualExport = bal.totals.gridExport;
        annualCurtailed = bal.totals.curtailed;
        scr = bal.totals.pvAc + bal.totals.curtailed > 0 ? bal.totals.self / (bal.totals.pvAc + bal.totals.curtailed) : null;
        year1Savings = annualChargeFromHourly(input.tariff, input.load.hourlyKwh!) - annualChargeFromHourly(input.tariff, bal.gridImport);
      } else {
        const sc = monthlyScenario(monthly, input.load.monthlyKwh, input.finance.assumedDaytimeLoadShare);
        if (hasErrors(sc.issues)) continue;
        annualSelf = sum(sc.monthlySelfKwh);
        const surplus = sum(sc.monthlyExportKwh);
        // Without interval data only zero-export can be split exactly (all surplus is curtailed).
        annualExport = exportLimit === 0 ? 0 : surplus;
        annualCurtailed = exportLimit === 0 ? surplus : 0;
        scr = sc.selfConsumptionRatio;
        year1Savings = savingsVnd(input.tariff, input.load.monthlyKwh, sc.monthlySelfKwh);
      }
      const ssr = annualLoad > 0 ? annualSelf / annualLoad : null;
      const lines: BomLine[] = [bomLine(pb, mod.sku, `${mod.brand} ${mod.model} ${mod.stcWp} Wp`, 'module', n, 'pcs'), bomLine(pb, best.inv.sku, `${best.inv.brand} ${best.inv.model} ${best.inv.acKw} kW`, 'inverter', best.count, 'pcs')];
      if (input.mountingSkuPerModule) lines.push(bomLine(pb, input.mountingSkuPerModule, 'Mounting kit (per module)', 'mounting', n, 'set'));
      if (input.bosSkuPerKwp) lines.push(bomLine(pb, input.bosSkuPerKwp, 'Balance of system (cables, protection, per kWp)', 'bos', Math.round(dcKwp * 1000) / 1000, 'kWp'));
      const capex = computeCapex({ lines, contingencyPct: input.finance.contingencyPct, approvedDiscountVnd: input.finance.approvedDiscountVnd });
      if (hasErrors(capex.issues)) continue;
      const cf = cashflowInput(input, capex.totalVnd, year1Savings, priceOf(pb, best.inv.sku)!.unitSell * best.count);
      candidates.push({
        module: mod, moduleCount: n, dcKwp, inverter: best.inv, inverterCount: best.count, strings: best.design, stringPlan: best.plan, bess: null, perPlane,
        layout: perPlane.map((pp) => { const pk = planeMax.find((x) => x.id === pp.planeId)!.pack; return { planeId: pp.planeId, orientation: pk.orientation, placements: pk.placements.slice(0, pp.modules) }; }),
        annualPvKwh: sum(monthly), monthlyPvKwh: monthly, annualSelfKwh: annualSelf, annualExportKwh: annualExport, annualCurtailedKwh: annualCurtailed, selfSufficiencyRatio: ssr, selfConsumptionRatio: scr, selfUseState,
        year1SavingsVnd: year1Savings, bessDispatch: null, capex, finance: summarise(capex.totalVnd, cf, input.finance.discountRatePct), sensitivity: sensitivity(capex.totalVnd, cf, input.finance.discountRatePct),
      });
    }
  }

  if (candidates.length === 0) {
    issues.push(issue('NO_VALID_CANDIDATES', 'error', 'No technically valid design fits the roof with the available equipment.'));
    return { ...emptyOut(), candidatesEvaluated: evaluated, maxModulesByModule: maxByModule };
  }

  if ((input.exportLimitKw ?? null) !== null && input.exportLimitKw! > 0 && !hasInterval) issues.push(issue('EXPORT_SPLIT_UNVERIFIED', 'warning', 'Export limit set but no interval data: the split between exported and curtailed energy is not known (no export revenue is counted either way).'));
  const options = selectOptions(candidates, input, issues, { hasInterval, yieldState });
  return { engineVersion: ENGINE_VERSION, options, candidatesEvaluated: evaluated, validCandidates: candidates.length, maxModulesByModule: maxByModule, yieldState, selfUseState, issues, blocked: false, missingData };
}

function scaleShape(shape: readonly number[], total: number): number[] {
  const t = sum(shape);
  return shape.map((v) => (t > 0 ? (v / t) * total : 0));
}

/** Daytime/night load shape matching the assumed daytime share (06:00–18:00 = daytime). Scenario only. */
function dayShapeFor(daytimeShare: number): number[] {
  return Array.from({ length: 24 }, (_, h) => (h >= 6 && h < 18 ? daytimeShare / 12 : (1 - daytimeShare) / 12));
}

/** Hourly PV (AC, after clipping) and load series for battery dispatch; synthetic and UNVERIFIED without interval data. */
function hourlySeries(input: EngineInput, c: Candidate, hasInterval: boolean): { pvAc: number[]; load: number[] } {
  const pvDc = hasInterval ? scaleShape(input.hourlyPvPerKwp!, c.annualPvKwh) : syntheticHourlyProfile(c.monthlyPvKwh).values;
  const cap = c.inverter.acKw * c.inverterCount;
  const load = hasInterval ? [...input.load.hourlyKwh!] : flatHourlyFromMonthly(input.load.monthlyKwh, dayShapeFor(input.finance.assumedDaytimeLoadShare));
  return { pvAc: pvDc.map((v) => Math.min(v, cap)), load };
}

/** Add a battery bank to a candidate, simulate hourly SOC dispatch and price the extra savings. Null if invalid. */
export function withBattery(input: EngineInput, base: Candidate, spec: BessSpec, units: number, reservePct: number, hasInterval: boolean, state: VerificationState): Candidate | null {
  const pb = input.pricebook!;
  const pbItem = priceOf(pb, spec.sku);
  if (!pbItem || units < 1) return null;
  const { pvAc, load } = hourlySeries(input, base, hasInterval);
  const exportLimit = input.exportLimitKw ?? null;
  const bank = bankOf(spec, units);
  const sim = simulateBess(pvAc, load, 60, bank, { initialSocPct: Math.min(spec.maxSocPct, Math.max(spec.minSocPct, reservePct)), reservePct, ageYears: 0, exportLimitKw: exportLimit });
  if (!sim.ok) return null;
  const importNoBattery = pvAc.map((p, i) => Math.max(load[i]! - p, 0));
  const bessSavings = Math.max(0, annualChargeFromHourly(input.tariff, importNoBattery) - annualChargeFromHourly(input.tariff, sim.gridImport));
  const lines = [...base.capex.lines.map(({ amountVnd: _a, laborVnd: _l, shippingVnd: _s, vatVnd: _v, costVnd: _c, ...l }) => l), bomLine(pb, spec.sku, `${spec.brand} ${spec.model} ${spec.usableKwh} kWh battery`, 'bess', units, 'pcs')];
  const capex = computeCapex({ lines, contingencyPct: input.finance.contingencyPct, approvedDiscountVnd: input.finance.approvedDiscountVnd });
  if (hasErrors(capex.issues)) return null;
  const replYear = input.finance.bessReplacementYear ?? null;
  const cf = cashflowInput(input, capex.totalVnd, base.year1SavingsVnd, priceOf(pb, base.inverter.sku)!.unitSell * base.inverterCount);
  const cfB: CashflowInput = {
    ...cf,
    replacements: [...cf.replacements, ...(replYear !== null && replYear <= input.finance.years ? [{ year: replYear, costVnd: pbItem.unitSell * units, label: 'Battery replacement (today\'s price, no escalation)' }] : [])],
    bess: { year1SavingsVnd: bessSavings, degradationPctPerYear: spec.degradationPctPerYear, replacementYear: replYear },
  };
  const finance = summarise(capex.totalVnd, cfB, input.finance.discountRatePct);
  const avg = Array.from({ length: 24 }, () => 0);
  sim.socKwh.forEach((v, i) => { avg[i % 24] = avg[i % 24]! + v; });
  const days = sim.socKwh.length / 24;
  const annualLoad = sum(input.load.monthlyKwh);
  // PV-only self use is kept from the base candidate (its own method); the battery adds its discharge on top.
  const self = base.annualSelfKwh + sim.totals.discharge;
  return {
    ...base,
    bess: { spec, units }, capex, finance, sensitivity: sensitivity(capex.totalVnd, cfB, input.finance.discountRatePct),
    annualSelfKwh: self,
    annualExportKwh: Math.max(0, base.annualExportKwh - sim.totals.charge),
    annualCurtailedKwh: exportLimit === null ? 0 : sim.totals.curtailed,
    selfSufficiencyRatio: annualLoad > 0 ? Math.min(1, self / annualLoad) : null,
    selfConsumptionRatio: base.annualPvKwh > 0 ? Math.min(1, (base.annualSelfKwh + sim.totals.charge) / base.annualPvKwh) : null,
    bessDispatch: {
      units, capacityKwh: sim.capacityKwh, reservePct, annualChargeKwh: sim.totals.charge, annualDischargeKwh: sim.totals.discharge, lossesKwh: sim.totals.losses,
      year1SavingsVnd: bessSavings, incrementalNpvVnd: finance.npvVnd - base.finance.npvVnd,
      avgSocByHourKwh: avg.map((v) => (days > 0 ? v / days : 0)), state,
    },
  };
}

function objectiveText(tier: OptionTier): string {
  return tier === 'economy' ? 'Shortest simple payback within budget' : tier === 'balanced' ? 'Most on-site use among designs within 10% of the best NPV' : 'Largest roof-fitting system; battery for a backup objective or a measured saving';
}

/** Year-1 bill savings: bill(load) - bill(load - self) per month, using flat/tiered tariff rules. */
export function savingsVnd(t: Tariff, monthlyLoad: readonly number[], monthlySelf: readonly number[]): number {
  if (t.kind === 'tou') {
    // TOU without interval pricing support in the monthly path: price self-use at the volume-weighted average of daytime bands.
    const day = t.bands.filter((b) => b.hours.some((h) => h >= 6 && h < 18));
    const avg = day.length ? day.reduce((a, b) => a + b.vndPerKwh, 0) / day.length : 0;
    return Math.round(sum(monthlySelf) * avg * (1 + t.vatRate));
  }
  let s = 0;
  for (let m = 0; m < 12; m++) {
    const load = monthlyLoad[m] ?? 0;
    const self = Math.min(monthlySelf[m] ?? 0, load);
    s += monthlyEnergyCharge(t, load) - monthlyEnergyCharge(t, load - self);
  }
  return s;
}

function bomLine(pb: Pricebook, sku: string, description: string, category: string, qty: number, unit: string): BomLine {
  const p = priceOf(pb, sku)!;
  return { sku, description, category, qty, unit, unitSellVnd: p.unitSell, unitCostVnd: p.unitCost, vatRate: p.vatRate, laborVndPerUnit: p.laborCost, shippingVndPerUnit: p.shippingCost };
}

function cashflowInput(input: EngineInput, capexVnd: number, year1SavingsVnd: number, inverterPriceVnd: number): CashflowInput {
  const f = input.finance;
  return {
    years: f.years,
    year1SavingsVnd,
    priceEscalationPct: f.priceEscalationPct,
    pvDegradationPctPerYear: f.pvDegradationPctPerYear,
    opexYear1Vnd: Math.round((capexVnd * f.opexPctOfCapexPerYear) / 100),
    opexEscalationPct: f.opexEscalationPct,
    replacements: f.inverterReplacementYear && f.inverterReplacementYear <= f.years ? [{ year: f.inverterReplacementYear, costVnd: inverterPriceVnd, label: 'Inverter replacement (today\'s price, no escalation)' }] : [],
  };
}

function fmtVnd(v: number): string {
  return `${Math.round(v).toLocaleString('en-US')} VND`;
}

function selectOptions(cands: Candidate[], input: EngineInput, issues: EngineIssue[], ctx: { hasInterval: boolean; yieldState: VerificationState }): Option[] {
  const budget = input.goals.budgetVnd;
  const withinBudget = budget ? cands.filter((c) => c.capex.totalVnd <= budget) : cands;
  const pbOrInf = (c: Candidate) => c.finance.simplePaybackYears ?? Infinity;
  const byPayback = (a: Candidate, b: Candidate) => pbOrInf(a) - pbOrInf(b) || a.capex.totalVnd - b.capex.totalVnd;

  // Economy
  const econExpl: string[] = [];
  let economy: Candidate;
  if (withinBudget.length > 0) {
    economy = [...withinBudget].sort(byPayback)[0]!;
    econExpl.push(budget ? `Within the stated budget of ${fmtVnd(budget)}.` : 'No budget stated; chosen across all valid designs.');
  } else {
    economy = [...cands].sort((a, b) => a.capex.totalVnd - b.capex.totalVnd)[0]!;
    econExpl.push(`No valid design fits the budget of ${fmtVnd(budget ?? 0)}; showing the lowest-cost valid design instead.`);
    issues.push(issue('BUDGET_TOO_LOW', 'warning', 'No valid design fits the stated budget.'));
  }
  if (economy.finance.simplePaybackYears === null) econExpl.push('Savings do not recover the investment within the analysis period.');

  // Balanced: weigh self-use and NPV. Constraint: NPV within 10% of the best NPV; objective: highest self-sufficiency.
  const bestNpv = Math.max(...cands.map((c) => c.finance.npvVnd));
  const pct = (v: number | null) => (v === null ? 'n/a' : `${Math.round(v * 100)}%`);
  let balanced: Candidate;
  const balExpl: string[] = [];
  if (bestNpv > 0) {
    const floor = bestNpv * 0.9;
    const pool = cands.filter((c) => c.finance.npvVnd >= floor);
    balanced = [...pool].sort((a, b) => (b.selfSufficiencyRatio ?? 0) - (a.selfSufficiencyRatio ?? 0) || b.finance.npvVnd - a.finance.npvVnd || a.capex.totalVnd - b.capex.totalVnd)[0]!;
    balExpl.push(`Among ${pool.length} design(s) with NPV of at least ${fmtVnd(floor)} (90% of the best, ${fmtVnd(bestNpv)}), this one covers the most of the annual load on site (${pct(balanced.selfSufficiencyRatio)}).`);
    balExpl.push(`NPV at a ${input.finance.discountRatePct}% discount rate over ${input.finance.years} years; exported energy earns nothing, so capacity beyond on-site use lowers NPV.`);
  } else {
    balanced = [...cands].sort((a, b) => b.finance.npvVnd - a.finance.npvVnd || a.capex.totalVnd - b.capex.totalVnd)[0]!;
    balExpl.push('No design has a positive NPV under these assumptions; showing the design with the least negative NPV.');
  }
  if (balanced.selfUseState !== 'VERIFIED') balExpl.push(`On-site use is ${balanced.selfUseState} (no measured interval load), so the self-use weighting is indicative.`);

  // Premium: largest roof-fitting array; battery for a stated backup objective, or when interval data shows it pays.
  const premium = [...cands].sort((a, b) => b.dcKwp - a.dcKwp || b.finance.npvVnd - a.finance.npvVnd)[0]!;
  const premExpl = ['Uses the full measured roof capacity that passes the preliminary electrical checks.'];
  let premiumCand: Candidate = premium;
  const g = input.goals;
  const spec = input.bess.length ? [...input.bess].sort((a, b) => b.usableKwh - a.usableKwh || a.sku.localeCompare(b.sku))[0]! : null;
  const priced = spec ? !!priceOf(input.pricebook!, spec.sku) : false;
  const batteryState: VerificationState = ctx.hasInterval ? ctx.yieldState : 'UNVERIFIED';
  if (g.priority === 'backup' && g.criticalLoadKw && g.backupHours && spec && priced) {
    const reserve = Math.min(spec.maxSocPct, spec.minSocPct + 30);
    const units = bessUnitsForBackup(spec, g.criticalLoadKw, g.backupHours, reserve);
    const withB = units > 0 && Number.isFinite(units) ? withBattery(input, premium, spec, units, reserve, ctx.hasInterval, batteryState) : null;
    if (withB) {
      premiumCand = withB;
      premExpl.push(`Adds ${units} × ${spec.usableKwh} kWh battery to carry ${g.criticalLoadKw} kW of critical load for ${g.backupHours} h from a ${reserve}% reserve (sizing screen only).`);
      premExpl.push(`Hourly SOC simulation: the battery also shifts ${Math.round(withB.bessDispatch!.annualDischargeKwh).toLocaleString('en-US')} kWh/yr to the evening, worth ${fmtVnd(withB.bessDispatch!.year1SavingsVnd)} in year 1 (${batteryState}${ctx.hasInterval ? '' : ': synthetic hourly shapes, no interval data'}).`);
    } else {
      premExpl.push('Backup was requested but the battery could not be sized or simulated; battery not proposed.');
    }
  } else if (g.priority === 'backup') {
    premExpl.push('Backup was requested but critical load, backup hours or an approved, priced battery is missing; battery not proposed.');
  } else if (spec && priced && ctx.hasInterval) {
    const tries = [1, 2, 3].map((u) => withBattery(input, premium, spec, u, spec.minSocPct, true, batteryState)).filter((c): c is Candidate => c !== null);
    const bestB = [...tries].sort((a, b) => b.bessDispatch!.incrementalNpvVnd - a.bessDispatch!.incrementalNpvVnd)[0];
    if (bestB && bestB.bessDispatch!.incrementalNpvVnd > 0) {
      premiumCand = bestB;
      premExpl.push(`Measured interval load shows a battery pays: ${bestB.bessDispatch!.units} × ${spec.usableKwh} kWh adds ${fmtVnd(bestB.bessDispatch!.incrementalNpvVnd)} of NPV (year-1 battery savings ${fmtVnd(bestB.bessDispatch!.year1SavingsVnd)}).`);
    } else {
      premExpl.push('Interval data shows a battery would not pay for itself here, so none is proposed.');
    }
  } else {
    premExpl.push(ctx.hasInterval ? 'No approved, priced battery in the catalog, so none is proposed.' : 'No backup objective and no measured interval load, so a battery\'s saving cannot be shown; none is proposed.');
  }
  if ((input.exportLimitKw ?? null) !== null) premExpl.push(input.exportLimitKw === 0 ? `Zero-export site: ${Math.round(premiumCand.annualCurtailedKwh).toLocaleString('en-US')} kWh/yr of surplus is curtailed.` : `Export limited to ${input.exportLimitKw} kW at the connection point.`);
  if (g.wantsExpansion) premExpl.push('Customer wants room to expand: the full roof is used now, so later expansion needs another roof area.');

  const same = (a: Candidate, b: Candidate) => a.module.sku === b.module.sku && a.moduleCount === b.moduleCount && !a.bess && !b.bess;
  if (same(economy, balanced)) balExpl.push('Same design as Economy: it is both the fastest payback and the highest NPV.');
  if (same(balanced, premiumCand)) premExpl.push('Same design as Balanced: the roof limits the system size.');

  return [
    { tier: 'economy', candidate: economy, objective: objectiveText('economy'), explanation: econExpl },
    { tier: 'balanced', candidate: balanced, objective: objectiveText('balanced'), explanation: balExpl },
    { tier: 'premium', candidate: premiumCand, objective: objectiveText('premium'), explanation: premExpl },
  ];
}
