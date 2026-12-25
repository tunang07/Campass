import 'server-only';

import crypto from 'node:crypto';
import {
  and,
  asc,
  desc,
  eq,
  gt,
  inArray,
  isNull,
  ne,
  or,
  sql,
} from 'drizzle-orm';
import { cookies } from 'next/headers';
import { z } from 'zod';
import { db, extractQueryRows, type AppDatabase } from '@/db';
import { ensureDatabaseReady } from '@/db/ensure-ready';
import {
  authAccounts,
  camcoinLedgerEntries,
  cities,
  cityDistricts,
  citySafeSpots,
  conversations,
  eduOtps,
  eduVerificationTombstones,
  favorites,
  giveawayClaims,
  listingBundles,
  listings,
  listingWishlists,
  mediaAssets,
  meetupAppointments,
  messages,
  notificationChannels,
  priceOffers,
  reviews,
  users,
  wantedPitches,
  wantedRequests,
} from '@/db/schema';
import { DEMO_USERS } from '@/db/seed';
import {
  isLastActiveAdminInTx,
  LAST_ADMIN_MESSAGE,
} from '@/modules/moderation';
import { evaluateDynamicAgeTier } from '@/lib/age-guard';
import {
  buildLocalSessionCookieOptions,
  encodeSignedLocalSession,
  LOCAL_DEMO_COOKIE_NAME,
} from '@/lib/auth/local-session';
import {
  buildNativeSessionCookieOptions,
  decodeSignedNativeSession,
  encodeSignedNativeSession,
  hashNativePasswordScrypt,
  NATIVE_SESSION_COOKIE_NAME,
  verifyNativePasswordScrypt,
} from '@/lib/auth/native-session';
import {
  invalidateListingCaches,
  updateStorefrontCacheTags,
} from '@/lib/cache';
import { HANOI_DISTRICTS } from '@/lib/constants/hanoi';
import {
  buildUserPhoneAad,
  decryptUserPhone,
  encryptSensitiveText,
  hmacSha256Hex,
  maskVietnamPhone,
  normalizeVietnamPhone,
  verifyHmacSha256,
} from '@/lib/crypto';
import {
  buildEduOtpEmailHtml,
  buildPasswordResetOtpEmailHtml,
  sendTransactionalEmail,
} from '@/lib/email';
import { getEnv, isLocalDemoAuthEnabled } from '@/lib/env';
import { consumeRateLimit } from '@/lib/rate-limit';
import { deleteSupabaseAuthUserIfConfigured } from '@/lib/supabase/admin';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { recordTelemetryEvent } from '@/lib/telemetry';
import { isValidVietnameseEduEmail } from '@/lib/utils';
import {
  grantEduVerifiedBonusInTx,
  refundAppointmentStakeIfAnyInTx,
} from '@/modules/camcoin';
import {
  markEntityMediaPendingDeleteInTx,
  markMediaAssetsPendingDeleteForUser,
  verifyAndAttachMediaAssetsInTx,
} from '@/modules/media';
import { enqueueOutboxEvent, OUTBOX_TOPICS } from '@/lib/outbox';
import { grantEduVerifiedMannerTempInTx } from '@/modules/trust';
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
        aad: buildUserPhoneAad(identity.id),
      });
    } catch (err) {
      return actionErr(
        'VALIDATION_ERROR',
        err instanceof Error ? err.message : 'Số điện thoại không hợp lệ'
      );
    }
  }

  // Chặn tài khoản đã xóa vĩnh viễn (chống hồi sinh deletedAt !== null) hoặc bị khóa vi phạm
  const existingIdentityRow = await database
    .select({
      id: users.id,
      isBanned: users.isBanned,
      deletedAt: users.deletedAt,
    })
    .from(users)
    .where(eq(users.id, identity.id))
    .limit(1);

  if (existingIdentityRow[0]?.deletedAt != null) {
    return actionErr(
      'FORBIDDEN',
      'Tài khoản này đã được xóa vĩnh viễn và không thể kích hoạt lại.'
    );
  }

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

  let initialSessionVersion = 1;
  try {
    const authRows = await database
      .select({
        sessionVersion: authAccounts.sessionVersion,
        deletedAt: authAccounts.deletedAt,
      })
      .from(authAccounts)
      .where(eq(authAccounts.id, identity.id))
      .limit(1);
    if (authRows[0]?.deletedAt != null) {
      return actionErr(
        'FORBIDDEN',
        'Tài khoản này đã được xóa vĩnh viễn và không thể kích hoạt lại.'
      );
    }
    if (authRows[0]) {
      initialSessionVersion = authRows[0].sessionVersion;
    }
  } catch {
    // Tương thích ngược cho DB legacy chưa chạy 0016
  }

  try {
    await database.execute(
      sql`INSERT INTO auth.users (id, email) VALUES (${identity.id}::uuid, ${identity.email}) ON CONFLICT (id) DO NOTHING`
    );
  } catch {
    // Bỏ qua trên Supabase Cloud vì auth.users đã có sẵn bản ghi của phiên đăng nhập
  }

  // Khóa INSERT-ONLY tuyệt đối: chặn tái gọi completeOnboarding để sửa ngày sinh (lách MINOR_16_17 -> ADULT_18_PLUS) hoặc đổi username sau khi đã lập hồ sơ
  const existingProfileRows = await database
    .select({ id: users.id, deletedAt: users.deletedAt })
    .from(users)
    .where(eq(users.id, identity.id))
    .limit(1);

  if (existingProfileRows[0]) {
    if (existingProfileRows[0].deletedAt !== null) {
      return actionErr(
        'FORBIDDEN',
        'Tài khoản này đã được xóa vĩnh viễn và không thể kích hoạt lại.'
      );
    }
    return actionErr(
      'CONFLICT',
      'Hồ sơ thành viên của bạn đã được thiết lập trước đó. Vui lòng cập nhật thông tin tại mục Hồ sơ.'
    );
  }

  const insertedUsers = await database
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
      sessionVersion: initialSessionVersion,
      consentVersion: '2026.1',
      privacyAcceptedAt: new Date(),
      termsAcceptedAt: new Date(),
    })
    .onConflictDoNothing({ target: users.id })
    .returning({ id: users.id });

  if (insertedUsers.length === 0) {
    return actionErr(
      'CONFLICT',
      'Hồ sơ tài khoản này đã tồn tại hoặc không thể khởi tạo lại.'
    );
  }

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

export const completeOnboardingForUser = completeOnboardingForIdentity;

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
        aad: buildUserPhoneAad(userId),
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
 * Xóa vĩnh viễn tài khoản & Ẩn danh PII toàn diện trên 26 bảng theo Luật BVDLCN 2025 (PDPL):
 * - Tuân thủ nghiêm ngặt thứ tự khóa dòng toàn cục: `meetup_appointments (ORDER BY id ASC)` -> `listings (ORDER BY id ASC)` -> `users (ORDER BY id ASC)`.
 * - Chặn tự xóa nếu là ADMIN hoạt động cuối cùng.
 * - Hủy lịch hẹn đang mở, hoàn cọc CamCoin cho đối tác, giải phóng `giveaway_claims` và mở khóa tin `0đ` của người bán khác về `ACTIVE`.
 * - Đóng `price_offers`, `wanted_requests`, `wanted_pitches`, `listing_bundles`, `listings` (0 giới hạn `.limit(100)`).
 * - Xóa vật lý 100% `notification_channels`, `edu_otps`, `favorites`, `listing_wishlists`.
 * - Chuyển 100% `media_assets` chưa xóa sang `PENDING_DELETE` + đẩy đủ sự kiện `MEDIA_STORAGE_PURGE`.
 * - Ẩn danh hóa nội dung tin nhắn chat cũ của người dùng và làm tươi tức thì cache Storefront Next.js 16.
 */
