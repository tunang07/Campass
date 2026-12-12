'use server';

import { and, asc, desc, eq, gt, inArray, or } from 'drizzle-orm';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { ensureDatabaseReady } from '@/db/ensure-ready';
import { db, type AppDatabase } from '@/db';
import {
  conversations,
  listings,
  meetupAppointments,
  messages,
  users,
} from '@/db/schema';
import { getCurrentUserProfile } from '@/lib/auth/session';
import {
  buildNewChatInquiryEmailHtml,
  sendTransactionalEmail,
} from '@/lib/email';
import { getEnv } from '@/lib/env';
import { inspectChatMessageSafety } from '@/lib/moderation';
import { consumeRateLimit } from '@/lib/rate-limit';
import { captureServerException } from '@/lib/telemetry';
import { actionErr, actionOk, type ActionResult } from '@/types/actions';

export async function getOrCreateConversationForBuyer(
  buyerId: string,
  listingId: string,
  database: AppDatabase = db
): Promise<ActionResult<{ conversationId: string }>> {
  const itemRows = await database
    .select()
    .from(listings)
    .where(eq(listings.id, listingId))
    .limit(1);

  const item = itemRows[0];
  if (!item || item.deletedAt) {
    return actionErr('VALIDATION_ERROR', 'Tin đăng không tồn tại.');
  }

  if (item.sellerId === buyerId) {
    return actionErr(
      'VALIDATION_ERROR',
      'Đây là tin đăng của bạn — hãy xem tin nhắn từ người hỏi mua trong hộp thư.'
    );
  }

  const upserted = await database
    .insert(conversations)
    .values({
      listingId: item.id,
      buyerId,
      sellerId: item.sellerId,
      lastMessageAt: new Date(),
    })
    .onConflictDoUpdate({
      target: [conversations.listingId, conversations.buyerId],
      set: { lastMessageAt: new Date() },
    })
    .returning({ id: conversations.id });

  return actionOk({ conversationId: upserted[0]!.id });
}

