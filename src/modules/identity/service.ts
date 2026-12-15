import 'server-only';

import crypto from 'node:crypto';
import { and, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { cookies } from 'next/headers';
import { z } from 'zod';
import { db, extractQueryRows, type AppDatabase } from '@/db';
import {
  eduOtps,
  eduVerificationTombstones,
  favorites,
  listingBundles,
  listings,
  listingWishlists,
  mediaAssets,
  meetupAppointments,
  users,
} from '@/db/schema';
import { DEMO_USERS } from '@/db/seed';
import {
  isLastActiveAdminInTx,
  LAST_ADMIN_MESSAGE,
} from '@/lib/admin/admin-mutations';
import { evaluateDynamicAgeTier } from '@/lib/age-guard';
import {
  encodeSignedLocalSession,
  LOCAL_DEMO_COOKIE_NAME,
} from '@/lib/auth/local-session';
import { invalidateListingCaches } from '@/lib/cache';
import { HANOI_DISTRICTS } from '@/lib/constants/hanoi';
import {
  encryptSensitiveText,
  hmacSha256Hex,
  normalizeVietnamPhone,
  verifyHmacSha256,
} from '@/lib/crypto';
import {
  buildEduOtpEmailHtml,
  sendTransactionalEmail,
} from '@/lib/email';
import { getEnv, isLocalDemoAuthEnabled } from '@/lib/env';
import { consumeRateLimit } from '@/lib/rate-limit';
import { deleteSupabaseAuthUserIfConfigured } from '@/lib/supabase/admin';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { recordTelemetryEvent } from '@/lib/telemetry';
import { isValidVietnameseEduEmail } from '@/lib/utils';
import {
  markEntityMediaPendingDeleteInTx,
  markMediaAssetsPendingDeleteForUser,
  verifyAndAttachMediaAssetsInTx,
} from '@/modules/media';
import { enqueueOutboxEvent, OUTBOX_TOPICS } from '@/modules/outbox';
import { deleteImageKitFiles } from '@/services/imagekit.service';
import { actionErr, actionOk, type ActionResult } from '@/types/actions';

export const EDU_TOMBSTONE_HMAC_CONTEXT = 'edu_email_tombstone_v1';

export function computeEduEmailTombstoneHash(eduEmail: string): string {
  return hmacSha256Hex(
    eduEmail.trim().toLowerCase(),
    EDU_TOMBSTONE_HMAC_CONTEXT
  );
}

export const onboardingSchema = z.object({
  username: z
    .string()
    .trim()
    .toLowerCase()
    .regex(
      /^[a-z0-9_]{3,32}$/,
      'Username gồm 3–32 ký tự chữ thường, số hoặc dấu gạch dưới'
    ),
  fullName: z
    .string()
    .trim()
    .min(2, 'Họ tên tối thiểu 2 ký tự')
    .max(80, 'Họ tên tối đa 80 ký tự'),
  dateOfBirth: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Ngày sinh phải theo chuẩn YYYY-MM-DD'),
  persona: z.enum([
    'HIGH_SCHOOL_STUDENT',
    'UNIVERSITY_STUDENT',
    'YOUNG_WORKER',
  ]),
  hanoiDistrict: z.enum(HANOI_DISTRICTS),
  primaryLandmarkId: z.number().int().positive().nullable().optional(),
  rawPhone: z.string().trim().optional().default(''),
  acceptTerms: z.literal(true, {
    errorMap: () => ({
      message:
        'Bạn cần đồng ý với Điều khoản cộng đồng & Chính sách bảo vệ dữ liệu',
    }),
  }),
  turnstileToken: z.string().max(4096).optional(),
});

export type OnboardingInput = z.input<typeof onboardingSchema>;

export async function completeOnboardingForIdentity(
  identity: { id: string; email: string },
  rawInput: OnboardingInput,
  database: AppDatabase = db,
  referenceNow?: Date
): Promise<
  ActionResult<{ userId: string; username: string; ageTier: string }>
> {
  const parsed = onboardingSchema.safeParse(rawInput);
  if (!parsed.success) {
    return actionErr(
      'VALIDATION_ERROR',
      parsed.error.issues[0]?.message ?? 'Thông tin đăng ký chưa hợp lệ'
    );
  }

  const input = parsed.data;

  // Dynamic Age Gate >= 16 tuổi theo múi giờ Asia/Ho_Chi_Minh (Luật BVDLCN 2025 & Luật Trẻ em 2016)
  let ageTier: ReturnType<typeof evaluateDynamicAgeTier>;
  try {
    ageTier = evaluateDynamicAgeTier(input.dateOfBirth, referenceNow);
  } catch (err) {
    return actionErr(
      'VALIDATION_ERROR',
      err instanceof Error ? err.message : 'Ngày sinh không hợp lệ'
    );
  }

  if (ageTier === 'UNDER_16') {
    return actionErr(
      'AGE_RESTRICTED',
      'CamPass chỉ dành cho thành viên từ đủ 16 tuổi trở lên theo Luật Trẻ em 2016 và Luật Bảo vệ Dữ liệu Cá nhân 2025.'
    );
  }

  let phoneEncrypted: string | null = null;
  if (input.rawPhone && input.rawPhone.length > 0) {
    try {
      const normalizedPhone = normalizeVietnamPhone(input.rawPhone);
      phoneEncrypted = encryptSensitiveText(normalizedPhone, {
        preferredVersion: 'v1',
      });
    } catch (err) {
      return actionErr(
        'VALIDATION_ERROR',
        err instanceof Error ? err.message : 'Số điện thoại không hợp lệ'
      );
    }
  }

  // Chặn tài khoản đã bị khóa vi phạm lách qua bước Onboarding
  const existingIdentityRow = await database
    .select({ id: users.id, isBanned: users.isBanned })
    .from(users)
    .where(eq(users.id, identity.id))
    .limit(1);

  if (existingIdentityRow[0]?.isBanned) {
    return actionErr(
      'FORBIDDEN',
      'Tài khoản này đã bị khóa do vi phạm quy tắc cộng đồng.'
    );
  }

  const duplicateUsername = await database
    .select({ id: users.id })
    .from(users)
    .where(eq(users.username, input.username))
    .limit(1);

  if (
    duplicateUsername.length > 0 &&
    duplicateUsername[0]?.id !== identity.id
  ) {
    return actionErr(
      'CONFLICT',
      'Username này đã có người sử dụng, bạn vui lòng chọn username khác.'
    );
  }

  try {
    await database.execute(
      sql`INSERT INTO auth.users (id, email) VALUES (${identity.id}::uuid, ${identity.email}) ON CONFLICT (id) DO NOTHING`
    );
  } catch {
    // Bỏ qua trên Supabase Cloud vì auth.users đã có sẵn bản ghi của phiên đăng nhập
  }

  await database
    .insert(users)
    .values({
      id: identity.id,
      username: input.username,
      email: identity.email,
      fullName: input.fullName,
      dateOfBirth: input.dateOfBirth,
      phoneEncrypted,
      persona: input.persona,
      hanoiDistrict: input.hanoiDistrict,
      primaryLandmarkId: input.primaryLandmarkId ?? null,
      termsAcceptedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: users.id,
      set: {
        username: input.username,
        email: identity.email,
        fullName: input.fullName,
        dateOfBirth: input.dateOfBirth,
        phoneEncrypted,
        persona: input.persona,
        hanoiDistrict: input.hanoiDistrict,
        primaryLandmarkId: input.primaryLandmarkId ?? null,
        termsAcceptedAt: new Date(),
        deletedAt: null,
        updatedAt: new Date(),
      },
    });

  recordTelemetryEvent('auth.onboarding_completed', {
    district: input.hanoiDistrict,
    ageTier,
  });

  return actionOk({
    userId: identity.id,
    username: input.username,
    ageTier,
  });
}

export const updateProfileSchema = z.object({
  fullName: z.string().trim().min(2).max(80),
  hanoiDistrict: z.enum(HANOI_DISTRICTS),
  primaryLandmarkId: z.number().int().positive().nullable().optional(),
  rawPhone: z.string().trim().optional().default(''),
  clearPhone: z.boolean().optional().default(false),
  avatarAssetId: z.string().uuid().nullable().optional(),
  avatarStorageKey: z
    .string()
    .trim()
    .min(1)
    .max(255)
    .regex(/^[A-Za-z0-9/_.-]+$/, 'Khóa lưu trữ ảnh đại diện không hợp lệ')
    .nullable()
    .optional(),
  clearAvatar: z.boolean().optional().default(false),
});

export type UpdateProfileInput = z.input<typeof updateProfileSchema>;

export async function updateUserProfileForUser(
  userId: string,
  rawInput: UpdateProfileInput,
  database: AppDatabase = db
): Promise<ActionResult<{ updated: true; hasEncryptedPhone: boolean }>> {
  const parsed = updateProfileSchema.safeParse(rawInput);
  if (!parsed.success) {
    return actionErr(
      'VALIDATION_ERROR',
      parsed.error.issues[0]?.message ?? 'Dữ liệu hồ sơ không hợp lệ'
    );
  }

  let newPhoneEncrypted: string | null | undefined;
  if (parsed.data.clearPhone) {
    newPhoneEncrypted = null;
  } else if (parsed.data.rawPhone && parsed.data.rawPhone.length > 0) {
    try {
      const normalized = normalizeVietnamPhone(parsed.data.rawPhone);
      newPhoneEncrypted = encryptSensitiveText(normalized, {
        preferredVersion: 'v1',
      });
    } catch (err) {
      return actionErr(
        'VALIDATION_ERROR',
        err instanceof Error ? err.message : 'Số điện thoại không hợp lệ'
      );
    }
  }

  const txOutcome = await database.transaction(
    async (
      tx
    ): Promise<
      | { ok: true; hasEncryptedPhone: boolean }
      | { ok: false; result: ActionResult<never> }
    > => {
      const currentRows = await tx
        .select({
          phoneEncrypted: users.phoneEncrypted,
          avatarUrl: users.avatarUrl,
          avatarFileId: users.avatarFileId,
        })
        .from(users)
        .where(and(eq(users.id, userId), isNull(users.deletedAt)))
        .limit(1)
        .for('update');

      const current = currentRows[0];
      if (!current) {
        return {
          ok: false,
          result: actionErr('UNAUTHORIZED', 'Tài khoản không tồn tại.'),
        };
      }

      const phoneEncrypted =
        newPhoneEncrypted !== undefined
          ? newPhoneEncrypted
          : current.phoneEncrypted;

      let avatarUrl = current.avatarUrl;
      let avatarFileId = current.avatarFileId;
      const now = new Date();

      if (parsed.data.clearAvatar) {
        const markedAvatar = await markEntityMediaPendingDeleteInTx(tx, {
          actorUserId: userId,
          entityType: 'USER_AVATAR',
          entityId: userId,
          extraRefs: current.avatarFileId ? [current.avatarFileId] : [],
          now,
        });
        for (const asset of markedAvatar.markedAssets) {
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
        avatarUrl = null;
        avatarFileId = null;
      } else if (parsed.data.avatarAssetId || parsed.data.avatarStorageKey) {
        const attachRes = await verifyAndAttachMediaAssetsInTx(tx, {
          actorUserId: userId,
          entityType: 'USER_AVATAR',
          entityId: userId,
          refs: [
            {
              assetId: parsed.data.avatarAssetId ?? undefined,
              storageKey: parsed.data.avatarStorageKey ?? undefined,
            },
          ],
        });

        if (!attachRes.ok) {
          return { ok: false, result: attachRes };
        }

        const attachedAvatar = attachRes.data.assets[0]!;
        if (current.avatarFileId && current.avatarFileId !== attachedAvatar.id) {
          const markedPrev = await markMediaAssetsPendingDeleteForUser(
            userId,
            [current.avatarFileId],
            tx,
            now
          );
          if (markedPrev.ok) {
            for (const asset of markedPrev.data.markedAssets) {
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
          }
        }

        avatarUrl =
          attachedAvatar.publicUrl ??
          `https://ik.imagekit.io/campass/${attachedAvatar.storageKey}`;
        avatarFileId = attachedAvatar.id;
      }

      await tx
        .update(users)
        .set({
          fullName: parsed.data.fullName,
          hanoiDistrict: parsed.data.hanoiDistrict,
          primaryLandmarkId: parsed.data.primaryLandmarkId ?? null,
          phoneEncrypted,
          avatarUrl,
          avatarFileId,
          updatedAt: now,
        })
        .where(eq(users.id, userId));

      return {
        ok: true,
        hasEncryptedPhone: Boolean(
          phoneEncrypted &&
            (phoneEncrypted.startsWith('v1:') ||
              phoneEncrypted.startsWith('v2:'))
        ),
      };
    }
  );

  if (!txOutcome.ok) {
    return txOutcome.result;
  }

  return actionOk({
    updated: true,
    hasEncryptedPhone: txOutcome.hasEncryptedPhone,
  });
}

export const updateAvatarSchema = z
  .object({
    assetId: z.string().uuid('Mã assetId ảnh đại diện không hợp lệ').optional(),
    storageKey: z
      .string()
      .trim()
      .min(1)
      .max(255)
      .regex(/^[A-Za-z0-9/_.-]+$/, 'Khóa lưu trữ ảnh đại diện không hợp lệ')
      .optional(),
    clearAvatar: z.boolean().optional().default(false),
  })
  .refine(
    (input) =>
      input.clearAvatar || Boolean(input.assetId || input.storageKey),
    'Cần cung cấp assetId/storageKey hợp lệ hoặc chọn gỡ ảnh đại diện.'
  );

export type UpdateAvatarInput = z.input<typeof updateAvatarSchema>;

export async function updateUserAvatarForUser(
  userId: string,
  rawInput: UpdateAvatarInput,
  database: AppDatabase = db
): Promise<
  ActionResult<{ avatarUrl: string | null; avatarAssetId: string | null }>
> {
  const parsed = updateAvatarSchema.safeParse(rawInput);
  if (!parsed.success) {
    return actionErr(
      'VALIDATION_ERROR',
      parsed.error.issues[0]?.message ?? 'Dữ liệu ảnh đại diện không hợp lệ.'
    );
  }

  const txOutcome = await database.transaction(
    async (
      tx
    ): Promise<
      | { ok: true; avatarUrl: string | null; avatarAssetId: string | null }
      | { ok: false; result: ActionResult<never> }
    > => {
      const currentRows = await tx
        .select({ avatarFileId: users.avatarFileId })
        .from(users)
        .where(and(eq(users.id, userId), isNull(users.deletedAt)))
        .limit(1)
        .for('update');

      const current = currentRows[0];
      if (!current) {
        return {
          ok: false,
          result: actionErr('UNAUTHORIZED', 'Tài khoản không tồn tại.'),
        };
      }

      const now = new Date();
      let nextUrl: string | null = null;
      let nextAssetId: string | null = null;

      if (parsed.data.clearAvatar) {
        const markedAvatar = await markEntityMediaPendingDeleteInTx(tx, {
          actorUserId: userId,
          entityType: 'USER_AVATAR',
          entityId: userId,
          extraRefs: current.avatarFileId ? [current.avatarFileId] : [],
          now,
        });
        for (const asset of markedAvatar.markedAssets) {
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
      } else {
        const attachRes = await verifyAndAttachMediaAssetsInTx(tx, {
          actorUserId: userId,
          entityType: 'USER_AVATAR',
          entityId: userId,
          refs: [
            {
              assetId: parsed.data.assetId,
              storageKey: parsed.data.storageKey,
            },
          ],
        });
        if (!attachRes.ok) {
          return { ok: false, result: attachRes };
        }

        const attached = attachRes.data.assets[0]!;
        if (current.avatarFileId && current.avatarFileId !== attached.id) {
          const markedPrev = await markMediaAssetsPendingDeleteForUser(
            userId,
            [current.avatarFileId],
            tx,
            now
          );
          if (markedPrev.ok) {
            for (const asset of markedPrev.data.markedAssets) {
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
          }
        }

        nextUrl =
          attached.publicUrl ??
          `https://ik.imagekit.io/campass/${attached.storageKey}`;
        nextAssetId = attached.id;
      }

      await tx
        .update(users)
        .set({
          avatarUrl: nextUrl,
          avatarFileId: nextAssetId,
          updatedAt: now,
        })
        .where(eq(users.id, userId));

      return {
        ok: true,
        avatarUrl: nextUrl,
        avatarAssetId: nextAssetId,
      };
    }
  );

  if (!txOutcome.ok) {
    return txOutcome.result;
  }

  return actionOk({
    avatarUrl: txOutcome.avatarUrl,
    avatarAssetId: txOutcome.avatarAssetId,
  });
}

export class LastActiveAdminDeletionError extends Error {
  constructor() {
    super(LAST_ADMIN_MESSAGE);
    this.name = 'LastActiveAdminDeletionError';
  }
}

/**
 * Xóa vĩnh viễn tài khoản & Ẩn danh PII theo Luật BVDLCN 2025 (PDPL):
 * - Chặn tự xóa nếu là ADMIN hoạt động cuối cùng.
 * - Ghi mã băm 1 chiều HMAC-SHA256 của email .edu.vn (nếu có) vào `edu_verification_tombstones` chống farm điểm lặp lại.
 * - Xóa vật lý bản ghi `auth.users` cục bộ và gọi Supabase Admin API `deleteUser(userId)` ngoài Transaction.
 */
export async function eraseAccountPiiInDatabase(
  userId: string,
  database: AppDatabase = db
): Promise<{ deletedImageCount: number; authUserDeleted: boolean }> {
  const userRows = await database
    .select()
    .from(users)
    .where(and(eq(users.id, userId), isNull(users.deletedAt)))
    .limit(1);

  const user = userRows[0];
  if (!user) {
    return { deletedImageCount: 0, authUserDeleted: false };
  }

  const userListings = await database
    .select({ id: listings.id, images: listings.images })
    .from(listings)
    .where(eq(listings.sellerId, userId))
    .limit(100);

  const fileIdsToPurge: string[] = [];
  if (user.avatarFileId) {
    fileIdsToPurge.push(user.avatarFileId);
  }
  for (const item of userListings) {
    for (const img of item.images) {
      if (img.fileId) {
        fileIdsToPurge.push(img.fileId);
      }
    }
  }

  const shortToken = userId.replace(/-/g, '').slice(0, 12);
  const now = new Date();
  const eduTombstoneHash =
    user.eduEmail && user.eduEmail.trim().length > 0
      ? computeEduEmailTombstoneHash(user.eduEmail)
      : null;

  const existingTablesRows = extractQueryRows<{ table_name: string }>(
    await database.execute(sql`
      SELECT table_name
      FROM information_schema.tables
      WHERE table_schema = 'public'
        AND table_name IN (
          'listing_bundles',
          'favorites',
          'listing_wishlists',
          'camcoin_ledger_entries',
          'edu_verification_tombstones',
          'media_assets',
          'outbox_events'
        )
    `)
  );
  const availableTables = new Set(existingTablesRows.map((r) => r.table_name));
  let queuedMediaPurgeCount = 0;

  await database.transaction(async (tx) => {
    if (
      user.role === 'ADMIN' &&
      (await isLastActiveAdminInTx(tx, userId))
    ) {
      throw new LastActiveAdminDeletionError();
    }

    if (
      eduTombstoneHash &&
      availableTables.has('edu_verification_tombstones')
    ) {
      await tx
        .insert(eduVerificationTombstones)
        .values({
          emailHmacSha256: eduTombstoneHash,
          erasedAt: now,
        })
        .onConflictDoNothing({
          target: eduVerificationTombstones.emailHmacSha256,
        });
    }

    // 0. Tìm các lịch hẹn đang mở để hoàn cọc CamCoin cho đối phương & mở khóa tin giữ chỗ
    const activeAppts = await tx
      .select()
      .from(meetupAppointments)
      .where(
        and(
          inArray(meetupAppointments.status, [
            'PENDING_ACCEPT',
            'CONFIRMED_RESERVED',
          ]),
          sql`(${meetupAppointments.buyerId} = ${userId} OR ${meetupAppointments.sellerId} = ${userId})`
        )
      )
      .limit(100);

    if (
      availableTables.has('camcoin_ledger_entries') &&
      activeAppts.length > 0
    ) {
      const { refundAppointmentStakeIfAnyInTx } = await import(
        '@/services/camcoin.service'
      );
      for (const appt of activeAppts) {
        if (
          appt.status === 'CONFIRMED_RESERVED' &&
          appt.stakedCamcoinEach > 0
        ) {
          await refundAppointmentStakeIfAnyInTx(
            tx,
            appt.id,
            'ACCOUNT_DELETED_CANCEL'
          );
        }
      }
    }

    const reservedListingIdsHeldAsBuyer = activeAppts
      .filter(
        (appt) =>
          appt.status === 'CONFIRMED_RESERVED' &&
          appt.buyerId === userId &&
          appt.sellerId !== userId
      )
      .map((appt) => appt.listingId);

    if (reservedListingIdsHeldAsBuyer.length > 0) {
      await tx
        .update(listings)
        .set({
          status: 'ACTIVE',
          updatedAt: now,
        })
        .where(
          and(
            inArray(listings.id, reservedListingIdsHeldAsBuyer),
            eq(listings.status, 'RESERVED'),
            isNull(listings.deletedAt)
          )
        );
    }

    // 1. Ẩn danh triệt để PII + xóa sạch SĐT mã hóa & tài khoản ngân hàng nhận tiền VietQR
    await tx
      .update(users)
      .set({
        username: `deleted_${shortToken}`,
        email: `deleted_${shortToken}@anonymized.campass.local`,
        eduEmail: null,
        fullName: 'Thành viên đã xóa tài khoản',
        avatarUrl: null,
        avatarFileId: null,
        phoneEncrypted: null,
        bankBin: null,
        bankAccountEncrypted: null,
        bankAccountHolderName: null,
        isEduVerified: false,
        deletedAt: now,
        updatedAt: now,
      })
      .where(eq(users.id, userId));

    // 2. Gỡ toàn bộ tin đăng mở & xóa mảng ảnh
    await tx
      .update(listings)
      .set({
        status: 'REMOVED',
        images: [],
        deletedAt: now,
        updatedAt: now,
      })
      .where(eq(listings.sellerId, userId));

    // 2b. Đánh dấu toàn bộ media_assets của tài khoản sang PENDING_DELETE & đẩy MEDIA_STORAGE_PURGE vào Outbox
    if (availableTables.has('media_assets')) {
      const markedOwnedAssets = await tx
        .update(mediaAssets)
        .set({
          status: 'PENDING_DELETE',
          deletedAt: now,
        })
        .where(
          and(
            eq(mediaAssets.ownerId, userId),
            inArray(mediaAssets.status, ['STAGED', 'ATTACHED'])
          )
        )
        .returning({ id: mediaAssets.id, storageKey: mediaAssets.storageKey });

      const trackedIds = new Set<string>([
        ...markedOwnedAssets.map((a) => a.id),
        ...markedOwnedAssets.map((a) => a.storageKey),
      ]);
      for (let i = fileIdsToPurge.length - 1; i >= 0; i -= 1) {
        if (trackedIds.has(fileIdsToPurge[i]!)) {
          fileIdsToPurge.splice(i, 1);
        }
      }

      if (availableTables.has('outbox_events')) {
        for (const asset of markedOwnedAssets) {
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
        queuedMediaPurgeCount += markedOwnedAssets.length;
      }
    }

    if (
      availableTables.has('outbox_events') &&
      fileIdsToPurge.length > 0
    ) {
      await enqueueOutboxEvent(tx, {
        topic: OUTBOX_TOPICS.MEDIA_STORAGE_PURGE,
        aggregateId: userId,
        idempotencyKey: `media-purge-legacy:user:${userId}`,
        payload: {
          legacyFileIds: [...fileIdsToPurge],
        },
      });
      queuedMediaPurgeCount += fileIdsToPurge.length;
    }

    // 3. Đóng toàn bộ Combo Chuyển Trọ của tài khoản đã xóa
    if (availableTables.has('listing_bundles')) {
      await tx
        .update(listingBundles)
        .set({
          status: 'CLOSED',
          updatedAt: now,
        })
        .where(eq(listingBundles.sellerId, userId));
    }

    // 4. Hủy các lịch hẹn đang chờ
    await tx
      .update(meetupAppointments)
      .set({
        status: 'CANCELLED_EARLY',
        updatedAt: now,
      })
      .where(
        and(
          inArray(meetupAppointments.status, [
            'PENDING_ACCEPT',
            'CONFIRMED_RESERVED',
          ]),
          sql`(${meetupAppointments.buyerId} = ${userId} OR ${meetupAppointments.sellerId} = ${userId})`
        )
      );

    // 5. Dọn Favorites, Wishlist & OTP học thuật còn tồn
    if (availableTables.has('favorites')) {
      const favRows = await tx
        .select({ listingId: favorites.listingId })
        .from(favorites)
        .where(eq(favorites.userId, userId))
        .limit(100);

      if (favRows.length > 0) {
        await tx.delete(favorites).where(eq(favorites.userId, userId));
        await tx
          .update(listings)
          .set({
            favoritesCount: sql`GREATEST(0, ${listings.favoritesCount} - 1)`,
          })
          .where(
            inArray(
              listings.id,
              favRows.map((f) => f.listingId)
            )
          );
      }
    }

    if (availableTables.has('listing_wishlists')) {
      await tx
        .delete(listingWishlists)
        .where(eq(listingWishlists.userId, userId));
    }

    await tx.delete(eduOtps).where(eq(eduOtps.userId, userId));

    // 6. Xóa bản ghi auth.users cục bộ (sau khi Migration 0007 đã gỡ ON DELETE CASCADE sang public.users)
    await tx.execute(
      sql`DELETE FROM auth.users WHERE id = ${userId}::uuid`
    );
  });

  // 7. Ngoài Transaction: Xóa vật lý tài khoản trên Supabase Auth Cloud (nếu có SUPABASE_SERVICE_ROLE_KEY)
  // Media storage purge đã được đẩy vào Transactional Outbox (chỉ fallback đồng bộ khi schema cũ chưa có bảng outbox_events)
  const [authErase, fallbackCleanup] = await Promise.all([
    deleteSupabaseAuthUserIfConfigured(userId),
    availableTables.has('outbox_events')
      ? Promise.resolve({ deletedCount: 0 })
      : deleteImageKitFiles(fileIdsToPurge),
  ]);

  invalidateListingCaches();
  recordTelemetryEvent('auth.account_deleted');

  return {
    deletedImageCount: availableTables.has('outbox_events')
      ? queuedMediaPurgeCount
      : fallbackCleanup.deletedCount,
    authUserDeleted: authErase.deleted,
  };
}

export const eduEmailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .email('Email không đúng định dạng')
  .refine(
    (email) => isValidVietnameseEduEmail(email),
    'Chỉ chấp nhận hộp thư học thuật chính thức có tên miền kết thúc bằng .edu.vn của các trường tại Việt Nam'
  );

export async function requestEduVerificationOtpForUser(
  user: { id: string; fullName: string },
  rawEduEmail: string,
  database: AppDatabase = db
): Promise<
  ActionResult<{
    sentTo: string;
    mode: 'console' | 'brevo_live' | 'resend_live' | 'oci_smtp_live';
    devPreviewOtp?: string;
  }>
> {
  const env = getEnv();
  if (!env.ENABLE_EDU_OTP_UI) {
    return actionErr(
      'FORBIDDEN',
      'Hệ thống xác thực email .edu.vn hiện đang tạm bảo trì.'
    );
  }

  const parsedEmail = eduEmailSchema.safeParse(rawEduEmail);
  if (!parsedEmail.success) {
    return actionErr(
      'VALIDATION_ERROR',
      parsedEmail.error.issues[0]?.message ?? 'Email .edu.vn không hợp lệ'
    );
  }
  const eduEmail = parsedEmail.data;

  // Kiểm tra Tombstone chống tạo lại tài khoản cày điểm thưởng .edu.vn sau khi xóa
  const tombstoneHash = computeEduEmailTombstoneHash(eduEmail);
  const tombstones = await database
    .select({ hash: eduVerificationTombstones.emailHmacSha256 })
    .from(eduVerificationTombstones)
    .where(eq(eduVerificationTombstones.emailHmacSha256, tombstoneHash))
    .limit(1);

  if (tombstones.length > 0) {
    return actionErr(
      'CONFLICT',
      'Hộp thư .edu.vn này từng gắn với một tài khoản đã xóa theo yêu cầu chủ sở hữu nên không thể dùng để nhận lại huy hiệu tự động.'
    );
  }

  const existingOwner = await database
    .select({ id: users.id })
    .from(users)
    .where(eq(users.eduEmail, eduEmail))
    .limit(1);

  if (existingOwner.length > 0 && existingOwner[0]?.id !== user.id) {
    return actionErr(
      'CONFLICT',
      'Email .edu.vn này đã được xác thực cho một tài khoản khác.'
    );
  }

  const otpCode = String(crypto.randomInt(100000, 999999));
  const otpHash = hmacSha256Hex(otpCode, 'edu_otp');
  const expiresAt = new Date(Date.now() + 10 * 60 * 1000);

  await database.insert(eduOtps).values({
    userId: user.id,
    eduEmail,
    otpHash,
    expiresAt,
  });

  const mailRes = await sendTransactionalEmail(
    {
      to: eduEmail,
      tag: 'EDU_OTP',
      subject: `[CamPass Hà Nội] Mã xác thực sinh viên .edu.vn: ${otpCode}`,
      html: buildEduOtpEmailHtml({
        fullName: user.fullName,
        otpCode,
        eduEmail,
      }),
    },
    { database }
  );

  return actionOk({
    sentTo: eduEmail,
    mode: mailRes.mode,
    devPreviewOtp:
      env.EMAIL_MODE === 'console' && env.NODE_ENV !== 'production'
        ? otpCode
        : undefined,
  });
}

/**
 * Xác thực OTP `.edu.vn` chống Race Condition 100%:
 * - Rate-limit theo userId chống dò mã tốc độ cao.
 * - Khóa dòng `users` (`FOR UPDATE`) + `UPDATE edu_otps ... WHERE verified_at IS NULL AND attempts < 5 AND expires_at > NOW() RETURNING id, edu_email`.
 * - Chỉ cộng `+25 trustScore` và thưởng `+150 CamCoin` đúng 1 lần duy nhất (`WHERE id = userId AND is_edu_verified = false`).
 */
export async function verifyEduVerificationOtpForUser(
  userId: string,
  otpCodeInput: string,
  database: AppDatabase = db,
  now: Date = new Date()
): Promise<ActionResult<{ eduEmail: string }>> {
  const cleanOtp = otpCodeInput.trim();
  if (!/^\d{6}$/.test(cleanOtp)) {
    return actionErr('VALIDATION_ERROR', 'Mã OTP phải gồm đúng 6 chữ số.');
  }

  const rl = await consumeRateLimit({
    key: `edu_otp_verify:${userId}`,
    limit: 15,
    windowSeconds: 900,
    database,
    now,
  });
  if (!rl.allowed) {
    return actionErr(
      'RATE_LIMITED',
      'Bạn đã thử xác thực OTP quá nhiều lần. Vui lòng chờ 15 phút rồi thử lại.'
    );
  }

  const txOutcome = await database.transaction(
    async (
      tx
    ): Promise<
      | { ok: true; eduEmail: string; newlyVerified: boolean }
      | { ok: false; result: ActionResult<never> }
    > => {
      // 1. Khóa dòng User tuần tự hóa mọi request đồng thời của cùng 1 sinh viên
      const lockedUsers = await tx
        .select({
          id: users.id,
          isEduVerified: users.isEduVerified,
          eduEmail: users.eduEmail,
          isBanned: users.isBanned,
          deletedAt: users.deletedAt,
        })
        .from(users)
        .where(eq(users.id, userId))
        .for('update');

      const lockedUser = lockedUsers[0];
      if (!lockedUser || lockedUser.deletedAt || lockedUser.isBanned) {
        return {
          ok: false,
          result: actionErr('FORBIDDEN', 'Tài khoản không hợp lệ.'),
        };
      }

      if (lockedUser.isEduVerified && lockedUser.eduEmail) {
        return {
          ok: false,
          result: actionErr(
            'CONFLICT',
            'Tài khoản của bạn đã được xác thực .edu.vn trước đó.'
          ),
        };
      }

      // 2. Khóa bản ghi OTP mới nhất chưa xác thực
      const latestRows = await tx
        .select()
        .from(eduOtps)
        .where(and(eq(eduOtps.userId, userId), isNull(eduOtps.verifiedAt)))
        .orderBy(desc(eduOtps.createdAt))
        .limit(1)
        .for('update');

      const record = latestRows[0];
      if (!record) {
        return {
          ok: false,
          result: actionErr(
            'VALIDATION_ERROR',
            'Không tìm thấy yêu cầu OTP nào đang chờ.'
          ),
        };
      }

      if (record.expiresAt.getTime() <= now.getTime()) {
        return {
          ok: false,
          result: actionErr(
            'VALIDATION_ERROR',
            'Mã OTP đã hết hạn sau 10 phút.'
          ),
        };
      }

      if (record.attempts >= 5) {
        return {
          ok: false,
          result: actionErr(
            'RATE_LIMITED',
            'Bạn đã nhập sai OTP quá 5 lần. Vui lòng yêu cầu mã mới.'
          ),
        };
      }

      const isValid = verifyHmacSha256(cleanOtp, record.otpHash, 'edu_otp');
      if (!isValid) {
        await tx
          .update(eduOtps)
          .set({ attempts: sql`${eduOtps.attempts} + 1` })
          .where(eq(eduOtps.id, record.id));
        return {
          ok: false,
          result: actionErr('VALIDATION_ERROR', 'Mã OTP không chính xác.'),
        };
      }

      if (!isValidVietnameseEduEmail(record.eduEmail)) {
        return {
          ok: false,
          result: actionErr(
            'VALIDATION_ERROR',
            'Tên miền hộp thư học thuật không hợp lệ.'
          ),
        };
      }

      // 3. Kiểm tra Tombstone chống lách xóa tài khoản
      const tombstoneHash = computeEduEmailTombstoneHash(record.eduEmail);
      const tombstones = await tx
        .select({ hash: eduVerificationTombstones.emailHmacSha256 })
        .from(eduVerificationTombstones)
        .where(eq(eduVerificationTombstones.emailHmacSha256, tombstoneHash))
        .limit(1);

      if (tombstones.length > 0) {
        return {
          ok: false,
          result: actionErr(
            'CONFLICT',
            'Hộp thư .edu.vn này từng gắn với tài khoản đã xóa nên không thể xác thực lại.'
          ),
        };
      }

      const ownerRows = await tx
        .select({ id: users.id })
        .from(users)
        .where(eq(users.eduEmail, record.eduEmail))
        .limit(1);

      if (ownerRows.length > 0 && ownerRows[0]?.id !== userId) {
        return {
          ok: false,
          result: actionErr(
            'CONFLICT',
            'Email .edu.vn này vừa được gắn cho một tài khoản khác.'
          ),
        };
      }

      // 4. Khóa nguyên tử OTP trong 1 câu UPDATE có điều kiện đầy đủ
      const claimedOtp = await tx
        .update(eduOtps)
        .set({ verifiedAt: now })
        .where(
          and(
            eq(eduOtps.id, record.id),
            isNull(eduOtps.verifiedAt),
            sql`${eduOtps.attempts} < 5`,
            sql`${eduOtps.expiresAt} > ${now.toISOString()}::timestamptz`
          )
        )
        .returning({ id: eduOtps.id, eduEmail: eduOtps.eduEmail });

      if (claimedOtp.length === 0) {
        return {
          ok: false,
          result: actionErr(
            'CONFLICT',
            'Mã OTP này đã được sử dụng hoặc hết hiệu lực.'
          ),
        };
      }

      // 5. Chỉ cộng +25 điểm uy tín đúng 1 lần khi `is_edu_verified = false`
      const updatedUsers = await tx
        .update(users)
        .set({
          eduEmail: record.eduEmail,
          isEduVerified: true,
          trustScore: sql`${users.trustScore} + 25`,
          updatedAt: now,
        })
        .where(and(eq(users.id, userId), eq(users.isEduVerified, false)))
        .returning({ id: users.id });

      return {
        ok: true,
        eduEmail: record.eduEmail,
        newlyVerified: updatedUsers.length > 0,
      };
    }
  );

  if (!txOutcome.ok) {
    return txOutcome.result;
  }

  if (txOutcome.newlyVerified) {
    recordTelemetryEvent('auth.edu_verified');
    try {
      const { grantEduVerifiedMannerTemp } = await import('@/modules/trust');
      await grantEduVerifiedMannerTemp(userId, database, now);
    } catch {
      // Bỏ qua trên các test lược đồ tối giản trước Migration 0009
    }
    try {
      const { grantEduVerifiedBonusInDatabase } = await import(
        '@/services/camcoin.service'
      );
      await grantEduVerifiedBonusInDatabase(userId, database);
    } catch {
      // Bỏ qua trên các test lược đồ tối giản trước Migration 0003
    }
  }

  return actionOk({ eduEmail: txOutcome.eduEmail });
}

export const signInLocalDemoSchema = z.object({
  demoKey: z
    .enum(['minhHust', 'linhFpt', 'namMinor17', 'adminHanoi'])
    .optional(),
  customEmail: z.string().trim().max(254).optional(),
  turnstileToken: z.string().max(4096).optional(),
});

export type SignInLocalDemoInput = z.input<typeof signInLocalDemoSchema>;

export async function signInLocalDemoAccount(
  params: SignInLocalDemoInput,
  database: AppDatabase = db
): Promise<ActionResult<{ redirectTo: string }>> {
  const env = getEnv();
  if (!isLocalDemoAuthEnabled(env)) {
    return actionErr(
      'FORBIDDEN',
      'Chế độ đăng nhập thử nghiệm cục bộ đã khóa cứng trên Production & Vercel.'
    );
  }

  const cookieStore = await cookies();

  if (params.demoKey && DEMO_USERS[params.demoKey]) {
    const target = DEMO_USERS[params.demoKey];
    const token = encodeSignedLocalSession({
      userId: target.id,
      email: target.email,
      issuedAt: Date.now(),
    });
    cookieStore.set(LOCAL_DEMO_COOKIE_NAME, token, {
      httpOnly: true,
      sameSite: 'lax',
      path: '/',
      maxAge: 60 * 60 * 24 * 7,
    });
    return actionOk({ redirectTo: '/' });
  }

  const email = z
    .string()
    .trim()
    .toLowerCase()
    .email()
    .safeParse(params.customEmail);
  if (!email.success) {
    return actionErr('VALIDATION_ERROR', 'Vui lòng nhập email hợp lệ.');
  }

  const existing = await database
    .select({ id: users.id, isBanned: users.isBanned })
    .from(users)
    .where(and(eq(users.email, email.data), isNull(users.deletedAt)))
    .limit(1);

  if (existing[0]?.isBanned) {
    return actionErr(
      'FORBIDDEN',
      'Tài khoản này đã bị khóa do vi phạm quy tắc cộng đồng.'
    );
  }

  const userId = existing[0]?.id ?? crypto.randomUUID();
  const token = encodeSignedLocalSession({
    userId,
    email: email.data,
    issuedAt: Date.now(),
  });
  cookieStore.set(LOCAL_DEMO_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    maxAge: 60 * 60 * 24 * 7,
  });

  return actionOk({
    redirectTo: existing.length > 0 ? '/' : '/onboarding',
  });
}

export async function signOutCurrentSession(): Promise<
  ActionResult<{ signedOut: true }>
> {
  const cookieStore = await cookies();
  cookieStore.delete(LOCAL_DEMO_COOKIE_NAME);

  const env = getEnv();
  if (!env.NEXT_PUBLIC_SUPABASE_URL.includes('campass-demo.supabase.co')) {
    try {
      const supabase = await createSupabaseServerClient();
      await supabase.auth.signOut();
    } catch {
      // Bỏ qua lỗi mạng khi đăng xuất
    }
  }

  return actionOk({ signedOut: true });
}
