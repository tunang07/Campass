import { stripVietnameseAccents } from '@/lib/search/normalize-vi';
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

export interface HanoiCourseOption {
  code: string;
  name: string;
  universityCode: HanoiUniversityCode;
  aliases: readonly string[];
  termHint?: string;
}

/**
 * Danh mục học phần phổ biến tại các trường ĐH Hà Nội (client-safe) hỗ trợ
 * gõ tên môn ("Giải tích 1"), tiếng lóng ("gt1"), hoặc mã môn ("MI1111").
 */
export const HANOI_COURSE_CATALOG: readonly HanoiCourseOption[] = [
  // HUST — Đại học Bách khoa Hà Nội
  {
    code: 'MI1111',
    name: 'Giải tích 1',
    universityCode: 'HUST',
    aliases: ['gt1', 'gt 1', 'giai tich 1', 'giai tich i', 'toan 1'],
    termHint: 'Kỳ 1',
  },
  {
    code: 'MI1121',
    name: 'Giải tích 2',
    universityCode: 'HUST',
    aliases: ['gt2', 'gt 2', 'giai tich 2', 'giai tich ii'],
    termHint: 'Kỳ 2',
  },
  {
    code: 'MI1131',
    name: 'Giải tích 3',
    universityCode: 'HUST',
    aliases: ['gt3', 'gt 3', 'giai tich 3', 'giai tich iii'],
    termHint: 'Kỳ 3',
  },
  {
    code: 'MI1141',
    name: 'Đại số',
    universityCode: 'HUST',
    aliases: ['ds', 'dstt', 'dai so', 'dai so tuyen tinh'],
    termHint: 'Kỳ 1',
  },
  {
    code: 'MI2020',
    name: 'Xác suất thống kê',
    universityCode: 'HUST',
    aliases: ['xstk', 'xac suat', 'xac suat thong ke'],
    termHint: 'Kỳ 3',
  },
  {
    code: 'PH1110',
    name: 'Vật lý đại cương 1',
    universityCode: 'HUST',
    aliases: ['vldc', 'vldc1', 'vldc 1', 'vat ly 1', 'vat ly dai cuong 1'],
    termHint: 'Kỳ 1',
  },
  {
    code: 'PH1120',
    name: 'Vật lý đại cương 2',
    universityCode: 'HUST',
    aliases: ['vldc2', 'vldc 2', 'vat ly 2', 'vat ly dai cuong 2'],
    termHint: 'Kỳ 2',
  },
  {
    code: 'IT1110',
    name: 'Tin học đại cương',
    universityCode: 'HUST',
    aliases: ['thdc', 'tin hoc dai cuong', 'ltc', 'lap trinh c'],
    termHint: 'Kỳ 1',
  },
  {
    code: 'IT3011',
    name: 'Cấu trúc dữ liệu & Giải thuật',
    universityCode: 'HUST',
    aliases: ['ctdl', 'ctdlgt', 'dsa', 'cau truc du lieu', 'giai thuat'],
    termHint: 'Kỳ 3',
  },
  {
    code: 'IT3020',
    name: 'Toán rời rạc',
    universityCode: 'HUST',
    aliases: ['trr', 'toan roi rac'],
    termHint: 'Kỳ 3',
  },
  {
    code: 'IT3070',
    name: 'Nguyên lý hệ điều hành',
    universityCode: 'HUST',
    aliases: ['hdh', 'nlhdh', 'he dieu hanh'],
    termHint: 'Kỳ 4',
  },
  {
    code: 'IT3080',
    name: 'Mạng máy tính',
    universityCode: 'HUST',
    aliases: ['mmt', 'mang may tinh'],
    termHint: 'Kỳ 4',
  },
  {
    code: 'IT3090',
    name: 'Cơ sở dữ liệu',
    universityCode: 'HUST',
    aliases: ['csdl', 'co so du lieu', 'database'],
    termHint: 'Kỳ 4',
  },
  {
    code: 'IT3100',
    name: 'Lập trình hướng đối tượng',
    universityCode: 'HUST',
    aliases: ['oop', 'lthdt', 'lap trinh huong doi tuong'],
    termHint: 'Kỳ 3',
  },
  {
    code: 'SSH1111',
    name: 'Triết học Mác – Lênin',
    universityCode: 'HUST',
    aliases: ['triet', 'triet hoc', 'mac lenin'],
    termHint: 'Kỳ 1',
  },
  {
    code: 'EM1170',
    name: 'Pháp luật đại cương',
    universityCode: 'HUST',
    aliases: ['pldc', 'phap luat dai cuong'],
    termHint: 'Kỳ 2',
  },
  {
    code: 'CH1015',
    name: 'Hóa học đại cương',
    universityCode: 'HUST',
    aliases: ['hhdc', 'hoa hoc dai cuong', 'hoa dai cuong'],
    termHint: 'Kỳ 1',
  },

  // FPTU — Đại học FPT Hòa Lạc
  {
    code: 'PRF192',
    name: 'Programming Fundamentals (C)',
    universityCode: 'FPTU',
    aliases: ['prf', 'ltc', 'lap trinh c', 'co so lap trinh'],
    termHint: 'Kỳ 1',
  },
  {
    code: 'PRO192',
    name: 'Object-Oriented Programming (Java)',
    universityCode: 'FPTU',
    aliases: ['pro', 'oop', 'java', 'lap trinh huong doi tuong'],
    termHint: 'Kỳ 2',
  },
  {
    code: 'CSD201',
    name: 'Data Structures & Algorithms',
    universityCode: 'FPTU',
    aliases: ['csd', 'dsa', 'ctdl', 'ctdlgt', 'cau truc du lieu'],
    termHint: 'Kỳ 3',
  },
  {
    code: 'DBI202',
    name: 'Introduction to Databases',
    universityCode: 'FPTU',
    aliases: ['dbi', 'csdl', 'sql', 'co so du lieu'],
    termHint: 'Kỳ 3',
  },
  {
    code: 'MAE101',
    name: 'Mathematics for Engineering',
    universityCode: 'FPTU',
    aliases: ['mae', 'gt1', 'giai tich', 'toan ky thuat'],
    termHint: 'Kỳ 1',
  },
  {
    code: 'MAD101',
    name: 'Discrete Mathematics',
    universityCode: 'FPTU',
    aliases: ['mad', 'trr', 'toan roi rac'],
    termHint: 'Kỳ 2',
  },
  {
    code: 'MAS291',
    name: 'Statistics & Probability',
    universityCode: 'FPTU',
    aliases: ['mas', 'xstk', 'xac suat thong ke'],
    termHint: 'Kỳ 4',
  },
  {
    code: 'CSI104',
    name: 'Introduction to Computer Science',
    universityCode: 'FPTU',
    aliases: ['csi', 'nhap mon khmt', 'khoa hoc may tinh'],
    termHint: 'Kỳ 1',
  },
  {
    code: 'CEA201',
    name: 'Computer Organization & Architecture',
    universityCode: 'FPTU',
    aliases: ['cea', 'ktmt', 'kien truc may tinh'],
    termHint: 'Kỳ 1',
  },
  {
    code: 'OSG202',
    name: 'Operating Systems',
    universityCode: 'FPTU',
    aliases: ['osg', 'hdh', 'he dieu hanh'],
    termHint: 'Kỳ 2',
  },
  {
    code: 'NWC203',
    name: 'Computer Networking',
    universityCode: 'FPTU',
    aliases: ['nwc', 'mmt', 'mang may tinh'],
    termHint: 'Kỳ 2',
  },
  {
    code: 'WED201',
    name: 'Web Design',
    universityCode: 'FPTU',
    aliases: ['wed', 'tkw', 'thiet ke web'],
    termHint: 'Kỳ 3',
  },
  {
    code: 'PRJ301',
    name: 'Java Web Application Development',
    universityCode: 'FPTU',
    aliases: ['prj', 'java web'],
    termHint: 'Kỳ 4',
  },
  {
    code: 'LAB211',
    name: 'OOP with Java Lab',
    universityCode: 'FPTU',
    aliases: ['lab', 'java lab'],
    termHint: 'Kỳ 3',
  },

  // VNU / UET / HUS / ULIS / UEB — ĐHQGHN
  {
    code: 'INT2204',
    name: 'Lập trình hướng đối tượng',
    universityCode: 'VNU',
    aliases: ['oop', 'java', 'huong doi tuong'],
    termHint: 'Kỳ 3',
  },
  {
    code: 'INT2210',
    name: 'Cấu trúc dữ liệu & Giải thuật',
    universityCode: 'VNU',
    aliases: ['ctdl', 'ctdlgt', 'dsa', 'cau truc du lieu'],
    termHint: 'Kỳ 3',
  },
  {
    code: 'INT2211',
    name: 'Cơ sở dữ liệu',
    universityCode: 'VNU',
    aliases: ['csdl', 'co so du lieu'],
    termHint: 'Kỳ 4',
  },
  {
    code: 'INT2213',
    name: 'Mạng máy tính',
    universityCode: 'VNU',
    aliases: ['mmt', 'mang may tinh'],
    termHint: 'Kỳ 4',
  },
  {
    code: 'INT2214',
    name: 'Nguyên lý hệ điều hành',
    universityCode: 'VNU',
    aliases: ['hdh', 'he dieu hanh'],
    termHint: 'Kỳ 4',
  },
  {
    code: 'MAT1093',
    name: 'Đại số tuyến tính',
    universityCode: 'VNU',
    aliases: ['dstt', 'ds', 'dai so', 'dai so tuyen tinh'],
    termHint: 'Kỳ 1',
  },
  {
    code: 'MAT1041',
    name: 'Giải tích 1',
    universityCode: 'VNU',
    aliases: ['gt1', 'gt 1', 'giai tich 1'],
    termHint: 'Kỳ 1',
  },
  {
    code: 'MAT1042',
    name: 'Giải tích 2',
    universityCode: 'VNU',
    aliases: ['gt2', 'gt 2', 'giai tich 2'],
    termHint: 'Kỳ 2',
  },
  {
    code: 'PHY1100',
    name: 'Cơ – Nhiệt',
    universityCode: 'VNU',
    aliases: ['vldc', 'vat ly', 'co nhiet'],
    termHint: 'Kỳ 1',
  },
  {
    code: 'INE1050',
    name: 'Kinh tế vi mô',
    universityCode: 'VNU',
    aliases: ['ktvm', 'vi mo', 'kinh te vi mo'],
    termHint: 'Kỳ 1',
  },

  // NEU — Đại học Kinh tế Quốc dân
  {
    code: 'KHMI1101',
    name: 'Kinh tế vi mô 1',
    universityCode: 'NEU',
    aliases: ['ktvm', 'ktvimo', 'vi mo', 'kinh te vi mo'],
    termHint: 'Kỳ 1',
  },
  {
    code: 'KHMA1101',
    name: 'Kinh tế vĩ mô 1',
    universityCode: 'NEU',
    aliases: ['ktvimo1', 'vi mo 1', 'kinh te vi mo 1', 'vimo'],
    termHint: 'Kỳ 2',
  },
  {
    code: 'NLKT1101',
    name: 'Nguyên lý kế toán',
    universityCode: 'NEU',
    aliases: ['nlkt', 'ke toan', 'nguyen ly ke toan'],
    termHint: 'Kỳ 2',
  },
  {
    code: 'TOCB1101',
    name: 'Toán cao cấp cho các nhà kinh tế',
    universityCode: 'NEU',
    aliases: ['tcc', 'gt1', 'toan cao cap', 'giai tich'],
    termHint: 'Kỳ 1',
  },
  {
    code: 'TOKT1145',
    name: 'Lý thuyết xác suất & Thống kê toán',
    universityCode: 'NEU',
    aliases: ['xstk', 'xac suat thong ke'],
    termHint: 'Kỳ 2',
  },
  {
    code: 'MKMA1104',
    name: 'Marketing căn bản',
    universityCode: 'NEU',
    aliases: ['mkt', 'marketing', 'marketing can ban'],
    termHint: 'Kỳ 2',
  },
  {
    code: 'QTKD1102',
    name: 'Quản trị học',
    universityCode: 'NEU',
    aliases: ['qth', 'qtkd', 'quan tri hoc'],
    termHint: 'Kỳ 2',
  },
  {
    code: 'LLNL1105',
    name: 'Triết học Mác – Lênin',
    universityCode: 'NEU',
    aliases: ['triet', 'mac lenin'],
    termHint: 'Kỳ 1',
  },

  // NUCE — Đại học Xây dựng Hà Nội
  {
    code: 'SBVL1',
    name: 'Sức bền vật liệu 1',
    universityCode: 'NUCE',
    aliases: ['sbvl', 'suc ben', 'suc ben vat lieu'],
    termHint: 'Kỳ 3',
  },
  {
    code: 'CHKC1',
    name: 'Cơ học kết cấu 1',
    universityCode: 'NUCE',
    aliases: ['chkc', 'chkt', 'co hoc ket cau'],
    termHint: 'Kỳ 4',
  },
  {
    code: 'VLXD1',
    name: 'Vật liệu xây dựng',
    universityCode: 'NUCE',
    aliases: ['vlxd', 'vat lieu xay dung'],
    termHint: 'Kỳ 2',
  },
  {
    code: 'HHKT1',
    name: 'Hình học họa hình & Vẽ kỹ thuật',
    universityCode: 'NUCE',
    aliases: ['hhgt', 'vekt', 've ky thuat'],
    termHint: 'Kỳ 1',
  },

  // PTIT — Học viện Công nghệ Bưu chính Viễn thông
  {
    code: 'INT1306',
    name: 'Cấu trúc dữ liệu & Giải thuật',
    universityCode: 'PTIT',
    aliases: ['ctdl', 'ctdlgt', 'dsa', 'cau truc du lieu'],
    termHint: 'Kỳ 3',
  },
  {
    code: 'INT1313',
    name: 'Cơ sở dữ liệu',
    universityCode: 'PTIT',
    aliases: ['csdl', 'co so du lieu'],
    termHint: 'Kỳ 4',
  },
  {
    code: 'BAS1203',
    name: 'Giải tích 1',
    universityCode: 'PTIT',
    aliases: ['gt1', 'gt 1', 'giai tich 1'],
    termHint: 'Kỳ 1',
  },
  {
    code: 'BAS1201',
    name: 'Đại số',
    universityCode: 'PTIT',
    aliases: ['ds', 'dstt', 'dai so'],
    termHint: 'Kỳ 1',
  },

  // FTU — Ngoại thương
  {
    code: 'KTE201',
    name: 'Kinh tế vi mô',
    universityCode: 'FTU',
    aliases: ['ktvm', 'vi mo', 'kinh te vi mo'],
    termHint: 'Kỳ 1',
  },
  {
    code: 'TMA302',
    name: 'Giao dịch thương mại quốc tế',
    universityCode: 'FTU',
    aliases: ['tmqt', 'thuong mai quoc te'],
    termHint: 'Kỳ 3',
  },

  // HLU — ĐH Luật Hà Nội
  {
    code: 'LAW201',
    name: 'Luật Dân sự',
    universityCode: 'HLU',
    aliases: ['lds', 'luat dan su', 'dan su'],
    termHint: 'Kỳ 2',
  },
  {
    code: 'LDS101',
    name: 'Luật Dân sự 1',
    universityCode: 'HLU',
    aliases: ['lds1', 'luat dan su 1'],
    termHint: 'Kỳ 2',
  },
  {
    code: 'LHS102',
    name: 'Luật Hình sự 1',
    universityCode: 'HLU',
    aliases: ['lhs', 'luat hinh su', 'hinh su'],
    termHint: 'Kỳ 3',
  },

  // HNUE / AJC / TMU / HMU
  {
    code: 'MATH101',
    name: 'Giải tích 1',
    universityCode: 'HNUE',
    aliases: ['gt1', 'giai tich 1'],
    termHint: 'Kỳ 1',
  },
  {
    code: 'PHYS101',
    name: 'Vật lý đại cương',
    universityCode: 'HNUE',
    aliases: ['vldc', 'vat ly dai cuong'],
    termHint: 'Kỳ 1',
  },
  {
    code: 'BC101',
    name: 'Cơ sở lý luận báo chí',
    universityCode: 'AJC',
    aliases: ['bao chi', 'ly luan bao chi'],
    termHint: 'Kỳ 1',
  },
  {
    code: 'PR102',
    name: 'Nhập môn Quan hệ công chúng',
    universityCode: 'AJC',
    aliases: ['pr', 'quan he cong chung'],
    termHint: 'Kỳ 2',
  },
  {
    code: 'ECO0111',
    name: 'Kinh tế vi mô',
    universityCode: 'TMU',
    aliases: ['ktvm', 'vi mo', 'kinh te vi mo'],
    termHint: 'Kỳ 1',
  },
  {
    code: 'MKT0111',
    name: 'Marketing căn bản',
    universityCode: 'TMU',
    aliases: ['mkt', 'marketing'],
    termHint: 'Kỳ 2',
  },
  {
    code: 'GP101',
    name: 'Giải phẫu người',
    universityCode: 'HMU',
    aliases: ['gp', 'giai phau'],
    termHint: 'Kỳ 1',
  },
  {
    code: 'SH102',
    name: 'Sinh học & Di truyền',
    universityCode: 'HMU',
    aliases: ['sh', 'sinh hoc'],
    termHint: 'Kỳ 1',
  },
] as const;

