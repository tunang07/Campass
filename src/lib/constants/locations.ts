export const HANOI_DISTRICTS = [
  // 12 Quận nội thành Hà Nội
  'CAU_GIAY',
  'DONG_DA',
  'HAI_BA_TRUNG',
  'THANH_XUAN',
  'NAM_TU_LIEM',
  'BAC_TU_LIEM',
  'BA_DINH',
  'HOAN_KIEM',
  'HOANG_MAI',
  'TAY_HO',
  'LONG_BIEN',
  'HA_DONG',
  // Tổ hợp ĐH Hòa Lạc & các huyện/thị xã có cụm trường lớn
  'THACH_THAT',
  'GIA_LAM',
  'DONG_ANH',
  'THANH_TRI',
  'HOAI_DUC',
  'SOC_SON',
  'CHUONG_MY',
  'SON_TAY',
] as const;

export type HanoiDistrict = (typeof HANOI_DISTRICTS)[number];

/**
 * Single Source of Truth (SSOT) cho tên hiển thị khu vực trên toàn ứng dụng:
 * Header Dropdown, Sidebar Tìm kiếm, Active Filter Chips, Form Đăng tin và Hồ sơ.
 */
export const HANOI_DISTRICT_LABELS: Record<HanoiDistrict, string> = {
  CAU_GIAY: 'Cầu Giấy',
  DONG_DA: 'Đống Đa',
  HAI_BA_TRUNG: 'Hai Bà Trưng',
  THANH_XUAN: 'Thanh Xuân',
  NAM_TU_LIEM: 'Nam Từ Liêm',
  BAC_TU_LIEM: 'Bắc Từ Liêm',
  BA_DINH: 'Ba Đình',
  HOAN_KIEM: 'Hoàn Kiếm',
  HOANG_MAI: 'Hoàng Mai',
  TAY_HO: 'Tây Hồ',
  LONG_BIEN: 'Long Biên',
  HA_DONG: 'Hà Đông',
  THACH_THAT: 'Hòa Lạc – Thạch Thất',
  GIA_LAM: 'Gia Lâm',
  DONG_ANH: 'Đông Anh',
  THANH_TRI: 'Thanh Trì',
  HOAI_DUC: 'Hoài Đức',
  SOC_SON: 'Sóc Sơn',
  CHUONG_MY: 'Chương Mỹ',
  SON_TAY: 'Sơn Tây',
};

/**
 * Nhóm khu vực trọng điểm sinh viên hiển thị ở Header Popover và đầu Sidebar Tìm kiếm.
 */
export const PRIORITY_HANOI_DISTRICTS: readonly HanoiDistrict[] = [
  'HAI_BA_TRUNG',
  'THACH_THAT',
  'CAU_GIAY',
  'DONG_DA',
  'HA_DONG',
  'THANH_XUAN',
  'GIA_LAM',
  'NAM_TU_LIEM',
  'BAC_TU_LIEM',
  'BA_DINH',
] as const;

export type CampusClusterSlug =
  | 'all'
  | 'bach-kinh-xay'
  | 'hoa-lac'
  | 'cau-giay'
  | 'dong-da'
  | 'ha-dong'
  | 'thanh-xuan'
  | 'gia-lam';

