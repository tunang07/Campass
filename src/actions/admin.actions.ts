'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { db } from '@/db';
import { updateStorefrontCacheTags } from '@/lib/cache';
import type { UserRole } from '@/lib/dal/auth';
import {
  resolveBundleCacheTarget,
  resolveListingCacheTarget,
  resolveUsernameByUserId,
} from '@/lib/dal/cache-targets';
import { executeAuthenticatedAction } from '@/lib/security/action-gateway';
import {
  banUserSchema,
  changeRoleSchema,
  changeUserRoleAsAdmin,
  moderateBundleSchema,
  moderateListingAsStaff,
  moderateListingSchema,
  runMaintenanceAsAdmin,
  sendDeliverabilityTestEmailAsAdmin,
  setBundleStatusAsStaff,
  setUserBanStatusAsStaff,
  toggleSafeSpotAsAdmin,
  toggleSafeSpotSchema,
  warnUserAsStaff,
  warnUserSchema,
  type AdminTestEmailResult,
  type ModerateListingInput,
} from '@/modules/moderation';
import type { ActionResult } from '@/types/actions';

export type { AdminTestEmailResult, ModerateListingInput };

const STAFF_ROLES = ['ADMIN', 'MODERATOR'] as const;
const ADMIN_ONLY = ['ADMIN'] as const;

export async function adminModerateListingAction(
  input: ModerateListingInput
): Promise<
  ActionResult<{ listingId: string; newStatus: string; slug: string }>
> {
  return executeAuthenticatedAction(
    {
      actionName: 'admin.moderate_listing',
      allowedRoles: STAFF_ROLES,
      rateLimit: { limit: 120, windowSeconds: 60 },
    },
    moderateListingSchema,
    input,
    async ({ input: validInput, clientIp }) => {
      const res = await moderateListingAsStaff(validInput, { clientIp });
      if (res.ok) {
        const target = await resolveListingCacheTarget(res.data.listingId, db);
        updateStorefrontCacheTags({
          home: true,
          listingSlug: res.data.slug,
          bundleSlug: target.bundleSlug,
          profileUsername: target.sellerUsername,
        });
        revalidatePath('/admin');
        revalidatePath('/admin/moderation');
        revalidatePath('/');
        revalidatePath('/search');
      }
      return res;
    }
  );
}

export async function adminSetBundleStatusAction(input: {
  bundleId: string;
  nextStatus: 'ACTIVE' | 'CLOSED';
}): Promise<
  ActionResult<{ bundleId: string; slug: string; status: 'ACTIVE' | 'CLOSED' }>
