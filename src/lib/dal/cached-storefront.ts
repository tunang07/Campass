import 'server-only';

import { cacheLife, cacheTag } from 'next/cache';
import {
  and,
  asc,
  desc,
  eq,
  isNotNull,
  isNull,
  notInArray,
  or,
  sql,
} from 'drizzle-orm';
import { db, isPgliteUrl } from '@/db';
import { ensureDatabaseReady } from '@/db/ensure-ready';
import { getEnv } from '@/lib/env';
import {
  categories,
  hanoiLandmarks,
  listingBundles,
  listings,
  meetupAppointments,
  reviews,
  users,
  type AcademicMeta,
  type ListingImageItem,
  type ListingLane,
} from '@/db/schema';
import { evaluateDynamicAgeTier } from '@/lib/age-guard';
import {
  bundleCacheTag,
  CACHE_TAGS,
  listingCacheTag,
  profileCacheTag,
} from '@/lib/cache';
import { getCampusClusterBySlug } from '@/lib/constants/clusters';
import {
  HANOI_DISTRICTS,
  type HanoiDistrict,
} from '@/lib/constants/locations';
import type {
  FeaturedBookSeniorCardData,
  HanoiUniversityCode,
} from '@/lib/constants/academics';
import {
  findBookSwapMatches,
  listFeaturedBookSeniors,
  type BookSwapMatchesResult,
} from '@/modules/books';
import { parseMannerTempCelsius } from '@/modules/trust';
import { queryPublicActiveBundles } from '@/modules/bundles';
import { searchListings, type ListingCardDto } from '@/modules/search';
import {
  listOpenWantedRequests,
  type ListOpenWantedRequestsResult,
} from '@/modules/wanted';

export interface PublicCategoryDto {
  id: number;
  slug: string;
  name: string;
  sortOrder: number;
  requiresAdult18Plus: boolean;
}

export interface PublicLandmarkDto {
  id: number;
  slug: string;
  name: string;
  shortName: string;
  district: HanoiDistrict;
  landmarkType: (typeof hanoiLandmarks.$inferSelect)['landmarkType'];
  metroLine: (typeof hanoiLandmarks.$inferSelect)['metroLine'];
  lat: number;
  lng: number;
  safeSpotHint: string;
  isMinorSafeSpot: boolean;
}

export interface CachedReferenceDataDto {
  categories: PublicCategoryDto[];
  landmarks: PublicLandmarkDto[];
}

export interface CachedBundleShelfCardDto {
  id: string;
  slug: string;
  title: string;
  landmarkShortName: string;
  moveOutDeadlineIso: string;
  sellerUsername: string;
  sellerIsEduVerified: boolean;
  totalItemsCount: number;
  remainingActiveCount: number;
  remainingReferencePriceVnd: number;
  previewImages: Array<{ url: string; title: string }>;
}

export interface CachedActiveBundleSummaryDto {
  id: string;
  slug: string;
  sellerId: string;
  title: string;
  description: string;
  hanoiDistrict: HanoiDistrict;
  landmarkId: number;
  landmarkName: string;
  landmarkShortName: string;
  moveOutDeadlineIso: string;
  bundleDiscountNote: string | null;
  sellerUsername: string;
  sellerFullName: string;
  sellerIsEduVerified: boolean;
  totalItemsCount: number;
  remainingActiveCount: number;
  remainingReferencePriceVnd: number;
  previewImages: Array<{ url: string; title: string }>;
}

export interface CachedStorefrontHomeDto {
  listings: ListingCardDto[];
  nearbyFallbackListings: ListingCardDto[];
  bundles: CachedBundleShelfCardDto[];
}

export interface CachedPublicListingDetailDto {
  id: string;
  slug: string;
  sellerId: string;
  bundleId: string | null;
  title: string;
  description: string;
  priceVnd: number;
  originalPriceVnd: number | null;
  isGiveaway: boolean;
  flashDropStartsAtIso: string | null;
  isNegotiable: boolean;
  listingLane: ListingLane;
  passGeneration: number;
  condition: 'LIKE_NEW' | 'GOOD' | 'FAIR' | 'WELL_USED';
  status: 'ACTIVE' | 'RESERVED' | 'PASSED';
  hanoiDistrict: HanoiDistrict;
  academicMeta: AcademicMeta | null;
  meetupNote: string | null;
  images: ListingImageItem[];
  viewsCount: number;
  favoritesCount: number;
  createdAtIso: string;
  updatedAtIso: string;
  categoryId: number;
  categoryName: string;
  categorySlug: string;
  requiresAdult18Plus: boolean;
  landmarkId: number;
  landmarkName: string;
  landmarkShortName: string;
  landmarkSafeHint: string;
  landmarkIsMinorSafe: boolean;
  landmarkLat: number;
  landmarkLng: number;
  sellerUsername: string;
  sellerFullName: string;
  sellerAvatarUrl: string | null;
  sellerIsEduVerified: boolean;
  sellerTrustScore: number;
  sellerMannerTempCelsius: number;
  sellerCompletedPasses: number;
  sellerIsMinor1617: boolean;
}

