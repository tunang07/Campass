import 'server-only';

import { and, asc, eq, inArray, isNull, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { ensureDatabaseReady } from '@/db/ensure-ready';
import { db, extractQueryRows, type AppDatabase } from '@/db';
import {
  authAccounts,
  giveawayClaims,
  hanoiLandmarks,
  listingBundles,
  listings,
  meetupAppointments,
  priceOffers,
  reports,
  users,
  wantedRequests,
} from '@/db/schema';
import { writeAdminAuditLog } from './audit';
import {
  invalidateListingCaches,
  updateStorefrontCacheTags,
} from '@/lib/cache';
import {
  isDalAuthorizationError,
  requireRole,
  type AuthenticatedDalUser,
  type DalAuthContextOptions,
  type UserRole,
} from '@/lib/dal/auth';
import {
  buildDeliverabilityTestEmailHtml,
  sendTransactionalEmail,
} from '@/lib/email';
import { revokeSupabaseUserSessionsIfConfigured } from '@/lib/supabase/admin';
import { captureServerException } from '@/lib/telemetry';
import { dispatchUpcomingAppointmentReminders } from '@/modules/appointments';
import { refundAppointmentStakeIfAnyInTx } from '@/modules/camcoin';
import { markEntityMediaPendingDeleteInTx } from '@/modules/media';
import { enqueueOutboxEvent, OUTBOX_TOPICS } from '@/lib/outbox';
import { actionErr, actionOk, type ActionResult } from '@/types/actions';

/**
 * LÕI NGHIỆP VỤ ADMIN (Lớp 3 Defense-in-Depth) — KHÔNG gắn `'use server'`.
 *
 * Tách khỏi `src/actions/admin.actions.ts` để các hàm nhận `options` (database / overrideIdentity)
 * KHÔNG bao giờ bị phơi ra thành endpoint gọi được từ trình duyệt.
 * Mỗi hàm tự: (1) xác thực RBAC từ DB tươi, (2) validate Zod, (3) áp ma trận chống leo thang quyền,
 * (4) ghi audit log phía server.
 */

type AdminTx = Parameters<Parameters<AppDatabase['transaction']>[0]>[0];

const STAFF_ROLES = ['ADMIN', 'MODERATOR'] as const;
const ADMIN_ONLY = ['ADMIN'] as const;

type StaffActor = AuthenticatedDalUser & { role: 'ADMIN' | 'MODERATOR' };

export interface AdminMutationOptions extends DalAuthContextOptions {
  clientIp?: string;
}

type AuthOutcome<TRole extends UserRole> =
  | { ok: true; actor: AuthenticatedDalUser & { role: TRole }; database: AppDatabase }
  | { ok: false; result: ActionResult<never> };

async function authorize<TRole extends UserRole>(
  roles: readonly TRole[],
  options?: AdminMutationOptions
): Promise<AuthOutcome<TRole>> {
  try {
    const actor = await requireRole(roles, options);
    const database = options?.database ?? db;
    if (database === db) {
      await ensureDatabaseReady();
    }
    return { ok: true, actor, database };
  } catch (error) {
    if (isDalAuthorizationError(error)) {
      return {
        ok: false,
        result: actionErr(
          error.code === 'UNAUTHENTICATED' ? 'UNAUTHORIZED' : 'FORBIDDEN',
          error.message
        ),
      };
    }
    throw error;
  }
}

async function deniedByMatrix(
  database: AppDatabase,
  actor: StaffActor,
  targetId: string,
  message: string,
  clientIp?: string
): Promise<ActionResult<never>> {
  await writeAdminAuditLog(
    {
      action: 'ACCESS_DENIED',
      actorId: actor.id,
      actorRole: actor.role,
      targetType: 'USER',
      targetId,
      reason: message,
      clientIp,
    },
    database
  );
  return actionErr('FORBIDDEN', message);
}

/* -------------------------------------------------------------------------- */
/* Last-Admin Guard                                                           */
/* -------------------------------------------------------------------------- */

/**
 * Khóa (`FOR UPDATE`) toàn bộ hàng ADMIN đang hoạt động rồi kiểm tra `targetId` có phải ADMIN cuối cùng.
 * Chạy BÊN TRONG transaction để chặn race "2 ADMIN cùng hạ quyền / khóa nhau".
 */
export async function isLastActiveAdminInTx(
  tx: AdminTx,
  targetId: string
): Promise<boolean> {
  const activeAdmins = await tx
    .select({ id: users.id })
    .from(users)
    .where(
      and(
        eq(users.role, 'ADMIN'),
        eq(users.isBanned, false),
        isNull(users.deletedAt)
      )
    )
    .for('update');

  return (
    activeAdmins.length <= 1 && activeAdmins.some((row) => row.id === targetId)
  );
}

export const LAST_ADMIN_MESSAGE =
  'Không thể khóa hoặc hạ quyền tài khoản ADMIN đang hoạt động cuối cùng của hệ thống.';

/* -------------------------------------------------------------------------- */
/* Listing moderation                                                         */
/* -------------------------------------------------------------------------- */

export const moderateListingSchema = z
  .object({
    listingId: z.string().uuid(),
    decision: z.enum(['APPROVE_RESTORE', 'REMOVE_VIOLATION', 'HIDE_LISTING']),
    reason: z.string().trim().max(300).optional(),
  })
  .superRefine((value, ctx) => {
    if (
      value.decision !== 'APPROVE_RESTORE' &&
      (value.reason ?? '').trim().length < 5
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['reason'],
        message: 'Cần nhập lý do (tối thiểu 5 ký tự) khi gỡ hoặc ẩn tin.',
      });
    }
  });

export type ModerateListingInput = z.input<typeof moderateListingSchema>;

