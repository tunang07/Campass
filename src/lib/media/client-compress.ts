/**
 * Client-Side Image Compression & Privacy Pipeline (`src/lib/media/client-compress.ts`).
 * - Resize tối đa 1280px (giữ nguyên tỷ lệ gốc 3:4 của sách hoặc 4:3/1:1 của đồ vật)
 * - Mã hóa lại sang WebP (quality khởi điểm 0.82, mục tiêu < 300KB/ảnh)
 * - Tự động loại bỏ 100% metadata EXIF / tọa độ GPS phòng trọ sinh viên qua quá trình vẽ lại pixel lên Canvas
 * - Luôn thu hồi `URL.revokeObjectURL` trong khối `finally` để chống rò rỉ bộ nhớ trên trình duyệt di động
 */

export const CLIENT_COMPRESS_MAX_DIMENSION_PX = 1280;
export const MAX_IMAGE_DIMENSION_PX = 1200;
export const CLIENT_COMPRESS_INITIAL_QUALITY = 0.82;
export const CLIENT_COMPRESS_TARGET_MAX_BYTES = 250 * 1024; // <= 250KB
export const CLIENT_COMPRESS_MAX_INPUT_BYTES = 15 * 1024 * 1024; // 15MB

export interface ClientCompressOptions {
  maxDimensionPx?: number;
  initialQuality?: number;
  targetMaxBytes?: number;
  maxInputBytes?: number;
}

export interface CompressedImageResult {
  blob: Blob;
  mimeType: string;
  width: number;
  height: number;
  sizeBytes: number;
  sizeKb: number;
  exifStripped: boolean;
  usedHeicEdgeFallback: boolean;
}

/**
 * Tính toán kích thước ảnh sau khi thu nhỏ sao cho cạnh dài nhất <= `maxDimensionPx`
 * mà vẫn bảo toàn chính xác tỷ lệ khung hình (không méo chữ trên bìa giáo trình).
 */
export function computeConstrainedDimensions(
  originalWidth: number,
  originalHeight: number,
  maxDimensionPx: number = CLIENT_COMPRESS_MAX_DIMENSION_PX
): { width: number; height: number } {
  if (originalWidth <= 0 || originalHeight <= 0) {
    throw new Error('Kích thước ảnh gốc không hợp lệ.');
  }
  if (originalWidth <= maxDimensionPx && originalHeight <= maxDimensionPx) {
    return {
      width: Math.round(originalWidth),
      height: Math.round(originalHeight),
    };
  }

  const scale = Math.min(
    maxDimensionPx / originalWidth,
    maxDimensionPx / originalHeight
  );

  return {
    width: Math.max(1, Math.round(originalWidth * scale)),
    height: Math.max(1, Math.round(originalHeight * scale)),
  };
}

export function calculateResizedDimensions(
  originalWidth: number,
  originalHeight: number,
  maxDimension: number = MAX_IMAGE_DIMENSION_PX
): { width: number; height: number } {
  return computeConstrainedDimensions(
    originalWidth,
    originalHeight,
    maxDimension
  );
}

export function isHeicOrHeifFile(file: { name: string; type: string }): boolean {
  const lowerType = file.type.toLowerCase();
  const lowerName = file.name.toLowerCase();
  return (
    lowerType === 'image/heic' ||
    lowerType === 'image/heif' ||
    lowerName.endsWith('.heic') ||
    lowerName.endsWith('.heif')
  );
}

export function isHeicFile(file: File): boolean {
  return isHeicOrHeifFile(file);
}

/**
 * Kiểm tra nhanh buffer nhị phân có còn chứa phân đoạn EXIF (JPEG APP1 Exif, PNG eXIf, WebP EXIF chunk) hay không.
 * Phục vụ kiểm chứng bảo mật quyền riêng tư (strip EXIF GPS).
 */