const sendMessageSchema = z.object({
  conversationId: z.string().uuid(),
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

export async function sendChatMessageForUser(
  senderId: string,
  rawInput: z.infer<typeof sendMessageSchema>,
  database: AppDatabase = db
): Promise<
  ActionResult<{
    id: string;
    content: string;
    messageType: string;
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

  // Chống IDOR tuyệt đối: Chỉ buyer hoặc seller mới được gửi tin
  if (conv.buyerId !== senderId && conv.sellerId !== senderId) {
    return actionErr('FORBIDDEN', 'Bạn không có quyền gửi tin vào cuộc trò chuyện này.');
  }

  // Kiểm tra có lịch hẹn CONFIRMED_RESERVED nào đang hiệu lực trên listing này không -> kích hoạt PIN Leak Guard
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

  const now = new Date();
  const inserted = await database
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

  await database
    .update(conversations)
    .set({ lastMessageAt: now })
    .where(eq(conversations.id, conv.id));

  // Thông báo email tin nhắn mới gộp tối đa 1 email / 30 phút / hội thoại (Giải pháp Push không cần App di động)
  try {
    const recipientId = senderId === conv.buyerId ? conv.sellerId : conv.buyerId;
    const debounce = await consumeRateLimit({
      key: `chat_email_debounce:${conv.id}:${recipientId}`,
      limit: 1,
      windowSeconds: 30 * 60,
      database,
      now,
    });

    if (debounce.allowed) {
      const [recipientRows, senderRows, listingRows] = await Promise.all([
        database.select().from(users).where(eq(users.id, recipientId)).limit(1),
        database.select().from(users).where(eq(users.id, senderId)).limit(1),
        database
          .select({ title: listings.title })
          .from(listings)
          .where(eq(listings.id, conv.listingId))
          .limit(1),
      ]);

      const recipient = recipientRows[0];
      const sender = senderRows[0];
      const listing = listingRows[0];

      if (recipient && !recipient.deletedAt && sender && listing) {
        const env = getEnv();
        await sendTransactionalEmail(
          {
            to: recipient.email,
            tag: 'NEW_CHAT_INQUIRY',
            subject: `[CamPass] ${sender.fullName} vừa nhắn hỏi về "${listing.title}"`,
            html: buildNewChatInquiryEmailHtml({
              recipientName: recipient.fullName,
              senderName: sender.fullName,
              listingTitle: listing.title,
              messagePreview: parsed.data.content.slice(0, 180),
              conversationUrl: `${env.NEXT_PUBLIC_APP_URL}/messages?conversationId=${conv.id}`,
            }),
          },
          { database }
        );
      }
    }
  } catch {
    // Không bao giờ làm gián đoạn gửi chat nếu email ngoài gặp sự cố
  }

  const msg = inserted[0]!;
  return actionOk({
    id: msg.id,
    content: msg.content,
    messageType: msg.messageType,
    createdAt: msg.createdAt.toISOString(),
  });
}

export async function sendChatMessageAction(
  rawInput: z.infer<typeof sendMessageSchema>
): Promise<
  ActionResult<{
    id: string;
    content: string;
    messageType: string;
    createdAt: string;
  }>
> {
  try {
    const profile = await getCurrentUserProfile();
    if (!profile) {
      return actionErr('UNAUTHORIZED', 'Vui lòng đăng nhập để nhắn tin.');
    }

    const rl = await consumeRateLimit({
      key: `chat_msg:${profile.id}`,
      limit: 30,
      windowSeconds: 60,
    });
    if (!rl.allowed) {
      return actionErr(
        'RATE_LIMITED',
        'Bạn gửi tin quá nhanh. Vui lòng chờ vài giây rồi thử lại.'
      );
    }

    await ensureDatabaseReady();
    const res = await sendChatMessageForUser(profile.id, rawInput, db);
    if (res.ok) {
      revalidatePath('/messages');
    }
    return res;
  } catch (error) {
    captureServerException(error, { action: 'sendChatMessageAction' });
    return actionErr('INTERNAL_ERROR', 'Không thể gửi tin nhắn lúc này.');
  }
}

/**
 * Tự đồng bộ tin nhắn mới khi người dùng mở khóa màn hình điện thoại (visibilitychange / reconnect).
 */
export async function syncConversationMessagesAction(params: {
  conversationId: string;
  afterIso?: string;
}): Promise<
  ActionResult<
    Array<{
      id: string;
      senderId: string;
      messageType: string;
      content: string;
      createdAt: string;
    }>
  >
> {
  try {
    const profile = await getCurrentUserProfile();
    if (!profile) {
      return actionErr('UNAUTHORIZED', 'Phiên đăng nhập hết hạn.');
    }

    await ensureDatabaseReady();

    const convRows = await db
      .select()
      .from(conversations)
      .where(
        and(
          eq(conversations.id, params.conversationId),
          or(
            eq(conversations.buyerId, profile.id),
            eq(conversations.sellerId, profile.id)
          )
        )
      )
      .limit(1);

    if (convRows.length === 0) {
      return actionErr('FORBIDDEN', 'Bạn không có quyền xem cuộc hội thoại này.');
    }

    const afterDate = params.afterIso ? new Date(params.afterIso) : null;
    const rows = await db
      .select()
      .from(messages)
      .where(
        afterDate && !Number.isNaN(afterDate.getTime())
          ? and(
              eq(messages.conversationId, params.conversationId),
              gt(messages.createdAt, afterDate)
            )
          : eq(messages.conversationId, params.conversationId)
      )
      .orderBy(asc(messages.createdAt))
      .limit(100);

    return actionOk(
      rows.map((m) => ({
        id: m.id,
        senderId: m.senderId,
        messageType: m.messageType,
        content: m.content,
        createdAt: m.createdAt.toISOString(),
      }))
    );
  } catch (error) {
    captureServerException(error, { action: 'syncConversationMessagesAction' });
    return actionErr('INTERNAL_ERROR', 'Không thể đồng bộ tin nhắn.');
  }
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

/**
 * Tải danh sách phòng chat thật từ PostgreSQL cho QuickMessagesDrawer (thay thế hoàn toàn chatbot giả trên localStorage).
 */
export async function listMyConversationsPreviewAction(): Promise<
  ActionResult<QuickConversationThreadDto[]>
> {
  try {
    const profile = await getCurrentUserProfile();
    if (!profile) {
      return actionErr('UNAUTHORIZED', 'Vui lòng đăng nhập để xem hộp thư tin nhắn.');
    }

    await ensureDatabaseReady();

    const convRows = await db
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
          eq(conversations.buyerId, profile.id),
          eq(conversations.sellerId, profile.id)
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
          c.buyerId === profile.id ? c.sellerId : c.buyerId
        )
      )
    );
    const convIds = convRows.map((c) => c.id);

    const [cpUsers, msgRows] = await Promise.all([
      db
        .select({
          id: users.id,
          fullName: users.fullName,
          username: users.username,
        })
        .from(users)
        .where(inArray(users.id, counterpartyIds)),
      db
        .select({
          id: messages.id,
          conversationId: messages.conversationId,
          senderId: messages.senderId,
          content: messages.content,
          createdAt: messages.createdAt,
        })
        .from(messages)
        .where(inArray(messages.conversationId, convIds))
        .orderBy(asc(messages.createdAt)),
    ]);

    const cpMap = new Map(
      cpUsers.map((u) => [u.id, `${u.fullName} (@${u.username})`])
    );
    const msgsByConv = new Map<
      string,
      QuickConversationThreadDto['messages']
    >();

    for (const m of msgRows) {
      const list = msgsByConv.get(m.conversationId) ?? [];
      list.push({
        id: m.id,
        senderId: m.senderId,
        content: m.content,
        createdAtIso: m.createdAt.toISOString(),
      });
      msgsByConv.set(m.conversationId, list);
    }

    return actionOk(
      convRows.map((c) => {
        const cpId = c.buyerId === profile.id ? c.sellerId : c.buyerId;
        const threadMsgs = msgsByConv.get(c.id) ?? [];
        return {
          id: c.id,
          listingId: c.listingId,
          listingSlug: c.listingSlug,
          listingTitle: c.listingTitle,
          priceVnd: c.priceVnd,
          isGiveaway: c.isGiveaway,
          counterpartyName: cpMap.get(cpId) ?? 'Thành viên CamPass',
          viewerId: profile.id,
          lastMessageAtIso: c.lastMessageAt.toISOString(),
          messages: threadMsgs.slice(-40),
        };
      })
    );
  } catch (error) {
    captureServerException(error, { action: 'listMyConversationsPreviewAction' });
    return actionErr('INTERNAL_ERROR', 'Không thể tải hộp thư tin nhắn.');
  }
}