function collectListingImageRefs(
  images: ReadonlyArray<{
    fileId?: string | null;
    assetId?: string | null;
    storageKey?: string | null;
  }>
): { extraRefs: string[]; rawFileIds: string[] } {
  const extraRefSet = new Set<string>();
  const rawFileIdSet = new Set<string>();

  for (const img of images) {
    const assetId = img.assetId?.trim();
    const storageKey = img.storageKey?.trim();
    const fileId = img.fileId?.trim();

    if (assetId) {
      extraRefSet.add(assetId);
    }
    if (storageKey) {
      extraRefSet.add(storageKey);
    }
    if (fileId) {
      extraRefSet.add(fileId);
      rawFileIdSet.add(fileId);
    }
  }

  return {
    extraRefs: Array.from(extraRefSet),
    rawFileIds: Array.from(rawFileIdSet),
  };
}

export async function moderateListingAsStaff(
  rawInput: ModerateListingInput,
  options?: AdminMutationOptions
): Promise<ActionResult<{ listingId: string; newStatus: string; slug: string }>> {
  const auth = await authorize(STAFF_ROLES, options);
  if (!auth.ok) return auth.result;
  const { actor, database } = auth;

  const parsed = moderateListingSchema.safeParse(rawInput);
  if (!parsed.success) {
    return actionErr(
      'VALIDATION_ERROR',
      parsed.error.issues[0]?.message ?? 'Yêu cầu kiểm duyệt không hợp lệ.'
    );
  }
  const input = parsed.data;

  const txResult = await database.transaction(
    async (
      tx
    ): Promise<
      ActionResult<{ listingId: string; newStatus: string; slug: string }>
    > => {
      // Tuân thủ Hiến pháp Thứ tự Khóa Toàn cục:
      // Khi REMOVE_VIOLATION cần hủy lịch hẹn & hoàn cọc, khóa meetup_appointments (ORDER BY id ASC FOR UPDATE)
      // TRƯỚC khi khóa listings (FOR UPDATE) -> users (ORDER BY id ASC FOR UPDATE).
      const openAppts =
        input.decision === 'REMOVE_VIOLATION'
          ? await tx
              .select()
              .from(meetupAppointments)
              .where(
                and(
                  eq(meetupAppointments.listingId, input.listingId),
                  inArray(meetupAppointments.status, [
                    'PENDING_ACCEPT',
                    'CONFIRMED_RESERVED',
                  ])
                )
              )
              .orderBy(asc(meetupAppointments.id))
              .limit(50)
              .for('update')
          : [];

      const itemRows = await tx
        .select({
          id: listings.id,
          sellerId: listings.sellerId,
          slug: listings.slug,
          status: listings.status,
          images: listings.images,
        })
        .from(listings)
        .where(eq(listings.id, input.listingId))
        .limit(1)
        .for('update');

      const item = itemRows[0];
      if (!item) {
        return actionErr('VALIDATION_ERROR', 'Tin đăng không tồn tại.');
      }
      if (item.status === 'REMOVED') {
        return actionErr(
          'CONFLICT',
          'Tin đã bị gỡ vĩnh viễn (ảnh gốc đã xóa) nên không thể thao tác thêm.'
        );
      }

      const now = new Date();

      if (input.decision === 'APPROVE_RESTORE') {
        const wasFlagged =
          item.status === 'PENDING_REVIEW' || item.status === 'HIDDEN_REPORTED';
        const newStatus = wasFlagged ? 'ACTIVE' : item.status;

        await tx.execute(
          sql`SELECT set_config('campass.staff_moderation', 'on', true)`
        );
        if (wasFlagged) {
          await tx
            .update(listings)
            .set({ status: 'ACTIVE', updatedAt: now })
            .where(eq(listings.id, item.id));
        }
        await tx
          .update(reports)
          .set({ status: 'DISMISSED', resolvedBy: actor.id, resolvedAt: now })
          .where(
            and(eq(reports.listingId, item.id), eq(reports.status, 'OPEN'))
          );

        await writeAdminAuditLog(
          {
            action: 'LISTING_APPROVE_RESTORE',
            actorId: actor.id,
            actorRole: actor.role,
            targetType: 'LISTING',
            targetId: item.id,
            reason: input.reason,
            meta: { previousStatus: item.status, newStatus },
            clientIp: options?.clientIp,
          },
          tx
        );

        return actionOk({ listingId: item.id, newStatus, slug: item.slug });
      }

      if (input.decision === 'HIDE_LISTING') {
        if (item.status !== 'ACTIVE' && item.status !== 'PENDING_REVIEW') {
          return actionErr(
            'CONFLICT',
            'Chỉ có thể ẩn tin đang ACTIVE hoặc PENDING_REVIEW (tin đang giữ chỗ / đã pass cần xử lý ở Lịch hẹn).'
          );
        }
        await tx.execute(
          sql`SELECT set_config('campass.staff_moderation', 'on', true)`
        );
        await tx
          .update(listings)
          .set({ status: 'HIDDEN_REPORTED', updatedAt: now })
          .where(eq(listings.id, item.id));

        await writeAdminAuditLog(
          {
            action: 'LISTING_HIDE',
            actorId: actor.id,
            actorRole: actor.role,
            targetType: 'LISTING',
            targetId: item.id,
            reason: input.reason,
            meta: { previousStatus: item.status },
            clientIp: options?.clientIp,
          },
          tx
        );

        return actionOk({
          listingId: item.id,
          newStatus: 'HIDDEN_REPORTED',
          slug: item.slug,
        });
      }

      // REMOVE_VIOLATION: các lịch hẹn mở & dòng listing đã khóa đúng thứ tự toàn cục (meetup_appointments -> listings -> users)
      // Hoàn cọc lịch hẹn mở + chuyển media_assets sang PENDING_DELETE
      // + đẩy MEDIA_STORAGE_PURGE vào outbox_events (hỗ trợ cả oci_s3 lẫn imagekit) + ghi sổ kiểm toán nguyên tử
      await tx.execute(
        sql`SELECT set_config('campass.staff_moderation', 'on', true)`
      );

      for (const appt of openAppts) {
        if (appt.stakedCamcoinEach > 0) {
          await refundAppointmentStakeIfAnyInTx(
            tx,
            appt.id,
            'ADMIN_REMOVED_LISTING'
          );
        }
      }

      if (openAppts.length > 0) {
        await tx
          .update(meetupAppointments)
          .set({ status: 'CANCELLED_EARLY', updatedAt: now })
          .where(
            inArray(
              meetupAppointments.id,
              openAppts.map((a) => a.id)
            )
          );
      }

      const { extraRefs, rawFileIds } = collectListingImageRefs(item.images);
      const markedMedia = await markEntityMediaPendingDeleteInTx(tx, {
        actorUserId: item.sellerId,
        entityType: 'LISTING',
        entityId: item.id,
        extraRefs,
        now,
      });

      for (const asset of markedMedia.markedAssets) {
        await enqueueOutboxEvent(tx, {
          topic: OUTBOX_TOPICS.MEDIA_STORAGE_PURGE,
          aggregateId: asset.id,
          idempotencyKey: `media-purge:${asset.id}`,
          payload: {
            assetId: asset.id,
            storageKey: asset.storageKey,
          },
        });
      }

      const coveredRefs = new Set<string>([
        ...markedMedia.markedIds,
        ...markedMedia.markedStorageKeys,
      ]);
      const legacyFileIds = rawFileIds.filter((fid) => !coveredRefs.has(fid));
      if (legacyFileIds.length > 0) {
        await enqueueOutboxEvent(tx, {
          topic: OUTBOX_TOPICS.MEDIA_STORAGE_PURGE,
          aggregateId: item.id,
          idempotencyKey: `listing-legacy-media-purge:${item.id}`,
          payload: {
            legacyFileIds,
          },
        });
      }

      await tx
        .update(giveawayClaims)
        .set({ status: 'CANCELLED', releasedAt: now })
        .where(
          and(
            eq(giveawayClaims.listingId, item.id),
            inArray(giveawayClaims.status, [
              'HOLDING',
              'CONVERTED_TO_APPOINTMENT',
            ])
          )
        );

      await tx
        .update(priceOffers)
        .set({ status: 'EXPIRED', respondedAt: now })
        .where(
          and(
            eq(priceOffers.listingId, item.id),
            eq(priceOffers.status, 'PENDING')
          )
        );

      await tx
        .update(listings)
        .set({ status: 'REMOVED', images: [], deletedAt: now, updatedAt: now })
        .where(eq(listings.id, item.id));
      await tx
        .update(reports)
        .set({
          status: 'RESOLVED_REMOVED',
          resolvedBy: actor.id,
          resolvedAt: now,
        })
        .where(and(eq(reports.listingId, item.id), eq(reports.status, 'OPEN')));

      const purgedImagesCount =
        markedMedia.markedAssets.length + legacyFileIds.length;
      await writeAdminAuditLog(
        {
          action: 'LISTING_REMOVE_VIOLATION',
          actorId: actor.id,
          actorRole: actor.role,
          targetType: 'LISTING',
          targetId: item.id,
          reason: input.reason,
          meta: {
            previousStatus: item.status,
            purgedImages: purgedImagesCount,
            pendingDeleteMediaAssets: markedMedia.markedAssets.length,
            legacyPurgeFileIds: legacyFileIds.length,
          },
          clientIp: options?.clientIp,
        },
        tx
      );

      return actionOk({
        listingId: item.id,
        newStatus: 'REMOVED',
        slug: item.slug,
      });
    }
  );

  if (!txResult.ok) {
    return txResult;
  }

  try {
    invalidateListingCaches(txResult.data.slug);
  } catch (cacheErr) {
    captureServerException(cacheErr, {
      action: 'moderateListingAsStaff.invalidateListingCaches',
      extra: { listingId: txResult.data.listingId },
    });
  }

  return txResult;
}