export function hasEmbeddedExifSegment(bytes: Uint8Array): boolean {
  if (bytes.length < 12) {
    return false;
  }

  // 1. JPEG: FF D8 ... tìm marker FF E1 kèm header "Exif\0\0" (45 78 69 66 00 00)
  if (bytes[0] === 0xff && bytes[1] === 0xd8) {
    for (let i = 2; i < bytes.length - 10; i += 1) {
      if (
        bytes[i] === 0xff &&
        bytes[i + 1] === 0xe1 &&
        bytes[i + 4] === 0x45 &&
        bytes[i + 5] === 0x78 &&
        bytes[i + 6] === 0x69 &&
        bytes[i + 7] === 0x66
      ) {
        return true;
      }
    }
    return false;
  }

  // 2. WebP: "RIFF"...."WEBP" -> tìm FourCC chunk "EXIF" (45 58 49 46) ở biên chunk chẵn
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
    let offset = 12;
    while (offset + 8 <= bytes.length) {
      if (
        bytes[offset] === 0x45 &&
        bytes[offset + 1] === 0x58 &&
        bytes[offset + 2] === 0x49 &&
        bytes[offset + 3] === 0x46
      ) {
        return true;
      }
      const view = new DataView(
        bytes.buffer,
        bytes.byteOffset + offset + 4,
        4
      );
      const chunkSize = view.getUint32(0, true);
      if (chunkSize > bytes.length) {
        break;
      }
      offset += 8 + chunkSize + (chunkSize % 2);
    }
    return false;
  }

  // 3. PNG: tìm chunk "eXIf" (65 58 49 66)
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  ) {
    for (let i = 8; i < bytes.length - 8; i += 1) {
      if (
        bytes[i] === 0x65 &&
        bytes[i + 1] === 0x58 &&
        bytes[i + 2] === 0x49 &&
        bytes[i + 3] === 0x66
      ) {
        return true;
      }
    }
  }

  return false;
}

/**
 * Tạo Object URL được quản lý vòng đời rõ ràng để tránh memory leak khi render preview trên trình duyệt.
 */
export function createManagedObjectUrl(blob: Blob): {
  url: string;
  revoke: () => void;
} {
  const url = URL.createObjectURL(blob);
  let revoked = false;
  return {
    url,
    revoke: () => {
      if (!revoked) {
        revoked = true;
        URL.revokeObjectURL(url);
      }
    },
  };
}

interface DecodedRasterSource {
  width: number;
  height: number;
  drawToContext: (
    ctx: CanvasRenderingContext2D,
    targetWidth: number,
    targetHeight: number
  ) => void;
  release: () => void;
}

async function decodeImageInBrowser(file: File): Promise<DecodedRasterSource> {
  if (typeof createImageBitmap === 'function') {
    const bitmap = await createImageBitmap(file);
    return {
      width: bitmap.width,
      height: bitmap.height,
      drawToContext: (ctx, w, h) => {
        ctx.drawImage(bitmap, 0, 0, w, h);
      },
      release: () => {
        bitmap.close();
      },
    };
  }

  const managed = createManagedObjectUrl(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () =>
        reject(new Error('Không thể giải mã tệp ảnh trên trình duyệt này.'));
      el.src = managed.url;
    });

    return {
      width: img.naturalWidth || img.width,
      height: img.naturalHeight || img.height,
      drawToContext: (ctx, w, h) => {
        ctx.drawImage(img, 0, 0, w, h);
      },
      release: () => {
        managed.revoke();
      },
    };
  } catch (error) {
    managed.revoke();
    throw error;
  }
}

/**
 * Nén ảnh chụp điện thoại sang WebP ngay trên trình duyệt:
 * - Resize tối đa 1280px
 * - Khởi điểm quality 0.82, tự động hạ bậc để đảm bảo < 300KB
 * - Loại bỏ toàn bộ EXIF GPS & thu hồi bộ nhớ bitmap/objectURL ngay sau khi nén
 */
