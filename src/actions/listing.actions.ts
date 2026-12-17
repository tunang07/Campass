'use server';

import { revalidatePath } from 'next/cache';
import { db, type AppDatabase } from '@/db';
import { updateStorefrontCacheTags } from '@/lib/cache';
import { resolveListingCacheTarget } from '@/lib/dal/cache-targets';
import {
  runWithTransactionalIdempotency,
  withOptionalIdempotencyKey,
  type WithOptionalIdempotencyKey,
} from '@/lib/idempotency';
import {
  createAuthenticatedAction,
  executeAuthenticatedAction,
} from '@/lib/security/action-gateway';
import {
  claimFlashGiveawayInDomain,
  claimGiveawayFlashSchema,
  createListingForUser,
  createListingSchema,
  deleteMyListingForUser,
  estimateMarketPriceBand,
  estimateMarketPriceInputSchema,
  listingUuidSchema,
  repassCompletedItemForBuyer,
  repassCompletedItemSchema,
  reportListingSchema,
  respondPriceOfferForSeller,
  respondPriceOfferSchema,
  submitListingReportForUser,
  submitPriceOfferForBuyer,
  submitPriceOfferSchema,
  updateListingForUser,
  updateListingSchema,
  type ClaimFlashGiveawayResult,
  type ClaimGiveawayFlashInput,
  type CreateListingInput,
  type EditableListingDto,
  type EstimateMarketPriceInput,
  type MarketPriceBand,
  type RepassCompletedItemInput,
  type ReportListingInput,
  type RespondPriceOfferInput,
  type RespondPriceOfferResult,
  type SubmitPriceOfferInput,
  type SubmitPriceOfferResult,
  type UpdateListingInput,
} from '@/modules/catalog';
import { actionErr, actionOk, type ActionResult } from '@/types/actions';

export type {
  ClaimFlashGiveawayResult,
  ClaimGiveawayFlashInput,
  CreateListingInput,
  EditableListingDto,
  EstimateMarketPriceInput,
  MarketPriceBand,
  RepassCompletedItemInput,
  ReportListingInput,
  RespondPriceOfferInput,
  RespondPriceOfferResult,
  SubmitPriceOfferInput,
  SubmitPriceOfferResult,
  UpdateListingInput,
};

const createListingActionSchema =
  withOptionalIdempotencyKey(createListingSchema);

export type CreateListingActionInput =
  WithOptionalIdempotencyKey<CreateListingInput>;

export async function createListingAction(
  rawInput: CreateListingActionInput
): Promise<
  ActionResult<{
    listingId: string;
    slug: string;
    status: 'ACTIVE' | 'PENDING_REVIEW';
  }>
> {
  return executeAuthenticatedAction(
    {
      actionName: 'catalog.create_listing',
      rateLimit: {
        limit: 15,
        windowSeconds: 3600,
        message:
          'Bạn đã đăng tối đa 15 tin trong 1 giờ qua. Vui lòng thử lại sau.',
      },
      ipRateLimit: { limit: 120, windowSeconds: 3600 },
    },
    createListingActionSchema,
    rawInput,
    async ({ user, input }) => {
      const { idempotencyKey, ...listingInput } = input;
      const res = await runWithTransactionalIdempotency(
        db,
        {
          scope: 'catalog.create_listing',
          userId: user.id,
          idempotencyKey,
        },
        async (tx) =>
          createListingForUser(
            { id: user.id, dateOfBirth: user.dateOfBirth },
            listingInput,
            tx as unknown as AppDatabase
          )
      );
      if (res.ok) {
        const target = await resolveListingCacheTarget(res.data.listingId, db);
        updateStorefrontCacheTags({
          home: true,
          listings: true,
          bookSwap: true,
          listingSlug: res.data.slug,
          bundleSlug: target.bundleSlug,
          profileUsername: user.username,
        });
        revalidatePath('/');
        revalidatePath('/search');
        revalidatePath('/book-swap');
        revalidatePath('/dashboard');
        revalidatePath('/dashboard/listings');
        revalidatePath(`/u/${user.username.toLowerCase()}`);
      }
      return res;
    }
  );
}

export async function updateMyListingAction(
  rawInput: UpdateListingInput
): Promise<
  ActionResult<{
    listingId: string;
    slug: string;
    status: 'ACTIVE' | 'PENDING_REVIEW';
    priceDroppedPercent: number;
  }>
