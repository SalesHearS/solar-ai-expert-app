import { describe, expect, it } from 'vitest';
import { authErrorKey, chromeIntentUrl, inAppBrowser } from '../../src/data/authErrors';

const IPHONE_SAFARI = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';
const ANDROID_CHROME = 'Mozilla/5.0 (Linux; Android 14; SM-A546E) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';
const ZALO_IOS = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Zalo iOS';
const FB_ANDROID = 'Mozilla/5.0 (Linux; Android 14; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0 Mobile Safari/537.36 [FB_IAB/FB4A;FBAV/490.0.0.0;]';
const ANDROID_WEBVIEW = 'Mozilla/5.0 (Linux; Android 14; SM-A546E; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0 Mobile Safari/537.36';

describe('mobile sign-in help', () => {
  it('normal phone browsers are not flagged', () => {
    expect(inAppBrowser(IPHONE_SAFARI)).toBeNull();
    expect(inAppBrowser(ANDROID_CHROME)).toBeNull();
  });
  it('in-app browsers that Google blocks are named', () => {
    expect(inAppBrowser(ZALO_IOS)).toBe('Zalo');
    expect(inAppBrowser(FB_ANDROID)).toBe('Facebook/Messenger');
    expect(inAppBrowser(ANDROID_WEBVIEW)).toBe('app');
  });
  it('maps Firebase error codes to plain messages', () => {
    expect(authErrorKey({ code: 'auth/popup-blocked' })).toBe('auth.err.popupBlocked');
    expect(authErrorKey({ code: 'auth/network-request-failed' })).toBe('auth.err.network');
    expect(authErrorKey({ code: 'auth/web-storage-unsupported' })).toBe('auth.err.storage');
    expect(authErrorKey(new Error('x'))).toBe('auth.err.other');
  });
  it('builds an Android link that opens the same page in Chrome', () => {
    expect(chromeIntentUrl('https://example.web.app/leads?x=1')).toBe('intent://example.web.app/leads?x=1#Intent;scheme=https;package=com.android.chrome;end');
  });
});
