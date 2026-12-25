'use client';

import React, { useTransition } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { toast } from 'sonner';
import {
  BookMarked,
  CalendarCheck,
  Coins,
  Heart,
  LayoutDashboard,
  Lock,
  LogOut,
  MessageCircle,
  PackageOpen,
  Settings,
  ShieldCheck,
  Tag,
  type LucideIcon,
} from 'lucide-react';
import { signOutAction } from '@/actions/auth.actions';
import { useSavedItems } from '@/components/shared/SavedItemsContext';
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
  { href: '/dashboard/privacy', label: 'Quyền riêng tư', icon: Lock },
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
  const router = useRouter();
  const { isAuthenticated, hydrateAuthState } = useSavedItems();
  const [signingOut, startSignOut] = useTransition();

  if (isFullBleedAccountRoute(pathname)) {
    return <>{children}</>;
  }

  const handleSignOut = () => {
    startSignOut(async () => {
      try {
        const res = await signOutAction();
        if (!res.ok) {
          toast.error(res.message);
          return;
        }
        hydrateAuthState(false, []);
        toast.success('Đã đăng xuất');
        router.push('/');
        router.refresh();
      } catch {
        toast.error('Không thể kết nối máy chủ để đăng xuất. Vui lòng thử lại.');
      }
    });
  };

  return (
    <div
      data-account-workspace="true"
      className="mx-auto flex w-full max-w-[1280px] flex-1 flex-col lg:flex-row"
    >
      {/* Desktop: Sidebar trái cố định 220px */}
      <aside
        aria-label="Điều hướng tài khoản"
        className="hidden w-[220px] shrink-0 border-r border-[#E7E5E0] bg-white lg:block"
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
                    ? 'bg-[#ECFDF5] text-[#065F46]'
                    : 'text-[#57534E] hover:bg-[#F5F3EE] hover:text-[#1C1917]'
                )}
              >
                <Icon
                  className={cn(
                    'h-4 w-4 shrink-0',
                    active ? 'text-[#065F46]' : 'text-[#78716C]'
                  )}
                />
                <span className="truncate">{item.label}</span>
              </Link>
            );
          })}
          {isAuthenticated ? (
            <button
              type="button"
              disabled={signingOut}
              onClick={handleSignOut}
              className="mt-2 flex cursor-pointer items-center gap-2.5 rounded-lg border-t border-[#E7E5E0] px-3 pt-3 pb-2 text-[13px] font-medium text-[#DC2626] transition-colors hover:bg-rose-50 disabled:opacity-50"
            >
              <LogOut className="h-4 w-4 shrink-0" />
              <span>{signingOut ? 'Đang đăng xuất...' : 'Đăng xuất'}</span>
            </button>
          ) : null}
        </nav>
      </aside>

      {/* Mobile / Tablet: thanh điều hướng cuộn ngang có nút Đăng xuất */}
      <nav
        aria-label="Điều hướng tài khoản"
        className="no-scrollbar sticky top-[var(--header-height)] z-20 flex items-center gap-1 overflow-x-auto border-b border-[#E7E5E0] bg-white px-3 lg:hidden"
      >
        {ACCOUNT_NAV_ITEMS.map((item) => {
          const active = isAccountNavItemActive(pathname, item);
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={active ? 'page' : undefined}
              className={cn(
                'relative flex min-h-[44px] shrink-0 items-center px-3 text-[13px] font-medium whitespace-nowrap transition-colors',
                active ? 'text-[#065F46]' : 'text-[#57534E] hover:text-[#1C1917]'
              )}
            >
              {item.label}
              {active ? (
                <span className="absolute inset-x-3 bottom-0 h-0.5 rounded-full bg-[#065F46]" />
              ) : null}
            </Link>
          );
        })}
        {isAuthenticated ? (
          <button
            type="button"
            disabled={signingOut}
            onClick={handleSignOut}
            className="flex min-h-[44px] shrink-0 cursor-pointer items-center gap-1 px-3 text-[13px] font-medium whitespace-nowrap text-[#DC2626] disabled:opacity-50"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span>Đăng xuất</span>
          </button>
        ) : null}
      </nav>

      <div className="min-w-0 flex-1 pb-safe-nav lg:pb-0">{children}</div>
    </div>
  );
}