export interface HanoiCourseMatchResult {
  course: HanoiCourseOption;
  matchedAlias: string | null;
  score: number;
}

function normalizeCourseSearchText(input: string): string {
  return stripVietnameseAccents(input)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function getCourseByCode(
  code: string | null | undefined,
  preferredUniversityCode?: HanoiUniversityCode
): HanoiCourseOption | null {
  const normalized = normalizeCourseCode(code);
  if (!normalized) return null;
  if (preferredUniversityCode) {
    const exactUni = HANOI_COURSE_CATALOG.find(
      (c) =>
        c.code === normalized && c.universityCode === preferredUniversityCode
    );
    if (exactUni) return exactUni;
  }
  return HANOI_COURSE_CATALOG.find((c) => c.code === normalized) ?? null;
}

/**
 * Tìm kiếm gợi ý học phần hỗ trợ tên môn ("Giải tích 1"), tiếng lóng ("gt1"),
 * hoặc mã môn ("MI1111"), ưu tiên các môn của trường đang chọn.
 */
export function searchHanoiCourses(params: {
  query: string;
  universityCode: HanoiUniversityCode;
  excludeCodes?: readonly string[];
  limit?: number;
}): HanoiCourseMatchResult[] {
  const limit = params.limit ?? 8;
  const excludeSet = new Set(
    (params.excludeCodes ?? []).map((c) => c.toUpperCase())
  );
  const rawTrimmed = params.query.trim();
  const normalizedQuery = normalizeCourseSearchText(rawTrimmed);
  const compactQuery = normalizedQuery.replace(/\s+/g, '');

  // Khi ô nhập trống: ưu tiên hiển thị các môn phổ biến của trường đang chọn
  if (!normalizedQuery) {
    const uniCourses = HANOI_COURSE_CATALOG.filter(
      (c) =>
        (params.universityCode === 'OTHER' ||
          c.universityCode === params.universityCode) &&
        !excludeSet.has(c.code)
    );
    const pool =
      uniCourses.length > 0
        ? uniCourses
        : HANOI_COURSE_CATALOG.filter((c) => !excludeSet.has(c.code));

    return pool.slice(0, limit).map((course, index) => ({
      course,
      matchedAlias: null,
      score: 100 - index,
    }));
  }

  const queryTokens = normalizedQuery.split(' ').filter(Boolean);
  const scored: HanoiCourseMatchResult[] = [];

  for (const course of HANOI_COURSE_CATALOG) {
    if (excludeSet.has(course.code)) continue;

    const codeLower = course.code.toLowerCase();
    const codeCompact = codeLower.replace(/[^a-z0-9]+/g, '');
    const nameNorm = normalizeCourseSearchText(course.name);
    const isSameUni = course.universityCode === params.universityCode;
    const uniBonus = isSameUni ? 45 : 0;

    let bestScore = 0;
    let matchedAlias: string | null = null;

    if (codeCompact === compactQuery) {
      bestScore = Math.max(bestScore, 200 + uniBonus);
    } else if (codeCompact.startsWith(compactQuery)) {
      bestScore = Math.max(bestScore, 155 + uniBonus);
    } else if (codeCompact.includes(compactQuery) && compactQuery.length >= 2) {
      bestScore = Math.max(bestScore, 110 + uniBonus);
    }

    for (const alias of course.aliases) {
      const aliasNorm = normalizeCourseSearchText(alias);
      const aliasCompact = aliasNorm.replace(/\s+/g, '');
      if (aliasNorm === normalizedQuery || aliasCompact === compactQuery) {
        const s = 185 + uniBonus;
        if (s > bestScore) {
          bestScore = s;
          matchedAlias = alias;
        }
      } else if (
        aliasNorm.startsWith(normalizedQuery) ||
        aliasCompact.startsWith(compactQuery)
      ) {
        const s = 140 + uniBonus;
        if (s > bestScore) {
          bestScore = s;
          matchedAlias = alias;
        }
      } else if (
        compactQuery.length >= 2 &&
        (aliasNorm.includes(normalizedQuery) ||
          aliasCompact.includes(compactQuery))
      ) {
        const s = 95 + uniBonus;
        if (s > bestScore) {
          bestScore = s;
          matchedAlias = alias;
        }
      }
    }

    if (nameNorm === normalizedQuery) {
      bestScore = Math.max(bestScore, 180 + uniBonus);
    } else if (nameNorm.startsWith(normalizedQuery)) {
      bestScore = Math.max(bestScore, 145 + uniBonus);
    } else if (nameNorm.includes(normalizedQuery)) {
      bestScore = Math.max(bestScore, 115 + uniBonus);
    } else if (
      queryTokens.length > 1 &&
      queryTokens.every(
        (tok) =>
          nameNorm.includes(tok) ||
          codeLower.includes(tok) ||
          course.aliases.some((al) =>
            normalizeCourseSearchText(al).includes(tok)
          )
      )
    ) {
      bestScore = Math.max(bestScore, 105 + uniBonus);
    }

    if (bestScore > 0) {
      scored.push({ course, matchedAlias, score: bestScore });
    }
  }

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.course.code.localeCompare(b.course.code);
  });

  // Tránh trùng mã môn nếu cùng mã xuất hiện nhiều lần
  const seenCodes = new Set<string>();
  const deduped: HanoiCourseMatchResult[] = [];
  for (const item of scored) {
    if (seenCodes.has(item.course.code)) continue;
    seenCodes.add(item.course.code);
    deduped.push(item);
    if (deduped.length >= limit) break;
  }

  return deduped;
}

