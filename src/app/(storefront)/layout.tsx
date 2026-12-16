import React, { Suspense } from 'react';
import { SavedItemsProvider } from '@/components/shared/SavedItemsContext';
import { WebViewGuardBanner } from '@/components/shared/WebViewGuardBanner';
import { HeaderAuthSkeleton } from '@/components/layout/HeaderAuthSkeleton';
import { StorefrontHeader } from '@/components/layout/StorefrontHeader';
import { StorefrontHeaderAuthSlot } from '@/components/layout/StorefrontHeaderAuthSlot';
import { StorefrontFooter } from '@/components/layout/StorefrontFooter';
import { MobileBottomNav } from '@/components/layout/MobileBottomNav';

export default function StorefrontLayout({
  children,
}: {
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <SavedItemsProvider isAuthenticated={false} initialSavedIds={[]}>
      <div
        data-shell="storefront"
        className="flex min-h-screen flex-col bg-[#FAF9F6]"
      >
        <WebViewGuardBanner />

        <StorefrontHeader
          showCategoryBar
          authSlot={
            <Suspense fallback={<HeaderAuthSkeleton />}>
              <StorefrontHeaderAuthSlot />
            </Suspense>
          }
        />

        <main className="pb-safe-nav flex-1 lg:pb-12">{children}</main>

        <StorefrontFooter />
        <Suspense fallback={null}>
          <MobileBottomNav />
        </Suspense>
      </div>
    </SavedItemsProvider>
  );
}
