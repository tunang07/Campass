'use client';

import React, {
  forwardRef,
  useCallback,
  useEffect,
  useId,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';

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
  reset: (widgetId?: string) => void;
  remove: (widgetId: string) => void;
}

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

export interface TurnstileWidgetHandle {
  reset: () => void;
}

export interface TurnstileWidgetProps {
  onTokenChange: (token: string) => void;
  className?: string;
  resetKey?: number;
  siteKey?: string;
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
 * Cloudflare Turnstile Widget thật cho các biểu mẫu trọng yếu (OTP .edu.vn, Onboarding, Đặt hẹn, Tải ảnh, Đăng nhập):
 * - Chỉ hiển thị khi `NEXT_PUBLIC_TURNSTILE_SITE_KEY` được cấu hình (trên Production / Staging).
 * - Hỗ trợ reset chủ động qua `resetKey` hoặc `ref` (`TurnstileWidgetHandle.reset()`), đồng thời tự xóa token hết hạn về `''`.
 */
export const TurnstileWidget = forwardRef<
  TurnstileWidgetHandle,
  TurnstileWidgetProps
>(function TurnstileWidget(
  { onTokenChange, className, resetKey, siteKey: explicitSiteKey },
  ref
): React.JSX.Element | null {
  const siteKey = (
    explicitSiteKey ??
    process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ??
    ''
  ).trim();
  const [mounted, setMounted] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const widgetIdRef = useRef<string | null>(null);
  const callbackRef = useRef(onTokenChange);
  const prevResetKeyRef = useRef<number | undefined>(resetKey);
  const reactId = useId();

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    callbackRef.current = onTokenChange;
  }, [onTokenChange]);

  const performReset = useCallback(() => {
    callbackRef.current('');
    if (typeof window !== 'undefined' && widgetIdRef.current && window.turnstile) {
      try {
        window.turnstile.reset(widgetIdRef.current);
      } catch {
        // Ignore stale widget reset race
      }
    }
  }, []);

  useImperativeHandle(
    ref,
    () => ({
      reset: performReset,
    }),
    [performReset]
  );

  useEffect(() => {
    if (resetKey === undefined) {
      prevResetKeyRef.current = undefined;
      return;
    }
    if (
      prevResetKeyRef.current !== undefined &&
      resetKey !== prevResetKeyRef.current
    ) {
      prevResetKeyRef.current = resetKey;
      performReset();
      return;
    }
    prevResetKeyRef.current = resetKey;
  }, [resetKey, performReset]);

  useEffect(() => {
    if (!mounted || !siteKey) {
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
          callbackRef.current('');
        },
        'error-callback': () => {
          callbackRef.current('');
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
  }, [mounted, siteKey]);

  if (!mounted || !siteKey) {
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
});
