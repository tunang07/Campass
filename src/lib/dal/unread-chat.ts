import { and, desc, eq, gt, or, sql } from 'drizzle-orm';
import { db, type AppDatabase } from '@/db';
import { conversations } from '@/db/schema';

export interface UnreadChatCandidate {
  conversationId: string;
  lastIncomingAtIso: string;
}

/**
 * Đếm số hội thoại có tin nhắn chưa đọc của người dùng bằng 1 truy vấn duy nhất trên bảng `conversations`
 * (0 chạm bảng `messages`).
 */
export async function countUnreadConversationsForUser(
  userId: string,
  database: AppDatabase = db
): Promise<number> {
  const rows = await database
    .select({ count: sql<number>`COUNT(*)::int` })
    .from(conversations)
    .where(
      or(
        and(
          eq(conversations.buyerId, userId),
          gt(conversations.unreadCountBuyer, 0)
        ),
        and(
          eq(conversations.sellerId, userId),
          gt(conversations.unreadCountSeller, 0)
        )
      )
    );

  return Number(rows[0]?.count ?? 0);
}

/**
 * Danh sách các hội thoại có tin nhắn chưa đọc từ đối phương, đọc trực tiếp từ cột phi chuẩn hóa trên `conversations`
 * (0 chạm bảng `messages`).
 */
export async function getUnreadChatCandidatesForUser(
  userId: string,
  database: AppDatabase = db
): Promise<UnreadChatCandidate[]> {
  const rows = await database
    .select({
      id: conversations.id,
      lastMessageAt: conversations.lastMessageAt,
    })
    .from(conversations)
    .where(
      or(
        and(
          eq(conversations.buyerId, userId),
          gt(conversations.unreadCountBuyer, 0)
        ),
        and(
          eq(conversations.sellerId, userId),
          gt(conversations.unreadCountSeller, 0)
        )
      )
    )
    .orderBy(desc(conversations.lastMessageAt))
    .limit(40);

  return rows.map((row) => ({
    conversationId: row.id,
    lastIncomingAtIso: row.lastMessageAt.toISOString(),
  }));
}