export interface CampusClusterConfig {
  slug: CampusClusterSlug;
  /** Đồng nhất 100% với HANOI_DISTRICT_LABELS[district] (hoặc "Toàn Hà Nội") */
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
    label: 'Toàn Hà Nội',
    schoolsSummary: 'Tất cả quận nội thành, Hòa Lạc & Gia Lâm',
    district: null,
    hotKeywords: ['Giải tích 1', 'Quạt cây', 'Bàn gấp', 'Tặng 0đ', 'MI1111'],
  },
  {
    slug: 'bach-kinh-xay',
    shortLabel: HANOI_DISTRICT_LABELS.HAI_BA_TRUNG,
    label: HANOI_DISTRICT_LABELS.HAI_BA_TRUNG,
    schoolsSummary: 'Bách Khoa • KTQD • Xây Dựng',
    district: 'HAI_BA_TRUNG',
    isPilot: true,
    hotKeywords: ['Giải tích 1', 'MI1111', 'IT3011', 'Kinh tế vi mô', 'Quạt lửng'],
  },
  {
    slug: 'hoa-lac',
    shortLabel: HANOI_DISTRICT_LABELS.THACH_THAT,
    label: HANOI_DISTRICT_LABELS.THACH_THAT,
    schoolsSummary: 'ĐH FPT • ĐHQGHN Hòa Lạc',
    district: 'THACH_THAT',
    isPilot: true,
    hotKeywords: ['Đèn bàn học', 'Quạt lửng', 'Bàn gấp', 'Combo KTX', 'Ấm siêu tốc'],
  },
  {
    slug: 'cau-giay',
    shortLabel: HANOI_DISTRICT_LABELS.CAU_GIAY,
    label: HANOI_DISTRICT_LABELS.CAU_GIAY,
    schoolsSummary: 'ĐHQG Xuân Thủy • Sư Phạm • Báo Chí • Thương Mại',
    district: 'CAU_GIAY',
    hotKeywords: ['Casio 580', 'IELTS', 'Ôn HSA', 'Bàn học', 'Tặng 0đ'],
  },
  {
    slug: 'dong-da',
    shortLabel: HANOI_DISTRICT_LABELS.DONG_DA,
    label: HANOI_DISTRICT_LABELS.DONG_DA,
    schoolsSummary: 'Ngoại Thương • Ngoại Giao • Luật • Thủy Lợi • Ngân Hàng',
    district: 'DONG_DA',
    hotKeywords: ['Giáo trình Luật', 'IELTS', 'Kinh tế', 'Xe đạp', 'Đèn học'],
  },
  {
    slug: 'ha-dong',
    shortLabel: HANOI_DISTRICT_LABELS.HA_DONG,
    label: HANOI_DISTRICT_LABELS.HA_DONG,
    schoolsSummary: 'Kiến Trúc • PTIT • Phenikaa',
    district: 'HA_DONG',
    hotKeywords: ['Đồ vẽ kỹ thuật', 'PTIT', 'Bàn gấp', 'Quạt cây', 'Combo trọ'],
  },
  {
    slug: 'thanh-xuan',
    shortLabel: HANOI_DISTRICT_LABELS.THANH_XUAN,
    label: HANOI_DISTRICT_LABELS.THANH_XUAN,
    schoolsSummary: 'KHTN • KHXH&NV • Ga Thượng Đình',
    district: 'THANH_XUAN',
    hotKeywords: ['Giáo trình', 'Bàn học', 'Đèn học', 'Quạt cây'],
  },
  {
    slug: 'gia-lam',
    shortLabel: HANOI_DISTRICT_LABELS.GIA_LAM,
    label: HANOI_DISTRICT_LABELS.GIA_LAM,
    schoolsSummary: 'Học viện Nông nghiệp • VinUni',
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
  const matched = HANOI_CAMPUS_CLUSTERS.find((c) => c.district === district);
  if (matched) return matched;
  return {
    slug: 'all',
    shortLabel: HANOI_DISTRICT_LABELS[district] ?? 'Toàn Hà Nội',
    label: HANOI_DISTRICT_LABELS[district] ?? 'Toàn Hà Nội',
    schoolsSummary: HANOI_DISTRICT_LABELS[district] ?? 'Hà Nội',
    district,
    hotKeywords: [],
  };
}

export function getDistrictLabel(district: HanoiDistrict | string | null | undefined): string {
  if (!district) return 'Toàn Hà Nội';
  return HANOI_DISTRICT_LABELS[district as HanoiDistrict] ?? district;
}

/**
 * Chuẩn hóa tên viết gọn trường học/điểm hẹn hiển thị trọn vẹn trên thẻ sản phẩm.
 */
