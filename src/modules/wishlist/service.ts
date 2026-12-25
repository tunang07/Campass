import 'server-only';

import { and, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db, type AppDatabase } from '@/db';
import { ensureDatabaseReady } from '@/db/ensure-ready';
import {
  categories,
  favorites,
  hanoiLandmarks,
  listings,
  listingWishlists,
  users,
} from '@/db/schema';
import type { ListingCardDto } from '@/modules/search';
import { HANOI_DISTRICTS } from '@/lib/constants/hanoi';
import { recordTelemetryEvent } from '@/lib/telemetry';
import {
  huntSemesterTextbooks,
  type SemesterHuntResult,
} from '@/lib/wishlist/semester-book-hunter';
import { actionErr, actionOk, type ActionResult } from '@/types/actions';

export const createWishlistSchema = z.object({
  keyword: z
    .string()
    .trim()
    .min(2, 'Từ khóa giáo trình/món đồ tối thiểu 2 ký tự')
    .max(100),
  courseCode: z.string().trim().max(20).optional().default(''),
  district: z
    .union([z.literal(''), z.enum(HANOI_DISTRICTS)])
    .optional()
    .default(''),
  maxPriceVnd: z.number().int().min(0).max(50_000_000).nullable().optional(),
});

export type CreateWishlistInput = z.input<typeof createWishlistSchema>;

export const wishlistUuidSchema = z
  .string()
  .uuid('Mã thông báo Wishlist không hợp lệ');

export const favoriteListingUuidSchema = z
  .string()
  .uuid('Mã tin đăng không hợp lệ');

export const syncGuestFavoritesSchema = z
  .array(z.string().uuid('Mã tin đăng không hợp lệ'))
  .max(50, 'Tối đa đồng bộ 50 tin đã lưu mỗi lần');

export const huntSemesterTextbooksSchema = z
  .string()
  .max(2000, 'Danh sách môn / giáo trình quá dài (tối đa 2000 ký tự).');

export const MAX_ACTIVE_WISHLISTS_PER_USER = 20;

export async function createWishlistAlertForUser(
  userId: string,
  rawInput: CreateWishlistInput,
  database: AppDatabase = db
): Promise<ActionResult<{ wishlistId: string }>> {
  const parsed = createWishlistSchema.safeParse(rawInput);
  if (!parsed.success) {
    return actionErr(
      'VALIDATION_ERROR',
      parsed.error.issues[0]?.message ?? 'Thông tin Wishlist chưa hợp lệ'
    );
  }

  return database.transaction(async (tx) => {
    await tx
      .select({ id: users.id })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1)
      .for('update');

    const countRows = await tx
      .select({ cnt: sql<number>`count(*)::int` })
      .from(listingWishlists)
      .where(
        and(
          eq(listingWishlists.userId, userId),
          eq(listingWishlists.isActive, true)
        )
      );

    if (Number(countRows[0]?.cnt ?? 0) >= MAX_ACTIVE_WISHLISTS_PER_USER) {
      return actionErr(
        'RATE_LIMITED',
        `Mỗi tài khoản chỉ được tạo tối đa ${MAX_ACTIVE_WISHLISTS_PER_USER} thông báo săn đồ đang hoạt động. Vui lòng xóa bớt từ khóa cũ trước khi thêm mới.`
      );
    }

    const inserted = await tx
      .insert(listingWishlists)
      .values({
        userId,
        keyword: parsed.data.keyword,
        courseCode: parsed.data.courseCode
          ? parsed.data.courseCode.toUpperCase()
          : null,
        district: parsed.data.district ? parsed.data.district : null,
        maxPriceVnd: parsed.data.maxPriceVnd ?? null,
        isActive: true,
      })
      .returning({ id: listingWishlists.id });

    return actionOk({ wishlistId: inserted[0]!.id });
  });
}

export async function deleteWishlistAlertForUser(
  userId: string,
  wishlistId: string,
  database: AppDatabase = db
): Promise<ActionResult<{ deleted: true }>> {
  const parsed = wishlistUuidSchema.safeParse(wishlistId);
  if (!parsed.success) {
    return actionErr('VALIDATION_ERROR', 'Mã Wishlist không hợp lệ.');
  }

  await database
    .delete(listingWishlists)
    .where(
      and(
        eq(listingWishlists.id, parsed.data),
        eq(listingWishlists.userId, userId)
      )
    );

  return actionOk({ deleted: true });
}

export async function toggleFavoriteListingForUser(
  userId: string,
  listingId: string,
  database: AppDatabase = db
): Promise<ActionResult<{ favorited: boolean }>> {
  const parsedId = favoriteListingUuidSchema.safeParse(listingId);
  if (!parsedId.success) {
    return actionErr('VALIDATION_ERROR', 'Mã tin đăng không hợp lệ.');
  }

  const existing = await database
    .select({ listingId: favorites.listingId })
    .from(favorites)
    .where(
      and(
        eq(favorites.userId, userId),
        eq(favorites.listingId, parsedId.data)
      )
    )
    .limit(1);

  if (existing.length > 0) {
    await database.transaction(async (tx) => {
      const deleted = await tx
        .delete(favorites)
        .where(
          and(
            eq(favorites.userId, userId),
            eq(favorites.listingId, parsedId.data)
          )
        )
        .returning({ listingId: favorites.listingId });

      if (deleted.length > 0) {
        await tx
          .update(listings)
          .set({
            favoritesCount: sql`GREATEST(0, ${listings.favoritesCount} - 1)`,
          })
          .where(eq(listings.id, parsedId.data));
      }
    });
    return actionOk({ favorited: false });
  }

  const targetListing = await database
    .select({ id: listings.id })
    .from(listings)
    .where(and(eq(listings.id, parsedId.data), isNull(listings.deletedAt)))
    .limit(1);

  if (targetListing.length === 0) {
    return actionErr('VALIDATION_ERROR', 'Tin đăng không tồn tại.');
  }

  await database.transaction(async (tx) => {
    const inserted = await tx
      .insert(favorites)
      .values({
        userId,
        listingId: parsedId.data,
      })
      .onConflictDoNothing({
        target: [favorites.userId, favorites.listingId],
      })
      .returning({ listingId: favorites.listingId });

    if (inserted.length > 0) {
      await tx
        .update(listings)
        .set({
          favoritesCount: sql`${listings.favoritesCount} + 1`,
        })
        .where(eq(listings.id, parsedId.data));
    }
  });

  return actionOk({ favorited: true });
}

