/**
 * Minimal typed i18n. English is the only active locale; `vi` is reserved and falls back to English
 * until localization is explicitly authorised (01_MASTER_PROMPT language rule).
 */
import { en, type MessageKey } from './en';

export type Locale = 'en' | 'vi';
const catalogs: Record<Locale, Partial<Record<MessageKey, string>>> = { en, vi: {} };
let current: Locale = 'en';

export function setLocale(l: Locale): void { current = l; }
export function getLocale(): Locale { return current; }

export function t(key: MessageKey, params?: Record<string, string | number>): string {
  const raw = catalogs[current][key] ?? en[key] ?? key;
  return params ? raw.replace(/\{(\w+)\}/g, (_, k: string) => String(params[k] ?? `{${k}}`)) : raw;
}

/** Translate a key that may come from validation (zod messages are i18n keys) or plain text. */
export function tMaybe(keyOrText: string): string {
  return keyOrText in en ? t(keyOrText as MessageKey) : keyOrText;
}
export type { MessageKey };
