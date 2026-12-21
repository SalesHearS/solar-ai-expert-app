/**
 * CFO commercial approval policy: discount and margin thresholds.
 * Within policy → commercial approval is recorded as approved by policy; outside it → a CFO must decide.
 * No real thresholds ship with the app: without a policy every quote needs the CFO (BLOCKED_REAL_DATA).
 */
import type { OptionSnapshot } from './quote';

export interface CommercialPolicy {
  /** Largest discount, as % of the pre-discount total, that sales may give without the CFO. */
  max_discount_pct: number;
  /** Smallest margin, as % of net revenue (total − VAT), allowed without the CFO. */
  min_margin_pct: number;
  version: string;
  demo: boolean;
  set_by: string;
  set_at: string;
}

export interface OptionCommercial { tier: string; discount_vnd: number; discount_pct: number; margin_pct: number | null }
export interface CommercialCheck { needs_cfo: boolean; reasons: string[]; policy_version: string | null; options: OptionCommercial[] }

const r2 = (x: number) => Math.round(x * 100) / 100;

export function validatePolicy(p: { max_discount_pct: number; min_margin_pct: number }): string[] {
  const out: string[] = [];
  if (!(Number.isFinite(p.max_discount_pct) && p.max_discount_pct >= 0 && p.max_discount_pct <= 50)) out.push('Max discount must be between 0 and 50%.');
  if (!(Number.isFinite(p.min_margin_pct) && p.min_margin_pct >= -20 && p.min_margin_pct <= 80)) out.push('Min margin must be between -20 and 80%.');
  return out;
}

export function commercialFigures(o: OptionSnapshot): OptionCommercial | null {
  const d = o.design;
  if (!d) return null;
  const gross = d.capex.totalVnd + d.capex.discountVnd;
  const net = d.capex.totalVnd - d.capex.vatVnd;
  return {
    tier: o.tier,
    discount_vnd: d.capex.discountVnd,
    discount_pct: gross > 0 ? r2((d.capex.discountVnd / gross) * 100) : 0,
    margin_pct: net > 0 ? r2((d.internal.marginVnd / net) * 100) : null,
  };
}

export function checkCommercial(options: readonly OptionSnapshot[], policy: CommercialPolicy | null): CommercialCheck {
  const figs = options.map(commercialFigures).filter((x): x is OptionCommercial => x !== null);
  if (!policy) return { needs_cfo: true, reasons: ['No CFO commercial policy is set (BLOCKED_REAL_DATA): every quote needs CFO approval.'], policy_version: null, options: figs };
  const reasons: string[] = [];
  for (const f of figs) {
    if (f.discount_pct > policy.max_discount_pct) reasons.push(`${f.tier}: discount ${f.discount_pct}% is above the ${policy.max_discount_pct}% limit.`);
    if (f.margin_pct === null) reasons.push(`${f.tier}: margin cannot be computed.`);
    else if (f.margin_pct < policy.min_margin_pct) reasons.push(`${f.tier}: margin ${f.margin_pct}% is below the ${policy.min_margin_pct}% floor.`);
  }
  return { needs_cfo: reasons.length > 0, reasons, policy_version: policy.version, options: figs };
}
