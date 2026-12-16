import type { AcademicTerm } from '@/db/schema';
import type { HanoiDistrict } from '@/lib/constants/locations';

export const HANOI_UNIVERSITY_CODES = [
  'HUST',
  'FPTU',
  'VNU',
  'NEU',
  'NUCE',
  'PTIT',
  'HNUE',
  'AJC',
  'TMU',
  'HMU',
  'FTU',
  'HLU',
  'OTHER',
] as const;

export type HanoiUniversityCode = (typeof HANOI_UNIVERSITY_CODES)[number];

export interface HanoiUniversityOption {
  code: HanoiUniversityCode;
  shortName: string;
  fullName: string;
  clusterLabel: string;
  sampleCourseCodes: readonly string[];
}

export const HANOI_UNIVERSITIES: readonly HanoiUniversityOption[] = [
  {
    code: 'HUST',
    shortName: 'Bách Khoa (HUST)',
    fullName: 'Đại học Bách khoa Hà Nội',
    clusterLabel: 'Bách – Kinh – Xây',
    sampleCourseCodes: ['MI1111', 'MI1141', 'PH1110', 'IT3011'],
  },
  {
    code: 'FPTU',
    shortName: 'FPT Hòa Lạc (FPTU)',
    fullName: 'Đại học FPT Hà Nội (Hòa Lạc)',
    clusterLabel: 'Hòa Lạc',
    sampleCourseCodes: ['PRF192', 'PRO192', 'CSD201', 'DBI202'],
  },
  {
    code: 'VNU',
    shortName: 'ĐHQGHN (VNU/UET)',
    fullName: 'Đại học Quốc gia Hà Nội (UET / HUS / ULIS)',
    clusterLabel: 'Cầu Giấy • Hòa Lạc',
    sampleCourseCodes: ['INT2204', 'MAT1093', 'INT2210', 'PHY1100'],
  },
  {
    code: 'NEU',
    shortName: 'Kinh tế Quốc dân (NEU)',
    fullName: 'Đại học Kinh tế Quốc dân',
    clusterLabel: 'Bách – Kinh – Xây',
    sampleCourseCodes: ['KHMI1101', 'KHMA1101', 'NLKT1101'],
  },
  {
    code: 'NUCE',
    shortName: 'Xây dựng (NUCE/HUCE)',
    fullName: 'Trường Đại học Xây dựng Hà Nội',
    clusterLabel: 'Bách – Kinh – Xây',
    sampleCourseCodes: ['SBVL1', 'CHKC1', 'VLXD1'],
  },
  {
    code: 'PTIT',
    shortName: 'Bưu chính VT (PTIT)',
    fullName: 'Học viện Công nghệ Bưu chính Viễn thông',
    clusterLabel: 'Hà Đông',
    sampleCourseCodes: ['INT1306', 'INT1313', 'BAS1203'],
  },
  {
    code: 'HNUE',
    shortName: 'Sư phạm HN (HNUE)',
    fullName: 'Trường Đại học Sư phạm Hà Nội',
    clusterLabel: 'Cầu Giấy',
    sampleCourseCodes: ['MATH101', 'PHYS101'],
  },
  {
    code: 'AJC',
    shortName: 'Báo chí (AJC)',
    fullName: 'Học viện Báo chí và Tuyên truyền',
    clusterLabel: 'Cầu Giấy',
    sampleCourseCodes: ['BC101', 'PR102'],
  },
  {
    code: 'TMU',
    shortName: 'Thương mại (TMU)',
    fullName: 'Trường Đại học Thương mại',
    clusterLabel: 'Cầu Giấy',
    sampleCourseCodes: ['ECO0111', 'MKT0111'],
  },
  {
    code: 'HMU',
    shortName: 'ĐH Y Hà Nội (HMU)',
    fullName: 'Trường Đại học Y Hà Nội',
    clusterLabel: 'Đống Đa',
    sampleCourseCodes: ['GP101', 'SH102'],
  },
  {
    code: 'FTU',
    shortName: 'Ngoại thương (FTU)',
    fullName: 'Trường Đại học Ngoại thương',
    clusterLabel: 'Đống Đa',
    sampleCourseCodes: ['KTE201', 'TMA302'],
  },
  {
    code: 'HLU',
    shortName: 'ĐH Luật HN (HLU)',
    fullName: 'Trường Đại học Luật Hà Nội',
    clusterLabel: 'Đống Đa',
    sampleCourseCodes: ['LDS101', 'LHS102'],
  },
  {
    code: 'OTHER',
    shortName: 'Trường khác tại Hà Nội',
    fullName: 'Trường Đại học / Học viện khác tại Hà Nội',
    clusterLabel: 'Toàn Hà Nội',
    sampleCourseCodes: [],
  },
] as const;