> {
  return executeAuthenticatedAction(
    {
      actionName: 'admin.set_bundle_status',
      allowedRoles: STAFF_ROLES,
      rateLimit: { limit: 60, windowSeconds: 60 },
    },
    moderateBundleSchema,
    input,
    async ({ input: validInput, clientIp }) => {
      const res = await setBundleStatusAsStaff(validInput, { clientIp });
      if (res.ok) {
        const target = await resolveBundleCacheTarget(res.data.bundleId, db);
        updateStorefrontCacheTags({
          home: true,
          bundleSlug: res.data.slug,
          profileUsername: target.sellerUsername,
        });
        revalidatePath('/admin/moderation');
        revalidatePath('/bundles');
      }
      return res;
    }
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
  return executeAuthenticatedAction(
    {
      actionName: 'admin.warn_user',
      allowedRoles: STAFF_ROLES,
      rateLimit: { limit: 60, windowSeconds: 60 },
    },
    warnUserSchema,
    input,
    async ({ input: validInput, clientIp }) => {
      const res = await warnUserAsStaff(validInput, { clientIp });
      if (res.ok) {
        const targetUsername = await resolveUsernameByUserId(
          res.data.userId,
          db
        );
        updateStorefrontCacheTags({
          profileUsername: targetUsername,
        });
        revalidatePath('/admin/moderation');
        revalidatePath('/admin/users');
      }
      return res;
    }
  );
}

export async function adminSetUserBanStatusAction(input: {
  targetUserId: string;
  isBanned: boolean;
  reason: string;
}): Promise<ActionResult<{ userId: string; isBanned: boolean }>> {
  return executeAuthenticatedAction(
    {
      actionName: 'admin.set_user_ban',
      allowedRoles: STAFF_ROLES,
      rateLimit: { limit: 40, windowSeconds: 60 },
    },
    banUserSchema,
    input,
    async ({ input: validInput, clientIp }) => {
      const res = await setUserBanStatusAsStaff(validInput, { clientIp });
      if (res.ok) {
        const targetUsername = await resolveUsernameByUserId(
          res.data.userId,
          db
        );
        updateStorefrontCacheTags({
          home: true,
          profileUsername: targetUsername,
        });
        revalidatePath('/admin');
        revalidatePath('/admin/users');
        revalidatePath('/');
        revalidatePath('/search');
      }
      return res;
    }
  );
}

export async function adminChangeUserRoleAction(input: {
  targetUserId: string;
  newRole: 'USER' | 'MODERATOR';
}): Promise<ActionResult<{ userId: string; role: UserRole }>> {
  return executeAuthenticatedAction(
    {
      actionName: 'admin.change_user_role',
      allowedRoles: ADMIN_ONLY,
      rateLimit: { limit: 30, windowSeconds: 60 },
    },
    changeRoleSchema,
    input,
    async ({ input: validInput, clientIp }) => {
      const res = await changeUserRoleAsAdmin(validInput, { clientIp });
      if (res.ok) {
        revalidatePath('/admin/users');
      }
      return res;
    }
  );
}

export async function adminToggleSafeSpotAction(input: {
  landmarkId: number;
  isMinorSafeSpot: boolean;
}): Promise<ActionResult<{ landmarkId: number; isMinorSafeSpot: boolean }>> {
  return executeAuthenticatedAction(
    {
      actionName: 'admin.toggle_safe_spot',
      allowedRoles: ADMIN_ONLY,
      rateLimit: { limit: 40, windowSeconds: 60 },
    },
    toggleSafeSpotSchema,
    input,
    async ({ input: validInput, clientIp }) => {
      const res = await toggleSafeSpotAsAdmin(validInput, { clientIp });
      if (res.ok) {
        updateStorefrontCacheTags({
          referenceData: true,
        });
        revalidatePath('/admin/users');
      }
      return res;
    }
  );
}

const adminTestEmailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .email('Địa chỉ email đích không hợp lệ.')
  .max(254);

export async function adminSendDeliverabilityTestEmailAction(
  targetEmailRaw: string
): Promise<ActionResult<AdminTestEmailResult>> {
  return executeAuthenticatedAction(
    {
      actionName: 'admin.send_test_email',
      allowedRoles: ADMIN_ONLY,
      rateLimit: { limit: 10, windowSeconds: 3600 },
    },
    adminTestEmailSchema,
    targetEmailRaw,
    async ({ input: validInput, clientIp }) => {
      const res = await sendDeliverabilityTestEmailAsAdmin(validInput, {
        clientIp,
      });
      if (res.ok) {
        revalidatePath('/admin');
      }
      return res;
    }
  );
}

const emptyMaintenanceSchema = z.undefined();

export async function adminRunMaintenanceAndRemindersAction(): Promise<
  ActionResult<{
    expiredPendingCount: number;
    expiredUnconfirmedCount: number;
    emailsDispatched: number;
  }>
> {
  return executeAuthenticatedAction(
    {
      actionName: 'admin.run_maintenance',
      allowedRoles: ADMIN_ONLY,
      rateLimit: { limit: 10, windowSeconds: 600 },
    },
    emptyMaintenanceSchema,
    undefined,
    async ({ clientIp }) => {
      const res = await runMaintenanceAsAdmin({ clientIp });
      if (res.ok) {
        revalidatePath('/admin');
      }
      return res;
    }
  );
}
