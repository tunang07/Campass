import { revalidatePath, revalidateTag, unstable_cache } from 'next/cache';

export const CACHE_TAGS = {
  HOMEPAGE_FEED: 'campass:homepage-feed',
  BUNDLES_FEED: 'campass:bundles-feed',
  LANDMARKS_LIST: 'campass:landmarks-list',
} as const;

/**
 * Component [5] Caching Service Adapter:
 * MVP (< 1.000 users): Next.js Data Cache + On-demand Tag Revalidation.
 * Scale-out (> 10.000 users): Có thể chuyển sang Upstash Redis JSON Cache giữ nguyên chữ ký hàm.
 */
export function createCachedQuery<TArgs extends unknown[], TResult>(
  fn: (...args: TArgs) => Promise<TResult>,
  keyParts: string[],
  options: { revalidateSeconds: number; tags: string[] }
): (...args: TArgs) => Promise<TResult> {
  return unstable_cache(fn, keyParts, {
    revalidate: options.revalidateSeconds,
    tags: options.tags,
  });
}

export function invalidateListingCaches(slug?: string): void {
  try {
    revalidateTag(CACHE_TAGS.HOMEPAGE_FEED, 'max');
    revalidateTag(CACHE_TAGS.BUNDLES_FEED, 'max');
    revalidatePath('/');
    revalidatePath('/search');
    if (slug) {
      revalidatePath(`/items/${slug}`);
    }
  } catch {
    // Cho phép gọi an toàn bên trong môi trường Vitest không có Next.js Request Store
  }
}
