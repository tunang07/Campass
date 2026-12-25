import 'server-only';

import { and, asc, eq, gt, gte, isNull, lt, ne, or, sql } from 'drizzle-orm';
import { db, type AppDatabase } from '@/db';
import { listings, listingWishlists, users } from '@/db/schema';
import {
  HANOI_DISTRICT_LABELS,
  type HanoiDistrict,
} from '@/lib/constants/hanoi';
import {
  buildWishlistMatchEmailHtml,
  sendTransactionalEmail,
} from '@/lib/email';
import { getEnv } from '@/lib/env';
import {
  normalizeVietnameseSearch,
  tokenizeVietnameseSearchQuery,
} from '@/lib/search/normalize-vi';
import {
  formatReferencePriceVnd,
  stripVietnameseDiacritics,
} from '@/lib/utils';
import {
  routeUserNotification,
  type TelegramMessageSender,
} from '@/modules/notifications';
import { expandHanoiSearchQuery } from '@/modules/search';

export interface NewListingMatchCandidate {
  listingId: string;
  slug: string;
  sellerId: string;
  title: string;
  searchText: string;
  priceVnd: number;
  isGiveaway: boolean;
  hanoiDistrict: HanoiDistrict;
  courseCode?: string | null;
}

export const WISHLIST_MATCH_BATCH_LIMIT = 250;
export const WISHLIST_MAX_SCAN_ROWS = 2_500;
export const WISHLIST_NOTIFY_COOLDOWN_MS = 15 * 60 * 1000;

export interface NotifyMatchingWishlistsOptions {
  limit?: number;
  maxScanRows?: number;
  cooldownMs?: number;
  emailSender?: typeof sendTransactionalEmail;
  telegramSender?: TelegramMessageSender;
  signal?: AbortSignal;
  now?: Date;
}

/**
 * Quét 100% các đăng ký Wishlist đang hoạt động khớp điều kiện Index SQL bằng Keyset Pagination
 * (`listing_wishlists.id ASC`, lô 250 dòng, trần an toàn 2.500 dòng/sự kiện) và khử trùng theo `user_id`
 * để mỗi sinh viên chỉ nhận tối đa 1 thông báo duy nhất cho cùng 1 tin đăng mới.
 */
