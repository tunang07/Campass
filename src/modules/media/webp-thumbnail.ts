import 'server-only';

import sharp from 'sharp';
import {
  MAX_WEBP_TOTAL_PIXELS,
  sanitizeWebpRiffBuffer,
} from '@/modules/media/webp-riff-sanitizer';

export const CARD_VARIANT_MAX_EDGE_PX = 480;
export const CARD_VARIANT_WEBP_QUALITY = 74;
export const CARD_VARIANT_WEBP_EFFORT = 4;

export const DUAL_VARIANT_FULL_SUFFIX = '-dv.webp';
export const DUAL_VARIANT_CARD_SUFFIX = '-dv.card.webp';

/**
 * Gắn hậu tố `-dv.webp` đánh dấu ảnh gốc có đi kèm biến thể thẻ `-dv.card.webp`
 * trên OCI Object Storage (giúp `getOptimizedImageKitUrl` rewrite không bao giờ gây 404
 * trên dữ liệu cũ hoặc ảnh nhỏ không sinh biến thể).
 */
export function toDualVariantFullStorageKey(baseKey: string): string {
  const trimmed = baseKey.trim();
  if (trimmed.endsWith(DUAL_VARIANT_FULL_SUFFIX)) {
    return trimmed;
  }
  if (trimmed.endsWith('.webp')) {
    return `${trimmed.slice(0, -'.webp'.length)}${DUAL_VARIANT_FULL_SUFFIX}`;
  }
  return `${trimmed}${DUAL_VARIANT_FULL_SUFFIX}`;
}

/**
 * Trả về khóa lưu trữ biến thể thẻ `-dv.card.webp` tương ứng nếu khóa gốc có hậu tố `-dv.webp`.
 * Trả `null` với mọi ảnh đơn/legacy để không phát sinh lệnh DELETE thừa.
 */
export function getPairedCardVariantStorageKey(
  storageKey: string
): string | null {
  const trimmed = storageKey.trim();
  if (!trimmed.endsWith(DUAL_VARIANT_FULL_SUFFIX)) {
    return null;
  }
  return `${trimmed.slice(0, -DUAL_VARIANT_FULL_SUFFIX.length)}${DUAL_VARIANT_CARD_SUFFIX}`;
}

/**
 * Sinh biến thể ảnh thẻ `<= 480px` bằng `sharp` trên CPU server ($0 chi phí transform CDN):
 * - Nếu ảnh gốc đã nhỏ (`width <= 480 && height <= 480`): trả `null` ngay lập tức
 *   (giữ nguyên 1 object đơn + 1 lệnh PUT cho ảnh nhỏ và fixture 1x1).
 * - Nếu ảnh lớn hơn `480px`: resize `fit: 'inside', withoutEnlargement: true`, nén WebP Q74
 *   và chạy lại qua `sanitizeWebpRiffBuffer` để đảm bảo 0 byte metadata thừa.
 * - Chỉ trả về buffer thẻ nếu thực sự nhỏ hơn bản gốc.
 */
export async function generateWebpCardVariantIfBeneficial(
  sanitizedFullWebp: Buffer | Uint8Array,
  dimensions: { width: number; height: number }
): Promise<Buffer | null> {
  if (
    !Number.isFinite(dimensions.width) ||
    !Number.isFinite(dimensions.height) ||
    (dimensions.width <= CARD_VARIANT_MAX_EDGE_PX &&
      dimensions.height <= CARD_VARIANT_MAX_EDGE_PX)
  ) {
    return null;
  }

  let resizedRaw: Buffer;
  try {
    resizedRaw = await sharp(sanitizedFullWebp, {
      limitInputPixels: MAX_WEBP_TOTAL_PIXELS,
      animated: false,
    })
      .resize({
        width: CARD_VARIANT_MAX_EDGE_PX,
        height: CARD_VARIANT_MAX_EDGE_PX,
        fit: 'inside',
        withoutEnlargement: true,
      })
      .webp({
        quality: CARD_VARIANT_WEBP_QUALITY,
        effort: CARD_VARIANT_WEBP_EFFORT,
      })
      .toBuffer();
  } catch {
    // Graceful fallback về 1 ảnh gốc duy nhất đã sanitize nếu bitstream không thể giải mã bởi libvips
    return null;
  }

  const { sanitized } = sanitizeWebpRiffBuffer(resizedRaw);
  if (sanitized.byteLength >= sanitizedFullWebp.byteLength) {
    return null;
  }

  return Buffer.from(
    sanitized.buffer,
    sanitized.byteOffset,
    sanitized.byteLength
  );
}
