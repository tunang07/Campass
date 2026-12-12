import 'server-only';

import { recordTelemetryEvent, type TelemetryEventName } from '@/lib/telemetry';

/**
 * Audit log phía server cho mọi thao tác Back-Office.
 *
 * Hệ thống giữ CỐ ĐỊNH 15 bảng nghiệp vụ nên KHÔNG tạo bảng `admin_audit_logs`.
 * Mỗi hành động được ghi dưới dạng:
 *   1. 1 dòng JSON có cấu trúc (`[CamPass][AdminAudit] {...}`) vào log runtime của máy chủ (Vercel Logs)
 *   2. 1 metric low-cardinality `campass.admin.*` (KHÔNG chứa PII hay ID người dùng trong tag)
 *   3. Bộ đệm vòng trong bộ nhớ (chỉ để kiểm thử xác minh audit đã được ghi)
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

export interface AdminAuditEntry {
  action: AdminAuditAction;
  actorId: string;
  actorRole: string;
  targetType: 'LISTING' | 'BUNDLE' | 'USER' | 'LANDMARK' | 'SYSTEM';
  targetId: string;
  /** Lý do / ghi chú đã được cắt gọn, KHÔNG chứa SĐT hay dữ liệu nhạy cảm */
  reason?: string;
  meta?: Record<string, string | number | boolean>;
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

const RING_BUFFER_LIMIT = 200;
const auditRingBuffer: AdminAuditEntry[] = [];

export function writeAdminAuditLog(
  entry: Omit<AdminAuditEntry, 'atIso'>
): AdminAuditEntry {
  const full: AdminAuditEntry = {
    ...entry,
    reason: entry.reason ? entry.reason.slice(0, 300) : undefined,
    atIso: new Date().toISOString(),
  };

  auditRingBuffer.push(full);
  if (auditRingBuffer.length > RING_BUFFER_LIMIT) {
    auditRingBuffer.shift();
  }

  recordTelemetryEvent(AUDIT_ACTION_TO_EVENT[entry.action], {
    action: entry.action,
    actorRole: entry.actorRole,
    targetType: entry.targetType,
  });

  if (process.env.NODE_ENV !== 'test') {
    console.info('[CamPass][AdminAudit]', JSON.stringify(full));
  }

  return full;
}

export function getAdminAuditLogsForTesting(): readonly AdminAuditEntry[] {
  return auditRingBuffer;
}

export function clearAdminAuditLogsForTesting(): void {
  auditRingBuffer.length = 0;
}
