import 'server-only';

import { and, desc, eq, gt, inArray, isNotNull, isNull, ne } from 'drizzle-orm';
import { z } from 'zod';
import { db, type AppDatabase } from '@/db';
import { ensureDatabaseReady } from '@/db/ensure-ready';
import {
  hanoiLandmarks,
  listings,
  users,
  wantedRequests,
  type AcademicTerm,
  type ListingImageItem,
} from '@/db/schema';
import {
  getUniversityLabel,
  normalizeCourseCodeList,
  normalizeUniversityCode,
  type FeaturedBookSeniorCardData,
  type HanoiUniversityCode,
} from '@/lib/constants/academics';
import { formatLandmarkCardShortName } from '@/lib/constants/locations';

export const BOOK_SWAP_MAX_COURSES = 10;
export const BOOK_SWAP_QUERY_LIMIT = 100;

export const findBookSwapMatchesInputSchema = z.object({
  universityCode: z.string().trim().min(2).max(24),
  neededCourseCodes: z.array(z.string().trim().min(1).max(32)).min(1).max(10),
  offeringCourseCodes: z
    .array(z.string().trim().min(1).max(32))
    .max(10)
    .optional()
    .default([]),
  viewerUserId: z.string().uuid().optional(),
});

export type FindBookSwapMatchesInput = z.input<
  typeof findBookSwapMatchesInputSchema
>;

export interface BookSwapListingDto {
  id: string;
  slug: string;
  title: string;
  courseCode: string;
  academicTerm: AcademicTerm | null;
  priceVnd: number;
  isGiveaway: boolean;
  condition: 'LIKE_NEW' | 'GOOD' | 'FAIR' | 'WELL_USED';
  thumbnailUrl: string | null;
  landmarkId: number;
  landmarkShortName: string;
  landmarkSafeSpotHint: string;
  createdAt: Date;
}

export interface BookSwapMutualWantedDto {
  wantedRequestId: string;
  title: string;
  courseCode: string;
  maxBudgetVnd: number;
}

export interface BookSwapSellerBundleDto {
  seller: {
    id: string;
    username: string;
    fullName: string;
    avatarUrl: string | null;
    isEduVerified: boolean;
    mannerTempCelsius: number;
    completedPassesCount: number;
  };
  matchedCourseCodes: string[];
  matchedCoursesCount: number;
  requestedCoursesCount: number;
  missingCourseCodes: string[];
  totalPriceVnd: number;
  primarySafeSpot: {
    landmarkId: number;
    shortName: string;
    name: string;
    safeSpotHint: string;
  };
  summaryLabel: string;
  hasMutualSwap: boolean;
  mutualBadgeLabel: string | null;
  mutualWantedCourses: string[];
  mutualWantedRequests: BookSwapMutualWantedDto[];
  listings: BookSwapListingDto[];
}

export interface BookSwapMutualMatchDto {
  partner: BookSwapSellerBundleDto['seller'];
  badgeLabel: 'Khớp đổi chéo 1-1!';
  partnerHasCourses: string[];
  partnerNeedsCourses: string[];
  partnerListings: BookSwapListingDto[];
  partnerWantedRequests: BookSwapMutualWantedDto[];
  primarySafeSpot: BookSwapSellerBundleDto['primarySafeSpot'];
}

export interface BookSwapMatchesResult {
  universityCode: HanoiUniversityCode | null;
  neededCourseCodes: string[];
  offeringCourseCodes: string[];
  sellerBundles: BookSwapSellerBundleDto[];
  mutualSwaps: BookSwapMutualMatchDto[];
  totalMatchedListings: number;
}

function parseTempCelsius(raw: string | number | null | undefined): number {
  const num = Number(raw);
  return Number.isFinite(num) ? num : 36.5;
}