export async function eraseAccountPiiInDatabase(
  userId: string,
  database: AppDatabase = db
): Promise<{ deletedImageCount: number; authUserDeleted: boolean }> {
  const initialUserRows = await database
    .select({
      id: users.id,
      username: users.username,
      deletedAt: users.deletedAt,
    })
    .from(users)
    .where(and(eq(users.id, userId), isNull(users.deletedAt)))
    .limit(1);

  const initialUser = initialUserRows[0];
  if (!initialUser) {
    return { deletedImageCount: 0, authUserDeleted: false };
  }

  const existingTablesRows = extractQueryRows<{ table_name: string }>(
    await database.execute(sql`
      SELECT table_name
      FROM information_schema.tables
      WHERE table_schema = 'public'
    `)
  );
  const availableTables = new Set(existingTablesRows.map((r) => r.table_name));

  let oldUsername = initialUser.username;
  const listingSlugsToInvalidate = new Set<string>();
  const bundleSlugsToInvalidate = new Set<string>();
  const fileIdsToPurge: string[] = [];
  let queuedMediaPurgeCount = 0;
  let didEraseInTx = false;

  await database.transaction(async (tx) => {
    const now = new Date();

    const activeClaims = availableTables.has('giveaway_claims')
      ? await tx
          .select({
            id: giveawayClaims.id,
            listingId: giveawayClaims.listingId,
            status: giveawayClaims.status,
          })
          .from(giveawayClaims)
          .where(
            and(
              eq(giveawayClaims.claimerId, userId),
              inArray(giveawayClaims.status, [
                'HOLDING',
                'CONVERTED_TO_APPOINTMENT',
              ])
            )
          )
      : [];

    const favRows = availableTables.has('favorites')
      ? await tx
          .select({ listingId: favorites.listingId })
          .from(favorites)
          .where(eq(favorites.userId, userId))
      : [];

    // HIẾN PHÁP KHÓA DÒNG BƯỚC 1: meetup_appointments (ORDER BY id ASC)
    const activeAppts = await tx
      .select()
      .from(meetupAppointments)
      .where(
        and(
          inArray(meetupAppointments.status, [
            'PENDING_ACCEPT',
            'CONFIRMED_RESERVED',
          ]),
          or(
            eq(meetupAppointments.buyerId, userId),
            eq(meetupAppointments.sellerId, userId)
          )
        )
      )
      .orderBy(asc(meetupAppointments.id))
      .for('update');

    // HIẾN PHÁP KHÓA DÒNG BƯỚC 2: listings (ORDER BY id ASC) — không áp trần .limit(100)
    const relatedListingIds = Array.from(
      new Set([
        ...activeAppts.map((a) => a.listingId),
        ...activeClaims.map((c) => c.listingId),
        ...favRows.map((f) => f.listingId),
      ])
    );

    const lockedListings = await tx
      .select({
        id: listings.id,
        sellerId: listings.sellerId,
        slug: listings.slug,
        status: listings.status,
        isGiveaway: listings.isGiveaway,
        deletedAt: listings.deletedAt,
        images: listings.images,
      })
      .from(listings)
      .where(
        relatedListingIds.length > 0
          ? or(
              eq(listings.sellerId, userId),
              inArray(listings.id, relatedListingIds)
            )
          : eq(listings.sellerId, userId)
      )
      .orderBy(asc(listings.id))
      .for('update');

    // HIẾN PHÁP KHÓA DÒNG BƯỚC 3: users (ORDER BY id ASC)
    const userIdsToLock = Array.from(
      new Set([
        userId,
        ...activeAppts
          .filter(
            (a) =>
              a.status === 'CONFIRMED_RESERVED' && a.stakedCamcoinEach > 0
          )
          .flatMap((a) => [a.buyerId, a.sellerId]),
      ])
    ).sort();

    const lockedUsers = await tx
      .select({
        id: users.id,
        username: users.username,
        role: users.role,
        eduEmail: users.eduEmail,
        avatarFileId: users.avatarFileId,
        deletedAt: users.deletedAt,
      })
      .from(users)
      .where(inArray(users.id, userIdsToLock))
      .orderBy(asc(users.id))
      .for('update');

    const targetUser = lockedUsers.find((u) => u.id === userId);
    if (!targetUser || targetUser.deletedAt !== null) {
      return;
    }

    if (
      targetUser.role === 'ADMIN' &&
      (await isLastActiveAdminInTx(tx, userId))
    ) {
      throw new LastActiveAdminDeletionError();
    }

    didEraseInTx = true;
    oldUsername = targetUser.username;

    if (targetUser.avatarFileId) {
      fileIdsToPurge.push(targetUser.avatarFileId);
    }

    const ownListings = lockedListings.filter((l) => l.sellerId === userId);
    const ownListingIds = ownListings.map((l) => l.id);
    for (const item of ownListings) {
      listingSlugsToInvalidate.add(item.slug);
      for (const img of item.images) {
        if (img.fileId) {
          fileIdsToPurge.push(img.fileId);
        }
      }
    }

    if (
      targetUser.eduEmail &&
      targetUser.eduEmail.trim().length > 0 &&
      availableTables.has('edu_verification_tombstones')
    ) {
      await tx
        .insert(eduVerificationTombstones)
        .values({
          emailHmacSha256: computeEduEmailTombstoneHash(targetUser.eduEmail),
          erasedAt: now,
        })
        .onConflictDoNothing({
          target: eduVerificationTombstones.emailHmacSha256,
        });
    }

    // 1. Hoàn trả cọc CamCoin cho lịch hẹn đang giữ & hủy an toàn mọi lịch hẹn đang mở
    if (
      availableTables.has('camcoin_ledger_entries') &&
      activeAppts.length > 0
    ) {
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

    if (activeAppts.length > 0) {
      await tx
        .update(meetupAppointments)
        .set({
          status: 'CANCELLED_EARLY',
          meetupLocationNote: null,
          updatedAt: now,
        })
        .where(
          inArray(
            meetupAppointments.id,
            activeAppts.map((a) => a.id)
          )
        );
    }

    // 2. Giải phóng giveaway_claims (HOLDING / CONVERTED_TO_APPOINTMENT) & mở khóa tin 0đ / RESERVED của người khác về ACTIVE
    if (availableTables.has('giveaway_claims')) {
      await tx
        .update(giveawayClaims)
        .set({
          status: 'CANCELLED',
          releasedAt: now,
        })
        .where(
          and(
            inArray(giveawayClaims.status, [
              'HOLDING',
              'CONVERTED_TO_APPOINTMENT',
            ]),
            ownListingIds.length > 0
              ? or(
                  eq(giveawayClaims.claimerId, userId),
                  inArray(giveawayClaims.listingId, ownListingIds)
                )
              : eq(giveawayClaims.claimerId, userId)
          )
        );
    }

    const candidateUnlockListingIds = Array.from(
      new Set([
        ...activeAppts
          .filter(
            (a) =>
              a.status === 'CONFIRMED_RESERVED' &&
              a.buyerId === userId &&
              a.sellerId !== userId
          )
          .map((a) => a.listingId),
        ...activeClaims.map((c) => c.listingId),
      ])
    );

    for (const candidateId of candidateUnlockListingIds) {
      const lockedListing = lockedListings.find((l) => l.id === candidateId);
      if (
        !lockedListing ||
        lockedListing.sellerId === userId ||
        lockedListing.status !== 'RESERVED' ||
        lockedListing.deletedAt !== null
      ) {
        continue;
      }

      const remainingConfirmed = await tx
        .select({ id: meetupAppointments.id })
        .from(meetupAppointments)
        .where(
          and(
            eq(meetupAppointments.listingId, candidateId),
            eq(meetupAppointments.status, 'CONFIRMED_RESERVED')
          )
        )
        .limit(1);

      const remainingHolds = availableTables.has('giveaway_claims')
        ? await tx
            .select({ id: giveawayClaims.id })
            .from(giveawayClaims)
            .where(
              and(
                eq(giveawayClaims.listingId, candidateId),
                eq(giveawayClaims.status, 'HOLDING'),
                gt(giveawayClaims.expiresAt, now)
              )
            )
            .limit(1)
        : [];

      if (remainingConfirmed.length === 0 && remainingHolds.length === 0) {
        await tx
          .update(listings)
          .set({
            status: 'ACTIVE',
            updatedAt: now,
          })
          .where(eq(listings.id, candidateId));
        listingSlugsToInvalidate.add(lockedListing.slug);
      }
    }

    // 3. Chuyển toàn bộ price_offers đang mở (PENDING / ACCEPTED / AUTO_ACCEPTED) sang EXPIRED
    if (availableTables.has('price_offers')) {
      await tx
        .update(priceOffers)
        .set({
          status: 'EXPIRED',
          respondedAt: now,
        })
        .where(
          and(
            inArray(priceOffers.status, [
              'PENDING',
              'ACCEPTED',
              'AUTO_ACCEPTED',
            ]),
            ownListingIds.length > 0
              ? or(
                  eq(priceOffers.buyerId, userId),
                  eq(priceOffers.sellerId, userId),
                  inArray(priceOffers.listingId, ownListingIds)
                )
              : or(
                  eq(priceOffers.buyerId, userId),
                  eq(priceOffers.sellerId, userId)
                )
          )
        );
    }

    // 4. Đóng & ẩn danh mô tả tự do wanted_requests của userId; xóa wanted_pitches liên quan
    if (availableTables.has('wanted_requests')) {
      const closedWantedRows = await tx
        .update(wantedRequests)
        .set({
          status: 'CLOSED',
          title: '[Yêu cầu cần mua đã đóng]',
          normalizedQuery: '',
          note: null,
          updatedAt: now,
        })
        .where(eq(wantedRequests.buyerId, userId))
        .returning({ id: wantedRequests.id });

      if (availableTables.has('wanted_pitches')) {
        const closedWantedIds = closedWantedRows.map((w) => w.id);
        await tx
          .delete(wantedPitches)
          .where(
            closedWantedIds.length > 0
              ? or(
                  eq(wantedPitches.sellerId, userId),
                  and(
                    inArray(wantedPitches.wantedRequestId, closedWantedIds),
                    eq(wantedPitches.status, 'SENT')
                  )
                )
              : eq(wantedPitches.sellerId, userId)
          );
      }
    } else if (availableTables.has('wanted_pitches')) {
      await tx
        .delete(wantedPitches)
        .where(eq(wantedPitches.sellerId, userId));
    }

    // 5. XÓA VẬT LÝ (DELETE) 100% bản ghi trong 4 bảng: notification_channels, edu_otps, favorites, listing_wishlists
    if (availableTables.has('notification_channels')) {
      await tx
        .delete(notificationChannels)
        .where(eq(notificationChannels.userId, userId));
    }

    await tx.delete(eduOtps).where(eq(eduOtps.userId, userId));

    if (availableTables.has('favorites') && favRows.length > 0) {
      await tx.delete(favorites).where(eq(favorites.userId, userId));
      const favListingIds = Array.from(
        new Set(favRows.map((f) => f.listingId))
      );
      await tx
        .update(listings)
        .set({
          favoritesCount: sql`GREATEST(0, ${listings.favoritesCount} - 1)`,
        })
        .where(inArray(listings.id, favListingIds));
    }

    if (availableTables.has('listing_wishlists')) {
      await tx
        .delete(listingWishlists)
        .where(eq(listingWishlists.userId, userId));
    }

    // 6. Đóng 100% listing_bundles & gỡ 100% listings thuộc userId (0 giới hạn .limit(100))
    if (availableTables.has('listing_bundles')) {
      const closedBundles = await tx
        .update(listingBundles)
        .set({
          status: 'CLOSED',
          bundleDiscountNote: null,
          updatedAt: now,
        })
        .where(eq(listingBundles.sellerId, userId))
        .returning({ slug: listingBundles.slug });
      for (const b of closedBundles) {
        bundleSlugsToInvalidate.add(b.slug);
      }
    }

    if (ownListingIds.length > 0) {
      await tx
        .update(listings)
        .set({
          status: 'REMOVED',
          images: [],
          meetupNote: null,
          deletedAt: now,
          updatedAt: now,
        })
        .where(eq(listings.sellerId, userId));
    }

    // 7. Chuyển 100% media_assets (chưa DELETED) sang PENDING_DELETE & đẩy đủ sự kiện MEDIA_STORAGE_PURGE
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
            ne(mediaAssets.status, 'DELETED')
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

    // 8. Ẩn danh hóa nội dung tin nhắn cũ do userId đã gửi trong messages & preview hội thoại
    if (availableTables.has('messages')) {
      await tx
        .update(messages)
        .set({
          content:
            '[Tin nhắn đã được ẩn danh theo yêu cầu xóa dữ liệu cá nhân]',
          metadata: null,
        })
        .where(eq(messages.senderId, userId));
    }

    if (availableTables.has('conversations')) {
      await tx
        .update(conversations)
        .set({
          lastMessagePreview:
            '[Tin nhắn đã được ẩn danh theo yêu cầu xóa dữ liệu cá nhân]',
        })
        .where(eq(conversations.lastMessageSenderId, userId));
    }

    // 9. Ẩn danh hóa dòng public.users & xóa vật lý auth.users cục bộ
    const shortToken = userId.replace(/-/g, '').slice(0, 12);
    await tx
      .update(users)
      .set({
        username: `deleted_${shortToken}`,
        email: `deleted_${shortToken}@anonymized.campass.local`,
        eduEmail: null,
        fullName: 'Thành viên đã xóa tài khoản',
        dateOfBirth: '1970-01-01',
        avatarUrl: null,
        avatarFileId: null,
        phoneEncrypted: null,
        bankBin: null,
        bankAccountEncrypted: null,
        bankAccountHolderName: null,
        primaryLandmarkId: null,
        isEduVerified: false,
        sessionVersion: sql`${users.sessionVersion} + 1`,
        termsAcceptedAt: null,
        deletedAt: now,
        updatedAt: now,
      })
      .where(eq(users.id, userId));

    if (availableTables.has('auth_accounts')) {
      await tx.delete(authAccounts).where(eq(authAccounts.id, userId));
    }

    await tx.execute(
      sql`DELETE FROM auth.users WHERE id = ${userId}::uuid`
    );
  });

  if (!didEraseInTx) {
    return { deletedImageCount: 0, authUserDeleted: false };
  }

  // Ngoài Transaction: Xóa vật lý tài khoản trên Supabase Auth Cloud & làm tươi tức thì cache Storefront Next.js 16
  // Mọi ảnh cũ (tracked media_assets lẫn legacyFileIds) đã được chuyển `PENDING_DELETE` + đẩy `MEDIA_STORAGE_PURGE` vào Outbox.
  const authErase = await deleteSupabaseAuthUserIfConfigured(userId);

  invalidateListingCaches();
  updateStorefrontCacheTags({
    home: true,
    profileUsername: oldUsername,
  });
  for (const listingSlug of listingSlugsToInvalidate) {
    updateStorefrontCacheTags({ listingSlug });
  }
  for (const bundleSlug of bundleSlugsToInvalidate) {
    updateStorefrontCacheTags({ bundleSlug });
  }

  recordTelemetryEvent('auth.account_deleted');

  return {
    deletedImageCount: queuedMediaPurgeCount,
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
    mode: 'console' | 'brevo_live' | 'resend_live';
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

      // 5. Ghi nhận đồng bộ trong CÙNG 1 transaction: xác thực .edu.vn (+25 trustScore)
      //    + thưởng nhiệt độ uy tín (+1.5°C vào user_trust_events) + thưởng +150 CamCoin (camcoin_ledger_entries).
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

      const newlyVerified = updatedUsers.length > 0;
      if (newlyVerified) {
        await grantEduVerifiedMannerTempInTx(tx, userId, now);
        const bonusRes = await grantEduVerifiedBonusInTx(tx, userId, now);
        if (!bonusRes.ok) {
          throw new Error(
            `EDU_VERIFIED_CAMCOIN_BONUS_FAILED: ${bonusRes.message}`
          );
        }
      }

      return {
        ok: true,
        eduEmail: record.eduEmail,
        newlyVerified,
      };
    }
  );

  if (!txOutcome.ok) {
    return txOutcome.result;
  }

  if (txOutcome.newlyVerified) {
    recordTelemetryEvent('auth.edu_verified');
  }

  return actionOk({ eduEmail: txOutcome.eduEmail });
}