/* -------------------------------------------------------------------------- */
/* Bundle moderation                                                          */
/* -------------------------------------------------------------------------- */

export const moderateBundleSchema = z.object({
  bundleId: z.string().uuid(),
  nextStatus: z.enum(['ACTIVE', 'CLOSED']),
});

export async function setBundleStatusAsStaff(
  rawInput: z.input<typeof moderateBundleSchema>,
  options?: AdminMutationOptions
): Promise<
  ActionResult<{ bundleId: string; slug: string; status: 'ACTIVE' | 'CLOSED' }>
> {
  const auth = await authorize(STAFF_ROLES, options);
  if (!auth.ok) return auth.result;
  const { actor, database } = auth;

  const parsed = moderateBundleSchema.safeParse(rawInput);
  if (!parsed.success) {
    return actionErr('VALIDATION_ERROR', 'Yêu cầu cập nhật Combo không hợp lệ.');
  }

  const txResult = await database.transaction(
    async (
      tx
    ): Promise<
      ActionResult<{
        bundleId: string;
        slug: string;
        status: 'ACTIVE' | 'CLOSED';
      }>
    > => {
      const lockedRows = await tx
        .select({
          id: listingBundles.id,
          slug: listingBundles.slug,
          status: listingBundles.status,
        })
        .from(listingBundles)
        .where(eq(listingBundles.id, parsed.data.bundleId))
        .for('update')
        .limit(1);

      const existing = lockedRows[0];
      if (!existing) {
        return actionErr('VALIDATION_ERROR', 'Combo không tồn tại.');
      }

      const updated = await tx
        .update(listingBundles)
        .set({ status: parsed.data.nextStatus, updatedAt: new Date() })
        .where(eq(listingBundles.id, existing.id))
        .returning({ id: listingBundles.id, slug: listingBundles.slug });

      const row = updated[0]!;

      await writeAdminAuditLog(
        {
          action: 'BUNDLE_SET_STATUS',
          actorId: actor.id,
          actorRole: actor.role,
          targetType: 'BUNDLE',
          targetId: row.id,
          meta: {
            previousStatus: existing.status,
            nextStatus: parsed.data.nextStatus,
            slug: row.slug,
          },
          clientIp: options?.clientIp,
        },
        tx
      );

      return actionOk({
        bundleId: row.id,
        slug: row.slug,
        status: parsed.data.nextStatus,
      });
    }
  );

  if (!txResult.ok) {
    return txResult;
  }

  try {
    updateStorefrontCacheTags({
      home: true,
      bundleSlug: txResult.data.slug,
    });
    invalidateListingCaches(undefined, {
      bundleSlug: txResult.data.slug,
    });
  } catch (cacheErr) {
    captureServerException(cacheErr, {
      action: 'setBundleStatusAsStaff.invalidateCaches',
      extra: { bundleId: txResult.data.bundleId },
    });
  }

  return txResult;
}

