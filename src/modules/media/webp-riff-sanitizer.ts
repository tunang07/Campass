import 'server-only';

export const MAX_WEBP_UPLOAD_BYTES = 524_288; // 512 KB
export const MIN_WEBP_RIFF_BYTES = 12;

const VP8X_EXIF_FLAG = 0x08;
const VP8X_XMP_FLAG = 0x04;
const VP8X_METADATA_FLAGS_MASK = VP8X_EXIF_FLAG | VP8X_XMP_FLAG;

export type WebpSanitizerErrorCode = 'INVALID_WEBP' | 'FILE_TOO_LARGE';

export class WebpSanitizerError extends Error {
  public readonly code: WebpSanitizerErrorCode;

  constructor(code: WebpSanitizerErrorCode, message: string) {
    super(message);
    this.name = 'WebpSanitizerError';
    this.code = code;
  }
}

export function isWebpSanitizerError(
  error: unknown
): error is WebpSanitizerError {
  return error instanceof WebpSanitizerError;
}

export interface SanitizedWebpResult {
  sanitized: Uint8Array;
  hadMetadata: boolean;
  width: number | null;
  height: number | null;
}

interface RiffChunk {
  fourCC: string;
  payload: Uint8Array;
}

function readFourCC(bytes: Uint8Array, offset: number): string {
  return String.fromCharCode(
    bytes[offset]!,
    bytes[offset + 1]!,
    bytes[offset + 2]!,
    bytes[offset + 3]!
  );
}

function writeFourCC(target: Uint8Array, offset: number, fourCC: string): void {
  target[offset] = fourCC.charCodeAt(0) & 0xff;
  target[offset + 1] = fourCC.charCodeAt(1) & 0xff;
  target[offset + 2] = fourCC.charCodeAt(2) & 0xff;
  target[offset + 3] = fourCC.charCodeAt(3) & 0xff;
}

function readUint24LE(bytes: Uint8Array, offset: number): number {
  return (
    bytes[offset]! | (bytes[offset + 1]! << 8) | (bytes[offset + 2]! << 16)
  );
}

function tryReadVp8Dimensions(
  payload: Uint8Array
): { width: number; height: number } | null {
  // VP8 lossy keyframe header: 3-byte frame tag (bit 0 === 0 for keyframe), then start code 9D 01 2A
  if (
    payload.byteLength >= 10 &&
    (payload[0]! & 0x01) === 0 &&
    payload[3] === 0x9d &&
    payload[4] === 0x01 &&
    payload[5] === 0x2a
  ) {
    const width = (payload[6]! | (payload[7]! << 8)) & 0x3fff;
    const height = (payload[8]! | (payload[9]! << 8)) & 0x3fff;
    if (width > 0 && height > 0) {
      return { width, height };
    }
  }
  return null;
}

function tryReadVp8LDimensions(
  payload: Uint8Array
): { width: number; height: number } | null {
  // VP8L lossless header: signature byte 0x2F followed by 28-bit width/height packed in 4 LE bytes
  if (payload.byteLength >= 5 && payload[0] === 0x2f) {
    const bits =
      payload[1]! |
      (payload[2]! << 8) |
      (payload[3]! << 16) |
      (payload[4]! << 24);
    const width = (bits & 0x3fff) + 1;
    const height = ((bits >>> 14) & 0x3fff) + 1;
    if (width > 0 && height > 0) {
      return { width, height };
    }
  }
  return null;
}

/**
 * Pure-TypeScript WebP RIFF Binary Sanitizer (0 external dependencies).
 *
 * - Strictly enforces size bounds (`12 <= byteLength <= 524_288`)
 * - Validates RIFF header, exact declared file size (blocks truncation & appended junk), and WEBP signature
 * - Traverses every RIFF chunk with boundary checks
 * - Completely strips `'EXIF'` and `'XMP '` chunks
 * - Clears EXIF (`0x08`) and XMP (`0x04`) flag bits inside `'VP8X'` and reads 24-bit LE canvas dimensions
 * - Requires at least one valid WebP image data chunk (`'VP8 '`, `'VP8L'`, or `'VP8X'`)
 * - Reassembles a canonical RIFF WebP buffer with exact `0x00` odd-chunk padding and updated RIFF size
 */