const COMPACT_LANDMARK_OVERRIDES: Readonly<Record<string, string>> = {
  'Bách Khoa': 'ĐH Bách Khoa',
  'Bách Khoa HUST': 'ĐH Bách Khoa',
  'KTQD NEU': 'ĐH KTQD',
  'Xây Dựng HUCE': 'ĐH Xây Dựng',
  'ĐHQG Xuân Thủy': 'ĐHQG Xuân Thủy',
  'ĐHQGHN Xuân Thủy': 'ĐHQG Xuân Thủy',
  'Sư Phạm HNUE': 'ĐH Sư Phạm HN',
  'Báo Chí AJC': 'HV Báo Chí',
  'Ngoại Thương': 'ĐH Ngoại Thương',
  'Ngoại Thương FTU': 'ĐH Ngoại Thương',
  'Ngoại Giao DAV': 'HV Ngoại Giao',
  'Luật HLU': 'ĐH Luật HN',
  'ĐH Luật HLU': 'ĐH Luật HN',
  'Thủy Lợi TLU': 'ĐH Thủy Lợi',
  'Ngân Hàng BAV': 'HV Ngân Hàng',
  'ĐH Y HMU': 'ĐH Y Hà Nội',
  'HUS & USSH': 'ĐH KHTN & NV',
  'ĐH Hà Nội': 'ĐH Hà Nội',
  'ĐH Hà Nội HANU': 'ĐH Hà Nội',
  'Bưu Chính PTIT': 'HV Bưu Chính',
  'Kiến Trúc HAU': 'ĐH Kiến Trúc',
  'Thương Mại TMU': 'ĐH Thương Mại',
  'Công Nghiệp HaUI': 'ĐH Công Nghiệp',
  'GTVT UTC': 'ĐH GTVT',
  'FPT Hòa Lạc': 'FPT Hòa Lạc',
  'ĐH FPT Hòa Lạc': 'FPT Hòa Lạc',
  'ĐHQG Hòa Lạc': 'ĐHQG Hòa Lạc',
  'ĐHQGHN Hòa Lạc': 'ĐHQG Hòa Lạc',
  'VNUA & VinUni': 'HV Nông Nghiệp',
  'THPT Chu Văn An': 'THPT Chu Văn An',
  'Chu Văn An': 'THPT Chu Văn An',
  'THPT Chuyên KHTN': 'Chuyên KHTN',
  'THPT Chuyên SP': 'Chuyên Sư Phạm',
  'Chuyên SP': 'Chuyên Sư Phạm',
  'THPT Phan Đình Phùng': 'THPT PĐ Phùng',
  'Ga Phùng Khoang': 'Ga Phùng Khoang',
  'Ga P. Khoang': 'Ga Phùng Khoang',
  'Nhà sách Tiến Thọ': 'NS Tiến Thọ',
  'Duy Tân Office Hub': 'Cụm Duy Tân',
};

export function formatLandmarkCardShortName(shortName: string): string {
  const trimmed = shortName.trim();
  const mapped = COMPACT_LANDMARK_OVERRIDES[trimmed];
  if (mapped) return mapped;
  return trimmed;
}

/**
 * Định dạng gọn nhãn điểm hẹn cho dropdown <select> ở Form Đăng tin để không bị cắt mất mã trường (HAU), (HUST), (NEU).
 */
export function formatLandmarkOptionLabel(name: string, shortName: string): string {
  const clean = name
    .replace(/^Trường Đại học /i, 'ĐH ')
    .replace(/^Đại học /i, 'ĐH ')
    .replace(/^Học viện Công nghệ /i, 'HV ')
    .replace(/^Học viện /i, 'HV ')
    .replace(/^Trường THPT /i, 'THPT ')
    .replace(/^Khu Đô thị Đại học Quốc gia Hà Nội tại /i, 'KĐT ĐHQGHN ')
    .replace(/^Đại học Quốc gia Hà Nội – Cụm /i, 'ĐHQGHN ');
  return clean.length <= 44 ? clean : shortName;
}
