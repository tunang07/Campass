'use client';

import React, { useEffect, useId, useRef } from 'react';

interface TurnstileApi {
  render: (
    container: HTMLElement,
    options: {
      sitekey: string;
      theme?: 'light' | 'dark' | 'auto';
      size?: 'normal' | 'flexible' | 'compact';
      callback?: (token: string) => void;
      'expired-callback'?: () => void;
      'error-callback'?: () => void;
    }
  ) => string;
  remove: (widgetId: string) => void;
}

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

const TURNSTILE_SCRIPT_ID = 'cf-turnstile-api-script';
const TURNSTILE_SCRIPT_SRC =
  'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';

function ensureTurnstileScriptLoaded(onReady: () => void): void {
  if (typeof window === 'undefined') return;
  if (window.turnstile) {
    onReady();
    return;
  }

  let existing = document.getElementById(
    TURNSTILE_SCRIPT_ID
  ) as HTMLScriptElement | null;

  if (!existing) {
    existing = document.createElement('script');
    existing.id = TURNSTILE_SCRIPT_ID;
    existing.src = TURNSTILE_SCRIPT_SRC;
    existing.async = true;
    existing.defer = true;
    document.head.appendChild(existing);
  }

  const handleLoad = () => {
    onReady();
  };
  existing.addEventListener('load', handleLoad, { once: true });
}

/**
 * Cloudflare Turnstile Widget thật cho các biểu mẫu trọng yếu (OTP .edu.vn, Onboarding, Đặt hẹn, Tải ảnh):
 * - Chỉ hiển thị khi `NEXT_PUBLIC_TURNSTILE_SITE_KEY` được cấu hình (trên Production / Staging).
 * - Ở môi trường phát triển cục bộ không đặt khóa, widget tự ẩn hoàn toàn (0 ma sát).
 */
export function TurnstileWidget({
  onTokenChange,
  className,
}: {
  onTokenChange: (token: string | undefined) => void;
  className?: string;
}): React.JSX.Element | null {
  const siteKey = (
    process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ?? ''
  ).trim();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const widgetIdRef = useRef<string | null>(null);
  const callbackRef = useRef(onTokenChange);
  const reactId = useId();

  useEffect(() => {
    callbackRef.current = onTokenChange;
  }, [onTokenChange]);

  useEffect(() => {
    if (!siteKey) {
      return;
    }

    let cancelled = false;
    ensureTurnstileScriptLoaded(() => {
      if (cancelled || !containerRef.current || !window.turnstile) {
        return;
      }
      if (widgetIdRef.current) {
        try {
          window.turnstile.remove(widgetIdRef.current);
        } catch {
          // Ignore stale widget id
        }
      }
      widgetIdRef.current = window.turnstile.render(containerRef.current, {
        sitekey: siteKey,
        theme: 'light',
        size: 'flexible',
        callback: (token: string) => {
          callbackRef.current(token);
        },
        'expired-callback': () => {
          callbackRef.current(undefined);
        },
        'error-callback': () => {
          callbackRef.current(undefined);
        },
      });
    });

    return () => {
      cancelled = true;
      if (widgetIdRef.current && window.turnstile) {
        try {
          window.turnstile.remove(widgetIdRef.current);
        } catch {
          // Ignore unmount race
        }
        widgetIdRef.current = null;
      }
    };
  }, [siteKey]);

  if (!siteKey) {
    return null;
  }

  return (
    <div
      id={`turnstile-${reactId}`}
      ref={containerRef}
      className={className ?? 'min-h-[65px] w-full'}
      data-testid="turnstile-widget"
    />
  );
}
