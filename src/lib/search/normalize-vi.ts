/**
 * Module chuẩn hóa tìm kiếm tiếng Việt không dấu & ánh xạ từ viết tắt cụm trường Hà Nội.
 * Đảm bảo kết quả tìm kiếm đồng nhất 100% giữa PGlite (local dev/CI) và PostgreSQL 16 (production).
 */

/**
 * Bảng ánh xạ các từ viết tắt trường đại học / THPT / ký túc xá phổ biến của sinh viên Hà Nội.
 * Chỉ ánh xạ các mã viết tắt đặc thù, không trùng từ vựng tiếng Việt thông thường.
 */
export const HANOI_CAMPUS_SEARCH_ALIASES: Readonly<Record<string, string>> = {
  // Cụm Bách - Kinh - Xây (Hai Bà Trưng)
  bk: 'bach khoa',
  bkhn: 'bach khoa',
  dhbk: 'bach khoa',
  hust: 'bach khoa',
  ktqd: 'kinh te quoc dan',
  neu: 'kinh te quoc dan',
  xd: 'xay dung',
  dhxd: 'xay dung',
  huce: 'xay dung',

  // Cụm ĐHQGHN & Cầu Giấy - Xuân Thủy
  qghn: 'quoc gia',
  dhqg: 'quoc gia',
  dhqghn: 'quoc gia',
  vnu: 'quoc gia',
  hnue: 'su pham',
  dhsp: 'su pham',
  ajc: 'bao chi',
  hvbc: 'bao chi',
  tmu: 'thuong mai',
  dhtm: 'thuong mai',

  // Cụm Đống Đa (Chùa Láng - Tây Sơn - Chùa Bộc)
  ftu: 'ngoai thuong',
  dhnt: 'ngoai thuong',
  hlu: 'luat ha noi',
  dav: 'ngoai giao',
  hvng: 'ngoai giao',
  tlu: 'thuy loi',
  dhtl: 'thuy loi',
  bav: 'ngan hang',
  hvnh: 'ngan hang',
  hmu: 'y ha noi',

  // Cụm Hà Đông - Thanh Xuân - Bắc/Nam Từ Liêm - Hòa Lạc - Gia Lâm
  ptit: 'buu chinh vien thong',
  hvbcvt: 'buu chinh vien thong',
  hau: 'kien truc',
  dhkt: 'kien truc',
  hanu: 'dai hoc ha noi',
  haui: 'cong nghiep',
  dhcn: 'cong nghiep',
  utc: 'giao thong van tai',
  gtvt: 'giao thong van tai',
  vnua: 'nong nghiep',
  hvnn: 'nong nghiep',
  ams: 'amsterdam',

  // Từ viết tắt đời sống sinh viên
  ktx: 'ky tuc xa',
};

/**
 * Bỏ dấu tiếng Việt chuẩn (bao gồm đ/Đ -> d/D), giữ nguyên chữ và số.
 */
export function stripVietnameseAccents(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D');
}

/**
 * Chuẩn hóa chuỗi tìm kiếm tiếng Việt:
 * 1. Bỏ dấu tiếng Việt (kể cả đ -> d) và chuyển về chữ thường
 * 2. Thay thế mọi ký tự đặc biệt / dấu câu thành khoảng trắng
 * 3. Mở rộng từ viết tắt cụm trường Hà Nội (bk -> bach khoa, ktqd -> kinh te quoc dan, xd -> xay dung, qghn -> quoc gia...)
 * 4. Gom gọn khoảng trắng thừa
 */
export function normalizeVietnameseSearch(input: string): string {
  if (!input) {
    return '';
  }

  const base = stripVietnameseAccents(input)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

  if (!base) {
    return '';
  }

  const rawTokens = base.split(/\s+/);
  const expandedTokens: string[] = [];

  for (const token of rawTokens) {
    const alias = HANOI_CAMPUS_SEARCH_ALIASES[token];
    if (alias) {
      expandedTokens.push(...alias.split(' '));
    } else {
      expandedTokens.push(token);
    }
  }

  return expandedTokens.join(' ').replace(/\s+/g, ' ').trim();
}

/**
 * Tách truy vấn người dùng thành danh sách token duy nhất đã chuẩn hóa để khớp `AND` bằng `ILIKE`.
 * Giữ cả token 1 ký tự quan trọng như số tập/học phần ("giai tich 1", "lap trinh c").
 */
export function tokenizeVietnameseSearchQuery(query: string): string[] {
  const normalized = normalizeVietnameseSearch(query);
  if (!normalized) {
    return [];
  }

  return Array.from(new Set(normalized.split(' ').filter(Boolean))).slice(0, 12);
}

/**
 * Thoát các ký tự đại diện SQL LIKE (`%`, `_`, `\`) trước khi đưa token vào mẫu `ILIKE`.
 */
export function escapeSqlLikeToken(token: string): string {
  return token.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

export interface NormalizedListingSearchInput {
  title: string;
  courseCode?: string | null;
  schoolName?: string | null;
  landmarkName?: string | null;
  landmarkShortName?: string | null;
  districtLabel?: string | null;
  categoryName?: string | null;
  examTag?: string | null;
  description?: string | null;
}

/**
 * Chuẩn hóa duy nhất một nguồn chuẩn (SSOT) cho chuỗi `listings.search_text` từ danh sách trường văn bản:
 * - Bỏ dấu tiếng Việt (kể cả đ -> d), đưa về chữ thường ASCII
 * - Mở rộng từ viết tắt cụm trường Hà Nội (bk, ktqd, xd, qghn, fptu, ktx...)
 * - Bảo toàn song song cả token gốc lẫn token đã mở rộng để khớp 2 chiều tuyệt đối.
 */
export function buildNormalizedSearchTextFromParts(
  parts: ReadonlyArray<string | null | undefined>
): string {
  const rawJoined = parts
    .filter((part): part is string => Boolean(part && part.trim().length > 0))
    .join(' ');

  if (!rawJoined) {
    return '';
  }

  const rawAscii = stripVietnameseAccents(rawJoined)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

  const aliasExpanded = normalizeVietnameseSearch(rawJoined);

  const mergedTokens = Array.from(
    new Set(`${aliasExpanded} ${rawAscii}`.split(/\s+/).filter(Boolean))
  );

  return mergedTokens.join(' ');
}

/**
 * Xây dựng chuỗi `searchNormalized` (`listings.search_text`) gom đầy đủ:
 * title + courseCode + schoolName + landmark + district + category + description_snippet (360 ký tự đầu).
 * Đồng thời lưu kèm token gốc trước khi mở rộng alias để khớp tuyệt đối cả 2 chiều.
 */
export function buildNormalizedListingSearchText(
  input: NormalizedListingSearchInput
): string {
  const descriptionSnippet = input.description
    ? input.description.slice(0, 360)
    : '';

  return buildNormalizedSearchTextFromParts([
    input.title,
    input.courseCode,
    input.schoolName,
    input.landmarkName,
    input.landmarkShortName,
    input.districtLabel,
    input.categoryName,
    input.examTag,
    descriptionSnippet,
  ]);
}
