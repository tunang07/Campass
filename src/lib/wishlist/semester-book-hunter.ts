import 'server-only';

import { and, eq, isNull, or, sql, type SQL } from 'drizzle-orm';
import { db, type AppDatabase } from '@/db';
import { hanoiLandmarks, listings, users } from '@/db/schema';
import type { HanoiDistrict } from '@/lib/constants/hanoi';
import {
  escapeSqlLikeToken,
  normalizeVietnameseSearch,
  tokenizeVietnameseSearchQuery,
} from '@/lib/search/normalize-vi';

export const MAX_HUNT_TERMS = 20;
const MAX_TERM_LENGTH = 80;
const MAX_CANDIDATE_ROWS = 400;

export interface HuntTerm {
  /** Nguyên văn người dùng nhập (đã trim) */
  label: string;
  /** Token đã chuẩn hóa không dấu để khớp AND vào `search_text` */
  tokens: string[];
}

export interface HuntCandidateRow {
  id: string;
  slug: string;
  title: string;
  searchText: string;
  priceVnd: number;
  isGiveaway: boolean;
  imageUrl: string | null;
  sellerId: string;
  sellerUsername: string;
  sellerFullName: string;
  sellerIsEduVerified: boolean;
  sellerTrustScore: number;
  landmarkShortName: string;
  hanoiDistrict: HanoiDistrict;
}

export interface HuntMatchedItem {
  listingId: string;
  slug: string;
  title: string;
  priceVnd: number;
  isGiveaway: boolean;
  imageUrl: string | null;
  matchedTerms: string[];
}

export interface HuntSellerGroup {
  sellerId: string;
  sellerUsername: string;
  sellerFullName: string;
  sellerIsEduVerified: boolean;
  sellerTrustScore: number;
  landmarkShortName: string;
  hanoiDistrict: HanoiDistrict;
  /** Các cụm từ khóa (môn / giáo trình) mà người bán này có ít nhất 1 tin ACTIVE khớp */
  matchedTerms: string[];
  matchedCount: number;
  totalTerms: number;
  items: HuntMatchedItem[];
  /** Tổng giá tham khảo nếu chọn món rẻ nhất cho từng môn khớp */
  bestBundleReferencePriceVnd: number;
  primaryListingId: string;
  inquiryDraft: string;
}

export interface SemesterHuntResult {
  terms: string[];
  groups: HuntSellerGroup[];
  /** Môn / sách chưa có ai đang pass */
  unmatchedTerms: string[];
}

/**
 * Tách danh sách mã học phần / tên giáo trình từ ô nhập (dòng mới, dấu phẩy, chấm phẩy, `|`).
 * Khử trùng lặp theo dạng đã chuẩn hóa không dấu, giới hạn tối đa 20 mục.
 */
export function parseSemesterHuntTerms(rawInput: string): HuntTerm[] {
  const pieces = rawInput
    .split(/[\n\r,;|]+/)
    .map((piece) => piece.trim().replace(/\s+/g, ' '))
    .filter((piece) => piece.length >= 2 && piece.length <= MAX_TERM_LENGTH);

  const seen = new Set<string>();
  const terms: HuntTerm[] = [];

  for (const piece of pieces) {
    const normalized = normalizeVietnameseSearch(piece);
    if (!normalized || seen.has(normalized)) {
      continue;
    }
    const tokens = tokenizeVietnameseSearchQuery(piece);
    if (tokens.length === 0) {
      continue;
    }
    seen.add(normalized);
    terms.push({ label: piece, tokens });
    if (terms.length >= MAX_HUNT_TERMS) {
      break;
    }
  }

  return terms;
}

function rowMatchesTerm(searchText: string, term: HuntTerm): boolean {
  return term.tokens.every((token) => searchText.includes(token));
}

/**
 * Gom kết quả theo người bán: ưu tiên người bán khớp NHIỀU môn / giáo trình khác nhau nhất,
 * rồi tới tổng giá tham khảo thấp nhất, rồi điểm tin cậy cao nhất.
 */
