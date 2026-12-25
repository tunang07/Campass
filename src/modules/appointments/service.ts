import 'server-only';

import crypto from 'node:crypto';
import { metric } from '@/lib/telemetry';
import {
  and,
  desc,
  eq,
  gt,
  gte,
  inArray,
  isNull,
  lte,
  ne,
  or,
  sql,
} from 'drizzle-orm';
import { z } from 'zod';
import { db, type AppDatabase } from '@/db';
import { ensureDatabaseReady } from '@/db/ensure-ready';
import {
  categories,
  conversations,
  giveawayClaims,
  hanoiLandmarks,
  listings,
  meetupAppointments,
  messages,
  outboxEvents,
  phoneRevealAuditLogs,
  priceOffers,
  users,
  type PhoneRevealAuditEntry,
  type SpotCheckInProofMeta,
} from '@/db/schema';
import {
  computePriceOfferExpiresAt,
  getActivePriceOfferForListingBuyer,
} from '@/modules/catalog';
import {
  checkMinorAppointmentCompliance,
  evaluateDynamicAgeTier,
} from '@/lib/age-guard';
import { invalidateListingCaches } from '@/lib/cache';
import {
  buildAppointmentHandoverPinAad,
  buildUserPhoneAad,
  decryptSensitiveText,
  encryptSensitiveText,
  hmacSha256Hex,
  isLegacyUnboundPiiV1Allowed,
  maskVietnamPhone,
  verifyEncryptedPin,
} from '@/lib/crypto';
import { evaluateGiveawayEarlyAccess } from '@/lib/early-access-guard';
import { consumeRateLimit } from '@/lib/rate-limit';
import { captureServerException, recordTelemetryEvent } from '@/lib/telemetry';
import {
  toAppointmentActorDTO,
  toAppointmentDetailActorDTO,
  type AppointmentDetailActorDto,
  type AppointmentTransitionActorDto,
} from './dto';
import { cancelPendingSiblingAppointmentsInTx } from './helpers';
import { buildBuyerHandshakeQrForViewer } from './qr-handshake';
import { enqueueOutboxEvent, OUTBOX_TOPICS } from '@/lib/outbox';
import {
  applyDealCompletedMannerTempInTx,
  applyLateCancelMannerTempPenaltyInTx,
  applyNoShowMannerTempPenaltyInTx,
  canClaimGiveaway,
  LATE_CANCEL_1H_TO_3H_MANNER_TEMP_PENALTY,
  LATE_CANCEL_UNDER_1H_MANNER_TEMP_PENALTY,
} from '@/modules/trust';
import {
  lockAppointmentStakeInTx,
  refundAppointmentStakeIfAnyInTx,
  settleCompletedAppointmentCamCoinInTx,
  settleLateCancelSlashedStakeInTx,
  settleNoShowAppointmentStakeInTx,
} from '@/modules/camcoin';
import { verifyAndAttachMediaAssetsInTx } from '@/modules/media';
import { actionErr, actionOk, type ActionResult } from '@/types/actions';

function hasVerifiedPhysicalCheckIn(
  proof: SpotCheckInProofMeta | null | undefined
): boolean {
  if (!proof) {
    return false;
  }
  if (proof.method === 'LANDMARK_GEOFENCE') {
    return proof.verifiedWithinRadius === true;
  }
  if (proof.method === 'PHOTO_ASSET') {
    return (
      typeof proof.proofAssetId === 'string' &&
      proof.proofAssetId.trim().length > 0
    );
  }
  return false;
}

export const THREE_HOURS_MS = 3 * 60 * 60 * 1000;
export const EARLIEST_HANDOVER_LEAD_MS = 2 * 60 * 60 * 1000;
export const ONE_HOUR_MS = 60 * 60 * 1000;
export const CHECK_IN_EARLY_LEAD_MS = 15 * 60 * 1000;
export const CHECK_IN_MAX_LATE_MS = 2 * 60 * 60 * 1000;
export const NO_SHOW_GRACE_PERIOD_MS = 20 * 60 * 1000;
export const NO_SHOW_APPEAL_WINDOW_MS = 24 * 60 * 60 * 1000;
export const MAX_CHECK_IN_GEOFENCE_METERS = 500;
export const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;
export const ONE_TAP_HANDOVER_MAX_PRICE_VND = 150_000;
export const MAX_PHONE_REVEAL_AUDIT_ENTRIES = 20;

function computeHaversineDistanceMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  return 2 * 6_371_000 * Math.asin(Math.min(1, Math.sqrt(a)));
}

const appointmentIdSchema = z.string().uuid('Mã lịch hẹn không hợp lệ.');

type AppointmentTx = Parameters<Parameters<AppDatabase['transaction']>[0]>[0];

/**
 * Giải phóng nguyên tử `giveaway_claims` của `(listingId, buyerId)` và mở khóa `listings.status`
 * từ `RESERVED` về `ACTIVE` khi không còn lịch hẹn `CONFIRMED_RESERVED` hoặc `HOLDING` còn hạn nào khác.
 * Bắt buộc gọi sau khi dòng `meetup_appointments` và `listings` đã được khóa `FOR UPDATE`.
 */
