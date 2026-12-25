import React, { Suspense } from 'react';
import { SavedItemsProvider } from '@/components/shared/SavedItemsContext';
import { AccountWorkspaceShell } from '@/components/layout/AccountWorkspaceShell';
import { HeaderAuthSkeleton } from '@/components/layout/HeaderAuthSkeleton';
import { MobileBottomNav } from '@/components/layout/MobileBottomNav';
import { StorefrontHeader } from '@/components/layout/StorefrontHeader';
import { StorefrontHeaderAuthSlot } from '@/components/layout/StorefrontHeaderAuthSlot';

export default function AccountLayout({
  children,
}: {
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <SavedItemsProvider isAuthenticated={false} initialSavedIds={[]}>
      <div
        data-shell="account"
        className="flex min-h-dvh flex-col bg-[#FAF9F6]"
      >
        <StorefrontHeader
          showCategoryBar={false}
          hideOnMobileChatRoute
          authSlot={
            <Suspense fallback={<HeaderAuthSkeleton />}>
              <StorefrontHeaderAuthSlot />
            </Suspense>
          }
        />

        <main className="flex min-h-0 flex-1 flex-col">
          <Suspense
            fallback={
              <div className="flex-1 bg-[#FAF9F6]" aria-busy="true" />
            }
          >
            <AccountWorkspaceShell>{children}</AccountWorkspaceShell>
          </Suspense>
        </main>

        <Suspense fallback={null}>
          <MobileBottomNav />
        </Suspense>
      </div>
    </SavedItemsProvider>
  );
}
