'use client';

import React from 'react';
import { useQueryStates } from 'nuqs';
import { RotateCcw } from 'lucide-react';
import type { HanoiDistrict } from '@/lib/constants/locations';
import { SearchFilterFormBody } from '@/components/search/SearchFilterFormBody';
import {
  countActiveFilters,
  createResetSearchFilters,
  searchParsers,
  type SearchCategoryFacet,
  type SearchFilterState,
} from '@/components/search/search-filter-params';

export {
  type SearchCategoryFacet,
  type SearchFilterState,
} from '@/components/search/search-filter-params';
export {
  RadiusQuickFilterBar,
  SearchSortAndCountControl,
} from '@/components/search/RadiusQuickFilterBar';
export { MobileSearchFilterBar } from '@/components/search/MobileSearchFilterDrawer';
export { ActiveFilterChipsBar } from '@/components/search/ActiveSearchFilterChips';

/**
 * Desktop Sticky Faceted Filter Sidebar — dùng chung `<SearchFilterFormBody />` với Mobile Drawer.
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

  const activeCount = countActiveFilters(state);

  const patch = (next: Partial<SearchFilterState>) => {
    void setState({ ...next, origin: '', cursor: '' });
  };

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
    void setState(createResetSearchFilters(state.q));
  };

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

      <SearchFilterFormBody
        mode="desktop"
        state={state}
        categories={categories}
        districtCounts={districtCounts}
        totalAllDistricts={totalAllDistricts}
        onPatch={patch}
        onSelectDistrict={selectDistrict}
      />
    </aside>
  );
}
