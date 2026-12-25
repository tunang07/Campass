import 'server-only';

import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db, type AppDatabase } from '@/db';
import {
  hanoiLandmarks,
  listings,
  mediaAssets,
  meetupAppointments,
  outboxEvents,
  priceOffers,
  reviews,
  users,
  wantedPitches,
  wantedRequests,
} from '@/db/schema';
import { HANOI_DISTRICTS } from '@/lib/constants/hanoi';
import { invalidateListingCaches } from '@/lib/cache';
import {
  buildAppointmentReminderEmailHtml,
  buildNewChatInquiryEmailHtml,
  sendTransactionalEmail,
} from '@/lib/email';
import { getEnv } from '@/lib/env';
import {
  PRICE_OFFER_RESPONDED_TOPIC,
  releaseExpiredGiveawayHoldInDb,
} from '@/modules/catalog';
import {
  defaultMediaStorageAdapter,
  deleteImageKitFiles,
  type MediaStorageAdapter,
} from '@/modules/media';
import {
  routeUserNotification,
  type TelegramMessageSender,
} from '@/modules/notifications';
import {
  claimPendingOutboxBatch,
  computeOutboxBackoffSeconds,
  OUTBOX_DEFAULT_BATCH_LIMIT,
  OUTBOX_TOPICS,
  type ClaimedOutboxEvent,
} from '@/lib/outbox';
import { applyTrustScoreForRevealedReviewsInTx } from '@/modules/trust';
import {
  notifyMatchingWishlistsForNewListing,
  WISHLIST_MATCH_BATCH_LIMIT,
} from '@/modules/wishlist';

export const OUTBOX_EXTERNAL_FETCH_TIMEOUT_MS = 3500;
const MAX_ERROR_LENGTH = 500;

export interface OutboxHandlerContext {
  db: AppDatabase;
  event: ClaimedOutboxEvent;
  signal: AbortSignal;
}

export type OutboxTopicHandler = (ctx: OutboxHandlerContext) => Promise<void>;

export interface DispatchOutboxBatchOptions {
  limit?: number;
  handlers?: Partial<Record<string, OutboxTopicHandler>>;
  emailSender?: typeof sendTransactionalEmail;
  telegramSender?: TelegramMessageSender;
  storageAdapter?: MediaStorageAdapter;
  now?: Date;
}

export interface DispatchOutboxBatchStats {
  claimed: number;
  processed: number;
  retried: number;
  deadLettered: number;
}

const listingPublishedWishlistPayloadSchema = z.object({
  listingId: z.string().uuid(),
  slug: z.string().min(1),
  sellerId: z.string().uuid(),
  title: z.string().min(1),
  searchText: z.string(),
  priceVnd: z.number().int().min(0),
  isGiveaway: z.boolean(),
  hanoiDistrict: z.enum(HANOI_DISTRICTS),
});

const appointmentReminderPayloadSchema = z.object({
  appointmentId: z.string().uuid(),
});

const appointmentNotifyPayloadSchema = z.object({
  appointmentId: z.string().uuid(),
  eventType: z.enum([
    'CREATED',
    'CONFIRMED_RESERVED',
    'CANCELLED_EARLY',
    'NO_SHOW',
    'NO_SHOW_FLAGGED',
    'RESCHEDULE_PROPOSED',
    'RESCHEDULE_ACCEPTED',
    'NO_SHOW_APPEALED',
    'MET_NO_DEAL',
  ]),
  absentUserId: z.string().uuid().optional(),
  reporterUserId: z.string().uuid().optional(),
  cancelledByUserId: z.string().uuid().optional(),
  recipientUserId: z.string().uuid().optional(),
});

const mediaStoragePurgePayloadSchema = z
  .object({
    assetId: z.string().uuid().optional(),
    storageKey: z.string().min(1).optional(),
    legacyFileIds: z.array(z.string().min(1)).optional(),
  })
  .refine(
    (p) =>
      Boolean(
        p.assetId ||
          p.storageKey ||
          (p.legacyFileIds && p.legacyFileIds.length > 0)
      ),
    'MEDIA_STORAGE_PURGE payload thiếu assetId, storageKey hoặc legacyFileIds.'
  );

const priceOfferReceivedPayloadSchema = z.object({
  offerId: z.string().uuid(),
  listingId: z.string().uuid(),
  buyerId: z.string().uuid(),
  sellerId: z.string().uuid(),
  offeredPriceVnd: z.number().int().positive(),
  discountPercent: z.union([z.literal(5), z.literal(10), z.literal(15)]),
});

const priceOfferRespondedPayloadSchema = z.object({
  offerId: z.string().uuid(),
  listingId: z.string().uuid(),
  buyerId: z.string().uuid(),
  sellerId: z.string().uuid(),
  offeredPriceVnd: z.number().int().positive(),
  discountPercent: z.union([z.literal(5), z.literal(10), z.literal(15)]),
  decision: z.enum(['ACCEPTED', 'REJECTED']),
  conversationId: z.string().uuid().optional(),
});

const reviewBlindWindowPublishPayloadSchema = z.object({
  appointmentId: z.string().uuid(),
});

const wantedPitchReceivedPayloadSchema = z.object({
  pitchId: z.string().uuid(),
  wantedRequestId: z.string().uuid(),
  buyerId: z.string().uuid(),
  sellerId: z.string().uuid(),
  listingId: z.string().uuid(),
  listingTitle: z.string().min(1),
  listingPriceVnd: z.number().int().min(0),
});

const newChatMessageNotifyPayloadSchema = z.object({
  messageId: z.string().uuid(),
  conversationId: z.string().uuid(),
  listingId: z.string().uuid(),
  senderId: z.string().uuid(),
  recipientId: z.string().uuid(),
  messagePreview: z.string().min(1).max(300),
});

