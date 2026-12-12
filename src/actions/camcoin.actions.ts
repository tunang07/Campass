'use server';

import crypto from 'node:crypto';
import { revalidatePath } from 'next/cache';
import { ensureDatabaseReady } from '@/db/ensure-ready';
import { db } from '@/db';
import { isDalAuthorizationError, requireUser } from '@/lib/dal/auth';
import { captureServerException } from '@/lib/telemetry';
import { boostListingWithCamCoin } from '@/services/camcoin.service';
import { actionErr, type ActionResult } from '@/types/actions';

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
      return actionErr('UNAUTHORIZED', 'Vui lòng đăng nhập để đẩy tin.');
    }

    await ensureDatabaseReady();
    const idemKey =
      clientIdempotencyKey ??
      `boost:${profile.id}:${listingId}:${crypto.randomUUID()}`;

    const res = await boostListingWithCamCoin(
      {
        userId: profile.id,
        listingId,
        idempotencyKey: idemKey,
      },
      db
    );

    if (res.ok) {
      revalidatePath('/dashboard/listings');
      revalidatePath('/dashboard/camcoin');
      revalidatePath('/');
      revalidatePath('/search');
    }
    return res;
  } catch (error) {
    captureServerException(error, { action: 'boostMyListingAction' });
    return actionErr('INTERNAL_ERROR', 'Không thể thực hiện đẩy tin lúc này.');
  }
}
