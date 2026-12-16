'use client';

import React, { useEffect, useId, useMemo, useState } from 'react';
import { parseAsString, useQueryStates } from 'nuqs';
import { Drawer as DrawerPrimitive } from 'vaul';
import {
  Check,
  ChevronDown,
  MapPin,
  RotateCcw,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import {
  QUICK_RADIUS_ANCHOR_SLUGS,
  QUICK_RADIUS_KM_OPTIONS,
  getQuickRadiusAnchorBySlug,
} from '@/lib/constants/academics';
import {
  CATEGORY_BY_SLUG,
  getCategoryLabel,
} from '@/lib/constants/categories';
import {
  getLandmarkBySlug,
  getLandmarkDistrictBySlug,
} from '@/lib/constants/hanoi';
import {
  HANOI_DISTRICTS,
  HANOI_DISTRICT_LABELS,
  PRIORITY_HANOI_DISTRICTS,
  type HanoiDistrict,
} from '@/lib/constants/locations';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip';

export interface SearchCategoryFacet {
  slug: string;
  name: string;
}

export interface SearchFilterState {
  q: string;
  district: string;
  landmark: string;
  /** Legacy fallback param kept for backwards compatibility; always cleared on write */
  origin: string;
  radius: string;
  category: string;
  giveaway: string;
  minPrice: string;
  maxPrice: string;
  condition: string;
  exam: string;
  edu: string;
  sort: string;
  cursor: string;
}

const searchParsers = {
  q: parseAsString.withDefault(''),
  district: parseAsString.withDefault(''),
  landmark: parseAsString.withDefault(''),
  origin: parseAsString.withDefault(''),
  radius: parseAsString.withDefault(''),
  category: parseAsString.withDefault(''),
  giveaway: parseAsString.withDefault(''),
  minPrice: parseAsString.withDefault(''),
  maxPrice: parseAsString.withDefault(''),
  condition: parseAsString.withDefault(''),
  exam: parseAsString.withDefault(''),
  edu: parseAsString.withDefault(''),
  sort: parseAsString.withDefault('newest'),
  cursor: parseAsString.withDefault(''),
};

const CONDITION_OPTIONS = [
  { value: 'LIKE_NEW', label: 'Như mới 95%+' },
  { value: 'GOOD', label: 'Còn tốt' },
  { value: 'FAIR', label: 'Khá ổn' },
  { value: 'WELL_USED', label: 'Đã dùng nhiều' },
] as const;

const EXAM_TAGS = ['HSA', 'TSA', 'IELTS', 'THPTQG'] as const;

const SORT_OPTIONS = [
  { value: 'newest', label: 'Mới nhất' },
  { value: 'nearest', label: 'Gần nhất' },
  { value: 'price_asc', label: 'Giá thấp đến cao' },
  { value: 'price_desc', label: 'Giá cao đến thấp' },
] as const;

function resolveActiveLandmark(state: SearchFilterState): string {
  return state.landmark || state.origin;
}

function getLandmarkDisplayLabel(slug: string): string {
  return (
    getQuickRadiusAnchorBySlug(slug)?.label ??
    getLandmarkBySlug(slug)?.shortName ??
    slug
  );
}

function filterDefaultStudentCategories(
  categories: SearchCategoryFacet[]
): SearchCategoryFacet[] {
  return categories.filter((cat) => {
    const def = CATEGORY_BY_SLUG[cat.slug];
    return def ? def.showInStorefrontNav : cat.slug !== 'phuong-tien-dang-ky-18-plus';
  });
}

function countActiveFilters(state: SearchFilterState): number {
  let count = 0;
  if (state.district || resolveActiveLandmark(state)) count += 1;
  if (state.category) count += 1;
  if (state.giveaway === '1') count += 1;
  if (state.minPrice || state.maxPrice) count += 1;
  if (state.condition) count += 1;
  if (state.exam) count += 1;
  if (state.edu === '1') count += 1;
  return count;
}

function CustomRadioDot({ checked }: { checked: boolean }): React.JSX.Element {
  return (
    <span
      aria-hidden="true"
      className={cn(
        'flex h-4 w-4 shrink-0 items-center justify-center rounded-full border transition-colors',
        checked
          ? 'border-[#065F46] bg-[#065F46]'
          : 'border-[#D6D3CD] bg-white group-hover:border-[#A8A29E]'
      )}
    >
      {checked ? (
        <span className="h-1.5 w-1.5 rounded-full bg-white" />
      ) : null}
    </span>
  );
}

function CustomCheckboxBox({
  checked,
}: {
  checked: boolean;
}): React.JSX.Element {
  return (
    <span
      aria-hidden="true"
      className={cn(
        'flex h-4 w-4 shrink-0 items-center justify-center rounded-[5px] border transition-colors',
        checked
          ? 'border-[#065F46] bg-[#065F46] text-white'
          : 'border-[#D6D3CD] bg-white text-transparent group-hover:border-[#A8A29E]'
      )}
    >
      <Check className="h-3 w-3" strokeWidth={2.5} />
    </span>
  );
}

function FilterAccordionSection({
  title,
  defaultOpen = false,
  hasActiveValue = false,
  activeBadge,
  children,
}: {
  title: string;
  defaultOpen?: boolean;
  hasActiveValue?: boolean;
  activeBadge?: string;
  children: React.ReactNode;
}): React.JSX.Element {
  const [open, setOpen] = useState(defaultOpen || hasActiveValue);
  const contentId = useId();

  useEffect(() => {
    if (hasActiveValue) {
      setOpen(true);
    }
  }, [hasActiveValue]);

  return (
    <div className="border-t border-[#E7E5E0] pt-2.5">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={contentId}
        onClick={() => setOpen((prev) => !prev)}
        className="flex w-full cursor-pointer items-center justify-between gap-2 py-0.5 text-left transition-colors hover:text-[#065F46]"
      >
        <span className="flex min-w-0 items-center gap-1.5">
          <span className="text-xs font-semibold text-[#1C1917]">{title}</span>
          {hasActiveValue && !open ? (
            <span className="truncate rounded-full bg-[#ECFDF5] px-1.5 py-0.5 text-[10px] font-medium text-[#065F46]">
              {activeBadge ?? 'Đang lọc'}
            </span>
          ) : null}
        </span>
        <ChevronDown
          className={cn(
            'h-3.5 w-3.5 shrink-0 text-[#78716C] transition-transform duration-200',
            open && 'rotate-180 text-[#1C1917]'
          )}
          strokeWidth={1.85}
        />
      </button>

      {open ? (
        <div id={contentId} className="pt-1.5">
          {children}
        </div>
      ) : null}
    </div>
  );
}

/**
 * Dòng 1 bên phải: Số kết quả (`5 tin đăng`) + Dropdown Sắp xếp nằm gọn cùng hàng tiêu đề.
 */
export function SearchSortAndCountControl({
  resultCount,
}: {
  resultCount: number;
}): React.JSX.Element {
  const [state, setState] = useQueryStates(searchParsers, {
    shallow: false,
    history: 'push',
  });

  const activeLandmark = resolveActiveLandmark(state);
  const availableSorts = SORT_OPTIONS.filter(
    (opt) => opt.value !== 'nearest' || Boolean(activeLandmark)
  );
  const effectiveSort = availableSorts.some((o) => o.value === state.sort)
    ? state.sort
    : 'newest';

  return (
    <div className="flex shrink-0 items-center gap-3">
      <span className="text-xs font-medium text-[#57534E] tabular-nums">
        <strong className="font-semibold text-[#1C1917]">{resultCount}</strong>{' '}
        tin đăng
      </span>

      <div className="hidden items-center gap-1.5 sm:flex">
        <label
          htmlFor="desktop-search-sort"
          className="text-xs text-[#78716C]"
        >
          Sắp xếp:
        </label>
        <select
          id="desktop-search-sort"
          value={effectiveSort}
          onChange={(e) => void setState({ sort: e.target.value, cursor: '' })}
          className="h-8 cursor-pointer rounded-lg border border-[#E7E5E0] bg-white px-2.5 text-xs font-medium text-[#1C1917] shadow-[0_1px_2px_rgba(28,25,23,0.03)] transition-colors hover:border-[#D6D3CD] focus:border-[#065F46] focus:outline-none focus:ring-2 focus:ring-[#065F46]/15"
        >
          {availableSorts.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
      </div>
    </div>
  );
}

/**
 * Dòng 2: Thanh Quanh điểm mốc thanh mảnh (`rounded-xl py-2 px-3 bg-white border-[#E7E5E0]`).
 * - Nhóm nút bán kính `1km / 3km / 5km / 10km` mặc định làm mờ + tooltip khi chưa chọn điểm mốc (ẩn trên mobile),
 *   chỉ kích hoạt ngay khi người dùng chọn 1 cụm trường.
 * - Chọn 1 điểm mốc -> tự động bật bán kính mặc định `3km`, xóa `district` khỏi URL và đồng bộ highlight quận tương ứng.
 */
export function RadiusQuickFilterBar(): React.JSX.Element {
  const [state, setState] = useQueryStates(searchParsers, {
    shallow: false,
    history: 'push',
  });

  const activeLandmark = resolveActiveLandmark(state);
  const hasLandmark = Boolean(activeLandmark);
  const activeRadius = hasLandmark ? state.radius || '3' : '';

  const selectLandmark = (slug: string) => {
    if (activeLandmark === slug) {
      void setState({
        landmark: '',
        origin: '',
        radius: '',
        district: '',
        sort: state.sort === 'nearest' ? 'newest' : state.sort,
        cursor: '',
      });
      return;
    }
    void setState({
      landmark: slug,
      origin: '',
      district: '',
      radius: state.radius || '3',
      sort: 'nearest',
      cursor: '',
    });
  };

  const selectRadius = (km: number) => {
    if (!activeLandmark) return;
    void setState({
      landmark: activeLandmark,
      origin: '',
      district: '',
      radius: String(km),
      sort: 'nearest',
      cursor: '',
    });
  };

  return (
    <div className="rounded-xl border border-[#E7E5E0] bg-[#FFFFFF] px-3 py-2 shadow-[0_1px_2px_rgba(28,25,23,0.03)]">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="no-scrollbar flex min-w-0 items-center gap-1.5 overflow-x-auto">
          <span className="inline-flex shrink-0 items-center gap-1 pr-1 text-xs font-semibold text-[#1C1917]">
            <MapPin
              className="h-3.5 w-3.5 text-[#065F46]"
              strokeWidth={1.85}
            />
            Quanh điểm mốc:
          </span>
          {QUICK_RADIUS_ANCHOR_SLUGS.map((anchor) => {
            const selected = activeLandmark === anchor.slug;
            return (
              <button
                key={anchor.slug}
                type="button"
                aria-pressed={selected}
                onClick={() => selectLandmark(anchor.slug)}
                className={cn(
                  'h-7 shrink-0 cursor-pointer rounded-full border px-2.5 text-xs font-medium transition-colors',
                  selected
                    ? 'border-[#065F46] bg-[#ECFDF5] font-semibold text-[#065F46]'
                    : 'border-[#E7E5E0] bg-[#FAF9F6] text-[#57534E] hover:border-[#D6D3CD] hover:bg-[#F5F3EE] hover:text-[#1C1917]'
                )}
              >
                {anchor.label}
              </button>
            );
          })}
        </div>

        {hasLandmark ? (
          <div className="flex shrink-0 items-center gap-1.5">
            <span className="text-[11px] font-medium text-[#78716C]">
              Bán kính:
            </span>
            {QUICK_RADIUS_KM_OPTIONS.map((km) => {
              const selected = activeRadius === String(km);
              return (
                <button
                  key={km}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => selectRadius(km)}
                  className={cn(
                    'h-7 cursor-pointer rounded-md border px-2 text-[11px] font-semibold tabular-nums transition-colors',
                    selected
                      ? 'border-[#065F46] bg-[#065F46] text-white'
                      : 'border-[#E7E5E0] bg-white text-[#57534E] hover:border-[#D6D3CD] hover:bg-[#FAF9F6] hover:text-[#1C1917]'
                  )}
                >
                  {km}km
                </button>
              );
            })}
          </div>
        ) : (
          <Tooltip>
            <TooltipTrigger asChild>
              <div
                tabIndex={0}
                aria-label="Chọn 1 điểm mốc để lọc bán kính"
                className="hidden shrink-0 cursor-not-allowed items-center gap-1.5 opacity-45 outline-none sm:flex"
              >
                <span className="text-[11px] font-medium text-[#78716C]">
                  Bán kính:
                </span>
                {QUICK_RADIUS_KM_OPTIONS.map((km) => (
                  <button
                    key={km}
                    type="button"
                    disabled
                    tabIndex={-1}
                    className="pointer-events-none h-7 rounded-md border border-[#E7E5E0] bg-[#FAF9F6] px-2 text-[11px] font-semibold text-[#78716C] tabular-nums"
                  >
                    {km}km
                  </button>
                ))}
              </div>
            </TooltipTrigger>
            <TooltipContent side="top">
              Chọn 1 điểm mốc để lọc bán kính
            </TooltipContent>
          </Tooltip>
        )}
      </div>
    </div>
  );
}

/**
 * Desktop Sticky Faceted Filter Sidebar (`lg:sticky lg:top-20 lg:max-h-[calc(100vh-6rem)] lg:overflow-y-auto pr-2`).
 */
export function FacetedSearchSidebar({
  categories,
  districtCounts,
  totalAllDistricts,
}: {
  categories: SearchCategoryFacet[];
  districtCounts: Record<string, number>;
  totalAllDistricts: number;
}): React.JSX.Element {
  const [state, setState] = useQueryStates(searchParsers, {
    shallow: false,
    history: 'push',
  });

  const [minInput, setMinInput] = useState(state.minPrice);
  const [maxInput, setMaxInput] = useState(state.maxPrice);
  const [showZeroDistricts, setShowZeroDistricts] = useState(false);

  useEffect(() => {
    setMinInput(state.minPrice);
    setMaxInput(state.maxPrice);
  }, [state.minPrice, state.maxPrice]);

  const activeLandmark = resolveActiveLandmark(state);
  const landmarkDistrict = getLandmarkDistrictBySlug(activeLandmark);
  const highlightedDistrict = (state.district ||
    landmarkDistrict ||
    '') as HanoiDistrict | '';
  const visibleCategories = useMemo(
    () => filterDefaultStudentCategories(categories),
    [categories]
  );

  const activeCount = countActiveFilters(state);

  const patch = (next: Partial<SearchFilterState>) => {
    void setState({ ...next, origin: '', cursor: '' });
  };

  /** Chọn quận từ Sidebar -> tự động xóa landmark & radius (Single Source of Truth) */
  const selectDistrict = (dist: HanoiDistrict | '') => {
    const nextDistrict = state.district === dist ? '' : dist;
    void setState({
      district: nextDistrict,
      landmark: '',
      origin: '',
      radius: '',
      sort: state.sort === 'nearest' ? 'newest' : state.sort,
      cursor: '',
    });
  };

  const resetAll = () => {
    void setState({
      district: '',
      landmark: '',
      origin: '',
      radius: '',
      category: '',
      giveaway: '',
      minPrice: '',
      maxPrice: '',
      condition: '',
      exam: '',
      edu: '',
      sort: 'newest',
      cursor: '',
    });
  };

  const { activeDistrictList, zeroPriorityDistrictList } = useMemo(() => {
    const allCandidates = Array.from(
      new Set<HanoiDistrict>([
        ...PRIORITY_HANOI_DISTRICTS,
        ...HANOI_DISTRICTS.filter(
          (d) => (districtCounts[d] ?? 0) > 0 || highlightedDistrict === d
        ),
      ])
    );

    const withListings = allCandidates.filter(
      (d) => (districtCounts[d] ?? 0) > 0 || highlightedDistrict === d
    );
    const withoutListings = PRIORITY_HANOI_DISTRICTS.filter(
      (d) => (districtCounts[d] ?? 0) === 0 && highlightedDistrict !== d
    );

    if (withListings.length === 0) {
      return {
        activeDistrictList: PRIORITY_HANOI_DISTRICTS.slice(0, 6),
        zeroPriorityDistrictList: PRIORITY_HANOI_DISTRICTS.slice(6),
      };
    }

    return {
      activeDistrictList: withListings,
      zeroPriorityDistrictList: withoutListings,
    };
  }, [districtCounts, highlightedDistrict]);

  const displayedDistricts = showZeroDistricts
    ? [...activeDistrictList, ...zeroPriorityDistrictList]
    : activeDistrictList;

  const hasPriceFilter =
    state.giveaway === '1' || Boolean(state.minPrice) || Boolean(state.maxPrice);
  const priceBadge =
    state.giveaway === '1'
      ? 'Tặng 0đ'
      : state.minPrice || state.maxPrice
        ? 'Đang lọc'
        : undefined;

  return (
    <aside className="hidden w-[244px] shrink-0 space-y-3 pr-2 lg:sticky lg:top-20 lg:block lg:max-h-[calc(100vh-6rem)] lg:overflow-y-auto">
      <div className="flex items-center justify-between border-b border-[#E7E5E0] pb-2">
        <span className="text-xs font-semibold uppercase tracking-wider text-[#1C1917]">
          Bộ lọc
        </span>
        {activeCount > 0 ? (
          <button
            type="button"
            onClick={resetAll}
            className="inline-flex cursor-pointer items-center gap-1 text-xs font-medium text-[#DC2626] hover:underline"
          >
            <RotateCcw className="h-3 w-3" />
            Xóa ({activeCount})
          </button>
        ) : null}
      </div>

      {/* 1. Khu vực Hà Nội (Faceted counts phản ánh đúng mọi bộ lọc trừ district) */}
      <div className="space-y-1">
        <p className="text-xs font-semibold text-[#1C1917]">Khu vực Hà Nội</p>
        <div
          role="radiogroup"
          aria-label="Chọn khu vực Hà Nội"
          className="space-y-0.5"
        >
          <button
            type="button"
            role="radio"
            aria-checked={!highlightedDistrict}
            onClick={() => selectDistrict('')}
            className={cn(
              'group flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg px-2 py-1 text-left text-xs transition-colors',
              !highlightedDistrict
                ? 'bg-[#ECFDF5] font-semibold text-[#065F46]'
                : 'text-[#57534E] hover:bg-[#F5F3EE] hover:text-[#1C1917]'
            )}
          >
            <span className="flex min-w-0 items-center gap-2">
              <CustomRadioDot checked={!highlightedDistrict} />
              <span className="truncate">Toàn Hà Nội</span>
            </span>
            <span className="shrink-0 text-[11px] font-medium text-[#78716C] tabular-nums">
              {totalAllDistricts}
            </span>
          </button>

          {displayedDistricts.map((dist) => {
            const isExplicitDistrict = state.district === dist;
            const isLandmarkSynced =
              !state.district && landmarkDistrict === dist;
            const selected = isExplicitDistrict || isLandmarkSynced;
            const qty = districtCounts[dist] ?? 0;
            return (
              <button
                key={dist}
                type="button"
                role="radio"
                aria-checked={selected}
                onClick={() => selectDistrict(dist)}
                className={cn(
                  'group flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg px-2 py-1 text-left text-xs transition-colors',
                  selected
                    ? 'bg-[#ECFDF5] font-semibold text-[#065F46]'
                    : 'text-[#57534E] hover:bg-[#F5F3EE] hover:text-[#1C1917]',
                  !selected && qty === 0 && 'opacity-55'
                )}
              >
                <span className="flex min-w-0 items-center gap-2">
                  <CustomRadioDot checked={selected} />
                  <span className="truncate">{HANOI_DISTRICT_LABELS[dist]}</span>
                </span>
                <span className="flex shrink-0 items-center gap-1 text-[11px] tabular-nums">
                  {isLandmarkSynced ? (
                    <span className="rounded bg-[#065F46]/10 px-1 py-0.5 text-[10px] font-medium text-[#065F46]">
                      ≤{state.radius || '3'}km
                    </span>
                  ) : null}
                  <span
                    className={cn(
                      selected
                        ? 'font-semibold text-[#065F46]'
                        : 'text-[#78716C]'
                    )}
                  >
                    {qty}
                  </span>
                </span>
              </button>
            );
          })}

          {zeroPriorityDistrictList.length > 0 ? (
            <button
              type="button"
              onClick={() => setShowZeroDistricts((prev) => !prev)}
              className="mt-0.5 w-full cursor-pointer rounded-md px-2 py-1 text-left text-[11px] font-medium text-[#78716C] transition-colors hover:bg-[#F5F3EE] hover:text-[#1C1917]"
            >
              {showZeroDistricts
                ? 'Thu gọn quận chưa có tin'
                : `+ ${zeroPriorityDistrictList.length} quận khác (0 tin)`}
            </button>
          ) : null}
        </div>
      </div>

      {/* 2. Danh mục (custom radio rõ ràng, ẩn Xe máy > 50cc 18+ khỏi mặc định) */}
      <div className="space-y-1 border-t border-[#E7E5E0] pt-2.5">
        <p className="text-xs font-semibold text-[#1C1917]">Danh mục</p>
        <div
          role="radiogroup"
          aria-label="Chọn danh mục sản phẩm"
          className="space-y-0.5"
        >
          <button
            type="button"
            role="radio"
            aria-checked={!state.category}
            onClick={() => patch({ category: '' })}
            className={cn(
              'group flex w-full cursor-pointer items-center gap-2 rounded-lg px-2 py-1 text-left text-xs transition-colors',
              !state.category
                ? 'bg-[#ECFDF5] font-semibold text-[#065F46]'
                : 'text-[#57534E] hover:bg-[#F5F3EE] hover:text-[#1C1917]'
            )}
          >
            <CustomRadioDot checked={!state.category} />
            <span className="truncate">Tất cả danh mục</span>
          </button>

          {visibleCategories.map((cat) => {
            const selected = state.category === cat.slug;
            const shortLabel = getCategoryLabel(cat.slug, cat.name);
            return (
              <button
                key={cat.slug}
                type="button"
                role="radio"
                aria-checked={selected}
                onClick={() => patch({ category: selected ? '' : cat.slug })}
                className={cn(
                  'group flex w-full cursor-pointer items-center gap-2 rounded-lg px-2 py-1 text-left text-xs leading-5 transition-colors',
                  selected
                    ? 'bg-[#ECFDF5] font-semibold text-[#065F46]'
                    : 'text-[#57534E] hover:bg-[#F5F3EE] hover:text-[#1C1917]'
                )}
              >
                <CustomRadioDot checked={selected} />
                <span className="truncate">{shortLabel}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* 3. Tình trạng — Accordion + Custom Checkbox rõ ràng */}
      <FilterAccordionSection
        title="Tình trạng"
        defaultOpen
        hasActiveValue={Boolean(state.condition)}
        activeBadge={
          CONDITION_OPTIONS.find((c) => c.value === state.condition)?.label
        }
      >
        <div role="group" aria-label="Lọc theo tình trạng" className="space-y-0.5">
          {CONDITION_OPTIONS.map((opt) => {
            const selected = state.condition === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                role="checkbox"
                aria-checked={selected}
                onClick={() => patch({ condition: selected ? '' : opt.value })}
                className={cn(
                  'group flex w-full cursor-pointer items-center gap-2 rounded-lg px-2 py-1 text-left text-xs transition-colors',
                  selected
                    ? 'bg-[#ECFDF5] font-semibold text-[#065F46]'
                    : 'text-[#57534E] hover:bg-[#F5F3EE] hover:text-[#1C1917]'
                )}
              >
                <CustomCheckboxBox checked={selected} />
                <span className="truncate">{opt.label}</span>
              </button>
            );
          })}
        </div>
      </FilterAccordionSection>

      {/* 4. Giá tham khảo — Accordion */}
      <FilterAccordionSection
        title="Giá tham khảo"
        defaultOpen={false}
        hasActiveValue={hasPriceFilter}
        activeBadge={priceBadge}
      >
        <div className="space-y-2.5">
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() =>
                patch({
                  giveaway: state.giveaway === '1' ? '' : '1',
                  minPrice: '',
                  maxPrice: '',
                })
              }
              className={cn(
                'cursor-pointer rounded-md border px-2 py-1 text-[11px] font-medium transition-colors',
                state.giveaway === '1'
                  ? 'border-[#065F46] bg-[#ECFDF5] font-semibold text-[#065F46]'
                  : 'border-[#E7E5E0] bg-white text-[#57534E] hover:border-[#D6D3CD] hover:bg-[#FAF9F6]'
              )}
            >
              Tặng 0đ
            </button>
            <button
              type="button"
              onClick={() =>
                patch({
                  giveaway: '',
                  minPrice: '',
                  maxPrice: state.maxPrice === '100000' ? '' : '100000',
                })
              }
              className={cn(
                'cursor-pointer rounded-md border px-2 py-1 text-[11px] font-medium transition-colors',
                state.maxPrice === '100000' && !state.minPrice
                  ? 'border-[#065F46] bg-[#ECFDF5] font-semibold text-[#065F46]'
                  : 'border-[#E7E5E0] bg-white text-[#57534E] hover:border-[#D6D3CD] hover:bg-[#FAF9F6]'
              )}
            >
              Dưới 100k
            </button>
            <button
              type="button"
              onClick={() =>
                patch({
                  giveaway: '',
                  minPrice:
                    state.minPrice === '100000' && state.maxPrice === '300000'
                      ? ''
                      : '100000',
                  maxPrice:
                    state.minPrice === '100000' && state.maxPrice === '300000'
                      ? ''
                      : '300000',
                })
              }
              className={cn(
                'cursor-pointer rounded-md border px-2 py-1 text-[11px] font-medium transition-colors',
                state.minPrice === '100000' && state.maxPrice === '300000'
                  ? 'border-[#065F46] bg-[#ECFDF5] font-semibold text-[#065F46]'
                  : 'border-[#E7E5E0] bg-white text-[#57534E] hover:border-[#D6D3CD] hover:bg-[#FAF9F6]'
              )}
            >
              100k – 300k
            </button>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              patch({
                giveaway: '',
                minPrice: minInput.replace(/\D/g, ''),
                maxPrice: maxInput.replace(/\D/g, ''),
              });
            }}
            className="space-y-2"
          >
            <div className="grid grid-cols-2 gap-1.5">
              <input
                type="text"
                inputMode="numeric"
                value={minInput}
                onChange={(e) => setMinInput(e.target.value)}
                placeholder="Từ (đ)"
                className="h-8 w-full rounded-lg border border-[#E7E5E0] bg-white px-2.5 text-xs text-[#1C1917] tabular-nums placeholder:text-[#78716C] focus:border-[#065F46] focus:outline-none"
              />
              <input
                type="text"
                inputMode="numeric"
                value={maxInput}
                onChange={(e) => setMaxInput(e.target.value)}
                placeholder="Đến (đ)"
                className="h-8 w-full rounded-lg border border-[#E7E5E0] bg-white px-2.5 text-xs text-[#1C1917] tabular-nums placeholder:text-[#78716C] focus:border-[#065F46] focus:outline-none"
              />
            </div>
            <Button
              type="submit"
              variant="outline"
              size="sm"
              className="h-8 min-h-8 w-full border-[#E7E5E0] text-[#1C1917] hover:border-[#D6D3CD] hover:bg-[#FAF9F6]"
            >
              Áp dụng mức giá
            </Button>
          </form>
        </div>
      </FilterAccordionSection>

      {/* 5. Kỳ thi — Accordion */}
      <FilterAccordionSection
        title="Kỳ thi"
        defaultOpen={false}
        hasActiveValue={Boolean(state.exam)}
        activeBadge={state.exam || undefined}
      >
        <div className="flex flex-wrap gap-1.5">
          {EXAM_TAGS.map((tag) => {
            const selected = state.exam === tag;
            return (
              <button
                key={tag}
                type="button"
                aria-pressed={selected}
                onClick={() => patch({ exam: selected ? '' : tag })}
                className={cn(
                  'cursor-pointer rounded-md border px-2.5 py-1 text-[11px] font-medium transition-colors',
                  selected
                    ? 'border-[#065F46] bg-[#065F46] text-white'
                    : 'border-[#E7E5E0] bg-white text-[#57534E] hover:border-[#D6D3CD] hover:bg-[#FAF9F6]'
                )}
              >
                {tag}
              </button>
            );
          })}
        </div>
      </FilterAccordionSection>

      {/* 6. Lọc xác thực sinh viên .edu.vn */}
      <div className="border-t border-[#E7E5E0] pt-2.5">
        <button
          type="button"
          role="checkbox"
          aria-checked={state.edu === '1'}
          onClick={() => patch({ edu: state.edu === '1' ? '' : '1' })}
          className={cn(
            'group flex w-full cursor-pointer items-center gap-2 rounded-lg px-2 py-1 text-left text-xs transition-colors',
            state.edu === '1'
              ? 'bg-[#ECFDF5] font-semibold text-[#065F46]'
              : 'text-[#57534E] hover:bg-[#F5F3EE] hover:text-[#1C1917]'
          )}
        >
          <CustomCheckboxBox checked={state.edu === '1'} />
          <span className="inline-flex min-w-0 items-center gap-1">
            <ShieldCheck
              className="h-3.5 w-3.5 shrink-0 text-[#065F46]"
              strokeWidth={1.8}
            />
            <span className="truncate">Chỉ sinh viên .edu.vn</span>
          </span>
        </button>
      </div>
    </aside>
  );
}

