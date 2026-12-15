'use client';

import React, { useEffect, useState } from 'react';
import { parseAsString, useQueryStates } from 'nuqs';
import { Drawer as DrawerPrimitive } from 'vaul';
import {
  Check,
  MapPin,
  RotateCcw,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import {
  QUICK_RADIUS_ANCHOR_SLUGS,
  QUICK_RADIUS_KM_OPTIONS,
} from '@/lib/constants/academics';
import { getCategoryLabel } from '@/lib/constants/categories';
import {
  HANOI_DISTRICTS,
  HANOI_DISTRICT_LABELS,
  PRIORITY_HANOI_DISTRICTS,
  type HanoiDistrict,
} from '@/lib/constants/locations';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';

export interface SearchCategoryFacet {
  slug: string;
  name: string;
}

export interface SearchFilterState {
  q: string;
  district: string;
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
  { value: 'LIKE_NEW', label: 'Như mới (95%+)' },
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

function countActiveFilters(state: SearchFilterState): number {
  let count = 0;
  if (state.district) count += 1;
  if (state.origin) count += 1;
  if (state.category) count += 1;
  if (state.giveaway === '1') count += 1;
  if (state.minPrice || state.maxPrice) count += 1;
  if (state.condition) count += 1;
  if (state.exam) count += 1;
  if (state.edu === '1') count += 1;
  return count;
}

/**
 * Thanh chọn nhanh cụm điểm mốc Hà Nội + chip bán kính (1km • 3km • 5km • 10km)
 * hiển thị ngay đầu trang `/search` trên cả Desktop và Mobile.
 */
export function RadiusQuickFilterBar(): React.JSX.Element {
  const [state, setState] = useQueryStates(searchParsers, {
    shallow: false,
    history: 'push',
  });

  const activeOrigin = state.origin;
  const activeRadius = state.radius || (activeOrigin ? '3' : '');

  const selectOrigin = (slug: string) => {
    if (activeOrigin === slug) {
      void setState({
        origin: '',
        radius: '',
        sort: state.sort === 'nearest' ? 'newest' : state.sort,
        cursor: '',
      });
      return;
    }
    void setState({
      origin: slug,
      radius: state.radius || '3',
      sort: 'nearest',
      cursor: '',
    });
  };

  const selectRadius = (km: number) => {
    const targetOrigin = activeOrigin || QUICK_RADIUS_ANCHOR_SLUGS[0].slug;
    void setState({
      origin: targetOrigin,
      radius: String(km),
      sort: 'nearest',
      cursor: '',
    });
  };

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-3">
      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
        <div className="no-scrollbar flex min-w-0 items-center gap-1.5 overflow-x-auto pb-0.5 sm:pb-0">
          <span className="inline-flex shrink-0 items-center gap-1 pr-1 text-xs font-semibold text-slate-700">
            <MapPin className="h-3.5 w-3.5 text-[#047857]" />
            Quanh điểm mốc:
          </span>
          {QUICK_RADIUS_ANCHOR_SLUGS.map((anchor) => {
            const selected = activeOrigin === anchor.slug;
            return (
              <button
                key={anchor.slug}
                type="button"
                onClick={() => selectOrigin(anchor.slug)}
                className={cn(
                  'h-8 shrink-0 rounded-full border px-2.5 text-xs font-medium transition-colors cursor-pointer',
                  selected
                    ? 'border-[#047857] bg-[#ECFDF5] font-semibold text-[#047857]'
                    : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                )}
              >
                {anchor.label}
              </button>
            );
          })}
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <span className="text-[11px] font-medium text-slate-500">
            Bán kính:
          </span>
          {QUICK_RADIUS_KM_OPTIONS.map((km) => {
            const selected = Boolean(activeOrigin) && activeRadius === String(km);
            return (
              <button
                key={km}
                type="button"
                onClick={() => selectRadius(km)}
                className={cn(
                  'h-7 rounded-md border px-2 text-[11px] font-semibold tabular-nums transition-colors cursor-pointer',
                  selected
                    ? 'border-slate-900 bg-slate-900 text-white'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                )}
              >
                {km}km
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

/**
 * Desktop Faceted Filter Sidebar (cố định 240px bên trái).
 */
export function FacetedSearchSidebar({
  categories,
  districtCounts,
}: {
  categories: SearchCategoryFacet[];
  districtCounts: Record<string, number>;
}): React.JSX.Element {
  const [state, setState] = useQueryStates(searchParsers, {
    shallow: false,
    history: 'push',
  });

  const [minInput, setMinInput] = useState(state.minPrice);
  const [maxInput, setMaxInput] = useState(state.maxPrice);

  useEffect(() => {
    setMinInput(state.minPrice);
    setMaxInput(state.maxPrice);
  }, [state.minPrice, state.maxPrice]);

  const activeCount = countActiveFilters(state);

  const patch = (next: Partial<SearchFilterState>) => {
    void setState({ ...next, cursor: '' });
  };

  const resetAll = () => {
    void setState({
      district: '',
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

  return (
    <aside className="hidden w-[240px] shrink-0 space-y-5 lg:block">
      <div className="flex items-center justify-between border-b border-zinc-200 pb-3">
        <span className="text-xs font-semibold uppercase tracking-wider text-zinc-900">
          Bộ lọc
        </span>
        {activeCount > 0 ? (
          <button
            type="button"
            onClick={resetAll}
            className="inline-flex items-center gap-1 text-xs font-medium text-[#DC2626] hover:underline cursor-pointer"
          >
            <RotateCcw className="h-3 w-3" />
            Xóa ({activeCount})
          </button>
        ) : null}
      </div>

      {/* 1. Khu vực Hà Nội (1 nguồn duy nhất, đồng bộ với Header Dropdown & Active Chip — không lặp <select>) */}
      <div className="space-y-2">
        <p className="text-xs font-semibold text-slate-900">Khu vực Hà Nội</p>
        <div className="space-y-0.5">
          <button
            type="button"
            onClick={() => patch({ district: '' })}
            className={cn(
              'flex w-full items-center justify-between rounded-md px-2 py-1.5 text-left text-xs transition-colors cursor-pointer',
              !state.district
                ? 'bg-[#ECFDF5] font-semibold text-[#047857]'
                : 'text-slate-700 hover:bg-slate-100'
            )}
          >
            <span>Toàn Hà Nội</span>
          </button>
          {(() => {
            const visibleDistricts = Array.from(
              new Set<HanoiDistrict>([
                ...PRIORITY_HANOI_DISTRICTS,
                ...HANOI_DISTRICTS.filter(
                  (d) => (districtCounts[d] ?? 0) > 0 || state.district === d
                ),
              ])
            );
            return visibleDistricts.map((dist) => {
              const selected = state.district === dist;
              const qty = districtCounts[dist] ?? 0;
              return (
                <button
                  key={dist}
                  type="button"
                  onClick={() => patch({ district: selected ? '' : dist })}
                  className={cn(
                    'flex w-full items-center justify-between rounded-md px-2 py-1.5 text-left text-xs transition-colors cursor-pointer',
                    selected
                      ? 'bg-[#ECFDF5] font-semibold text-[#047857]'
                      : 'text-slate-700 hover:bg-slate-100',
                    !selected && qty === 0 && 'opacity-50'
                  )}
                >
                  <span className="truncate">{HANOI_DISTRICT_LABELS[dist]}</span>
                  <span className="ml-2 shrink-0 text-[11px] text-slate-500 tabular-nums">
                    {qty}
                  </span>
                </button>
              );
            });
          })()}
        </div>
      </div>

      {/* 2. Danh mục (nhãn ngắn <= 22 ký tự từ SSOT, không cắt cụt ...) */}
      <div className="space-y-2 border-t border-slate-200 pt-4">
        <p className="text-xs font-semibold text-slate-900">Danh mục</p>
        <div className="space-y-0.5">
          <button
            type="button"
            onClick={() => patch({ category: '' })}
            className={cn(
              'block w-full rounded-md px-2 py-1.5 text-left text-xs transition-colors cursor-pointer',
              !state.category
                ? 'bg-[#ECFDF5] font-semibold text-[#047857]'
                : 'text-slate-700 hover:bg-slate-100'
            )}
          >
            Tất cả danh mục
          </button>
          {categories.map((cat) => {
            const selected = state.category === cat.slug;
            const shortLabel = getCategoryLabel(cat.slug, cat.name);
            return (
              <button
                key={cat.slug}
                type="button"
                onClick={() => patch({ category: selected ? '' : cat.slug })}
                className={cn(
                  'block w-full rounded-md px-2 py-1.5 text-left text-xs leading-5 transition-colors cursor-pointer',
                  selected
                    ? 'bg-[#ECFDF5] font-semibold text-[#047857]'
                    : 'text-slate-700 hover:bg-slate-100'
                )}
              >
                {shortLabel}
              </button>
            );
          })}
        </div>
      </div>

      {/* 3. Khoảng giá tham khảo */}
      <div className="space-y-2.5 border-t border-zinc-200 pt-4">
        <p className="text-xs font-semibold text-zinc-900">Giá tham khảo</p>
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
              'rounded-md border px-2 py-1 text-[11px] font-medium transition-colors cursor-pointer',
              state.giveaway === '1'
                ? 'border-[#047857] bg-[#ECFDF5] text-[#047857]'
                : 'border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50'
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
              'rounded-md border px-2 py-1 text-[11px] font-medium transition-colors cursor-pointer',
              state.maxPrice === '100000' && !state.minPrice
                ? 'border-[#047857] bg-[#ECFDF5] text-[#047857]'
                : 'border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50'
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
              'rounded-md border px-2 py-1 text-[11px] font-medium transition-colors cursor-pointer',
              state.minPrice === '100000' && state.maxPrice === '300000'
                ? 'border-[#047857] bg-[#ECFDF5] text-[#047857]'
                : 'border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50'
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
              className="h-9 w-full rounded-lg border border-zinc-200 bg-white px-2.5 text-xs tabular-nums focus:border-[#047857] focus:outline-none"
            />
            <input
              type="text"
              inputMode="numeric"
              value={maxInput}
              onChange={(e) => setMaxInput(e.target.value)}
              placeholder="Đến (đ)"
              className="h-9 w-full rounded-lg border border-zinc-200 bg-white px-2.5 text-xs tabular-nums focus:border-[#047857] focus:outline-none"
            />
          </div>
          <Button type="submit" variant="outline" size="sm" className="w-full">
            Áp dụng mức giá
          </Button>
        </form>
      </div>

      {/* 4. Tình trạng */}
      <div className="space-y-2 border-t border-zinc-200 pt-4">
        <p className="text-xs font-semibold text-zinc-900">Tình trạng</p>
        <div className="space-y-1">
          {CONDITION_OPTIONS.map((opt) => {
            const selected = state.condition === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                onClick={() => patch({ condition: selected ? '' : opt.value })}
                className={cn(
                  'flex w-full items-center justify-between rounded-md px-2 py-1.5 text-left text-xs transition-colors cursor-pointer',
                  selected
                    ? 'bg-[#ECFDF5] font-semibold text-[#047857]'
                    : 'text-zinc-700 hover:bg-zinc-100'
                )}
              >
                <span>{opt.label}</span>
                {selected ? <Check className="h-3.5 w-3.5" /> : null}
              </button>
            );
          })}
        </div>
      </div>

      {/* 5. Kỳ thi & Xác thực */}
      <div className="space-y-3 border-t border-zinc-200 pt-4">
        <div className="space-y-2">
          <p className="text-xs font-semibold text-zinc-900">Kỳ thi</p>
          <div className="flex flex-wrap gap-1.5">
            {EXAM_TAGS.map((tag) => {
              const selected = state.exam === tag;
              return (
                <button
                  key={tag}
                  type="button"
                  onClick={() => patch({ exam: selected ? '' : tag })}
                  className={cn(
                    'rounded-md border px-2 py-1 text-[11px] font-medium transition-colors cursor-pointer',
                    selected
                      ? 'border-zinc-900 bg-zinc-900 text-white'
                      : 'border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50'
                  )}
                >
                  {tag}
                </button>
              );
            })}
          </div>
        </div>

        <label className="flex cursor-pointer items-center gap-2 pt-1 text-xs text-zinc-700">
          <input
            type="checkbox"
            checked={state.edu === '1'}
            onChange={(e) => patch({ edu: e.target.checked ? '1' : '' })}
            className="h-4 w-4 rounded border-zinc-300 accent-[#047857]"
          />
          <span>Chỉ sinh viên đã xác thực .edu.vn</span>
        </label>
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

  useEffect(() => {
    setLocalQuery(state.q);
  }, [state.q]);

  const openSheet = () => {
    setDraft(state);
    setSheetOpen(true);
  };

  const applyDraft = () => {
    setSheetOpen(false);
    void setState({ ...draft, cursor: '' });
  };

  const activeCount = countActiveFilters(state);

  return (
    <div className="space-y-2.5 lg:hidden">
      {/* Ô tìm kiếm Mobile */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void setState({ q: localQuery.trim(), cursor: '' });
        }}
        className="relative flex items-center"
      >
        <Search className="pointer-events-none absolute left-3 h-4 w-4 text-zinc-400" />
        <input
          type="search"
          value={localQuery}
          onChange={(e) => setLocalQuery(e.target.value)}
          placeholder="Tìm sách, mã môn, quạt cây, Casio..."
          aria-label="Tìm kiếm trên CamPass"
          className="h-11 w-full rounded-lg border border-zinc-200 bg-white pl-9 pr-16 text-sm text-zinc-900 placeholder:text-zinc-400 focus:border-[#047857] focus:outline-none"
        />
        <button
          type="submit"
          className="absolute right-1.5 h-8 rounded-md bg-[#047857] px-3 text-xs font-medium text-white cursor-pointer"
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
            'inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold cursor-pointer',
            activeCount > 0
              ? 'border-[#047857] bg-[#ECFDF5] text-[#047857]'
              : 'border-zinc-200 bg-white text-zinc-800'
          )}
        >
          <SlidersHorizontal className="h-3.5 w-3.5" />
          <span>Bộ lọc</span>
          {activeCount > 0 ? (
            <span className="rounded bg-[#047857] px-1.5 py-0.5 text-[10px] text-white tabular-nums">
              {activeCount}
            </span>
          ) : null}
        </button>

        <button
          type="button"
          onClick={openSheet}
          className={cn(
            'inline-flex h-9 shrink-0 items-center rounded-lg border px-3 text-xs font-medium cursor-pointer',
            state.district
              ? 'border-zinc-900 bg-zinc-900 text-white'
              : 'border-zinc-200 bg-white text-zinc-700'
          )}
        >
          {state.district
            ? HANOI_DISTRICT_LABELS[state.district as HanoiDistrict] ?? 'Khu vực'
            : 'Khu vực'}
        </button>

        <button
          type="button"
          onClick={openSheet}
          className={cn(
            'inline-flex h-9 shrink-0 items-center rounded-lg border px-3 text-xs font-medium cursor-pointer',
            state.category
              ? 'border-zinc-900 bg-zinc-900 text-white'
              : 'border-zinc-200 bg-white text-zinc-700'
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
              cursor: '',
            })
          }
          className={cn(
            'inline-flex h-9 shrink-0 items-center rounded-lg border px-3 text-xs font-medium cursor-pointer',
            state.giveaway === '1'
              ? 'border-[#047857] bg-[#ECFDF5] font-semibold text-[#047857]'
              : 'border-zinc-200 bg-white text-zinc-700'
          )}
        >
          Tặng 0đ
        </button>

        <button
          type="button"
          onClick={openSheet}
          className={cn(
            'inline-flex h-9 shrink-0 items-center rounded-lg border px-3 text-xs font-medium cursor-pointer',
            state.minPrice || state.maxPrice
              ? 'border-zinc-900 bg-zinc-900 text-white'
              : 'border-zinc-200 bg-white text-zinc-700'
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
            void setState({ sort: nextSort, cursor: '' });
          }}
          className="inline-flex h-9 shrink-0 items-center rounded-lg border border-zinc-200 bg-white px-3 text-xs font-medium text-zinc-700 cursor-pointer"
        >
          {SORT_OPTIONS.find((s) => s.value === state.sort)?.label ?? 'Sắp xếp'}
        </button>
      </div>

      {/* Mobile Bottom Sheet (max-h-[85dvh], cuộn mượt, nút Áp dụng dính đáy) */}
      <DrawerPrimitive.Root open={sheetOpen} onOpenChange={setSheetOpen}>
        <DrawerPrimitive.Portal>
          <DrawerPrimitive.Overlay className="fixed inset-0 z-50 bg-zinc-950/45" />
          <DrawerPrimitive.Content className="fixed inset-x-0 bottom-0 z-50 flex max-h-[85dvh] flex-col rounded-t-2xl border-t border-zinc-200 bg-white outline-none">
            <div
              aria-hidden="true"
              className="mx-auto mt-2.5 h-1.5 w-10 shrink-0 rounded-full bg-zinc-300"
            />

            <div className="flex items-center justify-between border-b border-zinc-200 px-4 py-3">
              <DrawerPrimitive.Title className="text-sm font-semibold text-zinc-900">
                Bộ lọc tìm kiếm
              </DrawerPrimitive.Title>
              <DrawerPrimitive.Description className="sr-only">
                Chọn khu vực, danh mục, khoảng giá và tình trạng sản phẩm
              </DrawerPrimitive.Description>
              <button
                type="button"
                onClick={() => setSheetOpen(false)}
                aria-label="Đóng bộ lọc"
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-zinc-500 hover:bg-zinc-100 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-4 py-4">
              {/* Sắp xếp */}
              <div className="space-y-2">
                <p className="text-xs font-semibold text-zinc-900">Sắp xếp</p>
                <div className="grid grid-cols-3 gap-1.5">
                  {SORT_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() =>
                        setDraft((prev) => ({ ...prev, sort: opt.value }))
                      }
                      className={cn(
                        'h-10 rounded-lg border px-2 text-xs font-medium cursor-pointer',
                        draft.sort === opt.value
                          ? 'border-zinc-900 bg-zinc-900 text-white'
                          : 'border-zinc-200 bg-white text-zinc-700'
                      )}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Khu vực */}
              <div className="space-y-2">
                <p className="text-xs font-semibold text-zinc-900">
                  Khu vực / Quận Hà Nội
                </p>
                <select
                  value={draft.district}
                  onChange={(e) =>
                    setDraft((prev) => ({ ...prev, district: e.target.value }))
                  }
                  className="h-11 w-full rounded-lg border border-zinc-200 bg-white px-3 text-sm text-zinc-900"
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
                <p className="text-xs font-semibold text-zinc-900">Danh mục</p>
                <select
                  value={draft.category}
                  onChange={(e) =>
                    setDraft((prev) => ({ ...prev, category: e.target.value }))
                  }
                  className="h-11 w-full rounded-lg border border-zinc-200 bg-white px-3 text-sm text-zinc-900"
                >
                  <option value="">Tất cả danh mục</option>
                  {categories.map((cat) => (
                    <option key={cat.slug} value={cat.slug}>
                      {getCategoryLabel(cat.slug, cat.name)}
                    </option>
                  ))}
                </select>
              </div>

              {/* Mức giá */}
              <div className="space-y-2">
                <p className="text-xs font-semibold text-zinc-900">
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
                      'h-9 rounded-lg border px-3 text-xs font-medium cursor-pointer',
                      draft.giveaway === '1'
                        ? 'border-[#047857] bg-[#ECFDF5] text-[#047857]'
                        : 'border-zinc-200 bg-white text-zinc-700'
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
                      'h-9 rounded-lg border px-3 text-xs font-medium cursor-pointer',
                      draft.maxPrice === '100000' && !draft.minPrice
                        ? 'border-[#047857] bg-[#ECFDF5] text-[#047857]'
                        : 'border-zinc-200 bg-white text-zinc-700'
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
                    className="h-11 rounded-lg border border-zinc-200 px-3 text-sm tabular-nums"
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
                    className="h-11 rounded-lg border border-zinc-200 px-3 text-sm tabular-nums"
                  />
                </div>
              </div>

              {/* Tình trạng */}
              <div className="space-y-2">
                <p className="text-xs font-semibold text-zinc-900">Tình trạng</p>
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
                        'h-10 rounded-lg border px-2.5 text-xs font-medium cursor-pointer',
                        draft.condition === opt.value
                          ? 'border-[#047857] bg-[#ECFDF5] text-[#047857]'
                          : 'border-zinc-200 bg-white text-zinc-700'
                      )}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Kỳ thi & .edu.vn */}
              <div className="space-y-2">
                <p className="text-xs font-semibold text-zinc-900">Kỳ thi</p>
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
                        'h-9 rounded-lg border px-3 text-xs font-medium cursor-pointer',
                        draft.exam === tag
                          ? 'border-zinc-900 bg-zinc-900 text-white'
                          : 'border-zinc-200 bg-white text-zinc-700'
                      )}
                    >
                      {tag}
                    </button>
                  ))}
                </div>

                <label className="flex items-center gap-2.5 pt-2 text-xs text-zinc-800">
                  <input
                    type="checkbox"
                    checked={draft.edu === '1'}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        edu: e.target.checked ? '1' : '',
                      }))
                    }
                    className="h-4 w-4 rounded border-zinc-300 accent-[#047857]"
                  />
                  <span>Chỉ hiển thị sinh viên đã xác thực .edu.vn</span>
                </label>
              </div>
            </div>

            {/* Sticky Bottom Bar */}
            <div className="bottom-safe flex shrink-0 items-center gap-2.5 border-t border-zinc-200 bg-white px-4 py-3">
              <Button
                type="button"
                variant="outline"
                onClick={() =>
                  setDraft({
                    q: state.q,
                    district: '',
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
 * Desktop Sort & Active Filter Chips Header bar.
 */
export function SearchResultsHeaderBar({
  resultCount,
  categories,
}: {
  resultCount: number;
  categories: SearchCategoryFacet[];
}): React.JSX.Element {
  const [state, setState] = useQueryStates(searchParsers, {
    shallow: false,
    history: 'push',
  });

  const activeTags: Array<{ key: string; label: string; clear: () => void }> = [];

  if (state.q) {
    activeTags.push({
      key: 'q',
      label: `Từ khóa: "${state.q}"`,
      clear: () => void setState({ q: '', cursor: '' }),
    });
  }
  if (state.district) {
    activeTags.push({
      key: 'district',
      label:
        HANOI_DISTRICT_LABELS[state.district as HanoiDistrict] ?? state.district,
      clear: () => void setState({ district: '', cursor: '' }),
    });
  }
  if (state.origin) {
    const anchorLabel =
      QUICK_RADIUS_ANCHOR_SLUGS.find((a) => a.slug === state.origin)?.label ??
      state.origin;
    const radiusSuffix = state.radius ? ` (≤ ${state.radius}km)` : '';
    activeTags.push({
      key: 'origin',
      label: `Quanh ${anchorLabel}${radiusSuffix}`,
      clear: () =>
        void setState({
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
      clear: () => void setState({ category: '', cursor: '' }),
    });
  }
  if (state.giveaway === '1') {
    activeTags.push({
      key: 'giveaway',
      label: 'Tặng 0đ',
      clear: () => void setState({ giveaway: '', cursor: '' }),
    });
  }
  if (state.minPrice || state.maxPrice) {
    activeTags.push({
      key: 'price',
      label: `Giá: ${state.minPrice ? `${Number(state.minPrice).toLocaleString('vi-VN')}đ` : '0đ'} – ${state.maxPrice ? `${Number(state.maxPrice).toLocaleString('vi-VN')}đ` : '∞'}`,
      clear: () => void setState({ minPrice: '', maxPrice: '', cursor: '' }),
    });
  }
  if (state.condition) {
    const condLabel =
      CONDITION_OPTIONS.find((c) => c.value === state.condition)?.label ??
      state.condition;
    activeTags.push({
      key: 'condition',
      label: condLabel,
      clear: () => void setState({ condition: '', cursor: '' }),
    });
  }
  if (state.exam) {
    activeTags.push({
      key: 'exam',
      label: `Ôn ${state.exam}`,
      clear: () => void setState({ exam: '', cursor: '' }),
    });
  }
  if (state.edu === '1') {
    activeTags.push({
      key: 'edu',
      label: 'Sinh viên .edu.vn',
      clear: () => void setState({ edu: '', cursor: '' }),
    });
  }

  return (
    <div className="scroll-mt-[calc(var(--header-height)+16px)] space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-slate-600 tabular-nums">
          Hiển thị <strong className="text-slate-900">{resultCount}</strong> kết
          quả phù hợp
        </p>
        <div className="hidden items-center gap-2 lg:flex">
          <label htmlFor="desktop-search-sort" className="text-xs text-slate-600">
            Sắp xếp:
          </label>
          <select
            id="desktop-search-sort"
            value={state.sort}
            onChange={(e) => void setState({ sort: e.target.value, cursor: '' })}
            className="h-9 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-800 focus:border-[#047857] focus:outline-none"
          >
            {SORT_OPTIONS.filter(
              (opt) => opt.value !== 'nearest' || Boolean(state.origin)
            ).map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {activeTags.length > 0 ? (
        <div className="flex flex-wrap items-center gap-1.5">
          {activeTags.map((tag) => (
            <button
              key={tag.key}
              type="button"
              onClick={tag.clear}
              className="inline-flex items-center gap-1 rounded-md border border-zinc-200 bg-white px-2 py-1 text-[11px] font-medium text-zinc-700 hover:border-zinc-300 hover:bg-zinc-50 cursor-pointer"
            >
              <span>{tag.label}</span>
              <X className="h-3 w-3 text-zinc-400" />
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
