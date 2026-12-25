'use client';

import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Search, X } from 'lucide-react';
import {
  formatLandmarkCardShortName,
  type CampusClusterConfig,
} from '@/lib/constants/locations';
import {
  cn,
  formatReferencePriceVnd,
  stripGiveawayTitlePrefix,
} from '@/lib/utils';

export const HEADER_SEARCH_PLACEHOLDER =
  'Tìm giáo trình, mã môn, đồ trọ...';

interface QuickSearchHit {
  id: string;
  slug: string;
  title: string;
  priceVnd: number;
  isGiveaway: boolean;
  landmarkShortName: string;
  courseCode: string | null;
}

/**
 * Ô tìm kiếm nhanh chuẩn WAI-ARIA Combobox (`role="combobox"`, `aria-expanded`,
 * `aria-controls`, `aria-autocomplete="list"`, `aria-activedescendant`, `role="listbox"`, `role="option"`).
 * Hỗ trợ đầy đủ điều hướng bàn phím `ArrowDown`, `ArrowUp`, `Enter`, `Escape`.
 */
export function HeaderQuickSearchCombobox({
  query,
  onQueryChange,
  activeCluster,
  onSubmitSearch,
  onFocusBox,
}: {
  query: string;
  onQueryChange: (next: string) => void;
  activeCluster: CampusClusterConfig;
  onSubmitSearch: (event: React.FormEvent<HTMLFormElement>) => void;
  onFocusBox?: () => void;
}): React.JSX.Element {
  const router = useRouter();
  const listboxId = useId();
  const searchBoxRef = useRef<HTMLDivElement | null>(null);
  const [quickHits, setQuickHits] = useState<QuickSearchHit[]>([]);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [isSearching, setIsSearching] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);

  const trimmedQuery = query.trim();
  const isPopupVisible = dropdownOpen && trimmedQuery.length >= 2;

  const viewAllHref = useMemo(
    () =>
      `/search?q=${encodeURIComponent(trimmedQuery)}${
        activeCluster.district ? `&district=${activeCluster.district}` : ''
      }`,
    [trimmedQuery, activeCluster.district]
  );

  // Danh sách các mục có thể điều hướng phím (hits + mục cuối "Xem toàn bộ kết quả")
  const navigableHrefs = useMemo(() => {
    if (isSearching || quickHits.length === 0) return [] as string[];
    return [...quickHits.map((hit) => `/items/${hit.slug}`), viewAllHref];
  }, [isSearching, quickHits, viewAllHref]);

  const getOptionId = (index: number) => `${listboxId}-opt-${index}`;
  const activeDescendantId =
    isPopupVisible && activeIndex >= 0 && activeIndex < navigableHrefs.length
      ? getOptionId(activeIndex)
      : undefined;

  useEffect(() => {
    setActiveIndex(-1);
  }, [quickHits, trimmedQuery]);

  useEffect(() => {
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (searchBoxRef.current && !searchBoxRef.current.contains(target)) {
        setDropdownOpen(false);
        setActiveIndex(-1);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, []);

  useEffect(() => {
    if (!dropdownOpen || trimmedQuery.length < 2) {
      setQuickHits([]);
      setIsSearching(false);
      return;
    }

    const controller = new AbortController();
    setIsSearching(true);
    const timer = window.setTimeout(async () => {
      try {
        const qs = new URLSearchParams({ q: trimmedQuery });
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
  }, [trimmedQuery, dropdownOpen, activeCluster.slug]);

  const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Escape') {
      setDropdownOpen(false);
      setActiveIndex(-1);
      return;
    }

    if (event.key === 'ArrowDown') {
      if (!isPopupVisible && trimmedQuery.length >= 2) {
        setDropdownOpen(true);
      }
      if (navigableHrefs.length > 0) {
        event.preventDefault();
        setActiveIndex((prev) => (prev + 1) % navigableHrefs.length);
      }
      return;
    }

    if (event.key === 'ArrowUp') {
      if (navigableHrefs.length > 0) {
        event.preventDefault();
        setActiveIndex((prev) =>
          prev <= 0 ? navigableHrefs.length - 1 : prev - 1
        );
      }
      return;
    }

    if (
      event.key === 'Enter' &&
      isPopupVisible &&
      activeIndex >= 0 &&
      navigableHrefs[activeIndex]
    ) {
      event.preventDefault();
      const targetHref = navigableHrefs[activeIndex]!;
      setDropdownOpen(false);
      setActiveIndex(-1);
      router.push(targetHref);
    }
  };

  return (
    <div ref={searchBoxRef} className="relative min-w-0 flex-1">
      <form
        onSubmit={(event) => {
          setDropdownOpen(false);
          setActiveIndex(-1);
          onSubmitSearch(event);
        }}
        className="relative flex items-center"
      >
        <Search
          className="pointer-events-none absolute left-3 h-4 w-4 text-[#78716C]"
          strokeWidth={1.75}
        />
        <input
          type="search"
          role="combobox"
          aria-expanded={isPopupVisible}
          aria-controls={listboxId}
          aria-autocomplete="list"
          aria-activedescendant={activeDescendantId}
          aria-label="Tìm kiếm tin đăng trên CamPass"
          value={query}
          onFocus={() => {
            setDropdownOpen(true);
            onFocusBox?.();
          }}
          onChange={(e) => {
            onQueryChange(e.target.value);
            setDropdownOpen(true);
          }}
          onKeyDown={handleKeyDown}
          placeholder={HEADER_SEARCH_PLACEHOLDER}
          className="h-11 sm:h-10 w-full rounded-lg border border-[#E7E5E0] bg-white pl-9 pr-8 text-base sm:text-sm text-[#1C1917] shadow-[0_1px_2px_rgba(28,25,23,0.04)] placeholder:text-[#78716C] transition-colors hover:border-[#D6D3CD] focus:border-[#065F46] focus:outline-none focus:ring-2 focus:ring-[#065F46]/15"
        />
        {query ? (
          <button
            type="button"
            onClick={() => {
              onQueryChange('');
              setQuickHits([]);
              setActiveIndex(-1);
            }}
            aria-label="Xóa từ khóa"
            className="absolute right-2 inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-md text-[#78716C] hover:bg-[#F5F3EE] hover:text-[#1C1917]"
          >
            <X className="h-3.5 w-3.5" strokeWidth={1.85} />
          </button>
        ) : null}
      </form>

      {isPopupVisible ? (
        <div
          id={listboxId}
          role="listbox"
          aria-label="Gợi ý tìm kiếm nhanh"
          className="absolute inset-x-0 top-[calc(100%+6px)] z-50 overflow-hidden rounded-xl border border-[#E7E5E0] bg-white shadow-[0_8px_24px_rgba(28,25,23,0.08)]"
        >
          {isSearching ? (
            <p className="px-3.5 py-3 text-xs text-[#78716C]">
              Đang tìm kiếm...
            </p>
          ) : quickHits.length > 0 ? (
            <div className="divide-y divide-[#E7E5E0]/70">
              {quickHits.map((hit, idx) => {
                const cleanTitle = stripGiveawayTitlePrefix(hit.title);
                const selected = activeIndex === idx;
                return (
                  <Link
                    key={hit.id}
                    id={getOptionId(idx)}
                    role="option"
                    aria-selected={selected}
                    href={`/items/${hit.slug}`}
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={() => setDropdownOpen(false)}
                    className={cn(
                      'flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs transition-colors',
                      selected ? 'bg-[#ECFDF5]' : 'hover:bg-[#FAF9F6]'
                    )}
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
                id={getOptionId(quickHits.length)}
                role="option"
                aria-selected={activeIndex === quickHits.length}
                href={viewAllHref}
                onMouseEnter={() => setActiveIndex(quickHits.length)}
                onClick={() => setDropdownOpen(false)}
                className={cn(
                  'block px-3.5 py-2.5 text-center text-xs font-medium text-[#065F46] transition-colors',
                  activeIndex === quickHits.length
                    ? 'bg-[#ECFDF5]'
                    : 'bg-[#FAF9F6] hover:bg-[#ECFDF5]'
                )}
              >
                Xem toàn bộ kết quả cho &ldquo;{trimmedQuery}&rdquo;
              </Link>
            </div>
          ) : (
            <div className="flex items-center justify-between gap-2 px-3.5 py-3 text-xs text-[#57534E]">
              <span>
                Không thấy gợi ý nhanh cho &ldquo;{trimmedQuery}&rdquo;.
              </span>
              <Link
                href={`/search?q=${encodeURIComponent(trimmedQuery)}`}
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
  );
}
