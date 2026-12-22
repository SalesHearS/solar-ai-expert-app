import { getLocale, t } from '../i18n';

const tag = () => (getLocale() === 'vi' ? 'vi-VN' : 'en-US');
export const vnd = (v: number) => `${Math.round(v).toLocaleString(tag())} ₫`;
export const fmtDateTime = (iso: string) => new Date(iso).toLocaleString(getLocale() === 'vi' ? 'vi-VN' : 'en-GB', { timeZone: 'Asia/Ho_Chi_Minh', dateStyle: 'medium', timeStyle: 'short' });
export const statusLabel = (s: string) => t(`status.${s}` as Parameters<typeof t>[0]);

/** Compact VND for tiles: 157,692,150 → "157.7 M ₫" / "157,7 tr ₫" (full value stays available as a title/tooltip). */
export const vndCompact = (v: number) => {
  const a = Math.abs(v);
  const vi = getLocale() === 'vi';
  const d = (x: number, n: number) => (vi ? x.toFixed(n).replace('.', ',') : x.toFixed(n));
  if (a >= 1e9) return `${d(v / 1e9, 2)} ${vi ? 'tỷ' : 'B'} ₫`;
  if (a >= 1e6) return `${d(v / 1e6, 1)} ${vi ? 'tr' : 'M'} ₫`;
  return vnd(v);
};