export const HANOI_UNIVERSITY_BY_CODE: Readonly<
  Record<HanoiUniversityCode, HanoiUniversityOption>
> = Object.fromEntries(
  HANOI_UNIVERSITIES.map((u) => [u.code, u])
) as Record<HanoiUniversityCode, HanoiUniversityOption>;

export const ACADEMIC_TERM_OPTIONS: ReadonlyArray<{
  value: AcademicTerm;
  label: string;
}> = [
  { value: 'KY_1', label: 'Học kỳ 1' },
  { value: 'KY_2', label: 'Học kỳ 2' },
  { value: 'KY_HE', label: 'Kỳ hè' },
  { value: 'ON_THI', label: 'Ôn thi / Đề cương' },
] as const;

export const ACADEMIC_TERM_LABELS: Readonly<Record<AcademicTerm, string>> = {
  KY_1: 'Học kỳ 1',
  KY_2: 'Học kỳ 2',
  KY_HE: 'Kỳ hè',
  ON_THI: 'Ôn thi / Đề cương',
};

export function getUniversityLabel(code: string | null | undefined): string {
  if (!code) return '';
  const found = HANOI_UNIVERSITY_BY_CODE[code as HanoiUniversityCode];
  return found ? found.shortName : code;
}

export interface QuickRadiusAnchorOption {
  slug: string;
  label: string;
  district: HanoiDistrict;
}

/**
 * Điểm mốc neo (Anchor Landmarks) phổ biến nhất để lọc nhanh theo bán kính trên `/search`.
 */
export const QUICK_RADIUS_ANCHOR_SLUGS: readonly QuickRadiusAnchorOption[] = [
  {
    slug: 'dh-bach-khoa-hust',
    label: 'Bách – Kinh – Xây',
    district: 'HAI_BA_TRUNG',
  },
  {
    slug: 'dh-fpt-hoa-lac',
    label: 'Hòa Lạc (FPT)',
    district: 'THACH_THAT',
  },
  {
    slug: 'dhqghn-xuan-thuy-vnu',
    label: 'Cầu Giấy (ĐHQGHN)',
    district: 'CAU_GIAY',
  },
  {
    slug: 'dh-ngoai-thuong-ftu',
    label: 'Chùa Láng – Đống Đa',
    district: 'DONG_DA',
  },
  {
    slug: 'hv-buu-chinh-vien-thong-ptit',
    label: 'Hà Đông (PTIT)',
    district: 'HA_DONG',
  },
  {
    slug: 'hv-nong-nghiep-vnua-vinuni',
    label: 'Gia Lâm (VNUA)',
    district: 'GIA_LAM',
  },
] as const;

export function getQuickRadiusAnchorBySlug(
  slug: string | null | undefined
): QuickRadiusAnchorOption | null {
  if (!slug) return null;
  const trimmed = slug.trim();
  return QUICK_RADIUS_ANCHOR_SLUGS.find((a) => a.slug === trimmed) ?? null;
}

export const QUICK_RADIUS_KM_OPTIONS = [1, 3, 5, 10] as const;
