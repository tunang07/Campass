import crypto from 'node:crypto';
import { metric } from '@vercel/functions';
import { and, desc, eq, gte, ne, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db, extractQueryRows, type AppDatabase } from '@/db';
import {
  categories,
  conversations,
  hanoiLandmarks,
  listings,
  meetupAppointments,
  messages,
  users,
  type PhoneRevealAuditEntry,
} from '@/db/schema';
import {
  checkMinorAppointmentCompliance,
  evaluateDynamicAgeTier,
} from '@/lib/age-guard';
import { invalidateListingCaches } from '@/lib/cache';
import {
  decryptSensitiveText,
  encryptSensitiveText,
  hmacSha256Hex,
  maskVietnamPhone,
  verifyEncryptedPin,
} from '@/lib/crypto';
import { evaluateGiveawayEarlyAccess } from '@/lib/early-access-guard';
import { consumeRateLimit } from '@/lib/rate-limit';
import { recordTelemetryEvent } from '@/lib/telemetry';
import { actionErr, actionOk, type ActionResult } from '@/types/actions';

export const THREE_HOURS_MS = 3 * 60 * 60 * 1000;
export const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;
export const ONE_TAP_HANDOVER_MAX_PRICE_VND = 150_000;
export const MAX_PHONE_REVEAL_AUDIT_ENTRIES = 20;

const appointmentIdSchema = z.string().uuid('Mã lịch hẹn không hợp lệ.');

/**
 * Kiểm tra người dùng có bị tạm khóa đặt hẹn do >= 2 đối tác khác nhau báo cáo NO_SHOW_FLAGGED trong 30 ngày hay không.
 */
export async function countDistinctNoShowReportersLast30Days(
  targetUserId: string,
  database: AppDatabase = db,
  now: Date = new Date()
): Promise<number> {
  const since = new Date(now.getTime() - THIRTY_DAYS_MS);

  const rows = await database
    .select({
      distinctReporters: sql<number>`count(distinct ${meetupAppointments.noShowReportedBy})::int`,
    })
    .from(meetupAppointments)
    .where(
      and(
        eq(meetupAppointments.status, 'NO_SHOW_FLAGGED'),
        gte(meetupAppointments.updatedAt, since),
        ne(meetupAppointments.noShowReportedBy, targetUserId),
        or(
          eq(meetupAppointments.buyerId, targetUserId),
          eq(meetupAppointments.sellerId, targetUserId)
        )
      )
    );

  return Number(rows[0]?.distinctReporters ?? 0);
}

export interface CreateAppointmentParams {
  buyerId: string;
  listingId: string;
  meetupLandmarkId: number;
  meetupScheduledAt: Date;
  agreedReferencePriceVnd?: number;
  meetupLocationNote?: string;
  idempotencyKey?: string;
  stakeCamCoin?: boolean; // Mở rộng ở Phase 8 (15 CamCoin + PIN 6 số)
}

export async function createAppointmentInDatabase(
  params: CreateAppointmentParams,
  database: AppDatabase = db,
  now: Date = new Date()
): Promise<
  ActionResult<{
    appointmentId: string;
    appointmentCode: string;
    status: string;
  }>
