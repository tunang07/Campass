import { desc, eq, inArray, or } from 'drizzle-orm';
import { db, type AppDatabase } from '@/db';
import { conversations, messages } from '@/db/schema';

export interface UnreadChatCandidate {
  conversationId: string;
  lastIncomingAtIso: string;
}

/**
 * Truy vấn các cuộc hội thoại có tin nhắn cuối cùng đến từ ĐỐI PHƯƠNG (không phải chính viewer).
 * Giúp chấm đỏ thông báo trên Header không bao giờ báo ảo khi người dùng tự nhắn hoặc đã đọc.
 */
export async function getUnreadChatCandidatesForUser(
  userId: string,
  database: AppDatabase = db
): Promise<UnreadChatCandidate[]> {
  const convRows = await database
    .select({ id: conversations.id })
    .from(conversations)
    .where(
      or(eq(conversations.buyerId, userId), eq(conversations.sellerId, userId))
    )
    .orderBy(desc(conversations.lastMessageAt))
    .limit(40);

  if (convRows.length === 0) {
    return [];
  }

  const convIds = convRows.map((c) => c.id);
  const recentMessages = await database
    .select({
      conversationId: messages.conversationId,
      senderId: messages.senderId,
      createdAt: messages.createdAt,
    })
    .from(messages)
    .where(inArray(messages.conversationId, convIds))
    .orderBy(desc(messages.createdAt));

  const seenConv = new Set<string>();
  const candidates: UnreadChatCandidate[] = [];

  for (const msg of recentMessages) {
    if (seenConv.has(msg.conversationId)) continue;
    seenConv.add(msg.conversationId);
    if (msg.senderId !== userId) {
      candidates.push({
        conversationId: msg.conversationId,
        lastIncomingAtIso: msg.createdAt.toISOString(),
      });
    }
  }

  return candidates;
}
