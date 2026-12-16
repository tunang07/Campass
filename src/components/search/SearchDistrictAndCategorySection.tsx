'use client';

import React, { useMemo, useState } from 'react';
import { getCategoryLabel } from '@/lib/constants/categories';
import { getLandmarkDistrictBySlug } from '@/lib/constants/hanoi-slug-map';
import {
  HANOI_DISTRICTS,
  HANOI_DISTRICT_LABELS,
  PRIORITY_HANOI_DISTRICTS,
  type HanoiDistrict,
} from '@/lib/constants/locations';
import { cn } from '@/lib/utils';
import { CustomRadioDot } from '@/components/search/SearchFilterPrimitives';
import {
  filterDefaultStudentCategories,
  resolveActiveLandmark,
  type SearchCategoryFacet,
  type SearchFilterState,
} from '@/components/search/search-filter-params';

export function SearchDistrictAndCategorySection({
  state,
  categories,
  mode,
  districtCounts,
  totalAllDistricts,
  onPatch,
  onSelectDistrict,
}: {
  state: SearchFilterState;
  categories: SearchCategoryFacet[];
  mode: 'desktop' | 'mobile';
  districtCounts?: Record<string, number>;
  totalAllDistricts?: number;
  onPatch: (next: Partial<SearchFilterState>) => void;
  onSelectDistrict: (dist: HanoiDistrict | '') => void;
}): React.JSX.Element {
  const [showZeroDistricts, setShowZeroDistricts] = useState(false);

  const activeLandmark = resolveActiveLandmark(state);
  const landmarkDistrict = getLandmarkDistrictBySlug(activeLandmark);
  const highlightedDistrict = (state.district ||
    landmarkDistrict ||
    '') as HanoiDistrict | '';
  const visibleCategories = useMemo(
    () => filterDefaultStudentCategories(categories),
    [categories]
  );

  const { activeDistrictList, zeroPriorityDistrictList } = useMemo(() => {
    const counts = districtCounts ?? {};
    const allCandidates = Array.from(
      new Set<HanoiDistrict>([
        ...PRIORITY_HANOI_DISTRICTS,
        ...HANOI_DISTRICTS.filter(
          (d) => (counts[d] ?? 0) > 0 || highlightedDistrict === d
        ),
      ])
    );

    const withListings = allCandidates.filter(
      (d) => (counts[d] ?? 0) > 0 || highlightedDistrict === d
    );
    const withoutListings = PRIORITY_HANOI_DISTRICTS.filter(
      (d) => (counts[d] ?? 0) === 0 && highlightedDistrict !== d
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

  return (
    <>
      <div className="space-y-1">
        <p className="text-xs font-semibold text-[#1C1917]">Khu vực Hà Nội</p>
        {mode === 'mobile' ? (
          <select
            aria-label="Chọn khu vực Hà Nội"
            value={state.district}
            onChange={(e) =>
              onSelectDistrict((e.target.value || '') as HanoiDistrict | '')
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
        ) : (
          <div
            role="radiogroup"
            aria-label="Chọn khu vực Hà Nội"
            className="space-y-0.5"
          >
            <button
              type="button"
              role="radio"
              aria-checked={!highlightedDistrict}
              onClick={() => onSelectDistrict('')}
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
              {typeof totalAllDistricts === 'number' ? (
                <span className="shrink-0 text-[11px] font-medium text-[#78716C] tabular-nums">
                  {totalAllDistricts}
                </span>
              ) : null}
            </button>

            {displayedDistricts.map((dist) => {
              const isExplicitDistrict = state.district === dist;
              const isLandmarkSynced =
                !state.district && landmarkDistrict === dist;
              const selected = isExplicitDistrict || isLandmarkSynced;
              const qty = districtCounts?.[dist] ?? 0;
              return (
                <button
                  key={dist}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => onSelectDistrict(dist)}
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
                    <span className="truncate">
                      {HANOI_DISTRICT_LABELS[dist]}
                    </span>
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
        )}
      </div>

      <div className="space-y-1 border-t border-[#E7E5E0] pt-2.5">
        <p className="text-xs font-semibold text-[#1C1917]">Danh mục</p>
        {mode === 'mobile' ? (
          <select
            aria-label="Chọn danh mục sản phẩm"
            value={state.category}
            onChange={(e) => onPatch({ category: e.target.value })}
            className="h-11 w-full rounded-lg border border-[#E7E5E0] bg-white px-3 text-sm text-[#1C1917]"
          >
            <option value="">Tất cả danh mục</option>
            {visibleCategories.map((cat) => (
              <option key={cat.slug} value={cat.slug}>
                {getCategoryLabel(cat.slug, cat.name)}
              </option>
            ))}
          </select>
        ) : (
          <div
            role="radiogroup"
            aria-label="Chọn danh mục sản phẩm"
            className="space-y-0.5"
          >
            <button
              type="button"
              role="radio"
              aria-checked={!state.category}
              onClick={() => onPatch({ category: '' })}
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
              return (
                <button
                  key={cat.slug}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() =>
                    onPatch({ category: selected ? '' : cat.slug })
                  }
                  className={cn(
                    'group flex w-full cursor-pointer items-center gap-2 rounded-lg px-2 py-1 text-left text-xs leading-5 transition-colors',
                    selected
                      ? 'bg-[#ECFDF5] font-semibold text-[#065F46]'
                      : 'text-[#57534E] hover:bg-[#F5F3EE] hover:text-[#1C1917]'
                  )}
                >
                  <CustomRadioDot checked={selected} />
                  <span className="truncate">
                    {getCategoryLabel(cat.slug, cat.name)}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </>
  );
}