/**
 * Mở (hoặc tạo mới) phòng chat thật trên PostgreSQL cho một tin đăng và gửi tin nhắn đầu tiên (nếu có).
 */
export async function startConversationForListingAction(params: {
  listingId: string;
  initialMessage?: string;
}): Promise<ActionResult<{ conversationId: string }>> {
  try {
    const profile = await getCurrentUserProfile();
    if (!profile) {
      return actionErr('UNAUTHORIZED', 'Vui lòng đăng nhập để nhắn tin cho người đăng.');
    }

    await ensureDatabaseReady();

    const opened = await getOrCreateConversationForBuyer(
      profile.id,
      params.listingId,
      db
    );
    if (!opened.ok) {
      return opened;
    }

    const cleanInitial = params.initialMessage?.trim();
    if (cleanInitial) {
      const rl = await consumeRateLimit({
        key: `chat_msg:${profile.id}`,
        limit: 30,
        windowSeconds: 60,
      });
      if (rl.allowed) {
        const msgRes = await sendChatMessageForUser(
          profile.id,
          {
            conversationId: opened.data.conversationId,
            content: cleanInitial,
            messageType: 'TEXT',
          },
          db
        );
        if (!msgRes.ok) {
          return msgRes;
        }
      }
    }

    revalidatePath('/messages');
    return actionOk({ conversationId: opened.data.conversationId });
  } catch (error) {
    captureServerException(error, { action: 'startConversationForListingAction' });
    return actionErr('INTERNAL_ERROR', 'Không thể mở cuộc trò chuyện lúc này.');
  }
}
