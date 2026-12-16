import { revalidatePath, revalidateTag, updateTag } from 'next/cache';

export const CACHE_TAGS = {
  REFERENCE_DATA: 'reference-data',
  STOREFRONT_HOME: 'storefront-home',
  LISTINGS: 'listings',
  BOOK_SWAP: 'book-swap',
  WANTED_REQUESTS: 'wanted-requests',
} as const;

export function listingCacheTag(slug: string): string {
  return `listing-${slug}`;
}

export function bundleCacheTag(slug: string): string {
  return `bundle-${slug}`;
}

export function profileCacheTag(username: string): string {
  return `profile-${username.trim().toLowerCase()}`;
}

export interface StorefrontCacheInvalidationTarget {
  home?: boolean;
  referenceData?: boolean;
  listings?: boolean;
  bookSwap?: boolean;
  wantedRequests?: boolean;
  listingSlug?: string | null;
  extraListingSlugs?: Array<string | null | undefined>;
  bundleSlug?: string | null;
  extraBundleSlugs?: Array<string | null | undefined>;
  profileUsername?: string | null;
  extraProfileUsernames?: Array<string | null | undefined>;
}

function collectStorefrontCacheTags(
  target: StorefrontCacheInvalidationTarget
): string[] {
  const tags = new Set<string>();
  if (target.home) {
    tags.add(CACHE_TAGS.STOREFRONT_HOME);
    tags.add(CACHE_TAGS.LISTINGS);
  }
  if (target.referenceData) {
    tags.add(CACHE_TAGS.REFERENCE_DATA);
  }
  if (target.listings) {
    tags.add(CACHE_TAGS.LISTINGS);
  }
  if (target.bookSwap) {
    tags.add(CACHE_TAGS.BOOK_SWAP);
  }
  if (target.wantedRequests) {
    tags.add(CACHE_TAGS.WANTED_REQUESTS);
  }
  if (target.listingSlug) {
    tags.add(listingCacheTag(target.listingSlug));
    tags.add(CACHE_TAGS.LISTINGS);
  }
  if (target.extraListingSlugs) {
    for (const slug of target.extraListingSlugs) {
      if (slug) {
        tags.add(listingCacheTag(slug));
        tags.add(CACHE_TAGS.LISTINGS);
      }
    }
  }
  if (target.bundleSlug) {
    tags.add(bundleCacheTag(target.bundleSlug));
  }
  if (target.extraBundleSlugs) {
    for (const slug of target.extraBundleSlugs) {
      if (slug) {
        tags.add(bundleCacheTag(slug));
      }
    }
  }
  if (target.profileUsername) {
    tags.add(profileCacheTag(target.profileUsername));
  }
  if (target.extraProfileUsernames) {
    for (const username of target.extraProfileUsernames) {
      if (username) {
        tags.add(profileCacheTag(username));
      }
    }
  }
  return Array.from(tags);
}

/**
 * Dùng trong Server Actions (Read-Your-Own-Writes): gọi `updateTag(...)` của Next.js 16
 * để làm tươi ngay lập tức mọi cache entry liên quan mà không phục vụ dữ liệu cũ.
 */
export function updateStorefrontCacheTags(
  target: StorefrontCacheInvalidationTarget
): void {
  const tags = collectStorefrontCacheTags(target);
  for (const tag of tags) {
    try {
      updateTag(tag);
    } catch {
      // Cho phép gọi an toàn bên trong môi trường Vitest không có Next.js Request Store
    }
  }
}

/**
 * Dùng trong lớp Service / Outbox / Route Handler (ngoài ngữ cảnh Server Action trực tiếp):
 * gọi `revalidateTag(tag, 'max')` kết hợp `revalidatePath(...)` chuẩn Next.js 16.
 */
export function invalidateListingCaches(
  slug?: string,
  options?: Omit<StorefrontCacheInvalidationTarget, 'listingSlug'>
): void {
  const tags = collectStorefrontCacheTags({
    home: true,
    listings: true,
    bookSwap: true,
    ...options,
    listingSlug: slug ?? null,
  });

  for (const tag of tags) {
    try {
      revalidateTag(tag, 'max');
    } catch {
      // Cho phép gọi an toàn bên trong môi trường Vitest không có Next.js Request Store
    }
  }

  try {
    revalidatePath('/');
    revalidatePath('/search');
    revalidatePath('/book-swap');
    if (options?.wantedRequests) {
      revalidatePath('/wanted');
    }
    if (slug) {
      revalidatePath(`/items/${slug}`);
    }
  } catch {
    // Cho phép gọi an toàn bên trong môi trường Vitest không có Next.js Request Store
  }
}
