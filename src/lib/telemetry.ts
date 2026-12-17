import * as Sentry from '@sentry/nextjs';
import { scrubPiiText } from '@/lib/sentry';

export const MAX_METRIC_KEYS = 500;

export type MetricTagValue = string | number | boolean;
export type MetricTags = Record<string, MetricTagValue>;
export type StructuredLogLevel = 'debug' | 'info' | 'warn' | 'error';

export interface TelemetryMetricBucket {
  name: string;
  tags: Record<string, string>;
  count: number;
  sum: number;
  min: number;
  max: number;
  lastValue: number;
  lastUpdatedAt: string;
}

export interface TelemetryMetricsSnapshot {
  startedAt: string;
  totalKeys: number;
  maxKeys: number;
  droppedKeys: number;
  metrics: Record<string, TelemetryMetricBucket>;
}

interface TelemetryStoreState {
  startedAt: string;
  droppedKeys: number;
  buckets: Map<string, TelemetryMetricBucket>;
}

declare global {
  var __campassTelemetryStore: TelemetryStoreState | undefined;
}

const SENSITIVE_META_KEY_PATTERN =
  /phone|email|otp|pin|token|secret|cookie|password|encrypted|authorization|apikey|api_key|bank|account_?number|stk/i;

function getTelemetryStore(): TelemetryStoreState {
  if (!globalThis.__campassTelemetryStore) {
    globalThis.__campassTelemetryStore = {
      startedAt: new Date().toISOString(),
      droppedKeys: 0,
      buckets: new Map<string, TelemetryMetricBucket>(),
    };
  }
  return globalThis.__campassTelemetryStore;
}

function normalizeTags(tags?: MetricTags): Record<string, string> {
  if (!tags) {
    return {};
  }
  const normalized: Record<string, string> = {};
  const keys = Object.keys(tags).sort();
  for (const key of keys) {
    const cleanKey = key.trim().slice(0, 64);
    if (!cleanKey) continue;
    const rawVal = String(tags[key]);
    normalized[cleanKey] = SENSITIVE_META_KEY_PATTERN.test(cleanKey)
      ? '[REDACTED]'
      : scrubPiiText(rawVal).slice(0, 128);
  }
  return normalized;
}

function buildMetricCompositeKey(
  name: string,
  normalizedTags: Record<string, string>
): string {
  const entries = Object.entries(normalizedTags);
  if (entries.length === 0) {
    return name;
  }
  const suffix = entries.map(([k, v]) => `${k}=${v}`).join(',');
  return `${name}|${suffix}`;
}

/**
 * Ghi nhận chỉ số vận hành tự host trên RAM ($0 — độc lập nền tảng, không phụ thuộc cloud telemetry):
 * Giới hạn cứng `MAX_METRIC_KEYS = 500` khóa để chống rò rỉ bộ nhớ trên container Docker 24/7.
 */
export function recordMetric(
  name: string,
  value = 1,
  tags?: MetricTags
): void {
  const cleanName = name.trim();
  if (!cleanName || !Number.isFinite(value)) {
    return;
  }

  const store = getTelemetryStore();
  const normalizedTags = normalizeTags(tags);
  const compositeKey = buildMetricCompositeKey(cleanName, normalizedTags);
  const nowIso = new Date().toISOString();

  const existing = store.buckets.get(compositeKey);
  if (existing) {
    existing.count += 1;
    existing.sum = Number((existing.sum + value).toFixed(4));
    existing.min = Math.min(existing.min, value);
    existing.max = Math.max(existing.max, value);
    existing.lastValue = value;
    existing.lastUpdatedAt = nowIso;
    return;
  }

  if (store.buckets.size >= MAX_METRIC_KEYS) {
    const oldestKey = store.buckets.keys().next().value;
    if (oldestKey !== undefined) {
      store.buckets.delete(oldestKey);
      store.droppedKeys += 1;
    }
  }

  store.buckets.set(compositeKey, {
    name: cleanName,
    tags: normalizedTags,
    count: 1,
    sum: Number(value.toFixed(4)),
    min: value,
    max: value,
    lastValue: value,
    lastUpdatedAt: nowIso,
  });
}

export const metric = recordMetric;

export function getTelemetryMetricsSnapshot(): TelemetryMetricsSnapshot {
  const store = getTelemetryStore();
  const metrics: Record<string, TelemetryMetricBucket> = {};
  for (const [key, bucket] of store.buckets.entries()) {
    metrics[key] = {
      ...bucket,
      tags: { ...bucket.tags },
    };
  }
  return {
    startedAt: store.startedAt,
    totalKeys: store.buckets.size,
    maxKeys: MAX_METRIC_KEYS,
    droppedKeys: store.droppedKeys,
    metrics,
  };
}