/**
 * Động cơ ghép cặp Đổi Giáo Trình theo mã môn & kỳ học:
 * 1. `sellerBundles`: Gom trọn túi sách của 1 đàn anh (`LIMIT <= 100`), xếp hạng theo
 *    `matchedCoursesCount DESC`, `seller.mannerTempCelsius DESC`, `totalPriceVnd ASC`.
 * 2. `mutualSwaps`: Phát hiện khớp đổi chéo 1-1 khi seller đồng thời có `wanted_requests`
 *    đang `OPEN` cần đúng mã môn trong `offeringCourseCodes`.
 */
export async function findBookSwapMatches(
  database: AppDatabase = db,
  rawInput: FindBookSwapMatchesInput
): Promise<BookSwapMatchesResult> {
  if (database === db) {
    await ensureDatabaseReady();
  }
  const parsed = findBookSwapMatchesInputSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      universityCode: null,
      neededCourseCodes: [],
      offeringCourseCodes: [],
      sellerBundles: [],
      mutualSwaps: [],
      totalMatchedListings: 0,
    };
  }

  const normalizedUni = normalizeUniversityCode(parsed.data.universityCode);
  const neededCourseCodes = normalizeCourseCodeList(
    parsed.data.neededCourseCodes,
    BOOK_SWAP_MAX_COURSES
  );
  const offeringCourseCodes = normalizeCourseCodeList(
    parsed.data.offeringCourseCodes,
    BOOK_SWAP_MAX_COURSES
  );

  if (!normalizedUni || neededCourseCodes.length === 0) {
    return {
      universityCode: normalizedUni,
      neededCourseCodes,
      offeringCourseCodes,
      sellerBundles: [],
      mutualSwaps: [],
      totalMatchedListings: 0,
    };
  }

  const listingConditions = [
    eq(listings.status, 'ACTIVE'),
    isNull(listings.deletedAt),
    isNull(users.deletedAt),
    eq(users.isBanned, false),
    eq(listings.universityCode, normalizedUni),
    inArray(listings.courseCode, neededCourseCodes),
  ];

  if (parsed.data.viewerUserId) {
    listingConditions.push(ne(listings.sellerId, parsed.data.viewerUserId));
  }

  const matchedRows = await database
    .select({
      id: listings.id,
      slug: listings.slug,
      title: listings.title,
      courseCode: listings.courseCode,
      academicTerm: listings.academicTerm,
      priceVnd: listings.priceVnd,
      isGiveaway: listings.isGiveaway,
      condition: listings.condition,
      images: listings.images,
      createdAt: listings.createdAt,
      sellerId: users.id,
      sellerUsername: users.username,
      sellerFullName: users.fullName,
      sellerAvatarUrl: users.avatarUrl,
      sellerIsEduVerified: users.isEduVerified,
      sellerMannerTempCelsius: users.mannerTempCelsius,
      sellerCompletedPassesCount: users.completedPassesCount,
      landmarkId: hanoiLandmarks.id,
      landmarkName: hanoiLandmarks.name,
      landmarkShortName: hanoiLandmarks.shortName,
      landmarkSafeSpotHint: hanoiLandmarks.safeSpotHint,
    })
    .from(listings)
    .innerJoin(users, eq(listings.sellerId, users.id))
    .innerJoin(hanoiLandmarks, eq(listings.landmarkId, hanoiLandmarks.id))
    .where(and(...listingConditions))
    .orderBy(desc(listings.createdAt))
    .limit(BOOK_SWAP_QUERY_LIMIT);

  if (matchedRows.length === 0) {
    return {
      universityCode: normalizedUni,
      neededCourseCodes,
      offeringCourseCodes,
      sellerBundles: [],
      mutualSwaps: [],
      totalMatchedListings: 0,
    };
  }

  // Gom nhóm theo seller_id
  interface SellerAccumulator {
    seller: BookSwapSellerBundleDto['seller'];
    listings: BookSwapListingDto[];
    cheapestByCourse: Map<string, BookSwapListingDto>;
    landmarkFreq: Map<
      number,
      {
        count: number;
        landmarkId: number;
        shortName: string;
        name: string;
        safeSpotHint: string;
      }
    >;
  }

  const sellerMap = new Map<string, SellerAccumulator>();

  for (const row of matchedRows) {
    if (!row.courseCode) continue;
    const imagesList = (row.images ?? []) as ListingImageItem[];
    const itemDto: BookSwapListingDto = {
      id: row.id,
      slug: row.slug,
      title: row.title,
      courseCode: row.courseCode,
      academicTerm: row.academicTerm,
      priceVnd: row.priceVnd,
      isGiveaway: row.isGiveaway,
      condition: row.condition,
      thumbnailUrl: imagesList[0]?.url ?? null,
      landmarkId: row.landmarkId,
      landmarkShortName: formatLandmarkCardShortName(row.landmarkShortName),
      landmarkSafeSpotHint: row.landmarkSafeSpotHint,
      createdAt: row.createdAt,
    };

    let acc = sellerMap.get(row.sellerId);
    if (!acc) {
      acc = {
        seller: {
          id: row.sellerId,
          username: row.sellerUsername,
          fullName: row.sellerFullName,
          avatarUrl: row.sellerAvatarUrl,
          isEduVerified: row.sellerIsEduVerified,
          mannerTempCelsius: parseTempCelsius(row.sellerMannerTempCelsius),
          completedPassesCount: row.sellerCompletedPassesCount,
        },
        listings: [],
        cheapestByCourse: new Map(),
        landmarkFreq: new Map(),
      };
      sellerMap.set(row.sellerId, acc);
    }

    acc.listings.push(itemDto);

    const prevCheapest = acc.cheapestByCourse.get(row.courseCode);
    if (!prevCheapest || itemDto.priceVnd < prevCheapest.priceVnd) {
      acc.cheapestByCourse.set(row.courseCode, itemDto);
    }

    const prevLm = acc.landmarkFreq.get(row.landmarkId);
    if (prevLm) {
      prevLm.count += 1;
    } else {
      acc.landmarkFreq.set(row.landmarkId, {
        count: 1,
        landmarkId: row.landmarkId,
        shortName: formatLandmarkCardShortName(row.landmarkShortName),
        name: row.landmarkName,
        safeSpotHint: row.landmarkSafeSpotHint,
      });
    }
  }

  // Kiểm tra đổi chéo 1-1: seller có wanted_requests OPEN khớp với offeringCourseCodes
  const sellerIds = Array.from(sellerMap.keys());
  const mutualWantedBySeller = new Map<string, BookSwapMutualWantedDto[]>();

  if (offeringCourseCodes.length > 0 && sellerIds.length > 0) {
    const now = new Date();
    const openWantedRows = await database
      .select({
        id: wantedRequests.id,
        buyerId: wantedRequests.buyerId,
        title: wantedRequests.title,
        courseCode: wantedRequests.courseCode,
        maxBudgetVnd: wantedRequests.maxBudgetVnd,
      })
      .from(wantedRequests)
      .where(
        and(
          eq(wantedRequests.status, 'OPEN'),
          gt(wantedRequests.expiresAt, now),
          eq(wantedRequests.universityCode, normalizedUni),
          inArray(wantedRequests.courseCode, offeringCourseCodes),
          inArray(wantedRequests.buyerId, sellerIds)
        )
      )
      .limit(100);

    for (const w of openWantedRows) {
      if (!w.courseCode) continue;
      const list = mutualWantedBySeller.get(w.buyerId) ?? [];
      list.push({
        wantedRequestId: w.id,
        title: w.title,
        courseCode: w.courseCode,
        maxBudgetVnd: w.maxBudgetVnd,
      });
      mutualWantedBySeller.set(w.buyerId, list);
    }
  }

  const sellerBundles: BookSwapSellerBundleDto[] = [];
  const mutualSwaps: BookSwapMutualMatchDto[] = [];

  for (const acc of sellerMap.values()) {
    const matchedCourseCodes = neededCourseCodes.filter((code) =>
      acc.cheapestByCourse.has(code)
    );
    const missingCourseCodes = neededCourseCodes.filter(
      (code) => !acc.cheapestByCourse.has(code)
    );
    const totalPriceVnd = Array.from(acc.cheapestByCourse.values()).reduce(
      (sum, item) => sum + (item.isGiveaway ? 0 : item.priceVnd),
      0
    );

    const bestLandmark = Array.from(acc.landmarkFreq.values()).sort(
      (a, b) => b.count - a.count
    )[0]!;

    const primarySafeSpot = {
      landmarkId: bestLandmark.landmarkId,
      shortName: bestLandmark.shortName,
      name: bestLandmark.name,
      safeSpotHint: bestLandmark.safeSpotHint,
    };

    const mutualReqs = mutualWantedBySeller.get(acc.seller.id) ?? [];
    const mutualWantedCourses = Array.from(
      new Set(mutualReqs.map((m) => m.courseCode))
    );
    const hasMutualSwap = mutualWantedCourses.length > 0;

    const matchedCount = matchedCourseCodes.length;
    const requestedCount = neededCourseCodes.length;

    const bundle: BookSwapSellerBundleDto = {
      seller: acc.seller,
      matchedCourseCodes,
      matchedCoursesCount: matchedCount,
      requestedCoursesCount: requestedCount,
      missingCourseCodes,
      totalPriceVnd,
      primarySafeSpot,
      summaryLabel: `Đang có ${matchedCount}/${requestedCount} cuốn bạn cần — gom 1 lần gặp tại ${primarySafeSpot.shortName}`,
      hasMutualSwap,
      mutualBadgeLabel: hasMutualSwap ? 'Khớp đổi chéo 1-1!' : null,
      mutualWantedCourses,
      mutualWantedRequests: mutualReqs,
      listings: acc.listings,
    };

    sellerBundles.push(bundle);

    if (hasMutualSwap) {
      mutualSwaps.push({
        partner: acc.seller,
        badgeLabel: 'Khớp đổi chéo 1-1!',
        partnerHasCourses: matchedCourseCodes,
        partnerNeedsCourses: mutualWantedCourses,
        partnerListings: acc.listings,
        partnerWantedRequests: mutualReqs,
        primarySafeSpot,
      });
    }
  }

  // Xếp hạng chuẩn: matchedCoursesCount DESC, mannerTempCelsius DESC, totalPriceVnd ASC
  sellerBundles.sort((a, b) => {
    if (b.matchedCoursesCount !== a.matchedCoursesCount) {
      return b.matchedCoursesCount - a.matchedCoursesCount;
    }
    if (b.seller.mannerTempCelsius !== a.seller.mannerTempCelsius) {
      return b.seller.mannerTempCelsius - a.seller.mannerTempCelsius;
    }
    if (a.totalPriceVnd !== b.totalPriceVnd) {
      return a.totalPriceVnd - b.totalPriceVnd;
    }
    return a.seller.username.localeCompare(b.seller.username);
  });

  mutualSwaps.sort((a, b) => {
    if (b.partnerHasCourses.length !== a.partnerHasCourses.length) {
      return b.partnerHasCourses.length - a.partnerHasCourses.length;
    }
    return b.partner.mannerTempCelsius - a.partner.mannerTempCelsius;
  });

  return {
    universityCode: normalizedUni,
    neededCourseCodes,
    offeringCourseCodes,
    sellerBundles,
    mutualSwaps,
    totalMatchedListings: matchedRows.length,
  };
}

