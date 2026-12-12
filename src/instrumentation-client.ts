import * as Sentry from '@sentry/nextjs';
import { buildSentryBaseOptions } from '@/lib/sentry';

const dsn = process.env.NEXT_PUBLIC_SENTRY_DSN;

if (dsn) {
  Sentry.init({
    ...buildSentryBaseOptions(dsn),
    replaysSessionSampleRate: 0,
    replaysOnErrorSampleRate: 0.25,
  });
}

export const onRouterTransitionStart = Sentry.captureRouterTransitionStart;
