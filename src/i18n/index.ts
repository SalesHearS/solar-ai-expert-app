/**
 * Minimal typed i18n. English is the source catalog; Vietnamese was authorised by the owner on 2026-12-22
 * and is the default for people using the app (their choice is remembered on the device).
 */
import { en, type MessageKey } from './en';
import { vi } from './vi';

export type Locale = 'en' | 'vi';
const catalogs: Record<Locale, Partial<Record<MessageKey, string>>> = { en, vi };
let current: Locale = 'en';
const KEY = 'sae.locale';

export function setLocale(l: Locale): void {
  current = l;
  try { localStorage.setItem(KEY, l); } catch { /* storage can be blocked in embedded frames */ }
  try { document.documentElement.lang = l; } catch { /* no DOM in tests or functions */ }
}
export function getLocale(): Locale { return current; }
/** The person's saved choice, else Vietnamese (the initial market). */
export function initialLocale(): Locale {
  try { const v = localStorage.getItem(KEY); if (v === 'en' || v === 'vi') return v; } catch { /* ignore */ }
  return 'vi';
}

export function t(key: MessageKey, params?: Record<string, string | number>): string {
  const raw = catalogs[current][key] ?? en[key] ?? key;
  return params ? raw.replace(/\{(\w+)\}/g, (_, k: string) => String(params[k] ?? `{${k}}`)) : raw;
}

/** Translate a key that may come from validation (zod messages are i18n keys) or plain text. */
export function tMaybe(keyOrText: string): string {
  return keyOrText in en ? t(keyOrText as MessageKey) : keyOrText;
}
export type { MessageKey };
