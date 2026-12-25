import 'server-only';

import {
  and,
  asc,
  desc,
  eq,
  gte,
  isNull,
  lte,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
import { z } from 'zod';
import { ensureDatabaseReady } from '@/db/ensure-ready';
import { db, type AppDatabase } from '@/db';
import {
  categories,
  hanoiLandmarks,
  listings,
  users,
  type AcademicMeta,
  type ListingImageItem,
  type ListingLane,
} from '@/db/schema';
import { evaluateDynamicAgeTier } from '@/lib/age-guard';
import type { HanoiDistrict } from '@/lib/constants/hanoi';
import { hmacSha256Hex, timingSafeEqualStrings } from '@/lib/crypto';
import {
  escapeSqlLikeToken,
  stripVietnameseAccents,
} from '@/lib/search/normalize-vi';
import {
  expandHanoiSearchQuery,
  type HanoiSearchTokenGroup,
} from './hanoi-slang-dictionary';

export type SearchSortMode = 'newest' | 'price_asc' | 'price_desc' | 'nearest';

export interface SearchListingsFilter {
  query?: string;
  sellerId?: string;
  district?: HanoiDistrict;
  landmarkId?: number;
  originLandmarkId?: number | string;
  originLat?: number;
  originLng?: number;
  radiusKm?: number;
  categorySlug?: string;
  onlyGiveaway?: boolean;
  onlyEduVerified?: boolean;
  listingLane?: ListingLane;
  condition?: 'LIKE_NEW' | 'GOOD' | 'FAIR' | 'WELL_USED';
  sort?: SearchSortMode;
  minPriceVnd?: number;
  maxPriceVnd?: number;
  examTag?: string;
  cursor?: string; // HMAC-signed composite keyset cursor "<base64url>.<hmac32>"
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
  listingLane?: ListingLane;
  passGeneration?: number;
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
  sellerMannerTempCelsius?: number;
  distanceKm?: number | null;
}

export interface SearchListingsResult {
  items: ListingCardDto[];
  nextCursor: string | null;
  elapsedMs: number;
}

export interface SearchFacetCountsResult {
  districtCounts: Record<string, number>;
  totalAllDistricts: number;
  totalMatched: number;
}

const EARLY_ACCESS_WINDOW_MS = 15 * 60 * 1000;
const CURSOR_HMAC_CONTEXT = 'search_keyset_cursor_v51';
const EARTH_RADIUS_KM = 6371.0;
const MIN_RADIUS_KM = 0.5;
const MAX_RADIUS_KM = 25;

type CursorOrderShape =
  | 'newest_feed'
  | 'newest_query'
  | 'price_asc'
  | 'price_desc'
  | 'nearest';

const keysetCursorPayloadSchema = z.object({
  v: z.literal(1),
  shape: z.enum([
    'newest_feed',
    'newest_query',
    'price_asc',
    'price_desc',
    'nearest',
  ]),
  snapIso: z.string().min(10).max(40),
  boost: z.union([z.literal(0), z.literal(1)]),
  phrase: z.union([z.literal(0), z.literal(1)]),
  edu: z.union([z.literal(0), z.literal(1)]),
  priceVnd: z.number().int().min(0).max(100_000_000),
  distanceMeters: z.number().int().min(0).max(50_000_000).optional(),
  createdAtIso: z.string().min(10).max(40),
  id: z.string().uuid(),
});

export type SearchKeysetCursorPayload = z.infer<
  typeof keysetCursorPayloadSchema
>;

export function encodeSearchKeysetCursor(
  payload: SearchKeysetCursorPayload
): string {
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString(
    'base64url'
  );
  const sig = hmacSha256Hex(encoded, CURSOR_HMAC_CONTEXT).slice(0, 32);
  return `${encoded}.${sig}`;
}

export function decodeSearchKeysetCursor(
  rawCursor: string | undefined,
  expectedShape: CursorOrderShape
): SearchKeysetCursorPayload | null {
  if (!rawCursor) return null;
  const parts = rawCursor.trim().split('.');
  if (parts.length !== 2) {
    return null;
  }
  const [encoded, sig] = parts;
  if (!encoded || !sig || sig.length !== 32) {
    return null;
  }
  const expectedSig = hmacSha256Hex(encoded, CURSOR_HMAC_CONTEXT).slice(0, 32);
  if (!timingSafeEqualStrings(sig, expectedSig)) {
    return null;
  }

  try {
    const rawJson = JSON.parse(
      Buffer.from(encoded, 'base64url').toString('utf8')
    ) as unknown;
    const parsed = keysetCursorPayloadSchema.safeParse(rawJson);
    if (!parsed.success) {
      return null;
    }
    if (parsed.data.shape !== expectedShape) {
      return null;
    }
    if (
      parsed.data.shape === 'nearest' &&
      typeof parsed.data.distanceMeters !== 'number'
    ) {
      return null;
    }
    if (
      Number.isNaN(new Date(parsed.data.createdAtIso).getTime()) ||
      Number.isNaN(new Date(parsed.data.snapIso).getTime())
    ) {
      return null;
    }
    return parsed.data;
  } catch {
    return null;
  }
}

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

function computeBoundingBox(
  originLat: number,
  originLng: number,
  radiusKm: number
): { minLat: number; maxLat: number; minLng: number; maxLng: number } {
  // Dùng hệ số an toàn 110.574 km/độ vĩ để Bounding-Box không bao giờ cắt nhầm biên
  const latDelta = radiusKm / 110.574;
  const cosLat = Math.max(0.01, Math.cos((originLat * Math.PI) / 180));
  const lngDelta = radiusKm / (111.32 * cosLat);
  return {
    minLat: originLat - latDelta,
    maxLat: originLat + latDelta,
    minLng: originLng - lngDelta,
    maxLng: originLng + lngDelta,
  };
}

function buildHaversineKmSql(originLat: number, originLng: number): SQL<number> {
  return sql<number>`(
    2.0 * ${EARTH_RADIUS_KM} * ASIN(
      SQRT(
        LEAST(
          1.0,
          GREATEST(
            0.0,
            POWER(SIN(RADIANS(${hanoiLandmarks.lat} - ${originLat}) / 2.0), 2) +
            COS(RADIANS(${originLat})) * COS(RADIANS(${hanoiLandmarks.lat})) *
            POWER(SIN(RADIANS(${hanoiLandmarks.lng} - ${originLng}) / 2.0), 2)
          )
        )
      )
    )
  )`;
}

const SIMPLE_FTS_TOKEN_REGEX = /^[a-z0-9]{2,32}$/;

function buildTokenGroupCondition(group: HanoiSearchTokenGroup): SQL {
  const matchAllTokens = (tokens: readonly string[]): SQL => {
    // Kết hợp GIN tsvector prefix scan (`search_tsv @@ to_tsquery('simple', 'tok1:* & tok2:*')`)
    // với `pg_trgm` ILIKE fallback cho các từ viết dính / chuỗi con không nằm ở đầu từ
    const allCleanPrefixTokens =
      tokens.length > 0 && tokens.every((t) => SIMPLE_FTS_TOKEN_REGEX.test(t));
    const ilikeConds = tokens.map((token) => {
      const pattern = `%${escapeSqlLikeToken(token)}%`;
      return sql`${listings.searchText} ILIKE ${pattern}`;
    });
    const combinedIlike =
      ilikeConds.length === 1 ? ilikeConds[0]! : and(...ilikeConds)!;

    if (allCleanPrefixTokens) {
      const tsQueryLiteral = tokens.map((t) => `${t}:*`).join(' & ');
      return or(
        sql`"listings"."search_tsv" @@ to_tsquery('simple', ${tsQueryLiteral})`,
        combinedIlike
      )!;
    }

    return combinedIlike;
  };

  const branches: SQL[] = [matchAllTokens(group.originalTokens)];
  if (group.isExpanded) {
    branches.push(matchAllTokens(group.expandedTokens));
  }
  if (group.courseCode) {
    branches.push(eq(listings.courseCode, group.courseCode));
  }

  return branches.length === 1 ? branches[0]! : or(...branches)!;
}

async function resolveOriginCoordinates(
  filter: SearchListingsFilter,
  database: AppDatabase
): Promise<{ lat: number; lng: number } | null> {
  if (
    typeof filter.originLat === 'number' &&
    typeof filter.originLng === 'number' &&
    Number.isFinite(filter.originLat) &&
    Number.isFinite(filter.originLng) &&
    filter.originLat >= -90 &&
    filter.originLat <= 90 &&
    filter.originLng >= -180 &&
    filter.originLng <= 180
  ) {
    return { lat: filter.originLat, lng: filter.originLng };
  }

  const rawOrigin = filter.originLandmarkId;
  if (rawOrigin === undefined || rawOrigin === null || rawOrigin === '') {
    return null;
  }

  if (typeof rawOrigin === 'number' && Number.isInteger(rawOrigin) && rawOrigin > 0) {
    const rows = await database
      .select({ lat: hanoiLandmarks.lat, lng: hanoiLandmarks.lng })
      .from(hanoiLandmarks)
      .where(eq(hanoiLandmarks.id, rawOrigin))
      .limit(1);
    return rows[0] ?? null;
  }

  if (typeof rawOrigin === 'string') {
    const trimmed = rawOrigin.trim();
    if (!trimmed) return null;
    if (/^\d+$/.test(trimmed)) {
      const numericId = Number(trimmed);
      if (numericId > 0) {
        const rows = await database
          .select({ lat: hanoiLandmarks.lat, lng: hanoiLandmarks.lng })
          .from(hanoiLandmarks)
          .where(eq(hanoiLandmarks.id, numericId))
          .limit(1);
        return rows[0] ?? null;
      }
    }
    const rows = await database
      .select({ lat: hanoiLandmarks.lat, lng: hanoiLandmarks.lng })
      .from(hanoiLandmarks)
      .where(eq(hanoiLandmarks.slug, trimmed))
      .limit(1);
    return rows[0] ?? null;
  }

  return null;
}

function buildCompositeKeysetCondition(params: {
  cursor: SearchKeysetCursorPayload;
  boostRankExpr: SQL<number>;
  exactPhraseRankExpr: SQL<number>;
  eduVerifiedRankExpr: SQL<number>;
  distanceMetersExpr?: SQL<number>;
}): SQL {
  const {
    cursor,
    boostRankExpr,
    exactPhraseRankExpr,
    eduVerifiedRankExpr,
    distanceMetersExpr,
  } = params;
  const cCreated = sql`${cursor.createdAtIso}::timestamptz`;
  const cId = sql`${cursor.id}::uuid`;

  if (
    cursor.shape === 'nearest' &&
    distanceMetersExpr &&
    typeof cursor.distanceMeters === 'number'
  ) {
    return or(
      sql`${distanceMetersExpr} > ${cursor.distanceMeters}`,
      and(
        sql`${distanceMetersExpr} = ${cursor.distanceMeters}`,
        sql`${listings.id} > ${cId}`
      )
    )!;
  }

  const createdAndIdTail = or(
    sql`${listings.createdAt} < ${cCreated}`,
    and(sql`${listings.createdAt} = ${cCreated}`, sql`${listings.id} < ${cId}`)
  )!;

  if (cursor.shape === 'price_asc') {
    return or(
      sql`${listings.priceVnd} > ${cursor.priceVnd}`,
      and(eq(listings.priceVnd, cursor.priceVnd), createdAndIdTail)
    )!;
  }

  if (cursor.shape === 'price_desc') {
    return or(
      sql`${listings.priceVnd} < ${cursor.priceVnd}`,
      and(eq(listings.priceVnd, cursor.priceVnd), createdAndIdTail)
    )!;
  }

  const eduAndTail = or(
    sql`${eduVerifiedRankExpr} < ${cursor.edu}`,
    and(sql`${eduVerifiedRankExpr} = ${cursor.edu}`, createdAndIdTail)
  )!;

  if (cursor.shape === 'newest_feed') {
    return or(
      sql`${boostRankExpr} < ${cursor.boost}`,
      and(sql`${boostRankExpr} = ${cursor.boost}`, eduAndTail)
    )!;
  }

  // newest_query: (boost DESC, exactPhrase DESC, edu DESC, createdAt DESC, id DESC)
  const phraseAndTail = or(
    sql`${exactPhraseRankExpr} < ${cursor.phrase}`,
    and(sql`${exactPhraseRankExpr} = ${cursor.phrase}`, eduAndTail)
  )!;

  return or(
    sql`${boostRankExpr} < ${cursor.boost}`,
    and(sql`${boostRankExpr} = ${cursor.boost}`, phraseAndTail)
  )!;
}

function buildNonLocationSearchConditions(
  filter: SearchListingsFilter,
  tokenGroups: readonly HanoiSearchTokenGroup[]
): SQL[] {
  const conditions: SQL[] = [
    eq(listings.status, 'ACTIVE'),
    isNull(listings.deletedAt),
    isNull(users.deletedAt),
    eq(users.isBanned, false),
  ];

  if (filter.sellerId) {
    conditions.push(eq(listings.sellerId, filter.sellerId));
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
  if (filter.listingLane) {
    conditions.push(eq(listings.listingLane, filter.listingLane));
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

  if (tokenGroups.length > 0) {
    for (const group of tokenGroups) {
      conditions.push(buildTokenGroupCondition(group));
    }
  }

  return conditions;
}

function buildGeoRadiusConditions(
  originCoords: { lat: number; lng: number },
  effectiveRadiusKm: number,
  haversineKmExpr: SQL<number>
): SQL[] {
  // 1) Bounding-Box pre-filter tận dụng idx_landmarks_lat_lng
  const bbox = computeBoundingBox(
    originCoords.lat,
    originCoords.lng,
    effectiveRadiusKm
  );
  return [
    gte(hanoiLandmarks.lat, bbox.minLat),
    lte(hanoiLandmarks.lat, bbox.maxLat),
    gte(hanoiLandmarks.lng, bbox.minLng),
    lte(hanoiLandmarks.lng, bbox.maxLng),
    // 2) Haversine thuần SQL lọc chính xác ngay trong WHERE trước ORDER BY & LIMIT
    sql`${haversineKmExpr} <= ${effectiveRadiusKm}`,
  ];
}

/**
 * Faceted Counts cho Sidebar `Khu vực Hà Nội` và tổng số tin khớp bộ lọc trên `/search`:
 * - Áp dụng toàn bộ bộ lọc đang bật (`category`, `price`, `giveaway`, `condition`, `exam`, `edu`, `q`, `sellerId`),
 *   CHỈ loại trừ filter `district` (và `landmark/radius` khi tính phân bổ theo quận) để người dùng thấy đúng số tin ở từng quận.
 * - Trả kèm `totalMatched` khớp 100% với tập kết quả đang hiển thị.
 */
const FACET_CACHE_TTL_MS = 30_000;
const FACET_CACHE_MAX_ENTRIES = 256;
interface FacetCacheEntry {
  expiresAtMs: number;
  value: SearchFacetCountsResult;
}
let facetCacheByDb = new WeakMap<AppDatabase, Map<string, FacetCacheEntry>>();

export function clearSearchFacetCacheForTesting(): void {
  facetCacheByDb = new WeakMap<AppDatabase, Map<string, FacetCacheEntry>>();
}

export async function getSearchFacetCounts(
  filter: SearchListingsFilter,
  database: AppDatabase = db
): Promise<SearchFacetCountsResult> {
  if (database === db) {
    await ensureDatabaseReady();
  }

  let dbCache = facetCacheByDb.get(database);
  if (!dbCache) {
    dbCache = new Map<string, FacetCacheEntry>();
    facetCacheByDb.set(database, dbCache);
  }
  const facetKey = JSON.stringify({
    q: filter.query ?? '',
    s: filter.sellerId ?? '',
    d: filter.district ?? '',
    lm: filter.landmarkId ?? '',
    oLm: filter.originLandmarkId ?? '',
    oLat: filter.originLat ?? '',
    oLng: filter.originLng ?? '',
    rad: filter.radiusKm ?? '',
    cat: filter.categorySlug ?? '',
    gw: Boolean(filter.onlyGiveaway),
    edu: Boolean(filter.onlyEduVerified),
    lane: filter.listingLane ?? '',
    cond: filter.condition ?? '',
    min: filter.minPriceVnd ?? '',
    max: filter.maxPriceVnd ?? '',
    ex: filter.examTag ?? '',
  });
  const nowMs = Date.now();
  const cachedFacet = dbCache.get(facetKey);
  if (cachedFacet && cachedFacet.expiresAtMs > nowMs) {
    return cachedFacet.value;
  }

  const expandedQuery = filter.query
    ? expandHanoiSearchQuery(filter.query)
    : null;
  const tokenGroups = expandedQuery?.tokenGroups ?? [];
  const baseConditions = buildNonLocationSearchConditions(filter, tokenGroups);

  const originCoords = await resolveOriginCoordinates(filter, database);
  const effectiveRadiusKm =
    originCoords &&
    typeof filter.radiusKm === 'number' &&
    Number.isFinite(filter.radiusKm)
      ? Math.min(MAX_RADIUS_KM, Math.max(MIN_RADIUS_KM, filter.radiusKm))
      : null;

  const haversineKmExpr = originCoords
    ? buildHaversineKmSql(originCoords.lat, originCoords.lng)
    : null;

  const hasGeoConstraint =
    Boolean(filter.landmarkId) ||
    Boolean(originCoords && effectiveRadiusKm !== null && haversineKmExpr);

  const districtRowsPromise = database
    .select({
      district: listings.hanoiDistrict,
      count: sql<number>`count(*)::int`,
    })
    .from(listings)
    .innerJoin(users, eq(listings.sellerId, users.id))
    .innerJoin(categories, eq(listings.categoryId, categories.id))
    .where(and(...baseConditions))
    .groupBy(listings.hanoiDistrict);

  const matchedCountPromise = hasGeoConstraint
    ? (() => {
        const matchedConditions: SQL[] = [...baseConditions];
        if (filter.district) {
          matchedConditions.push(eq(listings.hanoiDistrict, filter.district));
        }
        if (filter.landmarkId) {
          matchedConditions.push(eq(listings.landmarkId, filter.landmarkId));
        }
        if (originCoords && effectiveRadiusKm !== null && haversineKmExpr) {
          matchedConditions.push(
            ...buildGeoRadiusConditions(
              originCoords,
              effectiveRadiusKm,
              haversineKmExpr
            )
          );
        }
        return database
          .select({ count: sql<number>`count(*)::int` })
          .from(listings)
          .innerJoin(users, eq(listings.sellerId, users.id))
          .innerJoin(categories, eq(listings.categoryId, categories.id))
          .innerJoin(hanoiLandmarks, eq(listings.landmarkId, hanoiLandmarks.id))
          .where(and(...matchedConditions));
      })()
    : null;

  const [districtRows, matchedRows] = await Promise.all([
    districtRowsPromise,
    matchedCountPromise,
  ]);

  const districtCounts: Record<string, number> = {};
  let totalAllDistricts = 0;
  for (const row of districtRows) {
    const qty = Number(row.count ?? 0);
    districtCounts[row.district] = qty;
    totalAllDistricts += qty;
  }

  const totalMatched = matchedRows
    ? Number(matchedRows[0]?.count ?? 0)
    : filter.district
      ? (districtCounts[filter.district] ?? 0)
      : totalAllDistricts;

  const facetResult: SearchFacetCountsResult = {
    districtCounts,
    totalAllDistricts,
    totalMatched,
  };
  if (dbCache.size >= FACET_CACHE_MAX_ENTRIES) {
    const firstKey = dbCache.keys().next().value;
    if (firstKey !== undefined) {
      dbCache.delete(firstKey);
    }
  }
  dbCache.set(facetKey, {
    expiresAtMs: nowMs + FACET_CACHE_TTL_MS,
    value: facetResult,
  });

  return facetResult;
}

/**
 * Full-Text & Hyperlocal Search Service (CamPass v5.1):
 * - PostgreSQL unaccent + pg_trgm + GIN Index (`idx_listings_search_trgm`)
 * - Composite Tuple Keyset Cursor ký HMAC-SHA256 khớp 100% với mọi chế độ `ORDER BY` (0 sót bài, 0 lặp trang)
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
  const expandedQuery = filter.query
    ? expandHanoiSearchQuery(filter.query)
    : null;
  const normalizedQuery = expandedQuery?.normalized ?? '';
  const tokenGroups = expandedQuery?.tokenGroups ?? [];

  const originCoords = await resolveOriginCoordinates(filter, database);
  const effectiveRadiusKm =
    originCoords &&
    typeof filter.radiusKm === 'number' &&
    Number.isFinite(filter.radiusKm)
      ? Math.min(MAX_RADIUS_KM, Math.max(MIN_RADIUS_KM, filter.radiusKm))
      : null;

  const haversineKmExpr = originCoords
    ? buildHaversineKmSql(originCoords.lat, originCoords.lng)
    : null;
  const distanceMetersExpr = haversineKmExpr
    ? sql<number>`ROUND((${haversineKmExpr} * 1000.0)::numeric)::int`
    : null;

  const orderShape: CursorOrderShape =
    filter.sort === 'nearest' && distanceMetersExpr
      ? 'nearest'
      : filter.sort === 'price_asc'
        ? 'price_asc'
        : filter.sort === 'price_desc'
          ? 'price_desc'
          : tokenGroups.length > 0
            ? 'newest_query'
            : 'newest_feed';

  const decodedCursor = decodeSearchKeysetCursor(filter.cursor, orderShape);
  const snapshotNowIso = decodedCursor?.snapIso ?? new Date().toISOString();

  const boostRankExpr = sql<number>`CASE WHEN ${listings.boostedUntil} IS NOT NULL AND ${listings.boostedUntil} > ${snapshotNowIso}::timestamptz THEN 1 ELSE 0 END`;
  const eduVerifiedRankExpr = sql<number>`CASE WHEN ${users.isEduVerified} = true THEN 1 ELSE 0 END`;
  const rawAsciiPhrase = filter.query
    ? stripVietnameseAccents(filter.query)
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, ' ')
        .trim()
    : '';
  const exactExpandedPattern = `%${escapeSqlLikeToken(normalizedQuery)}%`;
  const exactRawPattern = `%${escapeSqlLikeToken(rawAsciiPhrase)}%`;
  const exactPhraseRankExpr =
    tokenGroups.length > 0
      ? rawAsciiPhrase && rawAsciiPhrase !== normalizedQuery
        ? sql<number>`CASE WHEN ${listings.searchText} ILIKE ${exactExpandedPattern} OR ${listings.searchText} ILIKE ${exactRawPattern} THEN 1 ELSE 0 END`
        : sql<number>`CASE WHEN ${listings.searchText} ILIKE ${exactExpandedPattern} THEN 1 ELSE 0 END`
      : sql<number>`0`;

  const conditions: SQL[] = buildNonLocationSearchConditions(
    filter,
    tokenGroups
  );

  if (filter.district) {
    conditions.push(eq(listings.hanoiDistrict, filter.district));
  }
  if (filter.landmarkId) {
    conditions.push(eq(listings.landmarkId, filter.landmarkId));
  }
  if (originCoords && effectiveRadiusKm !== null && haversineKmExpr) {
    conditions.push(
      ...buildGeoRadiusConditions(
        originCoords,
        effectiveRadiusKm,
        haversineKmExpr
      )
    );
  }

  if (decodedCursor) {
    conditions.push(
      buildCompositeKeysetCondition({
        cursor: decodedCursor,
        boostRankExpr,
        exactPhraseRankExpr,
        eduVerifiedRankExpr,
        distanceMetersExpr: distanceMetersExpr ?? undefined,
      })
    );
  }

  const orderClauses =
    orderShape === 'nearest' && distanceMetersExpr
      ? [asc(distanceMetersExpr), asc(listings.id)]
      : orderShape === 'price_asc'
        ? [asc(listings.priceVnd), desc(listings.createdAt), desc(listings.id)]
        : orderShape === 'price_desc'
          ? [
              desc(listings.priceVnd),
              desc(listings.createdAt),
              desc(listings.id),
            ]
          : orderShape === 'newest_query'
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

  const selectDistanceMetersExpr =
    distanceMetersExpr ?? sql<number | null>`NULL::int`;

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
      listingLane: listings.listingLane,
      passGeneration: listings.passGeneration,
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
      sellerMannerTempCelsius: users.mannerTempCelsius,
      cursorBoostRank: boostRankExpr,
      cursorPhraseRank: exactPhraseRankExpr,
      cursorEduRank: eduVerifiedRankExpr,
      distanceMeters: selectDistanceMetersExpr,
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

    const {
      cursorBoostRank: _b,
      cursorPhraseRank: _p,
      cursorEduRank: _e,
      distanceMeters: rawDistanceMeters,
      sellerMannerTempCelsius: rawMannerTemp,
      ...publicFields
    } = r;
    void _b;
    void _p;
    void _e;
    const parsedTemp = Number(rawMannerTemp);
    const parsedDistMeters =
      rawDistanceMeters !== null && rawDistanceMeters !== undefined
        ? Number(rawDistanceMeters)
        : null;
    const distanceKm =
      parsedDistMeters !== null && Number.isFinite(parsedDistMeters)
        ? Number((parsedDistMeters / 1000).toFixed(2))
        : null;

    return {
      ...publicFields,
      sellerMannerTempCelsius: Number.isFinite(parsedTemp) ? parsedTemp : 36.5,
      distanceKm,
      isBoosted: Boolean(r.boostedUntil && r.boostedUntil.getTime() > nowMs),
      earlyAccessEndsAt: unlockDate ? unlockDate.toISOString() : null,
      earlyAccessUnlockTimeVi: unlockDate
        ? VN_TIME_HM_FORMATTER.format(unlockDate)
        : null,
      postedRelativeLabel: formatRelativeFromServerNow(r.createdAt, nowMs),
    };
  });

  const lastRow = slice[slice.length - 1];
  const lastDistanceMeters =
    lastRow &&
    lastRow.distanceMeters !== null &&
    lastRow.distanceMeters !== undefined
      ? Number(lastRow.distanceMeters)
      : undefined;

  const nextCursor =
    hasMore && lastRow
      ? encodeSearchKeysetCursor({
          v: 1,
          shape: orderShape,
          snapIso: snapshotNowIso,
          boost: Number(lastRow.cursorBoostRank) === 1 ? 1 : 0,
          phrase: Number(lastRow.cursorPhraseRank) === 1 ? 1 : 0,
          edu: Number(lastRow.cursorEduRank) === 1 ? 1 : 0,
          priceVnd: lastRow.priceVnd,
          distanceMeters:
            orderShape === 'nearest' && typeof lastDistanceMeters === 'number'
              ? lastDistanceMeters
              : undefined,
          createdAtIso: lastRow.createdAt.toISOString(),
          id: lastRow.id,
        })
      : null;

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
      flashDropStartsAt: listings.flashDropStartsAt,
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
  if (!row) return null;
  const { sellerDateOfBirth, ...safeRow } = row;
  const parsedMannerTemp = Number(safeRow.sellerMannerTempCelsius);
  return {
    ...safeRow,
    sellerIsMinor1617:
      evaluateDynamicAgeTier(sellerDateOfBirth) === 'MINOR_16_17',
    sellerMannerTempCelsius: Number.isFinite(parsedMannerTemp)
      ? parsedMannerTemp
      : 36.5,
  };
}
