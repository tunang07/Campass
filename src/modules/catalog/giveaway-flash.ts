import 'server-only';

import { metric } from '@/lib/telemetry';
import { and, eq, gt, gte, inArray, isNull, lt, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db, type AppDatabase } from '@/db';
import { ensureDatabaseReady } from '@/db/ensure-ready';
import {
  categories,
  giveawayClaims,
  hanoiLandmarks,
  listings,
  meetupAppointments,
  users,
} from '@/db/schema';
import {
  evaluateDynamicAgeTier,
  getVietnamCurrentYmd,
} from '@/lib/age-guard';
import { invalidateListingCaches } from '@/lib/cache';
import {
  EARLY_ACCESS_WINDOW_MS,
  evaluateGiveawayEarlyAccess,
} from '@/lib/early-access-guard';
import { enqueueOutboxEvent, OUTBOX_TOPICS } from '@/lib/outbox';
import { canClaimGiveaway } from '@/modules/trust';

export const GIVEAWAY_HOLD_DURATION_MINUTES = 15;
export const GIVEAWAY_HOLD_DURATION_MS =
  GIVEAWAY_HOLD_DURATION_MINUTES * 60 * 1000;
export const GIVEAWAY_DAILY_CAP_PER_USER = 2;
export const GIVEAWAY_EDU_EARLY_ACCESS_MS = EARLY_ACCESS_WINDOW_MS;

const VIETNAM_UTC_OFFSET_MS = 7 * 60 * 60 * 1000;

export const claimGiveawayFlashSchema = z.object({
  listingId: z.string().uuid('Mã tin tặng 0đ không hợp lệ.'),
  idempotencyKey: z
    .string()
    .trim()
    .min(6, 'Idempotency key tối thiểu 6 ký tự.')
    .max(128, 'Idempotency key tối đa 128 ký tự.')
    .regex(/^[A-Za-z0-9:_-]+$/, 'Idempotency key chứa ký tự không hợp lệ.')
    .optional(),
});

export type ClaimGiveawayFlashInput = z.input<typeof claimGiveawayFlashSchema>;

export type ClaimFlashGiveawayOutcome =
  | 'CLAIMED'
  | 'IDEMPOTENT_REPLAY'
  | 'ALREADY_CLAIMED'
  | 'NOT_OPEN_YET'
  | 'DAILY_GIVEAWAY_CAP_REACHED'
  | 'MANNER_TEMP_TOO_LOW'
  | 'SELF_CLAIM_FORBIDDEN'
  | 'NOT_FOUND'
  | 'NOT_GIVEAWAY'
  | 'USER_RESTRICTED';

export interface ClaimFlashGiveawayResult {
  ok: boolean;
  outcome: ClaimFlashGiveawayOutcome;
  message: string;
  claimId?: string;
  listingId?: string;
  listingSlug?: string;
  expiresAtIso?: string;
  opensAtIso?: string;
  dailyCountUsed?: number;
}

export interface ActiveGiveawayHoldDto {
  claimId: string;
  listingId: string;
  expiresAtIso: string;
}

export interface ReleaseExpiredGiveawayHoldResult {
  released: boolean;
  listingRestored: boolean;
  reason?: 'NOT_HOLDING' | 'NOT_EXPIRED_YET';
}

const uuidSchema = z.string().uuid();

/**
 * Mốc đầu và cuối ngày hiện tại theo múi giờ `Asia/Ho_Chi_Minh` (UTC+7, không có DST).
 */
export function getVietnamDayBoundsUtc(now: Date = new Date()): {
  startUtc: Date;
  endUtc: Date;
} {
  const { year, month, day } = getVietnamCurrentYmd(now);
  const startUtc = new Date(
    Date.UTC(year, month - 1, day, 0, 0, 0, 0) - VIETNAM_UTC_OFFSET_MS
  );
  const endUtc = new Date(startUtc.getTime() + 24 * 60 * 60 * 1000);
  return { startUtc, endUtc };
}

function extractPgErrorCodeAndConstraint(error: unknown): {
  code?: string;
  constraint?: string;
  message?: string;
} {
  if (!error || typeof error !== 'object') {
    return {};
  }
  const errObj = error as {
    code?: unknown;
    constraint?: unknown;
    message?: unknown;
    cause?: unknown;
  };
  const cause =
    errObj.cause && typeof errObj.cause === 'object'
      ? (errObj.cause as {
          code?: unknown;
          constraint?: unknown;
          message?: unknown;
        })
      : undefined;

  return {
    code:
      typeof errObj.code === 'string'
        ? errObj.code
        : typeof cause?.code === 'string'
          ? cause.code
          : undefined,
    constraint:
      typeof errObj.constraint === 'string'
        ? errObj.constraint
        : typeof cause?.constraint === 'string'
          ? cause.constraint
          : undefined,
    message:
      typeof errObj.message === 'string'
        ? errObj.message
        : typeof cause?.message === 'string'
          ? cause.message
          : undefined,
  };
}

