import 'server-only';

import { and, asc, desc, eq, gt, inArray, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db, extractQueryRows, type AppDatabase } from '@/db';
import {
  conversations,
  listings,
  meetupAppointments,
  messages,
  users,
} from '@/db/schema';
import { evaluateGiveawayEarlyAccess } from '@/lib/early-access-guard';
import { inspectChatMessageSafety } from '@/lib/moderation';
import { consumeRateLimit } from '@/lib/rate-limit';
import { recordTelemetryEvent } from '@/lib/telemetry';
import { enqueueOutboxEvent, OUTBOX_TOPICS } from '@/modules/outbox';
import { actionErr, actionOk, type ActionResult } from '@/types/actions';

export interface PublicChatMessageMetadata {
  appointmentId?: string;
  appointmentCode?: string;
  landmarkName?: string;
  landmarkShortName?: string;
  meetupScheduledAtIso?: string;
  agreedReferencePriceVnd?: number;
  offeredPriceVnd?: number;
  stakeCamCoinRequested?: boolean;
}

/**
 * Lọc metadata công khai cho tin nhắn chat:
 * Tuyệt đối chỉ cho phép các khóa công khai của lịch hẹn / đề xuất giá, KHÔNG BAO GIỜ rò rỉ SĐT hay PII.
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

  return Object.keys(out).length > 0 ? out : null;
}

const uuidSchema = z.string().uuid();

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

export const sendMessageSchema = z.object({
  conversationId: z.string().uuid('Mã hội thoại không hợp lệ'),
  content: z
    .string()
    .trim()
    .min(1, 'Tin nhắn không được để trống')
    .max(1000, 'Tin nhắn tối đa 1000 ký tự'),
  messageType: z
    .enum(['TEXT', 'PRICE_OFFER', 'MEETUP_PROPOSAL'])
    .default('TEXT'),
  offeredPriceVnd: z.number().int().min(0).max(50_000_000).optional(),
});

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

  const safety = inspectChatMessageSafety(parsed.data.content, {
    enforcePinLeakGuard: activeAppts.length > 0,
  });

  if (!safety.safe) {
    return actionErr('VALIDATION_ERROR', safety.reason);
  }

  const preview = parsed.data.content.trim().slice(0, 140);
  const senderIsBuyer = senderId === conv.buyerId;
  const recipientId = senderIsBuyer ? conv.sellerId : conv.buyerId;

  const msg = await database.transaction(async (tx) => {
    const inserted = await tx
      .insert(messages)
      .values({
        conversationId: conv.id,
        senderId,
        messageType: parsed.data.messageType,
        content: parsed.data.content,
        metadata:
          parsed.data.offeredPriceVnd !== undefined
            ? { offeredPriceVnd: parsed.data.offeredPriceVnd }
            : null,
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

    return createdMsg;
  });

  return actionOk({
    id: msg.id,
    content: msg.content,
    messageType: msg.messageType,
    metadata: sanitizePublicMessageMetadata(msg.metadata),
    createdAt: msg.createdAt.toISOString(),
  });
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
  const convIds = convRows.map((c) => c.id);

  const [cpUsers, latestByConv] = await Promise.all([
    database
      .select({
        id: users.id,
        fullName: users.fullName,
        username: users.username,
      })
      .from(users)
      .where(inArray(users.id, counterpartyIds))
      .limit(20),
    fetchLatestMessagePerConversation(convIds, database),
  ]);

  const cpMap = new Map(
    cpUsers.map((u) => [u.id, `${u.fullName} (@${u.username})`])
  );

  return actionOk(
    convRows.map((c) => {
      const cpId = c.buyerId === viewerUserId ? c.sellerId : c.buyerId;
      const latest = latestByConv.get(c.id);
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
        messages: latest
          ? [
              {
                id: latest.id,
                senderId: latest.senderId,
                content: latest.content,
                createdAtIso: latest.createdAt.toISOString(),
              },
            ]
          : [],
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