/* -------------------------------------------------------------------------- */
/* Warn / Ban / Role                                                          */
/* -------------------------------------------------------------------------- */

interface LockedParties {
  actorRow: { id: string; role: UserRole; isBanned: boolean };
  targetRow: {
    id: string;
    role: UserRole;
    isBanned: boolean;
    trustScore: number;
  };
}

/**
 * Khóa cả hàng ACTOR lẫn TARGET (theo thứ tự `id` để tránh deadlock) và đọc lại trạng thái tươi
 * bên trong transaction — chặn race "actor vừa bị giáng quyền / bị khóa" giữa lúc xác thực và lúc ghi.
 */
async function lockActorAndTarget(
  tx: AdminTx,
  actorId: string,
  targetId: string
): Promise<LockedParties | null> {
  const rows = await tx
    .select({
      id: users.id,
      role: users.role,
      isBanned: users.isBanned,
      trustScore: users.trustScore,
      deletedAt: users.deletedAt,
    })
    .from(users)
    .where(inArray(users.id, [actorId, targetId]))
    .orderBy(users.id)
    .for('update');

  const actorRow = rows.find((row) => row.id === actorId);
  const targetRow = rows.find((row) => row.id === targetId);
  if (!actorRow || !targetRow || actorRow.deletedAt || targetRow.deletedAt) {
    return null;
  }
  return {
    actorRow: {
      id: actorRow.id,
      role: actorRow.role,
      isBanned: actorRow.isBanned,
    },
    targetRow: {
      id: targetRow.id,
      role: targetRow.role,
      isBanned: targetRow.isBanned,
      trustScore: targetRow.trustScore,
    },
  };
}

export const warnUserSchema = z.object({
  targetUserId: z.string().uuid(),
  penaltyPoints: z.number().int().min(5).max(50).default(15),
  reason: z.string().trim().min(5, 'Lý do cảnh cáo tối thiểu 5 ký tự.').max(300),
  listingId: z.string().uuid().optional(),
});

export async function warnUserAsStaff(
  rawInput: z.input<typeof warnUserSchema>,
  options?: AdminMutationOptions
): Promise<
  ActionResult<{
    userId: string;
    previousTrustScore: number;
    newTrustScore: number;
  }>
> {
  const auth = await authorize(STAFF_ROLES, options);
  if (!auth.ok) return auth.result;
  const { actor, database } = auth;

  const parsed = warnUserSchema.safeParse(rawInput);
  if (!parsed.success) {
    return actionErr(
      'VALIDATION_ERROR',
      parsed.error.issues[0]?.message ?? 'Yêu cầu cảnh cáo không hợp lệ.'
    );
  }
  const input = parsed.data;

  if (input.targetUserId === actor.id) {
    return deniedByMatrix(
      database,
      actor,
      input.targetUserId,
      'Bạn không thể tự cảnh cáo chính mình.',
      options?.clientIp
    );
  }

  const outcome = await database.transaction(
    async (
      tx
    ): Promise<
      | { kind: 'ok'; previous: number; next: number }
      | { kind: 'denied'; message: string }
      | { kind: 'error'; result: ActionResult<never> }
    > => {
      const locked = await lockActorAndTarget(tx, actor.id, input.targetUserId);
      if (!locked) {
        return {
          kind: 'error',
          result: actionErr('VALIDATION_ERROR', 'Thành viên không tồn tại.'),
        };
      }
      if (
        locked.actorRow.isBanned ||
        (locked.actorRow.role !== 'ADMIN' && locked.actorRow.role !== 'MODERATOR')
      ) {
        return {
          kind: 'error',
          result: actionErr('FORBIDDEN', 'Quyền Back-Office của bạn không còn hiệu lực.'),
        };
      }
      if (locked.actorRow.role === 'MODERATOR' && locked.targetRow.role !== 'USER') {
        return {
          kind: 'denied',
          message:
            'MODERATOR không được phép cảnh cáo tài khoản ADMIN hoặc MODERATOR khác.',
        };
      }

      const previous = locked.targetRow.trustScore;
      const next = Math.max(0, previous - input.penaltyPoints);
      await tx
        .update(users)
        .set({ trustScore: next, updatedAt: new Date() })
        .where(eq(users.id, input.targetUserId));

      await writeAdminAuditLog(
        {
          action: 'USER_WARN',
          actorId: actor.id,
          actorRole: actor.role,
          targetType: 'USER',
          targetId: input.targetUserId,
          reason: input.reason,
          meta: {
            penaltyPoints: input.penaltyPoints,
            previousTrustScore: previous,
            newTrustScore: next,
            ...(input.listingId ? { listingId: input.listingId } : {}),
          },
          clientIp: options?.clientIp,
        },
        tx
      );

      return { kind: 'ok', previous, next };
    }
  );

  if (outcome.kind === 'denied') {
    return deniedByMatrix(
      database,
      actor,
      input.targetUserId,
      outcome.message,
      options?.clientIp
    );
  }
  if (outcome.kind === 'error') {
    return outcome.result;
  }

  return actionOk({
    userId: input.targetUserId,
    previousTrustScore: outcome.previous,
    newTrustScore: outcome.next,
  });
}

