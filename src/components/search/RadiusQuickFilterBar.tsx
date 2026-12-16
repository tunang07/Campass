'use client';

import React from 'react';
import { useQueryStates } from 'nuqs';
import { MapPin } from 'lucide-react';
import {
  QUICK_RADIUS_ANCHOR_SLUGS,
  QUICK_RADIUS_KM_OPTIONS,
} from '@/lib/constants/academics-light';
import { cn } from '@/lib/utils';
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import {
  SORT_OPTIONS,
  resolveActiveLandmark,
  searchParsers,
} from '@/components/search/search-filter-params';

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