export interface CachedPublicBundleItemDto {
  id: string;
  slug: string;
  title: string;
  priceVnd: number;
  originalPriceVnd: number | null;
  isGiveaway: boolean;
  status: string;
  condition: 'LIKE_NEW' | 'GOOD' | 'FAIR' | 'WELL_USED';
  images: ListingImageItem[];
  isCrossedOut: boolean;
}

export interface CachedPublicBundleDetailDto {
  bundle: {
    id: string;
    slug: string;
    sellerId: string;
    title: string;
    description: string;
    hanoiDistrict: HanoiDistrict;
    landmarkId: number;
    moveOutDeadlineIso: string;
    bundleDiscountNote: string | null;
    status: 'ACTIVE' | 'CLOSED';
    updatedAtMs: number;
  };
  sellerUsername: string;
  sellerFullName: string;
  sellerAvatarUrl: string | null;
  sellerIsEduVerified: boolean;
  sellerTrustScore: number;
  sellerCompletedPasses: number;
  landmarkName: string;
  landmarkShortName: string;
  landmarkSafeHint: string;
  items: CachedPublicBundleItemDto[];
  totalItemsCount: number;
  remainingActiveCount: number;
  remainingReferencePriceVnd: number;
}

export interface CachedPublicProfileReviewDto {
  id: string;
  rating: number;
  isOnTime: boolean;
  comment: string | null;
  publishedAtIso: string;
  createdAtIso: string;
  reviewerUsername: string;
  reviewerFullName: string;
  reviewerEdu: boolean;
}

export interface CachedPublicProfileBundleDto {
  id: string;
  slug: string;
  title: string;
  moveOutDeadlineIso: string;
}

export interface CachedPublicProfileDto {
  id: string;
  username: string;
  fullName: string;
  avatarUrl: string | null;
  isEduVerified: boolean;
  hanoiDistrict: HanoiDistrict;
  landmarkShortName: string | null;
  trustScore: number;
  mannerTempCelsius: number;
  completedPassesCount: number;
  giveawayItemsCount: number;
  onTimeRatePercent: number;
  averageRating: number;
  reviewsCount: number;
  reviews: CachedPublicProfileReviewDto[];
  activeListingsCount: number;
  activeListings: ListingCardDto[];
  activeBundles: CachedPublicProfileBundleDto[];
  joinedAtIso: string;
}

function normalizeQuickFilter(
  filter?: string
): 'all' | 'free' | 'under100k' | 'edu' {
  if (filter === 'free') return 'free';
  if (filter === 'under100k') return 'under100k';
  if (filter === 'edu') return 'edu';
  return 'all';
}

function toCachedActiveBundleSummaryDto(
  row: Awaited<ReturnType<typeof queryPublicActiveBundles>>[number]
): CachedActiveBundleSummaryDto {
  return {
    id: row.id,
    slug: row.slug,
    sellerId: row.sellerId,
    title: row.title,
    description: row.description,
    hanoiDistrict: row.hanoiDistrict,
    landmarkId: row.landmarkId,
    landmarkName: row.landmarkName,
    landmarkShortName: row.landmarkShortName,
    moveOutDeadlineIso: row.moveOutDeadlineIso,
    bundleDiscountNote: row.bundleDiscountNote,
    sellerUsername: row.sellerUsername,
    sellerFullName: row.sellerFullName,
    sellerIsEduVerified: row.sellerIsEduVerified,
    totalItemsCount: row.totalItemsCount,
    remainingActiveCount: row.remainingActiveCount,
    remainingReferencePriceVnd: row.remainingReferencePriceVnd,
    previewImages: row.previewImages,
  };
}

function isEmptyPgliteBuildPhase(): boolean {
  return (
    process.env.NEXT_PHASE === 'phase-production-build' &&
    isPgliteUrl(getEnv().DATABASE_URL)
  );
}

/**
 * Dữ liệu tham chiếu tĩnh (`categories`, `hanoi_landmarks`):
 * cacheLife('days'), cacheTag('reference-data').
 */
