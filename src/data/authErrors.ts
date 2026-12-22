import type { MessageKey } from '../i18n';

/** Plain-language handling of Google sign-in problems, mostly on phones. Pure, so it is unit-tested. */

export function authErrorCode(e: unknown): string {
  return typeof e === 'object' && e !== null && 'code' in e ? String((e as { code: unknown }).code) : '';
}

/** i18n key for a sign-in error; the caller passes the code for the generic message. */
export function authErrorKey(e: unknown): MessageKey {
  const code = authErrorCode(e);
  if (code === 'auth/popup-blocked') return 'auth.err.popupBlocked';
  if (code === 'auth/network-request-failed') return 'auth.err.network';
  if (code === 'auth/web-storage-unsupported' || code === 'auth/operation-not-supported-in-this-environment') return 'auth.err.storage';
  if (code === 'auth/unauthorized-domain') return 'auth.err.domain';
  if (code === 'auth/disallowed-useragent') return 'auth.err.inApp';
  return 'auth.err.other';
}

/**
 * Google refuses sign-in inside apps' built-in browsers (error disallowed_useragent), e.g. a link opened from Zalo,
 * Facebook or Messenger. Returns the app's name so the page can say how to open the link in Safari or Chrome.
 */
export function inAppBrowser(ua: string): string | null {
  if (/Zalo/i.test(ua)) return 'Zalo';
  if (/FBAN|FBAV|FB_IAB|FBIOS|Messenger/i.test(ua)) return 'Facebook/Messenger';
  if (/Instagram/i.test(ua)) return 'Instagram';
  if (/\bLine\//.test(ua)) return 'LINE';
  if (/TikTok|musical_ly|BytedanceWebview/i.test(ua)) return 'TikTok';
  if (/Telegram/i.test(ua)) return 'Telegram';
  if (/Android/i.test(ua) && /; wv\)/.test(ua)) return 'app';
  return null;
}

export function isAndroid(ua: string): boolean { return /Android/i.test(ua); }

/** Android only: a link that asks the phone to open this page in Chrome. */
export function chromeIntentUrl(href: string): string {
  const u = new URL(href);
  return `intent://${u.host}${u.pathname}${u.search}#Intent;scheme=https;package=com.android.chrome;end`;
}
