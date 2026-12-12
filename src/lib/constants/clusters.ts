import {
  HANOI_LANDMARKS_SEED,
  type HanoiDistrict,
  type SeedLandmarkItem,
} from '@/lib/constants/hanoi';
import { stripVietnameseDiacritics } from '@/lib/utils';

export type CampusClusterSlug =
  | 'all'
  | 'bach-kinh-xay'
  | 'hoa-lac'
  | 'cau-giay'
  | 'dong-da'
  | 'ha-dong'
  | 'gia-lam';

export interface CampusClusterConfig {
  slug: CampusClusterSlug;
  shortLabel: string;
  label: string;
  schoolsSummary: string;
  district: HanoiDistrict | null;
  isPilot?: boolean;
  hotKeywords: string[];
}

export const HANOI_CAMPUS_CLUSTERS: CampusClusterConfig[] = [
  {
    slug: 'all',
    shortLabel: 'Toàn Hà Nội',
    label: 'Tất cả cụm trường Hà Nội',
    schoolsSummary: '12 quận nội thành, Hòa Lạc & Gia Lâm',
    district: null,
    hotKeywords: ['Giải tích 1', 'Quạt cây', 'Bàn gấp', 'Tặng 0đ', 'MI1111'],
  },
  {
    slug: 'bach-kinh-xay',
    shortLabel: 'Bách – Kinh – Xây',
    label: 'Cụm Bách – Kinh – Xây',
    schoolsSummary: 'HUST • NEU • HUCE (Hai Bà Trưng)',
    district: 'HAI_BA_TRUNG',
    isPilot: true,
    hotKeywords: ['Giải tích 1', 'MI1111', 'IT3011', 'Kinh tế vi mô', 'Quạt lửng'],
  },
  {
    slug: 'hoa-lac',
    shortLabel: 'Hòa Lạc (FPT • ĐHQG)',
    label: 'Khu Đô thị ĐH Hòa Lạc',
    schoolsSummary: 'ĐH FPT • ĐHQGHN Hòa Lạc (Thạch Thất)',
    district: 'THACH_THAT',
    isPilot: true,
    hotKeywords: ['Đèn bàn học', 'Quạt lửng', 'Bàn gấp', 'Combo KTX', 'Ấm siêu tốc'],
  },
  {
    slug: 'cau-giay',
    shortLabel: 'Cầu Giấy – ĐHQG',
    label: 'Cụm Cầu Giấy – Xuân Thủy',
    schoolsSummary: 'ĐHQGHN • HNUE • AJC • TMU • Ams',
    district: 'CAU_GIAY',
    hotKeywords: ['Casio 580', 'IELTS', 'Ôn HSA', 'Bàn học', 'Tặng 0đ'],
  },
  {
    slug: 'dong-da',
    shortLabel: 'Chùa Láng – Tây Sơn',
    label: 'Cụm Chùa Láng – Tây Sơn',
    schoolsSummary: 'FTU • DAV • HLU • TLU • BAV • HMU',
    district: 'DONG_DA',
    hotKeywords: ['Giáo trình Luật', 'IELTS', 'Kinh tế', 'Xe đạp', 'Đèn học'],
  },
  {
    slug: 'ha-dong',
    shortLabel: 'Hà Đông – Nguyễn Trãi',
    label: 'Cụm Hà Đông – Nguyễn Trãi',
    schoolsSummary: 'PTIT • HAU • HANU • Phenikaa',
    district: 'HA_DONG',
    hotKeywords: ['Đồ vẽ kỹ thuật', 'PTIT', 'Bàn gấp', 'Quạt cây', 'Combo trọ'],
  },
  {
    slug: 'gia-lam',
    shortLabel: 'Gia Lâm (VNUA • VinUni)',
    label: 'Cụm Gia Lâm – Trâu Quỳ',
    schoolsSummary: 'VNUA • VinUni (Ocean Park)',
    district: 'GIA_LAM',
    hotKeywords: ['Xe đạp', 'Tủ vải', 'Nồi cơm', 'Giáo trình', 'Tặng 0đ'],
  },
];