/**
 * Chuyển đổi từ khóa người dùng gõ ("gt1", "Giải tích 1", hoặc "MI1111")
 * thành mã học phần chuẩn theo trường đang chọn.
 */
export function resolveCourseInputToCode(
  raw: string,
  universityCode: HanoiUniversityCode
): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const matches = searchHanoiCourses({
    query: trimmed,
    universityCode,
    limit: 1,
  });
  if (matches[0] && matches[0].score >= 140) {
    return matches[0].course.code;
  }

  return normalizeCourseCode(trimmed);
}

export interface FeaturedBookSeniorCardData {
  id: string;
  username: string;
  fullName: string;
  cohortLabel: string;
  avatarUrl: string | null;
  isEduVerified: boolean;
  mannerTempCelsius: number;
  universityCode: HanoiUniversityCode;
  universityShortName: string;
  booksCount: number;
  highlightedCourseCodes: string[];
  safeSpotShortName: string;
  safeSpotHint: string;
  /** Nếu có hồ sơ thực trong DB thì dẫn thẳng tới `/u/[username]` */
  profileHref: string | null;
  isCuratedSuggestion?: boolean;
}

/**
 * Dữ liệu gợi ý "Đàn anh đang sẵn nhiều sách kỳ này" theo từng cụm trường để khử Cold Start
 * khi DB chưa có đủ 3–4 đàn anh đăng cùng lúc cho trường đó.
 */