> {
  return executeAuthenticatedAction(
    {
      actionName: 'catalog.update_listing',
      rateLimit: {
        limit: 30,
        windowSeconds: 3600,
        message:
          'Bạn đã chỉnh sửa tin đăng quá nhiều lần trong 1 giờ. Vui lòng thử lại sau.',
      },
      ipRateLimit: { limit: 180, windowSeconds: 3600 },
    },
    updateListingSchema,
    rawInput,
    async ({ user, input }) => {
      const targetBefore = await resolveListingCacheTarget(input.listingId, db);
      const res = await updateListingForUser(
        { id: user.id, dateOfBirth: user.dateOfBirth },
        input,
        db
      );
      if (res.ok) {
        const targetAfter = await resolveListingCacheTarget(res.data.listingId, db);
        updateStorefrontCacheTags({
          home: true,
          listings: true,
          bookSwap: true,
          listingSlug: res.data.slug,
          bundleSlug: targetAfter.bundleSlug ?? targetBefore.bundleSlug,
          extraBundleSlugs: [targetBefore.bundleSlug],
          profileUsername: user.username,
        });
        revalidatePath('/');
        revalidatePath('/search');
        revalidatePath('/book-swap');
        revalidatePath(`/items/${res.data.slug}`);
        revalidatePath('/dashboard');
        revalidatePath('/dashboard/listings');
        revalidatePath(`/u/${user.username.toLowerCase()}`);
      }
      return res;
    }
  );
}

export async function deleteMyListingAction(
  listingId: string
): Promise<ActionResult<{ deleted: true; removedImages: number }>> {
  return executeAuthenticatedAction(
    {
      actionName: 'catalog.delete_listing',
      rateLimit: { limit: 30, windowSeconds: 600 },
    },
    listingUuidSchema,
    listingId,
    async ({ user, input }) => {
      const targetBeforeDelete = await resolveListingCacheTarget(input, db);
      const res = await deleteMyListingForUser(user.id, input, db);
      if (res.ok) {
        updateStorefrontCacheTags({
          home: true,
          listings: true,
          bookSwap: true,
          listingSlug: targetBeforeDelete.listingSlug,
          bundleSlug: targetBeforeDelete.bundleSlug,
          profileUsername: user.username,
        });
        revalidatePath('/');
        revalidatePath('/search');
        revalidatePath('/book-swap');
        revalidatePath('/dashboard');
        revalidatePath('/dashboard/listings');
        revalidatePath(`/u/${user.username.toLowerCase()}`);
      }
      return res;
    }
  );
}

export async function reportListingAction(
  rawInput: ReportListingInput
): Promise<ActionResult<{ reported: true; autoHidden: boolean }>> {
  return executeAuthenticatedAction(
    {
      actionName: 'catalog.report_listing',
      rateLimit: {
        limit: 15,
        windowSeconds: 3600,
        message:
          'Bạn đã gửi quá nhiều báo cáo trong 1 giờ. Vui lòng thử lại sau.',
      },
      ipRateLimit: { limit: 90, windowSeconds: 3600 },
    },
    reportListingSchema,
    rawInput,
    async ({ user, input }) => {
      const res = await submitListingReportForUser(user.id, input, db);
      if (res.ok && res.data.autoHidden) {
        const target = await resolveListingCacheTarget(input.listingId, db);
        updateStorefrontCacheTags({
          home: true,
          listings: true,
          bookSwap: true,
          listingSlug: target.listingSlug,
          bundleSlug: target.bundleSlug,
          profileUsername: target.sellerUsername,
        });
        revalidatePath('/');
        revalidatePath('/search');
        revalidatePath('/book-swap');
      }
      return res;
    }
  );
}

const estimateListingPriceGateway = createAuthenticatedAction(
  {
    actionName: 'catalog.estimate_listing_price',
    rateLimit: {
      limit: 120,
      windowSeconds: 3600,
      message:
        'Bạn đã tra cứu khung giá gợi ý quá nhiều lần trong 1 giờ. Vui lòng thử lại sau ít phút.',
    },
    ipRateLimit: { limit: 600, windowSeconds: 3600 },
  },
  estimateMarketPriceInputSchema,
  async ({ input }) => {
    const band = await estimateMarketPriceBand(db, input);
    return actionOk(band);
  }
);

export async function estimateListingPriceAction(
  rawInput: EstimateMarketPriceInput
): Promise<ActionResult<MarketPriceBand>> {
  return estimateListingPriceGateway(rawInput);
}

