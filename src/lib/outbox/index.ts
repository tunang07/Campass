import 'server-only';

import { sql } from 'drizzle-orm';
import { db, extractQueryRows, type AppDatabase } from '@/db';
import { ensureDatabaseReady } from '@/db/ensure-ready';
import { outboxEvents, type OutboxEventStatus } from '@/db/schema';

export type OutboxDbTransaction = Parameters<
  Parameters<AppDatabase['transaction']>[0]
>[0];
export type OutboxQueryableDb = AppDatabase | OutboxDbTransaction;

export const OUTBOX_TOPICS = {
  LISTING_PUBLISHED_MATCH_WISHLIST: 'LISTING_PUBLISHED_MATCH_WISHLIST',
  APPOINTMENT_REMINDER_2H: 'APPOINTMENT_REMINDER_2H',
  APPOINTMENT_NOTIFY: 'APPOINTMENT_NOTIFY',
  MEDIA_STORAGE_PURGE: 'MEDIA_STORAGE_PURGE',
  PRICE_OFFER_RECEIVED: 'PRICE_OFFER_RECEIVED',
  REVIEW_BLIND_WINDOW_PUBLISH: 'REVIEW_BLIND_WINDOW_PUBLISH',
  WANTED_PITCH_RECEIVED: 'WANTED_PITCH_RECEIVED',
  NEW_CHAT_MESSAGE_NOTIFY: 'NEW_CHAT_MESSAGE_NOTIFY',
  GIVEAWAY_HOLD_EXPIRE_CHECK: 'GIVEAWAY_HOLD_EXPIRE_CHECK',
} as const;

export type OutboxTopic = (typeof OUTBOX_TOPICS)[keyof typeof OUTBOX_TOPICS];

export const OUTBOX_DEFAULT_BATCH_LIMIT = 50;
export const OUTBOX_MAX_BATCH_LIMIT = 50;
export const OUTBOX_DEFAULT_MAX_ATTEMPTS = 5;
export const OUTBOX_STALE_PROCESSING_MINUTES = 5;
export const OUTBOX_BACKOFF_SCHEDULE_SECONDS = [
  15, 60, 240, 960, 3840,
] as const;

export interface EnqueueOutboxEventInput {
  topic: OutboxTopic | (string & {});
  aggregateId: string;
  idempotencyKey?: string | null;
  payload: Record<string, unknown>;
  nextRetryAt?: Date;
  maxAttempts?: number;
}

export interface EnqueueOutboxEventResult {
  enqueued: boolean;
  id: number | null;
}

export interface ClaimedOutboxEvent {
  id: number;
  topic: string;
  aggregateId: string;
  idempotencyKey: string | null;
  payload: Record<string, unknown>;
  status: OutboxEventStatus;
  attempts: number;
  maxAttempts: number;
  lastError: string | null;
  nextRetryAt: Date;
  processedAt: Date | null;
  createdAt: Date;
}

interface RawOutboxEventRow {
  id: number | string;
  topic: string;
  aggregate_id: string;
  idempotency_key: string | null;
  payload: Record<string, unknown> | string;
  status: OutboxEventStatus;
  attempts: number | string;
  max_attempts: number | string;
  last_error: string | null;
  next_retry_at: Date | string;
  processed_at: Date | string | null;
  created_at: Date | string;
}

function toDate(value: Date | string): Date {
  return value instanceof Date ? value : new Date(value);
}

function parseJsonPayload(
  raw: Record<string, unknown> | string
): Record<string, unknown> {
  if (typeof raw === 'string') {
    try {
      const parsed: unknown = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      return {};
    }
    return {};
  }
  return raw ?? {};
}

function mapRawOutboxRow(row: RawOutboxEventRow): ClaimedOutboxEvent {
  return {
    id: Number(row.id),
    topic: row.topic,
    aggregateId: row.aggregate_id,
    idempotencyKey: row.idempotency_key ?? null,
    payload: parseJsonPayload(row.payload),
    status: row.status,
    attempts: Number(row.attempts),
    maxAttempts: Number(row.max_attempts),
    lastError: row.last_error ?? null,
    nextRetryAt: toDate(row.next_retry_at),
    processedAt: row.processed_at ? toDate(row.processed_at) : null,
    createdAt: toDate(row.created_at),
  };
}

