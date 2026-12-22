import type { TariffDoc } from '../domain/server';
import { getLocale } from '../i18n';

export const tariffName = (x: TariffDoc): string => (getLocale() === 'vi' ? x.label_vi : x.label_en) ?? x.tariff.customerCategory ?? x.id;
const n = (v: number) => v.toLocaleString(getLocale() === 'vi' ? 'vi-VN' : 'en-US');
/** One line of prices (VND/kWh, before VAT). */
export function tariffPrices(x: TariffDoc): string {
  const tf = x.tariff;
  if (tf.kind === 'flat') return `${n(tf.vndPerKwh)} đ/kWh`;
  if (tf.kind === 'tiered') { let lo = 0; return tf.blocks.map((b) => { const r = b.upToKwh === null ? `${lo + 1}+` : `${lo + 1}–${b.upToKwh}`; lo = b.upToKwh ?? lo; return `${r}: ${n(b.vndPerKwh)}`; }).join(' · ') + ' đ/kWh'; }
  const seen = new Map<string, number>(); for (const b of tf.bands) seen.set(b.name, b.vndPerKwh);
  return [...seen].map(([k, v]) => `${k}: ${n(v)}`).join(' · ') + ' đ/kWh';
}