export const signInLocalDemoSchema = z.object({
  demoKey: z.enum(['minhHust', 'linhFpt', 'namMinor17', 'adminHanoi']),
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
      'Chế độ đăng nhập thử nghiệm cục bộ chỉ hoạt động trên môi trường phát triển cục bộ (development + pglite).'
    );
  }

  const parsed = signInLocalDemoSchema.safeParse(params);
  if (!parsed.success) {
    return actionErr('VALIDATION_ERROR', 'Tài khoản thử nghiệm không hợp lệ.');
  }

  const target = DEMO_USERS[parsed.data.demoKey];
  const existingDemo = await database
    .select({
      isBanned: users.isBanned,
      deletedAt: users.deletedAt,
    })
    .from(users)
    .where(eq(users.id, target.id))
    .limit(1);

  if (existingDemo[0]?.deletedAt != null) {
    return actionErr(
      'FORBIDDEN',
      'Tài khoản này đã được xóa vĩnh viễn và không thể kích hoạt lại.'
    );
  }
  if (existingDemo[0]?.isBanned) {
    return actionErr(
      'FORBIDDEN',
      'Tài khoản này đã bị khóa do vi phạm quy tắc cộng đồng.'
    );
  }

  const cookieStore = await cookies();
  // Dọn cookie phiên Native PG cũ để tránh xung đột ưu tiên phiên
  cookieStore.delete(NATIVE_SESSION_COOKIE_NAME);

  const token = encodeSignedLocalSession({
    userId: target.id,
    email: target.email,
    issuedAt: Date.now(),
  });
  cookieStore.set(
    LOCAL_DEMO_COOKIE_NAME,
    token,
    buildLocalSessionCookieOptions(false)
  );
  return actionOk({ redirectTo: '/' });
}

