/**
 * Quick consumption entry for the survey: twelve monthly figures (or one average) instead of twelve full bills.
 * Amounts in VND are turned into kWh with the selected tariff; the result is marked as an estimate everywhere.
 */
import { monthlyEnergyCharge, type Tariff } from '../engine/tariff';
import { parseLocalDate } from '../engine/time';
import type { BillEntry } from './survey';

/** The 12 full calendar months before `today` (YYYY-MM-DD), oldest first. */
export function last12Months(today: string): Array<{ start: string; end: string; label: string }> {
  const { year, month } = parseLocalDate(today);
  const out: Array<{ start: string; end: string; label: string }> = [];
  for (let k = 12; k >= 1; k--) {
    const d = new Date(Date.UTC(year, month - 1 - k, 1));
    const y = d.getUTCFullYear(); const m = d.getUTCMonth() + 1;
    const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const mm = String(m).padStart(2, '0');
    out.push({ start: `${y}-${mm}-01`, end: `${y}-${mm}-${String(last).padStart(2, '0')}`, label: `${mm}/${y}` });
  }
  return out;
}

/** Average energy price incl. VAT for a TOU tariff, weighting every hour of the week equally. */
function touAveragePrice(t: Extract<Tariff, { kind: 'tou' }>): number {
  let sum = 0; let n = 0;
  for (let wd = 0; wd < 7; wd++) for (let h = 0; h < 24; h++) {
    const band = t.bands.find((b) => b.hours.includes(h) && (b.days === 'all' || (b.days === 'sun' ? wd === 0 : wd !== 0)));
    if (band) { sum += band.vndPerKwh; n++; }
  }
  return n ? (sum / n) * (1 + t.vatRate) : NaN;
}

/** kWh whose energy charge (incl. VAT) equals the bill amount. Flat/tiered: exact inverse; TOU: average price. */
export function kwhFromAmount(t: Tariff, vnd: number): number {
  if (!(vnd >= 0)) return NaN;
  if (t.kind === 'tou') return Math.round(vnd / touAveragePrice(t));
  let lo = 0; let hi = 1;
  while (monthlyEnergyCharge(t, hi) < vnd && hi < 1e9) hi *= 2;
  for (let i = 0; i < 60; i++) { const mid = (lo + hi) / 2; if (monthlyEnergyCharge(t, mid) < vnd) lo = mid; else hi = mid; }
  return Math.round((lo + hi) / 2);
}

export function amountFromKwh(t: Tariff, kwh: number): number {
  if (!(kwh >= 0)) return NaN;
  return t.kind === 'tou' ? Math.round(kwh * touAveragePrice(t)) : monthlyEnergyCharge(t, kwh);
}

export type QuickUnit = 'vnd' | 'kwh';

/** Build twelve bill entries from twelve values (blank months are skipped and later filled by the usual rule). */
export function quickBills(p: { today: string; unit: QuickUnit; values: Array<number | null>; tariff: Tariff; tariffId: string; uid: string; now: string; newId: () => string }): BillEntry[] {
  const months = last12Months(p.today);
  const note = p.unit === 'vnd'
    ? 'monthly kWh worked out from the bill amounts with the selected tariff (TOU tariffs: average price over the week).'
    : 'monthly kWh entered directly; bill amounts worked out with the selected tariff.';
  return months.flatMap((m, i) => {
    const v = p.values[i];
    if (v === null || v === undefined || !(v >= 0)) return [];
    const kwh = p.unit === 'kwh' ? v : kwhFromAmount(p.tariff, v);
    const totalVnd = p.unit === 'vnd' ? v : amountFromKwh(p.tariff, v);
    return [{ id: p.newId(), periodStart: m.start, periodEnd: m.end, kwh, totalVnd, tariffId: p.tariffId, source: 'manual' as const, ocrConfidence: null, confirmedBy: p.uid, confirmedAt: p.now, estimate: `Quick entry: ${note}` }];
  });
}
