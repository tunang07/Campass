import * as Sentry from '@sentry/nextjs';
import { buildSentryBaseOptions } from '@/lib/sentry';

export async function register(): Promise<void> {
  const dsn = process.env.SENTRY_DSN || process.env.NEXT_PUBLIC_SENTRY_DSN;
  if (!dsn) {
    return;
  }

  Sentry.init(buildSentryBaseOptions(dsn));
}

export const onRequestError = Sentry.captureRequestError;
