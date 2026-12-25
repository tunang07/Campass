import 'server-only';

import crypto from 'node:crypto';
import { and, asc, desc, eq, gt, inArray, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db, extractQueryRows, type AppDatabase } from '@/db';
import { ensureDatabaseReady } from '@/db/ensure-ready';
import {
  conversations,
  hanoiLandmarks,
  listings,
  meetupAppointments,
  messages,
  users,
} from '@/db/schema';
import { evaluateDynamicAgeTier } from '@/lib/age-guard';
import { evaluateGiveawayEarlyAccess } from '@/lib/early-access-guard';
import {
  optionalIdempotencyKeySchema,
  runWithTransactionalIdempotency,
} from '@/lib/idempotency';
import {
  isSafeCdnMediaUrl,
  resolveVerifiedAssetMediaUrl,
} from '@/lib/media/safe-media-url';
import { inspectChatMessageSafety } from '@/lib/moderation';
import { consumeRateLimit } from '@/lib/rate-limit';
import { recordTelemetryEvent } from '@/lib/telemetry';
import {
  getActivePriceOfferForListingBuyer,
  type ActivePriceOfferSummaryDto,
} from '@/modules/catalog';
import {
  normalizeMediaReference,
  verifyAndAttachMediaAssetsInTx,
  type MediaAssetReference,
} from '@/modules/media';
import { enqueueOutboxEvent, OUTBOX_TOPICS } from '@/lib/outbox';
import { actionErr, actionOk, type ActionResult } from '@/types/actions';

export interface PublicChatMessageAttachment {
  assetId: string;
  url: string;
  storageKey: string;
  width: number | null;
  height: number | null;
}

export interface PublicChatMessageMetadata {
  appointmentId?: string;
  appointmentCode?: string;
  landmarkName?: string;
  landmarkShortName?: string;
  meetupScheduledAtIso?: string;
  agreedReferencePriceVnd?: number;
  offeredPriceVnd?: number;
  stakeCamCoinRequested?: boolean;
  attachments?: PublicChatMessageAttachment[];
}

function isSafeChatAttachmentUrl(rawUrl: string): boolean {
  return isSafeCdnMediaUrl(rawUrl, {
    allowLocalDemoPaths: true,
    allowDevDataImage: process.env.NODE_ENV !== 'production',
  });
}

/**
 * Lọc metadata công khai cho tin nhắn chat:
 * Tuyệt đối chỉ cho phép các khóa công khai của lịch hẹn / đề xuất giá / ảnh WebP đã tách EXIF,
 * KHÔNG BAO GIỜ rò rỉ SĐT hay PII.
 */
export function sanitizePublicMessageMetadata(
  raw: Record<string, unknown> | null | undefined
): PublicChatMessageMetadata | null {
  if (!raw || typeof raw !== 'object') {
    return null;
  }

  const out: PublicChatMessageMetadata = {};
  if (typeof raw.appointmentId === 'string')
    out.appointmentId = raw.appointmentId;
  if (typeof raw.appointmentCode === 'string')
    out.appointmentCode = raw.appointmentCode;
  if (typeof raw.landmarkName === 'string') out.landmarkName = raw.landmarkName;
  if (typeof raw.landmarkShortName === 'string')
    out.landmarkShortName = raw.landmarkShortName;
  if (typeof raw.meetupScheduledAtIso === 'string')
    out.meetupScheduledAtIso = raw.meetupScheduledAtIso;
  if (typeof raw.agreedReferencePriceVnd === 'number')
    out.agreedReferencePriceVnd = raw.agreedReferencePriceVnd;
  if (typeof raw.offeredPriceVnd === 'number')
    out.offeredPriceVnd = raw.offeredPriceVnd;
  if (typeof raw.stakeCamCoinRequested === 'boolean')
    out.stakeCamCoinRequested = raw.stakeCamCoinRequested;
  if (Array.isArray(raw.attachments)) {
    const cleanAttachments: PublicChatMessageAttachment[] = [];
    for (const item of raw.attachments.slice(0, 3)) {
      if (!item || typeof item !== 'object') continue;
      const obj = item as Record<string, unknown>;
      if (
        typeof obj.assetId === 'string' &&
        typeof obj.url === 'string' &&
        isSafeChatAttachmentUrl(obj.url) &&
        typeof obj.storageKey === 'string'
      ) {
        cleanAttachments.push({
          assetId: obj.assetId,
          url: obj.url.trim(),
          storageKey: obj.storageKey,
          width: typeof obj.width === 'number' ? obj.width : null,
          height: typeof obj.height === 'number' ? obj.height : null,
        });
      }
    }
    if (cleanAttachments.length > 0) {
      out.attachments = cleanAttachments;
    }
  }

  return Object.keys(out).length > 0 ? out : null;
}

const uuidSchema = z.string().uuid();
const ONE_TAP_HANDOVER_MAX_PRICE_VND = 150_000;
const CHAT_POLL_MEMORY_WINDOW_MS = 60_000;
const CHAT_POLL_MEMORY_LIMIT_PER_MINUTE = 90;
const CHAT_POLL_MEMORY_MAX_BUCKETS = 5_000;

interface MemoryPollBucket {
  count: number;
  resetAtMs: number;
}

const chatPollBuckets = new Map<string, MemoryPollBucket>();

/**
 * Bộ bảo vệ đọc nhẹ trên RAM cho endpoint Delta Sync (`90 req/phút/user`, 0 ghi bảng `rate_limits`).
 */
export function consumeChatPollMemoryRateLimit(
  userId: string,
  nowMs: number = Date.now()
): { allowed: boolean; remaining: number; resetAtMs: number } {
  if (chatPollBuckets.size >= CHAT_POLL_MEMORY_MAX_BUCKETS) {
    for (const [k, bucket] of chatPollBuckets) {
      if (bucket.resetAtMs <= nowMs) {
        chatPollBuckets.delete(k);
      }
    }
    if (chatPollBuckets.size >= CHAT_POLL_MEMORY_MAX_BUCKETS) {
      const oldestKey = chatPollBuckets.keys().next().value;
      if (oldestKey) {
        chatPollBuckets.delete(oldestKey);
      }
    }
  }

  const existing = chatPollBuckets.get(userId);
  if (!existing || existing.resetAtMs <= nowMs) {
    const resetAtMs = nowMs + CHAT_POLL_MEMORY_WINDOW_MS;
    chatPollBuckets.set(userId, { count: 1, resetAtMs });
    return {
      allowed: true,
      remaining: CHAT_POLL_MEMORY_LIMIT_PER_MINUTE - 1,
      resetAtMs,
    };
  }

  if (existing.count >= CHAT_POLL_MEMORY_LIMIT_PER_MINUTE) {
    return {
      allowed: false,
      remaining: 0,
      resetAtMs: existing.resetAtMs,
    };
  }

  existing.count += 1;
  return {
    allowed: true,
    remaining: CHAT_POLL_MEMORY_LIMIT_PER_MINUTE - existing.count,
    resetAtMs: existing.resetAtMs,
  };
}

export function resetChatPollMemoryRateLimitForTesting(): void {
  chatPollBuckets.clear();
}

