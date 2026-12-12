export type InAppHostApp =
  | 'Facebook'
  | 'Messenger'
  | 'Zalo'
  | 'Instagram'
  | 'Line'
  | 'TikTok'
  | 'Threads';

export interface WebViewDetection {
  isInAppWebView: boolean;
  hostApp: InAppHostApp | null;
  platform: 'ios' | 'android' | 'other';
}

/**
 * Nhận diện trình duyệt nội bộ (In-App WebView) của Facebook, Messenger, Zalo, Instagram, Line, TikTok.
 * Giải quyết triệt để lỗi Google OAuth `403 disallowed_useragent` & lỗi upload file `.HEIC` trên WebView.
 */
export function detectInAppWebView(userAgent: string | null | undefined): WebViewDetection {
  const ua = (userAgent ?? '').trim();
  if (!ua) {
    return { isInAppWebView: false, hostApp: null, platform: 'other' };
  }

  const isIos = /iPhone|iPad|iPod/i.test(ua);
  const isAndroid = /Android/i.test(ua);
  const platform: WebViewDetection['platform'] = isIos
    ? 'ios'
    : isAndroid
      ? 'android'
      : 'other';

  let hostApp: InAppHostApp | null = null;
  if (/\bZalo\b|ZaloTheme/i.test(ua)) {
    hostApp = 'Zalo';
  } else if (/\bMessenger\b|FB_IAB\/MESSENGER|Orca-Android/i.test(ua)) {
    hostApp = 'Messenger';
  } else if (/FBAN|FBAV|FB_IAB/i.test(ua)) {
    hostApp = 'Facebook';
  } else if (/\bInstagram\b/i.test(ua)) {
    hostApp = 'Instagram';
  } else if (/\bLine\//i.test(ua)) {
    hostApp = 'Line';
  } else if (/BytedanceWebview|musical_ly|TikTok/i.test(ua)) {
    hostApp = 'TikTok';
  } else if (/\bBarcelona\b/i.test(ua)) {
    hostApp = 'Threads';
  }

  return {
    isInAppWebView: hostApp !== null,
    hostApp,
    platform,
  };
}

/**
 * Tạo đường dẫn Android Intent để mở thẳng URL hiện tại ra Google Chrome hệ thống trong 1 chạm.
 */
export function buildAndroidChromeIntentUrl(currentUrl: string): string | null {
  try {
    const parsed = new URL(currentUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    const scheme = parsed.protocol.replace(':', '');
    const withoutScheme = currentUrl.replace(/^https?:\/\//i, '');
    return `intent://${withoutScheme}#Intent;scheme=${scheme};package=com.android.chrome;end`;
  } catch {
    return null;
  }
}