export async function getCachedReferenceData(): Promise<CachedReferenceDataDto> {
  'use cache';
  if (isEmptyPgliteBuildPhase()) {
    cacheLife({ stale: 0, revalidate: 1, expire: 1 });
  } else {
    cacheLife('days');
  }
  cacheTag(CACHE_TAGS.REFERENCE_DATA);

  await ensureDatabaseReady();

  const [categoryRows, landmarkRows] = await Promise.all([
    db
      .select({
        id: categories.id,
        slug: categories.slug,
        name: categories.name,
        sortOrder: categories.sortOrder,
        requiresAdult18Plus: categories.requiresAdult18Plus,
      })
      .from(categories)
      .orderBy(asc(categories.sortOrder))
      .limit(100),
    db
      .select({
        id: hanoiLandmarks.id,
        slug: hanoiLandmarks.slug,
        name: hanoiLandmarks.name,
        shortName: hanoiLandmarks.shortName,
        district: hanoiLandmarks.district,
        landmarkType: hanoiLandmarks.landmarkType,
        metroLine: hanoiLandmarks.metroLine,
        lat: hanoiLandmarks.lat,
        lng: hanoiLandmarks.lng,
        safeSpotHint: hanoiLandmarks.safeSpotHint,
        isMinorSafeSpot: hanoiLandmarks.isMinorSafeSpot,
      })
      .from(hanoiLandmarks)
      .orderBy(asc(hanoiLandmarks.name))
      .limit(150),
  ]);

  return {
    categories: categoryRows,
    landmarks: landmarkRows,
  };
}

/**
 * Bảng tin trang chủ Storefront (`/`):
 * cacheLife('minutes'), cacheTag('storefront-home').
 * Chỉ nhận tham số nguyên thủy có thể serialize (`clusterSlug`, `filter`, `limit`).
 */
export async function getCachedStorefrontHomeFeed(
  clusterSlug = 'all',
  filter = 'all',
  limit = 25
): Promise<CachedStorefrontHomeDto> {
  'use cache';
  if (isEmptyPgliteBuildPhase()) {
    cacheLife({ stale: 0, revalidate: 1, expire: 1 });
  } else {
    cacheLife('minutes');
  }
  cacheTag(CACHE_TAGS.STOREFRONT_HOME);

  const activeCluster = getCampusClusterBySlug(clusterSlug);
  const activeFilter = normalizeQuickFilter(filter);
  const safeLimit = Math.min(Math.max(Math.trunc(limit), 1), 40);

  await ensureDatabaseReady();

  const [feedRes, activeBundlesRaw] = await Promise.all([
    searchListings({
      district: activeCluster.district ?? undefined,
      onlyGiveaway: activeFilter === 'free',
      maxPriceVnd: activeFilter === 'under100k' ? 100_000 : undefined,
      onlyEduVerified: activeFilter === 'edu',
      limit: safeLimit,
    }),
    queryPublicActiveBundles(30, db),
  ]);
  const activeBundles = activeBundlesRaw.map(toCachedActiveBundleSummaryDto);

  const feedListings = feedRes.items;
  let nearbyFallbackListings: ListingCardDto[] = [];

  if (activeCluster.slug !== 'all' && feedListings.length < 4) {
    const broader = await searchListings({
      onlyGiveaway: activeFilter === 'free',
      maxPriceVnd: activeFilter === 'under100k' ? 100_000 : undefined,
      onlyEduVerified: activeFilter === 'edu',
      limit: 12,
    });
    const existingIds = new Set(feedListings.map((item) => item.id));
    nearbyFallbackListings = broader.items
      .filter((item) => !existingIds.has(item.id))
      .slice(0, 10);
  }

  const filteredBundles = activeCluster.district
    ? activeBundles.filter((b) => b.hanoiDistrict === activeCluster.district)
    : activeBundles;
  const shelfSource =
    filteredBundles.length > 0 ? filteredBundles : activeBundles;

  const bundles: CachedBundleShelfCardDto[] = shelfSource
    .slice(0, 3)
    .map((b) => ({
      id: b.id,
      slug: b.slug,
      title: b.title,
      landmarkShortName: b.landmarkShortName,
      moveOutDeadlineIso: b.moveOutDeadlineIso,
      sellerUsername: b.sellerUsername,
      sellerIsEduVerified: b.sellerIsEduVerified,
      totalItemsCount: b.totalItemsCount,
      remainingActiveCount: b.remainingActiveCount,
      remainingReferencePriceVnd: b.remainingReferencePriceVnd,
      previewImages: b.previewImages,
    }));

  return {
    listings: feedListings,
    nearbyFallbackListings,
    bundles,
  };
}

/**
 * Danh sách Combo công khai đang mở (`/bundles`):
 * cacheLife('minutes'), cacheTag('storefront-home').
 */
export async function getCachedActiveBundles(
  limit = 50
): Promise<CachedActiveBundleSummaryDto[]> {
  'use cache';
  if (isEmptyPgliteBuildPhase()) {
    cacheLife({ stale: 0, revalidate: 1, expire: 1 });
  } else {
    cacheLife('minutes');
  }
  cacheTag(CACHE_TAGS.STOREFRONT_HOME);

  const rows = await queryPublicActiveBundles(limit, db);
  return rows.map(toCachedActiveBundleSummaryDto);
}

