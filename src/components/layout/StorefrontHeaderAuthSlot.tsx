import React from 'react';
import { eq } from 'drizzle-orm';
import { unstable_rethrow } from 'next/navigation';
import { db } from '@/db';
import { ensureDatabaseReady } from '@/db/ensure-ready';
import { favorites } from '@/db/schema';
import { getOptionalUser } from '@/lib/dal/auth';
import {
  countUnreadConversationsForUser,
  getUnreadChatCandidatesForUser,
} from '@/lib/dal/unread-chat';
import {
  HeaderAuthControls,
  type HeaderViewerInfo,
} from '@/components/layout/HeaderAuthControls';

/**
 * Server Component động tách riêng khỏi static shell của StorefrontLayout.
 * Luôn được bọc trong `<Suspense fallback={<HeaderAuthSkeleton />}>`.
 */
export async function StorefrontHeaderAuthSlot(): Promise<React.JSX.Element> {
  try {
    const user = await getOptionalUser();
    if (!user) {
      return <HeaderAuthControls viewer={null} unreadCount={0} savedIds={[]} />;
    }

    await ensureDatabaseReady();
    const [favRows, unreadCount, unreadChatCandidates] = await Promise.all([
      db
        .select({ listingId: favorites.listingId })
        .from(favorites)
        .where(eq(favorites.userId, user.id)),
      countUnreadConversationsForUser(user.id, db),
      getUnreadChatCandidatesForUser(user.id, db),
    ]);

    const viewer: HeaderViewerInfo = {
      id: user.id,
      username: user.username,
      fullName: user.fullName,
      avatarUrl: user.avatarUrl,
      isEduVerified: user.isEduVerified,
      role: user.role,
      hanoiDistrict: user.hanoiDistrict,
      unreadChatCandidates,
    };

    return (
      <HeaderAuthControls
        viewer={viewer}
        unreadCount={unreadCount}
        savedIds={favRows.map((row) => row.listingId)}
      />
    );
  } catch (err) {
    unstable_rethrow(err);
    return <HeaderAuthControls viewer={null} unreadCount={0} savedIds={[]} />;
  }
}