export async function signOutCurrentSession(): Promise<
  ActionResult<{ signedOut: true }>
> {
  const cookieStore = await cookies();
  const rawNativeCookie = cookieStore.get(NATIVE_SESSION_COOKIE_NAME)?.value;
  if (rawNativeCookie) {
    const parsedNative = decodeSignedNativeSession(rawNativeCookie);
    if (parsedNative) {
      // Tăng session_version phía DB ngay khi đăng xuất để vô hiệu hóa cookie bị đánh cắp trước đó
      await revokeAllUserSessionsInDatabase(parsedNative.userId, db, {
        clearCurrentCookie: false,
      }).catch(() => undefined);
    }
  }

  cookieStore.delete(NATIVE_SESSION_COOKIE_NAME);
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

export async function getOwnMaskedPhoneSummaryForUser(
  userId: string,
  database: AppDatabase = db
): Promise<{ maskedPhone: string | null; hasPhoneOnFile: boolean }> {
  if (database === db) {
    await ensureDatabaseReady();
  }

  const rows = await database
    .select({ phoneEncrypted: users.phoneEncrypted })
    .from(users)
    .where(and(eq(users.id, userId), isNull(users.deletedAt)))
    .limit(1);

  const phoneEncrypted = rows[0]?.phoneEncrypted ?? null;
  if (!phoneEncrypted || phoneEncrypted.trim().length === 0) {
    return { maskedPhone: null, hasPhoneOnFile: false };
  }

  let maskedPhone: string | null = '***';
  try {
    const plain = decryptUserPhone(userId, phoneEncrypted);
    maskedPhone = maskVietnamPhone(plain);
  } catch {
    maskedPhone = '***';
  }

  return {
    maskedPhone,
    hasPhoneOnFile: true,
  };
}

export const requestPasswordResetSchema = z.object({
  email: z
    .string()
    .trim()
    .toLowerCase()
    .email('Vui lòng nhập địa chỉ email hợp lệ.')
    .max(254, 'Email tối đa 254 ký tự.'),
  turnstileToken: z.string().max(4096).optional(),
});

export type RequestPasswordResetInput = z.input<
  typeof requestPasswordResetSchema
>;

const NATIVE_PWD_RESET_OTP_TTL_SECONDS = 15 * 60;

function buildNativePwdResetOtpStorageKey(params: {
  accountId: string;
  sessionVersion: number;
  otpCode: string;
}): string {
  const digest = hmacSha256Hex(
    `${params.accountId}:${params.sessionVersion}:${params.otpCode}`,
    'native_pwd_reset_otp_v1'
  );
  return `pwd_reset:otp:${digest.slice(0, 48)}`;
}

export async function requestPasswordResetForEmail(
  rawInput: RequestPasswordResetInput,
  database: AppDatabase = db,
  options?: { now?: Date }
): Promise<ActionResult<{ message: string }>> {
  const parsed = requestPasswordResetSchema.safeParse(rawInput);
  if (!parsed.success) {
    return actionErr(
      'VALIDATION_ERROR',
      parsed.error.issues[0]?.message ?? 'Email không hợp lệ.'
    );
  }

  if (database === db) {
    await ensureDatabaseReady();
  }

  const normalizedEmail = parsed.data.email;
  const now = options?.now ?? new Date();
  const emailHash = hmacSha256Hex(normalizedEmail, 'pwd_reset_rl').slice(0, 24);
  const perEmailRl = await consumeRateLimit({
    key: `auth:pwd_reset_email:${emailHash}`,
    limit: 3,
    windowSeconds: 3600,
    database,
    now,
  });
  if (!perEmailRl.allowed) {
    return actionErr(
      'RATE_LIMITED',
      'Email này đã yêu cầu đặt lại mật khẩu quá nhiều lần trong 1 giờ. Vui lòng thử lại sau.'
    );
  }

  const env = getEnv();
  const genericMessage =
    'Nếu email này đã đăng ký trên CamPass, chúng tôi đã gửi mã xác nhận (6 chữ số, hiệu lực 15 phút) hoặc liên kết đặt lại mật khẩu tới hộp thư của bạn.';

  // Luồng 1: Tài khoản mật khẩu nội bộ PostgreSQL (`auth_accounts`) -> OTP 6 số lưu trên `rate_limits` TTL 15 phút (0 bảng mới)
  const nativeRows = await database
    .select({
      id: authAccounts.id,
      loginEmail: authAccounts.loginEmail,
      sessionVersion: authAccounts.sessionVersion,
      deletedAt: authAccounts.deletedAt,
    })
    .from(authAccounts)
    .where(eq(authAccounts.loginEmail, normalizedEmail))
    .limit(1);

  const nativeAccount = nativeRows[0];
  if (nativeAccount && nativeAccount.deletedAt === null) {
    const profileRows = await database
      .select({ isBanned: users.isBanned, deletedAt: users.deletedAt })
      .from(users)
      .where(eq(users.id, nativeAccount.id))
      .limit(1);
    const profile = profileRows[0];

    if (!profile || (!profile.isBanned && profile.deletedAt === null)) {
      const otpCode = String(crypto.randomInt(100_000, 1_000_000));
      const storageKey = buildNativePwdResetOtpStorageKey({
        accountId: nativeAccount.id,
        sessionVersion: nativeAccount.sessionVersion,
        otpCode,
      });
      const expiresAtIso = new Date(
        now.getTime() + NATIVE_PWD_RESET_OTP_TTL_SECONDS * 1000
      ).toISOString();

      await database.execute(sql`
        INSERT INTO public.rate_limits (key, count, reset_at)
        VALUES (${storageKey}, 1, ${expiresAtIso}::timestamptz)
        ON CONFLICT (key) DO UPDATE
        SET count = 1, reset_at = ${expiresAtIso}::timestamptz
      `);

      try {
        await sendTransactionalEmail(
          {
            to: normalizedEmail,
            subject: '[CamPass] Mã xác nhận đặt lại mật khẩu (hiệu lực 15 phút)',
            html: buildPasswordResetOtpEmailHtml({
              email: normalizedEmail,
              otpCode,
            }),
            tag: 'PASSWORD_RESET',
          },
          { database }
        );
      } catch {
        // Không tiết lộ trạng thái tồn tại email hay lỗi hộp thư ra phía client
      }
    }
  } else if (!env.NEXT_PUBLIC_SUPABASE_URL.includes('campass-demo.supabase.co')) {
    try {
      const supabase = await createSupabaseServerClient();
      await supabase.auth.resetPasswordForEmail(normalizedEmail, {
        redirectTo: `${env.NEXT_PUBLIC_APP_URL}/auth/callback?next=/dashboard/profile`,
      });
    } catch {
      // Không tiết lộ trạng thái tồn tại email (chống user enumeration)
    }
  }

  return actionOk({ message: genericMessage });
}

export const confirmNativePasswordResetSchema = z.object({
  email: z
    .string()
    .trim()
    .toLowerCase()
    .email('Vui lòng nhập địa chỉ email hợp lệ.')
    .max(254, 'Email tối đa 254 ký tự.'),
  otpCode: z
    .string()
    .trim()
    .regex(/^\d{6}$/, 'Mã xác nhận phải gồm đúng 6 chữ số.'),
  newPassword: z
    .string()
    .min(8, 'Mật khẩu mới cần tối thiểu 8 ký tự.')
    .max(128, 'Mật khẩu mới tối đa 128 ký tự.'),
  turnstileToken: z.string().max(4096).optional(),
});

export type ConfirmNativePasswordResetInput = z.input<
  typeof confirmNativePasswordResetSchema
>;

export async function confirmNativePasswordResetInDatabase(
  rawInput: ConfirmNativePasswordResetInput,
  database: AppDatabase = db,
  options?: { now?: Date }
): Promise<ActionResult<{ reset: true; nextSessionVersion: number }>> {
  const parsed = confirmNativePasswordResetSchema.safeParse(rawInput);
  if (!parsed.success) {
    return actionErr(
      'VALIDATION_ERROR',
      parsed.error.issues[0]?.message ?? 'Thông tin đặt lại mật khẩu chưa hợp lệ.'
    );
  }

  if (database === db) {
    await ensureDatabaseReady();
  }

  const normalizedEmail = parsed.data.email;
  const now = options?.now ?? new Date();
  const emailHash = hmacSha256Hex(normalizedEmail, 'pwd_reset_verify_rl').slice(
    0,
    24
  );

  const verifyRl = await consumeRateLimit({
    key: `auth:pwd_reset_verify:${emailHash}`,
    limit: 5,
    windowSeconds: 900,
    database,
    now,
  });
  if (!verifyRl.allowed) {
    return actionErr(
      'RATE_LIMITED',
      'Bạn đã nhập sai mã xác nhận quá nhiều lần. Vui lòng chờ 15 phút rồi thử lại.'
    );
  }

  const accountRows = await database
    .select({
      id: authAccounts.id,
      sessionVersion: authAccounts.sessionVersion,
      deletedAt: authAccounts.deletedAt,
    })
    .from(authAccounts)
    .where(eq(authAccounts.loginEmail, normalizedEmail))
    .limit(1);

  const account = accountRows[0];
  if (!account || account.deletedAt !== null) {
    await getDummyScryptHash();
    return actionErr(
      'UNAUTHORIZED',
      'Mã xác nhận không đúng hoặc đã hết hạn.'
    );
  }

  const profileRows = await database
    .select({
      id: users.id,
      isBanned: users.isBanned,
      deletedAt: users.deletedAt,
      sessionVersion: users.sessionVersion,
    })
    .from(users)
    .where(eq(users.id, account.id))
    .limit(1);
  const profile = profileRows[0];
  if (profile?.isBanned || profile?.deletedAt != null) {
    return actionErr(
      'FORBIDDEN',
      'Tài khoản này hiện không thể khôi phục mật khẩu.'
    );
  }

  const expectedKey = buildNativePwdResetOtpStorageKey({
    accountId: account.id,
    sessionVersion: account.sessionVersion,
    otpCode: parsed.data.otpCode,
  });
  const nowIso = now.toISOString();
  const nextPasswordHash = await hashNativePasswordScrypt(
    parsed.data.newPassword
  );

  return database.transaction(async (tx) => {
    // Tiêu thụ 1 lần duy nhất OTP đặt lại mật khẩu nguyên tử trên rate_limits
    const consumed = await tx.execute(sql`
      DELETE FROM public.rate_limits
      WHERE key = ${expectedKey}
        AND reset_at > ${nowIso}::timestamptz
      RETURNING key
    `);
    const consumedRows = extractQueryRows<{ key: string }>(consumed);
    if (consumedRows.length === 0) {
      return actionErr(
        'UNAUTHORIZED',
        'Mã xác nhận không đúng hoặc đã hết hạn.'
      );
    }

    const nextSessionVersion =
      Math.max(account.sessionVersion, profile?.sessionVersion ?? 1) + 1;

    await tx
      .update(authAccounts)
      .set({
        passwordHash: nextPasswordHash,
        sessionVersion: nextSessionVersion,
        updatedAt: now,
      })
      .where(eq(authAccounts.id, account.id));

    if (profile) {
      await tx
        .update(users)
        .set({
          sessionVersion: nextSessionVersion,
          updatedAt: now,
        })
        .where(eq(users.id, account.id));
    }

    recordTelemetryEvent('auth.native_password_reset');
    return actionOk({ reset: true, nextSessionVersion });
  });
}

export const changeNativePasswordSchema = z.object({
  currentPassword: z
    .string()
    .min(1, 'Vui lòng nhập mật khẩu hiện tại.')
    .max(128, 'Mật khẩu tối đa 128 ký tự.'),
  newPassword: z
    .string()
    .min(8, 'Mật khẩu mới cần tối thiểu 8 ký tự.')
    .max(128, 'Mật khẩu mới tối đa 128 ký tự.'),
});

export type ChangeNativePasswordInput = z.input<
  typeof changeNativePasswordSchema
>;

export async function hasNativePasswordAccountForUser(
  userId: string,
  database: AppDatabase = db
): Promise<boolean> {
  if (database === db) {
    await ensureDatabaseReady();
  }
  const rows = await database
    .select({ id: authAccounts.id })
    .from(authAccounts)
    .where(and(eq(authAccounts.id, userId), isNull(authAccounts.deletedAt)))
    .limit(1);
  return rows.length > 0;
}

export async function changeNativePasswordInDatabase(
  userId: string,
  rawInput: ChangeNativePasswordInput,
  database: AppDatabase = db,
  options?: { setSessionCookie?: boolean; now?: Date }
): Promise<ActionResult<{ changed: true; nextSessionVersion: number }>> {
  const parsed = changeNativePasswordSchema.safeParse(rawInput);
  if (!parsed.success) {
    return actionErr(
      'VALIDATION_ERROR',
      parsed.error.issues[0]?.message ?? 'Thông tin đổi mật khẩu chưa hợp lệ.'
    );
  }

  if (parsed.data.currentPassword === parsed.data.newPassword) {
    return actionErr(
      'VALIDATION_ERROR',
      'Mật khẩu mới phải khác với mật khẩu hiện tại.'
    );
  }

  if (database === db) {
    await ensureDatabaseReady();
  }

  const now = options?.now ?? new Date();
  const accountRows = await database
    .select({
      id: authAccounts.id,
      loginEmail: authAccounts.loginEmail,
      passwordHash: authAccounts.passwordHash,
      sessionVersion: authAccounts.sessionVersion,
      deletedAt: authAccounts.deletedAt,
    })
    .from(authAccounts)
    .where(eq(authAccounts.id, userId))
    .limit(1);

  const account = accountRows[0];
  if (!account || account.deletedAt !== null) {
    return actionErr(
      'CONFLICT',
      'Tài khoản này đăng nhập bằng Google OAuth và không sử dụng mật khẩu nội bộ.'
    );
  }

  const validCurrent = await verifyNativePasswordScrypt(
    parsed.data.currentPassword,
    account.passwordHash
  );
  if (!validCurrent) {
    return actionErr('UNAUTHORIZED', 'Mật khẩu hiện tại không chính xác.');
  }

  const nextPasswordHash = await hashNativePasswordScrypt(
    parsed.data.newPassword
  );

  const txResult = await database.transaction(async (tx) => {
    const userRows = await tx
      .select({
        id: users.id,
        sessionVersion: users.sessionVersion,
        isBanned: users.isBanned,
        deletedAt: users.deletedAt,
      })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1)
      .for('update');

    const userRow = userRows[0];
    if (userRow?.isBanned || userRow?.deletedAt != null) {
      return actionErr(
        'FORBIDDEN',
        'Tài khoản hiện đang bị hạn chế nên không thể đổi mật khẩu.'
      );
    }

    const nextSessionVersion =
      Math.max(account.sessionVersion, userRow?.sessionVersion ?? 1) + 1;

    await tx
      .update(authAccounts)
      .set({
        passwordHash: nextPasswordHash,
        sessionVersion: nextSessionVersion,
        updatedAt: now,
      })
      .where(eq(authAccounts.id, userId));

    if (userRow) {
      await tx
        .update(users)
        .set({
          sessionVersion: nextSessionVersion,
          updatedAt: now,
        })
        .where(eq(users.id, userId));
    }

    return actionOk({ changed: true as const, nextSessionVersion });
  });

  if (!txResult.ok) {
    return txResult;
  }

  if (options?.setSessionCookie !== false) {
    const freshToken = encodeSignedNativeSession({
      userId: account.id,
      email: account.loginEmail,
      sessionVersion: txResult.data.nextSessionVersion,
      nowMs: now.getTime(),
    });
    const cookieStore = await cookies();
    cookieStore.delete(LOCAL_DEMO_COOKIE_NAME);
    cookieStore.set(
      NATIVE_SESSION_COOKIE_NAME,
      freshToken,
      buildNativeSessionCookieOptions(process.env.NODE_ENV === 'production')
    );
  }

  recordTelemetryEvent('auth.native_password_changed');
  return txResult;
}