export const banUserSchema = z.object({
  targetUserId: z.string().uuid(),
  isBanned: z.boolean(),
  reason: z.string().trim().min(5, 'Lý do tối thiểu 5 ký tự.').max(300),
});

export async function setUserBanStatusAsStaff(
  rawInput: z.input<typeof banUserSchema>,
  options?: AdminMutationOptions
): Promise<ActionResult<{ userId: string; isBanned: boolean }>> {
  const auth = await authorize(STAFF_ROLES, options);
  if (!auth.ok) return auth.result;
  const { actor, database } = auth;

  const parsed = banUserSchema.safeParse(rawInput);
  if (!parsed.success) {
    return actionErr(
      'VALIDATION_ERROR',
      parsed.error.issues[0]?.message ?? 'Yêu cầu khóa tài khoản không hợp lệ.'
    );
  }
  const input = parsed.data;

  if (input.targetUserId === actor.id) {
    return deniedByMatrix(
      database,
      actor,
      input.targetUserId,
      'Bạn không thể tự khóa hoặc tự mở khóa chính mình.',
      options?.clientIp
    );
  }

  const outcome = await database.transaction(
    async (
      tx
    ): Promise<
      | {
          kind: 'ok';
          targetRole: UserRole;
          targetUsername: string;
          affectedListingSlugs: string[];
          affectedBundleSlugs: string[];
        }
      | { kind: 'denied'; message: string }
      | { kind: 'error'; result: ActionResult<never> }
    > => {
      // Tuân thủ Hiến pháp Thứ tự Khóa Toàn cục chống Deadlock 40P01:
      //   (1) meetup_appointments (ORDER BY id ASC FOR UPDATE)
      //   (2) listings (ORDER BY id ASC FOR UPDATE)
      //   (3) users (gom actor + target + toàn bộ đối tác cần hoàn cọc + active ADMIN, loại trùng, ORDER BY id ASC FOR UPDATE)
      const activeAppts = input.isBanned
        ? await tx
            .select()
            .from(meetupAppointments)
            .where(
              and(
                inArray(meetupAppointments.status, [
                  'PENDING_ACCEPT',
                  'CONFIRMED_RESERVED',
                ]),
                or(
                  eq(meetupAppointments.buyerId, input.targetUserId),
                  eq(meetupAppointments.sellerId, input.targetUserId)
                )
              )
            )
            .orderBy(asc(meetupAppointments.id))
            .limit(1000)
            .for('update')
        : [];

      const activeGiveawayClaimListingIds = input.isBanned
        ? Array.from(
            new Set(
              (
                await tx
                  .select({ listingId: giveawayClaims.listingId })
                  .from(giveawayClaims)
                  .where(
                    and(
                      eq(giveawayClaims.claimerId, input.targetUserId),
                      inArray(giveawayClaims.status, [
                        'HOLDING',
                        'CONVERTED_TO_APPOINTMENT',
                      ])
                    )
                  )
              ).map((r) => r.listingId)
            )
          )
        : [];

      const reservedListingsHeldAsBuyer = Array.from(
        new Set([
          ...activeAppts
            .filter(
              (a) =>
                a.status === 'CONFIRMED_RESERVED' &&
                a.buyerId === input.targetUserId &&
                a.sellerId !== input.targetUserId
            )
            .map((a) => a.listingId),
          ...activeGiveawayClaimListingIds,
        ])
      ).sort();

      if (input.isBanned) {
        await tx
          .select({ id: listings.id })
          .from(listings)
          .where(
            reservedListingsHeldAsBuyer.length > 0
              ? or(
                  and(
                    eq(listings.sellerId, input.targetUserId),
                    inArray(listings.status, ['ACTIVE', 'RESERVED']),
                    isNull(listings.deletedAt)
                  ),
                  and(
                    inArray(listings.id, reservedListingsHeldAsBuyer),
                    eq(listings.status, 'RESERVED'),
                    isNull(listings.deletedAt)
                  )
                )
              : and(
                  eq(listings.sellerId, input.targetUserId),
                  inArray(listings.status, ['ACTIVE', 'RESERVED']),
                  isNull(listings.deletedAt)
                )
          )
          .orderBy(asc(listings.id))
          .for('update');
      }

      const userIdsToLock = Array.from(
        new Set([
          actor.id,
          input.targetUserId,
          ...activeAppts.flatMap((a) => [a.buyerId, a.sellerId]),
        ])
      ).sort();

      const lockedUsers = await tx
        .select({
          id: users.id,
          username: users.username,
          role: users.role,
          isBanned: users.isBanned,
          trustScore: users.trustScore,
          deletedAt: users.deletedAt,
        })
        .from(users)
        .where(
          input.isBanned
            ? or(
                inArray(users.id, userIdsToLock),
                and(
                  eq(users.role, 'ADMIN'),
                  eq(users.isBanned, false),
                  isNull(users.deletedAt)
                )
              )
            : inArray(users.id, userIdsToLock)
        )
        .orderBy(asc(users.id))
        .for('update');

      const actorRow = lockedUsers.find((row) => row.id === actor.id);
      const targetRow = lockedUsers.find(
        (row) => row.id === input.targetUserId
      );
      if (!actorRow || !targetRow || actorRow.deletedAt || targetRow.deletedAt) {
        return {
          kind: 'error',
          result: actionErr('VALIDATION_ERROR', 'Thành viên không tồn tại.'),
        };
      }
      if (
        actorRow.isBanned ||
        (actorRow.role !== 'ADMIN' && actorRow.role !== 'MODERATOR')
      ) {
        return {
          kind: 'error',
          result: actionErr('FORBIDDEN', 'Quyền Back-Office của bạn không còn hiệu lực.'),
        };
      }
      if (actorRow.role === 'MODERATOR' && targetRow.role !== 'USER') {
        return {
          kind: 'denied',
          message:
            'MODERATOR không được phép khóa / mở khóa tài khoản ADMIN hoặc MODERATOR khác.',
        };
      }
      if (input.isBanned && targetRow.role === 'ADMIN') {
        const activeAdmins = lockedUsers.filter(
          (row) => row.role === 'ADMIN' && !row.isBanned && !row.deletedAt
        );
        if (
          activeAdmins.length <= 1 &&
          activeAdmins.some((row) => row.id === input.targetUserId)
        ) {
          return {
            kind: 'error',
            result: actionErr('CONFLICT', LAST_ADMIN_MESSAGE),
          };
        }
      }

      const now = new Date();
      await tx
        .update(users)
        .set(
          input.isBanned
            ? {
                isBanned: true,
                sessionVersion: sql`${users.sessionVersion} + 1`,
                updatedAt: now,
              }
            : {
                isBanned: false,
                updatedAt: now,
              }
        )
        .where(eq(users.id, input.targetUserId));

      if (input.isBanned) {
        // HIGH-05: Tăng đồng thời auth_accounts.session_version trong cùng DB transaction
        // để thu hồi tức thì 100% cookie phiên Native PG cũ
        await tx
          .update(authAccounts)
          .set({
            sessionVersion: sql`${authAccounts.sessionVersion} + 1`,
            updatedAt: now,
          })
          .where(eq(authAccounts.id, input.targetUserId));
      }

      const affectedListingSlugSet = new Set<string>();
      const affectedBundleSlugSet = new Set<string>();

      if (input.isBanned) {
        for (const appt of activeAppts) {
          if (appt.stakedCamcoinEach > 0) {
            await refundAppointmentStakeIfAnyInTx(
              tx,
              appt.id,
              'USER_BANNED_CANCEL'
            );
          }
        }

        if (activeAppts.length > 0) {
          await tx
            .update(meetupAppointments)
            .set({ status: 'CANCELLED_EARLY', updatedAt: now })
            .where(
              inArray(
                meetupAppointments.id,
                activeAppts.map((a) => a.id)
              )
            );
        }

        if (reservedListingsHeldAsBuyer.length > 0) {
          const releasedRows = await tx
            .update(listings)
            .set({ status: 'ACTIVE', updatedAt: now })
            .where(
              and(
                inArray(listings.id, reservedListingsHeldAsBuyer),
                eq(listings.status, 'RESERVED'),
                isNull(listings.deletedAt)
              )
            )
            .returning({ slug: listings.slug });
          for (const row of releasedRows) {
            affectedListingSlugSet.add(row.slug);
          }
        }

        const pausedSellerRows = await tx
          .update(listings)
          .set({ status: 'PAUSED_EXPIRED', updatedAt: now })
          .where(
            and(
              eq(listings.sellerId, input.targetUserId),
              inArray(listings.status, ['ACTIVE', 'RESERVED']),
              isNull(listings.deletedAt)
            )
          )
          .returning({ slug: listings.slug });
        for (const row of pausedSellerRows) {
          affectedListingSlugSet.add(row.slug);
        }

        const closedBundleRows = await tx
          .update(listingBundles)
          .set({ status: 'CLOSED', updatedAt: now })
          .where(
            and(
              eq(listingBundles.sellerId, input.targetUserId),
              eq(listingBundles.status, 'ACTIVE')
            )
          )
          .returning({ slug: listingBundles.slug });
        for (const row of closedBundleRows) {
          affectedBundleSlugSet.add(row.slug);
        }

        // Giải phóng suất giữ 0đ, hết hạn trả giá chờ duyệt và đóng yêu cầu cần tìm mở của tài khoản bị khóa
        await tx
          .update(giveawayClaims)
          .set({ status: 'CANCELLED', releasedAt: now })
          .where(
            and(
              eq(giveawayClaims.claimerId, input.targetUserId),
              inArray(giveawayClaims.status, [
                'HOLDING',
                'CONVERTED_TO_APPOINTMENT',
              ])
            )
          );

        await tx
          .update(priceOffers)
          .set({ status: 'EXPIRED', respondedAt: now })
          .where(
            and(
              eq(priceOffers.status, 'PENDING'),
              or(
                eq(priceOffers.buyerId, input.targetUserId),
                eq(priceOffers.sellerId, input.targetUserId)
              )
            )
          );

        await tx
          .update(wantedRequests)
          .set({ status: 'CLOSED', updatedAt: now })
          .where(
            and(
              eq(wantedRequests.buyerId, input.targetUserId),
              eq(wantedRequests.status, 'OPEN')
            )
          );
      } else {
        const [userListingRows, userBundleRows] = await Promise.all([
          tx
            .select({ slug: listings.slug })
            .from(listings)
            .where(
              and(
                eq(listings.sellerId, input.targetUserId),
                isNull(listings.deletedAt)
              )
            )
            .limit(200),
          tx
            .select({ slug: listingBundles.slug })
            .from(listingBundles)
            .where(eq(listingBundles.sellerId, input.targetUserId))
            .limit(50),
        ]);
        for (const row of userListingRows) {
          affectedListingSlugSet.add(row.slug);
        }
        for (const row of userBundleRows) {
          affectedBundleSlugSet.add(row.slug);
        }
      }

      await writeAdminAuditLog(
        {
          action: input.isBanned ? 'USER_BAN' : 'USER_UNBAN',
          actorId: actor.id,
          actorRole: actor.role,
          targetType: 'USER',
          targetId: input.targetUserId,
          reason: input.reason,
          meta: { targetRole: targetRow.role },
          clientIp: options?.clientIp,
        },
        tx
      );

      return {
        kind: 'ok',
        targetRole: targetRow.role,
        targetUsername: targetRow.username,
        affectedListingSlugs: Array.from(affectedListingSlugSet),
        affectedBundleSlugs: Array.from(affectedBundleSlugSet),
      };
    }
  );

  if (outcome.kind === 'denied') {
    return deniedByMatrix(
      database,
      actor,
      input.targetUserId,
      outcome.message,
      options?.clientIp
    );
  }
  if (outcome.kind === 'error') {
    return outcome.result;
  }

  if (input.isBanned) {
    // Thu hồi phiên đăng nhập toàn cục trên Supabase Auth ngoài Transaction (không gọi HTTP bên trong DB Tx)
    await revokeSupabaseUserSessionsIfConfigured(input.targetUserId);
  }

  // Xóa sạch toàn bộ cache liên quan (listing-*, bundle-*, profile-*, wanted-requests, book-swap, storefront-home)
  try {
    const cacheTarget = {
      home: true,
      listings: true,
      bookSwap: true,
      wantedRequests: true,
      profileUsername: outcome.targetUsername,
      extraListingSlugs: outcome.affectedListingSlugs,
      extraBundleSlugs: outcome.affectedBundleSlugs,
    };
    updateStorefrontCacheTags(cacheTarget);
    invalidateListingCaches(undefined, cacheTarget);
  } catch (cacheErr) {
    captureServerException(cacheErr, {
      action: 'setUserBanStatusAsStaff.invalidateCaches',
      extra: { targetUserId: input.targetUserId, isBanned: input.isBanned },
    });
  }

  return actionOk({ userId: input.targetUserId, isBanned: input.isBanned });
}

