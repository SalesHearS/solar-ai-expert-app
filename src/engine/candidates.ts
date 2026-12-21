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
import { packModules } from './geometry';
import { validateRoofPlane, type RoofPlaneInput } from './roof';
import { designMultiPlane, stringLimits, stringableCounts, type MultiPlaneDesign, type SiteTemperatures, type StringDesign } from './electrical';
import { monthlyProduction, type YieldSource } from './yieldModel';
import { intervalBalance, monthlyScenario } from './energy';
import { checkPricebook, priceOf, type Pricebook } from './pricebook';
import { computeCapex, sensitivity, summarise, type BomLine, type CapexResult, type CashflowInput, type FinanceSummary, type SensitivityRow } from './finance';
import { monthlyEnergyCharge, validateTariff, type Tariff } from './tariff';
import { bessUnitsForBackup } from './bess';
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
  annualPvKwh: number;
  monthlyPvKwh: number[];
  annualSelfKwh: number;
  annualExportKwh: number;
  selfConsumptionRatio: number | null;
  selfUseState: VerificationState;
  year1SavingsVnd: number;
  capex: CapexResult;
  finance: FinanceSummary;
  sensitivity: SensitivityRow[];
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
 * Allocate n modules to planes, best specific yield first, so that every plane's count can be wired as
 * equal strings within the string-length limits. Returns null when n cannot be split that way.
 */
export function allocateStringable(n: number, planes: Array<{ id: string; max: number; specific: number }>, limits: { min: number; max: number }): Array<{ planeId: string; modules: number }> | null {
  const sorted = [...planes].sort((a, b) => b.specific - a.specific || a.id.localeCompare(b.id));
  const options = sorted.map((p) => [0, ...stringableCounts(p.max, limits)]);
  // reach[i] = sums achievable using planes i..end
  const reach: Array<Set<number>> = Array.from({ length: sorted.length + 1 }, () => new Set<number>());
  reach[sorted.length]!.add(0);
  for (let i = sorted.length - 1; i >= 0; i--) {
    for (const r of reach[i + 1]!) for (const c of options[i]!) if (r + c <= n) reach[i]!.add(r + c);
  }
  if (!reach[0]!.has(n)) return null;
  let left = n;
  const out: Array<{ planeId: string; modules: number }> = [];
  sorted.forEach((p, i) => {
    const pick = [...options[i]!].sort((a, b) => b - a).find((c) => c <= left && reach[i + 1]!.has(left - c)) ?? 0;
    out.push({ planeId: p.id, modules: pick });
    left -= pick;
  });
  return out;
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
      return { id: p.id, max: pk.count, specific: sum(y.monthlyKwhPerKwp) * (1 - p.shadingLoss), plane: p };
    });
    const maxN = sum(planeMax.map((p) => p.max));
    maxByModule.push({ sku: mod.sku, count: maxN });
    for (let n = 1; n <= maxN; n++) {
      // cheapest technically valid inverter configuration for n modules, wired per roof plane
      let best: { inv: InverterSpec; count: number; design: StringDesign; plan: MultiPlaneDesign; alloc: Array<{ planeId: string; modules: number }>; price: number } | null = null;
      for (const inv of input.inverters) {
        const alloc = allocateStringable(n, planeMax, stringLimits(mod, inv, input.temps));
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
      let annualSelf: number;
      let annualExport: number;
      let scr: number | null;
      let monthlySelf: number[];
      if (hasInterval) {
        const annualPv = sum(monthly);
        const shapeTotal = sum(input.hourlyPvPerKwp!);
        const pvDc = input.hourlyPvPerKwp!.map((v) => (shapeTotal > 0 ? (v / shapeTotal) * annualPv : 0));
        // Monthly yields already include inverter losses; pass efficiency 100% and apply only AC clipping.
        const bal = intervalBalance(pvDc, input.load.hourlyKwh!, 60, { acKw: best.inv.acKw * best.count, efficiencyPct: 100 }, yieldState);
        if (hasErrors(bal.issues)) continue;
        annualSelf = bal.totals.self;
        annualExport = bal.totals.gridExport;
        scr = bal.selfConsumptionRatio;
        monthlySelf = monthlyFromHourly(bal.self);
      } else {
        const sc = monthlyScenario(monthly, input.load.monthlyKwh, input.finance.assumedDaytimeLoadShare);
        if (hasErrors(sc.issues)) continue;
        annualSelf = sum(sc.monthlySelfKwh);
        annualExport = sum(sc.monthlyExportKwh);
        scr = sc.selfConsumptionRatio;
        monthlySelf = sc.monthlySelfKwh;
      }
      const year1Savings = savingsVnd(input.tariff, input.load.monthlyKwh, monthlySelf);
      const lines: BomLine[] = [bomLine(pb, mod.sku, `${mod.brand} ${mod.model} ${mod.stcWp} Wp`, 'module', n, 'pcs'), bomLine(pb, best.inv.sku, `${best.inv.brand} ${best.inv.model} ${best.inv.acKw} kW`, 'inverter', best.count, 'pcs')];
      if (input.mountingSkuPerModule) lines.push(bomLine(pb, input.mountingSkuPerModule, 'Mounting kit (per module)', 'mounting', n, 'set'));
      if (input.bosSkuPerKwp) lines.push(bomLine(pb, input.bosSkuPerKwp, 'Balance of system (cables, protection, per kWp)', 'bos', Math.round(dcKwp * 1000) / 1000, 'kWp'));
      const capex = computeCapex({ lines, contingencyPct: input.finance.contingencyPct, approvedDiscountVnd: input.finance.approvedDiscountVnd });
      if (hasErrors(capex.issues)) continue;
      const cf = cashflowInput(input, capex.totalVnd, year1Savings, priceOf(pb, best.inv.sku)!.unitSell * best.count);
      candidates.push({
        module: mod, moduleCount: n, dcKwp, inverter: best.inv, inverterCount: best.count, strings: best.design, stringPlan: best.plan, bess: null, perPlane,
        annualPvKwh: sum(monthly), monthlyPvKwh: monthly, annualSelfKwh: annualSelf, annualExportKwh: annualExport, selfConsumptionRatio: scr, selfUseState,
        year1SavingsVnd: year1Savings, capex, finance: summarise(capex.totalVnd, cf, input.finance.discountRatePct), sensitivity: sensitivity(capex.totalVnd, cf, input.finance.discountRatePct),
      });
    }
  }

  if (candidates.length === 0) {
    issues.push(issue('NO_VALID_CANDIDATES', 'error', 'No technically valid design fits the roof with the available equipment.'));
    return { ...emptyOut(), candidatesEvaluated: evaluated, maxModulesByModule: maxByModule };
  }

  const options = selectOptions(candidates, input, issues);
  return { engineVersion: ENGINE_VERSION, options, candidatesEvaluated: evaluated, validCandidates: candidates.length, maxModulesByModule: maxByModule, yieldState, selfUseState, issues, blocked: false, missingData };
}

