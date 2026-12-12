import * as Sentry from '@sentry/nextjs';
import { metric } from '@vercel/functions';

export type TelemetryEventName =
  | 'auth.onboarding_completed'
  | 'auth.account_deleted'
  | 'auth.edu_verified'
  | 'listing.created'
  | 'listing.boosted'
  | 'listing.reported'
  | 'listing.auto_hidden'
  | 'appointment.created'
  | 'appointment.confirmed'
  | 'appointment.completed'
  | 'appointment.cancelled'
  | 'appointment.no_show_flagged'
  | 'camcoin.ledger_recorded'
  | 'moderation.blocked';

export function recordTelemetryEvent(
  eventName: TelemetryEventName,
  attributes?: Record<string, string | number | boolean>
): void {
  try {
    const stringAttrs: Record<string, string> = {};
    if (attributes) {
      for (const [k, v] of Object.entries(attributes)) {
        stringAttrs[k] = String(v);
      }
    }
    metric(`campass.${eventName}`, 1, stringAttrs);
  } catch {
    // metric() là no-op ngoài môi trường Vercel Runtime
  }

  if (process.env.NODE_ENV !== 'test') {
    Sentry.addBreadcrumb({
      category: 'campass.firehose',
      message: eventName,
      data: attributes,
      level: 'info',
    });
  }
}

export function captureServerException(
  error: unknown,
  context: { action: string; userId?: string; extra?: Record<string, unknown> }
): void {
  if (process.env.SENTRY_DSN || process.env.NEXT_PUBLIC_SENTRY_DSN) {
    Sentry.captureException(error, {
      tags: {
        action: context.action,
      },
      user: context.userId ? { id: context.userId } : undefined,
      extra: context.extra,
    });
  } else if (process.env.NODE_ENV !== 'test') {
    console.error(`[CamPass Error][${context.action}]`, error);
  }
}
