'use client';

import React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Home, PackageOpen, PlusCircle, Search, User } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useSavedItems } from '@/components/shared/SavedItemsContext';

export function MobileBottomNav({
  isAuthenticated: explicitAuthenticated,
}: {
  isAuthenticated?: boolean;
} = {}): React.JSX.Element | null {
  const pathname = usePathname();
  const { isAuthenticated: contextAuthenticated } = useSavedItems();
  const isAuthenticated = explicitAuthenticated ?? contextAuthenticated;

  // Ẩn MobileBottomNav trên trang chi tiết sản phẩm, phòng chat full-bleed và form đăng tin
  if (
    pathname.startsWith('/items/') ||
    pathname.startsWith('/messages') ||
    pathname.startsWith('/sell')
  ) {
    return null;
  }

  const navItems = [
    { label: 'Trang chủ', href: '/', icon: Home, active: pathname === '/' },
    {
      label: 'Tìm kiếm',
      href: '/search',
      icon: Search,
      active: pathname.startsWith('/search'),
    },
    {
      label: 'Đăng tin',
      href: '/sell',
      icon: PlusCircle,
      active: pathname === '/sell',
      accent: true,
    },
    {
      label: 'Combo',
      href: '/bundles',
      icon: PackageOpen,
      active: pathname.startsWith('/bundles'),
    },
    {
      label: isAuthenticated ? 'Tài khoản' : 'Đăng nhập',
      href: isAuthenticated ? '/dashboard' : '/login',
      icon: User,
      active:
        pathname.startsWith('/dashboard') ||
        pathname.startsWith('/appointments') ||
        pathname === '/login',
    },
  ];

  return (
    <nav
      data-shell="mobile-bottom-nav"
      aria-label="Điều hướng chính"
      className="bottom-safe fixed inset-x-0 bottom-0 z-40 border-t border-[#E7E5E0] bg-[#FAF9F6]/95 backdrop-blur-md lg:hidden"
    >
      <div className="mx-auto grid h-14 max-w-lg grid-cols-5">
        {navItems.map((item) => {
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={item.active ? 'page' : undefined}
              className={cn(
                'flex min-h-[44px] flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors',
                item.accent
                  ? 'font-semibold text-[#065F46]'
                  : item.active
                    ? 'font-semibold text-[#1C1917]'
                    : 'text-[#57534E]'
              )}
            >
              <Icon
                className={cn('h-5 w-5', item.accent && 'text-[#065F46]')}
                strokeWidth={item.active || item.accent ? 2 : 1.75}
              />
              <span>{item.label}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
