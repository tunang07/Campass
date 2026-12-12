import { and, asc, desc, eq, gte, isNull, lte, or, sql, type SQL } from 'drizzle-orm';
import { ensureDatabaseReady } from '@/db/ensure-ready';
import { db, type AppDatabase } from '@/db';
import {
  categories,
  hanoiLandmarks,
  listings,
  users,
  type AcademicMeta,
  type ListingImageItem,
} from '@/db/schema';
import type { HanoiDistrict } from '@/lib/constants/hanoi';
import {
  escapeSqlLikeToken,
  normalizeVietnameseSearch,
  tokenizeVietnameseSearchQuery,
} from '@/lib/search/normalize-vi';

export interface SearchListingsFilter {
  query?: string;
  sellerId?: string;
  district?: HanoiDistrict;
  landmarkId?: number;
  categorySlug?: string;
  onlyGiveaway?: boolean;
  onlyEduVerified?: boolean;
  condition?: 'LIKE_NEW' | 'GOOD' | 'FAIR' | 'WELL_USED';
  sort?: 'newest' | 'price_asc' | 'price_desc';
  minPriceVnd?: number;
  maxPriceVnd?: number;
  examTag?: string;
  cursor?: string; // encoded "<isoTimestamp>|<uuid>"
  limit?: number;
}

export interface ListingCardDto {
  id: string;
  slug: string;
  sellerId: string;
  bundleId: string | null;
  title: string;
  description: string;
  priceVnd: number;
  originalPriceVnd: number | null;
  isGiveaway: boolean;
  isNegotiable: boolean;
  condition: 'LIKE_NEW' | 'GOOD' | 'FAIR' | 'WELL_USED';
  status: string;
  hanoiDistrict: HanoiDistrict;
  academicMeta: AcademicMeta | null;
  meetupNote: string | null;
  images: ListingImageItem[];
  isBoosted: boolean;
  boostedUntil: Date | null;
  createdAt: Date;
  earlyAccessEndsAt?: string | null;
  earlyAccessUnlockTimeVi?: string | null;
  postedRelativeLabel?: string;
  categoryName: string;
  categorySlug: string;
  requiresAdult18Plus: boolean;
  landmarkId: number;
  landmarkName: string;
  landmarkShortName: string;
  landmarkSafeHint: string;
  landmarkIsMinorSafe: boolean;
  sellerUsername: string;
  sellerFullName: string;
  sellerIsEduVerified: boolean;
  sellerTrustScore: number;
}

export interface SearchListingsResult {
  items: ListingCardDto[];
  nextCursor: string | null;
  elapsedMs: number;
}

const EARLY_ACCESS_WINDOW_MS = 15 * 60 * 1000;

const VN_SHORT_DATE_FORMATTER = new Intl.DateTimeFormat('vi-VN', {
  day: '2-digit',
  month: '2-digit',
  timeZone: 'Asia/Ho_Chi_Minh',
});

const VN_TIME_HM_FORMATTER = new Intl.DateTimeFormat('vi-VN', {
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
  timeZone: 'Asia/Ho_Chi_Minh',
});

