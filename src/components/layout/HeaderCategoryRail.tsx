'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import {
  ArrowLeftRight,
  ChevronLeft,
  ChevronRight,
  Gift,
  Megaphone,
  PackageOpen,
} from 'lucide-react';
import { STOREFRONT_SUBNAV_CATEGORIES } from '@/lib/constants/categories';
import { cn } from '@/lib/utils';

export function HeaderCategorySubnav(): React.JSX.Element {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const activeCategory = searchParams.get('category');
  const isGiveawayRoute = searchParams.get('giveaway') === '1';

  const scrollRailRef = useRef<HTMLDivElement | null>(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);

  const updateScrollState = useCallback(() => {
    const el = scrollRailRef.current;
    if (!el) return;
    const maxScrollLeft = el.scrollWidth - el.clientWidth;
    setCanScrollLeft(el.scrollLeft > 4);
    setCanScrollRight(maxScrollLeft - el.scrollLeft > 4);
  }, []);

  useEffect(() => {
    const el = scrollRailRef.current;
    if (!el) return;

    updateScrollState();

    const onScroll = () => updateScrollState();
    el.addEventListener('scroll', onScroll, { passive: true });

    const resizeObserver =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => updateScrollState())
        : null;
    resizeObserver?.observe(el);
    window.addEventListener('resize', updateScrollState);

    return () => {
      el.removeEventListener('scroll', onScroll);
      resizeObserver?.disconnect();
      window.removeEventListener('resize', updateScrollState);
    };
  }, [updateScrollState]);

  useEffect(() => {
    const el = scrollRailRef.current;
    if (!el) return;
    const activeLink = el.querySelector<HTMLElement>('[data-active="true"]');
    if (activeLink) {
      activeLink.scrollIntoView({
        behavior: 'smooth',
        inline: 'nearest',
        block: 'nearest',
      });
    }
  }, [pathname, activeCategory]);

  const handleScrollCategories = (direction: 'left' | 'right') => {
    const el = scrollRailRef.current;
    if (!el) return;
    const step = Math.max(200, Math.round(el.clientWidth * 0.45));
    el.scrollBy({
      left: direction === 'right' ? step : -step,
      behavior: 'smooth',
    });
  };

  const isBookSwapActive = pathname.startsWith('/book-swap');
  const isWantedActive = pathname.startsWith('/wanted');
  const isBundlesActive = pathname.startsWith('/bundles');
  const isGiveawayActive = pathname === '/search' && isGiveawayRoute;

  return (
    <div className="mx-auto flex h-[var(--subnav-height)] max-w-7xl items-center gap-3 px-6 text-[13px]">
      <div className="relative flex h-full min-w-0 flex-1 items-center">
        <div
          ref={scrollRailRef}
          className="no-scrollbar flex h-full w-full items-center gap-1 overflow-x-auto scroll-smooth pr-2"
        >
          <Link
            href="/"
            data-active={pathname === '/' ? 'true' : undefined}
            className={cn(
              'relative flex h-full shrink-0 items-center whitespace-nowrap px-2.5 transition-colors',
              pathname === '/'
                ? 'font-semibold text-[#065F46]'
                : 'font-medium text-[#57534E] hover:text-[#1C1917]'
            )}
          >
            Tất cả
            {pathname === '/' ? (
              <span className="absolute inset-x-2.5 bottom-0 h-0.5 rounded-full bg-[#065F46]" />
            ) : null}
          </Link>

          {STOREFRONT_SUBNAV_CATEGORIES.map((cat) => {
            const href = `/search?category=${cat.slug}`;
            const isActive =
              pathname === '/search' && activeCategory === cat.slug;
            return (
              <Link
                key={cat.slug}
                href={href}
                data-active={isActive ? 'true' : undefined}
                className={cn(
                  'relative flex h-full shrink-0 items-center whitespace-nowrap px-2.5 transition-colors',
                  isActive
                    ? 'font-semibold text-[#065F46]'
                    : 'font-medium text-[#57534E] hover:text-[#1C1917]'
                )}
              >
                {cat.name}
                {isActive ? (
                  <span className="absolute inset-x-2.5 bottom-0 h-0.5 rounded-full bg-[#065F46]" />
                ) : null}
              </Link>
            );
          })}
        </div>

        {canScrollLeft ? (
          <>
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-0 left-0 w-10 bg-gradient-to-r from-[#FAF9F6] via-[#FAF9F6]/90 to-transparent"
            />
            <button
              type="button"
              onClick={() => handleScrollCategories('left')}
              aria-label="Cuộn danh mục sang trái"
              className="absolute left-0 z-10 inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-full border border-[#E7E5E0] bg-white text-[#57534E] shadow-[0_1px_2px_rgba(28,25,23,0.06)] transition-colors hover:border-[#D6D3CD] hover:text-[#1C1917]"
            >
              <ChevronLeft className="h-3.5 w-3.5" strokeWidth={1.75} />
            </button>
          </>
        ) : null}

        {canScrollRight ? (
          <>
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-0 right-0 w-16 bg-gradient-to-l from-[#FAF9F6] via-[#FAF9F6]/95 to-transparent"
            />
            <button
              type="button"
              onClick={() => handleScrollCategories('right')}
              aria-label="Cuộn xem thêm danh mục"
              className="absolute right-0 z-10 inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-full border border-[#E7E5E0] bg-white text-[#57534E] shadow-[0_1px_2px_rgba(28,25,23,0.06)] transition-colors hover:border-[#D6D3CD] hover:text-[#1C1917]"
            >
              <ChevronRight className="h-3.5 w-3.5" strokeWidth={1.75} />
            </button>
          </>
        ) : null}
      </div>

      <span aria-hidden="true" className="h-5 w-px shrink-0 bg-[#E7E5E0]" />

      <div className="flex h-full shrink-0 items-center gap-1.5">
        <Link
          href="/book-swap"
          className={cn(
            'inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 transition-colors',
            isBookSwapActive
              ? 'border-[#A7F3D0] bg-[#ECFDF5] font-medium text-[#065F46]'
              : 'border-transparent font-medium text-[#1C1917] hover:bg-[#F5F3EE] hover:text-[#065F46]'
          )}
        >
          <ArrowLeftRight
            className="h-3.5 w-3.5 shrink-0 text-[#065F46]"
            strokeWidth={1.75}
          />
          <span>Đổi sách</span>
        </Link>

        <Link
          href="/wanted"
          className={cn(
            'inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 transition-colors',
            isWantedActive
              ? 'border-[#A7F3D0] bg-[#ECFDF5] font-medium text-[#065F46]'
              : 'border-transparent font-medium text-[#57534E] hover:bg-[#F5F3EE] hover:text-[#1C1917]'
          )}
        >
          <Megaphone className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
          <span>Cần tìm</span>
        </Link>

        <Link
          href="/bundles"
          className={cn(
            'inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 transition-colors',
            isBundlesActive
              ? 'border-[#A7F3D0] bg-[#ECFDF5] font-medium text-[#065F46]'
              : 'border-transparent font-medium text-[#1C1917] hover:bg-[#F5F3EE] hover:text-[#065F46]'
          )}
        >
          <PackageOpen
            className="h-3.5 w-3.5 shrink-0 text-[#065F46]"
            strokeWidth={1.75}
          />
          <span>Combo dọn phòng</span>
        </Link>

        <Link
          href="/search?giveaway=1"
          className={cn(
            'inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 transition-colors',
            isGiveawayActive
              ? 'border-[#A7F3D0] bg-[#ECFDF5] font-medium text-[#065F46]'
              : 'border-transparent font-medium text-[#065F46] hover:bg-[#ECFDF5]/70'
          )}
        >
          <Gift className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
          <span>Góc tặng 0đ</span>
        </Link>
      </div>
    </div>
  );
}