export async function getUserAuthCallbackStatus(
  userId: string,
  database: AppDatabase = db
): Promise<{
  id: string;
  deletedAt: Date | null;
  isBanned: boolean;
} | null> {
  if (database === db) {
    await ensureDatabaseReady();
  }

  const rows = await database
    .select({
      id: users.id,
      deletedAt: users.deletedAt,
      isBanned: users.isBanned,
    })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);

  return rows[0] ?? null;
}

// =============================================================================
// STAGE 4: 100% SELF-HOSTED POSTGRESQL 16 AUTHENTICATION (< 0.1ms HMAC + scrypt)
// 0% Hard-Bounce: Tuyệt đối KHÔNG gửi email tự động khi đăng ký tài khoản mới
// =============================================================================

export const nativeAuthCredentialsSchema = z.object({
  email: z
    .string()
    .trim()
    .toLowerCase()
    .email('Vui lòng nhập địa chỉ email hợp lệ.')
    .max(254, 'Email tối đa 254 ký tự.'),
  password: z
    .string()
    .min(8, 'Mật khẩu cần tối thiểu 8 ký tự.')
    .max(128, 'Mật khẩu tối đa 128 ký tự.'),
  turnstileToken: z.string().max(4096).optional(),
});

export type NativeAuthCredentialsInput = z.input<
  typeof nativeAuthCredentialsSchema
