import React, { Suspense } from 'react';
import { eq, or, sql } from 'drizzle-orm';
import { ensureDatabaseReady } from '@/db/ensure-ready';
import { db } from '@/db';
import { conversations, favorites } from '@/db/schema';
import { getOptionalUser } from '@/lib/dal/auth';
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
    const [favRows, convRows] = await Promise.all([
      db
        .select({ listingId: favorites.listingId })
        .from(favorites)
        .where(eq(favorites.userId, user.id)),
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(conversations)
        .where(
          or(
            eq(conversations.buyerId, user.id),
            eq(conversations.sellerId, user.id)
          )
        ),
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
        conversationsCount: Number(convRows[0]?.count ?? 0),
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
            <div className="h-[60px] border-b border-zinc-200 bg-white lg:h-[99px]" />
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
