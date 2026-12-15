import 'server-only';

import {
  normalizeCourseCode,
  type HanoiUniversityCode,
} from '@/lib/constants/academics';
import {
  HANOI_CAMPUS_SEARCH_ALIASES,
  stripVietnameseAccents,
} from '@/lib/search/normalize-vi';

/**
 * Nhóm 1: Từ điển viết tắt môn học, học phần & giáo trình phổ biến tại các trường ĐH Hà Nội
 * (ưu tiên cụm Bách–Kinh–Xây, Hòa Lạc FPT/ĐHQGHN, Cầu Giấy).
 */
export const COURSE_SLANG_DICTIONARY: Readonly<Record<string, string>> = {
  // Toán - Lý - Đại cương Bách Khoa / ĐHQG / Xây dựng / PTIT
  gt1: 'giai tich 1',
  gt2: 'giai tich 2',
  gt3: 'giai tich 3',
  'gt 1': 'giai tich 1',
  'gt 2': 'giai tich 2',
  'gt 3': 'giai tich 3',
  dstt: 'dai so tuyen tinh',
  ds: 'dai so',
  vldc: 'vat ly dai cuong',
  vldc1: 'vat ly dai cuong 1',
  vldc2: 'vat ly dai cuong 2',
  'vldc 1': 'vat ly dai cuong 1',
  'vldc 2': 'vat ly dai cuong 2',
  xstk: 'xac suat thong ke',
  trr: 'toan roi rac',
  tcc: 'toan cao cap',
  tcc1: 'toan cao cap 1',
  tcc2: 'toan cao cap 2',
  hhgt: 'hinh hoc hoa hinh',
  vekt: 've ky thuat',
  sbvl: 'suc ben vat lieu',
  chkt: 'co hoc ket cau',
  vlxd: 'vat lieu xay dung',
  ctm: 'chi tiet may',
  ktd: 'ky thuat dien',
  dtdt: 'dien tu tuong tu',
  dths: 'dien tu so',
  hhdc: 'hoa hoc dai cuong',

  // CNTT / Khoa học máy tính (HUST, UET, PTIT)
  ctdl: 'cau truc du lieu giai thuat',
  ctdlgt: 'cau truc du lieu giai thuat',
  dsa: 'cau truc du lieu giai thuat',
  csdl: 'co so du lieu',
  oop: 'lap trinh huong doi tuong',
  nmcnpm: 'nhap mon cong nghe phan mem',
  cnpm: 'cong nghe phan mem',
  hdh: 'he dieu hanh',
  nlhdh: 'nguyen ly he dieu hanh',
  mmt: 'mang may tinh',
  ktmt: 'kien truc may tinh',
  ttnt: 'tri tue nhan tao',
  pplt: 'phuong phap lap trinh',
  ltc: 'lap trinh c',
  ltcb: 'lap trinh co ban',
  tkw: 'thiet ke web',
  anm: 'an ninh mang',
  khmt: 'khoa hoc may tinh',
  httt: 'he thong thong tin',

  // Mã môn FPTU Hòa Lạc phổ biến
  prf: 'prf192',
  pro: 'pro192',
  csd: 'csd201',
  dbi: 'dbi202',
  swp: 'swp391',
  prj: 'prj301',
  lab211: 'lab211',
  mad: 'mad101',
  mae: 'mae101',
  mas: 'mas291',
  osg: 'osg202',
  nwc: 'nwc203',
  wed: 'wed201',
  iot: 'iot102',
  swr: 'swr302',
  swt: 'swt301',
  prn: 'prn211',
  exe: 'exe101',
  csi: 'csi104',
  cea: 'cea201',
  vov: 'vovinam',
  jpn: 'tieng nhat',
  trs: 'tieng anh du bi',

  // Kinh tế - Luật - Lý luận chính trị (NEU, FTU, HLU, TMU, BAV, AJC)
  ktvm: 'kinh te vi mo',
  ktvimo: 'kinh te vi mo',
  ktvimo1: 'kinh te vi mo',
  ktvimo2: 'kinh te vi mo',
  ktvi: 'kinh te vi mo',
  ktvimo2b: 'kinh te vi mo 2',
  ktvimoa: 'kinh te vi mo',
  ktct: 'kinh te chinh tri',
  ktqt: 'kinh te quoc te',
  nlkt: 'nguyen ly ke toan',
  kttc: 'ke toan tai chinh',
  tcdn: 'tai chinh doanh nghiep',
  qtkd: 'quan tri kinh doanh',
  qth: 'quan tri hoc',
  mkt: 'marketing can ban',
  tkdn: 'thong ke doanh nghiep',
  triet: 'triet hoc mac lenin',
  pldc: 'phap luat dai cuong',
  mac: 'mac lenin',
  tthcm: 'tu tuong ho chi minh',
  lsd: 'lich su dang',
  cnxhkh: 'chu nghia xa hoi khoa hoc',
  gdqp: 'giao duc quoc phong',
  lkt: 'luat kinh te',
  lds: 'luat dan su',
  lhs: 'luat hinh su',
  gt: 'giao trinh',
  tl: 'tai lieu',
  dc: 'de cuong',
  'de cuong': 'de cuong on thi',
  'sach cu': 'giao trinh cu',
};

