import React, { Suspense } from 'react';
import { redirect } from 'next/navigation';
import { AdminForbiddenView } from '@/components/admin/shell/AdminForbiddenView';
import { AdminShell } from '@/components/admin/shell/AdminShell';
import { getAdminShellSummary } from '@/lib/dal/admin';
import { isDalAuthorizationError } from '@/lib/dal/auth';

export const metadata = {
  title: 'CamPass Ops',
  robots: { index: false, follow: false },
};

async function AdminLayoutGate({
  children,
}: {
  children: React.ReactNode;
}): Promise<React.JSX.Element> {
  let summary: Awaited<ReturnType<typeof getAdminShellSummary>>;

  try {
    summary = await getAdminShellSummary();
  } catch (error) {
    if (isDalAuthorizationError(error)) {
      if (error.code === 'UNAUTHENTICATED') {
        redirect('/login?next=/admin');
      }
      if (error.code === 'ONBOARDING_REQUIRED') {
        redirect('/onboarding');
      }
      return <AdminForbiddenView />;
    }
    throw error;
  }

  return <AdminShell summary={summary}>{children}</AdminShell>;
}

/**
 * Layout Back-Office độc lập 100%, không dùng thành phần giao diện Storefront công khai.
 * Layout chỉ là lớp trình bày — mỗi `page.tsx` và mỗi hàm DAL vẫn TỰ gọi `requireRole`.
 */
export default function AdminRootLayout({
  children,
}: {
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#F8F9FA]" aria-busy="true" />
      }
    >
      <AdminLayoutGate>{children}</AdminLayoutGate>
    </Suspense>
  );
}