export const changeRoleSchema = z.object({
  targetUserId: z.string().uuid(),
  // Chủ đích KHÔNG cho phép thăng cấp lên ADMIN qua giao diện (chống leo thang quyền).
  newRole: z.enum(['USER', 'MODERATOR']),
});

export async function changeUserRoleAsAdmin(
  rawInput: z.input<typeof changeRoleSchema>,
  options?: AdminMutationOptions
): Promise<ActionResult<{ userId: string; role: UserRole }>> {
  const auth = await authorize(ADMIN_ONLY, options);
  if (!auth.ok) return auth.result;
  const { actor, database } = auth;

  const parsed = changeRoleSchema.safeParse(rawInput);
  if (!parsed.success) {
    return actionErr('VALIDATION_ERROR', 'Vai trò mới không hợp lệ.');
  }
  const input = parsed.data;

  if (input.targetUserId === actor.id) {
    return deniedByMatrix(
      database,
      actor,
      input.targetUserId,
      'ADMIN không thể tự hạ quyền chính mình.',
      options?.clientIp
    );
  }

  const outcome = await database.transaction(
    async (
      tx
    ): Promise<
      { kind: 'ok'; previousRole: UserRole } | { kind: 'error'; result: ActionResult<never> }
    > => {
      const locked = await lockActorAndTarget(tx, actor.id, input.targetUserId);
      if (!locked) {
        return {
          kind: 'error',
          result: actionErr('VALIDATION_ERROR', 'Thành viên không tồn tại.'),
        };
      }
      if (locked.actorRow.isBanned || locked.actorRow.role !== 'ADMIN') {
        return {
          kind: 'error',
          result: actionErr('FORBIDDEN', 'Quyền ADMIN của bạn không còn hiệu lực.'),
        };
      }
      if (
        locked.targetRow.role === 'ADMIN' &&
        (await isLastActiveAdminInTx(tx, input.targetUserId))
      ) {
        return {
          kind: 'error',
          result: actionErr('CONFLICT', LAST_ADMIN_MESSAGE),
        };
      }

      await tx
        .update(users)
        .set({ role: input.newRole, updatedAt: new Date() })
        .where(eq(users.id, input.targetUserId));

      await writeAdminAuditLog(
        {
          action: 'USER_ROLE_CHANGE',
          actorId: actor.id,
          actorRole: actor.role,
          targetType: 'USER',
          targetId: input.targetUserId,
          meta: { previousRole: locked.targetRow.role, newRole: input.newRole },
          clientIp: options?.clientIp,
        },
        tx
      );

      return { kind: 'ok', previousRole: locked.targetRow.role };
    }
  );

  if (outcome.kind === 'error') {
    return outcome.result;
  }

  return actionOk({ userId: input.targetUserId, role: input.newRole });
}

