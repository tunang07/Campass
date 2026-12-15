'use server';

import crypto from 'node:crypto';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { db } from '@/db';
import { updateStorefrontCacheTags } from '@/lib/cache';
import { resolveListingCacheTarget } from '@/lib/dal/cache-targets';
import { executeAuthenticatedAction } from '@/lib/security/action-gateway';
import { boostListingWithCamCoin } from '@/services/camcoin.service';
import type { ActionResult } from '@/types/actions';

const boostListingInputSchema = z.object({
  listingId: z.string().uuid('Mã tin đăng không hợp lệ'),
  clientIdempotencyKey: z.string().trim().min(6).max(128).optional(),
});

export async function boostMyListingAction(
  listingId: string,
  clientIdempotencyKey?: string
): Promise<
  ActionResult<{
    boostedUntil: string;
    balanceAfter: number;
    alreadyProcessed: boolean;
  }>
> {
  return executeAuthenticatedAction(
    {
      actionName: 'camcoin.boost_listing',
      rateLimit: { limit: 20, windowSeconds: 3600 },
      extractIdempotencyKey: (parsed) => parsed.clientIdempotencyKey,
    },
    boostListingInputSchema,
    { listingId, clientIdempotencyKey },
    async ({ user, idempotencyKey, input }) => {
      const idemKey =
        idempotencyKey ??
        `boost:${user.id}:${input.listingId}:${crypto.randomUUID()}`;

      const res = await boostListingWithCamCoin(
        {
          userId: user.id,
          listingId: input.listingId,
          idempotencyKey: idemKey,
        },
        db
      );

      if (res.ok) {
        const target = await resolveListingCacheTarget(input.listingId, db);
        updateStorefrontCacheTags({
          home: true,
          listingSlug: target.listingSlug,
          bundleSlug: target.bundleSlug,
          profileUsername: user.username,
        });
        revalidatePath('/dashboard/listings');
        revalidatePath('/dashboard/camcoin');
        revalidatePath('/');
        revalidatePath('/search');
      }
      return res;
    }
  );
}
