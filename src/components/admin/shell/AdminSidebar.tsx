'use client';

import React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  ArrowUpRight,
  LayoutDashboard,
  ShieldCheck,
  Siren,
  Users,
  type LucideIcon,
} from 'lucide-react';
import type { AdminShellSummary } from '@/lib/dal/admin-types';
import { cn } from '@/lib/utils';

interface AdminNavItem {
  href: string;
  label: string;
  icon: LucideIcon;
  exact?: boolean;
  badgeKey?: 'pending';
}

/** CHỈ 3 nhóm điều hướng cốt lõi */
export const ADMIN_NAV_ITEMS: readonly AdminNavItem[] = [
  { href: '/admin', label: 'Tổng quan vận hành', icon: LayoutDashboard, exact: true },
  { href: '/admin/moderation', label: 'Kiểm duyệt & Tin đăng', icon: Siren, badgeKey: 'pending' },
  { href: '/admin/users', label: 'Thành viên & Đối soát', icon: Users },
];

function isActive(pathname: string, item: AdminNavItem): boolean {
  if (item.exact) {
    return pathname === item.href;
  }
  return pathname === item.href || pathname.startsWith(`${item.href}/`);
}

export function AdminSidebarContent({
  summary,
  onNavigate,
}: {
  summary: AdminShellSummary;
  onNavigate?: () => void;
}): React.JSX.Element {
  const pathname = usePathname() ?? '';

  return (
    <div className="flex h-full flex-col justify-between bg-[#09090B] text-zinc-300">
      <div className="space-y-5 p-4">
        <div className="flex items-center justify-between border-b border-zinc-800 pb-4">
          <Link
            href="/admin"
            onClick={onNavigate}
            className="flex items-center gap-2 text-sm font-semibold tracking-tight text-white"
          >
            <span className="flex h-7 w-7 items-center justify-center rounded-md bg-emerald-600/20 text-emerald-400">
              <ShieldCheck className="h-4 w-4" />
            </span>
            <span>CamPass Ops</span>
          </Link>
          <span className="rounded bg-zinc-800 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-zinc-300">
            {summary.staff.role}
          </span>
        </div>

        <nav className="space-y-1 text-[13px]" aria-label="Điều hướng quản trị">
          {ADMIN_NAV_ITEMS.map((item) => {
            const active = isActive(pathname, item);
            const Icon = item.icon;
            const badge =
              item.badgeKey === 'pending' ? summary.pendingModerationCount : 0;
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={onNavigate}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'flex items-center gap-2.5 rounded-lg px-3 py-2 font-medium transition-colors',
                  active
                    ? 'bg-zinc-800 text-white'
                    : 'text-zinc-400 hover:bg-zinc-900 hover:text-white'
                )}
              >
                <Icon
                  className={cn(
                    'h-4 w-4',
                    active ? 'text-emerald-400' : 'text-zinc-500'
                  )}
                />
                <span className="flex-1 truncate">{item.label}</span>
                {badge > 0 ? (
                  <span
                    aria-label={`${badge} mục chờ xử lý`}
                    className="min-w-5 rounded-full bg-red-600 px-1.5 py-0.5 text-center text-[10px] font-semibold leading-none text-white tabular-nums"
                  >
                    {badge > 99 ? '99+' : badge}
                  </span>
                ) : null}
              </Link>
            );
          })}
        </nav>
      </div>

      <div className="border-t border-zinc-800 p-4 text-xs">
        <p className="truncate font-medium text-zinc-200">@{summary.staff.username}</p>
        <p className="mt-0.5 truncate text-[11px] text-zinc-500">
          {summary.staff.fullName}
        </p>
        <Link
          href="/"
          className="mt-3 inline-flex items-center gap-1 text-[12px] font-medium text-zinc-400 hover:text-white"
        >
          Xem Storefront
          <ArrowUpRight className="h-3.5 w-3.5" />
        </Link>
      </div>
    </div>
  );
}

/** Desktop (lg+): cố định 240px */
export function AdminSidebar({
  summary,
}: {
  summary: AdminShellSummary;
}): React.JSX.Element {
  return (
    <aside
      data-shell="admin-sidebar"
      className="sticky top-0 hidden h-dvh w-60 shrink-0 border-r border-zinc-800 lg:block"
    >
      <AdminSidebarContent summary={summary} />
    </aside>
  );
}