const giveawayHoldExpireCheckPayloadSchema = z.object({
  claimId: z.string().uuid(),
  listingId: z.string().uuid(),
});

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatVietnamDateTime(date: Date): string {
  return new Intl.DateTimeFormat('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh',
    dateStyle: 'short',
    timeStyle: 'short',
  }).format(date);
}

function formatErrorMessage(err: unknown): string {
  if (err instanceof Error) {
    return err.message.slice(0, MAX_ERROR_LENGTH);
  }
  return String(err).slice(0, MAX_ERROR_LENGTH);
}

type NormalizedAppointmentNotifyEventType =
  | 'CREATED'
  | 'CONFIRMED_RESERVED'
  | 'CANCELLED_EARLY'
  | 'NO_SHOW'
  | 'NO_SHOW_APPEALED'
  | 'RESCHEDULE_PROPOSED'
  | 'RESCHEDULE_ACCEPTED'
  | 'MET_NO_DEAL';

function buildAppointmentNotifySubject(
  eventType: NormalizedAppointmentNotifyEventType,
  appointmentCode: string
): string {
  switch (eventType) {
    case 'CONFIRMED_RESERVED':
      return `[CamPass] Lịch hẹn #${appointmentCode} đã được xác nhận giữ chỗ`;
    case 'CANCELLED_EARLY':
      return `[CamPass] Thông báo hủy lịch hẹn #${appointmentCode}`;
    case 'NO_SHOW':
      return `[CamPass] Ghi nhận không đến điểm hẹn #${appointmentCode}`;
    case 'NO_SHOW_APPEALED':
      return `[CamPass] Phản biện ghi nhận bùng hẹn #${appointmentCode}`;
    case 'RESCHEDULE_PROPOSED':
      return `[CamPass] Đề xuất dời giờ lịch hẹn #${appointmentCode}`;
    case 'RESCHEDULE_ACCEPTED':
      return `[CamPass] Đã thống nhất giờ hẹn mới #${appointmentCode}`;
    case 'MET_NO_DEAL':
      return `[CamPass] Cập nhật lịch hẹn #${appointmentCode} (Đã gặp — không chốt)`;
    case 'CREATED':
    default:
      return `[CamPass] Yêu cầu hẹn xem đồ mới #${appointmentCode}`;
  }
}

function buildAppointmentNotifyTelegramText(params: {
  eventType: NormalizedAppointmentNotifyEventType;
  listingTitle: string;
  landmarkName: string;
  scheduledAtText: string;
  appointmentCode: string;
}): string {
  switch (params.eventType) {
    case 'CONFIRMED_RESERVED':
      return `[CamPass] Lịch hẹn #${params.appointmentCode} đã được chốt giữ chỗ:\n• Món đồ: ${params.listingTitle}\n• Điểm hẹn: ${params.landmarkName}\n• Thời gian: ${params.scheduledAtText}\nMã QR bàn giao sẽ tự động mở trong vòng 2 giờ trước giờ hẹn.`;
    case 'CANCELLED_EARLY':
      return `[CamPass] Thông báo hủy lịch hẹn #${params.appointmentCode}:\n• Món đồ: ${params.listingTitle}\n• Điểm hẹn dự kiến: ${params.landmarkName} (${params.scheduledAtText})\nLịch hẹn đã được hủy nên bạn không cần di chuyển tới điểm hẹn nữa nhé.`;
    case 'NO_SHOW':
      return `[CamPass] Ghi nhận không đến điểm hẹn #${params.appointmentCode}:\n• Món đồ: ${params.listingTitle}\n• Điểm hẹn: ${params.landmarkName} (${params.scheduledAtText})\nĐối tác đã ghi nhận bạn không có mặt tại điểm hẹn sau giờ hẹn. Nhiệt độ uy tín (-2.5°C) và cọc CamCoin (nếu có) đã được điều chỉnh theo quy định cộng đồng.`;
    case 'NO_SHOW_APPEALED':
      return `[CamPass] Phản biện lịch hẹn #${params.appointmentCode}:\n• Món đồ: ${params.listingTitle}\nĐối tác vừa gửi phản biện đối với ghi nhận không đến điểm hẹn. Đội ngũ CamPass sẽ đối chiếu dữ liệu check-in và phản hồi sớm.`;
    case 'RESCHEDULE_PROPOSED':
      return `[CamPass] Đề xuất dời giờ lịch hẹn #${params.appointmentCode}:\n• Món đồ: ${params.listingTitle}\n• Điểm hẹn: ${params.landmarkName}\nĐối tác vừa gửi phiếu đề xuất dời giờ hẹn (0 phạt). Mở CamPass để Đồng ý hoặc Từ chối nhé!`;
    case 'RESCHEDULE_ACCEPTED':
      return `[CamPass] Đã thống nhất giờ hẹn mới cho lịch #${params.appointmentCode}:\n• Món đồ: ${params.listingTitle}\n• Điểm hẹn: ${params.landmarkName}\n• Thời gian mới: ${params.scheduledAtText}`;
    case 'MET_NO_DEAL':
      return `[CamPass] Cập nhật lịch hẹn #${params.appointmentCode}:\n• Món đồ: ${params.listingTitle}\nLịch hẹn đã được đóng với trạng thái "Đã gặp nhưng không chốt". Tin đăng đã mở lại và cọc CamCoin (nếu có) đã được hoàn trả.`;
    case 'CREATED':
    default:
      return `[CamPass] Yêu cầu hẹn xem đồ mới #${params.appointmentCode}:\n• Món đồ: ${params.listingTitle}\n• Điểm hẹn: ${params.landmarkName}\n• Thời gian: ${params.scheduledAtText}\nMở CamPass để xác nhận giữ chỗ cho bạn ấy nhé!`;
  }
}

