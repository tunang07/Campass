'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import {
  ArrowLeftRight,
  ChevronDown,
  Gift,
  Heart,
  MapPin,
  Megaphone,
  PackageOpen,
  Search,
  X,
} from 'lucide-react';
import { STOREFRONT_SUBNAV_CATEGORIES } from '@/lib/constants/categories';
import {
  HANOI_CAMPUS_CLUSTERS,
  getCampusClusterByDistrict,
  getCampusClusterBySlug,
  formatLandmarkCardShortName,
  type HanoiDistrict,
} from '@/lib/constants/locations';
import {
  cn,
  formatReferencePriceVnd,
  stripGiveawayTitlePrefix,
} from '@/lib/utils';
import { useSavedItems } from '@/components/shared/SavedItemsContext';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';

interface QuickSearchHit {
  id: string;
  slug: string;
  title: string;
  priceVnd: number;
  isGiveaway: boolean;
  landmarkShortName: string;
  courseCode: string | null;
}

export function HeaderSavedHeartButton(): React.JSX.Element {
  const { savedCount } = useSavedItems();
  return (
    <Link
      href="/dashboard/saved"
      aria-label="Tin đã lưu"
      className="relative inline-flex h-10 w-10 items-center justify-center rounded-lg text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900"
    >
      <Heart className="h-[18px] w-[18px]" strokeWidth={1.85} />
      {savedCount > 0 ? (
        <span className="absolute right-1.5 top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-slate-900 px-1 text-[10px] font-semibold text-white tabular-nums">
          {savedCount > 9 ? '9+' : savedCount}
        </span>
      ) : null}
    </Link>
  );
}

export function HeaderMobileChatVisibility({
  children,
}: {
  children: React.ReactNode;
}): React.JSX.Element {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const activeChatParam =
    searchParams.get('c') ??
    searchParams.get('conversationId') ??
    searchParams.get('listingId');
  const hideHeaderOnMobileChat =
    pathname === '/messages' && Boolean(activeChatParam);

  return (
    <header
      data-shell="storefront-header"
      className={cn(
        'sticky top-0 z-40 h-[var(--header-height)] border-b border-slate-200 bg-white',
        hideHeaderOnMobileChat && 'hidden md:block'
      )}
    >
      {children}
    </header>
  );
}