/**
 * Chống lỗi Split-Brain trên Oracle ARM / Docker PostgreSQL:
 * Chỉ bật Supabase Realtime khi `NEXT_PUBLIC_SUPABASE_URL` không phải bản demo VÀ
 * `DATABASE_URL` thực sự trỏ tới hạ tầng Supabase (`*.supabase.co` hoặc `*.supabase.com`) khớp cùng project ref.
 */
export function isSupabaseRealtimeSyncedWithDatabase(params: {
  supabaseUrl: string;
  databaseUrl: string;
}): boolean {
  const rawSupa = params.supabaseUrl.trim();
  const rawDb = params.databaseUrl.trim();
  if (!rawSupa || !rawDb || rawDb.startsWith('pglite://')) {
    return false;
  }

  try {
    const supaParsed = new URL(rawSupa);
    const supaHost = supaParsed.hostname.toLowerCase();
    if (
      supaHost === 'campass-demo.supabase.co' ||
      (!supaHost.endsWith('.supabase.co') && !supaHost.endsWith('.supabase.com'))
    ) {
      return false;
    }

    const projectRef = supaHost.split('.')[0]?.trim() ?? '';
    if (!projectRef || projectRef === 'campass-demo') {
      return false;
    }

    const dbParsed = new URL(rawDb);
    const dbHost = dbParsed.hostname.toLowerCase();
    if (!dbHost.endsWith('.supabase.co') && !dbHost.endsWith('.supabase.com')) {
      return false;
    }

    const dbUser = decodeURIComponent(dbParsed.username || '').toLowerCase();
    const directHostMatch =
      dbHost === `db.${projectRef}.supabase.co` ||
      dbHost === `${projectRef}.supabase.co` ||
      dbHost === `db.${projectRef}.supabase.com` ||
      dbHost.includes(`.${projectRef}.`);
    const poolerUserMatch =
      dbHost.endsWith('.pooler.supabase.com') &&
      (dbUser === `postgres.${projectRef}` || dbUser.endsWith(`.${projectRef}`));

    return directHostMatch || poolerUserMatch;
  } catch {
    return false;
  }
}

export interface DraftListingChatContextDto {
  listingId: string;
  slug: string;
  title: string;
  priceVnd: number;
  isGiveaway: boolean;
  status: string;
  landmarkId: number;
  coverImageUrl: string | null;
  sellerId: string;
  sellerFullName: string;
  sellerUsername: string;
  sellerIsMinor1617: boolean;
  sellerIsEduVerified: boolean;
}

export type ResolveListingChatTargetResult =
  | { kind: 'existing_conversation'; conversationId: string }
  | { kind: 'draft_listing'; draftListingContext: DraftListingChatContextDto };

/**
 * Tra cứu CHỈ ĐỌC (`0` lệnh `INSERT`/`UPDATE`) cho luồng `GET /messages?listingId=...`:
 * - Nếu đã có hội thoại giữa `(listingId, buyerId)`: trả về `conversationId` hiện có.
 * - Nếu chưa có hội thoại và tin đăng hợp lệ của người bán khác: trả về `draftListingContext` để người mua bấm bắt đầu qua `POST`.
 */
