'use server';

import crypto from 'node:crypto';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { db } from '@/db';
import { updateStorefrontCacheTags } from '@/lib/cache';
import { resolveListingCacheTarget } from '@/lib/dal/cache-targets';
import { optionalIdempotencyKeySchema } from '@/lib/idempotency';
import { executeAuthenticatedAction } from '@/lib/security/action-gateway';
import { boostListingWithCamCoin } from '@/modules/camcoin';
import type { ActionResult } from '@/types/actions';

const boostListingInputSchema = z.object({
  listingId: z.string().uuid('Mã tin đăng không hợp lệ'),
  clientIdempotencyKey: z
    .string()
    .trim()
    .min(8, 'Idempotency key tối thiểu 8 ký tự.')
    .max(128, 'Idempotency key tối đa 128 ký tự.')
    .optional(),
  idempotencyKey: optionalIdempotencyKeySchema,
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
      extractIdempotencyKey: (parsed) =>
        parsed.idempotencyKey ?? parsed.clientIdempotencyKey,
    },
    boostListingInputSchema,
    {
      listingId,
      clientIdempotencyKey,
      idempotencyKey:
        clientIdempotencyKey && clientIdempotencyKey.trim().length >= 8
          ? clientIdempotencyKey
          : undefined,
    },
    async ({ user, idempotencyKey, input }) => {
      const idemKey =
        input.idempotencyKey ??
        input.clientIdempotencyKey ??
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