/**
 * Đếm số tin ACTIVE theo quận Hà Nội cho bộ lọc tìm kiếm (`/search`):
 * cacheLife('minutes'), cacheTag('storefront-home').
 */
export async function getCachedDistrictActiveCounts(): Promise<
  Record<string, number>
> {
  'use cache';
  if (isEmptyPgliteBuildPhase()) {
    cacheLife({ stale: 0, revalidate: 1, expire: 1 });
  } else {
    cacheLife('minutes');
  }
  cacheTag(CACHE_TAGS.STOREFRONT_HOME);

  await ensureDatabaseReady();

  const rows = await db
    .select({
      district: listings.hanoiDistrict,
      count: sql<number>`count(*)::int`,
    })
    .from(listings)
    .where(and(eq(listings.status, 'ACTIVE'), isNull(listings.deletedAt)))
    .groupBy(listings.hanoiDistrict);

  const counts: Record<string, number> = {};
  for (const row of rows) {
    counts[row.district] = Number(row.count ?? 0);
  }
  return counts;
}

/**
 * Chi tiết tin đăng công khai (`/items/[slug]`):
 * cacheLife('minutes'), cacheTag('listing-' + slug).
 * Trả về Public DTO sạch tuyệt đối (0 PII/secret: không có `dateOfBirth`, `phoneEncrypted`,
 * `bankAccountEncrypted`, `autoAcceptFloorPriceVnd`).
 */
export async function getCachedListingDetailBySlug(
  slug: string
): Promise<CachedPublicListingDetailDto | null> {
  'use cache';
  cacheLife('minutes');
  cacheTag(listingCacheTag(slug));

  await ensureDatabaseReady();

  const rows = await db
    .select({
      id: listings.id,
      slug: listings.slug,
      sellerId: listings.sellerId,
      bundleId: listings.bundleId,
      title: listings.title,
      description: listings.description,
      priceVnd: listings.priceVnd,
      originalPriceVnd: listings.originalPriceVnd,
      isGiveaway: listings.isGiveaway,
      flashDropStartsAt: listings.flashDropStartsAt,
      isNegotiable: listings.isNegotiable,
      listingLane: listings.listingLane,
      passGeneration: listings.passGeneration,
      condition: listings.condition,
      status: listings.status,
      hanoiDistrict: listings.hanoiDistrict,
      academicMeta: listings.academicMeta,
      meetupNote: listings.meetupNote,
      images: listings.images,
      viewsCount: listings.viewsCount,
      favoritesCount: listings.favoritesCount,
      createdAt: listings.createdAt,
      updatedAt: listings.updatedAt,
      categoryId: categories.id,
      categoryName: categories.name,
      categorySlug: categories.slug,
      requiresAdult18Plus: categories.requiresAdult18Plus,
      landmarkId: hanoiLandmarks.id,
      landmarkName: hanoiLandmarks.name,
      landmarkShortName: hanoiLandmarks.shortName,
      landmarkSafeHint: hanoiLandmarks.safeSpotHint,
      landmarkIsMinorSafe: hanoiLandmarks.isMinorSafeSpot,
      landmarkLat: hanoiLandmarks.lat,
      landmarkLng: hanoiLandmarks.lng,
      sellerUsername: users.username,
      sellerFullName: users.fullName,
      sellerAvatarUrl: users.avatarUrl,
      sellerIsEduVerified: users.isEduVerified,
      sellerTrustScore: users.trustScore,
      sellerMannerTempCelsius: users.mannerTempCelsius,
      sellerCompletedPasses: users.completedPassesCount,
      sellerDateOfBirth: users.dateOfBirth,
    })
    .from(listings)
    .innerJoin(users, eq(listings.sellerId, users.id))
    .innerJoin(categories, eq(listings.categoryId, categories.id))
    .innerJoin(hanoiLandmarks, eq(listings.landmarkId, hanoiLandmarks.id))
    .where(
      and(
        eq(listings.slug, slug),
        isNull(listings.deletedAt),
        isNull(users.deletedAt),
        eq(users.isBanned, false)
      )
    )
    .limit(1);

  const row = rows[0];
  if (
    !row ||
    (row.status !== 'ACTIVE' &&
      row.status !== 'RESERVED' &&
      row.status !== 'PASSED')
  ) {
    return null;
  }

  const sellerIsMinor1617 =
    evaluateDynamicAgeTier(row.sellerDateOfBirth) === 'MINOR_16_17';

  return {
    id: row.id,
    slug: row.slug,
    sellerId: row.sellerId,
    bundleId: row.bundleId,
    title: row.title,
    description: row.description,
    priceVnd: row.priceVnd,
    originalPriceVnd: row.originalPriceVnd,
    isGiveaway: row.isGiveaway,
    flashDropStartsAtIso: row.flashDropStartsAt
      ? row.flashDropStartsAt.toISOString()
      : null,
    isNegotiable: row.isNegotiable,
    listingLane: row.listingLane ?? 'COMMUNITY_PASS',
    passGeneration: Number(row.passGeneration ?? 1),
    condition: row.condition,
    status: row.status,
    hanoiDistrict: row.hanoiDistrict,
    academicMeta: row.academicMeta,
    meetupNote: row.meetupNote,
    images: row.images,
    viewsCount: row.viewsCount,
    favoritesCount: row.favoritesCount,
    createdAtIso: row.createdAt.toISOString(),
    updatedAtIso: row.updatedAt.toISOString(),
    categoryId: row.categoryId,
    categoryName: row.categoryName,
    categorySlug: row.categorySlug,
    requiresAdult18Plus: row.requiresAdult18Plus,
    landmarkId: row.landmarkId,
    landmarkName: row.landmarkName,
    landmarkShortName: row.landmarkShortName,
    landmarkSafeHint: row.landmarkSafeHint,
    landmarkIsMinorSafe: row.landmarkIsMinorSafe,
    landmarkLat: row.landmarkLat,
    landmarkLng: row.landmarkLng,
    sellerUsername: row.sellerUsername,
    sellerFullName: row.sellerFullName,
    sellerAvatarUrl: row.sellerAvatarUrl,
    sellerIsEduVerified: row.sellerIsEduVerified,
    sellerTrustScore: row.sellerTrustScore,
    sellerMannerTempCelsius: parseMannerTempCelsius(row.sellerMannerTempCelsius),
    sellerCompletedPasses: row.sellerCompletedPasses,
    sellerIsMinor1617,
  };
}