function buildAppointmentNotifyEmailHtml(params: {
  recipientName: string;
  eventType: NormalizedAppointmentNotifyEventType;
  listingTitle: string;
  landmarkName: string;
  scheduledAtText: string;
  appointmentCode: string;
}): string {
  const safeRecipient = escapeHtml(params.recipientName);
  const safeTitle = escapeHtml(params.listingTitle);
  const safeLandmark = escapeHtml(params.landmarkName);
  const safeScheduledAt = escapeHtml(params.scheduledAtText);
  const safeCode = escapeHtml(params.appointmentCode);

  const headline =
    params.eventType === 'CONFIRMED_RESERVED'
      ? `Lịch hẹn #${safeCode} đã được xác nhận giữ chỗ`
      : params.eventType === 'CANCELLED_EARLY'
        ? `Thông báo hủy lịch hẹn #${safeCode}`
        : params.eventType === 'NO_SHOW'
          ? `Ghi nhận không đến điểm hẹn #${safeCode}`
          : params.eventType === 'NO_SHOW_APPEALED'
            ? `Phản biện ghi nhận bùng hẹn #${safeCode}`
            : params.eventType === 'RESCHEDULE_PROPOSED'
              ? `Đề xuất dời giờ lịch hẹn #${safeCode}`
              : params.eventType === 'RESCHEDULE_ACCEPTED'
                ? `Đã thống nhất giờ hẹn mới #${safeCode}`
                : params.eventType === 'MET_NO_DEAL'
                  ? `Cập nhật lịch hẹn #${safeCode} — Đã gặp nhưng không chốt`
                  : `Bạn có yêu cầu hẹn xem đồ mới #${safeCode}`;

  const extraGuidance =
    params.eventType === 'CANCELLED_EARLY'
      ? '<p style="font-size:13px;color:#334155;background:#f8fafc;padding:10px;border-radius:8px;">Lịch hẹn này đã được hủy nên bạn không cần di chuyển tới điểm hẹn. Mọi khoản cọc CamCoin (nếu có) đã được hoàn giải theo quy định.</p>'
      : params.eventType === 'NO_SHOW'
        ? '<p style="font-size:13px;color:#991b1b;background:#fef2f2;padding:10px;border-radius:8px;">Đối tác đã ghi nhận bạn không có mặt tại điểm hẹn sau giờ hẹn. Hệ thống đã áp dụng mức điều chỉnh nhiệt độ uy tín (-2.5°C) và quyết toán cọc CamCoin theo quy định cộng đồng CamPass.</p>'
        : params.eventType === 'NO_SHOW_APPEALED'
          ? '<p style="font-size:13px;color:#334155;background:#f8fafc;padding:10px;border-radius:8px;">Đối tác đã gửi phản biện trong cửa sổ 24 giờ. Đội ngũ CamPass sẽ rà soát lịch sử check-in tại điểm hẹn.</p>'
          : params.eventType === 'RESCHEDULE_PROPOSED'
            ? '<p style="font-size:13px;color:#065f46;background:#ecfdf5;padding:10px;border-radius:8px;">Đối tác đề xuất dời giờ hẹn đồng thuận (miễn phạt). Vui lòng mở CamPass để xác nhận hoặc giữ nguyên giờ cũ.</p>'
            : params.eventType === 'RESCHEDULE_ACCEPTED'
              ? '<p style="font-size:13px;color:#065f46;background:#ecfdf5;padding:10px;border-radius:8px;">Hai bên đã thống nhất giờ hẹn mới. Hệ thống đã tự động cập nhật lịch nhắc trước 2 giờ.</p>'
              : params.eventType === 'MET_NO_DEAL'
                ? '<p style="font-size:13px;color:#334155;background:#f8fafc;padding:10px;border-radius:8px;">Lịch hẹn đã đóng với trạng thái không chốt giao dịch. Mọi khoản cọc CamCoin (nếu có) đã được hoàn về ví.</p>'
                : '';

  return `
    <div style="font-family:system-ui,-apple-system,sans-serif;max-width:520px;margin:0 auto;padding:24px;border:1px solid #e2e8f0;border-radius:16px;">
      <h2 style="color:#065f46;margin:0 0 12px;">${headline}</h2>
      <p>Chào <strong>${safeRecipient}</strong>,</p>
      <p>Thông tin lịch hẹn cho món đồ <strong>${safeTitle}</strong>:</p>
      <ul>
        <li><strong>Điểm hẹn an toàn:</strong> ${safeLandmark}</li>
        <li><strong>Thời gian:</strong> ${safeScheduledAt}</li>
      </ul>
      ${extraGuidance}
    </div>
  `.trim();
}