function formatRelativeFromServerNow(createdAt: Date, nowMs: number): string {
  const diffSec = Math.max(0, Math.floor((nowMs - createdAt.getTime()) / 1000));
  if (diffSec < 60) return 'Vừa đăng';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}p trước`;
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return `${diffHours}g trước`;
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays < 30) return `${diffDays} ngày trước`;
  return VN_SHORT_DATE_FORMATTER.format(createdAt);
}

function parseCursor(cursor?: string): { createdAt: Date; id: string } | null {
  if (!cursor) return null;
  const [iso, id] = cursor.split('|');
  if (!iso || !id) return null;
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return null;
  return { createdAt: dt, id };
}

/**
 * Component [7] Full-Text Search Service:
 * Sử dụng PostgreSQL unaccent + pg_trgm + GIN Index (idx_listings_search_trgm) cho tốc độ < 4ms.
 * Có thể thay Adapter sang Meilisearch / Typesense khi vượt 50.000+ tin đăng.
 */
export async function searchListings(
  filter: SearchListingsFilter,
  database: AppDatabase = db
): Promise<SearchListingsResult> {
  const startedAt = performance.now();
  if (database === db) {
    await ensureDatabaseReady();
  }

  const pageSize = Math.min(Math.max(filter.limit ?? 12, 1), 80);
  const normalizedQuery = filter.query
    ? normalizeVietnameseSearch(filter.query)
    : '';
  const queryTokens = filter.query
    ? tokenizeVietnameseSearchQuery(filter.query)
    : [];

  const conditions: SQL[] = [
    eq(listings.status, 'ACTIVE'),
    isNull(listings.deletedAt),
    isNull(users.deletedAt),
    eq(users.isBanned, false),
  ];

  if (filter.sellerId) {
    conditions.push(eq(listings.sellerId, filter.sellerId));
  }
  if (filter.district) {
    conditions.push(eq(listings.hanoiDistrict, filter.district));
  }
  if (filter.landmarkId) {
    conditions.push(eq(listings.landmarkId, filter.landmarkId));
  }
  if (filter.categorySlug) {
    conditions.push(eq(categories.slug, filter.categorySlug));
  }
  if (filter.onlyGiveaway) {
    conditions.push(eq(listings.isGiveaway, true));
  }
  if (filter.onlyEduVerified) {
    conditions.push(eq(users.isEduVerified, true));
  }
  if (filter.condition) {
    conditions.push(eq(listings.condition, filter.condition));
  }
  if (typeof filter.minPriceVnd === 'number' && filter.minPriceVnd >= 0) {
    conditions.push(gte(listings.priceVnd, filter.minPriceVnd));
  }
  if (typeof filter.maxPriceVnd === 'number' && filter.maxPriceVnd >= 0) {
    conditions.push(lte(listings.priceVnd, filter.maxPriceVnd));
  }
  if (filter.examTag) {
    conditions.push(
      sql`${listings.academicMeta} ->> 'examTag' = ${filter.examTag}`
    );
  }

  if (queryTokens.length > 0) {
    // Khớp AND toàn bộ token đã chuẩn hóa không dấu + mở rộng alias cụm trường:
    // Chạy đồng nhất 100% trên cả PGlite local và PostgreSQL 16 (tự động tận dụng GIN pg_trgm trên Postgres).
    for (const token of queryTokens) {
      const pattern = `%${escapeSqlLikeToken(token)}%`;
      conditions.push(sql`${listings.searchText} ILIKE ${pattern}`);
    }
  }

  const parsedCursor = parseCursor(filter.cursor);
  if (parsedCursor && (!filter.sort || filter.sort === 'newest')) {
    const cursorCond = or(
      sql`${listings.createdAt} < ${parsedCursor.createdAt.toISOString()}::timestamptz`,
      and(
        sql`${listings.createdAt} = ${parsedCursor.createdAt.toISOString()}::timestamptz`,
        sql`${listings.id} < ${parsedCursor.id}::uuid`
      )
    );
    if (cursorCond) {
      conditions.push(cursorCond);
    }
  }

  const nowIso = new Date().toISOString();
  const boostRankExpr = sql<number>`CASE WHEN ${listings.boostedUntil} IS NOT NULL AND ${listings.boostedUntil} > ${nowIso}::timestamptz THEN 1 ELSE 0 END`;
  // Huy hiệu Sinh viên .edu.vn tự nguyện được ưu tiên hiển thị tự nhiên trên trang tìm kiếm
  const eduVerifiedRankExpr = sql<number>`CASE WHEN ${users.isEduVerified} = true THEN 1 ELSE 0 END`;
  const exactPhrasePattern = `%${escapeSqlLikeToken(normalizedQuery)}%`;
  const exactPhraseRankExpr = sql<number>`CASE WHEN ${listings.searchText} ILIKE ${exactPhrasePattern} THEN 1 ELSE 0 END`;

  const orderClauses =
    filter.sort === 'price_asc'
      ? [asc(listings.priceVnd), desc(listings.createdAt), desc(listings.id)]
      : filter.sort === 'price_desc'
        ? [desc(listings.priceVnd), desc(listings.createdAt), desc(listings.id)]
        : queryTokens.length > 0
          ? [
              desc(boostRankExpr),
              desc(exactPhraseRankExpr),
              desc(eduVerifiedRankExpr),
              desc(listings.createdAt),
              desc(listings.id),
            ]
          : [
              desc(boostRankExpr),
              desc(eduVerifiedRankExpr),
              desc(listings.createdAt),
              desc(listings.id),
            ];

  const rows = await database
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
      isNegotiable: listings.isNegotiable,
      condition: listings.condition,
      status: listings.status,
      hanoiDistrict: listings.hanoiDistrict,
      academicMeta: listings.academicMeta,
      meetupNote: listings.meetupNote,
      images: listings.images,
      boostedUntil: listings.boostedUntil,
      createdAt: listings.createdAt,
      categoryName: categories.name,
      categorySlug: categories.slug,
      requiresAdult18Plus: categories.requiresAdult18Plus,
      landmarkId: hanoiLandmarks.id,
      landmarkName: hanoiLandmarks.name,
      landmarkShortName: hanoiLandmarks.shortName,
      landmarkSafeHint: hanoiLandmarks.safeSpotHint,
      landmarkIsMinorSafe: hanoiLandmarks.isMinorSafeSpot,
      sellerUsername: users.username,
      sellerFullName: users.fullName,
      sellerIsEduVerified: users.isEduVerified,
      sellerTrustScore: users.trustScore,
    })
    .from(listings)
    .innerJoin(users, eq(listings.sellerId, users.id))
    .innerJoin(categories, eq(listings.categoryId, categories.id))
    .innerJoin(hanoiLandmarks, eq(listings.landmarkId, hanoiLandmarks.id))
    .where(and(...conditions))
    .orderBy(...orderClauses)
    .limit(pageSize + 1);

  const hasMore = rows.length > pageSize;
  const slice = hasMore ? rows.slice(0, pageSize) : rows;
  const nowMs = Date.now();

  const items: ListingCardDto[] = slice.map((r) => {
    const unlockMs = r.createdAt.getTime() + EARLY_ACCESS_WINDOW_MS;
    const isInEarlyAccess =
      r.isGiveaway && r.status === 'ACTIVE' && unlockMs > nowMs;
    const unlockDate = isInEarlyAccess ? new Date(unlockMs) : null;

    return {
      ...r,
      isBoosted: Boolean(r.boostedUntil && r.boostedUntil.getTime() > nowMs),
      earlyAccessEndsAt: unlockDate ? unlockDate.toISOString() : null,
      earlyAccessUnlockTimeVi: unlockDate
        ? VN_TIME_HM_FORMATTER.format(unlockDate)
        : null,
      postedRelativeLabel: formatRelativeFromServerNow(r.createdAt, nowMs),
    };
  });

  const last = items[items.length - 1];
  const nextCursor =
    hasMore && last ? `${last.createdAt.toISOString()}|${last.id}` : null;

  return {
    items,
    nextCursor,
    elapsedMs: Number((performance.now() - startedAt).toFixed(2)),
  };
}

export async function getListingDetailBySlug(
  slug: string,
  database: AppDatabase = db
) {
  if (database === db) {
    await ensureDatabaseReady();
  }

  const rows = await database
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
      isNegotiable: listings.isNegotiable,
      condition: listings.condition,
      status: listings.status,
      hanoiDistrict: listings.hanoiDistrict,
      academicMeta: listings.academicMeta,
      meetupNote: listings.meetupNote,
      images: listings.images,
      viewsCount: listings.viewsCount,
      favoritesCount: listings.favoritesCount,
      boostedUntil: listings.boostedUntil,
      createdAt: listings.createdAt,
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
        isNull(users.deletedAt)
      )
    )
    .limit(1);

  return rows[0] ?? null;
}
