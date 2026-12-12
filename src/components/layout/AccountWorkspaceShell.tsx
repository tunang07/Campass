'use client';

import React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  BookMarked,
  CalendarCheck,
  Coins,
  Heart,
  LayoutDashboard,
  MessageCircle,
  PackageOpen,
  Settings,
  ShieldCheck,
  Tag,
  type LucideIcon,
} from 'lucide-react';
import { cn } from '@/lib/utils';

interface AccountNavItem {
  href: string;
  label: string;
  icon: LucideIcon;
  /** `exact` = chỉ active khi trùng tuyệt đối (dùng cho /dashboard) */
  exact?: boolean;
}

export const ACCOUNT_NAV_ITEMS: readonly AccountNavItem[] = [
  { href: '/dashboard', label: 'Tổng quan', icon: LayoutDashboard, exact: true },
  { href: '/dashboard/listings', label: 'Tin đăng của tôi', icon: Tag },
  { href: '/dashboard/bundles', label: 'Combo dọn phòng', icon: PackageOpen },
  { href: '/appointments', label: 'Lịch hẹn xem đồ', icon: CalendarCheck },
  { href: '/messages', label: 'Tin nhắn', icon: MessageCircle },
  { href: '/dashboard/saved', label: 'Tin đã lưu', icon: Heart },
  { href: '/dashboard/wishlist', label: 'Săn giáo trình', icon: BookMarked },
  { href: '/dashboard/camcoin', label: 'Ví CamCoin', icon: Coins },
  { href: '/dashboard/verification', label: 'Xác thực .edu.vn', icon: ShieldCheck },
  { href: '/dashboard/profile', label: 'Hồ sơ & Bảo mật', icon: Settings },
];

/**
 * Các tuyến "tập trung 1 tác vụ" KHÔNG được bọc Sidebar/Tab rail:
 * - /messages: bắt buộc full-bleed an toàn bàn phím ảo di động (h-[calc(100dvh-60px)])
 * - /sell: luồng đăng tin 15 giây có thanh hành động dính đáy riêng
 */
const FULL_BLEED_PREFIXES = ['/messages', '/sell'] as const;

export function isFullBleedAccountRoute(pathname: string): boolean {
  return FULL_BLEED_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
  );
}

export function isAccountNavItemActive(
  pathname: string,
  item: Pick<AccountNavItem, 'href' | 'exact'>
): boolean {
  if (item.exact) {
    return pathname === item.href;
  }
  return pathname === item.href || pathname.startsWith(`${item.href}/`);
}

export function AccountWorkspaceShell({
  children,
}: {
  children: React.ReactNode;
}): React.JSX.Element {
  const pathname = usePathname() ?? '';

  if (isFullBleedAccountRoute(pathname)) {
    return <>{children}</>;
  }

  return (
    <div
      data-account-workspace="true"
      className="mx-auto flex w-full max-w-[1280px] flex-1 flex-col lg:flex-row"
    >
      {/* Desktop: Sidebar trái cố định 220px */}
      <aside
        aria-label="Điều hướng tài khoản"
        className="hidden w-[220px] shrink-0 border-r border-slate-200 bg-white lg:block"
      >
        <nav className="sticky top-[var(--header-height)] flex max-h-[calc(100dvh-var(--header-height))] flex-col gap-0.5 overflow-y-auto p-3">
          {ACCOUNT_NAV_ITEMS.map((item) => {
            const active = isAccountNavItemActive(pathname, item);
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'flex items-center gap-2.5 rounded-lg px-3 py-2 text-[13px] font-medium transition-colors',
                  active
                    ? 'bg-[#ECFDF5] text-[#047857]'
                    : 'text-zinc-700 hover:bg-zinc-100 hover:text-zinc-900'
                )}
              >
                <Icon
                  className={cn(
                    'h-4 w-4 shrink-0',
                    active ? 'text-[#047857]' : 'text-zinc-400'
                  )}
                />
                <span className="truncate">{item.label}</span>
              </Link>
            );
          })}
        </nav>
      </aside>

      {/* Mobile / Tablet: thanh điều hướng cuộn ngang duy nhất */}
      <nav
        aria-label="Điều hướng tài khoản"
        className="no-scrollbar sticky top-[var(--header-height)] z-20 flex gap-1 overflow-x-auto border-b border-slate-200 bg-white px-3 lg:hidden"
      >
        {ACCOUNT_NAV_ITEMS.map((item) => {
          const active = isAccountNavItemActive(pathname, item);
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={active ? 'page' : undefined}
              className={cn(
                'relative shrink-0 px-3 py-3 text-[13px] font-medium whitespace-nowrap transition-colors',
                active ? 'text-[#047857]' : 'text-zinc-600 hover:text-zinc-900'
              )}
            >
              {item.label}
              {active ? (
                <span className="absolute inset-x-3 bottom-0 h-0.5 rounded-full bg-[#047857]" />
              ) : null}
            </Link>
          );
        })}
      </nav>

      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}