export function resetTelemetryMetricsForTest(): void {
  globalThis.__campassTelemetryStore = {
    startedAt: new Date().toISOString(),
    droppedKeys: 0,
    buckets: new Map<string, TelemetryMetricBucket>(),
  };
}

function scrubUnknownValue(
  value: unknown,
  depth = 0,
  seen = new WeakSet<object>()
): unknown {
  if (value === null || value === undefined) {
    return value;
  }
  if (typeof value === 'string') {
    return scrubPiiText(value);
  }
  if (typeof value === 'number' || typeof value === 'boolean') {
    return value;
  }
  if (value instanceof Error) {
    return {
      name: value.name,
      message: scrubPiiText(value.message),
    };
  }
  if (depth >= 4) {
    return '[TRUNCATED]';
  }
  if (Array.isArray(value)) {
    return value
      .slice(0, 20)
      .map((item) => scrubUnknownValue(item, depth + 1, seen));
  }
  if (typeof value === 'object') {
    if (seen.has(value)) {
      return '[CIRCULAR]';
    }
    seen.add(value);
    const out: Record<string, unknown> = {};
    for (const [key, nested] of Object.entries(value)) {
      if (SENSITIVE_META_KEY_PATTERN.test(key)) {
        out[key] = '[REDACTED]';
      } else {
        out[key] = scrubUnknownValue(nested, depth + 1, seen);
      }
    }
    return out;
  }
  return scrubPiiText(String(value));
}

/**
 * Tạo dòng JSON log chuẩn hóa một dòng đã đi qua bộ lọc PII (`scrubPiiText`) tuân thủ BVDLCN 2025.
 * Ghi ra Docker stdout/stderr khi `NODE_ENV !== 'test'` (tắt trong Vitest để giữ sạch màn hình test).
 */
export function logStructuredEvent(
  level: StructuredLogLevel,
  event: string,
  meta?: Record<string, unknown>
): string {
  const scrubbedMeta = meta
    ? (scrubUnknownValue(meta) as Record<string, unknown>)
    : undefined;

  const payload = {
    ts: new Date().toISOString(),
    level,
    event: scrubPiiText(event),
    ...(scrubbedMeta ? { meta: scrubbedMeta } : {}),
  };

  const jsonLine = JSON.stringify(payload);

  if (process.env.NODE_ENV !== 'test') {
    if (level === 'error') {
      console.error(jsonLine);
    } else if (level === 'warn') {
      console.warn(jsonLine);
    } else {
      console.info(jsonLine);
    }
  }

  return jsonLine;
}

export type TelemetryEventName =
  | 'auth.onboarding_completed'
  | 'auth.account_deleted'
  | 'auth.edu_verified'
  | 'auth.native_registered'
  | 'auth.native_logged_in'
  | 'listing.created'
  | 'listing.updated'
  | 'listing.repassed'
  | 'listing.boosted'
  | 'listing.reported'
  | 'listing.auto_hidden'
  | 'appointment.created'
  | 'appointment.confirmed'
  | 'appointment.one_side_confirmed'
  | 'appointment.completed'
  | 'appointment.cancelled'
  | 'appointment.checked_in'
  | 'appointment.rescheduled'
  | 'appointment.no_show_flagged'
  | 'appointment.phone_revealed'
  | 'appointment.vietqr_rendered'
  | 'appointment.early_access_blocked'
  | 'profile.payout_bank_updated'
  | 'profile.payout_bank_cleared'
  | 'privacy.data_exported'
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
  recordMetric(`campass.${eventName}`, 1, attributes);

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
  context: {
    action?: string;
    route?: string;
    stage?: string;
    userId?: string;
    extra?: Record<string, unknown>;
  }
): void {
  const effectiveAction = context.action ?? context.route ?? 'server.unknown';
  recordMetric('campass.server.exceptions', 1, { action: effectiveAction });

  if (process.env.SENTRY_DSN || process.env.NEXT_PUBLIC_SENTRY_DSN) {
    Sentry.captureException(error, {
      tags: {
        action: effectiveAction,
        ...(context.route ? { route: context.route } : {}),
        ...(context.stage ? { stage: context.stage } : {}),
      },
      user: context.userId ? { id: context.userId } : undefined,
      extra: context.extra,
    });
    return;
  }

  logStructuredEvent('error', 'campass.server.exception', {
    action: effectiveAction,
    ...(context.route ? { route: context.route } : {}),
    ...(context.stage ? { stage: context.stage } : {}),
    ...(context.userId ? { userId: context.userId } : {}),
    error: error instanceof Error ? error.message : String(error),
    ...(context.extra ? { extra: context.extra } : {}),
  });
}