export function createDefaultOutboxHandlers(deps?: {
  emailSender?: typeof sendTransactionalEmail;
  telegramSender?: TelegramMessageSender;
  storageAdapter?: MediaStorageAdapter;
  now?: Date;
}): Record<string, OutboxTopicHandler> {
  const emailSender = deps?.emailSender ?? sendTransactionalEmail;
  const telegramSender = deps?.telegramSender;
  const storageAdapter = deps?.storageAdapter ?? defaultMediaStorageAdapter;
  const referenceNow = deps?.now;

  return {
    [OUTBOX_TOPICS.LISTING_PUBLISHED_MATCH_WISHLIST]: async ({
      db: database,
      event,
      signal,
    }) => {
      const payload = listingPublishedWishlistPayloadSchema.parse(
        event.payload
      );

      // Kiểm tra lại tin vẫn còn ACTIVE trước khi gửi thông báo Wishlist
      const currentRows = await database
        .select({
          id: listings.id,
          status: listings.status,
          deletedAt: listings.deletedAt,
          academicMeta: listings.academicMeta,
        })
        .from(listings)
        .where(eq(listings.id, payload.listingId))
        .limit(1);

      const currentListing = currentRows[0];
      if (
        !currentListing ||
        currentListing.deletedAt !== null ||
        currentListing.status !== 'ACTIVE'
      ) {
        return;
      }

      await notifyMatchingWishlistsForNewListing(
        {
          ...payload,
          courseCode: currentListing.academicMeta?.courseCode ?? null,
        },
        database,
        {
          limit: WISHLIST_MATCH_BATCH_LIMIT,
          emailSender,
          telegramSender,
          signal,
          now: referenceNow,
        }
      );
    },

    [OUTBOX_TOPICS.APPOINTMENT_REMINDER_2H]: async ({
      db: database,
      event,
      signal,
    }) => {
      const { appointmentId } = appointmentReminderPayloadSchema.parse(
        event.payload
      );

      // Bắt buộc kiểm tra lại trạng thái mới nhất trong DB tại thời điểm dispatch
      const apptRows = await database
        .select({
          id: meetupAppointments.id,
          appointmentCode: meetupAppointments.appointmentCode,
          status: meetupAppointments.status,
          buyerId: meetupAppointments.buyerId,
          sellerId: meetupAppointments.sellerId,
          meetupScheduledAt: meetupAppointments.meetupScheduledAt,
          listingTitle: listings.title,
          landmarkName: hanoiLandmarks.name,
        })
        .from(meetupAppointments)
        .innerJoin(listings, eq(meetupAppointments.listingId, listings.id))
        .innerJoin(
          hanoiLandmarks,
          eq(meetupAppointments.meetupLandmarkId, hanoiLandmarks.id)
        )
        .where(eq(meetupAppointments.id, appointmentId))
        .limit(1);

      const appt = apptRows[0];
      if (!appt || appt.status !== 'CONFIRMED_RESERVED') {
        // Lịch hẹn đã hủy/hoàn tất -> bỏ qua nhẹ nhàng và đánh dấu PROCESSED
        return;
      }

      const partyRows = await database
        .select({
          id: users.id,
          email: users.email,
          fullName: users.fullName,
          isBanned: users.isBanned,
          deletedAt: users.deletedAt,
        })
        .from(users)
        .where(
          and(
            inArray(users.id, [appt.buyerId, appt.sellerId]),
            isNull(users.deletedAt),
            eq(users.isBanned, false)
          )
        );

      const scheduledAtText = formatVietnamDateTime(appt.meetupScheduledAt);

      for (const recipient of partyRows) {
        await routeUserNotification(
          {
            recipientUserId: recipient.id,
            topic: OUTBOX_TOPICS.APPOINTMENT_REMINDER_2H,
            telegramText: `[CamPass] Nhắc lịch hẹn #${appt.appointmentCode} sau 2 giờ:\n• Món đồ: ${appt.listingTitle}\n• Điểm hẹn: ${appt.landmarkName}\n• Thời gian: ${scheduledAtText}\nLưu ý: Không chuyển khoản cọc trước khi gặp mặt.`,
            email: {
              to: recipient.email,
              tag: 'APPOINTMENT_REMINDER',
              subject: `[CamPass] Nhắc lịch hẹn xem đồ sau 2 giờ — #${appt.appointmentCode}`,
              html: buildAppointmentReminderEmailHtml({
                recipientName: recipient.fullName,
                listingTitle: appt.listingTitle,
                landmarkName: appt.landmarkName,
                scheduledAtText,
                appointmentCode: appt.appointmentCode,
              }),
            },
          },
          {
            database,
            emailSender,
            telegramSender,
            signal,
            now: referenceNow,
          }
        );
      }
    },

    [OUTBOX_TOPICS.APPOINTMENT_NOTIFY]: async ({
      db: database,
      event,
      signal,
    }) => {
      const payload = appointmentNotifyPayloadSchema.parse(event.payload);
      const { appointmentId } = payload;
      const normalizedEventType: NormalizedAppointmentNotifyEventType =
        payload.eventType === 'NO_SHOW_FLAGGED'
          ? 'NO_SHOW'
          : payload.eventType;

      const apptRows = await database
        .select({
          id: meetupAppointments.id,
          appointmentCode: meetupAppointments.appointmentCode,
          status: meetupAppointments.status,
          buyerId: meetupAppointments.buyerId,
          sellerId: meetupAppointments.sellerId,
          noShowReportedBy: meetupAppointments.noShowReportedBy,
          meetupScheduledAt: meetupAppointments.meetupScheduledAt,
          listingTitle: listings.title,
          landmarkName: hanoiLandmarks.name,
        })
        .from(meetupAppointments)
        .innerJoin(listings, eq(meetupAppointments.listingId, listings.id))
        .innerJoin(
          hanoiLandmarks,
          eq(meetupAppointments.meetupLandmarkId, hanoiLandmarks.id)
        )
        .where(eq(meetupAppointments.id, appointmentId))
        .limit(1);

      const appt = apptRows[0];
      if (!appt) {
        return;
      }

      // Chống gửi thông báo lỗi thời nếu trạng thái lịch hẹn đã thay đổi
      if (
        ((normalizedEventType === 'CONFIRMED_RESERVED' ||
          normalizedEventType === 'RESCHEDULE_PROPOSED' ||
          normalizedEventType === 'RESCHEDULE_ACCEPTED') &&
          appt.status !== 'CONFIRMED_RESERVED') ||
        (normalizedEventType === 'CREATED' &&
          appt.status !== 'PENDING_ACCEPT') ||
        (normalizedEventType === 'CANCELLED_EARLY' &&
          appt.status !== 'CANCELLED_EARLY') ||
        (normalizedEventType === 'MET_NO_DEAL' &&
          appt.status !== 'MET_NO_DEAL') ||
        ((normalizedEventType === 'NO_SHOW' ||
          normalizedEventType === 'NO_SHOW_APPEALED') &&
          appt.status !== 'NO_SHOW_FLAGGED')
      ) {
        return;
      }

      let targetUserIds: string[];
      if (normalizedEventType === 'CREATED') {
        targetUserIds = [appt.sellerId];
      } else if (normalizedEventType === 'CONFIRMED_RESERVED') {
        targetUserIds = [appt.buyerId];
      } else if (normalizedEventType === 'NO_SHOW') {
        if (payload.absentUserId) {
          targetUserIds = [payload.absentUserId];
        } else if (appt.noShowReportedBy) {
          targetUserIds = [
            appt.noShowReportedBy === appt.sellerId
              ? appt.buyerId
              : appt.sellerId,
          ];
        } else {
          targetUserIds = [appt.buyerId, appt.sellerId];
        }
      } else if (payload.recipientUserId) {
        targetUserIds = [payload.recipientUserId];
      } else if (payload.cancelledByUserId) {
        targetUserIds = [
          payload.cancelledByUserId === appt.buyerId
            ? appt.sellerId
            : appt.buyerId,
        ];
      } else {
        targetUserIds = [appt.buyerId, appt.sellerId];
      }

      const recipients = await database
        .select({
          id: users.id,
          email: users.email,
          fullName: users.fullName,
        })
        .from(users)
        .where(
          and(
            inArray(users.id, targetUserIds),
            isNull(users.deletedAt),
            eq(users.isBanned, false)
          )
        );

      const scheduledAtText = formatVietnamDateTime(appt.meetupScheduledAt);

      for (const recipient of recipients) {
        await routeUserNotification(
          {
            recipientUserId: recipient.id,
            topic: 'APPOINTMENT_NOTIFY',
            telegramText: buildAppointmentNotifyTelegramText({
              eventType: normalizedEventType,
              listingTitle: appt.listingTitle,
              landmarkName: appt.landmarkName,
              scheduledAtText,
              appointmentCode: appt.appointmentCode,
            }),
            email: {
              to: recipient.email,
              tag: 'APPOINTMENT_REMINDER',
              subject: buildAppointmentNotifySubject(
                normalizedEventType,
                appt.appointmentCode
              ),
              html: buildAppointmentNotifyEmailHtml({
                recipientName: recipient.fullName,
                eventType: normalizedEventType,
                listingTitle: appt.listingTitle,
                landmarkName: appt.landmarkName,
                scheduledAtText,
                appointmentCode: appt.appointmentCode,
              }),
            },
          },
          {
            database,
            emailSender,
            telegramSender,
            signal,
            now: referenceNow,
          }
        );
      }
    },

    [OUTBOX_TOPICS.MEDIA_STORAGE_PURGE]: async ({ db: database, event }) => {
      const payload = mediaStoragePurgePayloadSchema.parse(event.payload);

      if (payload.assetId) {
        const rows = await database
          .select({
            id: mediaAssets.id,
            storageKey: mediaAssets.storageKey,
            status: mediaAssets.status,
          })
          .from(mediaAssets)
          .where(eq(mediaAssets.id, payload.assetId))
          .limit(1);

        const asset = rows[0];
        if (!asset || asset.status === 'DELETED' || asset.status === 'ATTACHED') {
          return;
        }

        await storageAdapter.deleteByStorageKeys([asset.storageKey]);

        await database
          .update(mediaAssets)
          .set({
            status: 'DELETED',
            deletedAt: sql`NOW()`,
          })
          .where(
            and(
              eq(mediaAssets.id, asset.id),
              inArray(mediaAssets.status, ['PENDING_DELETE', 'STAGED'])
            )
          );
        return;
      }

      if (payload.storageKey) {
        await storageAdapter.deleteByStorageKeys([payload.storageKey]);
        await database
          .update(mediaAssets)
          .set({
            status: 'DELETED',
            deletedAt: sql`NOW()`,
          })
          .where(
            and(
              eq(mediaAssets.storageKey, payload.storageKey),
              inArray(mediaAssets.status, ['PENDING_DELETE', 'STAGED'])
            )
          );
        return;
      }

      if (payload.legacyFileIds && payload.legacyFileIds.length > 0) {
        await deleteImageKitFiles(payload.legacyFileIds);
      }
    },

    [OUTBOX_TOPICS.PRICE_OFFER_RECEIVED]: async ({
      db: database,
      event,
      signal,
    }) => {
      const payload = priceOfferReceivedPayloadSchema.parse(event.payload);

      const offerRows = await database
        .select({
          id: priceOffers.id,
          status: priceOffers.status,
          sellerId: priceOffers.sellerId,
          listingTitle: listings.title,
          sellerEmail: users.email,
          sellerFullName: users.fullName,
          sellerIsBanned: users.isBanned,
          sellerDeletedAt: users.deletedAt,
        })
        .from(priceOffers)
        .innerJoin(listings, eq(priceOffers.listingId, listings.id))
        .innerJoin(users, eq(priceOffers.sellerId, users.id))
        .where(eq(priceOffers.id, payload.offerId))
        .limit(1);

      const row = offerRows[0];
      if (
        !row ||
        (row.status !== 'PENDING' && row.status !== 'AUTO_ACCEPTED') ||
        row.sellerIsBanned ||
        row.sellerDeletedAt !== null
      ) {
        return;
      }

      const isAutoAccepted = row.status === 'AUTO_ACCEPTED';
      const formattedOffer = `${new Intl.NumberFormat('vi-VN').format(payload.offeredPriceVnd)}đ`;
      await routeUserNotification(
        {
          recipientUserId: row.sellerId,
          topic: OUTBOX_TOPICS.PRICE_OFFER_RECEIVED,
          telegramText: isAutoAccepted
            ? `[CamPass] Đề nghị trả giá (-${payload.discountPercent}%) đã tự động chốt theo giá sàn:\n• Món: ${row.listingTitle}\n• Giá đã chốt: ${formattedOffer}\nMở CamPass để theo dõi lịch hẹn của người mua!`
            : `[CamPass] Đề nghị trả giá mới (-${payload.discountPercent}%):\n• Món: ${row.listingTitle}\n• Giá đề xuất: ${formattedOffer}\nMở CamPass để Đồng ý hoặc Từ chối 1 chạm!`,
          email: {
            to: row.sellerEmail,
            tag: 'NEW_CHAT_INQUIRY',
            subject: isAutoAccepted
              ? `[CamPass] Đã tự chốt trả giá -${payload.discountPercent}% (${formattedOffer})`
              : `[CamPass] Có đề nghị trả giá văn minh -${payload.discountPercent}% (${formattedOffer})`,
            html: `
            <div style="font-family:system-ui,-apple-system,sans-serif;max-width:520px;margin:0 auto;padding:24px;border:1px solid #e2e8f0;border-radius:16px;">
              <h2 style="color:#065f46;margin:0 0 12px;">${isAutoAccepted ? `Đã tự động chốt giá (-${payload.discountPercent}%)` : `Đề nghị trả giá mới (-${payload.discountPercent}%)`}</h2>
              <p>Chào <strong>${escapeHtml(row.sellerFullName)}</strong>,</p>
              <p>${
                isAutoAccepted
                  ? `Hệ thống đã tự động chốt đề nghị mức giá <strong>${escapeHtml(formattedOffer)}</strong> theo giá sàn bạn cài cho món <strong>${escapeHtml(row.listingTitle)}</strong>.`
                  : `Một thành viên vừa gửi đề nghị mức giá <strong>${escapeHtml(formattedOffer)}</strong> cho món <strong>${escapeHtml(row.listingTitle)}</strong>.`
              }</p>
              <p>${isAutoAccepted ? 'Mở CamPass để chuẩn bị đón lịch hẹn từ người mua nhé!' : 'Mở CamPass để Đồng ý hoặc Từ chối 1 chạm ngay!'}</p>
            </div>
          `.trim(),
          },
        },
        {
          database,
          emailSender,
          telegramSender,
          signal,
          now: referenceNow,
        }
      );
    },

    [PRICE_OFFER_RESPONDED_TOPIC]: async ({
      db: database,
      event,
      signal,
    }) => {
      const payload = priceOfferRespondedPayloadSchema.parse(event.payload);

      const offerRows = await database
        .select({
          id: priceOffers.id,
          status: priceOffers.status,
          buyerId: priceOffers.buyerId,
          listingTitle: listings.title,
          listingSlug: listings.slug,
          buyerEmail: users.email,
          buyerFullName: users.fullName,
          buyerIsBanned: users.isBanned,
          buyerDeletedAt: users.deletedAt,
        })
        .from(priceOffers)
        .innerJoin(listings, eq(priceOffers.listingId, listings.id))
        .innerJoin(users, eq(priceOffers.buyerId, users.id))
        .where(eq(priceOffers.id, payload.offerId))
        .limit(1);

      const row = offerRows[0];
      if (
        !row ||
        row.status !== payload.decision ||
        row.buyerIsBanned ||
        row.buyerDeletedAt !== null
      ) {
        return;
      }

      const env = getEnv();
      const targetUrl = payload.conversationId
        ? `${env.NEXT_PUBLIC_APP_URL}/messages?c=${payload.conversationId}`
        : `${env.NEXT_PUBLIC_APP_URL}/items/${encodeURIComponent(row.listingSlug)}`;
      const formattedOffer = `${new Intl.NumberFormat('vi-VN').format(payload.offeredPriceVnd)}đ`;
      const accepted = payload.decision === 'ACCEPTED';

      const telegramText = accepted
        ? `[CamPass] Người bán đã đồng ý mức trả giá ${formattedOffer} (-${payload.discountPercent}%):\n• Món: ${row.listingTitle}\nĐặt lịch hẹn giữ chỗ ngay: ${targetUrl}`
        : `[CamPass] Người bán chưa thể nhận mức trả giá ${formattedOffer} (-${payload.discountPercent}%) cho "${row.listingTitle}".\nMở hội thoại để trao đổi thêm: ${targetUrl}`;

      const subject = accepted
        ? `[CamPass] Đã chốt mức trả giá ${formattedOffer} cho "${row.listingTitle}"`
        : `[CamPass] Phản hồi đề nghị trả giá cho "${row.listingTitle}"`;

      await routeUserNotification(
        {
          recipientUserId: row.buyerId,
          topic: OUTBOX_TOPICS.PRICE_OFFER_RECEIVED,
          telegramText,
          email: {
            to: row.buyerEmail,
            tag: 'NEW_CHAT_INQUIRY',
            subject,
            html: `
            <div style="font-family:system-ui,-apple-system,sans-serif;max-width:520px;margin:0 auto;padding:24px;border:1px solid #e2e8f0;border-radius:16px;">
              <h2 style="color:#065f46;margin:0 0 12px;">${accepted ? 'Người bán đã chấp nhận mức giá bạn đề nghị!' : 'Phản hồi đề nghị trả giá văn minh'}</h2>
              <p>Chào <strong>${escapeHtml(row.buyerFullName)}</strong>,</p>
              <p>${
                accepted
                  ? `Người bán đã đồng ý mức trả giá <strong>${escapeHtml(formattedOffer)}</strong> (-${payload.discountPercent}%) cho món <strong>${escapeHtml(row.listingTitle)}</strong>.`
                  : `Người bán chưa thể nhận mức trả giá <strong>${escapeHtml(formattedOffer)}</strong> (-${payload.discountPercent}%) cho món <strong>${escapeHtml(row.listingTitle)}</strong>.`
              }</p>
              <p><a href="${escapeHtml(targetUrl)}" style="color:#047857;font-weight:600;">${accepted ? 'Mở CamPass đặt lịch hẹn ngay →' : 'Mở phòng chat để trao đổi thêm →'}</a></p>
            </div>
          `.trim(),
          },
        },
        {
          database,
          emailSender,
          telegramSender,
          signal,
          now: referenceNow,
        }
      );
    },

    [OUTBOX_TOPICS.REVIEW_BLIND_WINDOW_PUBLISH]: async ({
      db: database,
      event,
    }) => {
      const { appointmentId } = reviewBlindWindowPublishPayloadSchema.parse(
        event.payload
      );

      const publishedRows = await database.transaction(async (tx) => {
        const revealed = await tx
          .update(reviews)
          .set({
            publishedAt: sql`NOW()`,
          })
          .where(
            and(
              eq(reviews.appointmentId, appointmentId),
              isNull(reviews.publishedAt)
            )
          )
          .returning({
            reviewerId: reviews.reviewerId,
            revieweeId: reviews.revieweeId,
            rating: reviews.rating,
            isOnTime: reviews.isOnTime,
          });

        if (revealed.length > 0) {
          await applyTrustScoreForRevealedReviewsInTx(tx, {
            appointmentId,
            revealedReviews: revealed,
            now: referenceNow ?? new Date(),
          });
        }

        return revealed;
      });

      if (publishedRows.length > 0) {
        const revieweeIds = Array.from(
          new Set(publishedRows.map((r) => r.revieweeId))
        );
        const profileRows = await database
          .select({ username: users.username })
          .from(users)
          .where(inArray(users.id, revieweeIds));
        invalidateListingCaches(undefined, {
          home: false,
          listings: false,
          bookSwap: false,
          extraProfileUsernames: profileRows.map((p) => p.username),
        });
      }
    },

    [OUTBOX_TOPICS.WANTED_PITCH_RECEIVED]: async ({
      db: database,
      event,
      signal,
    }) => {
      const payload = wantedPitchReceivedPayloadSchema.parse(event.payload);

      const rows = await database
        .select({
          pitchId: wantedPitches.id,
          buyerId: wantedRequests.buyerId,
          requestStatus: wantedRequests.status,
          requestTitle: wantedRequests.title,
          buyerEmail: users.email,
          buyerFullName: users.fullName,
          buyerIsBanned: users.isBanned,
          buyerDeletedAt: users.deletedAt,
        })
        .from(wantedPitches)
        .innerJoin(
          wantedRequests,
          eq(wantedPitches.wantedRequestId, wantedRequests.id)
        )
        .innerJoin(users, eq(wantedRequests.buyerId, users.id))
        .where(eq(wantedPitches.id, payload.pitchId))
        .limit(1);

      const row = rows[0];
      if (
        !row ||
        row.requestStatus !== 'OPEN' ||
        row.buyerIsBanned ||
        row.buyerDeletedAt !== null
      ) {
        return;
      }

      const formattedPrice =
        payload.listingPriceVnd === 0
          ? '0đ (Tặng miễn phí)'
          : `${new Intl.NumberFormat('vi-VN').format(payload.listingPriceVnd)}đ`;

      await routeUserNotification(
        {
          recipientUserId: row.buyerId,
          topic: OUTBOX_TOPICS.WANTED_PITCH_RECEIVED,
          telegramText: `[CamPass] Có bạn chào món cho yêu cầu "${row.requestTitle}":\n• Món: ${payload.listingTitle}\n• Giá: ${formattedPrice}\nMở mục Cần tìm trên CamPass để xem và chốt lịch hẹn!`,
          email: {
            to: row.buyerEmail,
            tag: 'WISHLIST_MATCH',
            subject: `[CamPass] Có bạn chào món cho yêu cầu "${row.requestTitle}"`,
            html: `
            <div style="font-family:system-ui,-apple-system,sans-serif;max-width:520px;margin:0 auto;padding:24px;border:1px solid #e2e8f0;border-radius:16px;">
              <h2 style="color:#065f46;margin:0 0 12px;">Có sinh viên vừa chào món khớp yêu cầu của bạn!</h2>
              <p>Chào <strong>${escapeHtml(row.buyerFullName)}</strong>,</p>
              <p>Yêu cầu cần tìm <strong>${escapeHtml(row.requestTitle)}</strong> vừa nhận được 1 lượt chào món:</p>
              <ul>
                <li><strong>Món đồ:</strong> ${escapeHtml(payload.listingTitle)}</li>
                <li><strong>Giá tham khảo:</strong> ${escapeHtml(formattedPrice)}</li>
              </ul>
              <p>Mở mục Cần tìm trên CamPass để xem chi tiết và hẹn gặp tại điểm an toàn.</p>
            </div>
          `.trim(),
          },
        },
        {
          database,
          emailSender,
          telegramSender,
          signal,
          now: referenceNow,
        }
      );
    },

    [OUTBOX_TOPICS.NEW_CHAT_MESSAGE_NOTIFY]: async ({
      db: database,
      event,
      signal,
    }) => {
      const payload = newChatMessageNotifyPayloadSchema.parse(event.payload);

      const [recipientRows, senderRows, listingRows] = await Promise.all([
        database
          .select({
            id: users.id,
            email: users.email,
            fullName: users.fullName,
            isBanned: users.isBanned,
            deletedAt: users.deletedAt,
          })
          .from(users)
          .where(eq(users.id, payload.recipientId))
          .limit(1),
        database
          .select({
            fullName: users.fullName,
          })
          .from(users)
          .where(eq(users.id, payload.senderId))
          .limit(1),
        database
          .select({
            title: listings.title,
          })
          .from(listings)
          .where(eq(listings.id, payload.listingId))
          .limit(1),
      ]);

      const recipient = recipientRows[0];
      const sender = senderRows[0];
      const listing = listingRows[0];

      if (
        !recipient ||
        recipient.isBanned ||
        recipient.deletedAt !== null ||
        !sender ||
        !listing
      ) {
        return;
      }

      const env = getEnv();
      const conversationUrl = `${env.NEXT_PUBLIC_APP_URL}/messages?c=${payload.conversationId}`;
      const preview = payload.messagePreview.slice(0, 180);

      await routeUserNotification(
        {
          recipientUserId: recipient.id,
          topic: OUTBOX_TOPICS.NEW_CHAT_MESSAGE_NOTIFY,
          telegramText: `[CamPass] ${sender.fullName} vừa nhắn hỏi về "${listing.title}":\n"${preview}"\nTrả lời ngay: ${conversationUrl}`,
          email: {
            to: recipient.email,
            tag: 'NEW_CHAT_INQUIRY',
            subject: `[CamPass] ${sender.fullName} vừa nhắn hỏi về "${listing.title}"`,
            html: buildNewChatInquiryEmailHtml({
              recipientName: recipient.fullName,
              senderName: sender.fullName,
              listingTitle: listing.title,
              messagePreview: preview,
              conversationUrl,
            }),
          },
        },
        {
          database,
          emailSender,
          telegramSender,
          signal,
          now: referenceNow,
        }
      );
    },

    [OUTBOX_TOPICS.GIVEAWAY_HOLD_EXPIRE_CHECK]: async ({
      db: database,
      event,
    }) => {
      const payload = giveawayHoldExpireCheckPayloadSchema.parse(event.payload);
      await releaseExpiredGiveawayHoldInDb(database, {
        claimId: payload.claimId,
        listingId: payload.listingId,
        now: referenceNow,
      });
      const slugRows = await database
        .select({ slug: listings.slug })
        .from(listings)
        .where(eq(listings.id, payload.listingId))
        .limit(1);
      invalidateListingCaches(slugRows[0]?.slug);
    },
  };
}