/**
 * Mobile Filter Chips + Bottom Sheet (`max-h-[85dvh]`, sticky bottom `Áp dụng (X kết quả)`).
 */
export function MobileSearchFilterBar({
  categories,
  resultCount,
}: {
  categories: SearchCategoryFacet[];
  resultCount: number;
}): React.JSX.Element {
  const [state, setState] = useQueryStates(searchParsers, {
    shallow: false,
    history: 'push',
  });
  const [sheetOpen, setSheetOpen] = useState(false);
  const [localQuery, setLocalQuery] = useState(state.q);
  const [draft, setDraft] = useState<SearchFilterState>(state);

  const visibleCategories = useMemo(
    () => filterDefaultStudentCategories(categories),
    [categories]
  );

  useEffect(() => {
    setLocalQuery(state.q);
  }, [state.q]);

  const openSheet = () => {
    setDraft(state);
    setSheetOpen(true);
  };

  const applyDraft = () => {
    setSheetOpen(false);
    const activeDraftLandmark = resolveActiveLandmark(draft);
    const hasExplicitDistrict = Boolean(draft.district);
    void setState({
      ...draft,
      landmark: hasExplicitDistrict ? '' : activeDraftLandmark,
      origin: '',
      radius: hasExplicitDistrict
        ? ''
        : activeDraftLandmark
          ? draft.radius || '3'
          : '',
      sort:
        !hasExplicitDistrict && activeDraftLandmark
          ? draft.sort
          : draft.sort === 'nearest'
            ? 'newest'
            : draft.sort,
      cursor: '',
    });
  };

  const activeLandmark = resolveActiveLandmark(state);
  const landmarkDistrict = getLandmarkDistrictBySlug(activeLandmark);
  const effectiveDistrict = (state.district || landmarkDistrict || '') as
    | HanoiDistrict
    | '';
  const activeCount = countActiveFilters(state);

  const availableMobileSorts = SORT_OPTIONS.filter(
    (opt) => opt.value !== 'nearest' || Boolean(resolveActiveLandmark(draft))
  );

  return (
    <div className="space-y-2 lg:hidden">
      {/* Ô tìm kiếm Mobile */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void setState({ q: localQuery.trim(), origin: '', cursor: '' });
        }}
        className="relative flex items-center"
      >
        <Search
          className="pointer-events-none absolute left-3 h-4 w-4 text-[#78716C]"
          strokeWidth={1.75}
        />
        <input
          type="search"
          value={localQuery}
          onChange={(e) => setLocalQuery(e.target.value)}
          placeholder="Tìm sách, mã môn, quạt cây, Casio..."
          aria-label="Tìm kiếm trên CamPass"
          className="h-10 w-full rounded-lg border border-[#E7E5E0] bg-white pl-9 pr-16 text-sm text-[#1C1917] placeholder:text-[#78716C] focus:border-[#065F46] focus:outline-none"
        />
        <button
          type="submit"
          className="absolute right-1.5 h-7 cursor-pointer rounded-md bg-[#065F46] px-3 text-xs font-medium text-white hover:bg-[#047857]"
        >
          Tìm
        </button>
      </form>

      {/* Thanh Filter Chips cuộn ngang + Nút Bộ lọc mở Bottom Sheet */}
      <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-0.5">
        <button
          type="button"
          onClick={openSheet}
          className={cn(
            'inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold',
            activeCount > 0
              ? 'border-[#065F46] bg-[#ECFDF5] text-[#065F46]'
              : 'border-[#E7E5E0] bg-white text-[#1C1917]'
          )}
        >
          <SlidersHorizontal className="h-3.5 w-3.5" />
          <span>Bộ lọc</span>
          {activeCount > 0 ? (
            <span className="rounded bg-[#065F46] px-1.5 py-0.5 text-[10px] text-white tabular-nums">
              {activeCount}
            </span>
          ) : null}
        </button>

        <button
          type="button"
          onClick={openSheet}
          className={cn(
            'inline-flex h-8 shrink-0 cursor-pointer items-center rounded-lg border px-2.5 text-xs font-medium',
            effectiveDistrict
              ? 'border-[#065F46] bg-[#ECFDF5] font-semibold text-[#065F46]'
              : 'border-[#E7E5E0] bg-white text-[#57534E]'
          )}
        >
          {effectiveDistrict
            ? (HANOI_DISTRICT_LABELS[effectiveDistrict] ?? 'Khu vực')
            : 'Khu vực'}
        </button>

        <button
          type="button"
          onClick={openSheet}
          className={cn(
            'inline-flex h-8 shrink-0 cursor-pointer items-center rounded-lg border px-2.5 text-xs font-medium',
            state.category
              ? 'border-[#065F46] bg-[#ECFDF5] font-semibold text-[#065F46]'
              : 'border-[#E7E5E0] bg-white text-[#57534E]'
          )}
        >
          {state.category
            ? getCategoryLabel(
                state.category,
                categories.find((c) => c.slug === state.category)?.name
              )
            : 'Danh mục'}
        </button>

        <button
          type="button"
          onClick={() =>
            void setState({
              giveaway: state.giveaway === '1' ? '' : '1',
              minPrice: '',
              maxPrice: '',
              origin: '',
              cursor: '',
            })
          }
          className={cn(
            'inline-flex h-8 shrink-0 cursor-pointer items-center rounded-lg border px-2.5 text-xs font-medium',
            state.giveaway === '1'
              ? 'border-[#065F46] bg-[#ECFDF5] font-semibold text-[#065F46]'
              : 'border-[#E7E5E0] bg-white text-[#57534E]'
          )}
        >
          Tặng 0đ
        </button>

        <button
          type="button"
          onClick={openSheet}
          className={cn(
            'inline-flex h-8 shrink-0 cursor-pointer items-center rounded-lg border px-2.5 text-xs font-medium',
            state.minPrice || state.maxPrice
              ? 'border-[#065F46] bg-[#ECFDF5] font-semibold text-[#065F46]'
              : 'border-[#E7E5E0] bg-white text-[#57534E]'
          )}
        >
          Giá
        </button>

        <button
          type="button"
          onClick={() => {
            const nextSort =
              state.sort === 'newest'
                ? 'price_asc'
                : state.sort === 'price_asc'
                  ? 'price_desc'
                  : 'newest';
            void setState({ sort: nextSort, origin: '', cursor: '' });
          }}
          className="inline-flex h-8 shrink-0 cursor-pointer items-center rounded-lg border border-[#E7E5E0] bg-white px-2.5 text-xs font-medium text-[#57534E]"
        >
          {SORT_OPTIONS.find((s) => s.value === state.sort)?.label ?? 'Sắp xếp'}
        </button>
      </div>

      {/* Mobile Bottom Sheet */}
      <DrawerPrimitive.Root open={sheetOpen} onOpenChange={setSheetOpen}>
        <DrawerPrimitive.Portal>
          <DrawerPrimitive.Overlay className="fixed inset-0 z-50 bg-[#1C1917]/45" />
          <DrawerPrimitive.Content className="fixed inset-x-0 bottom-0 z-50 flex max-h-[85dvh] flex-col rounded-t-2xl border-t border-[#E7E5E0] bg-white outline-none">
            <div
              aria-hidden="true"
              className="mx-auto mt-2.5 h-1.5 w-10 shrink-0 rounded-full bg-[#D6D3CD]"
            />

            <div className="flex items-center justify-between border-b border-[#E7E5E0] px-4 py-3">
              <DrawerPrimitive.Title className="text-sm font-semibold text-[#1C1917]">
                Bộ lọc tìm kiếm
              </DrawerPrimitive.Title>
              <DrawerPrimitive.Description className="sr-only">
                Chọn khu vực, danh mục, khoảng giá và tình trạng sản phẩm
              </DrawerPrimitive.Description>
              <button
                type="button"
                onClick={() => setSheetOpen(false)}
                aria-label="Đóng bộ lọc"
                className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg text-[#78716C] hover:bg-[#F5F3EE]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-4 py-4">
              {/* Sắp xếp */}
              <div className="space-y-2">
                <p className="text-xs font-semibold text-[#1C1917]">Sắp xếp</p>
                <div className="grid grid-cols-2 gap-1.5">
                  {availableMobileSorts.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() =>
                        setDraft((prev) => ({ ...prev, sort: opt.value }))
                      }
                      className={cn(
                        'h-10 cursor-pointer rounded-lg border px-2 text-xs font-medium',
                        draft.sort === opt.value
                          ? 'border-[#065F46] bg-[#065F46] text-white'
                          : 'border-[#E7E5E0] bg-white text-[#57534E]'
                      )}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Khu vực */}
              <div className="space-y-2">
                <p className="text-xs font-semibold text-[#1C1917]">
                  Khu vực / Quận Hà Nội
                </p>
                <select
                  value={draft.district}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      district: e.target.value,
                      landmark: '',
                      origin: '',
                      radius: '',
                      sort: prev.sort === 'nearest' ? 'newest' : prev.sort,
                    }))
                  }
                  className="h-11 w-full rounded-lg border border-[#E7E5E0] bg-white px-3 text-sm text-[#1C1917]"
                >
                  <option value="">Toàn Hà Nội</option>
                  {HANOI_DISTRICTS.map((dist) => (
                    <option key={dist} value={dist}>
                      {HANOI_DISTRICT_LABELS[dist]}
                    </option>
                  ))}
                </select>
              </div>

              {/* Danh mục */}
              <div className="space-y-2">
                <p className="text-xs font-semibold text-[#1C1917]">Danh mục</p>
                <select
                  value={draft.category}
                  onChange={(e) =>
                    setDraft((prev) => ({ ...prev, category: e.target.value }))
                  }
                  className="h-11 w-full rounded-lg border border-[#E7E5E0] bg-white px-3 text-sm text-[#1C1917]"
                >
                  <option value="">Tất cả danh mục</option>
                  {visibleCategories.map((cat) => (
                    <option key={cat.slug} value={cat.slug}>
                      {getCategoryLabel(cat.slug, cat.name)}
                    </option>
                  ))}
                </select>
              </div>

              {/* Mức giá */}
              <div className="space-y-2">
                <p className="text-xs font-semibold text-[#1C1917]">
                  Giá tham khảo (VNĐ)
                </p>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      setDraft((prev) => ({
                        ...prev,
                        giveaway: prev.giveaway === '1' ? '' : '1',
                        minPrice: '',
                        maxPrice: '',
                      }))
                    }
                    className={cn(
                      'h-9 cursor-pointer rounded-lg border px-3 text-xs font-medium',
                      draft.giveaway === '1'
                        ? 'border-[#065F46] bg-[#ECFDF5] font-semibold text-[#065F46]'
                        : 'border-[#E7E5E0] bg-white text-[#57534E]'
                    )}
                  >
                    Tặng 0đ
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setDraft((prev) => ({
                        ...prev,
                        giveaway: '',
                        minPrice: '',
                        maxPrice: prev.maxPrice === '100000' ? '' : '100000',
                      }))
                    }
                    className={cn(
                      'h-9 cursor-pointer rounded-lg border px-3 text-xs font-medium',
                      draft.maxPrice === '100000' && !draft.minPrice
                        ? 'border-[#065F46] bg-[#ECFDF5] font-semibold text-[#065F46]'
                        : 'border-[#E7E5E0] bg-white text-[#57534E]'
                    )}
                  >
                    Dưới 100k
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    inputMode="numeric"
                    value={draft.minPrice}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        giveaway: '',
                        minPrice: e.target.value.replace(/\D/g, ''),
                      }))
                    }
                    placeholder="Giá từ (đ)"
                    className="h-11 rounded-lg border border-[#E7E5E0] px-3 text-sm text-[#1C1917] tabular-nums"
                  />
                  <input
                    type="text"
                    inputMode="numeric"
                    value={draft.maxPrice}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        giveaway: '',
                        maxPrice: e.target.value.replace(/\D/g, ''),
                      }))
                    }
                    placeholder="Giá đến (đ)"
                    className="h-11 rounded-lg border border-[#E7E5E0] px-3 text-sm text-[#1C1917] tabular-nums"
                  />
                </div>
              </div>

              {/* Tình trạng */}
              <div className="space-y-2">
                <p className="text-xs font-semibold text-[#1C1917]">
                  Tình trạng
                </p>
                <div className="grid grid-cols-2 gap-1.5">
                  {CONDITION_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() =>
                        setDraft((prev) => ({
                          ...prev,
                          condition:
                            prev.condition === opt.value ? '' : opt.value,
                        }))
                      }
                      className={cn(
                        'flex h-10 cursor-pointer items-center gap-2 rounded-lg border px-2.5 text-xs font-medium',
                        draft.condition === opt.value
                          ? 'border-[#065F46] bg-[#ECFDF5] font-semibold text-[#065F46]'
                          : 'border-[#E7E5E0] bg-white text-[#57534E]'
                      )}
                    >
                      <CustomCheckboxBox
                        checked={draft.condition === opt.value}
                      />
                      <span className="truncate">{opt.label}</span>
                    </button>
                  ))}
                </div>
              </div>

              {/* Kỳ thi & .edu.vn */}
              <div className="space-y-2">
                <p className="text-xs font-semibold text-[#1C1917]">Kỳ thi</p>
                <div className="flex flex-wrap gap-1.5">
                  {EXAM_TAGS.map((tag) => (
                    <button
                      key={tag}
                      type="button"
                      onClick={() =>
                        setDraft((prev) => ({
                          ...prev,
                          exam: prev.exam === tag ? '' : tag,
                        }))
                      }
                      className={cn(
                        'h-9 cursor-pointer rounded-lg border px-3 text-xs font-medium',
                        draft.exam === tag
                          ? 'border-[#065F46] bg-[#065F46] text-white'
                          : 'border-[#E7E5E0] bg-white text-[#57534E]'
                      )}
                    >
                      {tag}
                    </button>
                  ))}
                </div>

                <label className="flex cursor-pointer items-center gap-2.5 pt-2 text-xs text-[#1C1917]">
                  <input
                    type="checkbox"
                    checked={draft.edu === '1'}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        edu: e.target.checked ? '1' : '',
                      }))
                    }
                    className="h-4 w-4 rounded border-[#D6D3CD] accent-[#065F46]"
                  />
                  <span>Chỉ hiển thị sinh viên đã xác thực .edu.vn</span>
                </label>
              </div>
            </div>

            {/* Sticky Bottom Bar */}
            <div className="bottom-safe flex shrink-0 items-center gap-2.5 border-t border-[#E7E5E0] bg-white px-4 py-3">
              <Button
                type="button"
                variant="outline"
                onClick={() =>
                  setDraft({
                    q: state.q,
                    district: '',
                    landmark: '',
                    origin: '',
                    radius: '',
                    category: '',
                    giveaway: '',
                    minPrice: '',
                    maxPrice: '',
                    condition: '',
                    exam: '',
                    edu: '',
                    sort: 'newest',
                    cursor: '',
                  })
                }
                className="shrink-0"
              >
                Đặt lại
              </Button>
              <Button type="button" onClick={applyDraft} className="flex-1">
                Áp dụng ({resultCount} kết quả)
              </Button>
            </div>
          </DrawerPrimitive.Content>
        </DrawerPrimitive.Portal>
      </DrawerPrimitive.Root>
    </div>
  );
}