export async function resolveConversationOrDraftListingForBuyer(
  buyerId: string,
  listingId: string,
  database: AppDatabase = db,
  now: Date = new Date()
): Promise<ActionResult<ResolveListingChatTargetResult>> {
  const parsedListingId = uuidSchema.safeParse(listingId);
  if (!parsedListingId.success) {
    return actionErr('VALIDATION_ERROR', 'Mã tin đăng không hợp lệ.');
  }

  const existingRows = await database
    .select({ id: conversations.id })
    .from(conversations)
    .where(
      and(
        eq(conversations.listingId, parsedListingId.data),
        eq(conversations.buyerId, buyerId)
      )
    )
    .limit(1);

  if (existingRows[0]) {
    return actionOk({
      kind: 'existing_conversation',
      conversationId: existingRows[0].id,
    });
  }

  const [itemRows, buyerRows] = await Promise.all([
    database
      .select({
        item: listings,
        sellerFullName: users.fullName,
        sellerUsername: users.username,
        sellerDateOfBirth: users.dateOfBirth,
        sellerIsEduVerified: users.isEduVerified,
        sellerBanned: users.isBanned,
        sellerDeletedAt: users.deletedAt,
      })
      .from(listings)
      .innerJoin(users, eq(listings.sellerId, users.id))
      .where(eq(listings.id, parsedListingId.data))
      .limit(1),
    database
      .select({
        id: users.id,
        isEduVerified: users.isEduVerified,
        trustScore: users.trustScore,
        completedPassesCount: users.completedPassesCount,
        noShowFlags: users.noShowFlags,
        isBanned: users.isBanned,
        deletedAt: users.deletedAt,
      })
      .from(users)
      .where(eq(users.id, buyerId))
      .limit(1),
  ]);

  const found = itemRows[0];
  if (
    !found ||
    found.item.deletedAt ||
    found.sellerBanned ||
    found.sellerDeletedAt
  ) {
    return actionErr('VALIDATION_ERROR', 'Tin đăng không tồn tại.');
  }

  const { item } = found;
  if (
    item.status !== 'ACTIVE' &&
    item.status !== 'RESERVED' &&
    item.status !== 'PASSED'
  ) {
    return actionErr(
      'CONFLICT',
      'Tin đăng này hiện đang tạm ẩn hoặc chờ kiểm duyệt nên chưa thể mở hội thoại mới.'
    );
  }

  if (item.sellerId === buyerId) {
    return actionErr(
      'VALIDATION_ERROR',
      'Đây là tin đăng của bạn — hãy xem tin nhắn từ người hỏi mua trong hộp thư.'
    );
  }

  const buyer = buyerRows[0];
  if (!buyer || buyer.deletedAt || buyer.isBanned) {
    return actionErr('FORBIDDEN', 'Tài khoản không hợp lệ hoặc đã bị khóa.');
  }

  const earlyAccess = evaluateGiveawayEarlyAccess({
    listing: {
      priceVnd: item.priceVnd,
      isGiveaway: item.isGiveaway,
      sellerId: item.sellerId,
      createdAt: item.createdAt,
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
    return actionErr(
      'FORBIDDEN',
      earlyAccess.reason ??
        'Tin tặng 0đ đang trong 15 phút ưu tiên sinh viên đã xác thực .edu.vn.'
    );
  }

  return actionOk({
    kind: 'draft_listing',
    draftListingContext: {
      listingId: item.id,
      slug: item.slug,
      title: item.title,
      priceVnd: item.priceVnd,
      isGiveaway: item.isGiveaway,
      status: item.status,
      landmarkId: item.landmarkId,
      coverImageUrl: item.images[0]?.url ?? null,
      sellerId: item.sellerId,
      sellerFullName: found.sellerFullName,
      sellerUsername: found.sellerUsername,
      sellerIsMinor1617:
        evaluateDynamicAgeTier(found.sellerDateOfBirth, now) === 'MINOR_16_17',
      sellerIsEduVerified: found.sellerIsEduVerified,
    },
  });
}

export async function getOrCreateConversationForBuyer(
  buyerId: string,
  listingId: string,
  database: AppDatabase = db,
  now: Date = new Date()
): Promise<ActionResult<{ conversationId: string }>> {
  const parsedListingId = uuidSchema.safeParse(listingId);
  if (!parsedListingId.success) {
    return actionErr('VALIDATION_ERROR', 'Mã tin đăng không hợp lệ.');
  }

  const [itemRows, buyerRows] = await Promise.all([
    database
      .select({
        item: listings,
        sellerBanned: users.isBanned,
        sellerDeletedAt: users.deletedAt,
      })
      .from(listings)
      .innerJoin(users, eq(listings.sellerId, users.id))
      .where(eq(listings.id, parsedListingId.data))
      .limit(1),
    database
      .select({
        id: users.id,
        isEduVerified: users.isEduVerified,
        trustScore: users.trustScore,
        completedPassesCount: users.completedPassesCount,
        noShowFlags: users.noShowFlags,
        isBanned: users.isBanned,
        deletedAt: users.deletedAt,
      })
      .from(users)
      .where(eq(users.id, buyerId))
      .limit(1),
  ]);

  const found = itemRows[0];
  if (
    !found ||
    found.item.deletedAt ||
    found.sellerBanned ||
    found.sellerDeletedAt
  ) {
    return actionErr('VALIDATION_ERROR', 'Tin đăng không tồn tại.');
  }

  const { item } = found;
  if (
    item.status !== 'ACTIVE' &&
    item.status !== 'RESERVED' &&
    item.status !== 'PASSED'
  ) {
    return actionErr(
      'CONFLICT',
      'Tin đăng này hiện đang tạm ẩn hoặc chờ kiểm duyệt nên chưa thể mở hội thoại mới.'
    );
  }

  if (item.sellerId === buyerId) {
    return actionErr(
      'VALIDATION_ERROR',
      'Đây là tin đăng của bạn — hãy xem tin nhắn từ người hỏi mua trong hộp thư.'
    );
  }

  const buyer = buyerRows[0];
  if (!buyer || buyer.deletedAt || buyer.isBanned) {
    return actionErr('FORBIDDEN', 'Tài khoản không hợp lệ hoặc đã bị khóa.');
  }

  // Chốt chặn #2: Cổng "Anti-Scalper Early Access 0đ 15 phút" tại tầng Server
  const earlyAccess = evaluateGiveawayEarlyAccess({
    listing: {
      priceVnd: item.priceVnd,
      isGiveaway: item.isGiveaway,
      sellerId: item.sellerId,
      createdAt: item.createdAt,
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
      channel: 'chat_open',
    });
    return actionErr(
      'FORBIDDEN',
      earlyAccess.reason ??
        'Tin tặng 0đ đang trong 15 phút ưu tiên sinh viên đã xác thực .edu.vn.'
    );
  }

  const upserted = await database
    .insert(conversations)
    .values({
      listingId: item.id,
      buyerId,
      sellerId: item.sellerId,
      lastMessageAt: now,
    })
    .onConflictDoUpdate({
      target: [conversations.listingId, conversations.buyerId],
      set: { lastMessageAt: now },
    })
    .returning({ id: conversations.id });

  return actionOk({ conversationId: upserted[0]!.id });
}

export const chatAttachmentInputSchema = z.object({
  assetId: z.string().uuid().optional(),
  fileId: z.string().trim().min(1).max(255).optional(),
  storageKey: z.string().trim().min(1).max(255).optional(),
  url: z.string().trim().max(2048).optional(),
  width: z.number().int().positive().max(10000).nullable().optional(),
  height: z.number().int().positive().max(10000).nullable().optional(),
});

export const sendMessageSchema = z
  .object({
    conversationId: z.string().uuid('Mã hội thoại không hợp lệ'),
    content: z
      .string()
      .trim()
      .max(1000, 'Tin nhắn tối đa 1000 ký tự')
      .optional()
      .default(''),
    messageType: z.enum(['TEXT', 'IMAGE']).default('TEXT'),
    attachments: z
      .array(chatAttachmentInputSchema)
      .max(3, 'Mỗi tin nhắn đính kèm tối đa 3 ảnh')
      .optional()
      .default([]),
    idempotencyKey: optionalIdempotencyKeySchema,
  })
  .refine(
    (val) => val.content.length > 0 || val.attachments.length > 0,
    {
      message: 'Tin nhắn hoặc ảnh đính kèm không được để trống',
      path: ['content'],
    }
  );

export type SendChatMessageInput = z.input<typeof sendMessageSchema>;

export async function sendChatMessageForUser(
  senderId: string,
  rawInput: SendChatMessageInput,
  database: AppDatabase = db,
  now: Date = new Date()
): Promise<
  ActionResult<{
    id: string;
    content: string;
    messageType: string;
    metadata: PublicChatMessageMetadata | null;
    createdAt: string;
  }>
> {
  const parsed = sendMessageSchema.safeParse(rawInput);
  if (!parsed.success) {
    return actionErr(
      'VALIDATION_ERROR',
      parsed.error.issues[0]?.message ?? 'Tin nhắn không hợp lệ'
    );
  }

  const convRows = await database
    .select()
    .from(conversations)
    .where(eq(conversations.id, parsed.data.conversationId))
    .limit(1);

  const conv = convRows[0];
  if (!conv) {
    return actionErr('VALIDATION_ERROR', 'Phòng chat không tồn tại.');
  }

  if (conv.buyerId !== senderId && conv.sellerId !== senderId) {
    return actionErr(
      'FORBIDDEN',
      'Bạn không có quyền gửi tin vào cuộc trò chuyện này.'
    );
  }

  if (senderId === conv.buyerId) {
    const [listingRows, buyerRows] = await Promise.all([
      database
        .select({
          priceVnd: listings.priceVnd,
          isGiveaway: listings.isGiveaway,
          sellerId: listings.sellerId,
          createdAt: listings.createdAt,
        })
        .from(listings)
        .where(eq(listings.id, conv.listingId))
        .limit(1),
      database
        .select({
          id: users.id,
          isEduVerified: users.isEduVerified,
          trustScore: users.trustScore,
          completedPassesCount: users.completedPassesCount,
          noShowFlags: users.noShowFlags,
        })
        .from(users)
        .where(eq(users.id, senderId))
        .limit(1),
    ]);

    const item = listingRows[0];
    const buyer = buyerRows[0];
    if (item && buyer) {
      const earlyAccess = evaluateGiveawayEarlyAccess({
        listing: item,
        viewer: buyer,
        now,
      });
      if (!earlyAccess.allowed) {
        recordTelemetryEvent('appointment.early_access_blocked', {
          channel: 'chat_send',
        });
        return actionErr(
          'FORBIDDEN',
          earlyAccess.reason ??
            'Tin tặng 0đ đang trong 15 phút ưu tiên sinh viên đã xác thực .edu.vn.'
        );
      }
    }
  }

  const activeAppts = await database
    .select({ id: meetupAppointments.id })
    .from(meetupAppointments)
    .where(
      and(
        eq(meetupAppointments.listingId, conv.listingId),
        eq(meetupAppointments.status, 'CONFIRMED_RESERVED')
      )
    )
    .limit(1);

  const hasAttachments = parsed.data.attachments.length > 0;
  const effectiveContent =
    parsed.data.content.length > 0
      ? parsed.data.content
      : '[Ảnh hiện trạng thực tế]';

  if (parsed.data.content.length > 0) {
    const safety = inspectChatMessageSafety(parsed.data.content, {
      enforcePinLeakGuard: activeAppts.length > 0,
    });

    if (!safety.safe) {
      return actionErr('VALIDATION_ERROR', safety.reason);
    }
  }

  const preview = effectiveContent.trim().slice(0, 140);
  const senderIsBuyer = senderId === conv.buyerId;
  const recipientId = senderIsBuyer ? conv.sellerId : conv.buyerId;

  return runWithTransactionalIdempotency(
    database,
    {
      scope: 'messaging.send_message',
      userId: senderId,
      idempotencyKey: parsed.data.idempotencyKey,
      now,
    },
    async (tx) => {
      const msgId = crypto.randomUUID();
      let verifiedAttachments: PublicChatMessageAttachment[] = [];

      if (hasAttachments) {
        const refs: MediaAssetReference[] = [];
        for (const att of parsed.data.attachments) {
          const norm = normalizeMediaReference(att);
          if (!norm) {
            return actionErr(
              'FORBIDDEN',
              'Ảnh đính kèm trong chat thiếu mã định danh hợp lệ.'
            );
          }
          refs.push(norm);
        }

        const attachRes = await verifyAndAttachMediaAssetsInTx(tx, {
          actorUserId: senderId,
          entityType: 'CHAT_MESSAGE',
          entityId: msgId,
          refs,
        });
        if (!attachRes.ok) {
          return attachRes;
        }

        verifiedAttachments = attachRes.data.assets.map((asset, idx) => {
          const reqAtt = parsed.data.attachments[idx];
          return {
            assetId: asset.id,
            url: resolveVerifiedAssetMediaUrl(asset),
            storageKey: asset.storageKey,
            width: asset.width ?? reqAtt?.width ?? null,
            height: asset.height ?? reqAtt?.height ?? null,
          };
        });
      }

      const effectiveMessageType =
        verifiedAttachments.length > 0 ? 'IMAGE' : parsed.data.messageType;

      const rawMetadata: Record<string, unknown> = {};
      if (verifiedAttachments.length > 0) {
        rawMetadata.attachments = verifiedAttachments;
      }

      const inserted = await tx
        .insert(messages)
        .values({
          id: msgId,
          conversationId: conv.id,
          senderId,
          messageType: effectiveMessageType,
          content: effectiveContent,
          metadata: Object.keys(rawMetadata).length > 0 ? rawMetadata : null,
          createdAt: now,
        })
        .returning();

      const createdMsg = inserted[0]!;

      await tx
        .update(conversations)
        .set({
          lastMessageAt: now,
          lastMessagePreview: preview,
          lastMessageSenderId: senderId,
          ...(senderIsBuyer
            ? { unreadCountSeller: sql`${conversations.unreadCountSeller} + 1` }
            : { unreadCountBuyer: sql`${conversations.unreadCountBuyer} + 1` }),
        })
        .where(eq(conversations.id, conv.id));

      await enqueueOutboxEvent(tx, {
        topic: OUTBOX_TOPICS.NEW_CHAT_MESSAGE_NOTIFY,
        aggregateId: createdMsg.id,
        idempotencyKey: `chat-notify:${createdMsg.id}`,
        payload: {
          messageId: createdMsg.id,
          conversationId: conv.id,
          listingId: conv.listingId,
          senderId,
          recipientId,
          messagePreview: preview,
        },
      });

      const sanitizedMeta = sanitizePublicMessageMetadata(createdMsg.metadata);

      return actionOk({
        id: createdMsg.id,
        content: createdMsg.content,
        messageType: createdMsg.messageType,
        metadata: sanitizedMeta,
        createdAt: createdMsg.createdAt.toISOString(),
      });
    }
  );
}

export interface SyncedChatMessageDto {
  id: string;
  senderId: string;
  messageType: string;
  content: string;
  metadata: PublicChatMessageMetadata | null;
  createdAt: string;
}

export const syncConversationMessagesSchema = z.object({
  conversationId: z.string().uuid('Mã hội thoại không hợp lệ'),
  afterIso: z.string().max(64).optional(),
  afterId: z.string().uuid().optional(),
});

export type SyncConversationMessagesInput = z.input<
  typeof syncConversationMessagesSchema
>;

/**
 * Tải 150 tin nhắn MỚI NHẤT (`ORDER BY created_at DESC, id DESC LIMIT 150`) rồi đảo chiều hiển thị xuôi thời gian
 * để phòng chat dài > 150 tin nhắn luôn thấy trọn vẹn tin #151+.
 */
export async function loadLatestConversationMessagesForPage(
  conversationId: string,
  limit = 150,
  database: AppDatabase = db
): Promise<SyncedChatMessageDto[]> {
  const safeLimit = Math.min(Math.max(limit, 1), 150);
  const newestRows = await database
    .select()
    .from(messages)
    .where(eq(messages.conversationId, conversationId))
    .orderBy(desc(messages.createdAt), desc(messages.id))
    .limit(safeLimit);

  return newestRows.reverse().map((m) => ({
    id: m.id,
    senderId: m.senderId,
    messageType: m.messageType,
    content: m.content,
    metadata: sanitizePublicMessageMetadata(m.metadata),
    createdAt: m.createdAt.toISOString(),
  }));
}

/**
 * Delta Sync tin nhắn mới theo bộ đôi `(created_at, id)` chống sót tin cùng mili-giây:
 * - Có `afterIso` (+ `afterId`): lấy các tin mới hơn mốc con trỏ theo thứ tự tăng dần (`LIMIT 100`).
 * - Không có `afterIso`: lấy 100 tin MỚI NHẤT (`ORDER BY created_at DESC, id DESC LIMIT 100`) rồi đảo chiều.
 */
export async function syncConversationMessagesForUser(
  viewerUserId: string,
  rawInput: SyncConversationMessagesInput,
  database: AppDatabase = db
): Promise<ActionResult<SyncedChatMessageDto[]>> {
  const parsed = syncConversationMessagesSchema.safeParse(rawInput);
  if (!parsed.success) {
    return actionErr('VALIDATION_ERROR', 'Tham số đồng bộ tin nhắn không hợp lệ.');
  }

  const params = parsed.data;
  const convRows = await database
    .select({ id: conversations.id })
    .from(conversations)
    .where(
      and(
        eq(conversations.id, params.conversationId),
        or(
          eq(conversations.buyerId, viewerUserId),
          eq(conversations.sellerId, viewerUserId)
        )
      )
    )
    .limit(1);

  if (convRows.length === 0) {
    return actionErr(
      'FORBIDDEN',
      'Bạn không có quyền xem cuộc hội thoại này.'
    );
  }

  const afterDate = params.afterIso ? new Date(params.afterIso) : null;
  if (afterDate && !Number.isNaN(afterDate.getTime())) {
    const afterIsoCanonical = afterDate.toISOString();
    const deltaWhere = params.afterId
      ? and(
          eq(messages.conversationId, params.conversationId),
          or(
            sql`${messages.createdAt} > ${afterIsoCanonical}::timestamptz`,
            and(
              sql`${messages.createdAt} = ${afterIsoCanonical}::timestamptz`,
              sql`${messages.id} > ${params.afterId}::uuid`
            )
          )
        )
      : and(
          eq(messages.conversationId, params.conversationId),
          gt(messages.createdAt, afterDate)
        );

    const deltaRows = await database
      .select()
      .from(messages)
      .where(deltaWhere)
      .orderBy(asc(messages.createdAt), asc(messages.id))
      .limit(100);

    return actionOk(
      deltaRows.map((m) => ({
        id: m.id,
        senderId: m.senderId,
        messageType: m.messageType,
        content: m.content,
        metadata: sanitizePublicMessageMetadata(m.metadata),
        createdAt: m.createdAt.toISOString(),
      }))
    );
  }

  const newestRows = await database
    .select()
    .from(messages)
    .where(eq(messages.conversationId, params.conversationId))
    .orderBy(desc(messages.createdAt), desc(messages.id))
    .limit(100);

  return actionOk(
    newestRows.reverse().map((m) => ({
      id: m.id,
      senderId: m.senderId,
      messageType: m.messageType,
      content: m.content,
      metadata: sanitizePublicMessageMetadata(m.metadata),
      createdAt: m.createdAt.toISOString(),
    }))
  );
}

export interface ConversationDeltaAppointmentSummaryDto {
  id: string;
  appointmentCode: string;
  status: string;
  meetupScheduledAtIso: string;
  agreedReferencePriceVnd: number;
  landmarkName: string;
  safeSpotHint: string;
  viewerRole: 'BUYER' | 'SELLER';
  hasCounterpartyPhone: boolean;
  requiresPinForCompletion: boolean;
  buyerConfirmedAtIso: string | null;
  sellerConfirmedAtIso: string | null;
}

export interface ConversationDeltaResponseDto {
  messages: SyncedChatMessageDto[];
  activeAppointment: ConversationDeltaAppointmentSummaryDto | null;
  activePriceOffer: ActivePriceOfferSummaryDto | null;
}

export type ConversationDeltaQueryResult =
  | { ok: true; data: ConversationDeltaResponseDto }
  | {
      ok: false;
      status: 400 | 403 | 404;
      code: 'VALIDATION_ERROR' | 'FORBIDDEN' | 'NOT_FOUND';
      message: string;
    };

const queryConversationDeltaSchema = z.object({
  conversationId: z.string().uuid('Mã hội thoại không hợp lệ'),
  afterCreatedAt: z.string().max(64).optional(),
  afterId: z.string().uuid().optional(),
});

/**
 * Truy vấn Delta Sync siêu nhẹ (`LIMIT 50`, chống IDOR chặt chẽ, kèm tóm tắt lịch hẹn mới nhất của hội thoại).
 */
export async function queryConversationDeltaForUser(
  viewerUserId: string,
  rawParams: {
    conversationId: string;
    afterCreatedAt?: string;
    afterId?: string;
  },
  database: AppDatabase = db
): Promise<ConversationDeltaQueryResult> {
  const parsed = queryConversationDeltaSchema.safeParse(rawParams);
  if (!parsed.success) {
    return {
      ok: false,
      status: 400,
      code: 'VALIDATION_ERROR',
      message: 'Tham số đồng bộ hội thoại không hợp lệ.',
    };
  }

  if (database === db) {
    await ensureDatabaseReady();
  }

  const { conversationId, afterCreatedAt, afterId } = parsed.data;
  const convRows = await database
    .select({
      id: conversations.id,
      listingId: conversations.listingId,
      buyerId: conversations.buyerId,
      sellerId: conversations.sellerId,
      listingPrice: listings.priceVnd,
    })
    .from(conversations)
    .innerJoin(listings, eq(conversations.listingId, listings.id))
    .where(eq(conversations.id, conversationId))
    .limit(1);

  const conv = convRows[0];
  if (!conv) {
    return {
      ok: false,
      status: 404,
      code: 'NOT_FOUND',
      message: 'Cuộc hội thoại không tồn tại.',
    };
  }

  if (conv.buyerId !== viewerUserId && conv.sellerId !== viewerUserId) {
    return {
      ok: false,
      status: 403,
      code: 'FORBIDDEN',
      message: 'Bạn không có quyền truy cập cuộc hội thoại này.',
    };
  }

  let messageRows: Array<typeof messages.$inferSelect>;
  if (afterCreatedAt) {
    const parsedAfterDate = new Date(afterCreatedAt);
    if (Number.isNaN(parsedAfterDate.getTime())) {
      return {
        ok: false,
        status: 400,
        code: 'VALIDATION_ERROR',
        message: 'Mốc thời gian afterCreatedAt không hợp lệ.',
      };
    }
    const afterIsoCanonical = parsedAfterDate.toISOString();
    const deltaWhere = afterId
      ? and(
          eq(messages.conversationId, conversationId),
          or(
            sql`${messages.createdAt} > ${afterIsoCanonical}::timestamptz`,
            and(
              sql`${messages.createdAt} = ${afterIsoCanonical}::timestamptz`,
              sql`${messages.id} > ${afterId}::uuid`
            )
          )
        )
      : and(
          eq(messages.conversationId, conversationId),
          sql`${messages.createdAt} > ${afterIsoCanonical}::timestamptz`
        );

    messageRows = await database
      .select()
      .from(messages)
      .where(deltaWhere)
      .orderBy(asc(messages.createdAt), asc(messages.id))
      .limit(50);
  } else {
    const newest = await database
      .select()
      .from(messages)
      .where(eq(messages.conversationId, conversationId))
      .orderBy(desc(messages.createdAt), desc(messages.id))
      .limit(50);
    messageRows = newest.reverse();
  }

  const apptRows = await database
    .select({
      id: meetupAppointments.id,
      appointmentCode: meetupAppointments.appointmentCode,
      status: meetupAppointments.status,
      agreedReferencePriceVnd: meetupAppointments.agreedReferencePriceVnd,
      meetupScheduledAt: meetupAppointments.meetupScheduledAt,
      buyerId: meetupAppointments.buyerId,
      stakedCamcoinEach: meetupAppointments.stakedCamcoinEach,
      buyerConfirmedPassedAt: meetupAppointments.buyerConfirmedPassedAt,
      sellerConfirmedPassedAt: meetupAppointments.sellerConfirmedPassedAt,
      landmarkName: hanoiLandmarks.name,
      safeSpotHint: hanoiLandmarks.safeSpotHint,
    })
    .from(meetupAppointments)
    .innerJoin(
      hanoiLandmarks,
      eq(meetupAppointments.meetupLandmarkId, hanoiLandmarks.id)
    )
    .where(
      and(
        eq(meetupAppointments.listingId, conv.listingId),
        eq(meetupAppointments.buyerId, conv.buyerId),
        inArray(meetupAppointments.status, [
          'PENDING_ACCEPT',
          'CONFIRMED_RESERVED',
        ])
      )
    )
    .orderBy(desc(meetupAppointments.createdAt))
    .limit(1);

  let activeAppointment: ConversationDeltaAppointmentSummaryDto | null = null;
  const appt = apptRows[0];
  if (appt) {
    const participantRows = await database
      .select({
        id: users.id,
        dateOfBirth: users.dateOfBirth,
        phoneEncrypted: users.phoneEncrypted,
      })
      .from(users)
      .where(inArray(users.id, [conv.buyerId, conv.sellerId]))
      .limit(2);

    const counterpartyId =
      viewerUserId === conv.buyerId ? conv.sellerId : conv.buyerId;
    const counterpartyRow = participantRows.find(
      (p) => p.id === counterpartyId
    );
    const involvesMinor = participantRows.some(
      (p) => evaluateDynamicAgeTier(p.dateOfBirth) === 'MINOR_16_17'
    );
    const effectivePrice = Math.max(
      appt.agreedReferencePriceVnd,
      conv.listingPrice
    );
    const requiresPinForCompletion =
      involvesMinor ||
      effectivePrice > ONE_TAP_HANDOVER_MAX_PRICE_VND ||
      Number(appt.stakedCamcoinEach ?? 0) > 0;

    activeAppointment = {
      id: appt.id,
      appointmentCode: appt.appointmentCode,
      status: appt.status,
      meetupScheduledAtIso: appt.meetupScheduledAt.toISOString(),
      agreedReferencePriceVnd: appt.agreedReferencePriceVnd,
      landmarkName: appt.landmarkName,
      safeSpotHint: appt.safeSpotHint,
      viewerRole: appt.buyerId === viewerUserId ? 'BUYER' : 'SELLER',
      hasCounterpartyPhone: Boolean(
        counterpartyRow?.phoneEncrypted &&
          counterpartyRow.phoneEncrypted.trim().length > 0
      ),
      requiresPinForCompletion,
      buyerConfirmedAtIso: appt.buyerConfirmedPassedAt
        ? appt.buyerConfirmedPassedAt.toISOString()
        : null,
      sellerConfirmedAtIso: appt.sellerConfirmedPassedAt
        ? appt.sellerConfirmedPassedAt.toISOString()
        : null,
    };
  }

  const activePriceOffer = await getActivePriceOfferForListingBuyer(database, {
    listingId: conv.listingId,
    buyerId: conv.buyerId,
  });

  return {
    ok: true,
    data: {
      messages: messageRows.map((m) => ({
        id: m.id,
        senderId: m.senderId,
        messageType: m.messageType,
        content: m.content,
        metadata: sanitizePublicMessageMetadata(m.metadata),
        createdAt: m.createdAt.toISOString(),
      })),
      activeAppointment,
      activePriceOffer,
    },
  };
}

/**
 * Truy vấn tin nhắn mới nhất cho danh sách hội thoại bằng `DISTINCT ON (conversation_id)` (tối đa N dòng, 0 tràn RAM).
 */
export async function fetchLatestMessagePerConversation(
  conversationIds: string[],
  database: AppDatabase = db
): Promise<
  Map<string, { id: string; senderId: string; content: string; createdAt: Date }>
> {
  const result = new Map<
    string,
    { id: string; senderId: string; content: string; createdAt: Date }
  >();
  if (conversationIds.length === 0) {
    return result;
  }

  const boundedIds = conversationIds.slice(0, 50);
  const idFragments = boundedIds.map((id) => sql`${id}::uuid`);
  const rows = extractQueryRows<{
    id: string;
    conversation_id: string;
    sender_id: string;
    content: string;
    created_at: Date | string;
  }>(
    await database.execute(sql`
      SELECT DISTINCT ON (conversation_id)
        id,
        conversation_id,
        sender_id,
        content,
        created_at
      FROM public.messages
      WHERE conversation_id IN (${sql.join(idFragments, sql`, `)})
      ORDER BY conversation_id, created_at DESC, id DESC
    `)
  );

  for (const r of rows) {
    result.set(r.conversation_id, {
      id: r.id,
      senderId: r.sender_id,
      content: r.content,
      createdAt:
        r.created_at instanceof Date ? r.created_at : new Date(r.created_at),
    });
  }
  return result;
}

export interface QuickConversationThreadDto {
  id: string;
  listingId: string;
  listingSlug: string;
  listingTitle: string;
  priceVnd: number;
  isGiveaway: boolean;
  counterpartyName: string;
  viewerId: string;
  lastMessageAtIso: string;
  messages: Array<{
    id: string;
    senderId: string;
    content: string;
    createdAtIso: string;
  }>;
}

export async function listMyConversationsPreviewForUser(
  viewerUserId: string,
  database: AppDatabase = db
): Promise<ActionResult<QuickConversationThreadDto[]>> {
  const convRows = await database
    .select({
      id: conversations.id,
      listingId: conversations.listingId,
      buyerId: conversations.buyerId,
      sellerId: conversations.sellerId,
      lastMessageAt: conversations.lastMessageAt,
      lastMessagePreview: conversations.lastMessagePreview,
      lastMessageSenderId: conversations.lastMessageSenderId,
      listingTitle: listings.title,
      listingSlug: listings.slug,
      priceVnd: listings.priceVnd,
      isGiveaway: listings.isGiveaway,
    })
    .from(conversations)
    .innerJoin(listings, eq(conversations.listingId, listings.id))
    .where(
      or(
        eq(conversations.buyerId, viewerUserId),
        eq(conversations.sellerId, viewerUserId)
      )
    )
    .orderBy(desc(conversations.lastMessageAt))
    .limit(20);

  if (convRows.length === 0) {
    return actionOk([]);
  }

  const counterpartyIds = Array.from(
    new Set(
      convRows.map((c) =>
        c.buyerId === viewerUserId ? c.sellerId : c.buyerId
      )
    )
  );
  const missingPreviewConvIds = convRows
    .filter((c) => !c.lastMessagePreview || !c.lastMessageSenderId)
    .map((c) => c.id);

  const [cpUsers, fallbackLatestByConv] = await Promise.all([
    database
      .select({
        id: users.id,
        fullName: users.fullName,
        username: users.username,
      })
      .from(users)
      .where(inArray(users.id, counterpartyIds))
      .limit(20),
    missingPreviewConvIds.length > 0
      ? fetchLatestMessagePerConversation(missingPreviewConvIds, database)
      : Promise.resolve(
          new Map<
            string,
            { id: string; senderId: string; content: string; createdAt: Date }
          >()
        ),
  ]);

  const cpMap = new Map(
    cpUsers.map((u) => [u.id, `${u.fullName} (@${u.username})`])
  );

  return actionOk(
    convRows.map((c) => {
      const cpId = c.buyerId === viewerUserId ? c.sellerId : c.buyerId;
      const fallbackLatest = fallbackLatestByConv.get(c.id);
      const latestMessage =
        c.lastMessagePreview && c.lastMessageSenderId
          ? {
              id: `preview:${c.id}:${c.lastMessageAt.getTime()}`,
              senderId: c.lastMessageSenderId,
              content: c.lastMessagePreview,
              createdAtIso: c.lastMessageAt.toISOString(),
            }
          : fallbackLatest
            ? {
                id: fallbackLatest.id,
                senderId: fallbackLatest.senderId,
                content: fallbackLatest.content,
                createdAtIso: fallbackLatest.createdAt.toISOString(),
              }
            : null;
      return {
        id: c.id,
        listingId: c.listingId,
        listingSlug: c.listingSlug,
        listingTitle: c.listingTitle,
        priceVnd: c.priceVnd,
        isGiveaway: c.isGiveaway,
        counterpartyName: cpMap.get(cpId) ?? 'Thành viên CamPass',
        viewerId: viewerUserId,
        lastMessageAtIso: c.lastMessageAt.toISOString(),
        messages: latestMessage ? [latestMessage] : [],
      };
    })
  );
}

export const startConversationSchema = z.object({
  listingId: z.string().uuid('Mã tin đăng không hợp lệ'),
  initialMessage: z.string().trim().max(1000).optional(),
});

export type StartConversationInput = z.input<typeof startConversationSchema>;

export async function startConversationForListingForBuyer(
  buyerId: string,
  rawInput: StartConversationInput,
  database: AppDatabase = db
): Promise<ActionResult<{ conversationId: string }>> {
  const parsed = startConversationSchema.safeParse(rawInput);
  if (!parsed.success) {
    return actionErr('VALIDATION_ERROR', 'Thông tin mở hội thoại không hợp lệ.');
  }

  const opened = await getOrCreateConversationForBuyer(
    buyerId,
    parsed.data.listingId,
    database
  );
  if (!opened.ok) {
    return opened;
  }

  const cleanInitial = parsed.data.initialMessage?.trim();
  if (cleanInitial) {
    const rl = await consumeRateLimit({
      key: `chat_msg:${buyerId}`,
      limit: 30,
      windowSeconds: 60,
      database,
    });
    if (rl.allowed) {
      const msgRes = await sendChatMessageForUser(
        buyerId,
        {
          conversationId: opened.data.conversationId,
          content: cleanInitial,
          messageType: 'TEXT',
        },
        database
      );
      if (!msgRes.ok) {
        return msgRes;
      }
    }
  }

  return actionOk({ conversationId: opened.data.conversationId });
}

export const markConversationReadSchema = z.object({
  conversationId: z.string().uuid('Mã hội thoại không hợp lệ'),
});

export type MarkConversationReadInput = z.input<
  typeof markConversationReadSchema
>;

export async function markConversationRead(
  readerUserId: string,
  conversationId: string,
  database: AppDatabase = db
): Promise<
  ActionResult<{
    conversationId: string;
    role: 'BUYER' | 'SELLER';
    unreadCountBuyer: number;
    unreadCountSeller: number;
  }>
> {
  const parsedId = uuidSchema.safeParse(conversationId);
  if (!parsedId.success) {
    return actionErr('VALIDATION_ERROR', 'Mã hội thoại không hợp lệ.');
  }

  return database.transaction(async (tx) => {
    const convRows = await tx
      .select({
        id: conversations.id,
        buyerId: conversations.buyerId,
        sellerId: conversations.sellerId,
      })
      .from(conversations)
      .where(eq(conversations.id, parsedId.data))
      .for('update')
      .limit(1);

    const conv = convRows[0];
    if (!conv) {
      return actionErr('VALIDATION_ERROR', 'Phòng chat không tồn tại.');
    }

    if (conv.buyerId !== readerUserId && conv.sellerId !== readerUserId) {
      return actionErr(
        'FORBIDDEN',
        'Bạn không có quyền đánh dấu đã đọc cuộc trò chuyện này.'
      );
    }

    const isBuyer = conv.buyerId === readerUserId;
    const updated = await tx
      .update(conversations)
      .set(isBuyer ? { unreadCountBuyer: 0 } : { unreadCountSeller: 0 })
      .where(eq(conversations.id, conv.id))
      .returning({
        unreadCountBuyer: conversations.unreadCountBuyer,
        unreadCountSeller: conversations.unreadCountSeller,
      });

    const row = updated[0]!;
    return actionOk({
      conversationId: conv.id,
      role: isBuyer ? 'BUYER' : 'SELLER',
      unreadCountBuyer: row.unreadCountBuyer,
      unreadCountSeller: row.unreadCountSeller,
    });
  });
}

export const markConversationReadForUser = markConversationRead;

export interface HeaderUnreadCandidateDto {
  conversationId: string;
  lastIncomingAtIso: string;
}

export interface HeaderUnreadChatSnapshotDto {
  unreadConversationsCount: number;
  unreadMessagesCount: number;
  candidates: HeaderUnreadCandidateDto[];
}

/**
 * Gộp truy vấn đếm hội thoại chưa đọc và danh sách ứng viên chấm đỏ trên Header
 * về đúng 1 câu SQL có Index duy nhất trên bảng `conversations` (`buyer_id` / `seller_id`).
 */
export async function getHeaderUnreadChatSnapshotForUser(
  userId: string,
  database: AppDatabase = db
): Promise<HeaderUnreadChatSnapshotDto> {
  const parsedUserId = uuidSchema.safeParse(userId);
  if (!parsedUserId.success) {
    return {
      unreadConversationsCount: 0,
      unreadMessagesCount: 0,
      candidates: [],
    };
  }

  if (database === db) {
    await ensureDatabaseReady();
  }

  const rows = extractQueryRows<{
    id: string;
    last_message_at: Date | string;
    unread_messages: number;
    total_unread_conversations: number;
    total_unread_messages: number;
  }>(
    await database.execute(sql`
      WITH unread_convs AS (
        SELECT
          id,
          last_message_at,
          unread_count_buyer AS unread_messages
        FROM public.conversations
        WHERE buyer_id = ${parsedUserId.data}::uuid
          AND unread_count_buyer > 0
        UNION ALL
        SELECT
          id,
          last_message_at,
          unread_count_seller AS unread_messages
        FROM public.conversations
        WHERE seller_id = ${parsedUserId.data}::uuid
          AND unread_count_seller > 0
      )
      SELECT
        id,
        last_message_at,
        unread_messages,
        COUNT(*) OVER()::int AS total_unread_conversations,
        COALESCE(SUM(unread_messages) OVER(), 0)::int AS total_unread_messages
      FROM unread_convs
      ORDER BY last_message_at DESC
      LIMIT 40
    `)
  );

  if (rows.length === 0) {
    return {
      unreadConversationsCount: 0,
      unreadMessagesCount: 0,
      candidates: [],
    };
  }

  const first = rows[0]!;
  return {
    unreadConversationsCount: Number(first.total_unread_conversations ?? 0),
    unreadMessagesCount: Number(first.total_unread_messages ?? 0),
    candidates: rows.map((row) => ({
      conversationId: row.id,
      lastIncomingAtIso: (
        row.last_message_at instanceof Date
          ? row.last_message_at
          : new Date(row.last_message_at)
      ).toISOString(),
    })),
  };
}

export async function loadMessagesWorkspaceForUser(
  params: {
    userId: string;
    activeConversationId?: string;
    listingId?: string;
  },
  database: AppDatabase = db
) {
  if (database === db) {
    await ensureDatabaseReady();
  }

  let activeConversationId = z
    .string()
    .uuid()
    .safeParse(params.activeConversationId).success
    ? params.activeConversationId
    : undefined;
  let earlyAccessBlockedMessage: string | null = null;
  let draftListingContext: DraftListingChatContextDto | null = null;

  const parsedListingParam = z.string().uuid().safeParse(params.listingId);
  if (!activeConversationId && parsedListingParam.success) {
    const resolved = await resolveConversationOrDraftListingForBuyer(
      params.userId,
      parsedListingParam.data,
      database
    );
    if (resolved.ok) {
      if (resolved.data.kind === 'existing_conversation') {
        activeConversationId = resolved.data.conversationId;
      } else {
        draftListingContext = resolved.data.draftListingContext;
      }
    } else if (resolved.code === 'FORBIDDEN') {
      earlyAccessBlockedMessage = resolved.message;
    }
  }

  const myConvs = await database
    .select({
      id: conversations.id,
      listingId: conversations.listingId,
      buyerId: conversations.buyerId,
      sellerId: conversations.sellerId,
      lastMessageAt: conversations.lastMessageAt,
      lastMessagePreview: conversations.lastMessagePreview,
      lastMessageSenderId: conversations.lastMessageSenderId,
      unreadCountBuyer: conversations.unreadCountBuyer,
      unreadCountSeller: conversations.unreadCountSeller,
      listingTitle: listings.title,
      listingSlug: listings.slug,
      listingPrice: listings.priceVnd,
      listingGiveaway: listings.isGiveaway,
      listingStatus: listings.status,
      listingLandmarkId: listings.landmarkId,
      listingImages: listings.images,
    })
    .from(conversations)
    .innerJoin(listings, eq(conversations.listingId, listings.id))
    .where(
      or(
        eq(conversations.buyerId, params.userId),
        eq(conversations.sellerId, params.userId)
      )
    )
    .orderBy(desc(conversations.lastMessageAt))
    .limit(50);

  const convIds = myConvs.map((c) => c.id);
  const missingPreviewConvIds = myConvs
    .filter((c) => !c.lastMessagePreview || !c.lastMessageSenderId)
    .map((c) => c.id);
  const counterpartyIds = Array.from(
    new Set(
      myConvs.map((c) => (c.buyerId === params.userId ? c.sellerId : c.buyerId))
    )
  );

  const [counterpartyRows, fallbackLatestByConvId] =
    convIds.length > 0
      ? await Promise.all([
          database
            .select({
              id: users.id,
              fullName: users.fullName,
              username: users.username,
            })
            .from(users)
            .where(inArray(users.id, counterpartyIds))
            .limit(50),
          missingPreviewConvIds.length > 0
            ? fetchLatestMessagePerConversation(missingPreviewConvIds, database)
            : Promise.resolve(
                new Map<
                  string,
                  { id: string; senderId: string; content: string; createdAt: Date }
                >()
              ),
        ])
      : [
          [],
          new Map<
            string,
            { id: string; senderId: string; content: string; createdAt: Date }
          >(),
        ];

  const latestMessageByConvId = new Map<
    string,
    { id: string; senderId: string; content: string; createdAt: Date }
  >(fallbackLatestByConvId);
  for (const c of myConvs) {
    if (c.lastMessagePreview && c.lastMessageSenderId) {
      latestMessageByConvId.set(c.id, {
        id: `preview:${c.id}:${c.lastMessageAt.getTime()}`,
        senderId: c.lastMessageSenderId,
        content: c.lastMessagePreview,
        createdAt: c.lastMessageAt,
      });
    }
  }

  const selectedConv = draftListingContext
    ? null
    : (myConvs.find((c) => c.id === activeConversationId) ?? myConvs[0] ?? null);

  if (selectedConv) {
    const counterpartyId =
      selectedConv.buyerId === params.userId
        ? selectedConv.sellerId
        : selectedConv.buyerId;

    const [
      cpRows,
      loadedLatestMessages,
      apptRows,
      allLandmarks,
      activePriceOffer,
    ] = await Promise.all([
      database
        .select({
          fullName: users.fullName,
          username: users.username,
          dateOfBirth: users.dateOfBirth,
          phoneEncrypted: users.phoneEncrypted,
          isEduVerified: users.isEduVerified,
        })
        .from(users)
        .where(eq(users.id, counterpartyId))
        .limit(1),
      loadLatestConversationMessagesForPage(selectedConv.id, 150, database),
      database
        .select({
          id: meetupAppointments.id,
          appointmentCode: meetupAppointments.appointmentCode,
          status: meetupAppointments.status,
          agreedReferencePriceVnd: meetupAppointments.agreedReferencePriceVnd,
          meetupScheduledAt: meetupAppointments.meetupScheduledAt,
          buyerId: meetupAppointments.buyerId,
          stakedCamcoinEach: meetupAppointments.stakedCamcoinEach,
          buyerConfirmedPassedAt: meetupAppointments.buyerConfirmedPassedAt,
          sellerConfirmedPassedAt: meetupAppointments.sellerConfirmedPassedAt,
          landmarkName: hanoiLandmarks.name,
          safeSpotHint: hanoiLandmarks.safeSpotHint,
        })
        .from(meetupAppointments)
        .innerJoin(
          hanoiLandmarks,
          eq(meetupAppointments.meetupLandmarkId, hanoiLandmarks.id)
        )
        .where(
          and(
            eq(meetupAppointments.listingId, selectedConv.listingId),
            eq(meetupAppointments.buyerId, selectedConv.buyerId),
            inArray(meetupAppointments.status, [
              'PENDING_ACCEPT',
              'CONFIRMED_RESERVED',
            ])
          )
        )
        .orderBy(desc(meetupAppointments.createdAt))
        .limit(1),
      database
        .select()
        .from(hanoiLandmarks)
        .orderBy(asc(hanoiLandmarks.name))
        .limit(100),
      getActivePriceOfferForListingBuyer(database, {
        listingId: selectedConv.listingId,
        buyerId: selectedConv.buyerId,
      }),
    ]);

    const cp = cpRows[0] ?? null;

    return {
      activeConversationId,
      earlyAccessBlockedMessage,
      draftListingContext,
      myConvs,
      counterpartyRows,
      latestMessageByConvId,
      selectedConv,
      selectedCounterparty: cp
        ? {
            fullName: cp.fullName,
            username: cp.username,
            isEduVerified: cp.isEduVerified,
            isMinor1617: evaluateDynamicAgeTier(cp.dateOfBirth) === 'MINOR_16_17',
            hasPhone: Boolean(
              cp.phoneEncrypted && cp.phoneEncrypted.trim().length > 0
            ),
          }
        : null,
      loadedLatestMessages,
      activeAppointmentRow: apptRows[0] ?? null,
      allLandmarks,
      activePriceOffer,
    };
  }

  if (draftListingContext) {
    const [allLandmarks, activePriceOffer] = await Promise.all([
      database
        .select()
        .from(hanoiLandmarks)
        .orderBy(asc(hanoiLandmarks.name))
        .limit(100),
      getActivePriceOfferForListingBuyer(database, {
        listingId: draftListingContext.listingId,
        buyerId: params.userId,
      }),
    ]);

    return {
      activeConversationId,
      earlyAccessBlockedMessage,
      draftListingContext,
      myConvs,
      counterpartyRows,
      latestMessageByConvId,
      selectedConv: null,
      selectedCounterparty: null,
      loadedLatestMessages: [],
      activeAppointmentRow: null,
      allLandmarks,
      activePriceOffer,
    };
  }

  return {
    activeConversationId,
    earlyAccessBlockedMessage,
    draftListingContext: null,
    myConvs,
    counterpartyRows,
    latestMessageByConvId,
    selectedConv: null,
    selectedCounterparty: null,
    loadedLatestMessages: [],
    activeAppointmentRow: null,
    allLandmarks: [],
    activePriceOffer: null,
  };
}