/**
 * Dispatcher xử lý lô Outbox ngoài DB Transaction:
 * 1. Claim <= 50 sự kiện bằng `claimPendingOutboxBatch` (đã đóng Transaction).
 * 2. Gọi từng handler tương ứng (mỗi HTTP call ngoài gắn `AbortSignal.timeout(3500)`).
 * 3. Thành công -> `PROCESSED` + `processed_at = NOW()`.
 * 4. Thất bại -> Backoff lũy tiến `15s -> 60s -> 240s -> 960s -> 3840s`, vượt `max_attempts` -> `DEAD_LETTER`.
 */
export async function dispatchPendingOutboxBatch(
  database: AppDatabase = db,
  options?: DispatchOutboxBatchOptions
): Promise<DispatchOutboxBatchStats> {
  const limit = options?.limit ?? OUTBOX_DEFAULT_BATCH_LIMIT;
  const claimedEvents = await claimPendingOutboxBatch(database, limit);

  const stats: DispatchOutboxBatchStats = {
    claimed: claimedEvents.length,
    processed: 0,
    retried: 0,
    deadLettered: 0,
  };

  if (claimedEvents.length === 0) {
    return stats;
  }

  const defaultHandlers = createDefaultOutboxHandlers({
    emailSender: options?.emailSender,
    telegramSender: options?.telegramSender,
    storageAdapter: options?.storageAdapter,
    now: options?.now,
  });

  const mergedHandlers: Record<string, OutboxTopicHandler | undefined> = {
    ...defaultHandlers,
    ...(options?.handlers ?? {}),
  };

  for (const event of claimedEvents) {
    const handler = mergedHandlers[event.topic];

    try {
      if (!handler) {
        throw new Error(`No outbox handler registered for topic "${event.topic}"`);
      }

      const signal = AbortSignal.timeout(OUTBOX_EXTERNAL_FETCH_TIMEOUT_MS);
      await handler({ db: database, event, signal });

      await database
        .update(outboxEvents)
        .set({
          status: 'PROCESSED',
          processedAt: sql`NOW()`,
          lastError: null,
        })
        .where(eq(outboxEvents.id, event.id));

      stats.processed += 1;
    } catch (error) {
      const errorMessage = formatErrorMessage(error);

      if (event.attempts >= event.maxAttempts) {
        await database
          .update(outboxEvents)
          .set({
            status: 'DEAD_LETTER',
            lastError: errorMessage,
          })
          .where(eq(outboxEvents.id, event.id));

        stats.deadLettered += 1;
      } else {
        const backoffSeconds = computeOutboxBackoffSeconds(event.attempts);
        await database
          .update(outboxEvents)
          .set({
            status: 'PENDING',
            lastError: errorMessage,
            nextRetryAt: sql`NOW() + make_interval(secs => ${backoffSeconds})`,
          })
          .where(eq(outboxEvents.id, event.id));

        stats.retried += 1;
      }
    }
  }

  return stats;
}
