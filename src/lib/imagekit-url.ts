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

/**
 * Cắt giảm 5–6 lần băng thông ImageKit Free Tier (20GB/tháng):
 * - Thẻ danh sách `/` & `/bundles`: `card` (`w-400,q-70,f-webp`) hoặc `card420` (`w-420,h-420,c-at_max,q-72,f-webp`, ~25–35KB)
 * - Avatar nhỏ: `avatar` (`w-96,h-96,fo-face,q-75,f-webp`)
 * - Trang chi tiết `/items/[slug]`: `detail` (`w-1200,q-82,f-webp`) hoặc `detail1080` (`w-1080,q-82,f-webp`)
 * - Tự động giữ nguyên data URL cục bộ hoặc URL ngoài ImageKit.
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
    if (!parsed.hostname.endsWith('imagekit.io')) {
      return trimmed;
    }
    parsed.searchParams.set('tr', PRESET_TRANSFORMS[preset]);
    return parsed.toString();
  } catch {
    return trimmed;
  }
}