async function releaseGiveawayClaimsAndUnlockListingInTx(
  tx: AppointmentTx,
  params: {
    appointmentId: string;
    listing: typeof listings.$inferSelect;
    buyerId: string;
    now: Date;
  }
): Promise<{ unlocked: boolean }> {
  await tx
    .update(giveawayClaims)
    .set({
      status: 'CANCELLED',
      releasedAt: params.now,
    })
    .where(
      and(
        eq(giveawayClaims.listingId, params.listing.id),
        eq(giveawayClaims.claimerId, params.buyerId),
        inArray(giveawayClaims.status, ['CONVERTED_TO_APPOINTMENT', 'HOLDING'])
      )
    );

  await tx
    .update(giveawayClaims)
    .set({
      status: 'EXPIRED_RELEASED',
      releasedAt: params.now,
    })
    .where(
      and(
        eq(giveawayClaims.listingId, params.listing.id),
        eq(giveawayClaims.status, 'HOLDING'),
        lte(giveawayClaims.expiresAt, params.now)
      )
    );

  if (params.listing.status !== 'RESERVED') {
    return { unlocked: false };
  }

  const [otherConfirmedRows, otherActiveHoldRows] = await Promise.all([
    tx
      .select({ id: meetupAppointments.id })
      .from(meetupAppointments)
      .where(
        and(
          eq(meetupAppointments.listingId, params.listing.id),
          eq(meetupAppointments.status, 'CONFIRMED_RESERVED'),
          ne(meetupAppointments.id, params.appointmentId)
        )
      )
      .limit(1),
    tx
      .select({ id: giveawayClaims.id })
      .from(giveawayClaims)
      .where(
        and(
          eq(giveawayClaims.listingId, params.listing.id),
          eq(giveawayClaims.status, 'HOLDING'),
          gt(giveawayClaims.expiresAt, params.now)
        )
      )
      .limit(1),
  ]);

  if (otherConfirmedRows.length === 0 && otherActiveHoldRows.length === 0) {
    await tx
      .update(listings)
      .set({
        status: 'ACTIVE',
        updatedAt: params.now,
      })
      .where(eq(listings.id, params.listing.id));
    return { unlocked: true };
  }

  return { unlocked: false };
}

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
    if (existingIdem[0].buyerId !== params.buyerId) {
      return actionErr(
        'CONFLICT',
        'Mã định danh lịch hẹn này đã được sử dụng. Vui lòng thử lại.'
      );
    }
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

  let buyerHoldsActiveGiveawayClaim = false;
  if (bundle.listing.isGiveaway) {
    const activeHoldRows = await database
      .select({ id: giveawayClaims.id })
      .from(giveawayClaims)
      .where(
        and(
          eq(giveawayClaims.listingId, bundle.listing.id),
          eq(giveawayClaims.claimerId, params.buyerId),
          eq(giveawayClaims.status, 'HOLDING'),
          gt(giveawayClaims.expiresAt, now)
        )
      )
      .limit(1);
    buyerHoldsActiveGiveawayClaim = activeHoldRows.length > 0;
  }

  if (
    bundle.listing.status !== 'ACTIVE' &&
    !(bundle.listing.status === 'RESERVED' && buyerHoldsActiveGiveawayClaim)
  ) {
    return actionErr(
      'CONFLICT',
      'Món đồ này hiện đã có người đặt hẹn giữ chỗ hoặc đã pass xong.'
    );
  }

  const [buyerRows, landmarkRows] = await Promise.all([
    database
      .select({
        id: users.id,
        deletedAt: users.deletedAt,
        isBanned: users.isBanned,
        mannerTempCelsius: users.mannerTempCelsius,
        isEduVerified: users.isEduVerified,
        trustScore: users.trustScore,
        completedPassesCount: users.completedPassesCount,
        noShowFlags: users.noShowFlags,
        dateOfBirth: users.dateOfBirth,
      })
      .from(users)
      .where(eq(users.id, params.buyerId))
      .limit(1),
    database
      .select({
        id: hanoiLandmarks.id,
        name: hanoiLandmarks.name,
        shortName: hanoiLandmarks.shortName,
        safeSpotHint: hanoiLandmarks.safeSpotHint,
        isMinorSafeSpot: hanoiLandmarks.isMinorSafeSpot,
      })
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

  // 2.5. Chốt chặn #2: Cổng "Anti-Scalper Early Access 0đ 15 phút" & Nhiệt độ uy tín >= 34.0°C tại tầng Server
  if (bundle.listing.isGiveaway && !canClaimGiveaway(buyer.mannerTempCelsius)) {
    return actionErr(
      'FORBIDDEN',
      'Tài khoản có nhiệt độ uy tín dưới 34.0°C hiện bị hạn chế đặt nhận đồ tặng 0đ. Hãy hoàn tất giao dịch đúng hẹn để nâng nhiệt độ uy tín!'
    );
  }

  if (!buyerHoldsActiveGiveawayClaim) {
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
  }

  let agreedPrice: number;
  if (bundle.listing.isGiveaway || bundle.listing.priceVnd === 0) {
    agreedPrice = 0;
  } else {
    const activeOffer = await getActivePriceOfferForListingBuyer(database, {
      listingId: bundle.listing.id,
      buyerId: buyer.id,
      now,
    });
    const acceptedOffer =
      activeOffer &&
      (activeOffer.status === 'ACCEPTED' ||
        activeOffer.status === 'AUTO_ACCEPTED')
        ? activeOffer
        : null;

    if (acceptedOffer) {
      if (
        params.agreedReferencePriceVnd === undefined ||
        params.agreedReferencePriceVnd === bundle.listing.priceVnd ||
        params.agreedReferencePriceVnd === acceptedOffer.offeredPriceVnd
      ) {
        agreedPrice = acceptedOffer.offeredPriceVnd;
      } else {
        return actionErr(
          'VALIDATION_ERROR',
          'Mức giá tham chiếu không khớp với đề nghị trả giá đã được duyệt.'
        );
      }
    } else if (params.agreedReferencePriceVnd === undefined) {
      agreedPrice = bundle.listing.priceVnd;
    } else if (params.agreedReferencePriceVnd < bundle.listing.priceVnd) {
      return actionErr(
        'FORBIDDEN',
        'Không thể đặt lịch hẹn thấp hơn giá niêm yết khi chưa có đề nghị trả giá được người bán chấp nhận.'
      );
    } else if (params.agreedReferencePriceVnd > bundle.listing.priceVnd) {
      return actionErr(
        'VALIDATION_ERROR',
        'Giá hẹn gặp không được cao hơn giá niêm yết của tin đăng.'
      );
    } else {
      agreedPrice = bundle.listing.priceVnd;
    }
  }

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

  let createdOutcome:
    | { ok: true; row: typeof meetupAppointments.$inferSelect }
    | { ok: false; error: ActionResult<never> };

  try {
    createdOutcome = await database.transaction(
      async (
        tx
      ): Promise<
        | { ok: true; row: typeof meetupAppointments.$inferSelect }
        | { ok: false; error: ActionResult<never> }
      > => {
        // Khóa dòng listings FOR UPDATE trong transaction để chống TOCTOU race khi tin vừa bị giữ chỗ hoặc gỡ
        const lockedListingRows = await tx
          .select()
          .from(listings)
          .where(and(eq(listings.id, bundle.listing.id), isNull(listings.deletedAt)))
          .limit(1)
          .for('update');

        const lockedListing = lockedListingRows[0];
        if (!lockedListing) {
          return {
            ok: false,
            error: actionErr('VALIDATION_ERROR', 'Tin đăng không tồn tại hoặc đã bị gỡ.'),
          };
        }

        if (
          !lockedListing.isGiveaway &&
          lockedListing.priceVnd > 0 &&
          agreedPrice < lockedListing.priceVnd
        ) {
          const txAcceptedRows = await tx
            .select({
              id: priceOffers.id,
              offeredPriceVnd: priceOffers.offeredPriceVnd,
              status: priceOffers.status,
              createdAt: priceOffers.createdAt,
              respondedAt: priceOffers.respondedAt,
            })
            .from(priceOffers)
            .where(
              and(
                eq(priceOffers.listingId, lockedListing.id),
                eq(priceOffers.buyerId, buyer.id),
                inArray(priceOffers.status, ['ACCEPTED', 'AUTO_ACCEPTED'])
              )
            )
            .orderBy(desc(priceOffers.createdAt))
            .limit(5);

          const validAcceptedInTx = txAcceptedRows.find(
            (row) =>
              row.offeredPriceVnd === agreedPrice &&
              computePriceOfferExpiresAt(row).getTime() > now.getTime()
          );
          if (!validAcceptedInTx) {
            return {
              ok: false,
              error: actionErr(
                'FORBIDDEN',
                'Đề nghị trả giá của bạn đã hết hạn hoặc không hợp lệ.'
              ),
            };
          }
        }

        let convertedClaimCount = 0;
        if (lockedListing.isGiveaway) {
          const convertedClaims = await tx
            .update(giveawayClaims)
            .set({
              status: 'CONVERTED_TO_APPOINTMENT',
            })
            .where(
              and(
                eq(giveawayClaims.listingId, lockedListing.id),
                eq(giveawayClaims.claimerId, buyer.id),
                eq(giveawayClaims.status, 'HOLDING'),
                gt(giveawayClaims.expiresAt, now)
              )
            )
            .returning({ id: giveawayClaims.id });
          convertedClaimCount = convertedClaims.length;
        }

        if (
          lockedListing.status !== 'ACTIVE' &&
          !(
            lockedListing.status === 'RESERVED' &&
            lockedListing.isGiveaway &&
            convertedClaimCount > 0
          )
        ) {
          return {
            ok: false,
            error: actionErr(
              'CONFLICT',
              lockedListing.isGiveaway
                ? 'Suất giữ chỗ 15 phút của bạn đã hết hạn hoặc tin đăng đã được giữ chỗ.'
                : 'Món đồ này hiện đã có người đặt hẹn giữ chỗ hoặc đã pass xong.'
            ),
          };
        }

        const coverUrlSnapshot = lockedListing.images[0]?.url ?? null;

        const inserted = await tx
          .insert(meetupAppointments)
          .values({
            appointmentCode,
            listingId: lockedListing.id,
            buyerId: buyer.id,
            sellerId: bundle.seller.id,
            agreedReferencePriceVnd: agreedPrice,
            buyerStakeConsent: Boolean(params.stakeCamCoin),
            listingTitleSnapshot: lockedListing.title,
            listingPriceVndSnapshot: lockedListing.priceVnd,
            listingCoverUrlSnapshot: coverUrlSnapshot,
            landmarkNameSnapshot: landmark.name,
            landmarkSafeSpotHintSnapshot: landmark.safeSpotHint,
            status: 'PENDING_ACCEPT',
            meetupLandmarkId: landmark.id,
            meetupLocationNote: params.meetupLocationNote?.trim() || null,
            meetupScheduledAt: params.meetupScheduledAt,
            idempotencyKey: idemKey,
          })
          .returning();

        const proposalContent = `Đã gửi lời mời hẹn xem đồ #${appointmentCode} tại ${landmark.shortName}.`;
        const proposalPreview = proposalContent.slice(0, 140);

        const convRows = await tx
          .insert(conversations)
          .values({
            listingId: lockedListing.id,
            buyerId: buyer.id,
            sellerId: bundle.seller.id,
            lastMessageAt: now,
            lastMessagePreview: proposalPreview,
            lastMessageSenderId: buyer.id,
            unreadCountSeller: 1,
          })
          .onConflictDoUpdate({
            target: [conversations.listingId, conversations.buyerId],
            set: {
              lastMessageAt: now,
              lastMessagePreview: proposalPreview,
              lastMessageSenderId: buyer.id,
              unreadCountSeller: sql`${conversations.unreadCountSeller} + 1`,
            },
          })
          .returning();

        const conv = convRows[0];
        if (conv) {
          // Tuyệt đối chỉ lưu appointmentId + metadata công khai vào messages (KHÔNG bao giờ lưu SĐT plaintext!)
          await tx.insert(messages).values({
            conversationId: conv.id,
            senderId: buyer.id,
            messageType: 'MEETUP_PROPOSAL',
            content: proposalContent,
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

        const createdRow = inserted[0]!;

        await enqueueOutboxEvent(tx, {
          topic: OUTBOX_TOPICS.APPOINTMENT_NOTIFY,
          aggregateId: createdRow.id,
          idempotencyKey: `appt-notify:created:${createdRow.id}`,
          payload: {
            appointmentId: createdRow.id,
            eventType: 'CREATED',
          },
        });

        return { ok: true, row: createdRow };
      }
    );
  } catch (err) {
    const pgCode =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code?: unknown }).code ?? '')
        : '';
    const errMsg = err instanceof Error ? err.message : '';
    if (pgCode === '23505' || errMsg.includes('idempotency_key')) {
      const racedRows = await database
        .select()
        .from(meetupAppointments)
        .where(
          and(
            eq(meetupAppointments.idempotencyKey, idemKey),
            eq(meetupAppointments.buyerId, params.buyerId)
          )
        )
        .limit(1);
      if (racedRows[0]) {
        return actionOk({
          appointmentId: racedRows[0].id,
          appointmentCode: racedRows[0].appointmentCode,
          status: racedRows[0].status,
        });
      }
      return actionErr(
        'CONFLICT',
        'Yêu cầu đặt lịch hẹn bị trùng lặp, vui lòng tải lại trang và thử lại.'
      );
    }
    throw err;
  }

  if (!createdOutcome.ok) {
    return createdOutcome.error;
  }

  const created = createdOutcome.row;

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
  | 'FLAG_NO_SHOW'
  | 'PROPOSE_RESCHEDULE'
  | 'ACCEPT_RESCHEDULE'
  | 'DECLINE_RESCHEDULE'
  | 'CHECK_IN_AT_SPOT'
  | 'APPEAL_NO_SHOW';

export type AppointmentTransitionOutcome = AppointmentTransitionActorDto;

export async function transitionAppointmentState(params: {
  actorUserId: string;
  appointmentId: string;
  transition: AppointmentTransitionAction;
  handoverPinInput?: string;
  enableCamCoinStakeOnAccept?: boolean;
  proposedScheduledAt?: Date;
  checkInProofAssetId?: string;
  checkInClientLat?: number;
  checkInClientLng?: number;
  noShowAppealNote?: string;
  database?: AppDatabase;
  now?: Date;
}): Promise<ActionResult<AppointmentTransitionOutcome>> {
  const database = params.database ?? db;
  const now = params.now ?? new Date();

  const parsedApptId = appointmentIdSchema.safeParse(params.appointmentId);
  if (!parsedApptId.success) {
    return actionErr('VALIDATION_ERROR', 'Mã lịch hẹn không hợp lệ.');
  }

  let slugToInvalidateAfterCommit: string | null = null;

  try {
    const txOutcome = await database.transaction(async (tx) => {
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
            isBanned: users.isBanned,
            deletedAt: users.deletedAt,
          })
          .from(users)
          .where(eq(users.id, appt.buyerId))
          .limit(1),
        tx
          .select({
            id: users.id,
            dateOfBirth: users.dateOfBirth,
            isBanned: users.isBanned,
            deletedAt: users.deletedAt,
          })
          .from(users)
          .where(eq(users.id, appt.sellerId))
          .limit(1),
        tx
          .select({
            id: hanoiLandmarks.id,
            name: hanoiLandmarks.name,
            isMinorSafeSpot: hanoiLandmarks.isMinorSafeSpot,
            lat: hanoiLandmarks.lat,
            lng: hanoiLandmarks.lng,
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
        appt.listingPriceVndSnapshot ?? listing.priceVnd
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
        if (listing.deletedAt !== null) {
          return actionErr(
            'CONFLICT',
            'Tin đăng đã bị gỡ nên không thể xác nhận giữ chỗ.'
          );
        }
        if (
          !buyerParty ||
          buyerParty.isBanned ||
          buyerParty.deletedAt !== null ||
          !sellerParty ||
          sellerParty.isBanned ||
          sellerParty.deletedAt !== null
        ) {
          return actionErr(
            'FORBIDDEN',
            'Một trong hai tài khoản tham gia lịch hẹn hiện không còn hoạt động.'
          );
        }
        if (appt.meetupScheduledAt.getTime() <= now.getTime()) {
          return actionErr(
            'CONFLICT',
            'Thời gian hẹn gặp của đề xuất này đã trôi qua, không thể xác nhận giữ chỗ. Vui lòng tạo lịch hẹn mới.'
          );
        }
        if (params.enableCamCoinStakeOnAccept && !appt.buyerStakeConsent) {
          return actionErr(
            'FORBIDDEN',
            'Người mua chưa đồng ý đặt cọc CamCoin khi tạo lịch hẹn này. Không thể đơn phương khóa CamCoin của đối phương.'
          );
        }
        let allowedBecauseBuyerGiveawayClaim = false;
        if (listing.status === 'RESERVED' && listing.isGiveaway) {
          const [buyerClaims, otherConfirmed] = await Promise.all([
            tx
              .select({ id: giveawayClaims.id })
              .from(giveawayClaims)
              .where(
                and(
                  eq(giveawayClaims.listingId, listing.id),
                  eq(giveawayClaims.claimerId, appt.buyerId),
                  inArray(giveawayClaims.status, [
                    'HOLDING',
                    'CONVERTED_TO_APPOINTMENT',
                  ])
                )
              )
              .limit(1),
            tx
              .select({ id: meetupAppointments.id })
              .from(meetupAppointments)
              .where(
                and(
                  eq(meetupAppointments.listingId, listing.id),
                  eq(meetupAppointments.status, 'CONFIRMED_RESERVED'),
                  ne(meetupAppointments.id, appt.id)
                )
              )
              .limit(1),
          ]);
          allowedBecauseBuyerGiveawayClaim =
            buyerClaims.length > 0 && otherConfirmed.length === 0;
        }

        if (listing.status !== 'ACTIVE' && !allowedBecauseBuyerGiveawayClaim) {
          return actionErr(
            'CONFLICT',
            'Tin đăng này đã được giữ chỗ bởi một lịch hẹn khác.'
          );
        }

        if (listing.isGiveaway) {
          await tx
            .update(giveawayClaims)
            .set({ status: 'CONVERTED_TO_APPOINTMENT' })
            .where(
              and(
                eq(giveawayClaims.listingId, listing.id),
                eq(giveawayClaims.claimerId, appt.buyerId),
                eq(giveawayClaims.status, 'HOLDING'),
                gt(giveawayClaims.expiresAt, now)
              )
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
          aad: buildAppointmentHandoverPinAad(appt.id),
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
          await lockAppointmentStakeInTx(tx, {
            appointmentId: appt.id,
            buyerId: appt.buyerId,
            sellerId: appt.sellerId,
            stakeEach: 15,
            encryptedPin,
          });
        }

        // Bóc nhắc lịch hẹn 2 giờ & thông báo xác nhận ra Transactional Outbox
        const reminderAt = new Date(
          appt.meetupScheduledAt.getTime() - 2 * 60 * 60 * 1000
        );
        await enqueueOutboxEvent(tx, {
          topic: OUTBOX_TOPICS.APPOINTMENT_REMINDER_2H,
          aggregateId: appt.id,
          idempotencyKey: `appt-rem-2h:${appt.id}`,
          nextRetryAt: reminderAt,
          payload: {
            appointmentId: appt.id,
            appointmentCode: appt.appointmentCode,
            listingId: listing.id,
            buyerId: appt.buyerId,
            sellerId: appt.sellerId,
            meetupScheduledAtIso: appt.meetupScheduledAt.toISOString(),
          },
        });

        await enqueueOutboxEvent(tx, {
          topic: OUTBOX_TOPICS.APPOINTMENT_NOTIFY,
          aggregateId: appt.id,
          idempotencyKey: `appt-notify:confirmed:${appt.id}`,
          payload: {
            appointmentId: appt.id,
            eventType: 'CONFIRMED_RESERVED',
          },
        });

        slugToInvalidateAfterCommit = listing.slug;
        recordTelemetryEvent('appointment.confirmed');

        return actionOk(
          toAppointmentActorDTO({
            appointmentId: appt.id,
            newStatus: 'CONFIRMED_RESERVED',
            requiresPin:
              requiresPinByPolicy || Boolean(params.enableCamCoinStakeOnAccept),
          })
        );
      }

      // 2. CONFIRMED_RESERVED (hoặc PENDING_ACCEPT) -> CANCELLED_EARLY
      if (params.transition === 'CANCEL_EARLY') {
        const counterpartyUserId = isBuyer ? appt.sellerId : appt.buyerId;

        if (appt.status === 'PENDING_ACCEPT') {
          await tx
            .update(meetupAppointments)
            .set({ status: 'CANCELLED_EARLY', updatedAt: now })
            .where(eq(meetupAppointments.id, appt.id));

          await releaseGiveawayClaimsAndUnlockListingInTx(tx, {
            appointmentId: appt.id,
            listing,
            buyerId: appt.buyerId,
            now,
          });

          await enqueueOutboxEvent(tx, {
            topic: OUTBOX_TOPICS.APPOINTMENT_NOTIFY,
            aggregateId: appt.id,
            idempotencyKey: `appt-notify:cancelled:${appt.id}`,
            payload: {
              appointmentId: appt.id,
              eventType: 'CANCELLED_EARLY',
              cancelledByUserId: params.actorUserId,
              recipientUserId: counterpartyUserId,
            },
          });

          slugToInvalidateAfterCommit = listing.slug;
          recordTelemetryEvent('appointment.cancelled');

          return actionOk(
            toAppointmentActorDTO({
              appointmentId: appt.id,
              newStatus: 'CANCELLED_EARLY',
            })
          );
        }

        if (appt.status !== 'CONFIRMED_RESERVED') {
          return actionErr(
            'CONFLICT',
            'Chỉ có thể hủy sớm các lịch hẹn đang chờ hoặc đang giữ chỗ.'
          );
        }

        const timeRemainingMs = appt.meetupScheduledAt.getTime() - now.getTime();
        if (timeRemainingMs <= 0) {
          return actionErr(
            'CONFLICT',
            'Đã đến hoặc quá giờ hẹn nên không thể hủy lịch hẹn. Nếu đối phương không đến, hãy Check-in điểm hẹn và báo cáo sau 20 phút ân hạn.'
          );
        }

        // Đường cong cắt cọc CamCoin & phạt Manner Temp liên tục 3 vùng (0 vùng chết [T-3h, T-2h)):
        // - >= 3h: hoàn 100% cọc, 0 phạt
        // - [1h, 3h): cắt 30% cọc đền đối phương, phạt -0.4°C
        // - < 1h: cắt 100% cọc đền đối phương, phạt -1.5°C
        const isCancelUnder1h = timeRemainingMs < ONE_HOUR_MS;
        const isCancelBetween1hAnd3h =
          !isCancelUnder1h && timeRemainingMs < THREE_HOURS_MS;
        const isPenalizedLateCancel = isCancelUnder1h || isCancelBetween1hAnd3h;
        const slashRatio = isCancelUnder1h
          ? 1.0
          : isCancelBetween1hAnd3h
            ? 0.3
            : 0;

        if (appt.stakedCamcoinEach > 0 || isPenalizedLateCancel) {
          const orderedCancelPartyIds = Array.from(
            new Set([appt.buyerId, appt.sellerId])
          ).sort();
          for (const partyId of orderedCancelPartyIds) {
            await tx
              .select({ id: users.id })
              .from(users)
              .where(eq(users.id, partyId))
              .for('update');
          }
        }

        let slashedCamcoin = 0;
        if (appt.stakedCamcoinEach > 0) {
          if (slashRatio > 0) {
            const slashRes = await settleLateCancelSlashedStakeInTx(tx, {
              appointmentId: appt.id,
              stakedCamcoinEach: appt.stakedCamcoinEach,
              cancellerUserId: params.actorUserId,
              counterpartyUserId,
              slashRatio,
              reasonLabel: isCancelUnder1h
                ? 'Hủy dưới 1 tiếng trước giờ hẹn'
                : 'Hủy trong khoảng 1–3 tiếng trước giờ hẹn',
              now,
            });
            slashedCamcoin = slashRes.slashedCamcoin;
          } else {
            await refundAppointmentStakeIfAnyInTx(tx, appt.id, 'CANCELLED_EARLY');
          }
        }

        if (isPenalizedLateCancel) {
          await applyLateCancelMannerTempPenaltyInTx(tx, {
            actorUserId: params.actorUserId,
            counterpartyId: counterpartyUserId,
            appointmentId: appt.id,
            deltaCelsius: isCancelUnder1h
              ? LATE_CANCEL_UNDER_1H_MANNER_TEMP_PENALTY
              : LATE_CANCEL_1H_TO_3H_MANNER_TEMP_PENALTY,
            reason: isCancelUnder1h
              ? 'LATE_CANCEL_UNDER_1H'
              : 'LATE_CANCEL_1H_TO_3H',
            now,
          });
        }

        await tx
          .update(meetupAppointments)
          .set({
            status: 'CANCELLED_EARLY',
            proposedRescheduleAt: null,
            rescheduleProposedBy: null,
            updatedAt: now,
          })
          .where(eq(meetupAppointments.id, appt.id));

        await releaseGiveawayClaimsAndUnlockListingInTx(tx, {
          appointmentId: appt.id,
          listing,
          buyerId: appt.buyerId,
          now,
        });

        await enqueueOutboxEvent(tx, {
          topic: OUTBOX_TOPICS.APPOINTMENT_NOTIFY,
          aggregateId: appt.id,
          idempotencyKey: `appt-notify:cancelled:${appt.id}`,
          payload: {
            appointmentId: appt.id,
            eventType: 'CANCELLED_EARLY',
            cancelledByUserId: params.actorUserId,
            recipientUserId: counterpartyUserId,
          },
        });

        slugToInvalidateAfterCommit = listing.slug;
        recordTelemetryEvent('appointment.cancelled');

        return actionOk(
          toAppointmentActorDTO({
            appointmentId: appt.id,
            newStatus: 'CANCELLED_EARLY',
            slashedCamcoin,
          })
        );
      }

      // 3. CONFIRMED_RESERVED -> COMPLETED_PASSED
      // [P0-2 Hardened] Chặn hoàn tất khống từ xa trước khung giờ hẹn gặp trực tiếp (> 2 giờ trước meetup_scheduled_at)
      if (params.transition === 'COMPLETE_PASSED') {
        if (appt.status !== 'CONFIRMED_RESERVED') {
          return actionErr(
            'CONFLICT',
            'Lịch hẹn phải ở trạng thái CONFIRMED_RESERVED trước khi xác nhận hoàn tất.'
          );
        }

        if (
          now.getTime() <
          appt.meetupScheduledAt.getTime() - EARLIEST_HANDOVER_LEAD_MS
        ) {
          return actionErr(
            'CONFLICT',
            'Chưa đến khung giờ hẹn gặp trực tiếp (chỉ mở xác nhận bàn giao trong vòng 2 giờ trước giờ hẹn trở đi) để chống chốt ảo từ xa.'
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
            appt.handoverPinEncrypted,
            {
              aad: buildAppointmentHandoverPinAad(appt.id),
              allowLegacyUnboundV1: isLegacyUnboundPiiV1Allowed(),
            }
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

            return actionOk(
              toAppointmentActorDTO({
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
              })
            );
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

        // Khóa trước cả 2 dòng users theo thứ tự UUID tăng dần (meetup_appointments -> listings -> users)
        // chống tuyệt đối Deadlock 40P01 trước mọi UPDATE users / Manner Temp / CamCoin.
        const orderedPartyIds = Array.from(
          new Set([appt.buyerId, appt.sellerId])
        ).sort();
        for (const partyId of orderedPartyIds) {
          await tx
            .select({ id: users.id })
            .from(users)
            .where(eq(users.id, partyId))
            .for('update');
        }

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

        // Đóng các lời mời PENDING_ACCEPT khác trên cùng tin đăng để không treo lời mời mồ côi
        await cancelPendingSiblingAppointmentsInTx(tx, {
          listingId: listing.id,
          excludeAppointmentId: appt.id,
          cancelledByUserId: appt.sellerId,
          now,
        });

        for (const partyId of orderedPartyIds) {
          await tx
            .update(users)
            .set({
              completedPassesCount: sql`${users.completedPassesCount} + 1`,
              trustScore: sql`${users.trustScore} + 5`,
              updatedAt: now,
            })
            .where(eq(users.id, partyId));
        }

        // Phase E2 (Hardened Chặng 6): Dùng Math.min chống treo giá khống 50 triệu để cày nhiệt độ uy tín
        const dealMannerPriceVnd =
          appt.agreedReferencePriceVnd > 0
            ? Math.min(appt.agreedReferencePriceVnd, listing.priceVnd)
            : listing.priceVnd;
        await applyDealCompletedMannerTempInTx(tx, {
          appointmentId: appt.id,
          buyerId: appt.buyerId,
          sellerId: appt.sellerId,
          priceVnd: dealMannerPriceVnd,
          now,
        });

        // Hoàn cọc + Thưởng CamCoin (+15 hoàn tất hẹn / +30 tặng đồ 0đ, có kiểm tra Anti-Sybil 1 lần/tuần, 0 try/catch nuốt lỗi 25P02)
        await settleCompletedAppointmentCamCoinInTx(tx, {
          appointmentId: appt.id,
          sellerId: appt.sellerId,
          buyerId: appt.buyerId,
          isGiveaway: listing.isGiveaway,
          now,
        });

        slugToInvalidateAfterCommit = listing.slug;
        recordTelemetryEvent('appointment.completed', {
          isGiveaway: listing.isGiveaway,
        });

        return actionOk(
          toAppointmentActorDTO({
            appointmentId: appt.id,
            newStatus: 'COMPLETED_PASSED',
            awaitingCounterpartyConfirmation: false,
            buyerConfirmedAt: finalBuyerConfirmedAt.toISOString(),
            sellerConfirmedAt: finalSellerConfirmedAt.toISOString(),
            requiresPin: mustRequirePin,
          })
        );
      }

      // 4. CONFIRMED_RESERVED -> MET_NO_DEAL (Đã gặp trực tiếp nhưng không chốt — mở lại tin ACTIVE, 0 phạt)
      if (params.transition === 'MET_NO_DEAL') {
        if (appt.status !== 'CONFIRMED_RESERVED') {
          return actionErr(
            'CONFLICT',
            'Chỉ áp dụng cho lịch hẹn đang giữ chỗ.'
          );
        }

        // Chặn dùng MET_NO_DEAL trước cửa sổ gặp mặt (T - 15p) để né đường cong phạt hủy sát giờ
        if (
          now.getTime() <
          appt.meetupScheduledAt.getTime() - CHECK_IN_EARLY_LEAD_MS
        ) {
          return actionErr(
            'CONFLICT',
            'Chỉ có thể ghi nhận "Đã gặp nhưng không chốt" từ 15 phút trước giờ hẹn trở đi. Nếu muốn hủy trước giờ gặp, vui lòng chọn Hủy lịch hẹn.'
          );
        }

        const actorCheckedInAt = isBuyer
          ? appt.buyerCheckedInAt
          : appt.sellerCheckedInAt;
        const bothCheckedIn =
          appt.buyerCheckedInAt !== null && appt.sellerCheckedInAt !== null;

        // CRIT-01:
        // - Lịch hẹn có cọc CamCoin: bắt buộc CẢ HAI bên đều đã Check-in với bằng chứng thực tế
        //   (LANDMARK_GEOFENCE hoặc PHOTO_ASSET) — chấm dứt 1 bên ngồi ở nhà tự check-in rồi đóng MET_NO_DEAL né phạt.
        // - Lịch hẹn không cọc: yêu cầu cả hai bên đã check-in, HOẶC đã tới giờ hẹn T và chính bên yêu cầu đã check-in
        //   (không cho bên chưa check-in vượt mặt quyền báo FLAG_NO_SHOW của đối phương).
        if (appt.stakedCamcoinEach > 0) {
          const buyerHasVerifiedProof = hasVerifiedPhysicalCheckIn(
            appt.checkInProofBuyerMeta
          );
          const sellerHasVerifiedProof = hasVerifiedPhysicalCheckIn(
            appt.checkInProofSellerMeta
          );
          if (
            !bothCheckedIn ||
            !buyerHasVerifiedProof ||
            !sellerHasVerifiedProof
          ) {
            return actionErr(
              'CONFLICT',
              'Lịch hẹn có cọc CamCoin yêu cầu cả người mua và người bán đều đã Check-in có mặt thực tế tại điểm hẹn (GPS trong bán kính hoặc ảnh xác thực) trước khi xác nhận đã gặp nhưng không chốt.'
            );
          }
        } else {
          if (actorCheckedInAt === null) {
            return actionErr(
              'CONFLICT',
              'Bạn cần Check-in xác nhận có mặt tại điểm hẹn trước khi ghi nhận "Đã gặp nhưng không chốt".'
            );
          }
          if (
            !bothCheckedIn &&
            now.getTime() < appt.meetupScheduledAt.getTime()
          ) {
            return actionErr(
              'CONFLICT',
              'Cần đợi cả hai bên cùng Check-in hoặc đã tới giờ hẹn chính thức mới có thể ghi nhận "Đã gặp nhưng không chốt".'
            );
          }
        }

        if (appt.stakedCamcoinEach > 0) {
          await refundAppointmentStakeIfAnyInTx(tx, appt.id, 'MET_NO_DEAL');
        }

        await tx
          .update(meetupAppointments)
          .set({
            status: 'MET_NO_DEAL',
            completedAt: now,
            updatedAt: now,
          })
          .where(eq(meetupAppointments.id, appt.id));

        await releaseGiveawayClaimsAndUnlockListingInTx(tx, {
          appointmentId: appt.id,
          listing,
          buyerId: appt.buyerId,
          now,
        });

        const counterpartyUserId = isBuyer ? appt.sellerId : appt.buyerId;
        await enqueueOutboxEvent(tx, {
          topic: OUTBOX_TOPICS.APPOINTMENT_NOTIFY,
          aggregateId: appt.id,
          idempotencyKey: `appt-notify:met-no-deal:${appt.id}`,
          payload: {
            appointmentId: appt.id,
            eventType: 'MET_NO_DEAL',
            recipientUserId: counterpartyUserId,
          },
        });

        slugToInvalidateAfterCommit = listing.slug;
        return actionOk(
          toAppointmentActorDTO({
            appointmentId: appt.id,
            newStatus: 'MET_NO_DEAL',
          })
        );
      }

      // 5. CONFIRMED_RESERVED -> CHECK_IN_AT_SPOT (Check-in đã tới điểm hẹn từ T - 15p)
      if (params.transition === 'CHECK_IN_AT_SPOT') {
        if (appt.status !== 'CONFIRMED_RESERVED') {
          return actionErr(
            'CONFLICT',
            'Chỉ có thể Check-in điểm hẹn cho lịch hẹn đang giữ chỗ (CONFIRMED_RESERVED).'
          );
        }

        const earliestCheckInMs =
          appt.meetupScheduledAt.getTime() - CHECK_IN_EARLY_LEAD_MS;
        const latestCheckInMs =
          appt.meetupScheduledAt.getTime() + CHECK_IN_MAX_LATE_MS;
        if (now.getTime() < earliestCheckInMs) {
          return actionErr(
            'VALIDATION_ERROR',
            'Chỉ mở nút Check-in xác nhận có mặt trong vòng 15 phút trước giờ hẹn.'
          );
        }
        if (now.getTime() > latestCheckInMs) {
          return actionErr(
            'VALIDATION_ERROR',
            'Đã quá khung giờ Check-in tại điểm hẹn.'
          );
        }

        let verifiedProofAssetId: string | undefined;
        const rawProofAssetId = params.checkInProofAssetId?.trim();
        if (rawProofAssetId && rawProofAssetId.length > 0) {
          const attachRes = await verifyAndAttachMediaAssetsInTx(tx, {
            actorUserId: params.actorUserId,
            entityType: 'APPOINTMENT_CHECKIN',
            entityId: appt.id,
            refs: [{ assetId: rawProofAssetId }],
          });
          if (!attachRes.ok) {
            return attachRes;
          }
          verifiedProofAssetId = attachRes.data.assets[0]?.id;
        }

        let proofMeta: SpotCheckInProofMeta | null = null;

        if (
          typeof params.checkInClientLat === 'number' &&
          typeof params.checkInClientLng === 'number' &&
          Number.isFinite(params.checkInClientLat) &&
          Number.isFinite(params.checkInClientLng) &&
          landmark
        ) {
          const distMeters = computeHaversineDistanceMeters(
            params.checkInClientLat,
            params.checkInClientLng,
            landmark.lat,
            landmark.lng
          );
          if (distMeters > MAX_CHECK_IN_GEOFENCE_METERS) {
            return actionErr(
              'VALIDATION_ERROR',
              `Vị trí hiện tại cách điểm hẹn ${landmark.name} khoảng ${Math.round(distMeters)}m (vượt bán kính ${MAX_CHECK_IN_GEOFENCE_METERS}m). Hãy tiến gần cổng điểm hẹn rồi bấm Check-in lại.`
            );
          }
          // Tuyệt đối KHÔNG lưu tọa độ GPS thô của người dùng xuống DB — chỉ lưu bucket khoảng cách an toàn 50m
          proofMeta = {
            method: 'LANDMARK_GEOFENCE',
            verifiedWithinRadius: true,
            distanceBucketMeters: Math.round(distMeters / 50) * 50,
            ...(verifiedProofAssetId
              ? { proofAssetId: verifiedProofAssetId }
              : {}),
            checkedInAtIso: now.toISOString(),
          };
        } else if (verifiedProofAssetId) {
          proofMeta = {
            method: 'PHOTO_ASSET',
            proofAssetId: verifiedProofAssetId,
            checkedInAtIso: now.toISOString(),
          };
        } else if (appt.stakedCamcoinEach > 0) {
          return actionErr(
            'VALIDATION_ERROR',
            'Lịch hẹn có cọc CamCoin yêu cầu bằng chứng Check-in thực tế (vị trí GPS trong bán kính điểm hẹn hoặc ảnh Check-in đã tải lên), không chấp nhận Check-in 1 chạm không bằng chứng.'
          );
        } else {
          proofMeta = {
            method: 'ONE_TAP',
            checkedInAtIso: now.toISOString(),
          };
        }

        const existingCheckIn = isBuyer
          ? appt.buyerCheckedInAt
          : appt.sellerCheckedInAt;
        const effectiveCheckedInAt = existingCheckIn ?? now;

        await tx
          .update(meetupAppointments)
          .set(
            isBuyer
              ? {
                  buyerCheckedInAt: effectiveCheckedInAt,
                  checkInProofBuyerMeta: proofMeta,
                  updatedAt: now,
                }
              : {
                  sellerCheckedInAt: effectiveCheckedInAt,
                  checkInProofSellerMeta: proofMeta,
                  updatedAt: now,
                }
          )
          .where(eq(meetupAppointments.id, appt.id));

        recordTelemetryEvent('appointment.checked_in', {
          viewerRole: isBuyer ? 'BUYER' : 'SELLER',
          method: proofMeta.method,
        });

        return actionOk(
          toAppointmentActorDTO({
            appointmentId: appt.id,
            newStatus: 'CONFIRMED_RESERVED',
            checkedInAtIso: effectiveCheckedInAt.toISOString(),
          })
        );
      }

      // 6. CONFIRMED_RESERVED -> PROPOSE_RESCHEDULE / ACCEPT_RESCHEDULE / DECLINE_RESCHEDULE (tối đa 1 lần, 0 phạt)
      if (params.transition === 'PROPOSE_RESCHEDULE') {
        if (appt.status !== 'CONFIRMED_RESERVED') {
          return actionErr(
            'CONFLICT',
            'Chỉ có thể xin dời giờ cho lịch hẹn đã chốt giữ chỗ.'
          );
        }
        if ((appt.rescheduleCount ?? 0) >= 1) {
          return actionErr(
            'CONFLICT',
            'Mỗi lịch hẹn chỉ được phép dời giờ đồng thuận tối đa 1 lần.'
          );
        }
        if (now.getTime() >= appt.meetupScheduledAt.getTime()) {
          return actionErr(
            'CONFLICT',
            'Đã qua giờ hẹn hiện tại nên không thể gửi phiếu xin dời giờ.'
          );
        }
        const proposedAt = params.proposedScheduledAt;
        if (!proposedAt || Number.isNaN(proposedAt.getTime())) {
          return actionErr(
            'VALIDATION_ERROR',
            'Vui lòng chọn thời gian hẹn mới hợp lệ.'
          );
        }
        const leadMs = proposedAt.getTime() - now.getTime();
        if (leadMs < 30 * 60 * 1000 || leadMs > 14 * 24 * 60 * 60 * 1000) {
          return actionErr(
            'VALIDATION_ERROR',
            'Giờ hẹn mới phải cách hiện tại từ 30 phút đến tối đa 14 ngày.'
          );
        }

        if (involvesMinor1617 && landmark && buyerParty && sellerParty) {
          const minorCheck = checkMinorAppointmentCompliance({
            buyerDateOfBirth: buyerParty.dateOfBirth,
            sellerDateOfBirth: sellerParty.dateOfBirth,
            scheduledAt: proposedAt,
            isMinorSafeSpot: landmark.isMinorSafeSpot,
            agreedPriceVnd: appt.agreedReferencePriceVnd,
            categoryRequiresAdult18Plus: false,
            now,
          });
          if (!minorCheck.allowed) {
            return actionErr(
              'AGE_RESTRICTED',
              minorCheck.message
            );
          }
        }

        const counterpartyUserId = isBuyer ? appt.sellerId : appt.buyerId;
        await tx
          .update(meetupAppointments)
          .set({
            proposedRescheduleAt: proposedAt,
            rescheduleProposedBy: params.actorUserId,
            updatedAt: now,
          })
          .where(eq(meetupAppointments.id, appt.id));

        await enqueueOutboxEvent(tx, {
          topic: OUTBOX_TOPICS.APPOINTMENT_NOTIFY,
          aggregateId: appt.id,
          idempotencyKey: `appt-notify:reschedule-prop:${appt.id}:${proposedAt.getTime()}`,
          payload: {
            appointmentId: appt.id,
            eventType: 'RESCHEDULE_PROPOSED',
            recipientUserId: counterpartyUserId,
          },
        });

        return actionOk(
          toAppointmentActorDTO({
            appointmentId: appt.id,
            newStatus: 'CONFIRMED_RESERVED',
            proposedRescheduleAtIso: proposedAt.toISOString(),
          })
        );
      }

      if (params.transition === 'ACCEPT_RESCHEDULE') {
        if (appt.status !== 'CONFIRMED_RESERVED') {
          return actionErr(
            'CONFLICT',
            'Lịch hẹn không ở trạng thái cho phép đồng ý dời giờ.'
          );
        }
        if (!appt.proposedRescheduleAt || !appt.rescheduleProposedBy) {
          return actionErr(
            'CONFLICT',
            'Hiện không có đề xuất dời giờ hẹn nào đang chờ xác nhận.'
          );
        }
        if (appt.rescheduleProposedBy === params.actorUserId) {
          return actionErr(
            'FORBIDDEN',
            'Chỉ đối phương mới có thể bấm đồng ý với đề xuất dời giờ hẹn của bạn.'
          );
        }
        if ((appt.rescheduleCount ?? 0) >= 1) {
          return actionErr(
            'CONFLICT',
            'Lịch hẹn này đã sử dụng hết lượt dời giờ đồng thuận.'
          );
        }
        if (appt.proposedRescheduleAt.getTime() <= now.getTime()) {
          return actionErr(
            'CONFLICT',
            'Thời điểm dời giờ đề xuất đã trôi qua, vui lòng đề xuất khung giờ mới.'
          );
        }

        const acceptedTime = appt.proposedRescheduleAt;
        await tx
          .update(meetupAppointments)
          .set({
            meetupScheduledAt: acceptedTime,
            rescheduleCount: (appt.rescheduleCount ?? 0) + 1,
            proposedRescheduleAt: null,
            rescheduleProposedBy: null,
            buyerCheckedInAt: null,
            sellerCheckedInAt: null,
            checkInProofBuyerMeta: null,
            checkInProofSellerMeta: null,
            updatedAt: now,
          })
          .where(eq(meetupAppointments.id, appt.id));

        // Hủy nhắc lịch 2 giờ cũ và lên lịch nhắc mới khớp giờ hẹn sau khi dời
        await tx
          .update(outboxEvents)
          .set({
            status: 'PROCESSED',
            processedAt: now,
            lastError: 'SUPERSEDED_BY_RESCHEDULE',
          })
          .where(
            and(
              eq(outboxEvents.topic, OUTBOX_TOPICS.APPOINTMENT_REMINDER_2H),
              eq(outboxEvents.aggregateId, appt.id),
              eq(outboxEvents.status, 'PENDING')
            )
          );

        const nextReminderAt = new Date(
          acceptedTime.getTime() - 2 * 60 * 60 * 1000
        );
        await enqueueOutboxEvent(tx, {
          topic: OUTBOX_TOPICS.APPOINTMENT_REMINDER_2H,
          aggregateId: appt.id,
          idempotencyKey: `appt-rem-2h:${appt.id}:resched:${acceptedTime.getTime()}`,
          nextRetryAt: nextReminderAt,
          payload: {
            appointmentId: appt.id,
            appointmentCode: appt.appointmentCode,
            listingId: listing.id,
            buyerId: appt.buyerId,
            sellerId: appt.sellerId,
            meetupScheduledAtIso: acceptedTime.toISOString(),
          },
        });

        await enqueueOutboxEvent(tx, {
          topic: OUTBOX_TOPICS.APPOINTMENT_NOTIFY,
          aggregateId: appt.id,
          idempotencyKey: `appt-notify:reschedule-acc:${appt.id}:${acceptedTime.getTime()}`,
          payload: {
            appointmentId: appt.id,
            eventType: 'RESCHEDULE_ACCEPTED',
            recipientUserId: appt.rescheduleProposedBy,
          },
        });

        return actionOk(
          toAppointmentActorDTO({
            appointmentId: appt.id,
            newStatus: 'CONFIRMED_RESERVED',
            proposedRescheduleAtIso: null,
          })
        );
      }

      if (params.transition === 'DECLINE_RESCHEDULE') {
        if (appt.status !== 'CONFIRMED_RESERVED' || !appt.proposedRescheduleAt) {
          return actionErr(
            'CONFLICT',
            'Hiện không có đề xuất dời giờ nào để từ chối.'
          );
        }
        await tx
          .update(meetupAppointments)
          .set({
            proposedRescheduleAt: null,
            rescheduleProposedBy: null,
            updatedAt: now,
          })
          .where(eq(meetupAppointments.id, appt.id));

        return actionOk(
          toAppointmentActorDTO({
            appointmentId: appt.id,
            newStatus: 'CONFIRMED_RESERVED',
            proposedRescheduleAtIso: null,
          })
        );
      }

      // 7. NO_SHOW_FLAGGED -> APPEAL_NO_SHOW (Cửa sổ khiếu nại 24h cho bên bị gắn cờ)
      if (params.transition === 'APPEAL_NO_SHOW') {
        if (appt.status !== 'NO_SHOW_FLAGGED') {
          return actionErr(
            'CONFLICT',
            'Chỉ có thể gửi khiếu nại đối với lịch hẹn đã bị gắn cờ bùng hẹn.'
          );
        }
        if (appt.noShowReportedBy === params.actorUserId) {
          return actionErr(
            'FORBIDDEN',
            'Chỉ thành viên bị gắn cờ không đến mới có quyền gửi phản biện.'
          );
        }
        if (appt.noShowDisputeStatus !== 'NONE') {
          return actionErr(
            'CONFLICT',
            'Bạn đã gửi phản biện cho lịch hẹn này rồi.'
          );
        }
        if (
          now.getTime() - appt.updatedAt.getTime() >
          NO_SHOW_APPEAL_WINDOW_MS
        ) {
          return actionErr(
            'CONFLICT',
            'Đã quá thời hạn 24 giờ để gửi phản biện bùng hẹn.'
          );
        }
        const cleanAppealNote = (params.noShowAppealNote ?? '').trim();
        if (cleanAppealNote.length < 10 || cleanAppealNote.length > 500) {
          return actionErr(
            'VALIDATION_ERROR',
            'Nội dung phản biện bùng hẹn cần từ 10 đến 500 ký tự.'
          );
        }

        await tx
          .update(meetupAppointments)
          .set({
            noShowDisputeStatus: 'APPEALED',
            noShowDisputeNote: cleanAppealNote,
            noShowDisputedAt: now,
            updatedAt: now,
          })
          .where(eq(meetupAppointments.id, appt.id));

        return actionOk(
          toAppointmentActorDTO({
            appointmentId: appt.id,
            newStatus: 'NO_SHOW_FLAGGED',
            noShowDisputeStatus: 'APPEALED',
          })
        );
      }

      // 8. CONFIRMED_RESERVED -> NO_SHOW_FLAGGED (Báo cáo đối phương bùng hẹn sau T + 20p ân hạn & bắt buộc đã Check-in)
      if (params.transition === 'FLAG_NO_SHOW') {
        if (appt.status !== 'CONFIRMED_RESERVED') {
          return actionErr(
            'CONFLICT',
            'Chỉ có thể báo cáo bùng hẹn cho lịch hẹn đã xác nhận.'
          );
        }
        const graceUnlockedAtMs =
          appt.meetupScheduledAt.getTime() + NO_SHOW_GRACE_PERIOD_MS;
        if (now.getTime() < graceUnlockedAtMs) {
          return actionErr(
            'VALIDATION_ERROR',
            'Cần chờ qua khoảng đệm ân hạn kẹt xe 20 phút sau giờ hẹn mới có thể báo cáo đối phương bùng hẹn.'
          );
        }

        const actorCheckedInAt = isBuyer
          ? appt.buyerCheckedInAt
          : appt.sellerCheckedInAt;
        const counterpartyCheckedInAt = isBuyer
          ? appt.sellerCheckedInAt
          : appt.buyerCheckedInAt;

        if (counterpartyCheckedInAt !== null) {
          return actionErr(
            'CONFLICT',
            'Đối phương đã Check-in xác nhận có mặt tại điểm hẹn nên không thể gắn cờ bùng hẹn. Vui lòng nhắn tin hoặc gọi điện liên hệ trực tiếp.'
          );
        }

        if (actorCheckedInAt === null) {
          return actionErr(
            'VALIDATION_ERROR',
            'Bạn cần bấm "Check-in Đã Tới Điểm Hẹn" xác nhận sự hiện diện của mình trước khi báo cáo đối phương bùng hẹn.'
          );
        }

        if (appt.stakedCamcoinEach > 0) {
          const actorCheckInProof = isBuyer
            ? appt.checkInProofBuyerMeta
            : appt.checkInProofSellerMeta;
          if (!hasVerifiedPhysicalCheckIn(actorCheckInProof)) {
            return actionErr(
              'VALIDATION_ERROR',
              'Lịch hẹn có cọc CamCoin yêu cầu bằng chứng Check-in thực tế (GPS trong bán kính điểm hẹn hoặc ảnh xác thực) trước khi báo cáo đối phương bùng hẹn.'
            );
          }
        }

        const absentUserId = isSeller ? appt.buyerId : appt.sellerId;
        const orderedNoShowPartyIds = Array.from(
          new Set([appt.buyerId, appt.sellerId])
        ).sort();
        for (const partyId of orderedNoShowPartyIds) {
          await tx
            .select({ id: users.id })
            .from(users)
            .where(eq(users.id, partyId))
            .for('update');
        }

        if (appt.stakedCamcoinEach > 0) {
          await settleNoShowAppointmentStakeInTx(tx, {
            appointmentId: appt.id,
            stakedCamcoinEach: appt.stakedCamcoinEach,
            reporterUserId: params.actorUserId,
            offenderUserId: absentUserId,
            now,
          });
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

        // Phase E2: Phạt phi đối xứng -2.5°C cho bên bùng hẹn
        await applyNoShowMannerTempPenaltyInTx(tx, {
          absentUserId,
          reporterUserId: params.actorUserId,
          appointmentId: appt.id,
          now,
        });

        await releaseGiveawayClaimsAndUnlockListingInTx(tx, {
          appointmentId: appt.id,
          listing,
          buyerId: appt.buyerId,
          now,
        });

        await enqueueOutboxEvent(tx, {
          topic: OUTBOX_TOPICS.APPOINTMENT_NOTIFY,
          aggregateId: appt.id,
          idempotencyKey: `appt-notify:no-show:${appt.id}`,
          payload: {
            appointmentId: appt.id,
            eventType: 'NO_SHOW',
            absentUserId,
            reporterUserId: params.actorUserId,
          },
        });

        slugToInvalidateAfterCommit = listing.slug;
        recordTelemetryEvent('appointment.no_show_flagged');

        return actionOk(
          toAppointmentActorDTO({
            appointmentId: appt.id,
            newStatus: 'NO_SHOW_FLAGGED',
          })
        );
      }

      return actionErr(
        'VALIDATION_ERROR',
        'Hành động chuyển trạng thái không hợp lệ.'
      );
    });

    if (txOutcome.ok) {
      if (slugToInvalidateAfterCommit) {
        invalidateListingCaches(slugToInvalidateAfterCommit);
      }
    }

    return txOutcome;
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
      decryptedPhone = decryptSensitiveText(cp.phoneEncrypted, {
        aad: buildUserPhoneAad(cp.id),
        allowLegacyUnboundV1: isLegacyUnboundPiiV1Allowed(),
      });
    } catch (err) {
      captureServerException(err, {
        action: 'appointments.reveal_phone',
        stage: 'decrypt_phone',
        userId: cp.id,
        extra: { appointmentId: appt.id },
      });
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

    await tx.insert(phoneRevealAuditLogs).values({
      appointmentId: appt.id,
      revealerUserId: params.actorUserId,
      targetUserId: counterpartyId,
      clientIpHash,
      createdAt: now,
    });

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
  database: AppDatabase = db,
  now: Date = new Date()
): Promise<AppointmentDetailActorDto | null> {
  const parsedId = appointmentIdSchema.safeParse(appointmentId);
  if (!parsedId.success) {
    return null;
  }

  if (database === db) {
    await ensureDatabaseReady();
  }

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
    .where(eq(meetupAppointments.id, parsedId.data))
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

  const appointmentActorUserColumns = {
    id: users.id,
    username: users.username,
    fullName: users.fullName,
    isEduVerified: users.isEduVerified,
    dateOfBirth: users.dateOfBirth,
    hasPhoneOnFile: sql<boolean>`(${users.phoneEncrypted} IS NOT NULL AND length(trim(${users.phoneEncrypted})) > 0)`,
  };

  const [buyerRows, sellerRows, convRows] = await Promise.all([
    database
      .select(appointmentActorUserColumns)
      .from(users)
      .where(eq(users.id, row.appointment.buyerId))
      .limit(1),
    database
      .select(appointmentActorUserColumns)
      .from(users)
      .where(eq(users.id, row.appointment.sellerId))
      .limit(1),
    database
      .select({ id: conversations.id })
      .from(conversations)
      .where(
        and(
          eq(conversations.listingId, row.appointment.listingId),
          eq(conversations.buyerId, row.appointment.buyerId)
        )
      )
      .limit(1),
  ]);

  const buyer = buyerRows[0]!;
  const seller = sellerRows[0]!;
  const counterparty = isBuyer ? seller : buyer;

  const hasCounterpartyPhone = Boolean(counterparty.hasPhoneOnFile);
  const canRevealCounterpartyPhone =
    row.appointment.status === 'CONFIRMED_RESERVED' && hasCounterpartyPhone;

  // Chỉ giải mã Mã PIN 6 số cho NGƯỜI MUA khi lịch hẹn đang CONFIRMED_RESERVED VÀ đã bước vào cửa sổ T - 2h
  let buyerHandoverPinToReadInPerson: string | null = null;
  const stakedCamcoinEach = Number(row.appointment.stakedCamcoinEach ?? 0);
  const isWithinHandoverWindow =
    now.getTime() >=
    row.appointment.meetupScheduledAt.getTime() - EARLIEST_HANDOVER_LEAD_MS;
  if (
    isBuyer &&
    row.appointment.status === 'CONFIRMED_RESERVED' &&
    isWithinHandoverWindow &&
    row.appointment.handoverPinEncrypted
  ) {
    try {
      buyerHandoverPinToReadInPerson = decryptSensitiveText(
        row.appointment.handoverPinEncrypted,
        {
          aad: buildAppointmentHandoverPinAad(row.appointment.id),
          allowLegacyUnboundV1: isLegacyUnboundPiiV1Allowed(),
        }
      );
    } catch (err) {
      captureServerException(err, {
        action: 'appointments.get_detail',
        stage: 'decrypt_handover_pin',
        userId: viewerUserId,
        extra: { appointmentId: row.appointment.id },
      });
      buyerHandoverPinToReadInPerson = null;
    }
  }

  const involvesMinor1617 =
    evaluateDynamicAgeTier(buyer.dateOfBirth) === 'MINOR_16_17' ||
    evaluateDynamicAgeTier(seller.dateOfBirth) === 'MINOR_16_17';

  const effectivePriceVnd = Math.max(
    row.appointment.agreedReferencePriceVnd,
    row.appointment.listingPriceVndSnapshot ?? row.listing.priceVnd
  );
  const requiresPinForCompletion =
    involvesMinor1617 ||
    effectivePriceVnd > ONE_TAP_HANDOVER_MAX_PRICE_VND ||
    stakedCamcoinEach > 0;

  const buyerHandshakeQr = buildBuyerHandshakeQrForViewer({
    viewerUserId,
    appointment: row.appointment,
    now,
  });

  const snapshotImages =
    row.listing.images.length > 0
      ? row.listing.images
      : row.appointment.listingCoverUrlSnapshot
        ? [
            {
              url: row.appointment.listingCoverUrlSnapshot,
              fileId: `snapshot_${row.appointment.id}`,
              width: 800,
              height: 600,
            },
          ]
        : [];

  return toAppointmentDetailActorDTO({
    appointment: row.appointment,
    listing: {
      ...row.listing,
      title: row.appointment.listingTitleSnapshot || row.listing.title,
      priceVnd:
        row.appointment.listingPriceVndSnapshot ?? row.listing.priceVnd,
      images: snapshotImages,
    },
    landmark: {
      ...row.landmark,
      name: row.appointment.landmarkNameSnapshot || row.landmark.name,
      safeSpotHint:
        row.appointment.landmarkSafeSpotHintSnapshot ||
        row.landmark.safeSpotHint,
    },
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
    buyerHandshakeQr,
    conversationId: convRows[0]?.id ?? null,
  });
}

export async function listAppointmentsForUser(
  userId: string,
  database: AppDatabase = db
) {
  if (database === db) {
    await ensureDatabaseReady();
  }

  return database
    .select({
      id: meetupAppointments.id,
      appointmentCode: meetupAppointments.appointmentCode,
      status: meetupAppointments.status,
      agreedReferencePriceVnd: meetupAppointments.agreedReferencePriceVnd,
      meetupScheduledAt: meetupAppointments.meetupScheduledAt,
      buyerId: meetupAppointments.buyerId,
      sellerId: meetupAppointments.sellerId,
      listingTitle: sql<string>`COALESCE(${meetupAppointments.listingTitleSnapshot}, ${listings.title})`,
      listingSlug: listings.slug,
      landmarkName: sql<string>`COALESCE(${meetupAppointments.landmarkNameSnapshot}, ${hanoiLandmarks.shortName})`,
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
    .orderBy(desc(meetupAppointments.createdAt))
    .limit(100);
}

export async function getAppointmentTargetListingForCreation(
  listingId: string,
  database: AppDatabase = db
): Promise<{
  id: string;
  title: string;
  priceVnd: number;
  isGiveaway: boolean;
  landmarkId: number;
  sellerId: string;
  sellerIsMinor1617: boolean;
} | null> {
  const parsed = z.string().uuid().safeParse(listingId);
  if (!parsed.success) {
    return null;
  }

  if (database === db) {
    await ensureDatabaseReady();
  }

  const rows = await database
    .select({
      id: listings.id,
      title: listings.title,
      priceVnd: listings.priceVnd,
      isGiveaway: listings.isGiveaway,
      landmarkId: listings.landmarkId,
      sellerId: listings.sellerId,
      sellerDob: users.dateOfBirth,
    })
    .from(listings)
    .innerJoin(users, eq(listings.sellerId, users.id))
    .where(eq(listings.id, parsed.data))
    .limit(1);

  const found = rows[0];
  if (!found) {
    return null;
  }

  return {
    id: found.id,
    title: found.title,
    priceVnd: found.priceVnd,
    isGiveaway: found.isGiveaway,
    landmarkId: found.landmarkId,
    sellerId: found.sellerId,
    sellerIsMinor1617: evaluateDynamicAgeTier(found.sellerDob) === 'MINOR_16_17',
  };
}
