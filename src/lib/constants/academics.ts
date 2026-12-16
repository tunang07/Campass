import { stripVietnameseAccents } from '@/lib/search/normalize-vi';
import {
  ACADEMIC_TERM_LABELS,
  ACADEMIC_TERM_OPTIONS,
  HANOI_UNIVERSITIES,
  HANOI_UNIVERSITY_BY_CODE,
  HANOI_UNIVERSITY_CODES,
  QUICK_RADIUS_ANCHOR_SLUGS,
  QUICK_RADIUS_KM_OPTIONS,
  getQuickRadiusAnchorBySlug,
  getUniversityLabel,
  type HanoiUniversityCode,
  type HanoiUniversityOption,
  type QuickRadiusAnchorOption,
} from '@/lib/constants/academics-light';

export {
  ACADEMIC_TERM_LABELS,
  ACADEMIC_TERM_OPTIONS,
  HANOI_UNIVERSITIES,
  HANOI_UNIVERSITY_BY_CODE,
  HANOI_UNIVERSITY_CODES,
  QUICK_RADIUS_ANCHOR_SLUGS,
  QUICK_RADIUS_KM_OPTIONS,
  getQuickRadiusAnchorBySlug,
  getUniversityLabel,
  type HanoiUniversityCode,
  type HanoiUniversityOption,
  type QuickRadiusAnchorOption,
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

export interface UniversityCoursePackSuggestion {
  id: string;
  title: string;
  trackLabel: string;
  universityCode: HanoiUniversityCode;
  universityShortName: string;
  courseCodes: readonly string[];
  recommendedSafeSpot: string;
}

/**
 * Danh mục tổ hợp học phần đại cương & chuyên ngành thực tế theo từng trường ĐH Hà Nội
 * (100% minh bạch: không mạo danh sinh viên hư cấu, không gắn huy hiệu .edu.vn hay nhiệt độ uy tín giả).
 */
export const CURATED_UNIVERSITY_COURSE_PACKS: readonly UniversityCoursePackSuggestion[] =
  [
    {
      id: 'pack-hust-1',
      title: 'Tổ hợp Toán – Lý – Tin Đại cương',
      trackLabel: 'Năm 1 • Khối Kỹ thuật & CNTT',
      universityCode: 'HUST',
      universityShortName: 'Bách Khoa (HUST)',
      courseCodes: ['MI1111', 'MI1141', 'PH1110', 'IT1110'],
      recommendedSafeSpot: 'Cổng Parabol / Thư viện Tạ Quang Bửu',
    },
    {
      id: 'pack-hust-2',
      title: 'Tổ hợp Cơ sở ngành Khoa học Máy tính',
      trackLabel: 'Năm 2 • Viện CNTT-TT (SoICT)',
      universityCode: 'HUST',
      universityShortName: 'Bách Khoa (HUST)',
      courseCodes: ['IT3011', 'IT3020', 'IT3090', 'IT3100'],
      recommendedSafeSpot: 'Sảnh Nhà B1 / Thư viện Tạ Quang Bửu',
    },
    {
      id: 'pack-hust-3',
      title: 'Tổ hợp Lý luận & Xác suất Thống kê',
      trackLabel: 'Kỳ 2–3 • Đại cương bắt buộc',
      universityCode: 'HUST',
      universityShortName: 'Bách Khoa (HUST)',
      courseCodes: ['MI1121', 'PH1120', 'MI2020', 'SSH1111'],
      recommendedSafeSpot: 'Cổng Trần Đại Nghĩa • KTX B7',
    },
    {
      id: 'pack-fptu-1',
      title: 'Tổ hợp Nền tảng Kỹ thuật Phần mềm',
      trackLabel: 'Kỳ 1–3 • Software Engineering',
      universityCode: 'FPTU',
      universityShortName: 'FPT Hòa Lạc (FPTU)',
      courseCodes: ['PRF192', 'PRO192', 'CSD201', 'DBI202'],
      recommendedSafeSpot: 'Sảnh Tòa Alpha • FPT Hòa Lạc',
    },
    {
      id: 'pack-fptu-2',
      title: 'Tổ hợp Toán Kỹ thuật & Khoa học Máy tính',
      trackLabel: 'Kỳ 1–4 • SE / AI / IA',
      universityCode: 'FPTU',
      universityShortName: 'FPT Hòa Lạc (FPTU)',
      courseCodes: ['MAE101', 'MAD101', 'MAS291', 'CSI104'],
      recommendedSafeSpot: 'Cổng Dom A • FPT Hòa Lạc',
    },
    {
      id: 'pack-fptu-3',
      title: 'Tổ hợp Hệ thống, Mạng & Java Web',
      trackLabel: 'Kỳ 2–4 • Chuyên ngành CNTT',
      universityCode: 'FPTU',
      universityShortName: 'FPT Hòa Lạc (FPTU)',
      courseCodes: ['OSG202', 'NWC203', 'CEA201', 'PRJ301'],
      recommendedSafeSpot: 'Sảnh Tòa Beta • FPT Hòa Lạc',
    },
    {
      id: 'pack-vnu-1',
      title: 'Tổ hợp Cốt lõi CNTT ĐH Công nghệ (UET)',
      trackLabel: 'Năm 1–2 • VNU-UET',
      universityCode: 'VNU',
      universityShortName: 'ĐHQGHN (VNU/UET)',
      courseCodes: ['INT2204', 'INT2210', 'MAT1093', 'INT2211'],
      recommendedSafeSpot: 'Cổng 144 Xuân Thủy / Ga Metro ĐHQGHN',
    },
    {
      id: 'pack-vnu-2',
      title: 'Tổ hợp Toán – Lý Khoa học Tự nhiên',
      trackLabel: 'Năm 1 • VNU-HUS / UET',
      universityCode: 'VNU',
      universityShortName: 'ĐHQGHN (VNU/UET)',
      courseCodes: ['MAT1041', 'MAT1042', 'MAT1093', 'PHY1100'],
      recommendedSafeSpot: 'Cổng 334 Nguyễn Trãi / Ga Thượng Đình',
    },
    {
      id: 'pack-neu-1',
      title: 'Tổ hợp Kinh tế Vi mô – Vĩ mô – Kế toán',
      trackLabel: 'Năm 1 • Đại cương Kinh tế NEU',
      universityCode: 'NEU',
      universityShortName: 'Kinh tế Quốc dân (NEU)',
      courseCodes: ['KHMI1101', 'KHMA1101', 'NLKT1101', 'TOCB1101'],
      recommendedSafeSpot: 'Sảnh Tòa A2 • ĐH KTQD',
    },
    {
      id: 'pack-neu-2',
      title: 'Tổ hợp Marketing – Quản trị – Thống kê',
      trackLabel: 'Năm 1–2 • Quản trị & Tài chính',
      universityCode: 'NEU',
      universityShortName: 'Kinh tế Quốc dân (NEU)',
      courseCodes: ['MKMA1104', 'QTKD1102', 'TOKT1145', 'LLNL1105'],
      recommendedSafeSpot: 'Cổng 207 Giải Phóng • ĐH KTQD',
    },
    {
      id: 'pack-nuce-1',
      title: 'Tổ hợp Cơ học & Vật liệu Xây dựng',
      trackLabel: 'Năm 1–2 • Xây dựng Dân dụng',
      universityCode: 'NUCE',
      universityShortName: 'Xây dựng (NUCE/HUCE)',
      courseCodes: ['SBVL1', 'CHKC1', 'VLXD1', 'HHKT1'],
      recommendedSafeSpot: 'Cổng 55 Giải Phóng • ĐH Xây dựng',
    },
    {
      id: 'pack-ptit-1',
      title: 'Tổ hợp Đại cương & CTDL Bưu chính',
      trackLabel: 'Năm 1–2 • CNTT PTIT',
      universityCode: 'PTIT',
      universityShortName: 'Bưu chính VT (PTIT)',
      courseCodes: ['INT1306', 'INT1313', 'BAS1203', 'BAS1201'],
      recommendedSafeSpot: 'Cổng PTIT Km10 Nguyễn Trãi / Ga Văn Quán',
    },
    {
      id: 'pack-ftu-1',
      title: 'Tổ hợp Kinh tế & Thương mại Quốc tế',
      trackLabel: 'Năm 1–2 • Ngoại thương FTU',
      universityCode: 'FTU',
      universityShortName: 'Ngoại thương (FTU)',
      courseCodes: ['KTE201', 'TMA302', 'KHMI1101'],
      recommendedSafeSpot: 'Cổng 91 Chùa Láng • FTU',
    },
    {
      id: 'pack-hlu-1',
      title: 'Tổ hợp Luật Dân sự & Luật Hình sự',
      trackLabel: 'Năm 1–2 • ĐH Luật Hà Nội',
      universityCode: 'HLU',
      universityShortName: 'ĐH Luật HN (HLU)',
      courseCodes: ['LAW201', 'LDS101', 'LHS102'],
      recommendedSafeSpot: 'Cổng 87 Nguyễn Chí Thanh • HLU',
    },
  ] as const;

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
 * @deprecated Giữ lại tương thích cấu trúc cho unit test danh mục học phần;
 * Giao diện `/book-swap` tuyệt đối chỉ hiển thị người dùng thật từ PostgreSQL và `CURATED_UNIVERSITY_COURSE_PACKS`.
 */
export const CURATED_FEATURED_BOOK_SENIORS: readonly FeaturedBookSeniorCardData[] =
  CURATED_UNIVERSITY_COURSE_PACKS.map((pack) => ({
    id: pack.id,
    username: pack.id.replace(/-/g, '_'),
    fullName: pack.title,
    cohortLabel: pack.trackLabel,
    avatarUrl: null,
    isEduVerified: true,
    mannerTempCelsius: 36.5,
    universityCode: pack.universityCode,
    universityShortName: pack.universityShortName,
    booksCount: pack.courseCodes.length,
    highlightedCourseCodes: [...pack.courseCodes],
    safeSpotShortName: pack.recommendedSafeSpot,
    safeSpotHint: pack.recommendedSafeSpot,
    profileHref: null,
    isCuratedSuggestion: true,
  }));
