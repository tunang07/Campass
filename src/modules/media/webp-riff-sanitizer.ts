import 'server-only';

export const MAX_WEBP_UPLOAD_BYTES = 524_288; // 512 KB
export const MIN_WEBP_RIFF_BYTES = 12;
export const MAX_WEBP_DIMENSION_PX = 2560;
export const MAX_WEBP_TOTAL_PIXELS = 6_553_600; // 2560 x 2560 (~26 MB RGBA max)

const VP8X_ICCP_FLAG = 0x20;
const VP8X_EXIF_FLAG = 0x08;
const VP8X_XMP_FLAG = 0x04;
const VP8X_ANIMATION_FLAG = 0x02;
const VP8X_METADATA_FLAGS_MASK =
  VP8X_ICCP_FLAG | VP8X_EXIF_FLAG | VP8X_XMP_FLAG;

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
  width: number;
  height: number;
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

function assertSafeWebpDimensions(
  width: number,
  height: number,
  sourceLabel: string
): void {
  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width < 1 ||
    height < 1 ||
    width > MAX_WEBP_DIMENSION_PX ||
    height > MAX_WEBP_DIMENSION_PX ||
    width * height > MAX_WEBP_TOTAL_PIXELS
  ) {
    throw new WebpSanitizerError(
      'INVALID_WEBP',
      `Kích thước khung hình WebP (${sourceLabel}: ${width}x${height}) vượt quá ngưỡng an toàn (${MAX_WEBP_DIMENSION_PX}x${MAX_WEBP_DIMENSION_PX}, tối đa ${MAX_WEBP_TOTAL_PIXELS} điểm ảnh).`
    );
  }
}

function readVp8DimensionsStrict(payload: Uint8Array): {
  width: number;
  height: number;
} {
  // RFC 9649 / VP8 lossy keyframe header: 3-byte frame tag (bit 0 === 0 for keyframe), then start code 9D 01 2A
  if (
    payload.byteLength < 10 ||
    (payload[0]! & 0x01) !== 0 ||
    payload[3] !== 0x9d ||
    payload[4] !== 0x01 ||
    payload[5] !== 0x2a
  ) {
    throw new WebpSanitizerError(
      'INVALID_WEBP',
      'Bitstream VP8 không hợp lệ (thiếu keyframe hoặc start code 0x9D012A).'
    );
  }

  const view = new DataView(
    payload.buffer,
    payload.byteOffset,
    payload.byteLength
  );
  const width = view.getUint16(6, true) & 0x3fff;
  const height = view.getUint16(8, true) & 0x3fff;
  assertSafeWebpDimensions(width, height, 'VP8');
  return { width, height };
}

function readVp8LDimensionsStrict(payload: Uint8Array): {
  width: number;
  height: number;
} {
  // RFC 9649 / VP8L lossless header: signature byte 0x2F followed by 28-bit width/height packed in uint32LE
  if (payload.byteLength < 5 || payload[0] !== 0x2f) {
    throw new WebpSanitizerError(
      'INVALID_WEBP',
      'Bitstream VP8L không hợp lệ (thiếu byte chữ ký 0x2F).'
    );
  }

  const view = new DataView(
    payload.buffer,
    payload.byteOffset,
    payload.byteLength
  );
  const bits = view.getUint32(1, true);
  const width = (bits & 0x3fff) + 1;
  const height = ((bits >>> 14) & 0x3fff) + 1;
  assertSafeWebpDimensions(width, height, 'VP8L');
  return { width, height };
}