/**
 * Nhóm 2: Từ điển viết tắt trường học, cụm trường, KTX & khu vực sinh viên Hà Nội.
 * Kế thừa toàn bộ `HANOI_CAMPUS_SEARCH_ALIASES` từ `normalize-vi.ts` và mở rộng cụm Hòa Lạc / Bách-Kinh-Xây / Cầu Giấy.
 */
const NORMALIZED_BASE_CAMPUS_ALIASES: Record<string, string> =
  Object.fromEntries(
    Object.entries(HANOI_CAMPUS_SEARCH_ALIASES).map(([k, v]) => [
      k.toLowerCase(),
      v,
    ])
  );

export const CAMPUS_SLANG_DICTIONARY: Readonly<Record<string, string>> = {
  ...NORMALIZED_BASE_CAMPUS_ALIASES,
  // Mở rộng cụm Hòa Lạc (FPT / ĐHQGHN)
  fptu: 'fpt hoa lac',
  fpt: 'fpt hoa lac',
  hl: 'hoa lac',
  holac: 'hoa lac',
  'hoa lac': 'hoa lac thach that',
  dom: 'ky tuc xa fpt',
  'dom a': 'ky tuc xa fpt hoa lac',
  'dom b': 'ky tuc xa fpt hoa lac',
  'dom c': 'ky tuc xa fpt hoa lac',
  'dom d': 'ky tuc xa fpt hoa lac',
  'dom e': 'ky tuc xa fpt hoa lac',
  'dom f': 'ky tuc xa fpt hoa lac',
  'dom g': 'ky tuc xa fpt hoa lac',
  'dom h': 'ky tuc xa fpt hoa lac',
  alpha: 'toa alpha fpt hoa lac',
  beta: 'toa beta fpt hoa lac',

  // Mở rộng cụm Bách – Kinh – Xây
  nuce: 'xay dung',
  bkx: 'bach kinh xay',
  'bach kinh xay': 'bach khoa kinh te quoc dan xay dung',
  tdn: 'tran dai nghia',
  tqb: 'ta quang buu',
  parabol: 'cong parabol bach khoa',
  'ktx bk': 'ky tuc xa bach khoa',
  'ktx b7': 'ky tuc xa bach khoa',
  'ktx neu': 'ky tuc xa kinh te quoc dan',
  hbt: 'hai ba trung',

  // Mở rộng cụm ĐHQGHN & Cầu Giấy
  vnu: 'dai hoc quoc gia',
  uet: 'cong nghe vnu',
  ulis: 'ngoai ngu vnu',
  hus: 'khoa hoc tu nhien',
  ussh: 'khoa hoc xa hoi nhan van',
  ueb: 'kinh te vnu',
  cg: 'cau giay',
  xt: 'xuan thuy',
  'ktx my dinh': 'ky tuc xa my dinh',
  'ktx me tri': 'ky tuc xa me tri',
  'ktx ngoai ngu': 'ky tuc xa ngoai ngu',
  'duy tan': 'cum duy tan cau giay',

  // Mở rộng các quận & cụm trường khác
  dd: 'dong da',
  'chua lang': 'ngoai thuong chua lang',
  'chua boc': 'ngan hang chua boc',
  tx: 'thanh xuan',
  hd: 'ha dong',
  gl: 'gia lam',
  ntl: 'nam tu liem',
  btl: 'bac tu liem',
  aof: 'hoc vien tai chinh',
  hvtc: 'hoc vien tai chinh',
  epu: 'dai hoc dien luc',
  hup: 'dai hoc duoc ha noi',
  tlu2: 'dai hoc thang long',
  phenikaa: 'phenikaa ha dong',
  vinuni: 'vinuni gia lam',
};

/**
 * Nhóm 3: Tiếng lóng đồ phòng trọ, KTX, dụng cụ học tập & công nghệ sinh viên Hà Nội.
 */