/**
 * Tin đăng liên quan trên trang chi tiết tin đăng (`/items/[slug]`):
 * cacheLife('minutes'), cacheTag('listing-' + slug, 'storefront-home').
 */
export async function getCachedListingRelatedItems(
  slug: string,
  listingId: string,
  sellerId: string,
  district: HanoiDistrict
): Promise<{
  sellerOtherItems: ListingCardDto[];
  similarItems: ListingCardDto[];
}> {
  'use cache';
  cacheLife('minutes');
  cacheTag(listingCacheTag(slug), CACHE_TAGS.STOREFRONT_HOME);

  const [sellerOtherRes, similarAreaRes] = await Promise.all([
    searchListings({ sellerId, limit: 5 }),
    searchListings({ district, limit: 6 }),
  ]);

  return {
    sellerOtherItems: sellerOtherRes.items
      .filter((candidate) => candidate.id !== listingId)
      .slice(0, 4),
    similarItems: similarAreaRes.items
      .filter((candidate) => candidate.id !== listingId)
      .slice(0, 4),
  };
}

/**
 * Chi tiết Combo công khai (`/bundles/[slug]`):
 * cacheLife('minutes'), cacheTag('bundle-' + slug).
 * Chỉ chọn cột công khai tường minh (tuyệt đối không SELECT `*` từ `listings`/`users`).
 */