const submitPriceOfferGateway = createAuthenticatedAction(
  {
    actionName: 'catalog.submit_price_offer',
    rateLimit: {
      limit: 30,
      windowSeconds: 3600,
      message:
        'Bạn đã gửi quá nhiều đề nghị trả giá trong 1 giờ. Vui lòng thử lại sau.',
    },
    ipRateLimit: { limit: 180, windowSeconds: 3600 },
  },
  submitPriceOfferSchema,
  async ({ user, input }) => {
    const res = await submitPriceOfferForBuyer({
      buyerId: user.id,
      input,
      database: db,
    });
    if (res.ok) {
      revalidatePath('/messages');
    }
    return res;
  }
);

export async function submitPriceOfferAction(
  rawInput: SubmitPriceOfferInput
): Promise<ActionResult<SubmitPriceOfferResult>> {
  return submitPriceOfferGateway(rawInput);
}

const respondPriceOfferGateway = createAuthenticatedAction(
  {
    actionName: 'catalog.respond_price_offer',
    rateLimit: { limit: 60, windowSeconds: 3600 },
    ipRateLimit: { limit: 240, windowSeconds: 3600 },
  },
  respondPriceOfferSchema,
  async ({ user, input }) => {
    const res = await respondPriceOfferForSeller({
      sellerId: user.id,
      input,
      database: db,
    });
    if (res.ok) {
      revalidatePath('/dashboard/listings');
      revalidatePath('/messages');
    }
    return res;
  }
);

export async function respondPriceOfferAction(
  rawInput: RespondPriceOfferInput
): Promise<ActionResult<RespondPriceOfferResult>> {
  return respondPriceOfferGateway(rawInput);
}

const claimGiveawayFlashGateway = createAuthenticatedAction(
  {
    actionName: 'catalog.claim_giveaway_flash',
    rateLimit: {
      limit: 12,
      windowSeconds: 60,
      message:
        'Bạn đang bấm nhận suất 0đ quá nhanh. Vui lòng chờ giây lát rồi thử lại.',
    },
    ipRateLimit: { limit: 60, windowSeconds: 60 },
    extractIdempotencyKey: (input) => input.idempotencyKey,
  },
  claimGiveawayFlashSchema,
  async ({ user, input, idempotencyKey }) => {
    const res = await claimFlashGiveawayInDomain(db, {
      listingId: input.listingId,
      claimerId: user.id,
      idempotencyKey: idempotencyKey ?? input.idempotencyKey,
    });

    if (res.ok) {
      const target = await resolveListingCacheTarget(input.listingId, db);
      updateStorefrontCacheTags({
        home: true,
        listings: true,
        bookSwap: true,
        listingSlug: res.listingSlug ?? target.listingSlug,
        bundleSlug: target.bundleSlug,
        profileUsername: target.sellerUsername,
      });
      revalidatePath('/');
      revalidatePath('/search');
      revalidatePath('/book-swap');
      if (res.listingSlug) {
        revalidatePath(`/items/${res.listingSlug}`);
      }
      return actionOk(res);
    }

    const errorCode =
      res.outcome === 'ALREADY_CLAIMED' || res.outcome === 'NOT_OPEN_YET'
        ? 'CONFLICT'
        : res.outcome === 'NOT_FOUND' || res.outcome === 'NOT_GIVEAWAY'
          ? 'VALIDATION_ERROR'
          : 'FORBIDDEN';

    return actionErr(errorCode, res.message);
  }
);

export async function claimGiveawayFlashAction(
  rawInput: ClaimGiveawayFlashInput
): Promise<ActionResult<ClaimFlashGiveawayResult>> {
  return claimGiveawayFlashGateway(rawInput);
}

export async function repassCompletedItemAction(
  rawInput: RepassCompletedItemInput
): Promise<
  ActionResult<{
    listingId: string;
    slug: string;
    passGeneration: number;
  }>
> {
  return executeAuthenticatedAction(
    {
      actionName: 'catalog.repass_completed_item',
      rateLimit: { limit: 10, windowSeconds: 3600 },
      ipRateLimit: { limit: 80, windowSeconds: 3600 },
    },
    repassCompletedItemSchema,
    rawInput,
    async ({ user, input }) => {
      const res = await repassCompletedItemForBuyer(user.id, input, db);
      if (res.ok) {
        updateStorefrontCacheTags({
          home: true,
          listings: true,
          bookSwap: true,
          listingSlug: res.data.slug,
          profileUsername: user.username,
        });
        revalidatePath('/');
        revalidatePath('/search');
        revalidatePath(`/items/${res.data.slug}`);
        revalidatePath('/dashboard/listings');
      }
      return res;
    }
  );
}