/**
 * Truy vấn danh sách đàn anh thực tế trong DB đang đăng nhiều sách theo mã môn
 * để hiển thị trong section "Đàn anh đang sẵn nhiều sách kỳ này" (khử Cold Start).
 */
export async function listFeaturedBookSeniors(
  database: AppDatabase = db,
  options?: {
    viewerUserId?: string;
    limit?: number;
  }
): Promise<FeaturedBookSeniorCardData[]> {
  if (database === db) {
    await ensureDatabaseReady();
  }
  const safeLimit = Math.min(Math.max(options?.limit ?? 80, 10), 120);

  const conditions = [
    eq(listings.status, 'ACTIVE'),
    isNull(listings.deletedAt),
    isNull(users.deletedAt),
    eq(users.isBanned, false),
    isNotNull(listings.universityCode),
    isNotNull(listings.courseCode),
  ];

  if (options?.viewerUserId) {
    conditions.push(ne(listings.sellerId, options.viewerUserId));
  }

  const rows = await database
    .select({
      courseCode: listings.courseCode,
      universityCode: listings.universityCode,
      sellerId: users.id,
      sellerUsername: users.username,
      sellerFullName: users.fullName,
      sellerAvatarUrl: users.avatarUrl,
      sellerIsEduVerified: users.isEduVerified,
      sellerMannerTempCelsius: users.mannerTempCelsius,
      landmarkId: hanoiLandmarks.id,
      landmarkShortName: hanoiLandmarks.shortName,
      landmarkSafeSpotHint: hanoiLandmarks.safeSpotHint,
    })
    .from(listings)
    .innerJoin(users, eq(listings.sellerId, users.id))
    .innerJoin(hanoiLandmarks, eq(listings.landmarkId, hanoiLandmarks.id))
    .where(and(...conditions))
    .orderBy(desc(listings.createdAt))
    .limit(safeLimit);

  interface SeniorAcc {
    id: string;
    username: string;
    fullName: string;
    avatarUrl: string | null;
    isEduVerified: boolean;
    mannerTempCelsius: number;
    universityCode: HanoiUniversityCode;
    booksCount: number;
    courseCodes: Set<string>;
    landmarkFreq: Map<
      number,
      { count: number; shortName: string; safeSpotHint: string }
    >;
  }

  const accMap = new Map<string, SeniorAcc>();

  for (const row of rows) {
    const uni = normalizeUniversityCode(row.universityCode);
    if (!uni || !row.courseCode) continue;

    const key = `${uni}:${row.sellerId}`;
    let acc = accMap.get(key);
    if (!acc) {
      acc = {
        id: `real-${uni.toLowerCase()}-${row.sellerId}`,
        username: row.sellerUsername,
        fullName: row.sellerFullName,
        avatarUrl: row.sellerAvatarUrl,
        isEduVerified: row.sellerIsEduVerified,
        mannerTempCelsius: parseTempCelsius(row.sellerMannerTempCelsius),
        universityCode: uni,
        booksCount: 0,
        courseCodes: new Set<string>(),
        landmarkFreq: new Map(),
      };
      accMap.set(key, acc);
    }

    acc.booksCount += 1;
    acc.courseCodes.add(row.courseCode);

    const prevLm = acc.landmarkFreq.get(row.landmarkId);
    if (prevLm) {
      prevLm.count += 1;
    } else {
      acc.landmarkFreq.set(row.landmarkId, {
        count: 1,
        shortName: formatLandmarkCardShortName(row.landmarkShortName),
        safeSpotHint: row.landmarkSafeSpotHint,
      });
    }
  }

  const results: FeaturedBookSeniorCardData[] = [];
  for (const acc of accMap.values()) {
    const topLm = Array.from(acc.landmarkFreq.values()).sort(
      (a, b) => b.count - a.count
    )[0];
    if (!topLm) continue;

    results.push({
      id: acc.id,
      username: acc.username,
      fullName: acc.fullName,
      cohortLabel: `@${acc.username.toLowerCase()}`,
      avatarUrl: acc.avatarUrl,
      isEduVerified: acc.isEduVerified,
      mannerTempCelsius: acc.mannerTempCelsius,
      universityCode: acc.universityCode,
      universityShortName: getUniversityLabel(acc.universityCode),
      booksCount: acc.booksCount,
      highlightedCourseCodes: Array.from(acc.courseCodes).slice(0, 4),
      safeSpotShortName: topLm.shortName,
      safeSpotHint: topLm.safeSpotHint,
      profileHref: `/u/${acc.username.toLowerCase()}`,
      isCuratedSuggestion: false,
    });
  }

  results.sort((a, b) => {
    if (b.booksCount !== a.booksCount) return b.booksCount - a.booksCount;
    return b.mannerTempCelsius - a.mannerTempCelsius;
  });

  return results;
}