/**
 * Khóa suất nhận đồ tặng 0đ nguyên tử (15 phút giữ chỗ) 100% bằng PostgreSQL ACID + Partial Unique Index:
 * - Không dùng Redis (0 Dual-Write).
 * - Chạy trọn vẹn trong 1 Transaction ngắn (< 20ms).
 */
export async function claimFlashGiveawayInDomain(
  database: AppDatabase,
  params: {
    listingId: string;
    claimerId: string;
    idempotencyKey?: string | null;
  },
  options?: { now?: Date }
): Promise<ClaimFlashGiveawayResult> {
  const parsedListingId = uuidSchema.safeParse(params.listingId);
  const parsedClaimerId = uuidSchema.safeParse(params.claimerId);
  if (!parsedListingId.success || !parsedClaimerId.success) {
    return {
      ok: false,
      outcome: 'NOT_FOUND',
      message: 'Mã tin tặng 0đ hoặc tài khoản không hợp lệ.',
    };
  }

  const listingId = parsedListingId.data;
  const claimerId = parsedClaimerId.data;
  const now = options?.now ?? new Date();
  const normalizedIdemKey =
    typeof params.idempotencyKey === 'string' &&
    params.idempotencyKey.trim().length > 0
      ? params.idempotencyKey.trim().slice(0, 160)
      : null;

  const startedAt = performance.now();

  try {
    const result = await database.transaction(
      async (tx): Promise<ClaimFlashGiveawayResult> => {
        // 1. Tuân thủ Hiến pháp Thứ tự Khóa Toàn cục (listings -> users) chống Deadlock 40P01:
        //    Khóa dòng listings FOR UPDATE TRƯỚC, sau đó mới khóa dòng users FOR UPDATE.
        const listingRows = await tx
          .select({
            id: listings.id,
            slug: listings.slug,
            sellerId: listings.sellerId,
            categoryId: listings.categoryId,
            landmarkId: listings.landmarkId,
            priceVnd: listings.priceVnd,
            isGiveaway: listings.isGiveaway,
            status: listings.status,
            flashDropStartsAt: listings.flashDropStartsAt,
            createdAt: listings.createdAt,
            deletedAt: listings.deletedAt,
          })
          .from(listings)
          .where(eq(listings.id, listingId))
          .limit(1)
          .for('update');

        const claimerRows = await tx
          .select({
            id: users.id,
            dateOfBirth: users.dateOfBirth,
            isBanned: users.isBanned,
            deletedAt: users.deletedAt,
            mannerTempCelsius: users.mannerTempCelsius,
            isEduVerified: users.isEduVerified,
            trustScore: users.trustScore,
            completedPassesCount: users.completedPassesCount,
            noShowFlags: users.noShowFlags,
          })
          .from(users)
          .where(eq(users.id, claimerId))
          .limit(1)
          .for('update');

        const claimer = claimerRows[0];
        if (!claimer || claimer.isBanned || claimer.deletedAt !== null) {
          return {
            ok: false,
            outcome: 'USER_RESTRICTED',
            message: 'Tài khoản không hợp lệ hoặc đang bị hạn chế.',
          };
        }

        if (!canClaimGiveaway(claimer.mannerTempCelsius)) {
          return {
            ok: false,
            outcome: 'MANNER_TEMP_TOO_LOW',
            message:
              'Nhiệt độ uy tín dưới 34.0°C hiện bị hạn chế nhận đồ tặng 0đ. Hãy hoàn tất giao dịch đúng hẹn để nâng uy tín!',
          };
        }

        // 2. Kiểm tra Idempotency: cùng claimer đã có HOLDING còn hạn cho listing này hoặc trùng idempotencyKey
        if (normalizedIdemKey) {
          const idemRows = await tx
            .select({
              id: giveawayClaims.id,
              listingId: giveawayClaims.listingId,
              expiresAt: giveawayClaims.expiresAt,
              status: giveawayClaims.status,
              listingSlug: listings.slug,
            })
            .from(giveawayClaims)
            .innerJoin(listings, eq(giveawayClaims.listingId, listings.id))
            .where(
              and(
                eq(giveawayClaims.idempotencyKey, normalizedIdemKey),
                eq(giveawayClaims.claimerId, claimerId)
              )
            )
            .limit(1);

          const idemClaim = idemRows[0];
          if (idemClaim) {
            const isActiveReplay =
              idemClaim.status === 'CONVERTED_TO_APPOINTMENT' ||
              (idemClaim.status === 'HOLDING' &&
                idemClaim.expiresAt.getTime() > now.getTime());
            if (isActiveReplay) {
              return {
                ok: true,
                outcome: 'IDEMPOTENT_REPLAY',
                message: 'Bạn đang giữ suất nhận món đồ tặng 0đ này.',
                claimId: idemClaim.id,
                listingId: idemClaim.listingId,
                listingSlug: idemClaim.listingSlug,
                expiresAtIso: idemClaim.expiresAt.toISOString(),
              };
            }
            return {
              ok: false,
              outcome: 'ALREADY_CLAIMED',
              message:
                'Suất giữ chỗ 15 phút trước đó của giao dịch này đã hết hạn hoặc đã hủy.',
            };
          }
        }

        const existingHoldRows = await tx
          .select({
            id: giveawayClaims.id,
            listingId: giveawayClaims.listingId,
            expiresAt: giveawayClaims.expiresAt,
            listingSlug: listings.slug,
          })
          .from(giveawayClaims)
          .innerJoin(listings, eq(giveawayClaims.listingId, listings.id))
          .where(
            and(
              eq(giveawayClaims.listingId, listingId),
              eq(giveawayClaims.claimerId, claimerId),
              eq(giveawayClaims.status, 'HOLDING'),
              gt(giveawayClaims.expiresAt, now)
            )
          )
          .limit(1);

        const existingHold = existingHoldRows[0];
        if (existingHold) {
          return {
            ok: true,
            outcome: 'IDEMPOTENT_REPLAY',
            message: 'Bạn đang giữ suất nhận món đồ tặng 0đ này.',
            claimId: existingHold.id,
            listingId: existingHold.listingId,
            listingSlug: existingHold.listingSlug,
            expiresAtIso: existingHold.expiresAt.toISOString(),
          };
        }

        // 3. Kiểm tra dữ liệu tin tặng 0đ (đã khóa FOR UPDATE ở Bước 1) và khung giờ flash_drop_starts_at
        const listing = listingRows[0];
        if (!listing || listing.deletedAt !== null) {
          return {
            ok: false,
            outcome: 'NOT_FOUND',
            message: 'Tin tặng 0đ không tồn tại hoặc đã bị gỡ.',
          };
        }

        if (!listing.isGiveaway) {
          return {
            ok: false,
            outcome: 'NOT_GIVEAWAY',
            message: 'Tính năng giữ suất 15 phút chỉ áp dụng cho tin tặng 0đ.',
          };
        }

        if (listing.sellerId === claimerId) {
          return {
            ok: false,
            outcome: 'SELF_CLAIM_FORBIDDEN',
            message: 'Bạn không thể tự nhận suất đồ tặng 0đ do chính mình đăng.',
          };
        }

        // 3.5. Ràng buộc an toàn học đường cho thành viên 16–17 tuổi (chặn danh mục 18+ hoặc điểm hẹn ngoài Safe-Spot)
        const claimerAgeTier = evaluateDynamicAgeTier(claimer.dateOfBirth, now);
        if (claimerAgeTier === 'UNDER_16') {
          return {
            ok: false,
            outcome: 'USER_RESTRICTED',
            message: 'CamPass chỉ hỗ trợ thành viên từ đủ 16 tuổi trở lên.',
          };
        }
        if (claimerAgeTier === 'MINOR_16_17') {
          const [catRows, lmRows] = await Promise.all([
            tx
              .select({ requiresAdult18Plus: categories.requiresAdult18Plus })
              .from(categories)
              .where(eq(categories.id, listing.categoryId))
              .limit(1),
            tx
              .select({ isMinorSafeSpot: hanoiLandmarks.isMinorSafeSpot })
              .from(hanoiLandmarks)
              .where(eq(hanoiLandmarks.id, listing.landmarkId))
              .limit(1),
          ]);
          if (catRows[0]?.requiresAdult18Plus) {
            return {
              ok: false,
              outcome: 'USER_RESTRICTED',
              message:
                'Danh mục món đồ này yêu cầu thành viên từ đủ 18 tuổi trở lên.',
            };
          }
          if (lmRows[0] && !lmRows[0].isMinorSafeSpot) {
            return {
              ok: false,
              outcome: 'USER_RESTRICTED',
              message:
                'Thành viên 16–17 tuổi chỉ được nhận đồ tại Điểm hẹn công cộng an toàn có bảo vệ.',
            };
          }
        }

        if (listing.flashDropStartsAt !== null) {
          const opensAt = claimer.isEduVerified
            ? new Date(
                listing.flashDropStartsAt.getTime() -
                  GIVEAWAY_EDU_EARLY_ACCESS_MS
              )
            : listing.flashDropStartsAt;

          if (now.getTime() < opensAt.getTime()) {
            return {
              ok: false,
              outcome: 'NOT_OPEN_YET',
              opensAtIso: opensAt.toISOString(),
              message: claimer.isEduVerified
                ? 'Phiên chợ 0đ ưu tiên .edu.vn chưa tới giờ mở. Vui lòng chờ đồng hồ đếm ngược!'
                : 'Phiên chợ 0đ chưa tới giờ mở (sinh viên đã xác thực .edu.vn được vào sớm hơn 15 phút).',
            };
          }
        } else {
          // CRIT-04: Tin tặng 0đ thông thường (flashDropStartsAt === null) vẫn bắt buộc qua cổng ưu tiên 15 phút .edu.vn
          const earlyAccess = evaluateGiveawayEarlyAccess({
            listing: {
              priceVnd: listing.priceVnd,
              isGiveaway: listing.isGiveaway,
              sellerId: listing.sellerId,
              createdAt: listing.createdAt,
            },
            viewer: {
              id: claimer.id,
              isEduVerified: claimer.isEduVerified,
              trustScore: claimer.trustScore,
              completedPassesCount: claimer.completedPassesCount,
              noShowFlags: claimer.noShowFlags,
            },
            now,
          });

          if (!earlyAccess.allowed) {
            return {
              ok: false,
              outcome: 'NOT_OPEN_YET',
              opensAtIso: earlyAccess.unlockAtIso ?? undefined,
              message:
                earlyAccess.reason ??
                'Tin tặng 0đ đang trong 15 phút ưu tiên sinh viên đã xác thực .edu.vn (chống gom đồ bán lại).',
            };
          }
        }

        // 4. Khóa công bằng tối đa 2 món 0đ/ngày theo múi giờ Asia/Ho_Chi_Minh (UTC+7)
        //    Tính cả các lượt giữ chỗ đã hết hạn/hủy trong ngày để chặn trò giam suất 15 phút lặp vô hạn!
        const { startUtc, endUtc } = getVietnamDayBoundsUtc(now);
        const dayCountRows = await tx
          .select({
            count: sql<number>`count(*)::int`,
          })
          .from(giveawayClaims)
          .where(
            and(
              eq(giveawayClaims.claimerId, claimerId),
              inArray(giveawayClaims.status, [
                'HOLDING',
                'CONVERTED_TO_APPOINTMENT',
                'EXPIRED_RELEASED',
                'CANCELLED',
              ]),
              gte(giveawayClaims.createdAt, startUtc),
              lt(giveawayClaims.createdAt, endUtc)
            )
          );

        const dailyCount = Number(dayCountRows[0]?.count ?? 0);
        if (dailyCount >= GIVEAWAY_DAILY_CAP_PER_USER) {
          return {
            ok: false,
            outcome: 'DAILY_GIVEAWAY_CAP_REACHED',
            dailyCountUsed: dailyCount,
            message:
              'Bạn đã đạt giới hạn công bằng tối đa 2 món đồ tặng 0đ trong hôm nay (theo giờ Việt Nam).',
          };
        }

        // 5. Khóa suất nguyên tử chống Overselling trực tiếp trên PostgreSQL
        const updatedListings = await tx
          .update(listings)
          .set({
            status: 'RESERVED',
            updatedAt: now,
          })
          .where(
            and(
              eq(listings.id, listingId),
              eq(listings.status, 'ACTIVE'),
              eq(listings.isGiveaway, true),
              isNull(listings.deletedAt)
            )
          )
          .returning({
            id: listings.id,
            slug: listings.slug,
            sellerId: listings.sellerId,
          });

        const claimedListing = updatedListings[0];
        if (!claimedListing) {
          return {
            ok: false,
            outcome: 'ALREADY_CLAIMED',
            message:
              'Tiếc quá! Món đồ tặng 0đ này vừa có bạn khác nhận suất giữ chỗ.',
          };
        }

        // 6. Ghi giveaway_claims (HOLDING 15 phút) + Outbox hẹn tự nhả suất sau 15 phút
        const expiresAt = new Date(now.getTime() + GIVEAWAY_HOLD_DURATION_MS);
        const insertedClaims = await tx
          .insert(giveawayClaims)
          .values({
            listingId: claimedListing.id,
            claimerId,
            idempotencyKey: normalizedIdemKey,
            status: 'HOLDING',
            expiresAt,
            createdAt: now,
          })
          .returning({
            id: giveawayClaims.id,
            expiresAt: giveawayClaims.expiresAt,
          });

        const claim = insertedClaims[0]!;

        await enqueueOutboxEvent(tx, {
          topic: OUTBOX_TOPICS.GIVEAWAY_HOLD_EXPIRE_CHECK,
          aggregateId: claim.id,
          idempotencyKey: `giveaway-expire:${claim.id}`,
          nextRetryAt: expiresAt,
          payload: {
            claimId: claim.id,
            listingId: claimedListing.id,
          },
        });

        return {
          ok: true,
          outcome: 'CLAIMED',
          message:
            'Giữ suất 0đ thành công trong 15 phút! Hãy chọn điểm hẹn Safe-Spot ngay để chốt lịch.',
          claimId: claim.id,
          listingId: claimedListing.id,
          listingSlug: claimedListing.slug,
          expiresAtIso: claim.expiresAt.toISOString(),
          dailyCountUsed: dailyCount + 1,
        };
      }
    );

    if (result.outcome === 'CLAIMED' && result.listingSlug) {
      invalidateListingCaches(result.listingSlug);
    }

    metric('campass.giveaway.flash_claim', 1, {
      outcome: result.outcome.toLowerCase(),
    });
    metric(
      'campass.giveaway.flash_claim_duration_ms',
      performance.now() - startedAt
    );

    return result;
  } catch (error) {
    const pgErr = extractPgErrorCodeAndConstraint(error);
    if (pgErr.code === '23505') {
      if (
        pgErr.constraint === 'idx_giveaway_claims_one_active_hold' ||
        pgErr.message?.includes('idx_giveaway_claims_one_active_hold')
      ) {
        metric('campass.giveaway.flash_claim', 1, {
          outcome: 'already_claimed',
        });
        return {
          ok: false,
          outcome: 'ALREADY_CLAIMED',
          message:
            'Tiếc quá! Món đồ tặng 0đ này vừa có bạn khác nhận suất giữ chỗ.',
        };
      }

      if (normalizedIdemKey) {
        const existingRows = await database
          .select({
            id: giveawayClaims.id,
            listingId: giveawayClaims.listingId,
            expiresAt: giveawayClaims.expiresAt,
            status: giveawayClaims.status,
            listingSlug: listings.slug,
          })
          .from(giveawayClaims)
          .innerJoin(listings, eq(giveawayClaims.listingId, listings.id))
          .where(
            and(
              eq(giveawayClaims.idempotencyKey, normalizedIdemKey),
              eq(giveawayClaims.claimerId, claimerId)
            )
          )
          .limit(1);

        const existing = existingRows[0];
        if (existing) {
          const isActiveReplay =
            existing.status === 'CONVERTED_TO_APPOINTMENT' ||
            (existing.status === 'HOLDING' &&
              existing.expiresAt.getTime() > now.getTime());
          if (isActiveReplay) {
            return {
              ok: true,
              outcome: 'IDEMPOTENT_REPLAY',
              message: 'Bạn đang giữ suất nhận món đồ tặng 0đ này.',
              claimId: existing.id,
              listingId: existing.listingId,
              listingSlug: existing.listingSlug,
              expiresAtIso: existing.expiresAt.toISOString(),
            };
          }
          return {
            ok: false,
            outcome: 'ALREADY_CLAIMED',
            message:
              'Suất giữ chỗ 15 phút trước đó của giao dịch này đã hết hạn hoặc đã hủy.',
          };
        }
      }
    }

    throw error;
  }
}

