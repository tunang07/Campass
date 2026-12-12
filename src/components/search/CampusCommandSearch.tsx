'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { Command } from 'cmdk';
import {
  ArrowRight,
  BookOpen,
  Clock,
  Flame,
  Gift,
  Hash,
  PackageOpen,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import {
  getCampusClusterBySlug,
  type CampusClusterSlug,
} from '@/lib/constants/clusters';
import { HANOI_CATEGORIES_SEED } from '@/lib/constants/hanoi';
import { formatReferencePriceVnd, stripVietnameseDiacritics } from '@/lib/utils';
import { CategorySquircleIcon } from '@/components/shared/CategoryIcon';
import { useCamPassStore } from '@/components/shared/CamPassInteractiveContext';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog';
import { useIsDesktop } from '@/components/ui/responsive-sheet';

const RECENT_STORAGE_KEY = 'campass:recent-searches:v1';
const COURSE_CODES = [
  { code: 'MI1111', label: 'Giải tích 1 (Bách Khoa)' },
  { code: 'IT3011', label: 'Cấu trúc dữ liệu & Giải thuật' },
  { code: 'INE1050', label: 'Kinh tế Vi mô (ĐHQGHN)' },
  { code: 'LAW201', label: 'Luật Dân sự (ĐH Luật)' },
];

function loadRecentSearches(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(RECENT_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
      .slice(0, 6);
  } catch {
    return [];
  }
}

function saveRecentSearch(term: string): string[] {
  const clean = term.trim();
  if (!clean) return loadRecentSearches();
  const prev = loadRecentSearches().filter(
    (item) => item.toLowerCase() !== clean.toLowerCase()
  );
  const next = [clean, ...prev].slice(0, 6);
  try {
    window.localStorage.setItem(RECENT_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors
  }
  return next;
}

export function CampusCommandSearch({
  open,
  onOpenChange,
  activeClusterSlug,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  activeClusterSlug: CampusClusterSlug;
}): React.JSX.Element | null {
  const router = useRouter();
  const pathname = usePathname();
  const isDesktop = useIsDesktop();
  const {
    allListings,
    allBundles,
    filter,
    setFilterPatch,
    openListingDetail,
    openBundleDetail,
  } = useCamPassStore();

  const [query, setQuery] = useState(filter.query);
  const [recent, setRecent] = useState<string[]>([]);

  const cluster = getCampusClusterBySlug(activeClusterSlug);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        onOpenChange(!open);
      } else if (e.key === 'Escape' && open) {
        onOpenChange(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onOpenChange]);

  useEffect(() => {
    if (open) {
      setRecent(loadRecentSearches());
      setQuery(filter.query);
    }
  }, [open, filter.query]);

  // 0ms instant client matching against Single Source of Truth listings
  const liveHits = useMemo(() => {
    const trimmed = stripVietnameseDiacritics(query).toLowerCase().trim();
    if (trimmed.length < 1) return [];
    const tokens = trimmed.split(/\s+/).filter(Boolean);
    return allListings
      .filter((it) => {
        const hay = stripVietnameseDiacritics(
          `${it.title} ${it.description} ${it.landmarkShortName} ${it.academicMeta?.courseCode ?? ''}`
        ).toLowerCase();
        return tokens.every((tk) => hay.includes(tk));
      })
      .slice(0, 6);
  }, [allListings, query]);

  const applySearchQuery = useCallback(
    (term: string) => {
      const clean = term.trim();
      if (clean) {
        setRecent(saveRecentSearch(clean));
      }
      setFilterPatch({ query: clean });
      onOpenChange(false);
      if (pathname !== '/') {
        router.push(clean ? `/?q=${encodeURIComponent(clean)}` : '/');
      }
    },
    [onOpenChange, pathname, router, setFilterPatch]
  );

  const applyCategoryJump = useCallback(
    (catSlug: string) => {
      setFilterPatch({ category: catSlug, onlyFree: false });
      onOpenChange(false);
      if (pathname !== '/') {
        router.push(`/?cat=${catSlug}`);
      }
    },
    [onOpenChange, pathname, router, setFilterPatch]
  );

  const clearRecent = () => {
    try {
      window.localStorage.removeItem(RECENT_STORAGE_KEY);
    } catch {
      // Ignore
    }
    setRecent([]);
  };

  const commandBody = (
    <Command
      shouldFilter={false}
      className="flex h-full w-full flex-col overflow-hidden bg-white"
    >
      <div className="flex items-center gap-2 border-b border-slate-200/80 px-3.5 py-2.5">
        <Search className="h-4 w-4 shrink-0 text-[#059669]" />
        <Command.Input
          autoFocus
          value={query}
          onValueChange={(val) => {
            setQuery(val);
            if (pathname === '/') {
              setFilterPatch({ query: val });
            }
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && query.trim().length > 0) {
              e.preventDefault();
              applySearchQuery(query);
            }
          }}
          placeholder={`Tìm giáo trình, mã môn MI1111, quạt cây tại ${cluster.shortLabel}...`}
          className="h-10 w-full bg-transparent text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none"
        />
        {query ? (
          <button
            type="button"
            onClick={() => {
              setQuery('');
              setFilterPatch({ query: '' });
            }}
            aria-label="Xóa từ khóa"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        ) : null}
        {!isDesktop ? (
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="inline-flex min-h-9 items-center rounded-lg px-2.5 text-xs font-semibold text-slate-600 hover:bg-slate-100 cursor-pointer"
          >
            Đóng
          </button>
        ) : null}
      </div>

      <Command.List className="max-h-[75dvh] flex-1 overflow-y-auto p-2 sm:max-h-[440px]">
        {query.trim().length > 0 ? (
          <Command.Group
            heading="Lọc ngay trên bảng tin"
            className="px-1 py-1 text-[11px] font-semibold text-slate-500"
          >
            <Command.Item
              value={`search-submit-${query}`}
              onSelect={() => applySearchQuery(query)}
              className="flex min-h-11 cursor-pointer items-center justify-between rounded-xl px-3 py-2 text-sm font-semibold text-slate-900 aria-selected:bg-[#ECFDF5] aria-selected:text-[#047857]"
            >
              <span className="flex items-center gap-2.5 truncate">
                <Search className="h-4 w-4 shrink-0 text-[#059669]" />
                <span className="truncate">
                  Áp dụng lọc &ldquo;{query.trim()}&rdquo; ({liveHits.length} món khớp)
                </span>
              </span>
              <ArrowRight className="h-4 w-4 shrink-0 text-slate-400" />
            </Command.Item>
          </Command.Group>
        ) : null}

        {liveHits.length > 0 ? (
          <Command.Group
            heading="Tin đăng khớp tức thì"
            className="px-1 py-1 text-[11px] font-semibold text-slate-500"
          >
            {liveHits.map((item) => (
              <Command.Item
                key={item.id}
                value={item.id}
                onSelect={() => {
                  onOpenChange(false);
                  openListingDetail(item.id);
                }}
                className="flex min-h-12 cursor-pointer items-center justify-between gap-3 rounded-xl px-3 py-2 text-xs aria-selected:bg-slate-100"
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold text-slate-900">
                    {item.title}
                  </p>
                  <p className="mt-0.5 truncate text-[11px] text-slate-500">
                    {item.landmarkShortName}
                    {item.academicMeta?.courseCode
                      ? ` • #${item.academicMeta.courseCode}`
                      : ''}
                  </p>
                </div>
                <span className="shrink-0 font-bold text-[#059669] tabular-nums">
                  {formatReferencePriceVnd(item.priceVnd, item.isGiveaway)}
                </span>
              </Command.Item>
            ))}
          </Command.Group>
        ) : null}

        {recent.length > 0 && query.trim().length === 0 ? (
          <div className="px-1 py-1">
            <div className="flex items-center justify-between px-2 py-1">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                Tìm gần đây
              </span>
              <button
                type="button"
                onClick={clearRecent}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-400 hover:text-rose-600 cursor-pointer"
              >
                <Trash2 className="h-3 w-3" />
                Xóa
              </button>
            </div>
            <div className="flex flex-wrap gap-1.5 px-2 py-1">
              {recent.map((term) => (
                <button
                  key={term}
                  type="button"
                  onClick={() => applySearchQuery(term)}
                  className="inline-flex min-h-9 items-center gap-1.5 rounded-full bg-[#EEF2F6] px-3 py-1 text-xs font-medium text-slate-700 hover:bg-slate-200 cursor-pointer"
                >
                  <Clock className="h-3 w-3 text-slate-500" />
                  {term}
                </button>
              ))}
            </div>
          </div>
        ) : null}

        <div className="px-1 py-1">
          <p className="flex items-center gap-1.5 px-2 py-1 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            <Flame className="h-3.5 w-3.5 text-[#EA580C]" />
            Đang tìm nhiều tại {cluster.shortLabel}
          </p>
          <div className="flex flex-wrap gap-1.5 px-2 py-1">
            {cluster.hotKeywords.map((kw) => (
              <button
                key={kw}
                type="button"
                onClick={() => {
                  if (kw === 'Tặng 0đ') {
                    setFilterPatch({ onlyFree: true, category: '' });
                    onOpenChange(false);
                    if (pathname !== '/') router.push('/?free=1');
                  } else {
                    applySearchQuery(kw);
                  }
                }}
                className="inline-flex min-h-9 items-center rounded-full border border-slate-200/80 bg-white px-3 py-1 text-xs font-semibold text-slate-700 transition-colors hover:border-[#059669] hover:bg-[#ECFDF5] hover:text-[#047857] cursor-pointer"
              >
                {kw}
              </button>
            ))}
          </div>
        </div>

        <Command.Group
          heading="Tìm theo mã học phần"
          className="px-1 py-1 text-[11px] font-semibold text-slate-500"
        >
          <div className="grid grid-cols-2 gap-1.5 px-1 pt-1">
            {COURSE_CODES.map((c) => (
              <Command.Item
                key={c.code}
                value={c.code}
                onSelect={() => applySearchQuery(c.code)}
                className="flex min-h-10 cursor-pointer items-center gap-2 rounded-xl border border-slate-200/70 bg-[#F6F8FA] px-2.5 py-1.5 text-xs aria-selected:border-[#4F46E5] aria-selected:bg-[#EEF2FF]"
              >
                <Hash className="h-3.5 w-3.5 shrink-0 text-[#4F46E5]" />
                <div className="min-w-0">
                  <span className="font-bold text-slate-900">{c.code}</span>
                  <p className="truncate text-[11px] text-slate-500">{c.label}</p>
                </div>
              </Command.Item>
            ))}
          </div>
        </Command.Group>

        <Command.Group
          heading="Nhảy nhanh tới chuyên mục"
          className="px-1 py-1 text-[11px] font-semibold text-slate-500"
        >
          {allBundles[0] ? (
            <Command.Item
              value="shortcut-bundles"
              onSelect={() => {
                onOpenChange(false);
                openBundleDetail(allBundles[0]!.id);
              }}
              className="flex min-h-11 cursor-pointer items-center justify-between rounded-xl px-3 py-2 text-xs font-semibold text-slate-900 aria-selected:bg-orange-50"
            >
              <span className="flex items-center gap-2.5">
                <span className="flex h-8 w-8 items-center justify-center rounded-[10px] bg-orange-100 text-[#EA580C]">
                  <PackageOpen className="h-4 w-4" />
                </span>
                <span>Combo Chuyển Trọ đang đếm ngược ({allBundles.length})</span>
              </span>
              <ArrowRight className="h-4 w-4 text-slate-400" />
            </Command.Item>
          ) : null}

          <Command.Item
            value="shortcut-giveaway"
            onSelect={() => {
              setFilterPatch({ onlyFree: true, category: '' });
              onOpenChange(false);
              if (pathname !== '/') router.push('/?free=1');
            }}
            className="flex min-h-11 cursor-pointer items-center justify-between rounded-xl px-3 py-2 text-xs font-semibold text-slate-900 aria-selected:bg-amber-50"
          >
            <span className="flex items-center gap-2.5">
              <span className="flex h-8 w-8 items-center justify-center rounded-[10px] bg-[#FEF3C7] text-[#B45309]">
                <Gift className="h-4 w-4" />
              </span>
              <span>Trạm Tặng đồ 0đ cho khóa dưới</span>
            </span>
            <ArrowRight className="h-4 w-4 text-slate-400" />
          </Command.Item>

          {HANOI_CATEGORIES_SEED.slice(0, 6).map((cat) => (
            <Command.Item
              key={cat.slug}
              value={`cat-${cat.slug}`}
              onSelect={() => applyCategoryJump(cat.slug)}
              className="flex min-h-11 cursor-pointer items-center justify-between rounded-xl px-3 py-2 text-xs font-medium text-slate-800 aria-selected:bg-slate-100"
            >
              <span className="flex items-center gap-2.5 truncate">
                <CategorySquircleIcon
                  slug={cat.slug}
                  iconName={cat.iconName}
                  size="sm"
                />
                <span className="truncate">{cat.name}</span>
              </span>
              <BookOpen className="h-3.5 w-3.5 shrink-0 text-slate-400" />
            </Command.Item>
          ))}
        </Command.Group>
      </Command.List>
    </Command>
  );

  if (!open) {
    return null;
  }

  if (!isDesktop) {
    return (
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Tìm kiếm thông minh CamPass"
        className="fixed inset-0 z-50 flex flex-col bg-white"
      >
        {commandBody}
      </div>
    );
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent hideCloseButton className="max-w-2xl overflow-hidden p-0">
        <DialogTitle className="sr-only">Tìm kiếm thông minh CamPass</DialogTitle>
        <DialogDescription className="sr-only">
          Tìm kiếm giáo trình, mã môn, đồ chuyển trọ hoặc danh mục tại Hà Nội
        </DialogDescription>
        {commandBody}
      </DialogContent>
    </Dialog>
  );
}
