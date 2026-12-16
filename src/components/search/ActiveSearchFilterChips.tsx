'use client';

import React from 'react';
import { useQueryStates } from 'nuqs';
import { X } from 'lucide-react';
import { getCategoryLabel } from '@/lib/constants/categories';
import {
  HANOI_DISTRICT_LABELS,
  type HanoiDistrict,
} from '@/lib/constants/locations';
import {
  CONDITION_OPTIONS,
  getLandmarkDisplayLabel,
  resolveActiveLandmark,
  searchParsers,
  type SearchCategoryFacet,
} from '@/components/search/search-filter-params';

/**
 * Thanh chips bộ lọc đang áp dụng — CHỈ hiển thị khi có ít nhất 1 bộ lọc.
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
    const fmt = (raw: string) =>
      new Intl.NumberFormat('vi-VN').format(Number(raw));
    activeTags.push({
      key: 'price',
      label: `Giá: ${state.minPrice ? `${fmt(state.minPrice)}đ` : '0đ'} – ${state.maxPrice ? `${fmt(state.maxPrice)}đ` : '∞'}`,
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