export function sanitizeWebpRiffBuffer(
  input: Uint8Array
): SanitizedWebpResult {
  if (input.byteLength > MAX_WEBP_UPLOAD_BYTES) {
    throw new WebpSanitizerError(
      'FILE_TOO_LARGE',
      `Tệp WebP vượt quá giới hạn tối đa ${MAX_WEBP_UPLOAD_BYTES} byte (512 KB).`
    );
  }

  if (input.byteLength < MIN_WEBP_RIFF_BYTES) {
    throw new WebpSanitizerError(
      'INVALID_WEBP',
      'Tệp quá nhỏ để là ảnh WebP RIFF hợp lệ.'
    );
  }

  const view = new DataView(input.buffer, input.byteOffset, input.byteLength);

  // 1. Magic bytes: "RIFF" + uint32LE(fileSize - 8) + "WEBP"
  const riffMagic = readFourCC(input, 0);
  const declaredRiffSize = view.getUint32(4, true);
  const webpMagic = readFourCC(input, 8);

  if (riffMagic !== 'RIFF' || webpMagic !== 'WEBP') {
    throw new WebpSanitizerError(
      'INVALID_WEBP',
      'Header nhị phân không phải định dạng ảnh WebP (RIFF/WEBP).'
    );
  }

  if (declaredRiffSize + 8 !== input.byteLength) {
    throw new WebpSanitizerError(
      'INVALID_WEBP',
      'Kích thước RIFF không khớp độ dài tệp thực tế (nghi ngờ tệp bị cắt cụt hoặc nối dữ liệu thừa).'
    );
  }

  const keptChunks: RiffChunk[] = [];
  let hadMetadata = false;
  let width: number | null = null;
  let height: number | null = null;
  let hasValidImageChunk = false;

  // 2. Walk every RIFF chunk starting at offset 12
  let offset = MIN_WEBP_RIFF_BYTES;
  while (offset < input.byteLength) {
    if (offset + 8 > input.byteLength) {
      throw new WebpSanitizerError(
        'INVALID_WEBP',
        'Header chunk WebP RIFF bị cắt cụt trước khi kết thúc tệp.'
      );
    }

    const fourCC = readFourCC(input, offset);
    const chunkSize = view.getUint32(offset + 4, true);
    const remaining = input.byteLength - (offset + 8);
    const paddedSize = chunkSize + (chunkSize & 1);

    if (chunkSize > remaining || paddedSize > remaining) {
      throw new WebpSanitizerError(
        'INVALID_WEBP',
        `Chunk "${fourCC}" vượt quá biên kích thước tệp WebP.`
      );
    }

    const payloadStart = offset + 8;
    const payload = input.subarray(payloadStart, payloadStart + chunkSize);
    offset = payloadStart + paddedSize;

    // 3. Strip EXIF and XMP metadata chunks completely
    if (fourCC === 'EXIF' || fourCC === 'XMP ') {
      hadMetadata = true;
      continue;
    }

    // 4. Sanitize VP8X flags & read 24-bit LE width/height
    if (fourCC === 'VP8X') {
      if (chunkSize < 10) {
        throw new WebpSanitizerError(
          'INVALID_WEBP',
          'Chunk VP8X không hợp lệ (payload phải có tối thiểu 10 byte).'
        );
      }

      hasValidImageChunk = true;
      const cleanVp8x = new Uint8Array(payload);
      if ((cleanVp8x[0]! & VP8X_METADATA_FLAGS_MASK) !== 0) {
        hadMetadata = true;
      }
      cleanVp8x[0] = cleanVp8x[0]! & ~VP8X_METADATA_FLAGS_MASK;

      width = 1 + readUint24LE(cleanVp8x, 4);
      height = 1 + readUint24LE(cleanVp8x, 7);

      keptChunks.push({ fourCC, payload: cleanVp8x });
      continue;
    }

    if (fourCC === 'VP8 ') {
      hasValidImageChunk = true;
      if (width === null || height === null) {
        const dims = tryReadVp8Dimensions(payload);
        if (dims) {
          width = dims.width;
          height = dims.height;
        }
      }
      keptChunks.push({ fourCC, payload: new Uint8Array(payload) });
      continue;
    }

    if (fourCC === 'VP8L') {
      hasValidImageChunk = true;
      if (width === null || height === null) {
        const dims = tryReadVp8LDimensions(payload);
        if (dims) {
          width = dims.width;
          height = dims.height;
        }
      }
      keptChunks.push({ fourCC, payload: new Uint8Array(payload) });
      continue;
    }

    keptChunks.push({ fourCC, payload: new Uint8Array(payload) });
  }

  if (!hasValidImageChunk) {
    throw new WebpSanitizerError(
      'INVALID_WEBP',
      'Tệp WebP không chứa chunk dữ liệu hình ảnh hợp lệ (VP8, VP8L hoặc VP8X).'
    );
  }

  // 5. Reassemble canonical RIFF container with clean 0x00 odd-chunk padding
  let outputLength = MIN_WEBP_RIFF_BYTES;
  for (const chunk of keptChunks) {
    outputLength += 8 + chunk.payload.byteLength + (chunk.payload.byteLength & 1);
  }

  const sanitized = new Uint8Array(outputLength);
  const outView = new DataView(
    sanitized.buffer,
    sanitized.byteOffset,
    sanitized.byteLength
  );

  writeFourCC(sanitized, 0, 'RIFF');
  outView.setUint32(4, outputLength - 8, true);
  writeFourCC(sanitized, 8, 'WEBP');

  let writeOffset = MIN_WEBP_RIFF_BYTES;
  for (const chunk of keptChunks) {
    writeFourCC(sanitized, writeOffset, chunk.fourCC);
    outView.setUint32(writeOffset + 4, chunk.payload.byteLength, true);
    sanitized.set(chunk.payload, writeOffset + 8);
    const pad = chunk.payload.byteLength & 1;
    if (pad === 1) {
      sanitized[writeOffset + 8 + chunk.payload.byteLength] = 0x00;
    }
    writeOffset += 8 + chunk.payload.byteLength + pad;
  }

  return {
    sanitized,
    hadMetadata,
    width,
    height,
  };
}