export function groupHuntResultsBySeller(
  terms: HuntTerm[],
  rows: HuntCandidateRow[]
): SemesterHuntResult {
  const bySeller = new Map<
    string,
    { head: HuntCandidateRow; items: Map<string, HuntMatchedItem> }
  >();
  const coveredTerms = new Set<string>();

  for (const row of rows) {
    const matched = terms.filter((term) => rowMatchesTerm(row.searchText, term));
    if (matched.length === 0) {
      continue;
    }
    for (const term of matched) {
      coveredTerms.add(term.label);
    }

    const bucket = bySeller.get(row.sellerId) ?? {
      head: row,
      items: new Map<string, HuntMatchedItem>(),
    };
    bucket.items.set(row.id, {
      listingId: row.id,
      slug: row.slug,
      title: row.title,
      priceVnd: row.priceVnd,
      isGiveaway: row.isGiveaway,
      imageUrl: row.imageUrl,
      matchedTerms: matched.map((term) => term.label),
    });
    bySeller.set(row.sellerId, bucket);
  }

  const groups: HuntSellerGroup[] = [];

  for (const [sellerId, bucket] of bySeller.entries()) {
    const items = Array.from(bucket.items.values()).sort(
      (a, b) => b.matchedTerms.length - a.matchedTerms.length
    );
    const matchedTermLabels = terms
      .map((term) => term.label)
      .filter((label) => items.some((item) => item.matchedTerms.includes(label)));

    let bestBundleReferencePriceVnd = 0;
    const pickedListingIds = new Set<string>();
    for (const label of matchedTermLabels) {
      const candidates = items
        .filter((item) => item.matchedTerms.includes(label))
        .sort((a, b) => a.priceVnd - b.priceVnd);
      const cheapest = candidates[0];
      if (cheapest && !pickedListingIds.has(cheapest.listingId)) {
        pickedListingIds.add(cheapest.listingId);
        bestBundleReferencePriceVnd += cheapest.isGiveaway
          ? 0
          : Math.max(0, cheapest.priceVnd);
      }
    }

    const draftTitles = items
      .slice(0, 5)
      .map((item) => `"${item.title.slice(0, 45)}"`)
      .join(', ');
    const draftSuffix = items.length > 5 ? ` và ${items.length - 5} món khác` : '';
    const inquiryDraft =
      matchedTermLabels.length > 1
        ? `Chào ${bucket.head.sellerFullName}, mình đang cần mua gom ${matchedTermLabels.length} môn/giáo trình của kỳ này (${draftTitles}${draftSuffix}). Mình hẹn xem chung 1 lượt tại ${bucket.head.landmarkShortName} được không?`
        : `Chào ${bucket.head.sellerFullName}, ${draftTitles} còn không bạn?`;

    groups.push({
      sellerId,
      sellerUsername: bucket.head.sellerUsername,
      sellerFullName: bucket.head.sellerFullName,
      sellerIsEduVerified: bucket.head.sellerIsEduVerified,
      sellerTrustScore: bucket.head.sellerTrustScore,
      landmarkShortName: bucket.head.landmarkShortName,
      hanoiDistrict: bucket.head.hanoiDistrict,
      matchedTerms: matchedTermLabels,
      matchedCount: matchedTermLabels.length,
      totalTerms: terms.length,
      items,
      bestBundleReferencePriceVnd,
      primaryListingId: items[0]!.listingId,
      inquiryDraft,
    });
  }

  groups.sort((a, b) => {
    if (b.matchedCount !== a.matchedCount) {
      return b.matchedCount - a.matchedCount;
    }
    if (a.bestBundleReferencePriceVnd !== b.bestBundleReferencePriceVnd) {
      return a.bestBundleReferencePriceVnd - b.bestBundleReferencePriceVnd;
    }
    return b.sellerTrustScore - a.sellerTrustScore;
  });

  return {
    terms: terms.map((term) => term.label),
    groups,
    unmatchedTerms: terms
      .map((term) => term.label)
      .filter((label) => !coveredTerms.has(label)),
  };
}

function buildTermCondition(term: HuntTerm): SQL | undefined {
  const parts = term.tokens.map(
    (token) => sql`${listings.searchText} ILIKE ${`%${escapeSqlLikeToken(token)}%`}`
  );
  return and(...parts);
}

/**
 * Tìm các tin ACTIVE khớp danh sách môn / giáo trình rồi gom theo người bán.
 * - Loại người bán bị khóa / đã xóa, tin đã gỡ mềm
 * - Loại tin của chính người đang săn (`excludeSellerId`)
 */
export async function huntSemesterTextbooks(params: {
  rawInput: string;
  excludeSellerId?: string;
  database?: AppDatabase;
}): Promise<SemesterHuntResult> {
  const database = params.database ?? db;
  const terms = parseSemesterHuntTerms(params.rawInput);
  if (terms.length === 0) {
    return { terms: [], groups: [], unmatchedTerms: [] };
  }

  const termConditions = terms
    .map(buildTermCondition)
    .filter((cond): cond is SQL => cond !== undefined);

  const conditions: SQL[] = [
    eq(listings.status, 'ACTIVE'),
    isNull(listings.deletedAt),
    isNull(users.deletedAt),
    eq(users.isBanned, false),
  ];
  const termOr = or(...termConditions);
  if (termOr) {
    conditions.push(termOr);
  }
  if (params.excludeSellerId) {
    conditions.push(sql`${listings.sellerId} <> ${params.excludeSellerId}`);
  }

  const rows = await database
    .select({
      id: listings.id,
      slug: listings.slug,
      title: listings.title,
      searchText: listings.searchText,
      priceVnd: listings.priceVnd,
      isGiveaway: listings.isGiveaway,
      images: listings.images,
      sellerId: listings.sellerId,
      sellerUsername: users.username,
      sellerFullName: users.fullName,
      sellerIsEduVerified: users.isEduVerified,
      sellerTrustScore: users.trustScore,
      landmarkShortName: hanoiLandmarks.shortName,
      hanoiDistrict: listings.hanoiDistrict,
    })
    .from(listings)
    .innerJoin(users, eq(listings.sellerId, users.id))
    .innerJoin(hanoiLandmarks, eq(listings.landmarkId, hanoiLandmarks.id))
    .where(and(...conditions))
    .limit(MAX_CANDIDATE_ROWS);

  return groupHuntResultsBySeller(
    terms,
    rows.map((row) => ({
      id: row.id,
      slug: row.slug,
      title: row.title,
      searchText: row.searchText,
      priceVnd: row.priceVnd,
      isGiveaway: row.isGiveaway,
      imageUrl: row.images[0]?.url ?? null,
      sellerId: row.sellerId,
      sellerUsername: row.sellerUsername,
      sellerFullName: row.sellerFullName,
      sellerIsEduVerified: row.sellerIsEduVerified,
      sellerTrustScore: row.sellerTrustScore,
      landmarkShortName: row.landmarkShortName,
      hanoiDistrict: row.hanoiDistrict,
    }))
  );
}
