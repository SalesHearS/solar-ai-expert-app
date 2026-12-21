import { t } from '../i18n';

export const vnd = (v: number) => `${Math.round(v).toLocaleString('en-US')} ₫`;
export const fmtDateTime = (iso: string) => new Date(iso).toLocaleString('en-GB', { timeZone: 'Asia/Ho_Chi_Minh', dateStyle: 'medium', timeStyle: 'short' });
export const statusLabel = (s: string) => t(`status.${s}` as Parameters<typeof t>[0]);