export async function syncGuestFavoritesForUser(
  userId: string,
  rawListingIds: string[],
  database: AppDatabase = db
): Promise<ActionResult<{ syncedCount: number; totalSavedIds: string[] }>> {
  const parsed = syncGuestFavoritesSchema.safeParse(rawListingIds);
  if (!parsed.success) {
    return actionErr(
      'VALIDATION_ERROR',
      parsed.error.issues[0]?.message ??
        'Danh sách tin đã lưu cần đồng bộ không hợp lệ (tối đa 50 ID hợp lệ).'
    );
  }

  const uniqueIds = Array.from(new Set(parsed.data));

  if (uniqueIds.length === 0) {
    const existingRows = await database
      .select({ listingId: favorites.listingId })
      .from(favorites)
      .where(eq(favorites.userId, userId))
      .limit(100);
    return actionOk({
      syncedCount: 0,
      totalSavedIds: existingRows.map((r) => r.listingId),
    });
  }

  const existingValidListings = await database
    .select({ id: listings.id })
    .from(listings)
    .where(and(inArray(listings.id, uniqueIds), isNull(listings.deletedAt)))
    .limit(50);

  const validIds = existingValidListings.map((row) => row.id);

  let syncedCount = 0;
  if (validIds.length > 0) {
    syncedCount = await database.transaction(async (tx) => {
      const inserted = await tx
        .insert(favorites)
        .values(
          validIds.map((listingId) => ({
            userId,
            listingId,
          }))
        )
        .onConflictDoNothing({
          target: [favorites.userId, favorites.listingId],
        })
        .returning({ listingId: favorites.listingId });

      const newlyInsertedIds = inserted.map((r) => r.listingId);
      if (newlyInsertedIds.length > 0) {
        await tx
          .update(listings)
          .set({
            favoritesCount: sql`${listings.favoritesCount} + 1`,
          })
          .where(inArray(listings.id, newlyInsertedIds));
      }
      return newlyInsertedIds.length;
    });
  }

  const allUserFavs = await database
    .select({ listingId: favorites.listingId })
    .from(favorites)
    .where(eq(favorites.userId, userId))
    .limit(100);

  if (syncedCount > 0) {
    recordTelemetryEvent('favorites.guest_synced', { syncedCount });
  }

  return actionOk({
    syncedCount,
    totalSavedIds: allUserFavs.map((r) => r.listingId),
  });
}

export async function huntSemesterTextbooksForUser(
  userId: string,
  rawInput: string,
  database: AppDatabase = db
): Promise<ActionResult<SemesterHuntResult>> {
  const parsed = huntSemesterTextbooksSchema.safeParse(rawInput);
  if (!parsed.success) {
    return actionErr(
      'VALIDATION_ERROR',
      parsed.error.issues[0]?.message ?? 'Danh sách không hợp lệ.'
    );
  }

  const result = await huntSemesterTextbooks({
    rawInput: parsed.data,
    excludeSellerId: userId,
    database,
  });
  return actionOk(result);
}

export async function listFavoriteListingIdsForUser(
  userId: string,
  database: AppDatabase = db
): Promise<string[]> {
  if (database === db) {
    await ensureDatabaseReady();
  }
  const rows = await database
    .select({ listingId: favorites.listingId })
    .from(favorites)
    .where(eq(favorites.userId, userId))
    .orderBy(desc(favorites.createdAt))
    .limit(200);
  return rows.map((row) => row.listingId);
}

export async function listSavedListingCardsForUser(
  userId: string,
  database: AppDatabase = db
): Promise<ListingCardDto[]> {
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
    .from(favorites)
    .innerJoin(listings, eq(favorites.listingId, listings.id))
    .innerJoin(users, eq(listings.sellerId, users.id))
    .innerJoin(categories, eq(listings.categoryId, categories.id))
    .innerJoin(hanoiLandmarks, eq(listings.landmarkId, hanoiLandmarks.id))
    .where(
      and(
        eq(favorites.userId, userId),
        isNull(listings.deletedAt),
        inArray(listings.status, ['ACTIVE', 'RESERVED', 'PASSED']),
        eq(users.isBanned, false),
        isNull(users.deletedAt)
      )
    )
    .orderBy(desc(favorites.createdAt))
    .limit(100);

  const nowMs = Date.now();
  return rows.map((r) => ({
    ...r,
    isBoosted: Boolean(r.boostedUntil && r.boostedUntil.getTime() > nowMs),
  }));
}

export async function listWishlistAlertsForUser(
  userId: string,
  database: AppDatabase = db
) {
  if (database === db) {
    await ensureDatabaseReady();
  }

  return database
    .select()
    .from(listingWishlists)
    .where(eq(listingWishlists.userId, userId))
    .orderBy(desc(listingWishlists.createdAt));
}
