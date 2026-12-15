import 'server-only';

import { and, eq, isNull, ne } from 'drizzle-orm';
import { db, type AppDatabase } from '@/db';
import { listingWishlists, users } from '@/db/schema';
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
  formatReferencePriceVnd,
  stripVietnameseDiacritics,
} from '@/lib/utils';

export interface NewListingMatchCandidate {
  listingId: string;
  slug: string;
  sellerId: string;
  title: string;
  searchText: string;
  priceVnd: number;
  isGiveaway: boolean;
  hanoiDistrict: HanoiDistrict;
}

export const WISHLIST_MATCH_BATCH_LIMIT = 50;

export interface NotifyMatchingWishlistsOptions {
  limit?: number;
  emailSender?: typeof sendTransactionalEmail;
}

/**
 * Quét các đăng ký Wishlist Giáo trình đang hoạt động và gửi thông báo tự động qua EmailProvider
 * (EMAIL_MODE=console | brevo_live) khi có người đăng đúng sách/đồ cần tìm.
 * Giới hạn tối đa 50 wishlist mỗi lượt để không bao giờ giữ lâu tiến trình Worker/Cron.
 */
export async function notifyMatchingWishlistsForNewListing(
  candidate: NewListingMatchCandidate,
  database: AppDatabase = db,
  options?: NotifyMatchingWishlistsOptions
): Promise<number> {
  const effectiveLimit = Math.min(
    Math.max(1, Math.trunc(options?.limit ?? WISHLIST_MATCH_BATCH_LIMIT)),
    WISHLIST_MATCH_BATCH_LIMIT
  );
  const emailSender = options?.emailSender ?? sendTransactionalEmail;

  const activeRows = await database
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
        isNull(users.deletedAt),
        eq(users.isBanned, false)
      )
    )
    .limit(effectiveLimit);

  const env = getEnv();
  let notifiedCount = 0;

  for (const row of activeRows) {
    const wl = row.wishlist;

    if (wl.district && wl.district !== candidate.hanoiDistrict) {
      continue;
    }

    if (
      typeof wl.maxPriceVnd === 'number' &&
      candidate.priceVnd > wl.maxPriceVnd
    ) {
      continue;
    }

    const normalizedKeyword = stripVietnameseDiacritics(wl.keyword)
      .toLowerCase()
      .trim();
    const tokens = normalizedKeyword.split(/\s+/).filter((t) => t.length >= 2);
    const keywordMatches =
      tokens.length > 0 &&
      tokens.every((token) => candidate.searchText.includes(token));

    const courseMatches =
      Boolean(wl.courseCode) &&
      candidate.searchText.includes(wl.courseCode!.toLowerCase().trim());

    if (!keywordMatches && !courseMatches) {
      continue;
    }

    const listingUrl = `${env.NEXT_PUBLIC_APP_URL}/items/${candidate.slug}`;
    const mailRes = await emailSender(
      {
        to: row.recipientEmail,
        tag: 'WISHLIST_MATCH',
        subject: `[CamPass Wishlist] Đã có người đăng "${candidate.title}"`,
        html: buildWishlistMatchEmailHtml({
          recipientName: row.recipientName,
          keyword: wl.courseCode ? `${wl.keyword} (${wl.courseCode})` : wl.keyword,
          listingTitle: candidate.title,
          priceText: formatReferencePriceVnd(
            candidate.priceVnd,
            candidate.isGiveaway
          ),
          districtLabel: HANOI_DISTRICT_LABELS[candidate.hanoiDistrict],
          listingUrl,
        }),
      },
      { database, maxAttempts: 1 }
    );

    if (mailRes.delivered) {
      await database
        .update(listingWishlists)
        .set({ lastNotifiedAt: new Date() })
        .where(eq(listingWishlists.id, wl.id));

      notifiedCount += 1;
    }
  }

  return notifiedCount;
}
