'use server';

import { revalidatePath } from 'next/cache';
import { db, type AppDatabase } from '@/db';
import {
  runWithTransactionalIdempotency,
  withOptionalIdempotencyKey,
  type WithOptionalIdempotencyKey,
} from '@/lib/idempotency';
import { executeAuthenticatedAction } from '@/lib/security/action-gateway';
import type { SemesterHuntResult } from '@/lib/wishlist/semester-book-hunter';
import {
  createWishlistAlertForUser,
  createWishlistSchema,
  deleteWishlistAlertForUser,
  favoriteListingUuidSchema,
  huntSemesterTextbooksForUser,
  huntSemesterTextbooksSchema,
  syncGuestFavoritesForUser,
  syncGuestFavoritesSchema,
  toggleFavoriteListingForUser,
  wishlistUuidSchema,
  type CreateWishlistInput,
} from '@/modules/wishlist';
import type { ActionResult } from '@/types/actions';

export type { CreateWishlistInput, SemesterHuntResult };

export type CreateWishlistActionInput =
  WithOptionalIdempotencyKey<CreateWishlistInput>;

const createWishlistActionSchema =
  withOptionalIdempotencyKey(createWishlistSchema);

export async function createWishlistAlertAction(
  rawInput: CreateWishlistActionInput
): Promise<ActionResult<{ wishlistId: string }>> {
  return executeAuthenticatedAction(
    {
      actionName: 'wishlist.create_alert',
      rateLimit: { limit: 20, windowSeconds: 3600 },
    },
    createWishlistActionSchema,
    rawInput,
    async ({ user, input }) => {
      const { idempotencyKey, ...wishlistInput } = input;
      const res = await runWithTransactionalIdempotency(
        db,
        {
          scope: 'wishlist.create_alert',
          userId: user.id,
          idempotencyKey,
        },
        async (tx) =>
          createWishlistAlertForUser(
            user.id,
            wishlistInput,
            tx as unknown as AppDatabase
          )
      );
      if (res.ok) {
        revalidatePath('/dashboard/wishlist');
      }
      return res;
    }
  );
}

export async function deleteWishlistAlertAction(
  wishlistId: string
): Promise<ActionResult<{ deleted: true }>> {
  return executeAuthenticatedAction(
    {
      actionName: 'wishlist.delete_alert',
      rateLimit: { limit: 30, windowSeconds: 600 },
    },
    wishlistUuidSchema,
    wishlistId,
    async ({ user, input }) => {
      const res = await deleteWishlistAlertForUser(user.id, input, db);
      if (res.ok) {
        revalidatePath('/dashboard/wishlist');
      }
      return res;
    }
  );
}

export async function toggleFavoriteListingAction(
  listingId: string
): Promise<ActionResult<{ favorited: boolean }>> {
  return executeAuthenticatedAction(
    {
      actionName: 'wishlist.toggle_favorite',
      rateLimit: { limit: 60, windowSeconds: 60 },
    },
    favoriteListingUuidSchema,
    listingId,
    async ({ user, input }) => {
      const res = await toggleFavoriteListingForUser(user.id, input, db);
      if (res.ok) {
        revalidatePath('/dashboard/saved');
      }
      return res;
    }
  );
}

export async function syncGuestFavoritesAction(
  listingIds: string[]
): Promise<ActionResult<{ syncedCount: number; totalSavedIds: string[] }>> {
  return executeAuthenticatedAction(
    {
      actionName: 'wishlist.sync_guest_favorites',
      rateLimit: { limit: 15, windowSeconds: 300 },
    },
    syncGuestFavoritesSchema,
    listingIds,
    async ({ user, input }) => {
      const res = await syncGuestFavoritesForUser(user.id, input, db);
      if (res.ok && res.data.syncedCount > 0) {
        revalidatePath('/dashboard/saved');
        revalidatePath('/dashboard');
      }
      return res;
    }
  );
}

export async function huntSemesterTextbooksAction(
  rawInput: string
): Promise<ActionResult<SemesterHuntResult>> {
  return executeAuthenticatedAction(
    {
      actionName: 'wishlist.hunt_semester_textbooks',
      rateLimit: {
        limit: 40,
        windowSeconds: 3600,
        message:
          'Bạn đã tìm quá nhiều lần trong 1 giờ. Vui lòng thử lại sau.',
      },
      ipRateLimit: { limit: 240, windowSeconds: 3600 },
    },
    huntSemesterTextbooksSchema,
    rawInput,
    async ({ user, input }) => huntSemesterTextbooksForUser(user.id, input, db)
  );
}
