'use client';

import React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { ChevronRight, Database, Mail, Menu } from 'lucide-react';
import type { AdminShellSummary } from '@/lib/dal/admin-types';

const SEGMENT_LABELS: Record<string, string> = {
  admin: 'Vận hành',
  moderation: 'Kiểm duyệt & Tin đăng',
  users: 'Thành viên & Đối soát',
};

export function buildAdminBreadcrumb(
  pathname: string
): Array<{ href: string; label: string }> {
  const segments = pathname.split('/').filter(Boolean);
  const crumbs: Array<{ href: string; label: string }> = [];
  let acc = '';
  for (const segment of segments) {
    acc += `/${segment}`;
    crumbs.push({ href: acc, label: SEGMENT_LABELS[segment] ?? segment });
  }
  return crumbs;
}

export function AdminTopbar({
  summary,
  onOpenMenu,
}: {
  summary: AdminShellSummary;
  onOpenMenu: () => void;
}): React.JSX.Element {
  const pathname = usePathname() ?? '/admin';
  const crumbs = buildAdminBreadcrumb(pathname);

  return (
    <header
      data-shell="admin-topbar"
      className="sticky top-0 z-30 flex h-[52px] items-center justify-between gap-3 border-b border-zinc-200 bg-white px-3 sm:px-5"
    >
      <div className="flex min-w-0 items-center gap-2">
        <button
          type="button"
          onClick={onOpenMenu}
          aria-label="Mở menu quản trị"
          className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-zinc-200 text-zinc-700 hover:bg-zinc-50 lg:hidden"
        >
          <Menu className="h-4 w-4" />
        </button>
        <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-1 text-[13px]">
          {crumbs.map((crumb, idx) => {
            const last = idx === crumbs.length - 1;
            return (
              <React.Fragment key={crumb.href}>
                {idx > 0 ? (
                  <ChevronRight className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
                ) : null}
                {last ? (
                  <span className="truncate font-semibold text-zinc-900">
                    {crumb.label}
                  </span>
                ) : (
                  <Link
                    href={crumb.href}
                    className="truncate text-zinc-500 hover:text-zinc-900"
                  >
                    {crumb.label}
                  </Link>
                )}
              </React.Fragment>
            );
          })}
        </nav>
      </div>

      <div className="flex shrink-0 items-center gap-1.5 text-[11px]">
        <span
          className="hidden items-center gap-1 rounded-md border border-zinc-200 bg-zinc-50 px-2 py-1 font-medium text-zinc-700 sm:inline-flex"
          title="DB Engine"
        >
          <Database className="h-3 w-3" />
          {summary.dbEngine === 'SUPABASE_POSTGRES' ? 'Supabase Live' : 'PGlite Local'}
        </span>
        <span
          className="hidden items-center gap-1 rounded-md border border-zinc-200 bg-zinc-50 px-2 py-1 font-mono font-medium text-zinc-700 md:inline-flex"
          title="Email Mode"
        >
          <Mail className="h-3 w-3" />
          {summary.emailMode}
        </span>
        <span className="rounded-md border border-zinc-200 bg-white px-2 py-1 font-mono font-medium text-zinc-800">
          @{summary.staff.username}{' '}
          <span className="text-zinc-500">({summary.staff.role})</span>
        </span>
      </div>
    </header>
  );
}
