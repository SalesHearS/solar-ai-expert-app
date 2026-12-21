import { t } from '../i18n';

export const vnd = (v: number) => `${Math.round(v).toLocaleString('en-US')} ₫`;
export const fmtDateTime = (iso: string) => new Date(iso).toLocaleString('en-GB', { timeZone: 'Asia/Ho_Chi_Minh', dateStyle: 'medium', timeStyle: 'short' });
export const statusLabel = (s: string) => t(`status.${s}` as Parameters<typeof t>[0]);

/** Compact VND for tiles: 157,692,150 → "157.7 M ₫" (full value stays available as a title/tooltip). */
export const vndCompact = (v: number) => {
  const a = Math.abs(v);
  if (a >= 1e9) return `${(v / 1e9).toFixed(2)} B ₫`;
  if (a >= 1e6) return `${(v / 1e6).toFixed(1)} M ₫`;
  return vnd(v);
};