/**
 * Pure-TypeScript WebP RIFF Binary Sanitizer & Decompression-Bomb Guard (RFC 9649, 0 external dependencies).
 *
 * - Strictly enforces upload byte bounds (`12 <= byteLength <= 524_288`)
 * - Validates RIFF header, exact declared file size (blocks truncation & appended junk), and WEBP signature
 * - Rejects animated WebP (`'ANIM'`, `'ANMF'`, or VP8X animation flag `0x02`)
 * - Enforces Strict Chunk Allowlist (`'VP8X'`, `'VP8 '`, `'VP8L'`, `'ALPH'`) — strips `'EXIF'`, `'XMP '`, `'ICCP'` & unknown chunks
 * - Clears ICC (`0x20`), EXIF (`0x08`), and XMP (`0x04`) flag bits inside `'VP8X'`
 * - Extracts and cross-verifies exact bitstream & VP8X dimensions (`1..2560`, `width * height <= 6_553_600`)
 * - Requires strictly 1 primary image chunk (`'VP8 '` or `'VP8L'`)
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
  let vp8xDimensions: { width: number; height: number } | null = null;
  let bitstreamDimensions: { width: number; height: number } | null = null;
  let primaryImageChunkCount = 0;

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

    // 3. Reject multi-frame animated WebP chunks immediately
    if (fourCC === 'ANIM' || fourCC === 'ANMF') {
      throw new WebpSanitizerError(
        'INVALID_WEBP',
        'Không chấp nhận ảnh động WebP đa khung hình (ANIM/ANMF).'
      );
    }

    // 4. Strict Chunk Allowlist: 'VP8X', 'VP8 ', 'VP8L', 'ALPH'
    if (fourCC === 'VP8X') {
      if (vp8xDimensions !== null) {
        throw new WebpSanitizerError(
          'INVALID_WEBP',
          'Tệp WebP chứa nhiều hơn 1 chunk VP8X.'
        );
      }
      if (chunkSize < 10) {
        throw new WebpSanitizerError(
          'INVALID_WEBP',
          'Chunk VP8X không hợp lệ (payload phải có tối thiểu 10 byte).'
        );
      }
      if ((payload[0]! & VP8X_ANIMATION_FLAG) !== 0) {
        throw new WebpSanitizerError(
          'INVALID_WEBP',
          'Không chấp nhận ảnh động WebP (cờ Animation trong VP8X đang bật).'
        );
      }

      const cleanVp8x = new Uint8Array(payload);
      if ((cleanVp8x[0]! & VP8X_METADATA_FLAGS_MASK) !== 0) {
        hadMetadata = true;
      }
      cleanVp8x[0] = cleanVp8x[0]! & ~VP8X_METADATA_FLAGS_MASK;

      const vp8xWidth = 1 + readUint24LE(cleanVp8x, 4);
      const vp8xHeight = 1 + readUint24LE(cleanVp8x, 7);
      assertSafeWebpDimensions(vp8xWidth, vp8xHeight, 'VP8X');
      vp8xDimensions = { width: vp8xWidth, height: vp8xHeight };

      keptChunks.push({ fourCC, payload: cleanVp8x });
      continue;
    }

    if (fourCC === 'VP8 ') {
      primaryImageChunkCount += 1;
      if (primaryImageChunkCount > 1) {
        throw new WebpSanitizerError(
          'INVALID_WEBP',
          'Tệp WebP chỉ được phép chứa đúng 1 chunk hình ảnh chính (VP8 hoặc VP8L).'
        );
      }
      bitstreamDimensions = readVp8DimensionsStrict(payload);
      keptChunks.push({ fourCC, payload: new Uint8Array(payload) });
      continue;
    }

    if (fourCC === 'VP8L') {
      primaryImageChunkCount += 1;
      if (primaryImageChunkCount > 1) {
        throw new WebpSanitizerError(
          'INVALID_WEBP',
          'Tệp WebP chỉ được phép chứa đúng 1 chunk hình ảnh chính (VP8 hoặc VP8L).'
        );
      }
      bitstreamDimensions = readVp8LDimensionsStrict(payload);
      keptChunks.push({ fourCC, payload: new Uint8Array(payload) });
      continue;
    }

    if (fourCC === 'ALPH') {
      if (chunkSize < 1) {
        throw new WebpSanitizerError(
          'INVALID_WEBP',
          'Chunk ALPH rỗng không hợp lệ.'
        );
      }
      keptChunks.push({ fourCC, payload: new Uint8Array(payload) });
      continue;
    }

    // Strip every non-allowlisted chunk ('EXIF', 'XMP ', 'ICCP', or unknown ancillary chunks)
    hadMetadata = true;
  }

  if (primaryImageChunkCount !== 1 || bitstreamDimensions === null) {
    throw new WebpSanitizerError(
      'INVALID_WEBP',
      'Tệp WebP bắt buộc phải chứa đúng 1 chunk dữ liệu hình ảnh hợp lệ (VP8 hoặc VP8L).'
    );
  }

  if (
    vp8xDimensions !== null &&
    (vp8xDimensions.width !== bitstreamDimensions.width ||
      vp8xDimensions.height !== bitstreamDimensions.height)
  ) {
    throw new WebpSanitizerError(
      'INVALID_WEBP',
      `Kích thước khung hình VP8X (${vp8xDimensions.width}x${vp8xDimensions.height}) không khớp với kích thước bitstream (${bitstreamDimensions.width}x${bitstreamDimensions.height}).`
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
    width: bitstreamDimensions.width,
    height: bitstreamDimensions.height,
  };
}