export const DORM_AND_TECH_SLANG_DICTIONARY: Readonly<Record<string, string>> =
  {
    // Đồ điện & gia dụng phòng trọ
    'ca nau mi': 'noi lau dien mini',
    'ca mi': 'noi lau dien mini',
    'noi lau mini': 'noi lau dien mini',
    'chao dien': 'noi lau dien mini',
    'am sieu toc': 'binh dun sieu toc',
    'binh sieu toc': 'binh dun sieu toc',
    'am nuoc': 'binh dun sieu toc',
    'noi com': 'noi com dien',
    'noi com mini': 'noi com dien mini',
    'bep tu': 'bep tu don',
    'quat dung': 'quat cay',
    'quat lung': 'quat cay',
    'quat tich dien': 'quat mini sac dien',
    'quat ktx': 'quat mini kep giuong',
    'o cam': 'o cam dien keo dai',
    'o dien': 'o cam dien keo dai',
    'may say': 'may say toc',
    'ban la': 'ban ui hoi nuoc',

    // Dụng cụ học tập & Máy tính Casio
    'casio 580': 'casio fx 580vn x',
    'fx 580': 'casio fx 580vn x',
    fx580: 'casio fx 580vn x',
    '580vnx': 'casio fx 580vn x',
    'casio 880': 'casio fx 880btg',
    'fx 880': 'casio fx 880btg',
    fx880: 'casio fx 880btg',
    '880btg': 'casio fx 880btg',
    'casio 570': 'casio fx 570vn plus',
    'fx 570': 'casio fx 570vn plus',
    mtbt: 'may tinh bo tui casio',
    'den hoc': 'den ban chong can',
    'den ban': 'den ban chong can',
    'thuoc t': 'dung cu ve ky thuat',
    'bang ve': 'dung cu ve ky thuat',
    'ong dung ban ve': 'dung cu ve ky thuat',
    'giay ve': 'giay ve ky thuat',

    // Bàn ghế & nội thất phòng trọ / KTX
    'ban gap': 'ban hoc gap gon',
    'ban xep': 'ban hoc gap gon',
    'ban sinh vien': 'ban hoc gap gon',
    'ban giuong': 'ban hoc gap gon',
    'tu vai': 'tu quan ao vai',
    'tu nhua': 'tu quan ao nhua',
    'ke sach': 'gia sach',
    'ke go': 'gia sach go',
    'gia treo': 'gia phoi quan ao',
    'cay phoi': 'gia phoi quan ao',
    'sao phoi': 'gia phoi quan ao',
    'ghe xoay': 'ghe xoay van phong',
    'ghe cong thai hoc': 'ghe xoay luoi',
    'ghe gap': 'ghe xep sinh vien',
    'nem gap': 'dem gap sinh vien',
    'dem mong': 'dem gap sinh vien',
    'man chup': 'man chup ktx',
    'man ktx': 'man chup ktx',
    'rem giuong': 'rem che giuong ktx',
    'ga giuong': 'chan ga goi',
    'thung dung do': 'hop luu tru do tro',

    // Phụ kiện công nghệ & Laptop
    mh: 'man hinh',
    'man hinh roi': 'man hinh may tinh',
    'bp co': 'ban phim co',
    'phim co': 'ban phim co',
    bp: 'ban phim',
    'tai nghe': 'tai nghe headphone',
    tn: 'tai nghe',
    'tai nghe bt': 'tai nghe bluetooth',
    'tai nghe tws': 'tai nghe khong day',
    'loa bt': 'loa bluetooth',
    sdp: 'pin sac du phong',
    'sac du phong': 'pin sac du phong',
    'cu sac': 'cu sac nhanh',
    'cap sac': 'day sac nhanh',
    'gia do lap': 'gia do laptop',
    'de tan nhiet': 'gia do laptop',
    'balo lap': 'balo laptop',
    'cap sach': 'balo sinh vien',
    'chuot logi': 'chuot logitech',
    'chuot khong day': 'chuot bluetooth',
    'hub type c': 'cong chuyen doi usb c',
    ssd: 'o cung ssd',
    ram: 'ram laptop',
    ipad: 'may tinh bang ipad',
    'but cam ung': 'but cam ung ipad',

    // Di chuyển & đời sống sinh viên
    'xe dap mini': 'xe dap sinh vien',
    'xe dap the thao': 'xe dap dia hinh',
    'ao the duc': 'dong phuc the duc',
    'vo phuc': 'dong phuc vovinam',
    'ao quoc phong': 'dong phuc quoc phong',
    'pass gap': 'thanh ly chuyen tro',
    'don phong': 'combo chuyen tro',
    'ra truong': 'combo chuyen tro',
  };

