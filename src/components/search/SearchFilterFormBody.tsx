'use client';

import React, { useEffect, useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import type { HanoiDistrict } from '@/lib/constants/locations';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { SearchDistrictAndCategorySection } from '@/components/search/SearchDistrictAndCategorySection';
import {
  CustomCheckboxBox,
  FilterAccordionSection,
} from '@/components/search/SearchFilterPrimitives';
import {
  CONDITION_OPTIONS,
  EXAM_TAGS,
  SORT_OPTIONS,
  resolveActiveLandmark,
  type SearchCategoryFacet,
  type SearchFilterState,
} from '@/components/search/search-filter-params';

/**
 * Thân biểu mẫu lọc duy nhất dùng chung cho cả Sidebar Desktop và Bottom Sheet Mobile.
 */
export function SearchFilterFormBody({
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
  const [minInput, setMinInput] = useState(state.minPrice);
  const [maxInput, setMaxInput] = useState(state.maxPrice);

  useEffect(() => {
    setMinInput(state.minPrice);
    setMaxInput(state.maxPrice);
  }, [state.minPrice, state.maxPrice]);

  const activeLandmark = resolveActiveLandmark(state);
  const availableSorts = SORT_OPTIONS.filter(
    (opt) => opt.value !== 'nearest' || Boolean(activeLandmark)
  );

  const hasPriceFilter =
    state.giveaway === '1' || Boolean(state.minPrice) || Boolean(state.maxPrice);
  const priceBadge =
    state.giveaway === '1'
      ? 'Tặng 0đ'
      : state.minPrice || state.maxPrice
        ? 'Đang lọc'
        : undefined;

  return (
    <div className={cn(mode === 'mobile' ? 'space-y-4' : 'space-y-3')}>
      {mode === 'mobile' ? (
        <div className="space-y-2">
          <p className="text-xs font-semibold text-[#1C1917]">Sắp xếp</p>
          <div className="grid grid-cols-2 gap-1.5">
            {availableSorts.map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => onPatch({ sort: opt.value })}
                className={cn(
                  'h-10 cursor-pointer rounded-lg border px-2 text-xs font-medium',
                  state.sort === opt.value
                    ? 'border-[#065F46] bg-[#065F46] text-white'
                    : 'border-[#E7E5E0] bg-white text-[#57534E]'
                )}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      ) : null}

      <SearchDistrictAndCategorySection
        state={state}
        categories={categories}
        mode={mode}
        districtCounts={districtCounts}
        totalAllDistricts={totalAllDistricts}
        onPatch={onPatch}
        onSelectDistrict={onSelectDistrict}
      />

      <FilterAccordionSection
        title="Tình trạng"
        defaultOpen
        hasActiveValue={Boolean(state.condition)}
        activeBadge={
          CONDITION_OPTIONS.find((c) => c.value === state.condition)?.label
        }
      >
        <div
          role="group"
          aria-label="Lọc theo tình trạng"
          className={cn(
            mode === 'mobile' ? 'grid grid-cols-2 gap-1.5' : 'space-y-0.5'
          )}
        >
          {CONDITION_OPTIONS.map((opt) => {
            const selected = state.condition === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                role="checkbox"
                aria-checked={selected}
                onClick={() =>
                  onPatch({ condition: selected ? '' : opt.value })
                }
                className={cn(
                  'group flex w-full cursor-pointer items-center gap-2 rounded-lg text-left text-xs transition-colors',
                  mode === 'mobile' ? 'h-10 border px-2.5' : 'px-2 py-1',
                  selected
                    ? 'border-[#065F46] bg-[#ECFDF5] font-semibold text-[#065F46]'
                    : 'border-[#E7E5E0] text-[#57534E] hover:bg-[#F5F3EE] hover:text-[#1C1917]'
                )}
              >
                <CustomCheckboxBox checked={selected} />
                <span className="truncate">{opt.label}</span>
              </button>
            );
          })}
        </div>
      </FilterAccordionSection>

      <FilterAccordionSection
        title="Giá tham khảo"
        defaultOpen={mode === 'mobile'}
        hasActiveValue={hasPriceFilter}
        activeBadge={priceBadge}
      >
        <div className="space-y-2.5">
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() =>
                onPatch({
                  giveaway: state.giveaway === '1' ? '' : '1',
                  minPrice: '',
                  maxPrice: '',
                })
              }
              className={cn(
                'cursor-pointer rounded-md border px-2.5 py-1 text-[11px] font-medium transition-colors',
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
                onPatch({
                  giveaway: '',
                  minPrice: '',
                  maxPrice: state.maxPrice === '100000' ? '' : '100000',
                })
              }
              className={cn(
                'cursor-pointer rounded-md border px-2.5 py-1 text-[11px] font-medium transition-colors',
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
                onPatch({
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
                'cursor-pointer rounded-md border px-2.5 py-1 text-[11px] font-medium transition-colors',
                state.minPrice === '100000' && state.maxPrice === '300000'
                  ? 'border-[#065F46] bg-[#ECFDF5] font-semibold text-[#065F46]'
                  : 'border-[#E7E5E0] bg-white text-[#57534E] hover:border-[#D6D3CD] hover:bg-[#FAF9F6]'
              )}
            >
              100k – 300k
            </button>
          </div>

          {mode === 'mobile' ? (
            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                inputMode="numeric"
                value={state.minPrice}
                onChange={(e) =>
                  onPatch({
                    giveaway: '',
                    minPrice: e.target.value.replace(/\D/g, ''),
                  })
                }
                placeholder="Giá từ (đ)"
                className="h-11 rounded-lg border border-[#E7E5E0] px-3 text-sm text-[#1C1917] tabular-nums"
              />
              <input
                type="text"
                inputMode="numeric"
                value={state.maxPrice}
                onChange={(e) =>
                  onPatch({
                    giveaway: '',
                    maxPrice: e.target.value.replace(/\D/g, ''),
                  })
                }
                placeholder="Giá đến (đ)"
                className="h-11 rounded-lg border border-[#E7E5E0] px-3 text-sm text-[#1C1917] tabular-nums"
              />
            </div>
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                onPatch({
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
          )}
        </div>
      </FilterAccordionSection>

      <FilterAccordionSection
        title="Kỳ thi"
        defaultOpen={mode === 'mobile'}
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
                onClick={() => onPatch({ exam: selected ? '' : tag })}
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

      <div className="border-t border-[#E7E5E0] pt-2.5">
        <button
          type="button"
          role="checkbox"
          aria-checked={state.edu === '1'}
          onClick={() => onPatch({ edu: state.edu === '1' ? '' : '1' })}
          className={cn(
            'group flex w-full cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs transition-colors',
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
    </div>
  );
}
