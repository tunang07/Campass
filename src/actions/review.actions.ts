'use server';

import { revalidatePath } from 'next/cache';
import { db } from '@/db';
import { updateStorefrontCacheTags } from '@/lib/cache';
import { resolveAppointmentCacheTarget } from '@/lib/dal/cache-targets';
import { executeAuthenticatedAction } from '@/lib/security/action-gateway';
import {
  submitAppointmentReviewForUser,
  submitReviewSchema,
  type SubmitAppointmentReviewInput,
} from '@/modules/trust';
import type { ActionResult } from '@/types/actions';

export type { SubmitAppointmentReviewInput };

export async function submitAppointmentReviewAction(
  rawInput: SubmitAppointmentReviewInput
): Promise<ActionResult<{ reviewId: string; published: boolean }>> {
  return executeAuthenticatedAction(
    {
      actionName: 'trust.submit_review',
      rateLimit: { limit: 15, windowSeconds: 3600 },
      ipRateLimit: { limit: 100, windowSeconds: 3600 },
    },
    submitReviewSchema,
    rawInput,
    async ({ user, input }) => {
      const res = await submitAppointmentReviewForUser(user.id, input, db);
      if (res.ok) {
        const target = await resolveAppointmentCacheTarget(
          input.appointmentId,
          db
        );
        updateStorefrontCacheTags({
          listingSlug: target.listingSlug,
          profileUsername: target.sellerUsername,
          extraProfileUsernames: [target.buyerUsername],
        });
        revalidatePath(`/appointments/${input.appointmentId}`);
      }
      return res;
    }
  );
}