export const HANOI_SLANG_DICTIONARY: Readonly<Record<string, string>> = {
  ...COURSE_SLANG_DICTIONARY,
  ...CAMPUS_SLANG_DICTIONARY,
  ...DORM_AND_TECH_SLANG_DICTIONARY,
};

const UNIVERSITY_TOKEN_TO_CODE: Readonly<Record<string, HanoiUniversityCode>> =
  {
    bk: 'HUST',
    bkhn: 'HUST',
    dhbk: 'HUST',
    hust: 'HUST',
    'bach khoa': 'HUST',
    fpt: 'FPTU',
    fptu: 'FPTU',
    hl: 'FPTU',
    holac: 'FPTU',
    dom: 'FPTU',
    'fpt hoa lac': 'FPTU',
    vnu: 'VNU',
    uet: 'VNU',
    ulis: 'VNU',
    hus: 'VNU',
    ussh: 'VNU',
    ueb: 'VNU',
    qghn: 'VNU',
    dhqg: 'VNU',
    dhqghn: 'VNU',
    ktqd: 'NEU',
    neu: 'NEU',
    'kinh te quoc dan': 'NEU',
    xd: 'NUCE',
    dhxd: 'NUCE',
    huce: 'NUCE',
    nuce: 'NUCE',
    'xay dung': 'NUCE',
    ptit: 'PTIT',
    hvbcvt: 'PTIT',
    hnue: 'HNUE',
    dhsp: 'HNUE',
    ajc: 'AJC',
    hvbc: 'AJC',
    tmu: 'TMU',
    dhtm: 'TMU',
    hmu: 'HMU',
    ftu: 'FTU',
    dhnt: 'FTU',
    hlu: 'HLU',
  };

const COURSE_CODE_PREFIX_BLOCKLIST = new Set<string>([
  'fx',
  'casio',
  'iphone',
  'ipad',
  'mac',
  'dell',
  'asus',
  'acer',
  'hp',
  'sony',
  'jbl',
  'logi',
  'g102',
  'rtx',
  'gtx',
  'usb',
  'ssd',
  'ram',
  'led',
  'vnd',
  'ktx',
  'dom',
  'km',
  'lo',
  'so',
  'tang',
  'phong',
  'size',
  'doi',
  'nam',
  'gia',
  'ban',
  'mua',
  'can',
  'tim',
  'tot',
  'moi',
]);

const COMPACT_COURSE_CODE_REGEX = /^([a-z]{2,5})(\d{3,4}[a-z]?)$/;
const COURSE_PREFIX_REGEX = /^[a-z]{2,5}$/;
const COURSE_NUMBER_REGEX = /^\d{3,4}[a-z]?$/;

export interface HanoiSearchTokenGroup {
  original: string;
  expanded: string;
  originalTokens: string[];
  expandedTokens: string[];
  isExpanded: boolean;
  courseCode?: string;
}

export interface ExpandedHanoiSearchQuery {
  raw: string;
  normalized: string;
  expandedTerms: string[];
  detectedCourseCode: string | null;
  detectedUniversityCode: HanoiUniversityCode | null;
  tokenGroups: HanoiSearchTokenGroup[];
}

function tryDetectCompactCourseCode(token: string): string | null {
  const match = COMPACT_COURSE_CODE_REGEX.exec(token);
  if (!match) return null;
  const prefix = match[1]!;
  if (COURSE_CODE_PREFIX_BLOCKLIST.has(prefix)) {
    return null;
  }
  return normalizeCourseCode(token);
}

/**
 * Chuẩn hóa & mở rộng truy vấn tìm kiếm theo tiếng lóng sinh viên Hà Nội.
 * Tái sử dụng `stripVietnameseAccents` & `HANOI_CAMPUS_SEARCH_ALIASES` từ `normalize-vi.ts`.
 * Khớp tham lam cụm 3 từ -> 2 từ -> 1 từ, tự nhận diện mã môn (`MI1111`, `PRF192`) và mã trường (`HUST`, `FPTU`, `VNU`...).
 */
