import { stripVietnameseAccents } from '@/lib/search/normalize-vi';
import type { AcademicTerm } from '@/db/schema';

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

const UNIVERSITY_CODE_ALIASES: Readonly<Record<string, HanoiUniversityCode>> = {
  HUST: 'HUST',
  BK: 'HUST',
  BKHN: 'HUST',
  DHBK: 'HUST',
  BACHKHOA: 'HUST',
  FPTU: 'FPTU',
  FPT: 'FPTU',
  FPTHOALAC: 'FPTU',
  VNU: 'VNU',
  UET: 'VNU',
  ULIS: 'VNU',
  HUS: 'VNU',
  USSH: 'VNU',
  UEB: 'VNU',
  DHQG: 'VNU',
  DHQGHN: 'VNU',
  QGHN: 'VNU',
  NEU: 'NEU',
  KTQD: 'NEU',
  NUCE: 'NUCE',
  HUCE: 'NUCE',
  XD: 'NUCE',
  DHXD: 'NUCE',
  PTIT: 'PTIT',
  HVBCVT: 'PTIT',
  HNUE: 'HNUE',
  DHSP: 'HNUE',
  AJC: 'AJC',
  HVBC: 'AJC',
  TMU: 'TMU',
  DHTM: 'TMU',
  HMU: 'HMU',
  FTU: 'FTU',
  DHNT: 'FTU',
  HLU: 'HLU',
  OTHER: 'OTHER',
};

/**
 * Chuẩn hóa mã môn học về chữ in hoa liền/gạch ngang, VD:
 * `" mi 1111 "` -> `"MI1111"`, `"prf 192"` -> `"PRF192"`, `"int-2204"` -> `"INT-2204"`.
 */
export function normalizeCourseCode(
  raw: string | null | undefined
): string | null {
  if (!raw) {
    return null;
  }

  const cleaned = stripVietnameseAccents(raw)
    .toUpperCase()
    .replace(/\s+/g, '')
    .replace(/[^A-Z0-9-]+/g, '')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);

  if (cleaned.length < 2) {
    return null;
  }

  return cleaned;
}

/**
 * Chuẩn hóa danh sách mã môn học (loại trùng, giữ nguyên thứ tự, giới hạn tối đa `maxCount`).
 */
export function normalizeCourseCodeList(
  inputs: readonly string[],
  maxCount = 10
): string[] {
  const seen = new Set<string>();
  const result: string[] = [];

  for (const rawItem of inputs) {
    const parts = rawItem.split(/[,;\n]+/);
    for (const part of parts) {
      const normalized = normalizeCourseCode(part);
      if (normalized && !seen.has(normalized)) {
        seen.add(normalized);
        result.push(normalized);
        if (result.length >= maxCount) {
          return result;
        }
      }
    }
  }

  return result;
}

/**
 * Chuẩn hóa mã trường ĐH Hà Nội (VD: `"bk"` / `"bkhn"` -> `"HUST"`, `"fpt"` -> `"FPTU"`).
 */
export function normalizeUniversityCode(
  raw: string | null | undefined
): HanoiUniversityCode | null {
  if (!raw) {
    return null;
  }

  const compact = stripVietnameseAccents(raw)
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '');

  if (!compact) {
    return null;
  }

  const direct = UNIVERSITY_CODE_ALIASES[compact];
  if (direct) {
    return direct;
  }

  if (compact.includes('BACHKHOA')) return 'HUST';
  if (compact.includes('FPT')) return 'FPTU';
  if (compact.includes('QUOCGIA') || compact.includes('VNU')) return 'VNU';
  if (compact.includes('KINHTEQUOCDAN')) return 'NEU';
  if (compact.includes('XAYDUNG')) return 'NUCE';
  if (compact.includes('BUUCHINH')) return 'PTIT';
  if (compact.includes('SUPHAM')) return 'HNUE';
  if (compact.includes('BAOCHI')) return 'AJC';
  if (compact.includes('THUONGMAI')) return 'TMU';
  if (compact.includes('NGOAITHUONG')) return 'FTU';
  if (compact.includes('LUAT')) return 'HLU';

  return null;
}

export function getUniversityLabel(code: string | null | undefined): string {
  if (!code) return '';
  const found = HANOI_UNIVERSITY_BY_CODE[code as HanoiUniversityCode];
  return found ? found.shortName : code;
}

/**
 * Điểm mốc neo (Anchor Landmarks) phổ biến nhất để lọc nhanh theo bán kính trên `/search`.
 */
export const QUICK_RADIUS_ANCHOR_SLUGS = [
  { slug: 'dh-bach-khoa-hust', label: 'Bách – Kinh – Xây' },
  { slug: 'dh-fpt-hoa-lac', label: 'Hòa Lạc (FPT)' },
  { slug: 'dhqghn-xuan-thuy-vnu', label: 'Cầu Giấy (ĐHQGHN)' },
  { slug: 'dh-ngoai-thuong-ftu', label: 'Chùa Láng – Đống Đa' },
  { slug: 'hv-buu-chinh-vien-thong-ptit', label: 'Hà Đông (PTIT)' },
  { slug: 'hv-nong-nghiep-vnua-vinuni', label: 'Gia Lâm (VNUA)' },
] as const;

export const QUICK_RADIUS_KM_OPTIONS = [1, 3, 5, 10] as const;