>;

let cachedDummyPasswordHashPromise: Promise<string> | null = null;
function getDummyScryptHash(): Promise<string> {
  if (!cachedDummyPasswordHashPromise) {
    cachedDummyPasswordHashPromise = hashNativePasswordScrypt(
      'campass_constant_time_dummy_secret_v1'
    );
  }
  return cachedDummyPasswordHashPromise;
}

export async function registerNativeAccountInDatabase(
  rawInput: NativeAuthCredentialsInput,
  database: AppDatabase = db,
  options?: { setSessionCookie?: boolean; now?: Date }
): Promise<
  ActionResult<{
    userId: string;
    email: string;
    sessionVersion: number;
    sessionToken: string;
    redirectTo: '/onboarding';
  }>
> {
  const parsed = nativeAuthCredentialsSchema.safeParse(rawInput);
  if (!parsed.success) {
    return actionErr(
      'VALIDATION_ERROR',
      parsed.error.issues[0]?.message ?? 'Thông tin đăng ký chưa hợp lệ.'
    );
  }

  if (database === db) {
    await ensureDatabaseReady();
  }

  const normalizedEmail = parsed.data.email;
  const now = options?.now ?? new Date();

  // HIGH-05: Tách riêng bucket rate-limit đăng ký khỏi đăng nhập (chống Cross-Action Lockout DoS)
  const emailRlKey = `auth:register_email:${hmacSha256Hex(normalizedEmail, 'register_email_rl').slice(0, 24)}`;
  const emailRl = await consumeRateLimit({
    key: emailRlKey,
    limit: 10,
    windowSeconds: 900,
    database,
    now,
  });
  if (!emailRl.allowed) {
    return actionErr(
      'RATE_LIMITED',
      'Địa chỉ email này đang có quá nhiều lượt thử đăng ký liên tiếp. Vui lòng chờ 15 phút rồi thử lại.'
    );
  }

  const [existingAuth, existingProfile] = await Promise.all([
    database
      .select({ id: authAccounts.id, deletedAt: authAccounts.deletedAt })
      .from(authAccounts)
      .where(eq(authAccounts.loginEmail, normalizedEmail))
      .limit(1),
    database
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, normalizedEmail))
      .limit(1),
  ]);

  // Chạy scrypt đồng đều kể cả khi email đã tồn tại để ngăn Timing-based User Enumeration
  const passwordHash = await hashNativePasswordScrypt(parsed.data.password);

  if (existingAuth.length > 0 || existingProfile.length > 0) {
    return actionErr(
      'CONFLICT',
      'Không thể hoàn tất đăng ký với thông tin này. Nếu bạn đã có tài khoản, vui lòng đăng nhập hoặc sử dụng Quên mật khẩu.'
    );
  }

  const newUserId = crypto.randomUUID();

  try {
    await database.transaction(async (tx) => {
      await tx.insert(authAccounts).values({
        id: newUserId,
        loginEmail: normalizedEmail,
        passwordHash,
        sessionVersion: 1,
        lastLoginAt: now,
        createdAt: now,
        updatedAt: now,
      });

      await tx.execute(
        sql`INSERT INTO auth.users (id, email) VALUES (${newUserId}::uuid, ${normalizedEmail}) ON CONFLICT (id) DO NOTHING`
      );
    });
  } catch (err) {
    const pgCode =
      err && typeof err === 'object' && 'code' in err
        ? String((err as { code?: unknown }).code)
        : '';
    if (pgCode === '23505') {
      return actionErr(
        'CONFLICT',
        'Không thể hoàn tất đăng ký với thông tin này. Nếu bạn đã có tài khoản, vui lòng đăng nhập hoặc sử dụng Quên mật khẩu.'
      );
    }
    throw err;
  }

  const sessionToken = encodeSignedNativeSession({
    userId: newUserId,
    email: normalizedEmail,
    sessionVersion: 1,
    nowMs: now.getTime(),
  });

  if (options?.setSessionCookie !== false) {
    const cookieStore = await cookies();
    cookieStore.delete(LOCAL_DEMO_COOKIE_NAME);
    cookieStore.set(
      NATIVE_SESSION_COOKIE_NAME,
      sessionToken,
      buildNativeSessionCookieOptions(process.env.NODE_ENV === 'production')
    );
  }

  // 0% Hard-Bounce Policy: Tuyệt đối KHÔNG bắn email tự động tới địa chỉ mới đăng ký
  recordTelemetryEvent('auth.native_registered');

  return actionOk({
    userId: newUserId,
    email: normalizedEmail,
    sessionVersion: 1,
    sessionToken,
    redirectTo: '/onboarding',
  });
}