> {
  const idemKey =
    params.idempotencyKey ??
    `appt:${params.buyerId}:${params.listingId}:${params.meetupScheduledAt.toISOString()}`;

  const existingIdem = await database
    .select()
    .from(meetupAppointments)
    .where(eq(meetupAppointments.idempotencyKey, idemKey))
    .limit(1);

  if (existingIdem[0]) {
    return actionOk({
      appointmentId: existingIdem[0].id,
      appointmentCode: existingIdem[0].appointmentCode,
      status: existingIdem[0].status,
    });
  }

  // 1. Kiểm tra giới hạn bùng hẹn đa nguồn (>= 2 người khác nhau báo cáo trong 30 ngày)
  const noShowSources = await countDistinctNoShowReportersLast30Days(
    params.buyerId,
    database,
    now
  );
  if (noShowSources >= 2) {
    return actionErr(
      'FORBIDDEN',
      'Tài khoản của bạn đang bị tạm hạn chế đặt lịch hẹn mới do có từ 2 đối tác khác nhau ghi nhận bùng hẹn trong 30 ngày qua.'
    );
  }

  if (params.meetupScheduledAt.getTime() <= now.getTime() + 10 * 60 * 1000) {
    return actionErr(
      'VALIDATION_ERROR',
      'Thời gian hẹn gặp phải cách thời điểm hiện tại ít nhất 10 phút.'
    );
  }

  // 2. Lấy dữ liệu tin đăng, danh mục, người mua, người bán & điểm hẹn
  const listingRows = await database
    .select({
      listing: listings,
      category: categories,
      seller: users,
    })
    .from(listings)
    .innerJoin(categories, eq(listings.categoryId, categories.id))
    .innerJoin(users, eq(listings.sellerId, users.id))
    .where(eq(listings.id, params.listingId))
    .limit(1);

  const bundle = listingRows[0];
  if (!bundle || bundle.listing.deletedAt) {
    return actionErr('VALIDATION_ERROR', 'Tin đăng không tồn tại.');
  }

  if (bundle.listing.sellerId === params.buyerId) {
    return actionErr(
      'VALIDATION_ERROR',
      'Bạn không thể tự đặt lịch hẹn trên tin đăng của chính mình.'
    );
  }

  if (bundle.listing.status !== 'ACTIVE') {
    return actionErr(
      'CONFLICT',
      'Món đồ này hiện đã có người đặt hẹn giữ chỗ hoặc đã pass xong.'
    );
  }

  const [buyerRows, landmarkRows] = await Promise.all([
    database.select().from(users).where(eq(users.id, params.buyerId)).limit(1),
    database
      .select()
      .from(hanoiLandmarks)
      .where(eq(hanoiLandmarks.id, params.meetupLandmarkId))
      .limit(1),
  ]);

  const buyer = buyerRows[0];
  const landmark = landmarkRows[0];
  if (!buyer || buyer.deletedAt || buyer.isBanned || !landmark) {
    return actionErr(
      'VALIDATION_ERROR',
      'Thông tin người đặt hoặc điểm hẹn không hợp lệ.'
    );
  }

  // 2.5. Chốt chặn #2: Cổng "Anti-Scalper Early Access 0đ 15 phút" tại tầng Server
  const earlyAccess = evaluateGiveawayEarlyAccess({
    listing: {
      priceVnd: bundle.listing.priceVnd,
      isGiveaway: bundle.listing.isGiveaway,
      sellerId: bundle.listing.sellerId,
      createdAt: bundle.listing.createdAt,
    },
    viewer: {
      id: buyer.id,
      isEduVerified: buyer.isEduVerified,
      trustScore: buyer.trustScore,
      completedPassesCount: buyer.completedPassesCount,
      noShowFlags: buyer.noShowFlags,
    },
    now,
  });

  if (!earlyAccess.allowed) {
    recordTelemetryEvent('appointment.early_access_blocked', {
      channel: 'appointment',
    });
    return actionErr(
      'FORBIDDEN',
      earlyAccess.reason ??
        'Tin tặng 0đ đang trong 15 phút ưu tiên sinh viên đã xác thực .edu.vn.'
    );
  }

  const agreedPrice =
    params.agreedReferencePriceVnd ?? bundle.listing.priceVnd;

  // 3. Ràng buộc an toàn học đường cho thành viên 16–17 tuổi (07:00 – 19:00 & is_minor_safe_spot)
  const compliance = checkMinorAppointmentCompliance({
    buyerDateOfBirth: buyer.dateOfBirth,
    sellerDateOfBirth: bundle.seller.dateOfBirth,
    scheduledAt: params.meetupScheduledAt,
    isMinorSafeSpot: landmark.isMinorSafeSpot,
    agreedPriceVnd: agreedPrice,
    categoryRequiresAdult18Plus: bundle.category.requiresAdult18Plus,
    now,
  });

  if (!compliance.allowed) {
    return actionErr('AGE_RESTRICTED', compliance.message);
  }

  const appointmentCode = `CP-${crypto
    .randomBytes(3)
    .toString('hex')
    .toUpperCase()}`;

  const created = await database.transaction(async (tx) => {
    const inserted = await tx
      .insert(meetupAppointments)
      .values({
        appointmentCode,
        listingId: bundle.listing.id,
        buyerId: buyer.id,
        sellerId: bundle.seller.id,
        agreedReferencePriceVnd: agreedPrice,
        status: 'PENDING_ACCEPT',
        meetupLandmarkId: landmark.id,
        meetupLocationNote: params.meetupLocationNote?.trim() || null,
        meetupScheduledAt: params.meetupScheduledAt,
        idempotencyKey: idemKey,
      })
      .returning();

    const convRows = await tx
      .insert(conversations)
      .values({
        listingId: bundle.listing.id,
        buyerId: buyer.id,
        sellerId: bundle.seller.id,
        lastMessageAt: now,
      })
      .onConflictDoUpdate({
        target: [conversations.listingId, conversations.buyerId],
        set: { lastMessageAt: now },
      })
      .returning();

    const conv = convRows[0];
    if (conv) {
      // Tuyệt đối chỉ lưu appointmentId + metadata công khai vào messages (KHÔNG bao giờ lưu SĐT plaintext!)
      await tx.insert(messages).values({
        conversationId: conv.id,
        senderId: buyer.id,
        messageType: 'MEETUP_PROPOSAL',
        content: `Đã gửi lời mời hẹn xem đồ #${appointmentCode} tại ${landmark.shortName}.`,
        metadata: {
          appointmentId: inserted[0]!.id,
          appointmentCode,
          landmarkId: landmark.id,
          landmarkName: landmark.name,
          landmarkShortName: landmark.shortName,
          meetupScheduledAtIso: params.meetupScheduledAt.toISOString(),
          agreedReferencePriceVnd: agreedPrice,
          stakeCamCoinRequested: Boolean(params.stakeCamCoin),
        },
        createdAt: now,
      });
    }

    return inserted[0]!;
  });

  recordTelemetryEvent('appointment.created');

  return actionOk({
    appointmentId: created.id,
    appointmentCode: created.appointmentCode,
    status: created.status,
  });
}

export type AppointmentTransitionAction =
  | 'ACCEPT_RESERVE'
  | 'CANCEL_EARLY'
  | 'COMPLETE_PASSED'
  | 'MET_NO_DEAL'
  | 'FLAG_NO_SHOW';