export const CURATED_FEATURED_BOOK_SENIORS: readonly FeaturedBookSeniorCardData[] =
  [
    // HUST
    {
      id: 'sample-hust-1',
      username: 'ducanh_bk_k66',
      fullName: 'Trần Đức Anh',
      cohortLabel: 'K66 • Viện CNTT-TT',
      avatarUrl: null,
      isEduVerified: true,
      mannerTempCelsius: 38.6,
      universityCode: 'HUST',
      universityShortName: 'Bách Khoa (HUST)',
      booksCount: 6,
      highlightedCourseCodes: ['MI1111', 'MI1141', 'PH1110', 'IT3011'],
      safeSpotShortName: 'Cổng Parabol • ĐH Bách Khoa',
      safeSpotHint: 'Sảnh Thư viện Tạ Quang Bửu hoặc Cổng Parabol Giải Phóng',
      profileHref: null,
      isCuratedSuggestion: true,
    },
    {
      id: 'sample-hust-2',
      username: 'minhchau_hust_k67',
      fullName: 'Lê Minh Châu',
      cohortLabel: 'K67 • Khoa học Máy tính',
      avatarUrl: null,
      isEduVerified: true,
      mannerTempCelsius: 37.9,
      universityCode: 'HUST',
      universityShortName: 'Bách Khoa (HUST)',
      booksCount: 5,
      highlightedCourseCodes: ['MI1121', 'IT3020', 'IT3090', 'IT3100'],
      safeSpotShortName: 'Thư viện Tạ Quang Bửu',
      safeSpotHint: 'Bàn chờ tầng 1 Thư viện Tạ Quang Bửu khung 11h30–13h',
      profileHref: null,
      isCuratedSuggestion: true,
    },
    {
      id: 'sample-hust-3',
      username: 'quanghuy_bk_k66',
      fullName: 'Phạm Quang Huy',
      cohortLabel: 'K66 • Điện – Điện tử',
      avatarUrl: null,
      isEduVerified: true,
      mannerTempCelsius: 38.2,
      universityCode: 'HUST',
      universityShortName: 'Bách Khoa (HUST)',
      booksCount: 4,
      highlightedCourseCodes: ['PH1110', 'PH1120', 'MI2020', 'SSH1111'],
      safeSpotShortName: 'Cổng Trần Đại Nghĩa • KTX B7',
      safeSpotHint: 'Sảnh KTX B7 hoặc Cổng Trần Đại Nghĩa sau giờ học',
      profileHref: null,
      isCuratedSuggestion: true,
    },
    {
      id: 'sample-hust-4',
      username: 'thao_hust_k67',
      fullName: 'Nguyễn Phương Thảo',
      cohortLabel: 'K67 • Kinh tế & Quản lý',
      avatarUrl: null,
      isEduVerified: true,
      mannerTempCelsius: 37.5,
      universityCode: 'HUST',
      universityShortName: 'Bách Khoa (HUST)',
      booksCount: 4,
      highlightedCourseCodes: ['MI1111', 'EM1170', 'SSH1111', 'IT1110'],
      safeSpotShortName: 'Nhà C1 • ĐH Bách Khoa',
      safeSpotHint: 'Sảnh nhà C1 cạnh sân trường Bách Khoa',
      profileHref: null,
      isCuratedSuggestion: true,
    },

    // FPTU Hòa Lạc
    {
      id: 'sample-fptu-1',
      username: 'haidang_fpt_k17',
      fullName: 'Nguyễn Hải Đăng',
      cohortLabel: 'K17 • Kỹ thuật phần mềm',
      avatarUrl: null,
      isEduVerified: true,
      mannerTempCelsius: 39.1,
      universityCode: 'FPTU',
      universityShortName: 'FPT Hòa Lạc (FPTU)',
      booksCount: 6,
      highlightedCourseCodes: ['PRF192', 'PRO192', 'CSD201', 'DBI202'],
      safeSpotShortName: 'Sảnh Tòa Alpha • FPT Hòa Lạc',
      safeSpotHint: 'Sảnh tầng 1 tòa Alpha cạnh quầy nước 7-Eleven',
      profileHref: null,
      isCuratedSuggestion: true,
    },
    {
      id: 'sample-fptu-2',
      username: 'thaovy_fptu_k18',
      fullName: 'Vũ Thảo Vy',
      cohortLabel: 'K18 • Trí tuệ nhân tạo',
      avatarUrl: null,
      isEduVerified: true,
      mannerTempCelsius: 38.4,
      universityCode: 'FPTU',
      universityShortName: 'FPT Hòa Lạc (FPTU)',
      booksCount: 5,
      highlightedCourseCodes: ['MAE101', 'MAD101', 'MAS291', 'CSI104'],
      safeSpotShortName: 'Cổng Dom A • FPT Hòa Lạc',
      safeSpotHint: 'Khu ghế đá trước Dom A hoặc căng tin nhà ăn 1',
      profileHref: null,
      isCuratedSuggestion: true,
    },
    {
      id: 'sample-fptu-3',
      username: 'khanhduy_hl_k17',
      fullName: 'Đỗ Khánh Duy',
      cohortLabel: 'K17 • An toàn thông tin',
      avatarUrl: null,
      isEduVerified: true,
      mannerTempCelsius: 37.8,
      universityCode: 'FPTU',
      universityShortName: 'FPT Hòa Lạc (FPTU)',
      booksCount: 4,
      highlightedCourseCodes: ['OSG202', 'NWC203', 'CEA201', 'PRJ301'],
      safeSpotShortName: 'Tòa Beta • FPT Hòa Lạc',
      safeSpotHint: 'Sảnh Tòa Beta hoặc ngã ba Tân Xá buổi chiều',
      profileHref: null,
      isCuratedSuggestion: true,
    },
    {
      id: 'sample-fptu-4',
      username: 'ngocanh_fpt_k18',
      fullName: 'Hoàng Ngọc Ánh',
      cohortLabel: 'K18 • Kỹ thuật phần mềm',
      avatarUrl: null,
      isEduVerified: true,
      mannerTempCelsius: 38.0,
      universityCode: 'FPTU',
      universityShortName: 'FPT Hòa Lạc (FPTU)',
      booksCount: 4,
      highlightedCourseCodes: ['PRF192', 'WED201', 'LAB211', 'DBI202'],
      safeSpotShortName: 'Cổng Dom B • FPT Hòa Lạc',
      safeSpotHint: 'Sảnh Dom B sau slot 4',
      profileHref: null,
      isCuratedSuggestion: true,
    },

    // VNU / UET
    {
      id: 'sample-vnu-1',
      username: 'giabao_uet_k67',
      fullName: 'Đỗ Gia Bảo',
      cohortLabel: 'K67 • ĐH Công nghệ (UET)',
      avatarUrl: null,
      isEduVerified: true,
      mannerTempCelsius: 38.7,
      universityCode: 'VNU',
      universityShortName: 'ĐHQGHN (VNU/UET)',
      booksCount: 5,
      highlightedCourseCodes: ['INT2204', 'INT2210', 'MAT1093', 'INT2211'],
      safeSpotShortName: 'Cổng 144 Xuân Thủy • ĐHQGHN',
      safeSpotHint: 'Sảnh nhà E3 UET hoặc dưới chân Ga Metro ĐHQGHN',
      profileHref: null,
      isCuratedSuggestion: true,
    },
    {
      id: 'sample-vnu-2',
      username: 'hoanganh_hus_k66',
      fullName: 'Nguyễn Hoàng Anh',
      cohortLabel: 'K66 • ĐH KHTN (HUS)',
      avatarUrl: null,
      isEduVerified: true,
      mannerTempCelsius: 38.1,
      universityCode: 'VNU',
      universityShortName: 'ĐHQGHN (VNU/UET)',
      booksCount: 4,
      highlightedCourseCodes: ['MAT1041', 'MAT1042', 'MAT1093', 'PHY1100'],
      safeSpotShortName: 'Cổng 334 Nguyễn Trãi • HUS',
      safeSpotHint: 'Sảnh nhà T1 ĐH KHTN hoặc Ga Thượng Đình',
      profileHref: null,
      isCuratedSuggestion: true,
    },
    {
      id: 'sample-vnu-3',
      username: 'tuanvu_uet_k66',
      fullName: 'Trịnh Tuấn Vũ',
      cohortLabel: 'K66 • Khoa học Máy tính UET',
      avatarUrl: null,
      isEduVerified: true,
      mannerTempCelsius: 37.6,
      universityCode: 'VNU',
      universityShortName: 'ĐHQGHN (VNU/UET)',
      booksCount: 4,
      highlightedCourseCodes: ['INT2210', 'INT2213', 'INT2214', 'INT2204'],
      safeSpotShortName: 'Ga Metro ĐHQGHN • Xuân Thủy',
      safeSpotHint: 'Cửa ra Ga Metro ĐHQGHN hoặc sảnh G2',
      profileHref: null,
      isCuratedSuggestion: true,
    },

    // NEU
    {
      id: 'sample-neu-1',
      username: 'phuonganh_neu_k64',
      fullName: 'Bùi Phương Anh',
      cohortLabel: 'K64 • Kinh tế đầu tư',
      avatarUrl: null,
      isEduVerified: true,
      mannerTempCelsius: 39.0,
      universityCode: 'NEU',
      universityShortName: 'Kinh tế Quốc dân (NEU)',
      booksCount: 5,
      highlightedCourseCodes: ['KHMI1101', 'KHMA1101', 'NLKT1101', 'TOCB1101'],
      safeSpotShortName: 'Sảnh Tòa A2 • ĐH KTQD',
      safeSpotHint: 'Sảnh tòa nhà Thế kỷ A2 hoặc cổng Trần Đại Nghĩa',
      profileHref: null,
      isCuratedSuggestion: true,
    },
    {
      id: 'sample-neu-2',
      username: 'minhquan_neu_k65',
      fullName: 'Hoàng Minh Quân',
      cohortLabel: 'K65 • Tài chính – Ngân hàng',
      avatarUrl: null,
      isEduVerified: true,
      mannerTempCelsius: 38.3,
      universityCode: 'NEU',
      universityShortName: 'Kinh tế Quốc dân (NEU)',
      booksCount: 4,
      highlightedCourseCodes: ['TOCB1101', 'TOKT1145', 'KHMI1101', 'LLNL1105'],
      safeSpotShortName: 'Cổng Giải Phóng • ĐH KTQD',
      safeSpotHint: 'Cổng chính 207 Giải Phóng hoặc KTX NEU',
      profileHref: null,
      isCuratedSuggestion: true,
    },
    {
      id: 'sample-neu-3',
      username: 'ngocmai_neu_k65',
      fullName: 'Trần Ngọc Mai',
      cohortLabel: 'K65 • Marketing',
      avatarUrl: null,
      isEduVerified: true,
      mannerTempCelsius: 37.9,
      universityCode: 'NEU',
      universityShortName: 'Kinh tế Quốc dân (NEU)',
      booksCount: 4,
      highlightedCourseCodes: ['MKMA1104', 'QTKD1102', 'NLKT1101', 'KHMA1101'],
      safeSpotShortName: 'Thư viện Phạm Văn Đồng • NEU',
      safeSpotHint: 'Sảnh thư viện tòa A2 giờ nghỉ trưa',
      profileHref: null,
      isCuratedSuggestion: true,
    },

    // NUCE
    {
      id: 'sample-nuce-1',
      username: 'thanhdat_huce_k66',
      fullName: 'Nguyễn Thành Đạt',
      cohortLabel: 'K66 • Xây dựng Dân dụng',
      avatarUrl: null,
      isEduVerified: true,
      mannerTempCelsius: 38.2,
      universityCode: 'NUCE',
      universityShortName: 'Xây dựng (NUCE/HUCE)',
      booksCount: 4,
      highlightedCourseCodes: ['SBVL1', 'CHKC1', 'VLXD1', 'HHKT1'],
      safeSpotShortName: 'Cổng 55 Giải Phóng • ĐH Xây Dựng',
      safeSpotHint: 'Sảnh nhà H1 hoặc cổng 55 Giải Phóng',
      profileHref: null,
      isCuratedSuggestion: true,
    },

    // PTIT
    {
      id: 'sample-ptit-1',
      username: 'vietanh_ptit_d22',
      fullName: 'Lê Việt Anh',
      cohortLabel: 'D22 • Công nghệ thông tin',
      avatarUrl: null,
      isEduVerified: true,
      mannerTempCelsius: 38.5,
      universityCode: 'PTIT',
      universityShortName: 'Bưu chính VT (PTIT)',
      booksCount: 5,
      highlightedCourseCodes: ['INT1306', 'INT1313', 'BAS1203', 'BAS1201'],
      safeSpotShortName: 'Cổng PTIT • Km10 Nguyễn Trãi',
      safeSpotHint: 'Sảnh nhà A2 PTIT hoặc Ga Metro Văn Quán',
      profileHref: null,
      isCuratedSuggestion: true,
    },

    // FTU
    {
      id: 'sample-ftu-1',
      username: 'khanhchi_ftu_k61',
      fullName: 'Phạm Khánh Chi',
      cohortLabel: 'K61 • Kinh tế đối ngoại',
      avatarUrl: null,
      isEduVerified: true,
      mannerTempCelsius: 38.8,
      universityCode: 'FTU',
      universityShortName: 'Ngoại thương (FTU)',
      booksCount: 4,
      highlightedCourseCodes: ['KTE201', 'TMA302', 'KHMI1101'],
      safeSpotShortName: 'Cổng 91 Chùa Láng • FTU',
      safeSpotHint: 'Sảnh nhà A hoặc cổng chính 91 Chùa Láng',
      profileHref: null,
      isCuratedSuggestion: true,
    },

    // HLU
    {
      id: 'sample-hlu-1',
      username: 'minhnguyet_hlu_k47',
      fullName: 'Đặng Minh Nguyệt',
      cohortLabel: 'K47 • Luật Kinh tế',
      avatarUrl: null,
      isEduVerified: true,
      mannerTempCelsius: 38.4,
      universityCode: 'HLU',
      universityShortName: 'ĐH Luật HN (HLU)',
      booksCount: 4,
      highlightedCourseCodes: ['LAW201', 'LDS101', 'LHS102'],
      safeSpotShortName: 'Cổng 87 Nguyễn Chí Thanh • HLU',
      safeSpotHint: 'Sảnh nhà A ĐH Luật Hà Nội',
      profileHref: null,
      isCuratedSuggestion: true,
    },
  ] as const;