/**
 * Tính thời gian trễ lũy tiến theo cấp số nhân: 15s -> 60s -> 240s -> 960s -> 3840s.
 */
export function computeOutboxBackoffSeconds(attempts: number): number {
  const index = Math.min(
    Math.max(0, Math.trunc(attempts) - 1),
    OUTBOX_BACKOFF_SCHEDULE_SECONDS.length - 1
  );
  return OUTBOX_BACKOFF_SCHEDULE_SECONDS[index]!;
}

/**
 * Ghi sự kiện vào bảng `outbox_events` trong cùng Transaction nghiệp vụ (lũy đẳng tuyệt đối
 * qua `ON CONFLICT (idempotency_key) DO NOTHING`).
 */
export async function enqueueOutboxEvent(
  txOrDb: OutboxQueryableDb,
  input: EnqueueOutboxEventInput
): Promise<EnqueueOutboxEventResult> {
  const normalizedKey =
    typeof input.idempotencyKey === 'string' &&
    input.idempotencyKey.trim().length > 0
      ? input.idempotencyKey.trim()
      : null;

  const maxAttempts = Math.max(
    1,
    Math.trunc(input.maxAttempts ?? OUTBOX_DEFAULT_MAX_ATTEMPTS)
  );

  const inserted = await txOrDb
    .insert(outboxEvents)
    .values({
      topic: input.topic,
      aggregateId: input.aggregateId,
      idempotencyKey: normalizedKey,
      payload: input.payload,
      status: 'PENDING',
      attempts: 0,
      maxAttempts,
      nextRetryAt: input.nextRetryAt ?? new Date(),
    })
    .onConflictDoNothing({
      target: outboxEvents.idempotencyKey,
    })
    .returning({ id: outboxEvents.id });

  const row = inserted[0];
  if (!row) {
    return { enqueued: false, id: null };
  }

  return { enqueued: true, id: Number(row.id) };
}

/**
 * Nhận tối đa `limit` (<= 50) sự kiện đến hạn xử lý trong 1 Transaction ngắn (< 10ms)
 * dùng `FOR UPDATE SKIP LOCKED`. Giải cứu trước các job bị treo `PROCESSING` quá 5 phút.
 * Đóng Transaction ngay trước khi trả danh sách cho Dispatcher gọi HTTP ngoài.
 */
export async function claimPendingOutboxBatch(
  database: AppDatabase = db,
  limit = OUTBOX_DEFAULT_BATCH_LIMIT
): Promise<ClaimedOutboxEvent[]> {
  if (database === db) {
    await ensureDatabaseReady();
  }

  const effectiveLimit = Math.min(
    Math.max(1, Math.trunc(limit)),
    OUTBOX_MAX_BATCH_LIMIT
  );

  return database.transaction(async (tx) => {
    await tx.execute(sql`
      UPDATE outbox_events
      SET
        status = CASE
          WHEN attempts < max_attempts THEN 'PENDING'
          ELSE 'DEAD_LETTER'
        END,
        last_error = CASE
          WHEN attempts >= max_attempts
            THEN COALESCE(last_error, 'Processing lease timed out after 5 minutes')
          ELSE last_error
        END,
        next_retry_at = CASE
          WHEN attempts < max_attempts THEN NOW()
          ELSE next_retry_at
        END
      WHERE status = 'PROCESSING'
        AND next_retry_at <= NOW() - INTERVAL '5 minutes'
    `);

    const rawResult = await tx.execute(sql`
      WITH picked AS (
        SELECT id
        FROM outbox_events
        WHERE status = 'PENDING' AND next_retry_at <= NOW()
        ORDER BY next_retry_at ASC
        LIMIT ${effectiveLimit}
        FOR UPDATE SKIP LOCKED
      )
      UPDATE outbox_events o
      SET
        status = 'PROCESSING',
        attempts = o.attempts + 1,
        next_retry_at = NOW()
      FROM picked
      WHERE o.id = picked.id
      RETURNING
        o.id,
        o.topic,
        o.aggregate_id,
        o.idempotency_key,
        o.payload,
        o.status,
        o.attempts,
        o.max_attempts,
        o.last_error,
        o.next_retry_at,
        o.processed_at,
        o.created_at
    `);

    const rows = extractQueryRows<RawOutboxEventRow>(rawResult);
    return rows.map(mapRawOutboxRow).sort((a, b) => a.id - b.id);
  });
}
