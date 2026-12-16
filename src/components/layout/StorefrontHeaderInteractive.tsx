'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { parseAsString, useQueryStates } from 'nuqs';
import {
  ArrowLeftRight,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Gift,
  Heart,
  MapPin,
  Megaphone,
  PackageOpen,
  Search,
  X,
} from 'lucide-react';
import { STOREFRONT_SUBNAV_CATEGORIES } from '@/lib/constants/categories';
import { getLandmarkDistrictBySlug } from '@/lib/constants/hanoi';
import {
  HANOI_CAMPUS_CLUSTERS,
  getCampusClusterByDistrict,
  getCampusClusterBySlug,
  formatLandmarkCardShortName,
  type CampusClusterSlug,
  type HanoiDistrict,
} from '@/lib/constants/locations';
import {
  normalizeVietnameseSearch,
  stripVietnameseAccents,
} from '@/lib/search/normalize-vi';
import {
  cn,
  formatReferencePriceVnd,
  stripGiveawayTitlePrefix,
} from '@/lib/utils';
import { useSavedItems } from '@/components/shared/SavedItemsContext';

interface QuickSearchHit {
  id: string;
  slug: string;
  title: string;
  priceVnd: number;
  isGiveaway: boolean;
  landmarkShortName: string;
  courseCode: string | null;
}

const CLUSTER_SEARCH_KEYWORDS: Readonly<Record<CampusClusterSlug, string>> = {
  all: 'toan ha noi tat ca',
  'bach-kinh-xay':
    'hai ba trung bach khoa bk bkhn dhbk hust ktqd neu kinh te quoc dan xay dung xd dhxd huce bach kinh xay',
  'hoa-lac':
    'hoa lac thach that fpt fptu dhqg vnu dhqghn ktx ky tuc xa hoa lac',
  'cau-giay':
    'cau giay xuan thuy dhqg dhqghn vnu qghn uet ueb ulis su pham hnue dhsp bao chi ajc hvbc thuong mai tmu dhtm',
  'dong-da':
    'dong da chua lang tay son chua boc ngoai thuong ftu dhnt ngoai giao dav hvng luat hlu thuy loi tlu dhtl ngan hang bav hvnh y ha noi hmu',
  'ha-dong':
    'ha dong van quan kien truc hau dhkt buu chinh ptit hvbcvt phenikaa dai hoc ha noi hanu',
  'thanh-xuan':
    'thanh xuan nguyen trai thuong dinh khtn hus khoa hoc tu nhien khxhnv ussh nhan van ga thuong dinh',
  'gia-lam':
    'gia lam trau quy nong nghiep vnua hvnn vinuni',
};

export const HEADER_SEARCH_PLACEHOLDER =
  'Tìm giáo trình, gt1 bk, casio 580, quạt cây...';

export function HeaderSavedHeartButton(): React.JSX.Element {
  const { savedCount } = useSavedItems();
  return (
    <Link
      href="/dashboard/saved"
      aria-label="Tin đã lưu"
      className="relative inline-flex h-10 w-10 items-center justify-center rounded-lg text-[#57534E] transition-colors hover:bg-[#F5F3EE] hover:text-[#1C1917]"
    >
      <Heart className="h-[18px] w-[18px]" strokeWidth={1.75} />
      {savedCount > 0 ? (
        <span className="absolute right-1.5 top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#065F46] px-1 text-[10px] font-semibold text-white tabular-nums">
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
        'sticky top-0 z-40 h-[var(--header-height)] border-b border-[#E7E5E0] bg-[#FAF9F6]/90 backdrop-blur-md',
        hideHeaderOnMobileChat && 'hidden md:block'
      )}
    >
      {children}
    </header>
  );
}

const headerLocationParsers = {
  q: parseAsString.withDefault(''),
  district: parseAsString.withDefault(''),
  landmark: parseAsString.withDefault(''),
  origin: parseAsString.withDefault(''),
  radius: parseAsString.withDefault(''),
  cluster: parseAsString.withDefault(''),
  sort: parseAsString.withDefault('newest'),
  cursor: parseAsString.withDefault(''),
};