/**
 * Thanh chips bộ lọc đang áp dụng — CHỈ hiển thị khi có ít nhất 1 bộ lọc (không chiếm không gian khi trống).
 */
export function ActiveFilterChipsBar({
  categories,
}: {
  categories: SearchCategoryFacet[];
}): React.JSX.Element | null {
  const [state, setState] = useQueryStates(searchParsers, {
    shallow: false,
    history: 'push',
  });

  const activeLandmark = resolveActiveLandmark(state);
  const activeTags: Array<{ key: string; label: string; clear: () => void }> =
    [];

  if (state.q) {
    activeTags.push({
      key: 'q',
      label: `Từ khóa: "${state.q}"`,
      clear: () => void setState({ q: '', origin: '', cursor: '' }),
    });
  }
  if (state.district) {
    activeTags.push({
      key: 'district',
      label:
        HANOI_DISTRICT_LABELS[state.district as HanoiDistrict] ??
        state.district,
      clear: () => void setState({ district: '', origin: '', cursor: '' }),
    });
  }
  if (activeLandmark) {
    const anchorLabel = getLandmarkDisplayLabel(activeLandmark);
    const radiusSuffix = ` (≤ ${state.radius || '3'}km)`;
    activeTags.push({
      key: 'landmark',
      label: `Quanh ${anchorLabel}${radiusSuffix}`,
      clear: () =>
        void setState({
          landmark: '',
          origin: '',
          radius: '',
          sort: state.sort === 'nearest' ? 'newest' : state.sort,
          cursor: '',
        }),
    });
  }
  if (state.category) {
    const catName = getCategoryLabel(
      state.category,
      categories.find((c) => c.slug === state.category)?.name
    );
    activeTags.push({
      key: 'category',
      label: catName,
      clear: () => void setState({ category: '', origin: '', cursor: '' }),
    });
  }
  if (state.giveaway === '1') {
    activeTags.push({
      key: 'giveaway',
      label: 'Tặng 0đ',
      clear: () => void setState({ giveaway: '', origin: '', cursor: '' }),
    });
  }
  if (state.minPrice || state.maxPrice) {
    activeTags.push({
      key: 'price',
      label: `Giá: ${state.minPrice ? `${Number(state.minPrice).toLocaleString('vi-VN')}đ` : '0đ'} – ${state.maxPrice ? `${Number(state.maxPrice).toLocaleString('vi-VN')}đ` : '∞'}`,
      clear: () =>
        void setState({ minPrice: '', maxPrice: '', origin: '', cursor: '' }),
    });
  }
  if (state.condition) {
    const condLabel =
      CONDITION_OPTIONS.find((c) => c.value === state.condition)?.label ??
      state.condition;
    activeTags.push({
      key: 'condition',
      label: condLabel,
      clear: () => void setState({ condition: '', origin: '', cursor: '' }),
    });
  }
  if (state.exam) {
    activeTags.push({
      key: 'exam',
      label: `Ôn ${state.exam}`,
      clear: () => void setState({ exam: '', origin: '', cursor: '' }),
    });
  }
  if (state.edu === '1') {
    activeTags.push({
      key: 'edu',
      label: 'SV .edu.vn',
      clear: () => void setState({ edu: '', origin: '', cursor: '' }),
    });
  }

  if (activeTags.length === 0) {
    return null;
  }

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {activeTags.map((tag) => (
        <button
          key={tag.key}
          type="button"
          onClick={tag.clear}
          className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-[#E7E5E0] bg-white px-2.5 py-1 text-[11px] font-medium text-[#57534E] transition-colors hover:border-[#D6D3CD] hover:bg-[#F5F3EE] hover:text-[#1C1917]"
        >
          <span>{tag.label}</span>
          <X className="h-3 w-3 text-[#78716C]" />
        </button>
      ))}
    </div>
  );
}
