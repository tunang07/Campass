import 'server-only';

import { sql } from 'drizzle-orm';
import { db, extractQueryRows } from '@/db';
import { ensureDatabaseReady } from '@/db/ensure-ready';
import { outboxEvents } from '@/db/schema';
import { invalidateListingCaches } from '@/lib/cache';
import { metric, recordTelemetryEvent } from '@/lib/telemetry';

export type MaintenanceCronTask = 'expire_appointments' | 'nightly_cleanup';

export interface MaintenanceCronResult {
  task: MaintenanceCronTask;
  durationMs: number;
  summary: Record<string, unknown>;
}

function normalizeJsonbSummary(value: unknown): Record<string, unknown> {
  if (typeof value === 'string') {
    try {
      const parsed: unknown = JSON.parse(value);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      return { raw: value };
    }
  }
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return {};
}

/**
 * Thực thi truy vấn probe nhẹ `SELECT 1` phục vụ endpoint `/api/health?deep=1`.
 */
export async function probeDatabaseHealth(): Promise<void> {
  await ensureDatabaseReady();
  await db.execute(sql`SELECT 1 AS supabase_keepalive`);
}

/**
 * Đếm số sự kiện Outbox bị đẩy vào hàng chờ `DEAD_LETTER` để cảnh báo vận hành.
 */
export async function getOutboxDeadLetterCount(): Promise<number> {
  await ensureDatabaseReady();
  const rows = await db
    .select({ cnt: sql<number>`count(*)::int` })
    .from(outboxEvents)
    .where(sql`${outboxEvents.status} = 'DEAD_LETTER'`);
  return Number(rows[0]?.cnt ?? 0);
}

/**
 * Thực thi các hàm SQL bảo trì vòng đời 30 bảng PostgreSQL:
 * - `expire_appointments`: `public.campass_expire_stale_appointments()` (mỗi 5 phút)
 * - `nightly_cleanup`: `public.campass_nightly_cleanup()` (02:00 sáng hằng ngày trước khi backup)
 */
export async function runDatabaseMaintenanceTask(
  task: MaintenanceCronTask
): Promise<MaintenanceCronResult> {
  await ensureDatabaseReady();

  const startedAt = performance.now();
  const raw =
    task === 'expire_appointments'
      ? await db.execute(
          sql`SELECT public.campass_expire_stale_appointments() AS summary`
        )
      : await db.execute(
          sql`SELECT public.campass_nightly_cleanup() AS summary`
        );

  const durationMs = Number((performance.now() - startedAt).toFixed(2));
  const rows = extractQueryRows<{ summary: unknown }>(raw);
  const summary = normalizeJsonbSummary(rows[0]?.summary);

  if (task === 'nightly_cleanup') {
    try {
      const mediaGcRaw = await db.execute(
        sql`SELECT public.campass_stage_expired_media_gc() AS media_gc`
      );
      const mediaGcRows = extractQueryRows<{ media_gc: unknown }>(mediaGcRaw);
      Object.assign(summary, normalizeJsonbSummary(mediaGcRows[0]?.media_gc));
    } catch {
      // Tương thích ngược cho DB legacy chưa chạy 0018
    }
  }

  // Đồng bộ tức thì Next.js 16.5 'use cache' tags khi Cron thu hồi tin quá hạn / đồ tặng 0đ / combo / cần tìm
  if (task === 'expire_appointments') {
    const changed =
      Number(summary.expired_pending_count ?? 0) +
      Number(summary.expired_unconfirmed_count ?? 0) +
      Number(summary.restored_giveaway_listings_count ?? 0);
    if (changed > 0) {
      invalidateListingCaches();
    }
  } else if (task === 'nightly_cleanup') {
    const closedBundles = Number(summary.closed_listing_bundles ?? 0);
    const expiredWanted = Number(summary.expired_wanted_requests ?? 0);
    if (closedBundles > 0 || expiredWanted > 0) {
      invalidateListingCaches(undefined, {
        wantedRequests: expiredWanted > 0,
      });
    }
  }

  metric('campass.cron.maintenance.runs', 1, {
    task,
    outcome: 'success',
  });
  metric('campass.cron.maintenance.duration_ms', durationMs, { task });
  recordTelemetryEvent('admin.maintenance_run', {
    task,
    source: 'internal_cron',
  });

  return {
    task,
    durationMs,
    summary,
  };
}
