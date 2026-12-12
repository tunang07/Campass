'use server';

import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { ensureDatabaseReady } from '@/db/ensure-ready';
import { db, type AppDatabase } from '@/db';
import { favorites, listings, listingWishlists } from '@/db/schema';
import { isDalAuthorizationError, requireUser } from '@/lib/dal/auth';
import { HANOI_DISTRICTS } from '@/lib/constants/hanoi';
import { consumeRateLimit } from '@/lib/rate-limit';
import {
  huntSemesterTextbooks,
  type SemesterHuntResult,
} from '@/lib/wishlist/semester-book-hunter';
import { captureServerException, recordTelemetryEvent } from '@/lib/telemetry';
import { actionErr, actionOk, type ActionResult } from '@/types/actions';

const createWishlistSchema = z.object({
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

const syncGuestFavoritesSchema = z
  .array(z.string().uuid('Mã tin đăng không hợp lệ'))
  .max(50, 'Tối đa đồng bộ 50 tin đã lưu mỗi lần');

export async function createWishlistAlertForUser(
  userId: string,
  rawInput: z.infer<typeof createWishlistSchema>,
  database: AppDatabase = db
): Promise<ActionResult<{ wishlistId: string }>> {
  const parsed = createWishlistSchema.safeParse(rawInput);
  if (!parsed.success) {
    return actionErr(
      'VALIDATION_ERROR',
      parsed.error.issues[0]?.message ?? 'Thông tin Wishlist chưa hợp lệ'
    );
  }

  const inserted = await database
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
}

export async function createWishlistAlertAction(
  rawInput: z.infer<typeof createWishlistSchema>
): Promise<ActionResult<{ wishlistId: string }>> {
  try {
    let profile: Awaited<ReturnType<typeof requireUser>>;
    try {
      profile = await requireUser();
    } catch (error) {
      if (isDalAuthorizationError(error)) {
        return actionErr(
          error.code === 'UNAUTHENTICATED' ? 'UNAUTHORIZED' : 'FORBIDDEN',
          error.message
        );
      }
      return actionErr('UNAUTHORIZED', 'Vui lòng đăng nhập để tạo Wishlist.');
    }

    await ensureDatabaseReady();
    const res = await createWishlistAlertForUser(profile.id, rawInput, db);
    if (res.ok) {
      revalidatePath('/dashboard/wishlist');
    }
    return res;
  } catch (error) {
    captureServerException(error, { action: 'createWishlistAlertAction' });
    return actionErr('INTERNAL_ERROR', 'Không thể tạo Wishlist lúc này.');
  }
}

export async function deleteWishlistAlertAction(
  wishlistId: string
): Promise<ActionResult<{ deleted: true }>> {
  try {
    let profile: Awaited<ReturnType<typeof requireUser>>;
    try {
      profile = await requireUser();
    } catch (error) {
      if (isDalAuthorizationError(error)) {
        return actionErr(
          error.code === 'UNAUTHENTICATED' ? 'UNAUTHORIZED' : 'FORBIDDEN',
          error.message
        );
      }
      return actionErr('UNAUTHORIZED', 'Vui lòng đăng nhập.');
    }

    await ensureDatabaseReady();
    await db
      .delete(listingWishlists)
      .where(
        and(
          eq(listingWishlists.id, wishlistId),
          eq(listingWishlists.userId, profile.id)
        )
      );

    revalidatePath('/dashboard/wishlist');
    return actionOk({ deleted: true });
  } catch (error) {
    captureServerException(error, { action: 'deleteWishlistAlertAction' });
    return actionErr('INTERNAL_ERROR', 'Không thể xóa Wishlist.');
  }
}

export async function toggleFavoriteListingAction(
  listingId: string
): Promise<ActionResult<{ favorited: boolean }>> {
  try {
    let profile: Awaited<ReturnType<typeof requireUser>>;
    try {
      profile = await requireUser();
    } catch (error) {
      if (isDalAuthorizationError(error)) {
        return actionErr(
          error.code === 'UNAUTHENTICATED' ? 'UNAUTHORIZED' : 'FORBIDDEN',
          error.message
        );
      }
      return actionErr(
        'UNAUTHORIZED',
        'Vui lòng đăng nhập để lưu tin yêu thích.'
      );
    }

    const parsedId = z.string().uuid().safeParse(listingId);
    if (!parsedId.success) {
      return actionErr('VALIDATION_ERROR', 'Mã tin đăng không hợp lệ.');
    }

    await ensureDatabaseReady();

    const existing = await db
      .select()
      .from(favorites)
      .where(
        and(
          eq(favorites.userId, profile.id),
          eq(favorites.listingId, parsedId.data)
        )
      )
      .limit(1);

    if (existing.length > 0) {
      await db.transaction(async (tx) => {
        await tx
          .delete(favorites)
          .where(
            and(
              eq(favorites.userId, profile.id),
              eq(favorites.listingId, parsedId.data)
            )
          );
        await tx
          .update(listings)
          .set({
            favoritesCount: sql`GREATEST(0, ${listings.favoritesCount} - 1)`,
          })
          .where(eq(listings.id, parsedId.data));
      });
      revalidatePath('/dashboard/saved');
      return actionOk({ favorited: false });
    }

    await db.transaction(async (tx) => {
      const inserted = await tx
        .insert(favorites)
        .values({
          userId: profile.id,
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

    revalidatePath('/dashboard/saved');
    return actionOk({ favorited: true });
  } catch (error) {
    captureServerException(error, { action: 'toggleFavoriteListingAction' });
    return actionErr('INTERNAL_ERROR', 'Không thể cập nhật danh sách đã lưu.');
  }
}

/**
 * Chốt chặn #6: Đồng bộ tự động danh sách tin đã lưu ở chế độ khách (`localStorage`) sang bảng `favorites`.
 * - Zod kiểm tra tối đa 50 UUID hợp lệ
 * - Chỉ chèn các tin tồn tại & chưa xóa, dùng `onConflictDoNothing` idempotent tuyệt đối
 * - Cập nhật `favorites_count` đúng theo số tin mới được chèn
 */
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
      .where(eq(favorites.userId, userId));
    return actionOk({
      syncedCount: 0,
      totalSavedIds: existingRows.map((r) => r.listingId),
    });
  }

  const existingValidListings = await database
    .select({ id: listings.id })
    .from(listings)
    .where(and(inArray(listings.id, uniqueIds), isNull(listings.deletedAt)));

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
    .where(eq(favorites.userId, userId));

  if (syncedCount > 0) {
    recordTelemetryEvent('favorites.guest_synced', { syncedCount });
  }

  return actionOk({
    syncedCount,
    totalSavedIds: allUserFavs.map((r) => r.listingId),
  });
}

export async function syncGuestFavoritesAction(
  listingIds: string[]
): Promise<ActionResult<{ syncedCount: number; totalSavedIds: string[] }>> {
  try {
    let profile: Awaited<ReturnType<typeof requireUser>>;
    try {
      profile = await requireUser();
    } catch (error) {
      if (isDalAuthorizationError(error)) {
        return actionErr(
          error.code === 'UNAUTHENTICATED' ? 'UNAUTHORIZED' : 'FORBIDDEN',
          error.message
        );
      }
      return actionErr('UNAUTHORIZED', 'Vui lòng đăng nhập để đồng bộ tin đã lưu.');
    }

    await ensureDatabaseReady();
    const res = await syncGuestFavoritesForUser(profile.id, listingIds, db);
    if (res.ok && res.data.syncedCount > 0) {
      revalidatePath('/dashboard/saved');
      revalidatePath('/dashboard');
    }
    return res;
  } catch (error) {
    captureServerException(error, { action: 'syncGuestFavoritesAction' });
    return actionErr('INTERNAL_ERROR', 'Không thể đồng bộ tin đã lưu lúc này.');
  }
}

const huntSemesterTextbooksSchema = z
  .string()
  .max(2000, 'Danh sách môn / giáo trình quá dài (tối đa 2000 ký tự).');

/**
 * Giỏ Săn Giáo Trình Theo Kỳ Học: nhập tối đa 20 mã học phần / tên sách,
 * gom các tin ACTIVE khớp theo người bán có nhiều cuốn khớp nhất.
 */
export async function huntSemesterTextbooksAction(
  rawInput: string
): Promise<ActionResult<SemesterHuntResult>> {
  try {
    let profile: Awaited<ReturnType<typeof requireUser>>;
    try {
      profile = await requireUser();
    } catch (error) {
      if (isDalAuthorizationError(error)) {
        return actionErr(
          error.code === 'UNAUTHENTICATED' ? 'UNAUTHORIZED' : 'FORBIDDEN',
          error.message
        );
      }
      return actionErr('UNAUTHORIZED', 'Vui lòng đăng nhập để săn giáo trình.');
    }

    const parsed = huntSemesterTextbooksSchema.safeParse(rawInput);
    if (!parsed.success) {
      return actionErr(
        'VALIDATION_ERROR',
        parsed.error.issues[0]?.message ?? 'Danh sách không hợp lệ.'
      );
    }

    const rl = await consumeRateLimit({
      key: `hunt_semester:${profile.id}`,
      limit: 40,
      windowSeconds: 3600,
    });
    if (!rl.allowed) {
      return actionErr(
        'RATE_LIMITED',
        'Bạn đã tìm quá nhiều lần trong 1 giờ. Vui lòng thử lại sau.'
      );
    }

    await ensureDatabaseReady();
    const result = await huntSemesterTextbooks({
      rawInput: parsed.data,
      excludeSellerId: profile.id,
      database: db,
    });
    return actionOk(result);
  } catch (error) {
    captureServerException(error, { action: 'huntSemesterTextbooksAction' });
    return actionErr('INTERNAL_ERROR', 'Không thể săn giáo trình lúc này.');
  }
}