function objectiveText(tier: OptionTier): string {
  return tier === 'economy' ? 'Shortest simple payback within budget' : tier === 'balanced' ? 'Highest net present value (no export revenue counted)' : 'Largest roof-fitting system; battery only for a stated backup objective';
}

function monthlyFromHourly(hourly: readonly number[]): number[] {
  const days = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  const out: number[] = [];
  let idx = 0;
  for (const d of days) {
    let s = 0;
    for (let k = 0; k < d * 24; k++) s += hourly[idx++] ?? 0;
    out.push(s);
  }
  return out;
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

function selectOptions(cands: Candidate[], input: EngineInput, issues: EngineIssue[]): Option[] {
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

  // Balanced
  const balanced = [...cands].sort((a, b) => b.finance.npvVnd - a.finance.npvVnd || a.capex.totalVnd - b.capex.totalVnd)[0]!;
  const balExpl = [`Maximises NPV at a ${input.finance.discountRatePct}% discount rate over ${input.finance.years} years.`, 'Exported energy earns nothing in this model, so capacity beyond on-site use lowers NPV.'];
  if (balanced.finance.npvVnd < 0) balExpl.push('Even the best design has a negative NPV under these assumptions.');

  // Premium
  const premium = [...cands].sort((a, b) => b.dcKwp - a.dcKwp || b.finance.npvVnd - a.finance.npvVnd)[0]!;
  const premExpl = ['Uses the full measured roof capacity that passes the preliminary electrical checks.'];
  let premiumCand: Candidate = premium;
  const g = input.goals;
  if (g.priority === 'backup' && g.criticalLoadKw && g.backupHours && input.bess.length > 0) {
    const spec = [...input.bess].sort((a, b) => b.usableKwh - a.usableKwh)[0]!;
    const units = bessUnitsForBackup(spec, g.criticalLoadKw, g.backupHours, Math.max(spec.minSocPct + 30, spec.minSocPct));
    const pbItem = priceOf(input.pricebook!, spec.sku);
    if (pbItem && units > 0) {
      const lines = [...premium.capex.lines.map(({ amountVnd: _a, laborVnd: _l, shippingVnd: _s, vatVnd: _v, costVnd: _c, ...l }) => l), bomLine(input.pricebook!, spec.sku, `${spec.brand} ${spec.model} ${spec.usableKwh} kWh battery`, 'bess', units, 'pcs')];
      const capex = computeCapex({ lines, contingencyPct: input.finance.contingencyPct, approvedDiscountVnd: input.finance.approvedDiscountVnd });
      const cf = cashflowInput(input, capex.totalVnd, premium.year1SavingsVnd, priceOf(input.pricebook!, premium.inverter.sku)!.unitSell * premium.inverterCount);
      premiumCand = { ...premium, bess: { spec, units }, capex, finance: summarise(capex.totalVnd, cf, input.finance.discountRatePct), sensitivity: sensitivity(capex.totalVnd, cf, input.finance.discountRatePct) };
      premExpl.push(`Adds ${units} × ${spec.usableKwh} kWh battery to carry ${g.criticalLoadKw} kW of critical load for ${g.backupHours} h from the reserve band (sizing screen only).`);
      premExpl.push('Battery savings from time-shifting are not counted; the battery is justified by the backup objective, not by bill savings.');
    } else {
      premExpl.push('Backup was requested but the battery has no approved price; battery not proposed.');
    }
  } else if (g.priority === 'backup') {
    premExpl.push('Backup was requested but critical load, backup hours or an approved battery is missing; battery not proposed.');
  } else {
    premExpl.push('No backup objective stated, so no battery is proposed.');
  }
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
