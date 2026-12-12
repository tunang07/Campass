import React, { Suspense } from 'react';
import { eq } from 'drizzle-orm';
import { ensureDatabaseReady } from '@/db/ensure-ready';
import { db } from '@/db';
import { favorites } from '@/db/schema';
import { getOptionalUser } from '@/lib/dal/auth';
import { getUnreadChatCandidatesForUser } from '@/lib/dal/unread-chat';
import { SavedItemsProvider } from '@/components/shared/SavedItemsContext';
import { AccountWorkspaceShell } from '@/components/layout/AccountWorkspaceShell';
import {
  StorefrontHeader,
  type HeaderViewerInfo,
} from '@/components/layout/StorefrontHeader';

async function loadAccountChromeState(): Promise<{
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

export default async function AccountLayout({
  children,
}: {
  children: React.ReactNode;
}): Promise<React.JSX.Element> {
  const { viewer, savedIds } = await loadAccountChromeState();

  return (
    <SavedItemsProvider
      isAuthenticated={Boolean(viewer)}
      initialSavedIds={savedIds}
    >
      <div
        data-shell="account"
        className="flex min-h-dvh flex-col bg-[#F8F9FA]"
      >
        <Suspense
          fallback={
            <div className="h-[var(--header-height)] border-b border-slate-200 bg-white" />
          }
        >
          <StorefrontHeader viewer={viewer} showCategoryBar={false} />
        </Suspense>

        <main className="flex min-h-0 flex-1 flex-col">
          <AccountWorkspaceShell>{children}</AccountWorkspaceShell>
        </main>
      </div>
    </SavedItemsProvider>
  );
}
