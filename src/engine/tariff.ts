/**
 * Electricity tariff models. Real tariff bands MUST come from an official, versioned source
 * (BLOCKED_REAL_DATA otherwise); DEMO tariffs are labelled and never valid for issued quotes.
 */
import { issue, type EngineIssue } from './issues';
import { localParts, BUSINESS_TZ } from './time';

interface TariffBase {
  id: string;
  version: string;
  customerCategory: string;
  currency: 'VND';
  /** VAT applied on top of energy charges, e.g. 0.08. Must come from the official source. */
  vatRate: number;
  effectiveFrom: string; // YYYY-MM-DD
  effectiveTo: string | null;
  sourceDocument: string;
  reviewedBy: string | null;
  demo: boolean;
}

export type Tariff =
  | (TariffBase & { kind: 'flat'; vndPerKwh: number })
  | (TariffBase & { kind: 'tiered'; blocks: Array<{ upToKwh: number | null; vndPerKwh: number }> })
  | (TariffBase & { kind: 'tou'; bands: Array<{ name: string; vndPerKwh: number; hours: number[]; days: 'all' | 'mon-sat' | 'sun' }> });

export function validateTariff(t: Tariff, asOfDate: string): EngineIssue[] {
  const out: EngineIssue[] = [];
  if (t.effectiveFrom > asOfDate) out.push(issue('TARIFF_NOT_YET_EFFECTIVE', 'error', `Tariff ${t.id} v${t.version} is effective only from ${t.effectiveFrom}.`));
  if (t.effectiveTo !== null && t.effectiveTo < asOfDate) out.push(issue('TARIFF_EXPIRED', 'error', `Tariff ${t.id} v${t.version} expired on ${t.effectiveTo}.`));
  if (!(t.vatRate >= 0 && t.vatRate < 1)) out.push(issue('TARIFF_VAT_INVALID', 'error', 'Tariff VAT rate must be between 0 and 1.'));
  const prices = t.kind === 'flat' ? [t.vndPerKwh] : t.kind === 'tiered' ? t.blocks.map((b) => b.vndPerKwh) : t.bands.map((b) => b.vndPerKwh);
  if (prices.length === 0 || prices.some((p) => !(p >= 0) || !Number.isFinite(p))) out.push(issue('TARIFF_PRICE_INVALID', 'error', 'Tariff prices must be finite and 0 or more.'));
  if (t.kind === 'tiered') {
    const last = t.blocks[t.blocks.length - 1];
    if (!last || last.upToKwh !== null) out.push(issue('TARIFF_TIER_OPEN_END', 'error', 'The last tier must be open-ended (upToKwh = null).'));
    for (let i = 1; i < t.blocks.length; i++) {
      const prev = t.blocks[i - 1]!.upToKwh;
      const cur = t.blocks[i]!.upToKwh;
      if (prev === null || (cur !== null && cur <= prev)) out.push(issue('TARIFF_TIER_ORDER', 'error', 'Tier limits must be strictly increasing.'));
    }
  }
  if (t.kind === 'tou') {
    for (const days of ['mon-sat', 'sun'] as const) {
      for (let h = 0; h < 24; h++) {
        const n = t.bands.filter((b) => (b.days === 'all' || b.days === days) && b.hours.includes(h)).length;
        if (n !== 1) {
          out.push(issue('TARIFF_TOU_COVERAGE', 'error', `TOU bands must cover each hour exactly once (${days} hour ${h} covered ${n} times).`));
          return out;
        }
      }
    }
  }
  if (t.demo) out.push(issue('TARIFF_DEMO', 'warning', 'DEMO tariff: figures are illustrative only and cannot be issued to a customer.'));
  if (!t.demo && !t.reviewedBy) out.push(issue('TARIFF_NOT_REVIEWED', 'error', 'Tariff has no reviewer; it cannot be used for a quote.'));
  return out;
}

/** Monthly energy charge incl. VAT, in VND (rounded to whole đồng), for flat or tiered tariffs. */
export function monthlyEnergyCharge(t: Tariff, kwh: number): number {
  if (!(kwh >= 0)) throw new RangeError('kWh must be 0 or more');
  let net = 0;
  if (t.kind === 'flat') net = kwh * t.vndPerKwh;
  else if (t.kind === 'tiered') {
    let remaining = kwh;
    let lower = 0;
    for (const b of t.blocks) {
      const size = b.upToKwh === null ? remaining : Math.min(remaining, b.upToKwh - lower);
      net += size * b.vndPerKwh;
      remaining -= size;
      if (b.upToKwh !== null) lower = b.upToKwh;
      if (remaining <= 0) break;
    }
  } else throw new Error('Use intervalEnergyCharge for TOU tariffs.');
  return Math.round(net * (1 + t.vatRate));
}

/** Energy charge for an interval series under a TOU tariff, incl. VAT (VND). */
export function intervalEnergyCharge(t: Tariff, startIso: string, intervalMinutes: number, kwh: readonly number[], tz: string = BUSINESS_TZ): number {
  const start = new Date(startIso).getTime();
  let net = 0;
  for (let i = 0; i < kwh.length; i++) {
    const p = localParts(new Date(start + i * intervalMinutes * 60000), tz);
    net += kwh[i]! * priceAt(t, p.hour, p.weekday);
  }
  return Math.round(net * (1 + t.vatRate));
}

export function priceAt(t: Tariff, hour: number, weekday: number): number {
  if (t.kind === 'flat') return t.vndPerKwh;
  if (t.kind === 'tiered') throw new Error('Tiered tariffs are billed monthly, not per interval.');
  const days = weekday === 0 ? 'sun' : 'mon-sat';
  const band = t.bands.find((b) => (b.days === 'all' || b.days === days) && b.hours.includes(hour));
  if (!band) throw new Error(`No TOU band for hour ${hour}`);
  return band.vndPerKwh;
}

/** Reference start of a one-year hourly series (non-leap, local midnight 1 January). */
export const REFERENCE_YEAR_START = '2026-01-01T00:00:00+07:00';
const MONTH_HOURS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31].map((d) => d * 24);

/** Annual energy charge (incl. VAT) for 8760 hourly kWh: TOU per hour, flat/tiered per calendar month. */
export function annualChargeFromHourly(t: Tariff, hourlyKwh: readonly number[], startIso: string = REFERENCE_YEAR_START): number {
  if (t.kind === 'tou') return intervalEnergyCharge(t, startIso, 60, hourlyKwh);
  let idx = 0;
  let total = 0;
  for (const h of MONTH_HOURS) {
    let m = 0;
    for (let k = 0; k < h; k++) m += hourlyKwh[idx++] ?? 0;
    total += monthlyEnergyCharge(t, m);
  }
  return total;
}