export function HeaderLocationAndSearch(): React.JSX.Element {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const urlQuery = searchParams.get('q') ?? '';
  const urlDistrict = searchParams.get('district') as HanoiDistrict | null;
  const urlCluster = searchParams.get('cluster');

  const activeCluster = urlCluster
    ? getCampusClusterBySlug(urlCluster)
    : urlDistrict
      ? getCampusClusterByDistrict(urlDistrict)
      : HANOI_CAMPUS_CLUSTERS[0]!;

  const [query, setQuery] = useState(urlQuery);
  const [quickHits, setQuickHits] = useState<QuickSearchHit[]>([]);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [isSearching, setIsSearching] = useState(false);
  const searchBoxRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setQuery(urlQuery);
  }, [urlQuery]);

  useEffect(() => {
    const onPointerDown = (event: MouseEvent) => {
      if (
        searchBoxRef.current &&
        !searchBoxRef.current.contains(event.target as Node)
      ) {
        setDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, []);

  useEffect(() => {
    const trimmed = query.trim();
    if (!dropdownOpen || trimmed.length < 2) {
      setQuickHits([]);
      setIsSearching(false);
      return;
    }

    const controller = new AbortController();
    setIsSearching(true);
    const timer = window.setTimeout(async () => {
      try {
        const qs = new URLSearchParams({ q: trimmed });
        if (activeCluster.slug !== 'all') {
          qs.set('cluster', activeCluster.slug);
        }
        const resp = await fetch(`/api/search/quick?${qs.toString()}`, {
          signal: controller.signal,
        });
        if (!resp.ok) return;
        const payload = (await resp.json()) as { items?: QuickSearchHit[] };
        setQuickHits(payload.items ?? []);
      } catch {
        // Abort or transient network error
      } finally {
        setIsSearching(false);
      }
    }, 180);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [query, dropdownOpen, activeCluster.slug]);

  const handleSubmitSearch = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setDropdownOpen(false);
    const qs = new URLSearchParams();
    const trimmed = query.trim();
    if (trimmed) qs.set('q', trimmed);
    if (activeCluster.district) qs.set('district', activeCluster.district);
    const target = qs.toString() ? `/search?${qs.toString()}` : '/search';
    router.push(target);
  };

  const handleSelectCluster = (slug: string) => {
    const chosen = getCampusClusterBySlug(slug);
    if (pathname === '/') {
      const qs = new URLSearchParams();
      if (chosen.slug !== 'all') qs.set('cluster', chosen.slug);
      const currentFilter = searchParams.get('filter');
      if (currentFilter) qs.set('filter', currentFilter);
      router.push(qs.toString() ? `/?${qs.toString()}` : '/');
      return;
    }
    const qs = new URLSearchParams(searchParams.toString());
    qs.delete('cursor');
    qs.delete('cluster');
    if (query.trim()) qs.set('q', query.trim());
    else qs.delete('q');
    if (chosen.district) qs.set('district', chosen.district);
    else qs.delete('district');
    router.push(qs.toString() ? `/search?${qs.toString()}` : '/search');
  };

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            aria-label="Chọn khu vực Hà Nội"
            className="hidden h-10 shrink-0 items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 text-xs font-medium text-slate-700 transition-colors hover:border-slate-300 hover:bg-slate-100 md:inline-flex cursor-pointer"
          >
            <MapPin className="h-3.5 w-3.5 shrink-0 text-[#047857]" />
            <span className="max-w-[148px] truncate">
              {activeCluster.shortLabel}
            </span>
            <ChevronDown className="h-3.5 w-3.5 shrink-0 text-slate-400" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-72">
          <DropdownMenuLabel className="text-xs font-semibold text-slate-600">
            Chọn khu vực tại Hà Nội
          </DropdownMenuLabel>
          <DropdownMenuSeparator />
          {HANOI_CAMPUS_CLUSTERS.map((cluster) => {
            const selected = cluster.slug === activeCluster.slug;
            return (
              <DropdownMenuItem
                key={cluster.slug}
                onSelect={() => handleSelectCluster(cluster.slug)}
                className={cn(
                  'flex cursor-pointer flex-col items-start gap-0.5 py-2',
                  selected && 'bg-[#ECFDF5] text-[#047857]'
                )}
              >
                <span className="text-xs font-semibold">
                  {cluster.shortLabel}
                </span>
                <span className="text-[11px] text-slate-500">
                  {cluster.schoolsSummary}
                </span>
              </DropdownMenuItem>
            );
          })}
        </DropdownMenuContent>
      </DropdownMenu>

      <div ref={searchBoxRef} className="relative min-w-0 flex-1">
        <form
          onSubmit={handleSubmitSearch}
          className="relative flex items-center"
        >
          <Search className="pointer-events-none absolute left-3 h-4 w-4 text-slate-400" />
          <input
            type="search"
            value={query}
            onFocus={() => setDropdownOpen(true)}
            onChange={(e) => {
              setQuery(e.target.value);
              setDropdownOpen(true);
            }}
            placeholder="Tìm giáo trình, mã môn MI1111, quạt cây, Casio..."
            aria-label="Tìm kiếm tin đăng trên CamPass"
            className="h-10 w-full rounded-lg border border-slate-200 bg-slate-50 pl-9 pr-8 text-sm text-slate-900 placeholder:text-slate-500 transition-colors focus:border-[#047857] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#047857]/15"
          />
          {query ? (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                setQuickHits([]);
              }}
              aria-label="Xóa từ khóa"
              className="absolute right-2 inline-flex h-6 w-6 items-center justify-center rounded text-slate-500 hover:bg-slate-200/70 hover:text-slate-800 cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          ) : null}
        </form>

        {dropdownOpen && query.trim().length >= 2 ? (
          <div className="absolute inset-x-0 top-[calc(100%+6px)] z-50 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
            {isSearching ? (
              <p className="px-3.5 py-3 text-xs text-slate-500">
                Đang tìm kiếm...
              </p>
            ) : quickHits.length > 0 ? (
              <div className="divide-y divide-slate-100">
                {quickHits.map((hit) => {
                  const cleanTitle = stripGiveawayTitlePrefix(hit.title);
                  return (
                    <Link
                      key={hit.id}
                      href={`/items/${hit.slug}`}
                      onClick={() => setDropdownOpen(false)}
                      className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs transition-colors hover:bg-slate-50"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-medium text-slate-900">
                          {cleanTitle}
                        </p>
                        <p className="mt-0.5 truncate text-[11px] text-slate-500">
                          {formatLandmarkCardShortName(hit.landmarkShortName)}
                          {hit.courseCode ? ` • ${hit.courseCode}` : ''}
                        </p>
                      </div>
                      {hit.isGiveaway || hit.priceVnd <= 0 ? (
                        <span className="shrink-0 rounded-md bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-700 tabular-nums">
                          0đ • Tặng
                        </span>
                      ) : (
                        <span className="shrink-0 font-semibold text-[#047857] tabular-nums">
                          {formatReferencePriceVnd(hit.priceVnd, false)}
                        </span>
                      )}
                    </Link>
                  );
                })}
                <Link
                  href={`/search?q=${encodeURIComponent(query.trim())}${
                    activeCluster.district
                      ? `&district=${activeCluster.district}`
                      : ''
                  }`}
                  onClick={() => setDropdownOpen(false)}
                  className="block bg-slate-50 px-3.5 py-2.5 text-center text-xs font-medium text-[#047857] hover:bg-slate-100"
                >
                  Xem toàn bộ kết quả cho &ldquo;{query.trim()}&rdquo;
                </Link>
              </div>
            ) : (
              <div className="flex items-center justify-between gap-2 px-3.5 py-3 text-xs text-slate-600">
                <span>
                  Không thấy gợi ý nhanh cho &ldquo;{query.trim()}&rdquo;.
                </span>
                <Link
                  href={`/search?q=${encodeURIComponent(query.trim())}`}
                  onClick={() => setDropdownOpen(false)}
                  className="shrink-0 font-medium text-[#047857] hover:underline"
                >
                  Tìm toàn Hà Nội
                </Link>
              </div>
            )}
          </div>
        ) : null}
      </div>
    </>
  );
}

export function HeaderCategorySubnav(): React.JSX.Element {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const activeCategory = searchParams.get('category');
  const isGiveawayRoute = searchParams.get('giveaway') === '1';

  return (
    <div className="mx-auto flex h-[var(--subnav-height)] max-w-7xl items-center justify-between gap-4 px-6 text-[13px]">
      <div className="no-scrollbar flex h-full min-w-0 flex-1 items-center gap-5 overflow-x-auto">
        <Link
          href="/"
          className={cn(
            'relative flex h-full shrink-0 items-center whitespace-nowrap transition-colors',
            pathname === '/'
              ? 'font-semibold text-[#047857]'
              : 'font-medium text-slate-600 hover:text-slate-900'
          )}
        >
          Tất cả
          {pathname === '/' ? (
            <span className="absolute inset-x-0 bottom-0 h-0.5 bg-[#047857]" />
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
              className={cn(
                'relative flex h-full shrink-0 items-center whitespace-nowrap transition-colors',
                isActive
                  ? 'font-semibold text-[#047857]'
                  : 'font-medium text-slate-600 hover:text-slate-900'
              )}
            >
              {cat.name}
              {isActive ? (
                <span className="absolute inset-x-0 bottom-0 h-0.5 bg-[#047857]" />
              ) : null}
            </Link>
          );
        })}
      </div>

      <div className="flex h-full shrink-0 items-center gap-3.5 border-l border-slate-200 pl-3.5">
        <Link
          href="/book-swap"
          className={cn(
            'relative flex h-full items-center gap-1 whitespace-nowrap transition-colors',
            pathname.startsWith('/book-swap')
              ? 'font-semibold text-[#047857]'
              : 'font-medium text-slate-700 hover:text-[#047857]'
          )}
        >
          <ArrowLeftRight className="h-3.5 w-3.5" />
          Đổi sách
          {pathname.startsWith('/book-swap') ? (
            <span className="absolute inset-x-0 bottom-0 h-0.5 bg-[#047857]" />
          ) : null}
        </Link>
        <Link
          href="/wanted"
          className={cn(
            'relative flex h-full items-center gap-1 whitespace-nowrap transition-colors',
            pathname.startsWith('/wanted')
              ? 'font-semibold text-[#047857]'
              : 'font-medium text-slate-700 hover:text-[#047857]'
          )}
        >
          <Megaphone className="h-3.5 w-3.5" />
          Cần tìm
          {pathname.startsWith('/wanted') ? (
            <span className="absolute inset-x-0 bottom-0 h-0.5 bg-[#047857]" />
          ) : null}
        </Link>
        <Link
          href="/bundles"
          className={cn(
            'relative flex h-full items-center gap-1 whitespace-nowrap transition-colors',
            pathname.startsWith('/bundles')
              ? 'font-semibold text-[#047857]'
              : 'font-medium text-slate-700 hover:text-[#047857]'
          )}
        >
          <PackageOpen className="h-3.5 w-3.5" />
          Combo dọn phòng
          {pathname.startsWith('/bundles') ? (
            <span className="absolute inset-x-0 bottom-0 h-0.5 bg-[#047857]" />
          ) : null}
        </Link>
        <Link
          href="/search?giveaway=1"
          className={cn(
            'relative flex h-full items-center gap-1 whitespace-nowrap transition-colors',
            pathname === '/search' && isGiveawayRoute
              ? 'font-semibold text-[#047857]'
              : 'font-medium text-emerald-700 hover:text-[#065F46]'
          )}
        >
          <Gift className="h-3.5 w-3.5" />
          Góc tặng 0đ
          {pathname === '/search' && isGiveawayRoute ? (
            <span className="absolute inset-x-0 bottom-0 h-0.5 bg-[#047857]" />
          ) : null}
        </Link>
      </div>
    </div>
  );
}