export async function signInNativeAccountInDatabase(
  rawInput: NativeAuthCredentialsInput,
  database: AppDatabase = db,
  options?: { setSessionCookie?: boolean; now?: Date }
): Promise<
  ActionResult<{
    userId: string;
    email: string;
    sessionVersion: number;
    sessionToken: string;
    redirectTo: '/' | '/onboarding';
  }>
> {
  const parsed = nativeAuthCredentialsSchema.safeParse(rawInput);
  if (!parsed.success) {
    return actionErr(
      'VALIDATION_ERROR',
      parsed.error.issues[0]?.message ?? 'Email hoặc mật khẩu chưa hợp lệ.'
    );
  }

  if (database === db) {
    await ensureDatabaseReady();
  }

  const normalizedEmail = parsed.data.email;
  const now = options?.now ?? new Date();

  // Chặn brute-force phân tán theo từng email mục tiêu (10 lần thử / 15 phút)
  const emailRlKey = `auth:signin_email:${hmacSha256Hex(normalizedEmail, 'signin_email_rl').slice(0, 24)}`;
  const emailRl = await consumeRateLimit({
    key: emailRlKey,
    limit: 10,
    windowSeconds: 900,
    database,
    now,
  });
  if (!emailRl.allowed) {
    return actionErr(
      'RATE_LIMITED',
      'Tài khoản này đang có quá nhiều lượt thử đăng nhập thất bại. Vui lòng chờ 15 phút rồi thử lại.'
    );
  }

  const authRows = await database
    .select()
    .from(authAccounts)
    .where(eq(authAccounts.loginEmail, normalizedEmail))
    .limit(1);

  const account = authRows[0];
  if (!account || account.deletedAt != null) {
    const dummyHash = await getDummyScryptHash();
    await verifyNativePasswordScrypt(parsed.data.password, dummyHash);
    return actionErr(
      'UNAUTHORIZED',
      'Email hoặc mật khẩu không chính xác.'
    );
  }

  const validPassword = await verifyNativePasswordScrypt(
    parsed.data.password,
    account.passwordHash
  );
  if (!validPassword) {
    return actionErr(
      'UNAUTHORIZED',
      'Email hoặc mật khẩu không chính xác.'
    );
  }

  const profileRows = await database
    .select({
      id: users.id,
      isBanned: users.isBanned,
      deletedAt: users.deletedAt,
      sessionVersion: users.sessionVersion,
    })
    .from(users)
    .where(eq(users.id, account.id))
    .limit(1);

  const profile = profileRows[0];
  if (profile?.deletedAt != null) {
    return actionErr(
      'FORBIDDEN',
      'Tài khoản này đã được xóa vĩnh viễn và không thể kích hoạt lại.'
    );
  }
  if (profile?.isBanned) {
    return actionErr(
      'FORBIDDEN',
      'Tài khoản này đã bị khóa do vi phạm quy tắc cộng đồng.'
    );
  }

  const effectiveSessionVersion = profile
    ? Math.max(account.sessionVersion, profile.sessionVersion)
    : account.sessionVersion;

  await database
    .update(authAccounts)
    .set({
      lastLoginAt: now,
      sessionVersion: effectiveSessionVersion,
      updatedAt: now,
    })
    .where(eq(authAccounts.id, account.id));

  const sessionToken = encodeSignedNativeSession({
    userId: account.id,
    email: account.loginEmail,
    sessionVersion: effectiveSessionVersion,
    nowMs: now.getTime(),
  });

  if (options?.setSessionCookie !== false) {
    const cookieStore = await cookies();
    cookieStore.delete(LOCAL_DEMO_COOKIE_NAME);
    cookieStore.set(
      NATIVE_SESSION_COOKIE_NAME,
      sessionToken,
      buildNativeSessionCookieOptions(process.env.NODE_ENV === 'production')
    );
  }

  recordTelemetryEvent('auth.native_logged_in');

  return actionOk({
    userId: account.id,
    email: account.loginEmail,
    sessionVersion: effectiveSessionVersion,
    sessionToken,
    redirectTo: profile ? '/' : '/onboarding',
  });
}

export async function revokeAllUserSessionsInDatabase(
  userId: string,
  database: AppDatabase = db,
  options?: { clearCurrentCookie?: boolean; now?: Date }
): Promise<ActionResult<{ nextSessionVersion: number }>> {
  if (database === db) {
    await ensureDatabaseReady();
  }
  const now = options?.now ?? new Date();

  const nextVersion = await database.transaction(async (tx) => {
    const updatedUsers = await tx
      .update(users)
      .set({
        sessionVersion: sql`${users.sessionVersion} + 1`,
        updatedAt: now,
      })
      .where(eq(users.id, userId))
      .returning({ sessionVersion: users.sessionVersion });

    const nextVer = updatedUsers[0]?.sessionVersion ?? 2;

    await tx
      .update(authAccounts)
      .set({
        sessionVersion: nextVer,
        updatedAt: now,
      })
      .where(eq(authAccounts.id, userId));

    return nextVer;
  });

  if (options?.clearCurrentCookie !== false) {
    const cookieStore = await cookies();
    cookieStore.delete(NATIVE_SESSION_COOKIE_NAME);
    cookieStore.delete(LOCAL_DEMO_COOKIE_NAME);
  }

  return actionOk({ nextSessionVersion: nextVersion });
}

// =============================================================================
// STAGE 14 & 15: DYNAMIC MULTI-CITY CATALOG & PDPL 2025 PERSONAL DATA EXPORT
// =============================================================================

export interface MultiCityExpansionItemDto {
  slug: string;
  name: string;
  isActive: boolean;
  districtCount: number;
  safeSpotCount: number;
}

export async function listMultiCityCatalogSummary(
  database: AppDatabase = db
): Promise<MultiCityExpansionItemDto[]> {
  if (database === db) {
    await ensureDatabaseReady();
  }

  const [cityRows, distAgg, spotAgg] = await Promise.all([
    database.select().from(cities).orderBy(asc(cities.sortOrder)),
    database
      .select({
        citySlug: cityDistricts.citySlug,
        cnt: sql<number>`count(*)::int`,
      })
      .from(cityDistricts)
      .groupBy(cityDistricts.citySlug),
    database
      .select({
        citySlug: citySafeSpots.citySlug,
        cnt: sql<number>`count(*)::int`,
      })
      .from(citySafeSpots)
      .groupBy(citySafeSpots.citySlug),
  ]);

  const distByCity = new Map(distAgg.map((d) => [d.citySlug, Number(d.cnt ?? 0)]));
  const spotByCity = new Map(spotAgg.map((s) => [s.citySlug, Number(s.cnt ?? 0)]));

  return cityRows.map((c) => ({
    slug: c.slug,
    name: c.name,
    isActive: c.isActive,
    districtCount: distByCity.get(c.slug) ?? 0,
    safeSpotCount: spotByCity.get(c.slug) ?? 0,
  }));
}