export function HeaderLocationAndSearch(): React.JSX.Element {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [urlState, setUrlState] = useQueryStates(headerLocationParsers, {
    shallow: false,
    history: 'push',
  });

  const urlQuery = urlState.q || searchParams.get('q') || '';
  const urlDistrict = ((urlState.district || searchParams.get('district')) ||
    null) as HanoiDistrict | null;
  const urlLandmark =
    urlState.landmark ||
    urlState.origin ||
    searchParams.get('landmark') ||
    searchParams.get('origin') ||
    null;
  const urlRadius = urlState.radius || searchParams.get('radius') || null;
  const urlCluster = urlState.cluster || searchParams.get('cluster') || null;

  const derivedLandmarkDistrict = getLandmarkDistrictBySlug(urlLandmark);
  const effectiveDistrict = urlDistrict ?? derivedLandmarkDistrict;

  const activeCluster = urlCluster
    ? getCampusClusterBySlug(urlCluster)
    : effectiveDistrict
      ? getCampusClusterByDistrict(effectiveDistrict)
      : HANOI_CAMPUS_CLUSTERS[0]!;

  const [query, setQuery] = useState(urlQuery);
  const [quickHits, setQuickHits] = useState<QuickSearchHit[]>([]);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [isSearching, setIsSearching] = useState(false);
  const searchBoxRef = useRef<HTMLDivElement | null>(null);

  const [areaOpen, setAreaOpen] = useState(false);
  const [schoolFilter, setSchoolFilter] = useState('');
  const areaPopoverRef = useRef<HTMLDivElement | null>(null);
  const schoolSearchInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setQuery(urlQuery);
  }, [urlQuery]);

  useEffect(() => {
    if (areaOpen) {
      const frame = window.requestAnimationFrame(() => {
        schoolSearchInputRef.current?.focus();
      });
      return () => window.cancelAnimationFrame(frame);
    }
    setSchoolFilter('');
    return undefined;
  }, [areaOpen]);

  useEffect(() => {
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (searchBoxRef.current && !searchBoxRef.current.contains(target)) {
        setDropdownOpen(false);
      }
      if (areaPopoverRef.current && !areaPopoverRef.current.contains(target)) {
        setAreaOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setDropdownOpen(false);
        setAreaOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  const filteredClusters = useMemo(() => {
    const raw = schoolFilter.trim();
    if (!raw) return HANOI_CAMPUS_CLUSTERS;

    const asciiQuery = stripVietnameseAccents(raw)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
    const expandedQuery = normalizeVietnameseSearch(raw);
    const tokens = Array.from(
      new Set(asciiQuery.split(/\s+/).filter(Boolean))
    );
    const expandedTokens = Array.from(
      new Set(expandedQuery.split(/\s+/).filter(Boolean))
    );

    return HANOI_CAMPUS_CLUSTERS.filter((cluster) => {
      const haystack = stripVietnameseAccents(
        `${cluster.shortLabel} ${cluster.label} ${cluster.schoolsSummary} ${CLUSTER_SEARCH_KEYWORDS[cluster.slug] ?? ''}`
      ).toLowerCase();

      const matchesAscii =
        tokens.length > 0 && tokens.every((tok) => haystack.includes(tok));
      const matchesExpanded =
        expandedTokens.length > 0 &&
        expandedTokens.every((tok) => haystack.includes(tok));

      return matchesAscii || matchesExpanded;
    });
  }, [schoolFilter]);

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
    const trimmed = query.trim();
    if (pathname === '/search') {
      void setUrlState({
        q: trimmed,
        cluster: '',
        origin: '',
        cursor: '',
      });
      return;
    }
    const qs = new URLSearchParams();
    if (trimmed) qs.set('q', trimmed);
    if (urlLandmark && !urlDistrict) {
      qs.set('landmark', urlLandmark);
      if (urlRadius) qs.set('radius', urlRadius);
    } else if (activeCluster.district) {
      qs.set('district', activeCluster.district);
    }
    const target = qs.toString() ? `/search?${qs.toString()}` : '/search';
    router.push(target);
  };

  const handleSelectCluster = (slug: string) => {
    setAreaOpen(false);
    const chosen = getCampusClusterBySlug(slug);
    if (pathname === '/') {
      const qs = new URLSearchParams();
      if (chosen.slug !== 'all') qs.set('cluster', chosen.slug);
      const currentFilter = searchParams.get('filter');
      if (currentFilter) qs.set('filter', currentFilter);
      router.push(qs.toString() ? `/?${qs.toString()}` : '/');
      return;
    }
    if (pathname === '/search') {
      // Chọn district từ Header trên /search -> đồng bộ tức thì 0ms qua nuqs & xóa landmark + radius
      void setUrlState({
        district: chosen.district ?? '',
        landmark: '',
        origin: '',
        radius: '',
        cluster: '',
        cursor: '',
        sort: urlState.sort === 'nearest' ? 'newest' : urlState.sort,
        q: query.trim(),
      });
      return;
    }
    const qs = new URLSearchParams(searchParams.toString());
    qs.delete('cursor');
    qs.delete('cluster');
    // Chọn district từ Header -> tự động xóa landmark & radius (Single Source of Truth)
    qs.delete('landmark');
    qs.delete('origin');
    qs.delete('radius');
    if (qs.get('sort') === 'nearest') {
      qs.delete('sort');
    }
    if (query.trim()) qs.set('q', query.trim());
    else qs.delete('q');
    if (chosen.district) qs.set('district', chosen.district);
    else qs.delete('district');
    router.push(qs.toString() ? `/search?${qs.toString()}` : '/search');
  };

  return (
    <>
      <div ref={areaPopoverRef} className="relative hidden shrink-0 md:block">
        <button
          type="button"
          aria-label="Chọn khu vực Hà Nội"
          aria-expanded={areaOpen}
          aria-haspopup="listbox"
          onClick={() => {
            setAreaOpen((prev) => !prev);
            setDropdownOpen(false);
          }}
          className={cn(
            'inline-flex h-10 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border bg-white px-3 text-xs font-medium text-[#1C1917] shadow-[0_1px_2px_rgba(28,25,23,0.04)] transition-colors',
            areaOpen
              ? 'border-[#065F46] ring-2 ring-[#065F46]/15'
              : 'border-[#E7E5E0] hover:border-[#D6D3CD] hover:shadow-sm'
          )}
        >
          <MapPin
            className="h-3.5 w-3.5 shrink-0 text-[#065F46]"
            strokeWidth={1.85}
          />
          <span className="max-w-[148px] truncate">
            {activeCluster.shortLabel}
          </span>
          <ChevronDown
            className={cn(
              'h-3.5 w-3.5 shrink-0 text-[#78716C] transition-transform duration-150',
              areaOpen && 'rotate-180 text-[#065F46]'
            )}
            strokeWidth={1.75}
          />
        </button>

        {areaOpen ? (
          <div
            role="dialog"
            aria-label="Chọn khu vực và cụm trường Hà Nội"
            className="absolute left-0 top-[calc(100%+8px)] z-50 w-80 overflow-hidden rounded-2xl border border-[#E7E5E0] bg-white shadow-[0_8px_24px_rgba(28,25,23,0.08)]"
          >
            <div className="border-b border-[#E7E5E0] bg-[#FAF9F6]/80 p-3">
              <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-[#78716C]">
                Khu vực &amp; cụm trường Hà Nội
              </p>
              <div className="relative flex items-center">
                <Search
                  className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-[#78716C]"
                  strokeWidth={1.75}
                />
                <input
                  ref={schoolSearchInputRef}
                  type="text"
                  value={schoolFilter}
                  onChange={(e) => setSchoolFilter(e.target.value)}
                  placeholder="Tìm nhanh quận, tên trường (BK, FPT, FTU...)"
                  aria-label="Tìm nhanh tên trường hoặc quận tại Hà Nội"
                  className="h-9 w-full rounded-lg border border-[#E7E5E0] bg-white pl-8 pr-7 text-xs text-[#1C1917] placeholder:text-[#78716C] transition-colors focus:border-[#065F46] focus:outline-none focus:ring-2 focus:ring-[#065F46]/15"
                />
                {schoolFilter ? (
                  <button
                    type="button"
                    onClick={() => setSchoolFilter('')}
                    aria-label="Xóa từ khóa tìm trường"
                    className="absolute right-1.5 inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-md text-[#78716C] hover:bg-[#F5F3EE] hover:text-[#1C1917]"
                  >
                    <X className="h-3 w-3" strokeWidth={1.85} />
                  </button>
                ) : null}
              </div>
            </div>

            <div
              role="listbox"
              aria-label="Danh sách khu vực Hà Nội"
              className="max-h-72 overflow-y-auto p-1.5"
            >
              {filteredClusters.length > 0 ? (
                filteredClusters.map((cluster) => {
                  const selected = cluster.slug === activeCluster.slug;
                  return (
                    <button
                      key={cluster.slug}
                      type="button"
                      role="option"
                      aria-selected={selected}
                      onClick={() => handleSelectCluster(cluster.slug)}
                      className={cn(
                        'flex w-full cursor-pointer items-start justify-between gap-2.5 rounded-xl border px-3 py-2.5 text-left transition-colors',
                        selected
                          ? 'border-[#A7F3D0] bg-[#ECFDF5] text-[#065F46]'
                          : 'border-transparent text-[#1C1917] hover:bg-[#FAF9F6]'
                      )}
                    >
                      <span className="min-w-0 flex-1 space-y-0.5">
                        <span className="block text-xs font-semibold leading-snug">
                          {cluster.shortLabel}
                        </span>
                        <span
                          className={cn(
                            'block text-[11px] leading-snug',
                            selected ? 'text-[#065F46]/80' : 'text-[#57534E]'
                          )}
                        >
                          {cluster.schoolsSummary}
                        </span>
                      </span>
                      {selected ? (
                        <Check
                          className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#065F46]"
                          strokeWidth={2}
                        />
                      ) : null}
                    </button>
                  );
                })
              ) : (
                <div className="px-3 py-5 text-center">
                  <p className="text-xs font-medium text-[#57534E]">
                    Không thấy cụm trường khớp &ldquo;{schoolFilter.trim()}&rdquo;
                  </p>
                  <button
                    type="button"
                    onClick={() => handleSelectCluster('all')}
                    className="mt-2 inline-flex cursor-pointer items-center rounded-lg px-2.5 py-1 text-xs font-medium text-[#065F46] hover:bg-[#ECFDF5]"
                  >
                    Xem toàn Hà Nội
                  </button>
                </div>
              )}
            </div>
          </div>
        ) : null}
      </div>

      <div ref={searchBoxRef} className="relative min-w-0 flex-1">
        <form
          onSubmit={handleSubmitSearch}
          className="relative flex items-center"
        >
          <Search
            className="pointer-events-none absolute left-3 h-4 w-4 text-[#78716C]"
            strokeWidth={1.75}
          />
          <input
            type="search"
            value={query}
            onFocus={() => {
              setDropdownOpen(true);
              setAreaOpen(false);
            }}
            onChange={(e) => {
              setQuery(e.target.value);
              setDropdownOpen(true);
            }}
            placeholder={HEADER_SEARCH_PLACEHOLDER}
            aria-label="Tìm kiếm tin đăng trên CamPass"
            className="h-10 w-full rounded-lg border border-[#E7E5E0] bg-white pl-9 pr-8 text-sm text-[#1C1917] shadow-[0_1px_2px_rgba(28,25,23,0.04)] placeholder:text-[#78716C] transition-colors hover:border-[#D6D3CD] focus:border-[#065F46] focus:outline-none focus:ring-2 focus:ring-[#065F46]/15"
          />
          {query ? (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                setQuickHits([]);
              }}
              aria-label="Xóa từ khóa"
              className="absolute right-2 inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-md text-[#78716C] hover:bg-[#F5F3EE] hover:text-[#1C1917]"
            >
              <X className="h-3.5 w-3.5" strokeWidth={1.85} />
            </button>
          ) : null}
        </form>

        {dropdownOpen && query.trim().length >= 2 ? (
          <div className="absolute inset-x-0 top-[calc(100%+6px)] z-50 overflow-hidden rounded-xl border border-[#E7E5E0] bg-white shadow-[0_8px_24px_rgba(28,25,23,0.08)]">
            {isSearching ? (
              <p className="px-3.5 py-3 text-xs text-[#78716C]">
                Đang tìm kiếm...
              </p>
            ) : quickHits.length > 0 ? (
              <div className="divide-y divide-[#E7E5E0]/70">
                {quickHits.map((hit) => {
                  const cleanTitle = stripGiveawayTitlePrefix(hit.title);
                  return (
                    <Link
                      key={hit.id}
                      href={`/items/${hit.slug}`}
                      onClick={() => setDropdownOpen(false)}
                      className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs transition-colors hover:bg-[#FAF9F6]"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-medium text-[#1C1917]">
                          {cleanTitle}
                        </p>
                        <p className="mt-0.5 truncate text-[11px] text-[#57534E]">
                          {formatLandmarkCardShortName(hit.landmarkShortName)}
                          {hit.courseCode ? ` • ${hit.courseCode}` : ''}
                        </p>
                      </div>
                      {hit.isGiveaway || hit.priceVnd <= 0 ? (
                        <span className="shrink-0 rounded-full border border-[#A7F3D0] bg-[#ECFDF5] px-2.5 py-0.5 text-[11px] font-semibold text-[#065F46] tabular-nums">
                          0đ • Tặng
                        </span>
                      ) : (
                        <span className="shrink-0 font-semibold text-[#065F46] tabular-nums">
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
                  className="block bg-[#FAF9F6] px-3.5 py-2.5 text-center text-xs font-medium text-[#065F46] transition-colors hover:bg-[#ECFDF5]"
                >
                  Xem toàn bộ kết quả cho &ldquo;{query.trim()}&rdquo;
                </Link>
              </div>
            ) : (
              <div className="flex items-center justify-between gap-2 px-3.5 py-3 text-xs text-[#57534E]">
                <span>
                  Không thấy gợi ý nhanh cho &ldquo;{query.trim()}&rdquo;.
                </span>
                <Link
                  href={`/search?q=${encodeURIComponent(query.trim())}`}
                  onClick={() => setDropdownOpen(false)}
                  className="shrink-0 font-medium text-[#065F46] hover:underline"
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
      {/* Vùng trái: Danh mục đồ cuộn ngang mượt kèm fade mask & mũi tên cuộn */}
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

      {/* Vạch ngăn cách dọc */}
      <span
        aria-hidden="true"
        className="h-5 w-px shrink-0 bg-[#E7E5E0]"
      />

      {/* Vùng phải: 4 tính năng đặc thù cố định shrink-0 */}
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
