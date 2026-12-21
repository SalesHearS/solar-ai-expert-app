/**
 * Financial model. All money is integer VND, rounded half away from zero at each line.
 * CAPEX = BOM + labour + shipping + accessories + taxes + contingency - approved discount.
 * No export-sale revenue is ever included unless verified (not supported in this version).
 */
import { issue, type EngineIssue } from './issues';

export const roundVnd = (v: number): number => (v < 0 ? -Math.round(-v) : Math.round(v)) + 0;

export interface BomLine {
  sku: string;
  description: string;
  category: string;
  qty: number;
  unit: string;
  unitSellVnd: number;
  unitCostVnd: number;
  vatRate: number;
  laborVndPerUnit: number;
  shippingVndPerUnit: number;
}

export interface CapexInput {
  lines: BomLine[];
  contingencyPct: number;
  approvedDiscountVnd: number;
}

export interface CapexResult {
  lines: Array<BomLine & { amountVnd: number; laborVnd: number; shippingVnd: number; vatVnd: number; costVnd: number }>;
  equipmentVnd: number;
  laborVnd: number;
  shippingVnd: number;
  vatVnd: number;
  contingencyVnd: number;
  discountVnd: number;
  totalVnd: number;
  internalCostVnd: number;
  marginVnd: number;
  issues: EngineIssue[];
}

export function computeCapex(c: CapexInput): CapexResult {
  const issues: EngineIssue[] = [];
  const lines = c.lines.map((l) => {
    if (!(l.qty >= 0) || !(l.unitSellVnd >= 0) || !(l.unitCostVnd >= 0) || !(l.vatRate >= 0 && l.vatRate < 1) || !(l.laborVndPerUnit >= 0) || !(l.shippingVndPerUnit >= 0)) {
      issues.push(issue('BOM_LINE_INVALID', 'error', `BOM line ${l.sku} has a negative or invalid quantity, price or rate.`));
    }
    const amountVnd = roundVnd(l.qty * l.unitSellVnd);
    const laborVnd = roundVnd(l.qty * l.laborVndPerUnit);
    const shippingVnd = roundVnd(l.qty * l.shippingVndPerUnit);
    const vatVnd = roundVnd((amountVnd + laborVnd + shippingVnd) * l.vatRate);
    const costVnd = roundVnd(l.qty * l.unitCostVnd) + laborVnd + shippingVnd;
    return { ...l, amountVnd, laborVnd, shippingVnd, vatVnd, costVnd };
  });
  const s = (k: 'amountVnd' | 'laborVnd' | 'shippingVnd' | 'vatVnd' | 'costVnd') => lines.reduce((a, l) => a + l[k], 0);
  if (!(c.contingencyPct >= 0 && c.contingencyPct <= 50)) issues.push(issue('CONTINGENCY_INVALID', 'error', 'Contingency must be between 0 and 50 %.'));
  if (!(c.approvedDiscountVnd >= 0)) issues.push(issue('DISCOUNT_NEGATIVE', 'error', 'Discount cannot be negative.'));
  const equipmentVnd = s('amountVnd');
  const preTax = equipmentVnd + s('laborVnd') + s('shippingVnd');
  const contingencyVnd = roundVnd((preTax * c.contingencyPct) / 100);
  const vatVnd = s('vatVnd');
  const totalVnd = preTax + vatVnd + contingencyVnd - c.approvedDiscountVnd;
  if (totalVnd <= 0) issues.push(issue('CAPEX_NOT_POSITIVE', 'error', 'Total CAPEX must be greater than 0.'));
  const internalCostVnd = s('costVnd');
  return { lines, equipmentVnd, laborVnd: s('laborVnd'), shippingVnd: s('shippingVnd'), vatVnd, contingencyVnd, discountVnd: c.approvedDiscountVnd, totalVnd, internalCostVnd, marginVnd: totalVnd - vatVnd - internalCostVnd, issues };
}

export interface CashflowInput {
  years: number;
  year1SavingsVnd: number;
  /** Labelled electricity-price escalation scenario, % per year. */
  priceEscalationPct: number;
  pvDegradationPctPerYear: number;
  opexYear1Vnd: number;
  opexEscalationPct: number;
  replacements: Array<{ year: number; costVnd: number; label: string }>;
  /**
   * Optional battery savings stream (bill savings that only the battery delivers). It fades with battery
   * degradation and its age resets when the battery is replaced at the end of `replacementYear`.
   */
  bess?: { year1SavingsVnd: number; degradationPctPerYear: number; replacementYear: number | null };
}

/** Net cash flows for years 1..N (index 0 = year 1). */
export function cashflows(i: CashflowInput): number[] {
  const out: number[] = [];
  for (let t = 1; t <= i.years; t++) {
    const savings = i.year1SavingsVnd * (1 + i.priceEscalationPct / 100) ** (t - 1) * (1 - i.pvDegradationPctPerYear / 100) ** (t - 1);
    const opex = i.opexYear1Vnd * (1 + i.opexEscalationPct / 100) ** (t - 1);
    const b = i.bess;
    const age = b ? (b.replacementYear !== null && t > b.replacementYear ? t - 1 - b.replacementYear : t - 1) : 0;
    const bessSavings = b ? b.year1SavingsVnd * (1 + i.priceEscalationPct / 100) ** (t - 1) * (1 - b.degradationPctPerYear / 100) ** age : 0;
    const repl = i.replacements.filter((r) => r.year === t).reduce((a, r) => a + r.costVnd, 0);
    out.push(roundVnd(savings + bessSavings - opex - repl));
  }
  return out;
}