export interface PdplPersonalDataExportDto {
  schemaVersion: 'campass.pdpl.2025.v1';
  exportedAtIso: string;
  profile: {
    id: string;
    username: string;
    email: string;
    eduEmail: string | null;
    isEduVerified: boolean;
    fullName: string;
    dateOfBirth: string;
    phone: string | null;
    persona: string;
    hanoiDistrict: string;
    trustScore: number;
    mannerTempCelsius: string;
    camcoinBalance: number;
    camcoinStaked: number;
    consentVersion: string;
    privacyAcceptedAtIso: string | null;
    termsAcceptedAtIso: string | null;
    createdAtIso: string;
  };
  myListings: Array<{
    id: string;
    slug: string;
    title: string;
    priceVnd: number;
    isGiveaway: boolean;
    listingLane: string;
    passGeneration: number;
    status: string;
    createdAtIso: string;
  }>;
  myBundles: Array<{
    id: string;
    slug: string;
    title: string;
    status: string;
    moveOutDeadlineIso: string;
  }>;
  myAppointments: Array<{
    id: string;
    appointmentCode: string;
    role: 'BUYER' | 'SELLER';
    status: string;
    agreedReferencePriceVnd: number;
    meetupScheduledAtIso: string;
  }>;
  myCamcoinLedger: Array<{
    id: string;
    actionType: string;
    deltaAvailable: number;
    deltaStaked: number;
    balanceAfter: number;
    note: string;
    createdAtIso: string;
  }>;
  myReviewsAuthored: Array<{
    id: string;
    appointmentId: string;
    rating: number;
    isOnTime: boolean;
    comment: string;
    createdAtIso: string;
  }>;
}

/**
 * Tuân thủ Điều 9 Luật Bảo vệ Dữ liệu Cá nhân 2025 (Quyền truy cập & trích xuất dữ liệu cá nhân):
 * - Chỉ giải mã SĐT của CHÍNH người dùng bằng AAD `campass:users:<userId>:phone`.
 * - TUYỆT ĐỐI không xuất SĐT, email, mã PIN bàn giao hay bất kỳ PII nào của đối phương (Zero Counterparty PII).
 */
export async function exportUserPersonalDataJsonForUser(
  actorUserId: string,
  database: AppDatabase = db,
  now: Date = new Date()
): Promise<ActionResult<PdplPersonalDataExportDto>> {
  if (database === db) {
    await ensureDatabaseReady();
  }

  const userRows = await database
    .select()
    .from(users)
    .where(and(eq(users.id, actorUserId), isNull(users.deletedAt)))
    .limit(1);

  const u = userRows[0];
  if (!u || u.isBanned) {
    return actionErr(
      'FORBIDDEN',
      'Tài khoản không khả dụng để trích xuất dữ liệu cá nhân.'
    );
  }

  let decryptedOwnPhone: string | null = null;
  if (u.phoneEncrypted) {
    try {
      decryptedOwnPhone = decryptUserPhone(u.id, u.phoneEncrypted);
    } catch {
      decryptedOwnPhone = null;
    }
  }

  const [
    listingRows,
    bundleRows,
    apptRows,
    ledgerRows,
    authoredReviews,
  ] = await Promise.all([
    database
      .select({
        id: listings.id,
        slug: listings.slug,
        title: listings.title,
        priceVnd: listings.priceVnd,
        isGiveaway: listings.isGiveaway,
        listingLane: listings.listingLane,
        passGeneration: listings.passGeneration,
        status: listings.status,
        createdAt: listings.createdAt,
      })
      .from(listings)
      .where(eq(listings.sellerId, u.id))
      .orderBy(desc(listings.createdAt))
      .limit(500),
    database
      .select({
        id: listingBundles.id,
        slug: listingBundles.slug,
        title: listingBundles.title,
        status: listingBundles.status,
        moveOutDeadline: listingBundles.moveOutDeadline,
      })
      .from(listingBundles)
      .where(eq(listingBundles.sellerId, u.id))
      .orderBy(desc(listingBundles.createdAt))
      .limit(200),
    database
      .select({
        id: meetupAppointments.id,
        appointmentCode: meetupAppointments.appointmentCode,
        buyerId: meetupAppointments.buyerId,
        status: meetupAppointments.status,
        agreedReferencePriceVnd: meetupAppointments.agreedReferencePriceVnd,
        meetupScheduledAt: meetupAppointments.meetupScheduledAt,
      })
      .from(meetupAppointments)
      .where(
        or(
          eq(meetupAppointments.buyerId, u.id),
          eq(meetupAppointments.sellerId, u.id)
        )
      )
      .orderBy(desc(meetupAppointments.createdAt))
      .limit(500),
    database
      .select({
        id: camcoinLedgerEntries.id,
        actionType: camcoinLedgerEntries.actionType,
        deltaAvailable: camcoinLedgerEntries.deltaAvailable,
        deltaStaked: camcoinLedgerEntries.deltaStaked,
        balanceAfter: camcoinLedgerEntries.balanceAfter,
        note: camcoinLedgerEntries.note,
        createdAt: camcoinLedgerEntries.createdAt,
      })
      .from(camcoinLedgerEntries)
      .where(eq(camcoinLedgerEntries.userId, u.id))
      .orderBy(desc(camcoinLedgerEntries.createdAt))
      .limit(500),
    database
      .select({
        id: reviews.id,
        appointmentId: reviews.appointmentId,
        rating: reviews.rating,
        isOnTime: reviews.isOnTime,
        comment: reviews.comment,
        createdAt: reviews.createdAt,
      })
      .from(reviews)
      .where(eq(reviews.reviewerId, u.id))
      .orderBy(desc(reviews.createdAt))
      .limit(300),
  ]);

  recordTelemetryEvent('privacy.data_exported');

  return actionOk({
    schemaVersion: 'campass.pdpl.2025.v1',
    exportedAtIso: now.toISOString(),
    profile: {
      id: u.id,
      username: u.username,
      email: u.email,
      eduEmail: u.eduEmail,
      isEduVerified: u.isEduVerified,
      fullName: u.fullName,
      dateOfBirth: u.dateOfBirth,
      phone: decryptedOwnPhone,
      persona: u.persona,
      hanoiDistrict: u.hanoiDistrict,
      trustScore: u.trustScore,
      mannerTempCelsius: String(u.mannerTempCelsius),
      camcoinBalance: u.camcoinBalance,
      camcoinStaked: u.camcoinStaked,
      consentVersion: u.consentVersion ?? '2026.1',
      privacyAcceptedAtIso: u.privacyAcceptedAt
        ? u.privacyAcceptedAt.toISOString()
        : null,
      termsAcceptedAtIso: u.termsAcceptedAt
        ? u.termsAcceptedAt.toISOString()
        : null,
      createdAtIso: u.createdAt.toISOString(),
    },
    myListings: listingRows.map((l) => ({
      id: l.id,
      slug: l.slug,
      title: l.title,
      priceVnd: l.priceVnd,
      isGiveaway: l.isGiveaway,
      listingLane: l.listingLane,
      passGeneration: l.passGeneration,
      status: l.status,
      createdAtIso: l.createdAt.toISOString(),
    })),
    myBundles: bundleRows.map((b) => ({
      id: b.id,
      slug: b.slug,
      title: b.title,
      status: b.status,
      moveOutDeadlineIso: b.moveOutDeadline.toISOString(),
    })),
    myAppointments: apptRows.map((a) => ({
      id: a.id,
      appointmentCode: a.appointmentCode,
      role: a.buyerId === u.id ? 'BUYER' : 'SELLER',
      status: a.status,
      agreedReferencePriceVnd: a.agreedReferencePriceVnd,
      meetupScheduledAtIso: a.meetupScheduledAt.toISOString(),
    })),
    myCamcoinLedger: ledgerRows.map((e) => ({
      id: e.id,
      actionType: e.actionType,
      deltaAvailable: e.deltaAvailable,
      deltaStaked: e.deltaStaked,
      balanceAfter: e.balanceAfter,
      note: e.note,
      createdAtIso: e.createdAt.toISOString(),
    })),
    myReviewsAuthored: authoredReviews.map((r) => ({
      id: r.id,
      appointmentId: r.appointmentId,
      rating: r.rating,
      isOnTime: r.isOnTime,
      comment: r.comment,
      createdAtIso: r.createdAt.toISOString(),
    })),
  });
}
