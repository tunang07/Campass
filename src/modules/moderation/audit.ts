import 'server-only';

import { createHash } from 'node:crypto';
import { and, desc, eq } from 'drizzle-orm';
import { db, type AppDatabase } from '@/db';
import { adminAuditLogs } from '@/db/schema';
import { recordTelemetryEvent, type TelemetryEventName } from '@/lib/telemetry';

/**
 * Audit log bất biến (Append-Only) phía server cho mọi thao tác Back-Office.
 * Ghi trực tiếp vào bảng PostgreSQL `public.admin_audit_logs` (khóa UPDATE/DELETE bằng trigger `42501`),
 * băm IP bằng SHA-256 trước khi lưu `ip_hash`, và phát metric low-cardinality `campass.admin.*`.
 */

export type AdminAuditAction =
  | 'LISTING_APPROVE_RESTORE'
  | 'LISTING_REMOVE_VIOLATION'
  | 'LISTING_HIDE'
  | 'BUNDLE_SET_STATUS'
  | 'USER_WARN'
  | 'USER_BAN'
  | 'USER_UNBAN'
  | 'USER_ROLE_CHANGE'
  | 'SAFE_SPOT_TOGGLE'
  | 'EMAIL_TEST_SENT'
  | 'MAINTENANCE_RUN'
  | 'ACCESS_DENIED';

export type AdminAuditTargetType =
  | 'LISTING'
  | 'BUNDLE'
  | 'USER'
  | 'LANDMARK'
  | 'SYSTEM';

export interface WriteAdminAuditLogInput {
  action: AdminAuditAction;
  actorId: string;
  actorRole: string;
  targetType: AdminAuditTargetType;
  targetId: string;
  /** Lý do / ghi chú đã được cắt gọn, KHÔNG chứa SĐT hay dữ liệu nhạy cảm */
  reason?: string;
  meta?: Record<string, unknown>;
  diff?: Record<string, unknown>;
  clientIp?: string | null;
}

export interface AdminAuditEntry {
  id: number;
  action: string;
  actorId: string;
  actorRole: string | null;
  targetType: string;
  targetId: string;
  reason: string | null;
  diffJsonb: Record<string, unknown> | null;
  ipHash: string | null;
  createdAt: Date;
  atIso: string;
}

const AUDIT_ACTION_TO_EVENT: Record<AdminAuditAction, TelemetryEventName> = {
  LISTING_APPROVE_RESTORE: 'admin.listing_moderated',
  LISTING_REMOVE_VIOLATION: 'admin.listing_moderated',
  LISTING_HIDE: 'admin.listing_moderated',
  BUNDLE_SET_STATUS: 'admin.bundle_moderated',
  USER_WARN: 'admin.user_warned',
  USER_BAN: 'admin.user_ban_toggled',
  USER_UNBAN: 'admin.user_ban_toggled',
  USER_ROLE_CHANGE: 'admin.user_role_changed',
  SAFE_SPOT_TOGGLE: 'admin.safe_spot_toggled',
  EMAIL_TEST_SENT: 'admin.email_test_sent',
  MAINTENANCE_RUN: 'admin.maintenance_run',
  ACCESS_DENIED: 'admin.access_denied',
};

const MAX_AUDIT_READ_LIMIT = 100;

export function hashAuditIp(rawIp: string | null | undefined): string | null {
  if (!rawIp) return null;
  const trimmed = rawIp.trim();
  if (trimmed.length === 0 || trimmed === 'unknown') {
    return null;
  }
  return createHash('sha256').update(trimmed).digest('hex');
}

function mapRowToEntry(
  row: typeof adminAuditLogs.$inferSelect
): AdminAuditEntry {
  const diffObj = row.diffJsonb ?? null;
  const roleFromDiff =
    diffObj && typeof diffObj.actorRole === 'string' ? diffObj.actorRole : null;

  return {
    id: row.id,
    action: row.action,
    actorId: row.actorId,
    actorRole: roleFromDiff,
    targetType: row.targetType,
    targetId: row.targetId,
    reason: row.reason ?? null,
    diffJsonb: diffObj,
    ipHash: row.ipHash ? row.ipHash.trim() : null,
    createdAt: row.createdAt,
    atIso: row.createdAt.toISOString(),
  };
}

export type AdminAuditDbExecutor =
  | AppDatabase
  | Parameters<Parameters<AppDatabase['transaction']>[0]>[0];

export async function writeAdminAuditLog(
  entry: WriteAdminAuditLogInput,
  executor: AdminAuditDbExecutor = db
): Promise<AdminAuditEntry> {
  const truncatedReason = entry.reason ? entry.reason.slice(0, 300) : null;
  const ipHash = hashAuditIp(entry.clientIp);
  const diffJsonb: Record<string, unknown> = {
    actorRole: entry.actorRole,
    ...(entry.meta ?? {}),
    ...(entry.diff ?? {}),
  };

  const inserted = await executor
    .insert(adminAuditLogs)
    .values({
      actorId: entry.actorId,
      action: entry.action,
      targetType: entry.targetType,
      targetId: entry.targetId,
      reason: truncatedReason,
      diffJsonb,
      ipHash,
    })
    .returning();

  const saved = mapRowToEntry(inserted[0]!);

  recordTelemetryEvent(AUDIT_ACTION_TO_EVENT[entry.action], {
    action: entry.action,
    actorRole: entry.actorRole,
    targetType: entry.targetType,
  });

  if (process.env.NODE_ENV !== 'test') {
    console.info('[CamPass][AdminAudit]', JSON.stringify(saved));
  }

  return saved;
}

export interface ListAdminAuditLogsOptions {
  limit?: number;
  targetType?: AdminAuditTargetType;
  targetId?: string;
  database?: AppDatabase;
}

export async function listAdminAuditLogs(
  options: ListAdminAuditLogsOptions = {}
): Promise<AdminAuditEntry[]> {
  const database = options.database ?? db;
  const rawLimit = options.limit ?? 50;
  const safeLimit = Math.min(
    Math.max(Math.trunc(Number.isFinite(rawLimit) ? rawLimit : 50), 1),
    MAX_AUDIT_READ_LIMIT
  );

  const conditions = [];
  if (options.targetType) {
    conditions.push(eq(adminAuditLogs.targetType, options.targetType));
  }
  if (options.targetId) {
    conditions.push(eq(adminAuditLogs.targetId, options.targetId));
  }

  const baseQuery = database.select().from(adminAuditLogs);
  const rows =
    conditions.length > 0
      ? await baseQuery
          .where(and(...conditions))
          .orderBy(desc(adminAuditLogs.createdAt), desc(adminAuditLogs.id))
          .limit(safeLimit)
      : await baseQuery
          .orderBy(desc(adminAuditLogs.createdAt), desc(adminAuditLogs.id))
          .limit(safeLimit);

  return rows.map(mapRowToEntry);
}