export async function getCachedBundleDetailBySlug(
  slug: string
): Promise<CachedPublicBundleDetailDto | null> {
  'use cache';
  cacheLife('minutes');
  cacheTag(bundleCacheTag(slug));

  await ensureDatabaseReady();

  const bundleRows = await db
    .select({
      id: listingBundles.id,
      slug: listingBundles.slug,
      sellerId: listingBundles.sellerId,
      title: listingBundles.title,
      description: listingBundles.description,
      hanoiDistrict: listingBundles.hanoiDistrict,
      landmarkId: listingBundles.landmarkId,
      moveOutDeadline: listingBundles.moveOutDeadline,
      bundleDiscountNote: listingBundles.bundleDiscountNote,
      status: listingBundles.status,
      updatedAt: listingBundles.updatedAt,
      sellerUsername: users.username,
      sellerFullName: users.fullName,
      sellerAvatarUrl: users.avatarUrl,
      sellerIsEduVerified: users.isEduVerified,
      sellerTrustScore: users.trustScore,
      sellerCompletedPasses: users.completedPassesCount,
      landmarkName: hanoiLandmarks.name,
      landmarkShortName: hanoiLandmarks.shortName,
      landmarkSafeHint: hanoiLandmarks.safeSpotHint,
    })
    .from(listingBundles)
    .innerJoin(users, eq(listingBundles.sellerId, users.id))
    .innerJoin(
      hanoiLandmarks,
      eq(listingBundles.landmarkId, hanoiLandmarks.id)
    )
    .where(
      and(
        eq(listingBundles.slug, slug),
        eq(listingBundles.status, 'ACTIVE'),
        isNull(users.deletedAt),
        eq(users.isBanned, false)
      )
    )
    .limit(1);

  const head = bundleRows[0];
  if (!head || head.status !== 'ACTIVE') {
    return null;
  }

  const itemRows = await db
    .select({
      id: listings.id,
      slug: listings.slug,
      title: listings.title,
      priceVnd: listings.priceVnd,
      originalPriceVnd: listings.originalPriceVnd,
      isGiveaway: listings.isGiveaway,
      status: listings.status,
      condition: listings.condition,
      images: listings.images,
    })
    .from(listings)
    .where(
      and(
        eq(listings.bundleId, head.id),
        isNull(listings.deletedAt),
        notInArray(listings.status, [
          'REMOVED',
          'HIDDEN_REPORTED',
          'PENDING_REVIEW',
        ])
      )
    )
    .orderBy(asc(listings.createdAt))
    .limit(50);

  const items: CachedPublicBundleItemDto[] = itemRows.map((it) => ({
    id: it.id,
    slug: it.slug,
    title: it.title,
    priceVnd: it.priceVnd,
    originalPriceVnd: it.originalPriceVnd,
    isGiveaway: it.isGiveaway,
    status: it.status,
    condition: it.condition,
    images: it.images,
    isCrossedOut: it.status !== 'ACTIVE',
  }));

  const remainingActiveItems = items.filter((it) => it.status === 'ACTIVE');

  return {
    bundle: {
      id: head.id,
      slug: head.slug,
      sellerId: head.sellerId,
      title: head.title,
      description: head.description,
      hanoiDistrict: head.hanoiDistrict,
      landmarkId: head.landmarkId,
      moveOutDeadlineIso: head.moveOutDeadline.toISOString(),
      bundleDiscountNote: head.bundleDiscountNote,
      status: head.status,
      updatedAtMs: head.updatedAt.getTime(),
    },
    sellerUsername: head.sellerUsername,
    sellerFullName: head.sellerFullName,
    sellerAvatarUrl: head.sellerAvatarUrl,
    sellerIsEduVerified: head.sellerIsEduVerified,
    sellerTrustScore: head.sellerTrustScore,
    sellerCompletedPasses: head.sellerCompletedPasses,
    landmarkName: head.landmarkName,
    landmarkShortName: head.landmarkShortName,
    landmarkSafeHint: head.landmarkSafeHint,
    items,
    totalItemsCount: items.length,
    remainingActiveCount: remainingActiveItems.length,
    remainingReferencePriceVnd: remainingActiveItems.reduce(
      (acc, it) => acc + (it.isGiveaway ? 0 : it.priceVnd),
      0
    ),
  };
}

/**
 * Đồ lân cận hiển thị ở chân trang Combo (`/bundles/[slug]`):
 * cacheLife('minutes'), cacheTag('bundle-' + slug, 'storefront-home').
 */
export async function getCachedNearbyListingsForBundle(
  bundleSlug: string,
  district: HanoiDistrict,
  excludeBundleId: string,
  limit = 4
): Promise<ListingCardDto[]> {
  'use cache';
  cacheLife('minutes');
  cacheTag(bundleCacheTag(bundleSlug), CACHE_TAGS.STOREFRONT_HOME);

  const safeLimit = Math.min(Math.max(Math.trunc(limit), 1), 12);
  const local = await searchListings({
    district,
    limit: safeLimit + 6,
  });
  const filteredLocal = local.items.filter(
    (it) => it.bundleId !== excludeBundleId
  );
  if (filteredLocal.length >= safeLimit) {
    return filteredLocal.slice(0, safeLimit);
  }

  const broader = await searchListings({ limit: safeLimit + 8 });
  const seen = new Set(filteredLocal.map((i) => i.id));
  const combined = [...filteredLocal];
  for (const item of broader.items) {
    if (item.bundleId !== excludeBundleId && !seen.has(item.id)) {
      seen.add(item.id);
      combined.push(item);
      if (combined.length >= safeLimit) break;
    }
  }
  return combined;
}

/**
 * Hồ sơ công khai Trust Passport (`/u/[username]`):
 * cacheLife('minutes'), cacheTag('profile-' + username).
 * Tuyệt đối chỉ trả Public DTO sạch và chỉ gồm review đã có `published_at IS NOT NULL`.
 */