export function npv(ratePct: number, capexVnd: number, flows: readonly number[]): number {
  const r = ratePct / 100;
  return roundVnd(flows.reduce((a, cf, idx) => a + cf / (1 + r) ** (idx + 1), 0) - capexVnd);
}

function npvRaw(r: number, capex: number, flows: readonly number[]): number {
  return flows.reduce((a, cf, idx) => a + cf / (1 + r) ** (idx + 1), 0) - capex;
}

export interface IrrResult { irrPct: number | null; reason: string | null }

/**
 * IRR with root validation. The cash-flow signs are checked first (no sign change = no IRR). NPV is then
 * scanned over discount rates from -99 % to 1000 % (geometric grid on 1+r); IRR is reported only when NPV
 * crosses zero exactly once in that range (e.g. a replacement year with a negative flow is fine as long as
 * the root is unique). The bracketed root is refined by bisection and re-validated.
 */
export function irr(capexVnd: number, flows: readonly number[]): IrrResult {
  const series = [-capexVnd, ...flows];
  let signChanges = 0;
  let prev = 0;
  for (const v of series) {
    if (v === 0) continue;
    const s = Math.sign(v);
    if (prev !== 0 && s !== prev) signChanges++;
    prev = s;
  }
  if (signChanges === 0) return { irrPct: null, reason: 'Cash flows never change sign; IRR is undefined.' };
  const N = 1500; // (1+r) steps of ~0.47 %
  const rateAt = (k: number) => 0.01 * 1100 ** (k / N) - 1;
  const brackets: Array<[number, number]> = [];
  let rPrev = rateAt(0);
  let fPrev = npvRaw(rPrev, capexVnd, flows);
  for (let k = 1; k <= N; k++) {
    const r = rateAt(k);
    const f = npvRaw(r, capexVnd, flows);
    if (f === 0 || Math.sign(f) !== Math.sign(fPrev)) brackets.push([rPrev, r]);
    rPrev = r;
    fPrev = f;
  }
  if (brackets.length === 0) return { irrPct: null, reason: 'No IRR in the range -99%…1000%.' };
  if (brackets.length > 1) return { irrPct: null, reason: 'NPV crosses zero more than once; IRR is not unique and is not reported.' };
  let [lo, hi] = brackets[0]!;
  let fLo = npvRaw(lo, capexVnd, flows);
  for (let k = 0; k < 200; k++) {
    const mid = (lo + hi) / 2;
    const fMid = npvRaw(mid, capexVnd, flows);
    if (fMid === 0) { lo = hi = mid; break; }
    if (Math.sign(fMid) === Math.sign(fLo)) { lo = mid; fLo = fMid; } else hi = mid;
    if (hi - lo < 1e-12) break;
  }
  const root = (lo + hi) / 2;
  const check = Math.abs(npvRaw(root, capexVnd, flows));
  if (check > Math.max(1, Math.abs(capexVnd) * 1e-6)) return { irrPct: null, reason: 'IRR root failed validation.' };
  return { irrPct: Math.round(root * 1e6) / 1e4, reason: null };
}

/** Years until cumulative (optionally discounted) cash flow recovers CAPEX, linearly interpolated; null if never. */
export function payback(capexVnd: number, flows: readonly number[], discountRatePct = 0): number | null {
  let cum = -capexVnd;
  for (let t = 0; t < flows.length; t++) {
    const cf = flows[t]! / (1 + discountRatePct / 100) ** (t + 1);
    if (cum + cf >= 0 && cf > 0) return Math.round((t + -cum / cf) * 100) / 100;
    cum += cf;
  }
  return null;
}

export interface FinanceSummary {
  capexVnd: number;
  flows: number[];
  npvVnd: number;
  irr: IrrResult;
  simplePaybackYears: number | null;
  discountedPaybackYears: number | null;
}

export function summarise(capexVnd: number, cf: CashflowInput, discountRatePct: number): FinanceSummary {
  const flows = cashflows(cf);
  return { capexVnd, flows, npvVnd: npv(discountRatePct, capexVnd, flows), irr: irr(capexVnd, flows), simplePaybackYears: payback(capexVnd, flows), discountedPaybackYears: payback(capexVnd, flows, discountRatePct) };
}

export interface SensitivityRow { variable: 'yield' | 'electricity_price' | 'capex'; changePct: number; npvVnd: number; simplePaybackYears: number | null }

/** ±10 % / ±20 % sensitivity on yield, electricity price and CAPEX. */
export function sensitivity(capexVnd: number, cf: CashflowInput, discountRatePct: number): SensitivityRow[] {
  const rows: SensitivityRow[] = [];
  for (const variable of ['yield', 'electricity_price', 'capex'] as const) {
    for (const changePct of [-20, -10, 10, 20]) {
      const f = 1 + changePct / 100;
      const capex = variable === 'capex' ? roundVnd(capexVnd * f) : capexVnd;
      const input = variable === 'capex' ? cf : { ...cf, year1SavingsVnd: cf.year1SavingsVnd * f, ...(cf.bess ? { bess: { ...cf.bess, year1SavingsVnd: cf.bess.year1SavingsVnd * f } } : {}) };
      const flows = cashflows(input);
      rows.push({ variable, changePct, npvVnd: npv(discountRatePct, capex, flows), simplePaybackYears: payback(capex, flows) });
    }
  }
  return rows;
}
