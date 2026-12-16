'use client';

import React, { useEffect, useState } from 'react';
import { useQueryStates } from 'nuqs';
import { Search, SlidersHorizontal, X } from 'lucide-react';
import { getCategoryLabel } from '@/lib/constants/categories';
import { getLandmarkDistrictBySlug } from '@/lib/constants/hanoi-slug-map';
import {
  HANOI_DISTRICT_LABELS,
  type HanoiDistrict,
} from '@/lib/constants/locations';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerTitle,
} from '@/components/ui/drawer';
import { SearchFilterFormBody } from '@/components/search/SearchFilterFormBody';
import {
  SORT_OPTIONS,
  countActiveFilters,
  createResetSearchFilters,
  isSearchFilterDraftDirty,
  resolveActiveLandmark,
  searchParsers,
  type SearchCategoryFacet,
  type SearchFilterState,
} from '@/components/search/search-filter-params';

/**
 * Mobile Filter Chips + Bottom Sheet dùng chung `<SearchFilterFormBody />` và primitive `ui/drawer.tsx`.
 * Vá UX CTA: khi bộ lọc nháp thay đổi (`isDirty`), nút hiển thị "Áp dụng bộ lọc mới" thay vì con số kết quả cũ.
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
  const isDirty = isSearchFilterDraftDirty(draft, state);

  return (
    <div className="space-y-2 lg:hidden">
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

      <Drawer open={sheetOpen} onOpenChange={setSheetOpen}>
        <DrawerContent
          unstyledBody
          className="max-h-[85dvh] rounded-t-2xl border-[#E7E5E0]"
        >
          <div className="flex items-center justify-between border-b border-[#E7E5E0] px-4 py-3">
            <DrawerTitle className="text-sm font-semibold text-[#1C1917]">
              Bộ lọc tìm kiếm
            </DrawerTitle>
            <DrawerDescription className="sr-only">
              Chọn khu vực, danh mục, khoảng giá và tình trạng sản phẩm
            </DrawerDescription>
            <button
              type="button"
              onClick={() => setSheetOpen(false)}
              aria-label="Đóng bộ lọc"
              className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg text-[#78716C] hover:bg-[#F5F3EE]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
            <SearchFilterFormBody
              mode="mobile"
              state={draft}
              categories={categories}
              onPatch={(next) => setDraft((prev) => ({ ...prev, ...next }))}
              onSelectDistrict={(dist) =>
                setDraft((prev) => ({
                  ...prev,
                  district: dist,
                  landmark: '',
                  origin: '',
                  radius: '',
                  sort: prev.sort === 'nearest' ? 'newest' : prev.sort,
                }))
              }
            />
          </div>

          <div className="bottom-safe flex shrink-0 items-center gap-2.5 border-t border-[#E7E5E0] bg-white px-4 py-3">
            <Button
              type="button"
              variant="outline"
              onClick={() => setDraft(createResetSearchFilters(state.q))}
              className="shrink-0"
            >
              Đặt lại
            </Button>
            <Button type="button" onClick={applyDraft} className="flex-1">
              {isDirty ? 'Áp dụng bộ lọc mới' : `Xem ${resultCount} kết quả`}
            </Button>
          </div>
        </DrawerContent>
      </Drawer>
    </div>
  );
}