export function getCampusClusterBySlug(
  slug: string | null | undefined
): CampusClusterConfig {
  return (
    HANOI_CAMPUS_CLUSTERS.find((c) => c.slug === slug) ??
    HANOI_CAMPUS_CLUSTERS[0]!
  );
}

export function getCampusClusterByDistrict(
  district: HanoiDistrict | null | undefined
): CampusClusterConfig {
  if (!district) return HANOI_CAMPUS_CLUSTERS[0]!;
  return (
    HANOI_CAMPUS_CLUSTERS.find((c) => c.district === district) ??
    HANOI_CAMPUS_CLUSTERS[0]!
  );
}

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

/**
 * Bản đồ màu sắc Squircle Icon chuẩn MISA AMIS & Tiki cho từng danh mục CamPass.
 */
export interface CategoryVisualSpec {
  shortName: string;
  iconBg: string;
  iconText: string;
  ringActive: string;
}

export const CATEGORY_VISUALS: Record<string, CategoryVisualSpec> = {
  'giao-trinh-dai-hoc': {
    shortName: 'Giáo trình & Đề cương',
    iconBg: 'bg-emerald-50',
    iconText: 'text-emerald-700',
    ringActive: 'ring-emerald-500/30 border-emerald-500 bg-emerald-50/70',
  },
  'on-thi-thpt-ielts-hsa-tsa': {
    shortName: 'Ôn thi THPT • IELTS',
    iconBg: 'bg-indigo-50',
    iconText: 'text-indigo-700',
    ringActive: 'ring-indigo-500/30 border-indigo-500 bg-indigo-50/70',
  },
  'dung-cu-hoc-tap-casio': {
    shortName: 'Dụng cụ học tập',
    iconBg: 'bg-sky-50',
    iconText: 'text-sky-700',
    ringActive: 'ring-sky-500/30 border-sky-500 bg-sky-50/70',
  },
  'noi-that-phong-tro': {
    shortName: 'Bàn ghế & Nội thất',
    iconBg: 'bg-amber-50',
    iconText: 'text-amber-700',
    ringActive: 'ring-amber-500/30 border-amber-500 bg-amber-50/70',
  },
  'dien-gia-dung-sinh-vien': {
    shortName: 'Đồ điện & Gia dụng',
    iconBg: 'bg-orange-50',
    iconText: 'text-orange-700',
    ringActive: 'ring-orange-500/30 border-orange-500 bg-orange-50/70',
  },
  'phu-kien-cong-nghe': {
    shortName: 'Phụ kiện công nghệ',
    iconBg: 'bg-violet-50',
    iconText: 'text-violet-700',
    ringActive: 'ring-violet-500/30 border-violet-500 bg-violet-50/70',
  },
  'xe-dap-di-hoc': {
    shortName: 'Xe đạp & Di chuyển',
    iconBg: 'bg-teal-50',
    iconText: 'text-teal-700',
    ringActive: 'ring-teal-500/30 border-teal-500 bg-teal-50/70',
  },
  'thoi-trang-dong-phuc': {
    shortName: 'Thời trang & KTX',
    iconBg: 'bg-pink-50',
    iconText: 'text-pink-700',
    ringActive: 'ring-pink-500/30 border-pink-500 bg-pink-50/70',
  },
  'thiet-bi-gia-tri-cao-18-plus': {
    shortName: 'Laptop & Máy ảnh',
    iconBg: 'bg-blue-50',
    iconText: 'text-blue-700',
    ringActive: 'ring-blue-500/30 border-blue-500 bg-blue-50/70',
  },
  'phuong-tien-dang-ky-18-plus': {
    shortName: 'Xe máy >50cc (18+)',
    iconBg: 'bg-slate-100',
    iconText: 'text-slate-700',
    ringActive: 'ring-slate-500/30 border-slate-500 bg-slate-100',
  },
};

export function getCategoryVisual(slug: string, fallbackName: string): CategoryVisualSpec {
  return (
    CATEGORY_VISUALS[slug] ?? {
      shortName: fallbackName,
      iconBg: 'bg-slate-100',
      iconText: 'text-slate-700',
      ringActive: 'ring-emerald-500/30 border-emerald-500 bg-emerald-50/70',
    }
  );
}