/* -------------------------------------------------------------------------- */
/* Safe spots, email test, maintenance (ADMIN only)                           */
/* -------------------------------------------------------------------------- */

export const toggleSafeSpotSchema = z.object({
  landmarkId: z.number().int().positive(),
  isMinorSafeSpot: z.boolean(),
});

export async function toggleSafeSpotAsAdmin(
  rawInput: z.input<typeof toggleSafeSpotSchema>,
  options?: AdminMutationOptions
): Promise<ActionResult<{ landmarkId: number; isMinorSafeSpot: boolean }>> {
  const auth = await authorize(ADMIN_ONLY, options);
  if (!auth.ok) return auth.result;
  const { actor, database } = auth;

  const parsed = toggleSafeSpotSchema.safeParse(rawInput);
  if (!parsed.success) {
    return actionErr('VALIDATION_ERROR', 'Yêu cầu cập nhật điểm hẹn không hợp lệ.');
  }

  return database.transaction(async (tx) => {
    const lockedLandmark = await tx
      .select({ id: hanoiLandmarks.id })
      .from(hanoiLandmarks)
      .where(eq(hanoiLandmarks.id, parsed.data.landmarkId))
      .limit(1)
      .for('update');

    if (!lockedLandmark[0]) {
      return actionErr('VALIDATION_ERROR', 'Điểm hẹn không tồn tại.');
    }

    await tx
      .update(hanoiLandmarks)
      .set({ isMinorSafeSpot: parsed.data.isMinorSafeSpot })
      .where(eq(hanoiLandmarks.id, parsed.data.landmarkId));

    await writeAdminAuditLog(
      {
        action: 'SAFE_SPOT_TOGGLE',
        actorId: actor.id,
        actorRole: actor.role,
        targetType: 'LANDMARK',
        targetId: String(parsed.data.landmarkId),
        meta: { isMinorSafeSpot: parsed.data.isMinorSafeSpot },
        clientIp: options?.clientIp,
      },
      tx
    );

    return actionOk({
      landmarkId: parsed.data.landmarkId,
      isMinorSafeSpot: parsed.data.isMinorSafeSpot,
    });
  });
}

