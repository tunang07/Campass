export type ImageKitPreset =
  | 'thumb'
  | 'card'
  | 'card420'
  | 'avatar'
  | 'detail'
  | 'detail1080';

const PRESET_TRANSFORMS: Record<ImageKitPreset, string> = {
  thumb: 'w-240,q-68,f-webp',
  card: 'w-400,q-70,f-webp',
  card420: 'w-420,h-420,c-at_max,q-72,f-webp',
  avatar: 'w-96,h-96,fo-face,q-75,f-webp',
  detail: 'w-1200,q-82,f-webp',
  detail1080: 'w-1080,q-82,f-webp',
};

const DUAL_VARIANT_CARD_PRESETS = new Set<ImageKitPreset>([
  'thumb',
  'card',
  'card420',
  'avatar',
]);

const DUAL_VARIANT_FULL_SUFFIX = '-dv.webp';
const DUAL_VARIANT_CARD_SUFFIX = '-dv.card.webp';

export const LISTING_CARD_IMAGE_SIZES =
  '(max-width: 640px) 50vw, (max-width: 1024px) 33vw, 280px';

export interface ResponsiveListingImageAttrs {
  src: string;
  srcSet?: string;
  sizes?: string;
}

/**
 * Tối ưu băng thông di động 4G trên cả ImageKit lẫn OCI Object Storage / Cloudflare CDN:
 * - ImageKit (`*.imagekit.io`): gắn tham số biến đổi động `?tr=...` theo `preset`.
 * - OCI S3 / Cloudflare Media CDN (`-dv.webp`): tự động chuyển sang biến thể thẻ `480px`
 *   (`-dv.card.webp`, ~25–35KB) cho các preset thu nhỏ (`thumb`, `card`, `card420`, `avatar`),
 *   giữ nguyên `-dv.webp` gốc cho màn chi tiết (`detail`, `detail1080`).
 * - Ảnh legacy / seed / ảnh nhỏ không có hậu tố `-dv.webp`: giữ nguyên URL gốc (0% nguy cơ 404).
 */
export function getOptimizedImageKitUrl(
  rawUrl: string | null | undefined,
  preset: ImageKitPreset = 'card'
): string {
  if (!rawUrl) {
    return '';
  }
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.startsWith('data:') || trimmed.startsWith('blob:')) {
    return trimmed;
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.hostname.endsWith('imagekit.io')) {
      parsed.searchParams.set('tr', PRESET_TRANSFORMS[preset]);
      return parsed.toString();
    }

    if (
      DUAL_VARIANT_CARD_PRESETS.has(preset) &&
      parsed.pathname.endsWith(DUAL_VARIANT_FULL_SUFFIX)
    ) {
      parsed.pathname = `${parsed.pathname.slice(0, -DUAL_VARIANT_FULL_SUFFIX.length)}${DUAL_VARIANT_CARD_SUFFIX}`;
      return parsed.toString();
    }

    return trimmed;
  } catch {
    return trimmed;
  }
}

/**
 * Sinh cặp thuộc tính `{ src, srcSet?, sizes? }` cho thẻ lưới danh sách (`ListingCard` & preview Combo):
 * đảm bảo trình duyệt di động 4G luôn tải bản thẻ nhẹ (`-dv.card.webp` ~25–35KB hoặc ImageKit `card420`)
 * thay vì kéo ảnh chi tiết 1280px.
 */
export function buildResponsiveListingImageAttrs(
  rawUrl: string | null | undefined,
  preset: ImageKitPreset = 'card420'
): ResponsiveListingImageAttrs {
  const cardSrc = getOptimizedImageKitUrl(rawUrl, preset);
  if (!cardSrc || cardSrc.startsWith('data:') || cardSrc.startsWith('blob:')) {
    return { src: cardSrc };
  }

  try {
    const parsedCard = new URL(cardSrc);
    if (parsedCard.hostname.endsWith('imagekit.io')) {
      const thumbSrc = getOptimizedImageKitUrl(rawUrl, 'thumb');
      return {
        src: cardSrc,
        srcSet: `${thumbSrc} 240w, ${cardSrc} 420w`,
        sizes: LISTING_CARD_IMAGE_SIZES,
      };
    }

    if (parsedCard.pathname.endsWith(DUAL_VARIANT_CARD_SUFFIX)) {
      return {
        src: cardSrc,
        srcSet: `${cardSrc} 480w`,
        sizes: LISTING_CARD_IMAGE_SIZES,
      };
    }
  } catch {
    // Fallback an toàn giữ nguyên src
  }

  return { src: cardSrc };
}