export async function getCachedProfileByUsername(
  username: string
): Promise<CachedPublicProfileDto | null> {
  'use cache';
  const normalizedUsername = username.trim().toLowerCase();
  cacheLife('minutes');
  cacheTag(profileCacheTag(normalizedUsername));

  await ensureDatabaseReady();

  const userRows = await db
    .select({
      id: users.id,
      username: users.username,
      fullName: users.fullName,
      avatarUrl: users.avatarUrl,
      isEduVerified: users.isEduVerified,
      hanoiDistrict: users.hanoiDistrict,
      trustScore: users.trustScore,
      mannerTempCelsius: users.mannerTempCelsius,
      completedPassesCount: users.completedPassesCount,
      noShowFlags: users.noShowFlags,
      createdAt: users.createdAt,
      landmarkShortName: hanoiLandmarks.shortName,
    })
    .from(users)
    .leftJoin(hanoiLandmarks, eq(users.primaryLandmarkId, hanoiLandmarks.id))
    .where(
      and(
        eq(users.username, normalizedUsername),
        isNull(users.deletedAt),
        eq(users.isBanned, false)
      )
    )
    .limit(1);

  const u = userRows[0];
  if (!u) {
    return null;
  }

  const [
    metApptRows,
    receivedReviewRows,
    sellerListingsResult,
    sellerBundleRows,
    rawListingCount,
    rawGiveawayCount,
  ] = await Promise.all([
    db
      .select({
        totalMet: sql<number>`count(*)::int`,
      })
      .from(meetupAppointments)
      .where(
        and(
          or(
            eq(meetupAppointments.buyerId, u.id),
            eq(meetupAppointments.sellerId, u.id)
          ),
          sql`${meetupAppointments.status} IN ('COMPLETED_PASSED', 'MET_NO_DEAL')`
        )
      ),
    db
      .select({
        id: reviews.id,
        rating: reviews.rating,
        isOnTime: reviews.isOnTime,
        comment: reviews.comment,
        publishedAt: reviews.publishedAt,
        createdAt: reviews.createdAt,
        reviewerUsername: users.username,
        reviewerFullName: users.fullName,
        reviewerEdu: users.isEduVerified,
      })
      .from(reviews)
      .innerJoin(users, eq(reviews.reviewerId, users.id))
      .where(and(eq(reviews.revieweeId, u.id), isNotNull(reviews.publishedAt)))
      .orderBy(desc(reviews.publishedAt))
      .limit(20),
    searchListings({ sellerId: u.id, limit: 24 }),
    db
      .select({
        id: listingBundles.id,
        slug: listingBundles.slug,
        title: listingBundles.title,
        moveOutDeadline: listingBundles.moveOutDeadline,
      })
      .from(listingBundles)
      .where(
        and(
          eq(listingBundles.sellerId, u.id),
          eq(listingBundles.status, 'ACTIVE')
        )
      )
      .orderBy(desc(listingBundles.createdAt))
      .limit(20),
    db
      .select({ c: sql<number>`count(*)::int` })
      .from(listings)
      .where(
        and(
          eq(listings.sellerId, u.id),
          eq(listings.status, 'ACTIVE'),
          isNull(listings.deletedAt)
        )
      ),
    db
      .select({ c: sql<number>`count(*)::int` })
      .from(listings)
      .where(
        and(
          eq(listings.sellerId, u.id),
          eq(listings.isGiveaway, true),
          isNull(listings.deletedAt)
        )
      ),
  ]);

  const publishedReviews: CachedPublicProfileReviewDto[] = [];
  for (const rev of receivedReviewRows) {
    if (!rev.publishedAt) continue;
    publishedReviews.push({
      id: rev.id,
      rating: rev.rating,
      isOnTime: rev.isOnTime,
      comment: rev.comment,
      publishedAtIso: rev.publishedAt.toISOString(),
      createdAtIso: rev.createdAt.toISOString(),
      reviewerUsername: rev.reviewerUsername,
      reviewerFullName: rev.reviewerFullName,
      reviewerEdu: rev.reviewerEdu,
    });
  }

  const totalMet = Number(metApptRows[0]?.totalMet ?? 0);
  const totalScheduledOutcomes = totalMet + u.noShowFlags;
  const onTimeRatePercent =
    totalScheduledOutcomes === 0
      ? 100
      : Math.max(
          0,
          Math.min(100, Math.round((totalMet / totalScheduledOutcomes) * 100))
        );

  const averageRating =
    publishedReviews.length === 0
      ? 5.0
      : Number(
          (
            publishedReviews.reduce((acc, r) => acc + r.rating, 0) /
            publishedReviews.length
          ).toFixed(1)
        );

  return {
    id: u.id,
    username: u.username,
    fullName: u.fullName,
    avatarUrl: u.avatarUrl,
    isEduVerified: u.isEduVerified,
    hanoiDistrict: u.hanoiDistrict,
    landmarkShortName: u.landmarkShortName,
    trustScore: u.trustScore,
    mannerTempCelsius: parseMannerTempCelsius(u.mannerTempCelsius),
    completedPassesCount: u.completedPassesCount,
    giveawayItemsCount: Number(rawGiveawayCount[0]?.c ?? 0),
    onTimeRatePercent,
    averageRating,
    reviewsCount: publishedReviews.length,
    reviews: publishedReviews,
    activeListingsCount: Number(rawListingCount[0]?.c ?? 0),
    activeListings: sellerListingsResult.items,
    activeBundles: sellerBundleRows.map((b) => ({
      id: b.id,
      slug: b.slug,
      title: b.title,
      moveOutDeadlineIso: b.moveOutDeadline.toISOString(),
    })),
    joinedAtIso: u.createdAt.toISOString(),
  };
}

