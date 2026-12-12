'use server';

import { revalidatePath } from 'next/cache';
import {
  changeUserRoleAsAdmin,
  moderateListingAsStaff,
  runMaintenanceAsAdmin,
  sendDeliverabilityTestEmailAsAdmin,
  setBundleStatusAsStaff,
  setUserBanStatusAsStaff,
  toggleSafeSpotAsAdmin,
  warnUserAsStaff,
  type AdminTestEmailResult,
  type ModerateListingInput,
} from '@/lib/admin/admin-mutations';
import type { UserRole } from '@/lib/dal/auth';
import { captureServerException } from '@/lib/telemetry';
import { actionErr, type ActionResult } from '@/types/actions';

/**
 * LỚP 3 — Server Actions của Back-Office.
 *
 * File này CHỈ chứa các Server Action mỏng (chữ ký không nhận `database` / `overrideIdentity`
 * từ trình duyệt). Toàn bộ RBAC từ DB tươi + Zod + ma trận chống leo thang quyền + audit log
 * nằm trong `@/lib/admin/admin-mutations` (server-only, KHÔNG phơi ra thành endpoint).
 */

async function guarded<T>(
  actionName: string,
  run: () => Promise<ActionResult<T>>,
  revalidate: string[]
): Promise<ActionResult<T>> {
  try {
    const res = await run();
    if (res.ok) {
      for (const path of revalidate) {
        revalidatePath(path);
      }
    }
    return res;
  } catch (error) {
    captureServerException(error, { action: actionName });
    return actionErr('INTERNAL_ERROR', 'Không thể thực hiện thao tác quản trị lúc này.');
  }
}

export async function adminModerateListingAction(
  input: ModerateListingInput
): Promise<ActionResult<{ listingId: string; newStatus: string; slug: string }>> {
  return guarded(
    'adminModerateListingAction',
    () => moderateListingAsStaff(input),
    ['/admin', '/admin/moderation']
  );
}

export async function adminSetBundleStatusAction(input: {
  bundleId: string;
  nextStatus: 'ACTIVE' | 'CLOSED';
}): Promise<
  ActionResult<{ bundleId: string; slug: string; status: 'ACTIVE' | 'CLOSED' }>
> {
  return guarded(
    'adminSetBundleStatusAction',
    () => setBundleStatusAsStaff(input),
    ['/admin/moderation', '/bundles']
  );
}

export async function adminWarnUserAction(input: {
  targetUserId: string;
  penaltyPoints?: number;
  reason: string;
  listingId?: string;
}): Promise<
  ActionResult<{
    userId: string;
    previousTrustScore: number;
    newTrustScore: number;
  }>
> {
  return guarded(
    'adminWarnUserAction',
    () => warnUserAsStaff(input),
    ['/admin/moderation', '/admin/users']
  );
}

export async function adminSetUserBanStatusAction(input: {
  targetUserId: string;
  isBanned: boolean;
  reason: string;
}): Promise<ActionResult<{ userId: string; isBanned: boolean }>> {
  return guarded(
    'adminSetUserBanStatusAction',
    () => setUserBanStatusAsStaff(input),
    ['/admin', '/admin/users']
  );
}

export async function adminChangeUserRoleAction(input: {
  targetUserId: string;
  newRole: 'USER' | 'MODERATOR';
}): Promise<ActionResult<{ userId: string; role: UserRole }>> {
  return guarded(
    'adminChangeUserRoleAction',
    () => changeUserRoleAsAdmin(input),
    ['/admin/users']
  );
}

export async function adminToggleSafeSpotAction(input: {
  landmarkId: number;
  isMinorSafeSpot: boolean;
}): Promise<ActionResult<{ landmarkId: number; isMinorSafeSpot: boolean }>> {
  return guarded(
    'adminToggleSafeSpotAction',
    () => toggleSafeSpotAsAdmin(input),
    ['/admin/users']
  );
}

export async function adminSendDeliverabilityTestEmailAction(
  targetEmailRaw: string
): Promise<ActionResult<AdminTestEmailResult>> {
  return guarded(
    'adminSendDeliverabilityTestEmailAction',
    () => sendDeliverabilityTestEmailAsAdmin(targetEmailRaw),
    ['/admin']
  );
}

export async function adminRunMaintenanceAndRemindersAction(): Promise<
  ActionResult<{
    expiredPendingCount: number;
    expiredUnconfirmedCount: number;
    emailsDispatched: number;
  }>
> {
  return guarded(
    'adminRunMaintenanceAndRemindersAction',
    () => runMaintenanceAsAdmin(),
    ['/admin']
  );
}
