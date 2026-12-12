/**
 * Server-Side Image Upload Magic-Byte & MIME Validator (`src/lib/media/validate-upload.ts`).
 * Chống giả mạo phần mở rộng / Content-Type (ví dụ: đổi tên `.svg` chứa XSS hoặc `.exe`/`.html` thành `.webp`).
 */

export const ALLOWED_UPLOAD_IMAGE_MIMES = [
  'image/webp',
  'image/jpeg',
  'image/png',
  'image/heic',
  'image/heif',
] as const;

export type AllowedUploadImageMime = (typeof ALLOWED_UPLOAD_IMAGE_MIMES)[number];

export const DEFAULT_SERVER_MAX_IMAGE_BYTES = 300 * 1024; // 300KB mặc định sau nén WebP
export const SERVER_MAX_RAW_ANALYZE_BYTES = 5 * 1024 * 1024; // 5MB cho fallback HEIC / phân tích ảnh

export type UploadValidationErrorCode =
  | 'EMPTY_FILE'
  | 'FILE_TOO_LARGE'
  | 'INVALID_MAGIC_BYTES'
  | 'MIME_MISMATCH';

export interface ValidateUploadOptions {
  declaredMime?: string | null;
  maxBytes?: number;
  allowHeic?: boolean;
}

export type ValidateUploadResult =
  | {
      ok: true;
      detectedMime: AllowedUploadImageMime;
      byteLength: number;
    }
  | {
      ok: false;
      code: UploadValidationErrorCode;
      message: string;
    };

const HEIC_BRANDS = new Set(['heic', 'heix', 'hevc', 'hevx']);
const HEIF_BRANDS = new Set(['mif1', 'msf1']);
const DISALLOWED_ISOBMFF_VIDEO_BRANDS = new Set([
  'isom',
  'iso2',
  'mp41',
  'mp42',
  'avc1',
  'qt  ',
  'm4v ',
  '3gp4',
]);

function toUint8Array(input: Uint8Array | ArrayBuffer): Uint8Array {
  return input instanceof Uint8Array ? input : new Uint8Array(input);
}

function readAscii(bytes: Uint8Array, start: number, length: number): string {
  if (start < 0 || start + length > bytes.length) {
    return '';
  }
  let out = '';
  for (let i = start; i < start + length; i += 1) {
    out += String.fromCharCode(bytes[i]!);
  }
  return out;
}

/**
 * Nhận diện định dạng ảnh thực sự dựa trên chữ ký nhị phân (Magic Bytes) đầu tệp.
 * Tuyệt đối từ chối SVG (`image/svg+xml`) để triệt tiêu nguy cơ Stored XSS.
 */
export function detectImageMimeFromMagicBytes(
  input: Uint8Array | ArrayBuffer
): AllowedUploadImageMime | null {
  const bytes = toUint8Array(input);
  if (bytes.length < 12) {
    return null;
  }

  // 1. WebP: RIFF (0..3) + WEBP (8..11)
  if (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return 'image/webp';
  }

  // 2. JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }

  // 3. PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return 'image/png';
  }

  // 4. ISO Base Media File Format (HEIC / HEIF): bytes 4..7 === "ftyp"
  // Bắt buộc kiểm tra chặt major brand trong danh sách ảnh HEIC/HEIF hợp lệ,
  // từ chối tuyệt đối container video MP4/MOV dùng chung box `ftyp` (vd: ftypisom, ftypmp42, ftypqt).
  if (readAscii(bytes, 4, 4) === 'ftyp') {
    const majorBrand = readAscii(bytes, 8, 4).toLowerCase();
    if (DISALLOWED_ISOBMFF_VIDEO_BRANDS.has(majorBrand)) {
      return null;
    }
    if (HEIC_BRANDS.has(majorBrand)) {
      return 'image/heic';
    }
    if (HEIF_BRANDS.has(majorBrand)) {
      return 'image/heif';
    }
    return null;
  }

  return null;
}

function areMimesCompatible(
  declaredRaw: string,
  detected: AllowedUploadImageMime
): boolean {
  const declared = declaredRaw.trim().toLowerCase().split(';')[0]?.trim() ?? '';
  if (!declared || declared === 'application/octet-stream') {
    return true;
  }
  if (declared === 'image/jpg' && detected === 'image/jpeg') {
    return true;
  }
  if (
    (declared === 'image/heic' || declared === 'image/heif') &&
    (detected === 'image/heic' || detected === 'image/heif')
  ) {
    return true;
  }
  return declared === detected;
}

/**
 * Kiểm chứng toàn diện tệp ảnh tải lên phía Server (kích thước + magic bytes + đối chiếu MIME khai báo).
 */
export function validateUploadedImageBytes(
  input: Uint8Array | ArrayBuffer,
  options?: ValidateUploadOptions
): ValidateUploadResult {
  const bytes = toUint8Array(input);
  const maxBytes = options?.maxBytes ?? DEFAULT_SERVER_MAX_IMAGE_BYTES;
  const allowHeic = options?.allowHeic ?? true;

  if (bytes.byteLength === 0) {
    return {
      ok: false,
      code: 'EMPTY_FILE',
      message: 'Dữ liệu ảnh tải lên bị rỗng.',
    };
  }

  if (bytes.byteLength > maxBytes) {
    const maxKb = Math.round(maxBytes / 1024);
    return {
      ok: false,
      code: 'FILE_TOO_LARGE',
      message: `Dung lượng ảnh vượt quá giới hạn cho phép (${maxKb}KB).`,
    };
  }

  const detectedMime = detectImageMimeFromMagicBytes(bytes);
  if (!detectedMime) {
    return {
      ok: false,
      code: 'INVALID_MAGIC_BYTES',
      message:
        'Tệp tải lên không có chữ ký ảnh hợp lệ (chỉ chấp nhận WebP, JPEG, PNG hoặc HEIC).',
    };
  }

  if (
    !allowHeic &&
    (detectedMime === 'image/heic' || detectedMime === 'image/heif')
  ) {
    return {
      ok: false,
      code: 'INVALID_MAGIC_BYTES',
      message: 'Định dạng HEIC cần được chuyển sang WebP/JPEG trước khi gửi lên.',
    };
  }

  if (
    options?.declaredMime &&
    !areMimesCompatible(options.declaredMime, detectedMime)
  ) {
    return {
      ok: false,
      code: 'MIME_MISMATCH',
      message: `Loại MIME khai báo (${options.declaredMime}) không khớp với dữ liệu thực tế (${detectedMime}).`,
    };
  }

  return {
    ok: true,
    detectedMime,
    byteLength: bytes.byteLength,
  };
}
