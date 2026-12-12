'use server';

import { and, eq, sql } from 'drizzle-orm';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { ensureDatabaseReady } from '@/db/ensure-ready';
import { db, type AppDatabase } from '@/db';
import { favorites, listings, listingWishlists } from '@/db/schema';
import { getCurrentUserProfile } from '@/lib/auth/session';
import { HANOI_DISTRICTS } from '@/lib/constants/hanoi';
import { captureServerException } from '@/lib/telemetry';
import { actionErr, actionOk, type ActionResult } from '@/types/actions';

const createWishlistSchema = z.object({
  keyword: z
    .string()
    .trim()
    .min(2, 'Từ khóa giáo trình/món đồ tối thiểu 2 ký tự')
    .max(100),
  courseCode: z.string().trim().max(20).optional().default(''),
  district: z.union([z.literal(''), z.enum(HANOI_DISTRICTS)]).optional().default(''),
  maxPriceVnd: z.number().int().min(0).max(50_000_000).nullable().optional(),
});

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
    const profile = await getCurrentUserProfile();
    if (!profile) {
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
    const profile = await getCurrentUserProfile();
    if (!profile) {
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
    const profile = await getCurrentUserProfile();
    if (!profile) {
      return actionErr('UNAUTHORIZED', 'Vui lòng đăng nhập để lưu tin yêu thích.');
    }

    await ensureDatabaseReady();

    const existing = await db
      .select()
      .from(favorites)
      .where(
        and(
          eq(favorites.userId, profile.id),
          eq(favorites.listingId, listingId)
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
              eq(favorites.listingId, listingId)
            )
          );
        await tx
          .update(listings)
          .set({
            favoritesCount: sql`GREATEST(0, ${listings.favoritesCount} - 1)`,
          })
          .where(eq(listings.id, listingId));
      });
      return actionOk({ favorited: false });
    }

    await db.transaction(async (tx) => {
      await tx.insert(favorites).values({
        userId: profile.id,
        listingId,
      });
      await tx
        .update(listings)
        .set({
          favoritesCount: sql`${listings.favoritesCount} + 1`,
        })
        .where(eq(listings.id, listingId));
    });

    return actionOk({ favorited: true });
  } catch (error) {
    captureServerException(error, { action: 'toggleFavoriteListingAction' });
    return actionErr('INTERNAL_ERROR', 'Không thể cập nhật danh sách đã lưu.');
  }
}
