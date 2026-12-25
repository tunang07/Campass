import * as Sentry from '@sentry/nextjs';
import { validateBootEnv } from '@/lib/env';
import { buildSentryBaseOptions } from '@/lib/sentry';

export async function register(): Promise<void> {
  // Kiểm tra cấu hình Fail-Fast ngay lúc khởi động runtime (bỏ qua trong pha build tĩnh)
  if (process.env.NEXT_PHASE !== 'phase-production-build') {
    validateBootEnv();
  }

  const dsn = process.env.SENTRY_DSN || process.env.NEXT_PUBLIC_SENTRY_DSN;
  if (!dsn) {
    return;
  }

  Sentry.init(buildSentryBaseOptions(dsn));
}

export const onRequestError = Sentry.captureRequestError;
