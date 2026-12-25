'use client';

import React from 'react';
import { X } from 'lucide-react';
import { HANOI_UNIVERSITIES } from '@/lib/constants/academics';
import { CAMPASS_CATEGORIES } from '@/lib/constants/categories';
import {
  HANOI_DISTRICTS,
  HANOI_DISTRICT_LABELS,
  type HanoiDistrict,
} from '@/lib/constants/locations';

export interface WantedBoardFilterValues {
  district?: HanoiDistrict;
  universityCode?: string;
  categorySlug?: string;
  q?: string;
}

/**
 * Xây URL lọc cho `/wanted` luôn bảo toàn tham số `?q=` (Prompt 05).
 */
export function buildWantedFilterUrl(
  filters: WantedBoardFilterValues,
  next: Partial<{
    district: string;
    uni: string;
    category: string;
    q: string;
    cursor: string;
  }>
): string {
  const qs = new URLSearchParams();
  const dist =
    next.district !== undefined ? next.district : (filters.district ?? '');
  const uni =
    next.uni !== undefined ? next.uni : (filters.universityCode ?? '');
  const cat =
    next.category !== undefined ? next.category : (filters.categorySlug ?? '');
  const q = next.q !== undefined ? next.q.trim() : (filters.q?.trim() ?? '');
  if (dist) qs.set('district', dist);
  if (uni) qs.set('uni', uni);
  if (cat) qs.set('category', cat);
  if (q) qs.set('q', q);
  if (next.cursor) qs.set('cursor', next.cursor);
  return qs.toString() ? `/wanted?${qs.toString()}` : '/wanted';
}

export function WantedFilterBar({
  filters,
  onNavigate,
}: {
  filters: WantedBoardFilterValues;
  onNavigate: (url: string) => void;
}): React.JSX.Element {
  const activeQuery = filters.q?.trim() ?? '';

  return (
    <div className="surface-card space-y-2.5 rounded-xl p-3">
      <div className="grid gap-2.5 sm:grid-cols-3">
        <select
          aria-label="Lọc theo khu vực Hà Nội"
          value={filters.district ?? ''}
          onChange={(e) =>
            onNavigate(
              buildWantedFilterUrl(filters, {
                district: e.target.value,
                cursor: '',
              })
            )
          }
          className="h-11 rounded-lg border border-[#E7E5E0] bg-white px-3 text-base font-medium text-[#1C1917] focus:border-[#065F46] focus:outline-none sm:h-10 sm:text-xs"
        >
          <option value="">Tất cả khu vực Hà Nội</option>
          {HANOI_DISTRICTS.map((dist) => (
            <option key={dist} value={dist}>
              {HANOI_DISTRICT_LABELS[dist]}
            </option>
          ))}
        </select>

        <select
          aria-label="Lọc theo trường Đại học"
          value={filters.universityCode ?? ''}
          onChange={(e) =>
            onNavigate(
              buildWantedFilterUrl(filters, { uni: e.target.value, cursor: '' })
            )
          }
          className="h-11 rounded-lg border border-[#E7E5E0] bg-white px-3 text-base font-medium text-[#1C1917] focus:border-[#065F46] focus:outline-none sm:h-10 sm:text-xs"
        >
          <option value="">Tất cả trường Đại học</option>
          {HANOI_UNIVERSITIES.map((u) => (
            <option key={u.code} value={u.code}>
              {u.shortName}
            </option>
          ))}
        </select>

        <select
          aria-label="Lọc theo danh mục"
          value={filters.categorySlug ?? ''}
          onChange={(e) =>
            onNavigate(
              buildWantedFilterUrl(filters, {
                category: e.target.value,
                cursor: '',
              })
            )
          }
          className="h-11 rounded-lg border border-[#E7E5E0] bg-white px-3 text-base font-medium text-[#1C1917] focus:border-[#065F46] focus:outline-none sm:h-10 sm:text-xs"
        >
          <option value="">Tất cả danh mục</option>
          {CAMPASS_CATEGORIES.map((c) => (
            <option key={c.slug} value={c.slug}>
              {c.name}
            </option>
          ))}
        </select>
      </div>

      {activeQuery ? (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="text-[#57534E]">Đang tìm từ khóa:</span>
          <button
            type="button"
            onClick={() =>
              onNavigate(buildWantedFilterUrl(filters, { q: '', cursor: '' }))
            }
            className="inline-flex min-h-8 cursor-pointer items-center gap-1.5 rounded-full border border-emerald-200 bg-[#ECFDF5] px-3 py-1 font-medium text-[#065F46] hover:bg-emerald-100"
          >
            <span>&ldquo;{activeQuery}&rdquo;</span>
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ) : null}
    </div>
  );
}
