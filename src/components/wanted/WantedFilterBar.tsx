'use client';

import React from 'react';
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
  return (
    <div className="surface-card grid gap-2.5 rounded-xl p-3 sm:grid-cols-3">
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
        className="h-10 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-800 focus:border-[#047857] focus:outline-none"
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
        className="h-10 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-800 focus:border-[#047857] focus:outline-none"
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
        className="h-10 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-800 focus:border-[#047857] focus:outline-none"
      >
        <option value="">Tất cả danh mục</option>
        {CAMPASS_CATEGORIES.map((c) => (
          <option key={c.slug} value={c.slug}>
            {c.name}
          </option>
        ))}
      </select>
    </div>
  );
}
