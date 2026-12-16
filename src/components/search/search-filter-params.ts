import { parseAsString } from 'nuqs';
import { getQuickRadiusAnchorBySlug } from '@/lib/constants/academics-light';
import { CATEGORY_BY_SLUG } from '@/lib/constants/categories';
import { getLandmarkDistrictBySlug } from '@/lib/constants/hanoi-slug-map';
import { HANOI_DISTRICT_LABELS } from '@/lib/constants/locations';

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

export const searchParsers = {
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

export const CONDITION_OPTIONS = [
  { value: 'LIKE_NEW', label: 'Như mới 95%+' },
  { value: 'GOOD', label: 'Còn tốt' },
  { value: 'FAIR', label: 'Khá ổn' },
  { value: 'WELL_USED', label: 'Đã dùng nhiều' },
] as const;

export const EXAM_TAGS = ['HSA', 'TSA', 'IELTS', 'THPTQG'] as const;

export const SORT_OPTIONS = [
  { value: 'newest', label: 'Mới nhất' },
  { value: 'nearest', label: 'Gần nhất' },
  { value: 'price_asc', label: 'Giá thấp đến cao' },
  { value: 'price_desc', label: 'Giá cao đến thấp' },
] as const;

export function resolveActiveLandmark(state: SearchFilterState): string {
  return state.landmark || state.origin;
}

export function getLandmarkDisplayLabel(slug: string): string {
  const quickAnchor = getQuickRadiusAnchorBySlug(slug);
  if (quickAnchor) {
    return quickAnchor.label;
  }
  const district = getLandmarkDistrictBySlug(slug);
  if (district) {
    return HANOI_DISTRICT_LABELS[district];
  }
  return slug;
}

export function filterDefaultStudentCategories(
  categories: SearchCategoryFacet[]
): SearchCategoryFacet[] {
  return categories.filter((cat) => {
    const def = CATEGORY_BY_SLUG[cat.slug];
    return def
      ? def.showInStorefrontNav
      : cat.slug !== 'phuong-tien-dang-ky-18-plus';
  });
}

export function countActiveFilters(state: SearchFilterState): number {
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

export function createResetSearchFilters(keepQuery = ''): SearchFilterState {
  return {
    q: keepQuery,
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
  };
}

/**
 * So sánh trạng thái bộ lọc nháp (Mobile Drawer) với bộ lọc URL hiện tại
 * để tránh hiển thị con số `resultCount` cũ khi người dùng đã thay đổi lựa chọn.
 */
export function isSearchFilterDraftDirty(
  draft: SearchFilterState,
  applied: SearchFilterState
): boolean {
  return (
    draft.district !== applied.district ||
    resolveActiveLandmark(draft) !== resolveActiveLandmark(applied) ||
    draft.radius !== applied.radius ||
    draft.category !== applied.category ||
    draft.giveaway !== applied.giveaway ||
    draft.minPrice !== applied.minPrice ||
    draft.maxPrice !== applied.maxPrice ||
    draft.condition !== applied.condition ||
    draft.exam !== applied.exam ||
    draft.edu !== applied.edu ||
    draft.sort !== applied.sort
  );
}
