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
  | 'appointment.one_side_confirmed'
  | 'appointment.completed'
  | 'appointment.cancelled'
  | 'appointment.no_show_flagged'
  | 'appointment.phone_revealed'
  | 'appointment.vietqr_rendered'
  | 'appointment.early_access_blocked'
  | 'profile.payout_bank_updated'
  | 'profile.payout_bank_cleared'
  | 'camcoin.ledger_recorded'
  | 'favorites.guest_synced'
  | 'listing.photo_analyzed'
  | 'ai.snap_to_bundle'
  | 'moderation.blocked'
  | 'admin.listing_moderated'
  | 'admin.user_warned'
  | 'admin.user_ban_toggled'
  | 'admin.user_role_changed'
  | 'admin.safe_spot_toggled'
  | 'admin.bundle_moderated'
  | 'admin.email_test_sent'
  | 'admin.maintenance_run'
  | 'admin.access_denied';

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