/**
 * Danh sách Đàn anh sẵn giáo trình công khai (`/book-swap`):
 * cacheLife('minutes'), cacheTag('listings', 'book-swap').
 */
export async function getCachedFeaturedBookSeniors(
  limit = 80
): Promise<FeaturedBookSeniorCardData[]> {
  'use cache';
  try {
    cacheLife('minutes');
    cacheTag(CACHE_TAGS.LISTINGS, CACHE_TAGS.BOOK_SWAP);
  } catch (err) {
    if (process.env.VITEST !== 'true') {
      throw err;
    }
  }

  return listFeaturedBookSeniors(db, { limit });
}

/**
 * Kết quả ghép cặp Đổi Giáo Trình công khai theo trường + mã môn (`/book-swap`):
 * cacheLife('minutes'), cacheTag('listings', 'book-swap', 'wanted-requests').
 */
export async function getCachedBookSwapMatches(
  universityCode: HanoiUniversityCode,
  neededCodesKey: string,
  offeringCodesKey = ''
): Promise<BookSwapMatchesResult> {
  'use cache';
  try {
    cacheLife('minutes');
    cacheTag(
      CACHE_TAGS.LISTINGS,
      CACHE_TAGS.BOOK_SWAP,
      CACHE_TAGS.WANTED_REQUESTS
    );
  } catch (err) {
    if (process.env.VITEST !== 'true') {
      throw err;
    }
  }

  const neededCourseCodes = neededCodesKey
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const offeringCourseCodes = offeringCodesKey
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  return findBookSwapMatches(db, {
    universityCode,
    neededCourseCodes,
    offeringCourseCodes,
  });
}

/**
 * Bảng tin Cần mua công khai (`/wanted`) theo bộ lọc chuẩn hóa:
 * cacheLife('minutes'), cacheTag('wanted-requests').
 */
export async function getCachedOpenWantedRequests(
  district = '',
  universityCode = '',
  categorySlug = '',
  query = '',
  cursor = '',
  limit = 18
): Promise<ListOpenWantedRequestsResult> {
  'use cache';
  try {
    cacheLife('minutes');
    cacheTag(CACHE_TAGS.WANTED_REQUESTS);
  } catch (err) {
    if (process.env.VITEST !== 'true') {
      throw err;
    }
  }

  const validDistrict = HANOI_DISTRICTS.includes(district as HanoiDistrict)
    ? (district as HanoiDistrict)
    : undefined;
  const normalizedQuery = query.trim().toLowerCase().slice(0, 120);

  return listOpenWantedRequests(
    {
      district: validDistrict,
      universityCode: universityCode.trim().toUpperCase() || undefined,
      categorySlug: categorySlug.trim().toLowerCase() || undefined,
      query: normalizedQuery || undefined,
      cursor: cursor.trim() || undefined,
      limit,
    },
    db
  );
}

export interface QuickSearchSuggestionDto {
  id: string;
  slug: string;
  title: string;
  priceVnd: number;
  isGiveaway: boolean;
  landmarkShortName: string;
  courseCode: string | null;
}

/**
 * Gợi ý tìm kiếm nhanh trên thanh Header (`/api/search/quick`):
 * cacheLife TTL ngắn + cacheTag('listings'), phục vụ lặp lại trực tiếp từ RAM 128 MB.
 */
export async function getCachedQuickSearchSuggestions(
  normalizedQuery: string,
  district = ''
): Promise<QuickSearchSuggestionDto[]> {
  'use cache';
  try {
    cacheLife({ stale: 30, revalidate: 60, expire: 300 });
    cacheTag(CACHE_TAGS.LISTINGS);
  } catch (err) {
    if (process.env.VITEST !== 'true') {
      throw err;
    }
  }

  const validDistrict = HANOI_DISTRICTS.includes(district as HanoiDistrict)
    ? (district as HanoiDistrict)
    : undefined;

  const res = await searchListings({
    query: normalizedQuery,
    district: validDistrict,
    limit: 5,
  });

  return res.items.map((it) => ({
    id: it.id,
    slug: it.slug,
    title: it.title,
    priceVnd: it.priceVnd,
    isGiveaway: it.isGiveaway,
    landmarkShortName: it.landmarkShortName,
    courseCode: it.academicMeta?.courseCode ?? null,
  }));
}
