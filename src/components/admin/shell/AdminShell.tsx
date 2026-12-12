'use client';

import React, { useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import type { AdminShellSummary } from '@/lib/dal/admin-types';
import { AdminSidebar, AdminSidebarContent } from '@/components/admin/shell/AdminSidebar';
import { AdminTopbar } from '@/components/admin/shell/AdminTopbar';

/**
 * Khung Back-Office độc lập 100%: không import bất kỳ thành phần Storefront nào.
 * Mật độ cao: chữ 13px + `tabular-nums` cho toàn bộ số liệu.
 */
export function AdminShell({
  summary,
  children,
}: {
  summary: AdminShellSummary;
  children: React.ReactNode;
}): React.JSX.Element {
  const [menuOpen, setMenuOpen] = useState(false);

  return (
    <div
      data-shell="admin"
      className="flex min-h-dvh bg-[#F4F4F5] text-[13px] text-zinc-900 tabular-nums"
    >
      <AdminSidebar summary={summary} />

      <Dialog.Root open={menuOpen} onOpenChange={setMenuOpen}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-40 bg-black/50 lg:hidden" />
          <Dialog.Content
            aria-describedby={undefined}
            className="fixed inset-y-0 left-0 z-50 w-[260px] max-w-[85vw] outline-none lg:hidden"
          >
            <Dialog.Title className="sr-only">Menu quản trị CamPass Ops</Dialog.Title>
            <AdminSidebarContent
              summary={summary}
              onNavigate={() => setMenuOpen(false)}
            />
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      <div className="flex min-w-0 flex-1 flex-col">
        <AdminTopbar summary={summary} onOpenMenu={() => setMenuOpen(true)} />
        <main className="min-w-0 flex-1 p-3 sm:p-5">{children}</main>
      </div>
    </div>
  );
}