/**
 * Tự động nhả suất 0đ sau 15 phút nếu người giữ suất chưa chuyển hóa sang lịch hẹn:
 * - Chỉ chuyển `HOLDING` -> `EXPIRED_RELEASED` khi `expires_at <= now`.
 * - Chỉ khôi phục `listings.status = 'ACTIVE'` khi tin vẫn đang `RESERVED`
 *   và KHÔNG có `meetup_appointments` đang hoạt động (`PENDING_ACCEPT` / `CONFIRMED_RESERVED`).
 */
export async function releaseExpiredGiveawayHoldInDb(
  database: AppDatabase,
  params: {
    claimId: string;
    listingId: string;
    now?: Date;
  }
): Promise<ReleaseExpiredGiveawayHoldResult> {
  const now = params.now ?? new Date();

  const txResult = await database.transaction(async (tx) => {
    // Khóa listings TRƯỚC giveaway_claims (khớp thứ tự với claimGiveawayListingAtomicInDb để chống AB/BA deadlock)
    await tx
      .select({ id: listings.id })
      .from(listings)
      .where(eq(listings.id, params.listingId))
      .limit(1)
      .for('update');

    const claimRows = await tx
      .select({
        id: giveawayClaims.id,
        listingId: giveawayClaims.listingId,
        status: giveawayClaims.status,
        expiresAt: giveawayClaims.expiresAt,
      })
      .from(giveawayClaims)
      .where(eq(giveawayClaims.id, params.claimId))
      .limit(1)
      .for('update');

    const claim = claimRows[0];
    if (!claim || claim.status !== 'HOLDING') {
      return {
        released: false,
        listingRestored: false,
        restoredSlug: null as string | null,
        reason: 'NOT_HOLDING' as const,
      };
    }

    if (claim.expiresAt.getTime() > now.getTime()) {
      return {
        released: false,
        listingRestored: false,
        restoredSlug: null as string | null,
        reason: 'NOT_EXPIRED_YET' as const,
      };
    }

    await tx
      .update(giveawayClaims)
      .set({
        status: 'EXPIRED_RELEASED',
        releasedAt: now,
      })
      .where(
        and(
          eq(giveawayClaims.id, claim.id),
          eq(giveawayClaims.status, 'HOLDING')
        )
      );

    const activeAppointments = await tx
      .select({ id: meetupAppointments.id })
      .from(meetupAppointments)
      .where(
        and(
          eq(meetupAppointments.listingId, claim.listingId),
          inArray(meetupAppointments.status, [
            'PENDING_ACCEPT',
            'CONFIRMED_RESERVED',
          ])
        )
      )
      .limit(1);

    if (activeAppointments.length > 0) {
      return {
        released: true,
        listingRestored: false,
        restoredSlug: null as string | null,
      };
    }

    const restoredRows = await tx
      .update(listings)
      .set({
        status: 'ACTIVE',
        updatedAt: now,
      })
      .where(
        and(
          eq(listings.id, claim.listingId),
          eq(listings.status, 'RESERVED'),
          isNull(listings.deletedAt)
        )
      )
      .returning({ slug: listings.slug });

    const restoredSlug = restoredRows[0]?.slug ?? null;
    return {
      released: true,
      listingRestored: Boolean(restoredSlug),
      restoredSlug,
    };
  });

  if (txResult.restoredSlug) {
    invalidateListingCaches(txResult.restoredSlug);
  }

  if (txResult.released) {
    metric('campass.giveaway.hold_release', 1, {
      outcome: txResult.listingRestored
        ? 'released_and_restored'
        : 'released_keep_reserved',
    });
  }

  return {
    released: txResult.released,
    listingRestored: txResult.listingRestored,
    reason: txResult.reason,
  };
}

/**
 * Kiểm tra người xem hiện tại có đang giữ suất 0đ (`HOLDING` còn hạn) trên tin này hay không.
 */
export async function getActiveGiveawayHoldForUser(
  database: AppDatabase = db,
  listingId: string,
  claimerId: string,
  now: Date = new Date()
): Promise<ActiveGiveawayHoldDto | null> {
  if (database === db) {
    await ensureDatabaseReady();
  }
  const rows = await database
    .select({
      id: giveawayClaims.id,
      listingId: giveawayClaims.listingId,
      expiresAt: giveawayClaims.expiresAt,
    })
    .from(giveawayClaims)
    .where(
      and(
        eq(giveawayClaims.listingId, listingId),
        eq(giveawayClaims.claimerId, claimerId),
        eq(giveawayClaims.status, 'HOLDING'),
        gt(giveawayClaims.expiresAt, now)
      )
    )
    .limit(1);

  const row = rows[0];
  if (!row) {
    return null;
  }

  return {
    claimId: row.id,
    listingId: row.listingId,
    expiresAtIso: row.expiresAt.toISOString(),
  };
}
