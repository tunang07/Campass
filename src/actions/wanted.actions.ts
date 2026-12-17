'use server';

import { revalidatePath } from 'next/cache';
import { db } from '@/db';
import { updateStorefrontCacheTags } from '@/lib/cache';
import { createAuthenticatedAction } from '@/lib/security/action-gateway';
import {
  closeWantedRequestForBuyer,
  closeWantedRequestSchema,
  createWantedRequestForUser,
  createWantedRequestSchema,
  pitchListingToWantedForSeller,
  pitchListingToWantedSchema,
  respondWantedPitchForBuyer,
  respondWantedPitchSchema,
  type ClosedWantedRequestDto,
  type CloseWantedRequestInput,
  type CreatedWantedPitchDto,
  type CreatedWantedRequestDto,
  type CreateWantedRequestInput,
  type PitchListingToWantedInput,
  type RespondedWantedPitchDto,
  type RespondWantedPitchInput,
} from '@/modules/wanted';
import type { ActionResult } from '@/types/actions';

export type {
  ClosedWantedRequestDto,
  CloseWantedRequestInput,
  CreatedWantedPitchDto,
  CreatedWantedRequestDto,
  CreateWantedRequestInput,
  PitchListingToWantedInput,
  RespondedWantedPitchDto,
  RespondWantedPitchInput,
};

const createWantedRequestGateway = createAuthenticatedAction(
  {
    actionName: 'wanted.create_request',
    rateLimit: {
      limit: 10,
      windowSeconds: 3600,
      message:
        'Bạn đã gửi quá nhiều yêu cầu cần tìm trong 1 giờ. Vui lòng thử lại sau.',
    },
    ipRateLimit: { limit: 60, windowSeconds: 3600 },
  },
  createWantedRequestSchema,
  async ({ user, input }) => {
    const res = await createWantedRequestForUser(user.id, input, db);
    if (res.ok) {
      updateStorefrontCacheTags({
        wantedRequests: true,
        bookSwap: true,
      });
      revalidatePath('/wanted');
      revalidatePath('/book-swap');
    }
    return res;
  }
);

export async function createWantedRequestAction(
  rawInput: CreateWantedRequestInput
): Promise<ActionResult<CreatedWantedRequestDto>> {
  return createWantedRequestGateway(rawInput);
}

const pitchListingToWantedGateway = createAuthenticatedAction(
  {
    actionName: 'wanted.pitch_listing',
    rateLimit: {
      limit: 25,
      windowSeconds: 3600,
      message:
        'Bạn đã chào món quá nhiều lần trong 1 giờ. Vui lòng thử lại sau.',
    },
    ipRateLimit: { limit: 120, windowSeconds: 3600 },
  },
  pitchListingToWantedSchema,
  async ({ user, input }) => {
    const res = await pitchListingToWantedForSeller(user.id, input, db);
    if (res.ok) {
      updateStorefrontCacheTags({
        wantedRequests: true,
      });
      revalidatePath('/wanted');
    }
    return res;
  }
);

export async function pitchListingToWantedAction(
  rawInput: PitchListingToWantedInput
): Promise<ActionResult<CreatedWantedPitchDto>> {
  return pitchListingToWantedGateway(rawInput);
}

const closeWantedRequestGateway = createAuthenticatedAction(
  {
    actionName: 'wanted.close_request',
    rateLimit: {
      limit: 30,
      windowSeconds: 3600,
    },
    ipRateLimit: { limit: 120, windowSeconds: 3600 },
  },
  closeWantedRequestSchema,
  async ({ user, input }) => {
    const res = await closeWantedRequestForBuyer(user.id, input, db);
    if (res.ok) {
      updateStorefrontCacheTags({
        wantedRequests: true,
        bookSwap: true,
      });
      revalidatePath('/wanted');
      revalidatePath('/book-swap');
    }
    return res;
  }
);

export async function closeWantedRequestAction(
  rawInput: CloseWantedRequestInput
): Promise<ActionResult<ClosedWantedRequestDto>> {
  return closeWantedRequestGateway(rawInput);
}

const respondWantedPitchGateway = createAuthenticatedAction(
  {
    actionName: 'wanted.respond_pitch',
    rateLimit: { limit: 40, windowSeconds: 3600 },
    ipRateLimit: { limit: 160, windowSeconds: 3600 },
  },
  respondWantedPitchSchema,
  async ({ user, input }) => {
    const res = await respondWantedPitchForBuyer(user.id, input, db);
    if (res.ok) {
      updateStorefrontCacheTags({
        wantedRequests: true,
        bookSwap: true,
      });
      revalidatePath('/wanted');
    }
    return res;
  }
);

export async function respondWantedPitchAction(
  rawInput: RespondWantedPitchInput
): Promise<ActionResult<RespondedWantedPitchDto>> {
  return respondWantedPitchGateway(rawInput);
}
