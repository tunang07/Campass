import 'server-only';

import { sql } from 'drizzle-orm';
import { db, extractQueryRows } from '@/db';
import { ensureDatabaseReady } from '@/db/ensure-ready';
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
 * Thực thi các hàm SQL bảo trì 26 bảng cho Oracle Docker (không phụ thuộc `pg_cron`):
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
