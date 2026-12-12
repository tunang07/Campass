import React, { Suspense } from 'react';
import { eq } from 'drizzle-orm';
import { ensureDatabaseReady } from '@/db/ensure-ready';
import { db } from '@/db';
import { favorites } from '@/db/schema';
import { getOptionalUser } from '@/lib/dal/auth';
import { getUnreadChatCandidatesForUser } from '@/lib/dal/unread-chat';
import { SavedItemsProvider } from '@/components/shared/SavedItemsContext';
import { WebViewGuardBanner } from '@/components/shared/WebViewGuardBanner';
import {
  StorefrontHeader,
  type HeaderViewerInfo,
} from '@/components/layout/StorefrontHeader';
import { StorefrontFooter } from '@/components/layout/StorefrontFooter';
import { MobileBottomNav } from '@/components/layout/MobileBottomNav';

async function loadStorefrontChromeState(): Promise<{
  viewer: HeaderViewerInfo | null;
  savedIds: string[];
}> {
  try {
    const user = await getOptionalUser();
    if (!user) {
      return { viewer: null, savedIds: [] };
    }

    await ensureDatabaseReady();
    const [favRows, unreadChatCandidates] = await Promise.all([
      db
        .select({ listingId: favorites.listingId })
        .from(favorites)
        .where(eq(favorites.userId, user.id)),
      getUnreadChatCandidatesForUser(user.id, db),
    ]);

    return {
      savedIds: favRows.map((row) => row.listingId),
      viewer: {
        id: user.id,
        username: user.username,
        fullName: user.fullName,
        avatarUrl: user.avatarUrl,
        isEduVerified: user.isEduVerified,
        role: user.role,
        hanoiDistrict: user.hanoiDistrict,
        unreadChatCandidates,
      },
    };
  } catch {
    return { viewer: null, savedIds: [] };
  }
}

export default async function StorefrontLayout({
  children,
}: {
  children: React.ReactNode;
}): Promise<React.JSX.Element> {
  const { viewer, savedIds } = await loadStorefrontChromeState();

  return (
    <SavedItemsProvider
      isAuthenticated={Boolean(viewer)}
      initialSavedIds={savedIds}
    >
      <div
        data-shell="storefront"
        className="flex min-h-screen flex-col bg-[#F8F9FA]"
      >
        <WebViewGuardBanner />

        <Suspense
          fallback={
            <div className="h-[var(--header-height)] border-b border-slate-200 bg-white lg:h-[calc(var(--header-height)+var(--subnav-height))]" />
          }
        >
          <StorefrontHeader viewer={viewer} showCategoryBar />
        </Suspense>

        <main className="pb-safe-nav flex-1 lg:pb-12">{children}</main>

        <StorefrontFooter />
        <MobileBottomNav isAuthenticated={Boolean(viewer)} />
      </div>
    </SavedItemsProvider>
  );
}