export function expandHanoiSearchQuery(raw: string): ExpandedHanoiSearchQuery {
  if (!raw || !raw.trim()) {
    return {
      raw: '',
      normalized: '',
      expandedTerms: [],
      detectedCourseCode: null,
      detectedUniversityCode: null,
      tokenGroups: [],
    };
  }

  const asciiBase = stripVietnameseAccents(raw)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

  if (!asciiBase) {
    return {
      raw,
      normalized: '',
      expandedTerms: [],
      detectedCourseCode: null,
      detectedUniversityCode: null,
      tokenGroups: [],
    };
  }

  const tokens = asciiBase.split(/\s+/).filter(Boolean).slice(0, 16);
  const tokenGroups: HanoiSearchTokenGroup[] = [];
  const expandedTermsSet = new Set<string>();
  const normalizedOutTokens: string[] = [];

  let detectedCourseCode: string | null = null;
  let detectedUniversityCode: HanoiUniversityCode | null = null;

  let i = 0;
  while (i < tokens.length) {
    let matchedPhraseLen = 0;
    let matchedOriginal = '';
    let matchedExpanded = '';

    // 1. Khớp tham lam từ điển tiếng lóng 3 từ -> 2 từ -> 1 từ
    for (let windowLen = Math.min(3, tokens.length - i); windowLen >= 1; windowLen--) {
      const candidate = tokens.slice(i, i + windowLen).join(' ');
      const mapped = HANOI_SLANG_DICTIONARY[candidate];
      if (mapped) {
        matchedPhraseLen = windowLen;
        matchedOriginal = candidate;
        matchedExpanded = mapped;
        break;
      }
    }

    if (matchedPhraseLen > 0) {
      const uniFromOrig = UNIVERSITY_TOKEN_TO_CODE[matchedOriginal];
      if (!detectedUniversityCode && uniFromOrig) {
        detectedUniversityCode = uniFromOrig;
      }

      const courseFromExpanded = tryDetectCompactCourseCode(matchedExpanded);
      if (!detectedCourseCode && courseFromExpanded) {
        detectedCourseCode = courseFromExpanded;
      }

      const originalTokens = matchedOriginal.split(' ').filter(Boolean);
      const expandedTokens = matchedExpanded.split(' ').filter(Boolean);
      expandedTermsSet.add(matchedExpanded);
      normalizedOutTokens.push(...expandedTokens);

      tokenGroups.push({
        original: matchedOriginal,
        expanded: matchedExpanded,
        originalTokens,
        expandedTokens,
        isExpanded: matchedOriginal !== matchedExpanded,
        courseCode: courseFromExpanded ?? undefined,
      });

      i += matchedPhraseLen;
      continue;
    }

    // 2. Nhận diện mã môn viết rời 2 token (VD: "mi 1111" -> "MI1111", "int 2204" -> "INT2204")
    const curr = tokens[i]!;
    const next = tokens[i + 1];
    if (
      next &&
      COURSE_PREFIX_REGEX.test(curr) &&
      COURSE_NUMBER_REGEX.test(next) &&
      !COURSE_CODE_PREFIX_BLOCKLIST.has(curr)
    ) {
      const compactLower = `${curr}${next}`;
      const normalizedCode = normalizeCourseCode(compactLower);
      if (normalizedCode) {
        if (!detectedCourseCode) {
          detectedCourseCode = normalizedCode;
        }
        expandedTermsSet.add(compactLower);
        normalizedOutTokens.push(compactLower);
        tokenGroups.push({
          original: `${curr} ${next}`,
          expanded: compactLower,
          originalTokens: [curr, next],
          expandedTokens: [compactLower],
          isExpanded: true,
          courseCode: normalizedCode,
        });
        i += 2;
        continue;
      }
    }

    // 3. Token đơn thông thường (kiểm tra mã môn liền hoặc mã trường)
    const compactCourse = tryDetectCompactCourseCode(curr);
    if (!detectedCourseCode && compactCourse) {
      detectedCourseCode = compactCourse;
    }

    const uniCode = UNIVERSITY_TOKEN_TO_CODE[curr];
    if (!detectedUniversityCode && uniCode) {
      detectedUniversityCode = uniCode;
    }

    normalizedOutTokens.push(curr);
    tokenGroups.push({
      original: curr,
      expanded: curr,
      originalTokens: [curr],
      expandedTokens: [curr],
      isExpanded: false,
      courseCode: compactCourse ?? undefined,
    });
    i += 1;
  }

  return {
    raw,
    normalized: normalizedOutTokens.join(' ').replace(/\s+/g, ' ').trim(),
    expandedTerms: Array.from(expandedTermsSet),
    detectedCourseCode,
    detectedUniversityCode,
    tokenGroups: tokenGroups.slice(0, 12),
  };
}