export async function notifyMatchingWishlistsForNewListing(
  candidate: NewListingMatchCandidate,
  database: AppDatabase = db,
  options?: NotifyMatchingWishlistsOptions
): Promise<number> {
  const pageSize = Math.min(
    Math.max(1, Math.trunc(options?.limit ?? WISHLIST_MATCH_BATCH_LIMIT)),
    WISHLIST_MATCH_BATCH_LIMIT
  );
  const maxScanRows = Math.min(
    Math.max(pageSize, Math.trunc(options?.maxScanRows ?? WISHLIST_MAX_SCAN_ROWS)),
    WISHLIST_MAX_SCAN_ROWS
  );
  const emailSender = options?.emailSender ?? sendTransactionalEmail;

  let resolvedCourseCode = candidate.courseCode;
  if (resolvedCourseCode === undefined) {
    const listingRows = await database
      .select({ academicMeta: listings.academicMeta })
      .from(listings)
      .where(eq(listings.id, candidate.listingId))
      .limit(1);
    resolvedCourseCode = listingRows[0]?.academicMeta?.courseCode ?? null;
  }

  const normalizedListingCourseCode =
    resolvedCourseCode && resolvedCourseCode.trim().length > 0
      ? resolvedCourseCode.trim().toUpperCase()
      : null;

  const courseCodeSqlPredicate = normalizedListingCourseCode
    ? sql`(${listingWishlists.courseCode} IS NULL OR btrim(${listingWishlists.courseCode}) = '' OR upper(btrim(${listingWishlists.courseCode})) = upper(btrim(${normalizedListingCourseCode})))`
    : sql`(${listingWishlists.courseCode} IS NULL OR btrim(${listingWishlists.courseCode}) = '')`;

  const rawHaystack = `${candidate.title} ${candidate.searchText} ${normalizedListingCourseCode ?? ''}`;
  const normalizedHaystack = [
    stripVietnameseDiacritics(rawHaystack).toLowerCase(),
    normalizeVietnameseSearch(rawHaystack),
    expandHanoiSearchQuery(rawHaystack).normalized,
  ].join(' ');

  const env = getEnv();
  const effectiveNow = options?.now ?? new Date();
  const cooldownMs = Math.max(0, options?.cooldownMs ?? WISHLIST_NOTIFY_COOLDOWN_MS);
  const cooldownCutoff = new Date(effectiveNow.getTime() - cooldownMs);
  const notifiedUserIds = new Set<string>();
  let notifiedCount = 0;
  let scannedRows = 0;
  let lastId: string | null = null;

  while (scannedRows < maxScanRows) {
    const currentFetchLimit = Math.min(pageSize, maxScanRows - scannedRows);
    if (currentFetchLimit <= 0) {
      break;
    }

    const batchRows = await database
      .select({
        wishlist: listingWishlists,
        recipientEmail: users.email,
        recipientName: users.fullName,
      })
      .from(listingWishlists)
      .innerJoin(users, eq(listingWishlists.userId, users.id))
      .where(
        and(
          eq(listingWishlists.isActive, true),
          ne(listingWishlists.userId, candidate.sellerId),
          eq(users.isBanned, false),
          isNull(users.deletedAt),
          cooldownMs > 0
            ? or(
                isNull(listingWishlists.lastNotifiedAt),
                lt(listingWishlists.lastNotifiedAt, cooldownCutoff)
              )
            : undefined,
          or(
            isNull(listingWishlists.district),
            eq(listingWishlists.district, candidate.hanoiDistrict)
          ),
          or(
            isNull(listingWishlists.maxPriceVnd),
            gte(listingWishlists.maxPriceVnd, candidate.priceVnd)
          ),
          courseCodeSqlPredicate,
          lastId ? gt(listingWishlists.id, lastId) : undefined
        )
      )
      .orderBy(asc(listingWishlists.id))
      .limit(currentFetchLimit);

    if (batchRows.length === 0) {
      break;
    }

    scannedRows += batchRows.length;
    lastId = batchRows[batchRows.length - 1]!.wishlist.id;

    for (const row of batchRows) {
      const wl = row.wishlist;

      if (notifiedUserIds.has(wl.userId)) {
        continue;
      }

      const rawTokens = stripVietnameseDiacritics(wl.keyword)
        .toLowerCase()
        .trim()
        .split(/\s+/)
        .filter((t) => t.length >= 2 || /^\d+$/.test(t));
      const expandedTokens = tokenizeVietnameseSearchQuery(
        expandHanoiSearchQuery(wl.keyword).normalized
      );

      const rawKeywordMatches =
        rawTokens.length > 0 &&
        rawTokens.every((token) => normalizedHaystack.includes(token));
      const expandedKeywordMatches =
        expandedTokens.length > 0 &&
        expandedTokens.every((token) => normalizedHaystack.includes(token));
      const keywordMatches = rawKeywordMatches || expandedKeywordMatches;

      const wlCourseTrimmed = wl.courseCode?.trim() ?? '';
      const courseMatches =
        wlCourseTrimmed.length > 0 &&
        normalizedListingCourseCode !== null &&
        wlCourseTrimmed.toUpperCase() === normalizedListingCourseCode;

      if (!keywordMatches && !courseMatches) {
        continue;
      }

      notifiedUserIds.add(wl.userId);

      const listingUrl = `${env.NEXT_PUBLIC_APP_URL}/items/${candidate.slug}`;
      const keywordLabel =
        wlCourseTrimmed.length > 0
          ? `${wl.keyword} (${wlCourseTrimmed})`
          : wl.keyword;
      const priceText = formatReferencePriceVnd(
        candidate.priceVnd,
        candidate.isGiveaway
      );
      const districtLabel = HANOI_DISTRICT_LABELS[candidate.hanoiDistrict];

      const deliveryRes = await routeUserNotification(
        {
          recipientUserId: wl.userId,
          topic: 'WISHLIST_MATCH',
          telegramText: `[CamPass Wishlist] Đã có người đăng đúng món bạn tìm ("${keywordLabel}"):\n• Món đồ: ${candidate.title}\n• Giá tham khảo: ${priceText}\n• Khu vực: ${districtLabel}\nXem chi tiết: ${listingUrl}`,
          email: {
            to: row.recipientEmail,
            tag: 'WISHLIST_MATCH',
            subject: `[CamPass Wishlist] Đã có người đăng "${candidate.title}"`,
            html: buildWishlistMatchEmailHtml({
              recipientName: row.recipientName,
              keyword: keywordLabel,
              listingTitle: candidate.title,
              priceText,
              districtLabel,
              listingUrl,
            }),
          },
        },
        {
          database,
          emailSender,
          telegramSender: options?.telegramSender,
          signal: options?.signal,
          now: options?.now,
        }
      );

      if (deliveryRes.delivered) {
        await database
          .update(listingWishlists)
          .set({ lastNotifiedAt: options?.now ?? new Date() })
          .where(eq(listingWishlists.id, wl.id));

        notifiedCount += 1;
      }
    }

    if (batchRows.length < currentFetchLimit) {
      break;
    }
  }

  return notifiedCount;
}
