import {
  CATEGORY_VISUALS,
  getCategoryVisual,
  type CategoryVisualSpec,
} from '@/lib/constants/categories';
import {
  HANOI_LANDMARKS_SEED,
  type HanoiDistrict,
  type SeedLandmarkItem,
} from '@/lib/constants/hanoi';
import {
  HANOI_CAMPUS_CLUSTERS,
  getCampusClusterByDistrict,
  getCampusClusterBySlug,
  type CampusClusterConfig,
  type CampusClusterSlug,
} from '@/lib/constants/locations';
import { stripVietnameseDiacritics } from '@/lib/utils';

export {
  CATEGORY_VISUALS,
  HANOI_CAMPUS_CLUSTERS,
  getCampusClusterByDistrict,
  getCampusClusterBySlug,
  getCategoryVisual,
  type CampusClusterConfig,
  type CampusClusterSlug,
  type CategoryVisualSpec,
};

/**
 * 32 Trường Đại học & THPT Hà Nội đọc trực tiếp từ bộ constant cục bộ (0ms client search, không bao giờ lỗi trắng màn hình).
 */
export interface LocalSchoolOption {
  slug: string;
  name: string;
  shortName: string;
  district: HanoiDistrict;
  landmarkType: 'UNIVERSITY' | 'HIGH_SCHOOL';
  searchNormalized: string;
  popularChipLabel?: string;
}

const POPULAR_CHIP_MAP: Record<string, string> = {
  'dh-bach-khoa-hust': 'BKHN (HUST)',
  'dh-kinh-te-quoc-dan-neu': 'NEU',
  'dh-fpt-hoa-lac': 'FPT Hòa Lạc',
  'dhqghn-xuan-thuy-vnu': 'ĐHQGHN',
  'hv-buu-chinh-vien-thong-ptit': 'PTIT',
  'dh-xay-dung-huce': 'HUCE (Xây Dựng)',
};

export const LOCAL_HANOI_SCHOOLS: LocalSchoolOption[] = HANOI_LANDMARKS_SEED.filter(
  (lm): lm is SeedLandmarkItem & { landmarkType: 'UNIVERSITY' | 'HIGH_SCHOOL' } =>
    lm.landmarkType === 'UNIVERSITY' || lm.landmarkType === 'HIGH_SCHOOL'
).map((lm) => ({
  slug: lm.slug,
  name: lm.name,
  shortName: lm.shortName,
  district: lm.district,
  landmarkType: lm.landmarkType,
  popularChipLabel: POPULAR_CHIP_MAP[lm.slug],
  searchNormalized: stripVietnameseDiacritics(
    `${lm.name} ${lm.shortName} ${lm.slug.replace(/-/g, ' ')} ${POPULAR_CHIP_MAP[lm.slug] ?? ''}`
  ).toLowerCase(),
}));

export const POPULAR_SCHOOL_CHIPS: LocalSchoolOption[] = [
  'dh-bach-khoa-hust',
  'dh-kinh-te-quoc-dan-neu',
  'dh-fpt-hoa-lac',
  'dhqghn-xuan-thuy-vnu',
  'hv-buu-chinh-vien-thong-ptit',
  'dh-xay-dung-huce',
]
  .map((slug) => LOCAL_HANOI_SCHOOLS.find((s) => s.slug === slug))
  .filter((s): s is LocalSchoolOption => Boolean(s));