export async function compressImageOnClient(
  file: File,
  options?: ClientCompressOptions
): Promise<CompressedImageResult> {
  const maxDimensionPx =
    options?.maxDimensionPx ?? CLIENT_COMPRESS_MAX_DIMENSION_PX;
  const initialQuality =
    options?.initialQuality ?? CLIENT_COMPRESS_INITIAL_QUALITY;
  const targetMaxBytes =
    options?.targetMaxBytes ?? CLIENT_COMPRESS_TARGET_MAX_BYTES;
  const maxInputBytes =
    options?.maxInputBytes ?? CLIENT_COMPRESS_MAX_INPUT_BYTES;

  if (file.size <= 0) {
    throw new Error('Tệp ảnh rỗng, vui lòng chọn ảnh hợp lệ.');
  }

  if (file.size > maxInputBytes) {
    const limitMb = Math.round(maxInputBytes / (1024 * 1024));
    throw new Error(`Ảnh gốc vượt quá giới hạn ${limitMb}MB.`);
  }

  let raster: DecodedRasterSource;
  try {
    raster = await decodeImageInBrowser(file);
  } catch {
    if (isHeicOrHeifFile(file)) {
      // Zero-Trust Media Guard: Tuyệt đối KHÔNG BAO GIỜ upload file .HEIC thô còn nguyên tọa độ GPS lên CDN công khai
      throw new Error(
        'Trình duyệt hiện tại chưa hỗ trợ giải mã trực tiếp ảnh .HEIC của iPhone để xóa tọa độ GPS. Vui lòng mở bằng Safari hoặc chuyển sang JPG/PNG/WebP trước khi tải lên.'
      );
    }
    throw new Error(
      'Định dạng tệp không phải ảnh hợp lệ. Vui lòng chọn ảnh JPG, PNG, WebP hoặc mở bằng Safari cho ảnh HEIC.'
    );
  }

  try {
    let { width, height } = computeConstrainedDimensions(
      raster.width,
      raster.height,
      maxDimensionPx
    );

    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Trình duyệt không hỗ trợ xử lý ảnh Canvas 2D.');
    }

    const qualitySteps = [
      initialQuality,
      Math.max(0.35, Number((initialQuality - 0.1).toFixed(2))),
      Math.max(0.35, Number((initialQuality - 0.22).toFixed(2))),
      0.48,
      0.38,
    ];

    let chosenBlob: Blob | null = null;

    for (let pass = 0; pass < 3; pass += 1) {
      canvas.width = width;
      canvas.height = height;
      ctx.clearRect(0, 0, width, height);
      raster.drawToContext(ctx, width, height);

      for (const quality of qualitySteps) {
        const candidate = await new Promise<Blob | null>((resolve) => {
          canvas.toBlob((blob) => resolve(blob), 'image/webp', quality);
        });
        if (candidate) {
          chosenBlob = candidate;
          if (candidate.size < targetMaxBytes) {
            break;
          }
        }
      }

      if (chosenBlob && chosenBlob.size < targetMaxBytes) {
        break;
      }

      width = Math.max(360, Math.round(width * 0.78));
      height = Math.max(360, Math.round(height * 0.78));
    }

    // Dọn bộ nhớ backing store của Canvas ngay lập tức trên trình duyệt mobile
    canvas.width = 0;
    canvas.height = 0;

    if (!chosenBlob || chosenBlob.size >= targetMaxBytes) {
      const targetKb = Math.round(targetMaxBytes / 1024);
      throw new Error(`Không thể nén ảnh xuống dưới ngưỡng ${targetKb}KB.`);
    }

    return {
      blob: chosenBlob,
      mimeType: 'image/webp',
      width,
      height,
      sizeBytes: chosenBlob.size,
      sizeKb: Math.max(1, Math.round(chosenBlob.size / 1024)),
      exifStripped: true,
      usedHeicEdgeFallback: false,
    };
  } finally {
    raster.release();
  }
}

export function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Không thể đọc dữ liệu ảnh đã nén.'));
    reader.readAsDataURL(blob);
  });
}
