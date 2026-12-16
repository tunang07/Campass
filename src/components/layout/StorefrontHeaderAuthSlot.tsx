import React from 'react';
import { unstable_rethrow } from 'next/navigation';
import { getOptionalUser } from '@/lib/dal/auth';
import { getHeaderUnreadChatSnapshotForUser } from '@/modules/messaging';
import { listFavoriteListingIdsForUser } from '@/modules/wishlist';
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

    const [savedIds, unreadSnapshot] = await Promise.all([
      listFavoriteListingIdsForUser(user.id),
      getHeaderUnreadChatSnapshotForUser(user.id),
    ]);

    const viewer: HeaderViewerInfo = {
      id: user.id,
      username: user.username,
      fullName: user.fullName,
      avatarUrl: user.avatarUrl,
      isEduVerified: user.isEduVerified,
      role: user.role,
      hanoiDistrict: user.hanoiDistrict,
      unreadChatCandidates: unreadSnapshot.candidates,
    };

    return (
      <HeaderAuthControls
        viewer={viewer}
        unreadCount={unreadSnapshot.unreadConversationsCount}
        savedIds={savedIds}
      />
    );
  } catch (err) {
    unstable_rethrow(err);
    return <HeaderAuthControls viewer={null} unreadCount={0} savedIds={[]} />;
  }
}