export interface AppointmentTransitionOutcome {
  appointmentId: string;
  newStatus: string;
  generatedHandoverPin?: string;
  awaitingCounterpartyConfirmation?: boolean;
  buyerConfirmedAt?: string | null;
  sellerConfirmedAt?: string | null;
  requiresPin?: boolean;
}

export async function transitionAppointmentState(params: {
  actorUserId: string;
  appointmentId: string;
  transition: AppointmentTransitionAction;
  handoverPinInput?: string;
  enableCamCoinStakeOnAccept?: boolean;
  database?: AppDatabase;
  now?: Date;
}): Promise<ActionResult<AppointmentTransitionOutcome>> {
  const database = params.database ?? db;
  const now = params.now ?? new Date();

  try {
    return await database.transaction(async (tx) => {
      const apptRows = await tx
        .select()
        .from(meetupAppointments)
        .where(eq(meetupAppointments.id, params.appointmentId))
        .for('update');

      const appt = apptRows[0];
      if (!appt) {
        return actionErr('VALIDATION_ERROR', 'Lịch hẹn không tồn tại.');
      }

      // Chống IDOR tuyệt đối: Chỉ buyer hoặc seller của lịch hẹn mới được thao tác
      const isBuyer = appt.buyerId === params.actorUserId;
      const isSeller = appt.sellerId === params.actorUserId;
      if (!isBuyer && !isSeller) {
        return actionErr(
          'FORBIDDEN',
          'Bạn không phải thành viên tham gia lịch hẹn này.'
        );
      }

      const listingRows = await tx
        .select()
        .from(listings)
        .where(eq(listings.id, appt.listingId))
        .for('update');
      const listing = listingRows[0];
      if (!listing) {
        return actionErr('VALIDATION_ERROR', 'Tin đăng gốc không tồn tại.');
      }

      const [buyerRows, sellerRows, landmarkRows] = await Promise.all([
        tx
          .select({
            id: users.id,
            dateOfBirth: users.dateOfBirth,
          })
          .from(users)
          .where(eq(users.id, appt.buyerId))
          .limit(1),
        tx
          .select({
            id: users.id,
            dateOfBirth: users.dateOfBirth,
          })
          .from(users)
          .where(eq(users.id, appt.sellerId))
          .limit(1),
        tx
          .select({
            id: hanoiLandmarks.id,
            isMinorSafeSpot: hanoiLandmarks.isMinorSafeSpot,
          })
          .from(hanoiLandmarks)
          .where(eq(hanoiLandmarks.id, appt.meetupLandmarkId))
          .limit(1),
      ]);

      const buyerParty = buyerRows[0];
      const sellerParty = sellerRows[0];
      const landmark = landmarkRows[0];

      const involvesMinor1617 =
        (buyerParty
          ? evaluateDynamicAgeTier(buyerParty.dateOfBirth, now) === 'MINOR_16_17'
          : false) ||
        (sellerParty
          ? evaluateDynamicAgeTier(sellerParty.dateOfBirth, now) === 'MINOR_16_17'
          : false);

      const effectivePriceVnd = Math.max(
        appt.agreedReferencePriceVnd,
        listing.priceVnd
      );
      const requiresPinByPolicy =
        involvesMinor1617 || effectivePriceVnd > ONE_TAP_HANDOVER_MAX_PRICE_VND;

      // 1. PENDING_ACCEPT -> CONFIRMED_RESERVED (Người bán chấp nhận lịch hẹn)
      if (params.transition === 'ACCEPT_RESERVE') {
        if (!isSeller) {
          return actionErr(
            'FORBIDDEN',
            'Chỉ người đăng tin mới có quyền chấp nhận giữ lịch hẹn.'
          );
        }
        if (appt.status !== 'PENDING_ACCEPT') {
          return actionErr(
            'CONFLICT',
            `Không thể chấp nhận lịch hẹn đang ở trạng thái ${appt.status}.`
          );
        }
        if (listing.status !== 'ACTIVE') {
          return actionErr(
            'CONFLICT',
            'Tin đăng này đã được giữ chỗ bởi một lịch hẹn khác.'
          );
        }

        if (involvesMinor1617 && landmark && !landmark.isMinorSafeSpot) {
          return actionErr(
            'AGE_RESTRICTED',
            'Lịch hẹn có thành viên 16–17 tuổi bắt buộc diễn ra tại Điểm hẹn công cộng an toàn.'
          );
        }

        const generatedPin = String(crypto.randomInt(100000, 999999));
        const encryptedPin = encryptSensitiveText(generatedPin, {
          preferredVersion: 'v1',
        });

        await tx
          .update(meetupAppointments)
          .set({
            status: 'CONFIRMED_RESERVED',
            handoverPinEncrypted: encryptedPin,
            updatedAt: now,
          })
          .where(eq(meetupAppointments.id, appt.id));

        await tx
          .update(listings)
          .set({
            status: 'RESERVED',
            updatedAt: now,
          })
          .where(eq(listings.id, listing.id));

        // Phase 8 Hook: Nếu bật đặt cọc 15 CamCoin
        if (params.enableCamCoinStakeOnAccept) {
          const { lockAppointmentStakeInTx } = await import(
            '@/services/camcoin.service'
          );
          await lockAppointmentStakeInTx(tx, {
            appointmentId: appt.id,
            buyerId: appt.buyerId,
            sellerId: appt.sellerId,
            stakeEach: 15,
            encryptedPin,
          });
        }

        invalidateListingCaches(listing.slug);
        recordTelemetryEvent('appointment.confirmed');

        return actionOk({
          appointmentId: appt.id,
          newStatus: 'CONFIRMED_RESERVED',
          generatedHandoverPin: generatedPin,
          requiresPin:
            requiresPinByPolicy || Boolean(params.enableCamCoinStakeOnAccept),
        });
      }

      // 2. CONFIRMED_RESERVED (hoặc PENDING_ACCEPT) -> CANCELLED_EARLY (Hủy trước giờ hẹn >= 3 tiếng)
      if (params.transition === 'CANCEL_EARLY') {
        if (appt.status === 'PENDING_ACCEPT') {
          await tx
            .update(meetupAppointments)
            .set({ status: 'CANCELLED_EARLY', updatedAt: now })
            .where(eq(meetupAppointments.id, appt.id));

          return actionOk({
            appointmentId: appt.id,
            newStatus: 'CANCELLED_EARLY',
          });
        }

        if (appt.status !== 'CONFIRMED_RESERVED') {
          return actionErr(
            'CONFLICT',
            'Chỉ có thể hủy sớm các lịch hẹn đang chờ hoặc đang giữ chỗ.'
          );
        }

        const timeRemainingMs = appt.meetupScheduledAt.getTime() - now.getTime();
        if (timeRemainingMs < THREE_HOURS_MS) {
          return actionErr(
            'CONFLICT',
            'Chỉ được hủy lịch không phạt trước giờ hẹn ít nhất 3 tiếng.'
          );
        }

        try {
          const { refundAppointmentStakeIfAnyInTx } = await import(
            '@/services/camcoin.service'
          );
          await refundAppointmentStakeIfAnyInTx(tx, appt.id, 'CANCELLED_EARLY');
        } catch {
          // Chưa có bảng CamCoin ở Phase 6
        }

        await tx
          .update(meetupAppointments)
          .set({ status: 'CANCELLED_EARLY', updatedAt: now })
          .where(eq(meetupAppointments.id, appt.id));

        await tx
          .update(listings)
          .set({ status: 'ACTIVE', updatedAt: now })
          .where(eq(listings.id, listing.id));

        invalidateListingCaches(listing.slug);
        recordTelemetryEvent('appointment.cancelled');

        return actionOk({
          appointmentId: appt.id,
          newStatus: 'CANCELLED_EARLY',
        });
      }

      // 3. CONFIRMED_RESERVED -> COMPLETED_PASSED
      // Chốt chặn #3: Phân tầng chống farm điểm:
      // - Tin > 150.000đ HOẶC có thành viên 16–17 tuổi HOẶC có đặt cọc CamCoin: BẮT BUỘC mã PIN 6 số.
      // - Tin <= 150.000đ VÀ cả hai bên >= 18 tuổi VÀ không đặt cọc:
      //   Cho phép chốt tức thì bằng mã PIN (nếu người bán nhập PIN) HOẶC xác nhận 1 chạm CHÉO từ CẢ 2 PHÍA.
      //   Tuyệt đối không cho 1 phía tự bấm hoàn tất một mình để farm CamCoin / trustScore!
      if (params.transition === 'COMPLETE_PASSED') {
        if (appt.status !== 'CONFIRMED_RESERVED') {
          return actionErr(
            'CONFLICT',
            'Lịch hẹn phải ở trạng thái CONFIRMED_RESERVED trước khi xác nhận hoàn tất.'
          );
        }

        const pinProvided = (params.handoverPinInput ?? '').trim();
        const mustRequirePin =
          requiresPinByPolicy || appt.stakedCamcoinEach > 0;

        if (mustRequirePin || pinProvided.length > 0) {
          if (!appt.handoverPinEncrypted) {
            return actionErr(
              'CONFLICT',
              'Lịch hẹn chưa khởi tạo mã PIN bàn giao hợp lệ.'
            );
          }

          if (!isSeller) {
            return actionErr(
              'FORBIDDEN',
              mustRequirePin
                ? 'Lịch hẹn này yêu cầu người bán nhập Mã PIN 6 số do người mua đọc trực tiếp tại điểm hẹn.'
                : 'Chỉ người bán mới nhập Mã PIN 6 số để chốt tức thì.'
            );
          }

          const failedAttempts = Number(appt.pinFailedAttempts ?? 0);
          if (failedAttempts >= 5) {
            return actionErr(
              'RATE_LIMITED',
              'Mã PIN bàn giao của lịch hẹn này đã bị khóa vĩnh viễn sau 5 lần nhập sai liên tiếp để chống dò mã.'
            );
          }

          if (pinProvided.length === 0) {
            return actionErr(
              'VALIDATION_ERROR',
              involvesMinor1617
                ? 'Lịch hẹn có thành viên 16–17 tuổi bắt buộc xác nhận bằng Mã PIN 6 số tại điểm hẹn công cộng an toàn.'
                : 'Tin đăng trên 150.000đ hoặc có cọc CamCoin bắt buộc xác nhận bằng Mã PIN 6 số tại điểm hẹn.'
            );
          }

          const pinValid = verifyEncryptedPin(
            pinProvided,
            appt.handoverPinEncrypted
          );
          if (!pinValid) {
            const nextAttempts = failedAttempts + 1;
            await tx
              .update(meetupAppointments)
              .set({
                pinFailedAttempts: nextAttempts,
                updatedAt: now,
              })
              .where(eq(meetupAppointments.id, appt.id));

            return actionErr(
              nextAttempts >= 5 ? 'RATE_LIMITED' : 'VALIDATION_ERROR',
              nextAttempts >= 5
                ? 'Bạn đã nhập sai Mã PIN đủ 5 lần. Lịch hẹn này đã bị khóa xác nhận PIN.'
                : `Mã PIN bàn giao 6 số không chính xác (còn ${5 - nextAttempts} lần thử).`
            );
          }
        } else {
          // Chế độ xác nhận 1 chạm chéo từ cả 2 phía (<= 150.000đ & cả 2 bên >= 18 tuổi)
          const nextBuyerConfirmedAt = isBuyer
            ? (appt.buyerConfirmedPassedAt ?? now)
            : appt.buyerConfirmedPassedAt;
          const nextSellerConfirmedAt = isSeller
            ? (appt.sellerConfirmedPassedAt ?? now)
            : appt.sellerConfirmedPassedAt;

          const bothPartiesConfirmed = Boolean(
            nextBuyerConfirmedAt && nextSellerConfirmedAt
          );

          if (!bothPartiesConfirmed) {
            await tx
              .update(meetupAppointments)
              .set({
                buyerConfirmedPassedAt: nextBuyerConfirmedAt,
                sellerConfirmedPassedAt: nextSellerConfirmedAt,
                updatedAt: now,
              })
              .where(eq(meetupAppointments.id, appt.id));

            recordTelemetryEvent('appointment.one_side_confirmed', {
              viewerRole: isSeller ? 'SELLER' : 'BUYER',
            });

            return actionOk({
              appointmentId: appt.id,
              newStatus: 'CONFIRMED_RESERVED',
              awaitingCounterpartyConfirmation: true,
              buyerConfirmedAt: nextBuyerConfirmedAt
                ? nextBuyerConfirmedAt.toISOString()
                : null,
              sellerConfirmedAt: nextSellerConfirmedAt
                ? nextSellerConfirmedAt.toISOString()
                : null,
              requiresPin: false,
            });
          }

          // Ghi nhận mốc xác nhận của phía thứ 2 trước khi chốt hoàn tất
          await tx
            .update(meetupAppointments)
            .set({
              buyerConfirmedPassedAt: nextBuyerConfirmedAt,
              sellerConfirmedPassedAt: nextSellerConfirmedAt,
              updatedAt: now,
            })
            .where(eq(meetupAppointments.id, appt.id));
        }

        // Hoàn tất chính thức (đã đủ PIN 6 số HOẶC xác nhận chéo cả 2 phía)
        const finalBuyerConfirmedAt = appt.buyerConfirmedPassedAt ?? now;
        const finalSellerConfirmedAt = appt.sellerConfirmedPassedAt ?? now;

        await tx
          .update(meetupAppointments)
          .set({
            status: 'COMPLETED_PASSED',
            buyerConfirmedPassedAt: finalBuyerConfirmedAt,
            sellerConfirmedPassedAt: finalSellerConfirmedAt,
            completedAt: now,
            updatedAt: now,
          })
          .where(eq(meetupAppointments.id, appt.id));

        await tx
          .update(listings)
          .set({
            status: 'PASSED',
            updatedAt: now,
          })
          .where(eq(listings.id, listing.id));

        await tx
          .update(users)
          .set({
            completedPassesCount: sql`${users.completedPassesCount} + 1`,
            trustScore: sql`${users.trustScore} + 5`,
            updatedAt: now,
          })
          .where(
            or(eq(users.id, appt.sellerId), eq(users.id, appt.buyerId))
          );

        // Hoàn cọc + Thưởng CamCoin (+15 hoàn tất hẹn / +30 tặng đồ 0đ, có kiểm tra Anti-Sybil 1 lần/tuần)
        try {
          const { settleCompletedAppointmentCamCoinInTx } = await import(
            '@/services/camcoin.service'
          );
          await settleCompletedAppointmentCamCoinInTx(tx, {
            appointmentId: appt.id,
            sellerId: appt.sellerId,
            buyerId: appt.buyerId,
            isGiveaway: listing.isGiveaway,
            now,
          });
        } catch {
          // Chưa kích hoạt bảng CamCoin ở Phase 6
        }

        invalidateListingCaches(listing.slug);
        recordTelemetryEvent('appointment.completed', {
          isGiveaway: listing.isGiveaway,
        });

        return actionOk({
          appointmentId: appt.id,
          newStatus: 'COMPLETED_PASSED',
          awaitingCounterpartyConfirmation: false,
          buyerConfirmedAt: finalBuyerConfirmedAt.toISOString(),
          sellerConfirmedAt: finalSellerConfirmedAt.toISOString(),
          requiresPin: mustRequirePin,
        });
      }

      // 4. CONFIRMED_RESERVED -> MET_NO_DEAL (Đã gặp trực tiếp nhưng không chốt — mở lại tin ACTIVE, 0 phạt)
      if (params.transition === 'MET_NO_DEAL') {
        if (appt.status !== 'CONFIRMED_RESERVED') {
          return actionErr(
            'CONFLICT',
            'Chỉ áp dụng cho lịch hẹn đang giữ chỗ.'
          );
        }

        try {
          const { refundAppointmentStakeIfAnyInTx } = await import(
            '@/services/camcoin.service'
          );
          await refundAppointmentStakeIfAnyInTx(tx, appt.id, 'MET_NO_DEAL');
        } catch {
          // Phase 6 fallback
        }

        await tx
          .update(meetupAppointments)
          .set({
            status: 'MET_NO_DEAL',
            completedAt: now,
            updatedAt: now,
          })
          .where(eq(meetupAppointments.id, appt.id));

        await tx
          .update(listings)
          .set({
            status: 'ACTIVE',
            updatedAt: now,
          })
          .where(eq(listings.id, listing.id));

        invalidateListingCaches(listing.slug);
        return actionOk({
          appointmentId: appt.id,
          newStatus: 'MET_NO_DEAL',
        });
      }

      // 5. CONFIRMED_RESERVED -> NO_SHOW_FLAGGED (Báo cáo đối phương bùng hẹn sau giờ hẹn)
      if (params.transition === 'FLAG_NO_SHOW') {
        if (appt.status !== 'CONFIRMED_RESERVED') {
          return actionErr(
            'CONFLICT',
            'Chỉ có thể báo cáo bùng hẹn cho lịch hẹn đã xác nhận.'
          );
        }
        if (now.getTime() < appt.meetupScheduledAt.getTime()) {
          return actionErr(
            'VALIDATION_ERROR',
            'Chưa đến giờ hẹn nên chưa thể báo cáo đối phương bùng hẹn.'
          );
        }

        const absentUserId = isSeller ? appt.buyerId : appt.sellerId;

        try {
          const { refundAppointmentStakeIfAnyInTx } = await import(
            '@/services/camcoin.service'
          );
          await refundAppointmentStakeIfAnyInTx(tx, appt.id, 'NO_SHOW_FLAGGED');
        } catch {
          // Phase 6 fallback
        }

        await tx
          .update(meetupAppointments)
          .set({
            status: 'NO_SHOW_FLAGGED',
            noShowReportedBy: params.actorUserId,
            updatedAt: now,
          })
          .where(eq(meetupAppointments.id, appt.id));

        await tx
          .update(users)
          .set({
            noShowFlags: sql`${users.noShowFlags} + 1`,
            updatedAt: now,
          })
          .where(eq(users.id, absentUserId));

        await tx
          .update(listings)
          .set({
            status: 'ACTIVE',
            updatedAt: now,
          })
          .where(eq(listings.id, listing.id));

        invalidateListingCaches(listing.slug);
        recordTelemetryEvent('appointment.no_show_flagged');

        return actionOk({
          appointmentId: appt.id,
          newStatus: 'NO_SHOW_FLAGGED',
        });
      }

      return actionErr(
        'VALIDATION_ERROR',
        'Hành động chuyển trạng thái không hợp lệ.'
      );
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    if (msg.includes('uniq_active_reserved_listing')) {
      return actionErr(
        'CONFLICT',
        'Món đồ này vừa được giữ chỗ bởi một lịch hẹn khác (Partial Unique Index).'
      );
    }
    if (msg.startsWith('CAMCOIN_ERROR:')) {
      return actionErr('CONFLICT', msg.replace('CAMCOIN_ERROR:', '').trim());
    }
    throw err;
  }
}

/**
 * Chốt chặn #4: Click-to-Reveal Phone phía Server (AES-256-GCM + Anti-IDOR + Rate-Limit + Audit Log).
 * Tuyệt đối KHÔNG lưu SĐT plaintext vào messages.content, Realtime payload hay props khởi tạo trang.
 */
export async function revealAppointmentPhoneForParticipant(params: {
  actorUserId: string;
  appointmentId: string;
  clientIp?: string;
  database?: AppDatabase;
  now?: Date;
}): Promise<
  ActionResult<{
    appointmentId: string;
    counterpartyName: string;
    phone: string;
    maskedPhone: string;
    revealedAtIso: string;
    revealCount: number;
  }>
> {
  const database = params.database ?? db;
  const now = params.now ?? new Date();

  const parsedId = appointmentIdSchema.safeParse(params.appointmentId);
  if (!parsedId.success) {
    return actionErr('VALIDATION_ERROR', 'Mã lịch hẹn không hợp lệ.');
  }

  // 1. Rate-limit chống thu thập hàng loạt SĐT
  const perApptRl = await consumeRateLimit({
    key: `phone_reveal:${params.actorUserId}:${parsedId.data}`,
    limit: 5,
    windowSeconds: 15 * 60,
    database,
    now,
  });
  if (!perApptRl.allowed) {
    metric('campass.phone_reveal.requests', 1, { outcome: 'rate_limited' });
    return actionErr(
      'RATE_LIMITED',
      'Bạn đã yêu cầu xem SĐT quá nhiều lần trong 15 phút. Vui lòng thử lại sau.'
    );
  }

  const perUserRl = await consumeRateLimit({
    key: `phone_reveal_user:${params.actorUserId}`,
    limit: 20,
    windowSeconds: 3600,
    database,
    now,
  });
  if (!perUserRl.allowed) {
    metric('campass.phone_reveal.requests', 1, { outcome: 'rate_limited' });
    return actionErr(
      'RATE_LIMITED',
      'Bạn đã vượt quá giới hạn xem SĐT trong giờ. Vui lòng thử lại sau.'
    );
  }

  // 2. Xác thực đúng 2 bên tham gia & kiểm tra trạng thái CONFIRMED_RESERVED trong transaction
  return database.transaction(async (tx) => {
    const apptRows = await tx
      .select()
      .from(meetupAppointments)
      .where(eq(meetupAppointments.id, parsedId.data))
      .for('update');

    const appt = apptRows[0];
    if (!appt) {
      return actionErr('VALIDATION_ERROR', 'Lịch hẹn không tồn tại.');
    }

    const isBuyer = appt.buyerId === params.actorUserId;
    const isSeller = appt.sellerId === params.actorUserId;
    if (!isBuyer && !isSeller) {
      metric('campass.phone_reveal.requests', 1, { outcome: 'forbidden' });
      return actionErr(
        'FORBIDDEN',
        'Bạn không phải thành viên của lịch hẹn này nên không có quyền xem SĐT.'
      );
    }

    if (appt.status !== 'CONFIRMED_RESERVED') {
      metric('campass.phone_reveal.requests', 1, { outcome: 'conflict' });
      return actionErr(
        'CONFLICT',
        'Số điện thoại chỉ được mở xem khi lịch hẹn đang ở trạng thái Đã chốt (CONFIRMED_RESERVED).'
      );
    }

    const counterpartyId = isBuyer ? appt.sellerId : appt.buyerId;
    const cpRows = await tx
      .select({
        id: users.id,
        fullName: users.fullName,
        phoneEncrypted: users.phoneEncrypted,
        deletedAt: users.deletedAt,
      })
      .from(users)
      .where(eq(users.id, counterpartyId))
      .limit(1);

    const cp = cpRows[0];
    if (!cp || cp.deletedAt || !cp.phoneEncrypted) {
      return actionErr(
        'VALIDATION_ERROR',
        'Đối phương chưa cập nhật số điện thoại liên hệ — vui lòng trao đổi trong phòng chat.'
      );
    }

    let decryptedPhone: string;
    try {
      decryptedPhone = decryptSensitiveText(cp.phoneEncrypted);
    } catch {
      return actionErr(
        'INTERNAL_ERROR',
        'Không thể giải mã SĐT liên hệ lúc này. Vui lòng liên hệ qua phòng chat.'
      );
    }

    const viewerRole: 'BUYER' | 'SELLER' = isBuyer ? 'BUYER' : 'SELLER';
    const revealedAtIso = now.toISOString();
    const clientIpHash = hmacSha256Hex(
      params.clientIp ?? 'unknown',
      'phone_reveal_ip_audit'
    ).slice(0, 16);

    const existingLog = Array.isArray(appt.phoneRevealAuditLog)
      ? appt.phoneRevealAuditLog
      : [];
    const nextLog: PhoneRevealAuditEntry[] = [
      ...existingLog.slice(-(MAX_PHONE_REVEAL_AUDIT_ENTRIES - 1)),
      {
        actorUserId: params.actorUserId,
        viewerRole,
        revealedAtIso,
        clientIpHash,
      },
    ];
    const nextRevealCount = Number(appt.phoneRevealCount ?? 0) + 1;

    await tx
      .update(meetupAppointments)
      .set({
        phoneRevealCount: nextRevealCount,
        phoneLastRevealedAt: now,
        phoneLastRevealedBy: params.actorUserId,
        phoneRevealAuditLog: nextLog,
        updatedAt: now,
      })
      .where(eq(meetupAppointments.id, appt.id));

    recordTelemetryEvent('appointment.phone_revealed', {
      viewerRole,
    });
    metric('campass.phone_reveal.requests', 1, {
      outcome: 'success',
      viewerRole,
    });

    return actionOk({
      appointmentId: appt.id,
      counterpartyName: cp.fullName,
      phone: decryptedPhone,
      maskedPhone: maskVietnamPhone(decryptedPhone),
      revealedAtIso,
      revealCount: nextRevealCount,
    });
  });
}

/**
 * Lấy chi tiết lịch hẹn có kiểm tra quyền sở hữu chống IDOR.
 * Chốt chặn #4: KHÔNG BAO GIỜ giải mã hay trả SĐT plaintext trong props khởi tạo trang!
 * SĐT chỉ được giải mã khi người dùng bấm nút "Xem SĐT liên hệ" qua `revealAppointmentPhoneAction`.
 */
export async function getAppointmentDetailForParticipant(
  viewerUserId: string,
  appointmentId: string,
  database: AppDatabase = db
) {
  const rows = await database
    .select({
      appointment: meetupAppointments,
      listing: listings,
      landmark: hanoiLandmarks,
    })
    .from(meetupAppointments)
    .innerJoin(listings, eq(meetupAppointments.listingId, listings.id))
    .innerJoin(
      hanoiLandmarks,
      eq(meetupAppointments.meetupLandmarkId, hanoiLandmarks.id)
    )
    .where(eq(meetupAppointments.id, appointmentId))
    .limit(1);

  const row = rows[0];
  if (!row) {
    return null;
  }

  const isBuyer = row.appointment.buyerId === viewerUserId;
  const isSeller = row.appointment.sellerId === viewerUserId;
  if (!isBuyer && !isSeller) {
    // 0 IDOR: người thứ 3 tuyệt đối không đọc được lịch hẹn hoặc metadata
    return null;
  }

  const [buyerRows, sellerRows] = await Promise.all([
    database
      .select()
      .from(users)
      .where(eq(users.id, row.appointment.buyerId))
      .limit(1),
    database
      .select()
      .from(users)
      .where(eq(users.id, row.appointment.sellerId))
      .limit(1),
  ]);

  const buyer = buyerRows[0]!;
  const seller = sellerRows[0]!;
  const counterparty = isBuyer ? seller : buyer;

  const hasCounterpartyPhone = Boolean(
    counterparty.phoneEncrypted && counterparty.phoneEncrypted.trim().length > 0
  );
  const canRevealCounterpartyPhone =
    row.appointment.status === 'CONFIRMED_RESERVED' && hasCounterpartyPhone;

  // Chỉ hiển thị mã PIN giải mã cho NGƯỜI MUA khi lịch hẹn đang CONFIRMED_RESERVED để đọc tại điểm hẹn
  let buyerHandoverPinToReadInPerson: string | null = null;
  let stakedCamcoinEach = Number(row.appointment.stakedCamcoinEach ?? 0);
  try {
    const colCheck = extractQueryRows<{ column_name: string }>(
      await database.execute(sql`
        SELECT column_name
        FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'meetup_appointments'
          AND column_name = 'handover_pin_encrypted'
      `)
    );
    if (colCheck.length > 0) {
      const pinRes = extractQueryRows<{
        handover_pin_encrypted: string | null;
        staked_camcoin_each: number;
      }>(
        await database.execute(sql`
          SELECT handover_pin_encrypted, staked_camcoin_each
          FROM public.meetup_appointments
          WHERE id = ${appointmentId}::uuid
        `)
      );
      stakedCamcoinEach = Number(pinRes[0]?.staked_camcoin_each ?? 0);
      if (
        isBuyer &&
        row.appointment.status === 'CONFIRMED_RESERVED' &&
        pinRes[0]?.handover_pin_encrypted
      ) {
        buyerHandoverPinToReadInPerson = decryptSensitiveText(
          pinRes[0].handover_pin_encrypted
        );
      }
    }
  } catch {
    // Ignore prior to Phase 8
  }

  const involvesMinor1617 =
    evaluateDynamicAgeTier(buyer.dateOfBirth) === 'MINOR_16_17' ||
    evaluateDynamicAgeTier(seller.dateOfBirth) === 'MINOR_16_17';

  const effectivePriceVnd = Math.max(
    row.appointment.agreedReferencePriceVnd,
    row.listing.priceVnd
  );
  const requiresPinForCompletion =
    involvesMinor1617 ||
    effectivePriceVnd > ONE_TAP_HANDOVER_MAX_PRICE_VND ||
    stakedCamcoinEach > 0;

  return {
    appointment: row.appointment,
    listing: row.listing,
    landmark: row.landmark,
    viewerRole: isBuyer ? ('BUYER' as const) : ('SELLER' as const),
    involvesMinor1617,
    requiresPinForCompletion,
    buyerConfirmedPassedAt: row.appointment.buyerConfirmedPassedAt,
    sellerConfirmedPassedAt: row.appointment.sellerConfirmedPassedAt,
    buyer: {
      id: buyer.id,
      username: buyer.username,
      fullName: buyer.fullName,
      isEduVerified: buyer.isEduVerified,
    },
    seller: {
      id: seller.id,
      username: seller.username,
      fullName: seller.fullName,
      isEduVerified: seller.isEduVerified,
    },
    hasCounterpartyPhone,
    canRevealCounterpartyPhone,
    phoneRevealCount: Number(row.appointment.phoneRevealCount ?? 0),
    stakedCamcoinEach,
    buyerHandoverPinToReadInPerson,
  };
}

export async function listAppointmentsForUser(
  userId: string,
  database: AppDatabase = db
) {
  return database
    .select({
      id: meetupAppointments.id,
      appointmentCode: meetupAppointments.appointmentCode,
      status: meetupAppointments.status,
      agreedReferencePriceVnd: meetupAppointments.agreedReferencePriceVnd,
      meetupScheduledAt: meetupAppointments.meetupScheduledAt,
      buyerId: meetupAppointments.buyerId,
      sellerId: meetupAppointments.sellerId,
      listingTitle: listings.title,
      listingSlug: listings.slug,
      landmarkName: hanoiLandmarks.shortName,
    })
    .from(meetupAppointments)
    .innerJoin(listings, eq(meetupAppointments.listingId, listings.id))
    .innerJoin(
      hanoiLandmarks,
      eq(meetupAppointments.meetupLandmarkId, hanoiLandmarks.id)
    )
    .where(
      or(
        eq(meetupAppointments.buyerId, userId),
        eq(meetupAppointments.sellerId, userId)
      )
    )
    .orderBy(desc(meetupAppointments.createdAt));
}