export interface AdminTestEmailResult {
  targetEmail: string;
  mode: 'console' | 'brevo_live' | 'resend_live';
  attempts: number;
  durationMs: number;
  messageId?: string;
}

export async function sendDeliverabilityTestEmailAsAdmin(
  targetEmailRaw: string,
  options?: AdminMutationOptions
): Promise<ActionResult<AdminTestEmailResult>> {
  const auth = await authorize(ADMIN_ONLY, options);
  if (!auth.ok) return auth.result;
  const { actor, database } = auth;

  const emailParsed = z.string().trim().toLowerCase().email().max(254).safeParse(targetEmailRaw);
  if (!emailParsed.success) {
    return actionErr('VALIDATION_ERROR', 'Địa chỉ email đích không hợp lệ.');
  }
  const targetEmail = emailParsed.data;

  try {
    const res = await sendTransactionalEmail(
      {
        to: targetEmail,
        tag: 'ADMIN_DELIVERABILITY_TEST',
        subject: `[CamPass Diagnostic] Kiểm tra SPF/DKIM/DMARC tới ${targetEmail}`,
        html: buildDeliverabilityTestEmailHtml({
          targetEmail,
          testedBy: `${actor.fullName} (@${actor.username})`,
          timestampIso: new Date().toISOString(),
        }),
      },
      { database }
    );

    if (!res.delivered) {
      return actionErr(
        'RATE_LIMITED',
        'Hạn ngạch gửi thư hôm nay đã đạt giới hạn hoặc bị bỏ qua.'
      );
    }

    await writeAdminAuditLog(
      {
        action: 'EMAIL_TEST_SENT',
        actorId: actor.id,
        actorRole: actor.role,
        targetType: 'SYSTEM',
        targetId: 'email-deliverability',
        meta: {
          targetDomain: targetEmail.split('@')[1] ?? 'unknown',
          mode: res.mode,
        },
        clientIp: options?.clientIp,
      },
      database
    );

    return actionOk({
      targetEmail,
      mode: res.mode,
      attempts: res.attempts,
      durationMs: res.durationMs,
      messageId: res.messageId,
    });
  } catch (error) {
    captureServerException(error, { action: 'sendDeliverabilityTestEmailAsAdmin' });
    return actionErr('INTERNAL_ERROR', 'Không thể gửi email kiểm thử lúc này.');
  }
}

export async function runMaintenanceAsAdmin(
  options?: AdminMutationOptions
): Promise<
  ActionResult<{
    expiredPendingCount: number;
    expiredUnconfirmedCount: number;
    emailsDispatched: number;
  }>
> {
  const auth = await authorize(ADMIN_ONLY, options);
  if (!auth.ok) return auth.result;
  const { actor, database } = auth;

  const expiryRows = extractQueryRows<{
    res: { expired_pending_count: number; expired_unconfirmed_count: number };
  }>(
    await database.execute(
      sql`SELECT public.campass_expire_stale_appointments() AS res`
    )
  );
  await database.execute(sql`SELECT public.campass_nightly_cleanup()`);
  const reminderRes = await dispatchUpcomingAppointmentReminders(database);

  await writeAdminAuditLog(
    {
      action: 'MAINTENANCE_RUN',
      actorId: actor.id,
      actorRole: actor.role,
      targetType: 'SYSTEM',
      targetId: 'maintenance',
      clientIp: options?.clientIp,
    },
    database
  );

  return actionOk({
    expiredPendingCount: Number(expiryRows[0]?.res?.expired_pending_count ?? 0),
    expiredUnconfirmedCount: Number(
      expiryRows[0]?.res?.expired_unconfirmed_count ?? 0
    ),
    emailsDispatched: reminderRes.emailsDispatched,
  });
}
