import 'server-only';

import { metric } from '@vercel/functions';
import { and, eq, gte, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { db, type AppDatabase } from '@/db';
import { listings, priceOffers, type PriceOfferStatus } from '@/db/schema';
import { enqueueOutboxEvent, OUTBOX_TOPICS } from '@/modules/outbox';
import { actionErr, actionOk, type ActionResult } from '@/types/actions';

export const OFFER_MIN_LISTING_PRICE_VND = 20_000;
export const OFFER_ROUNDING_STEP_VND = 5_000;
export const OFFER_PENDING_WINDOW_MS = 24 * 60 * 60 * 1000;
export const ALLOWED_OFFER_DISCOUNT_PERCENTS = [5, 10, 15] as const;

export type OfferDiscountPercent =
  (typeof ALLOWED_OFFER_DISCOUNT_PERCENTS)[number];

export const submitPriceOfferSchema = z
  .object({
    listingId: z.string().uuid('Mã tin đăng không hợp lệ.'),
    discountPercent: z.union([z.literal(5), z.literal(10), z.literal(15)]),
    idempotencyKey: z.string().uuid('Idempotency key phải là UUID hợp lệ.'),
  })
  .strict();

export type SubmitPriceOfferInput = z.input<typeof submitPriceOfferSchema>;

export const respondPriceOfferSchema = z
  .object({
    offerId: z.string().uuid('Mã đề nghị trả giá không hợp lệ.'),
    decision: z.enum(['ACCEPT', 'REJECT']),
  })
  .strict();

export type RespondPriceOfferInput = z.input<typeof respondPriceOfferSchema>;

export interface SubmitPriceOfferResult {
  offerId: string;
  status: 'AUTO_ACCEPTED' | 'PENDING';
  discountPercent: OfferDiscountPercent;
  offeredPriceVnd: number;
  agreedPriceVnd: number | null;
}

export interface RespondPriceOfferResult {
  offerId: string;
  status: 'ACCEPTED' | 'REJECTED';
  agreedPriceVnd: number | null;
}

/**
 * Tính mức giá đề nghị ở Server và làm tròn về bội số 5.000đ (luôn < giá niêm yết & >= 5.000đ).
 */
export function computeOfferedPriceVnd(
  listPriceVnd: number,
  discountPercent: OfferDiscountPercent
): number {
  const raw = listPriceVnd * (1 - discountPercent / 100);
  const rounded =
    Math.round(raw / OFFER_ROUNDING_STEP_VND) * OFFER_ROUNDING_STEP_VND;
  const maxStrictlyLower =
    Math.floor((listPriceVnd - 1) / OFFER_ROUNDING_STEP_VND) *
    OFFER_ROUNDING_STEP_VND;
  return Math.max(
    OFFER_ROUNDING_STEP_VND,
    Math.min(maxStrictlyLower, rounded)
  );
}

/**
 * Gửi trả giá văn minh 1 chạm (-5% / -10% / -15%):
 * - Server tự tính `offeredPriceVnd` làm tròn 5.000đ (không nhận giá tự gõ từ Client).
 * - Chặn tự trả giá tin của mình; tối đa 1 đề nghị PENDING trong 24h mỗi cặp (buyer, listing).
 * - Nếu `offeredPriceVnd >= autoAcceptFloorPriceVnd` (bí mật) -> chốt `AUTO_ACCEPTED` ngay lập tức!
 * - Ngược lại -> `PENDING` + ghi sự kiện `PRICE_OFFER_RECEIVED` vào `outbox_events` trong cùng Transaction.
 */
export async function submitPriceOfferForBuyer(params: {
  buyerId: string;
  input: SubmitPriceOfferInput;
  database?: AppDatabase;
  now?: Date;
}): Promise<ActionResult<SubmitPriceOfferResult>> {
  const startedAt = performance.now();
  let outcome = 'error';

  try {
    const parsed = submitPriceOfferSchema.safeParse(params.input);
    if (!parsed.success) {
      outcome = 'validation_error';
      return actionErr(
        'VALIDATION_ERROR',
        parsed.error.issues[0]?.message ?? 'Đề nghị trả giá không hợp lệ.'
      );
    }

    const database = params.database ?? db;
    const now = params.now ?? new Date();
    const { listingId, discountPercent, idempotencyKey } = parsed.data;

    // 1. Lũy đẳng theo idempotencyKey
    const existingIdem = await database
      .select()
      .from(priceOffers)
      .where(eq(priceOffers.idempotencyKey, idempotencyKey))
      .limit(1);

    if (existingIdem[0]) {
      const prev = existingIdem[0];
      if (prev.buyerId !== params.buyerId) {
        outcome = 'conflict';
        return actionErr('CONFLICT', 'Mã giao dịch đề nghị trả giá đã tồn tại.');
      }
      const normalizedStatus: 'AUTO_ACCEPTED' | 'PENDING' =
        prev.status === 'AUTO_ACCEPTED' ? 'AUTO_ACCEPTED' : 'PENDING';
      outcome = 'idempotent_replay';
      return actionOk({
        offerId: prev.id,
        status: normalizedStatus,
        discountPercent: prev.discountPercent as OfferDiscountPercent,
        offeredPriceVnd: prev.offeredPriceVnd,
        agreedPriceVnd:
          prev.status === 'AUTO_ACCEPTED' || prev.status === 'ACCEPTED'
            ? prev.offeredPriceVnd
            : null,
      });
    }

    const result = await database.transaction(async (tx) => {
      const listingRows = await tx
        .select({
          id: listings.id,
          sellerId: listings.sellerId,
          priceVnd: listings.priceVnd,
          autoAcceptFloorPriceVnd: listings.autoAcceptFloorPriceVnd,
          isGiveaway: listings.isGiveaway,
          status: listings.status,
          deletedAt: listings.deletedAt,
        })
        .from(listings)
        .where(and(eq(listings.id, listingId), isNull(listings.deletedAt)))
        .limit(1)
        .for('update');

      const listing = listingRows[0];
      if (!listing) {
        outcome = 'not_found';
        return actionErr('VALIDATION_ERROR', 'Tin đăng không tồn tại.');
      }

      if (listing.sellerId === params.buyerId) {
        outcome = 'forbidden';
        return actionErr(
          'FORBIDDEN',
          'Bạn không thể tự gửi đề nghị trả giá cho tin đăng của chính mình.'
        );
      }

      if (listing.status !== 'ACTIVE') {
        outcome = 'conflict';
        return actionErr(
          'CONFLICT',
          'Tin đăng này hiện không ở trạng thái mở bán nên không thể trả giá.'
        );
      }

      if (listing.isGiveaway || listing.priceVnd < OFFER_MIN_LISTING_PRICE_VND) {
        outcome = 'validation_error';
        return actionErr(
          'VALIDATION_ERROR',
          'Trả giá văn minh 1 chạm chỉ áp dụng cho tin bán có giá từ 20.000đ trở lên.'
        );
      }

      // Giới hạn tối đa 1 đề nghị PENDING trong 24 giờ gần nhất cho cặp (buyer, listing)
      const since24h = new Date(now.getTime() - OFFER_PENDING_WINDOW_MS);
      const pendingExisting = await tx
        .select({ id: priceOffers.id })
        .from(priceOffers)
        .where(
          and(
            eq(priceOffers.listingId, listing.id),
            eq(priceOffers.buyerId, params.buyerId),
            eq(priceOffers.status, 'PENDING'),
            gte(priceOffers.createdAt, since24h)
          )
        )
        .limit(1);

      if (pendingExisting.length > 0) {
        outcome = 'rate_limited';
        return actionErr(
          'CONFLICT',
          'Bạn đang có 1 đề nghị trả giá chờ phản hồi cho món này trong 24 giờ qua.'
        );
      }

      const offeredPriceVnd = computeOfferedPriceVnd(
        listing.priceVnd,
        discountPercent
      );

      const hitsAutoAcceptFloor =
        listing.autoAcceptFloorPriceVnd !== null &&
        offeredPriceVnd >= listing.autoAcceptFloorPriceVnd;

      const status: 'AUTO_ACCEPTED' | 'PENDING' = hitsAutoAcceptFloor
        ? 'AUTO_ACCEPTED'
        : 'PENDING';

      const inserted = await tx
        .insert(priceOffers)
        .values({
          listingId: listing.id,
          buyerId: params.buyerId,
          sellerId: listing.sellerId,
          listPriceVnd: listing.priceVnd,
          discountPercent,
          offeredPriceVnd,
          status,
          idempotencyKey,
          createdAt: now,
          respondedAt: hitsAutoAcceptFloor ? now : null,
        })
        .returning({ id: priceOffers.id });

      const offerId = inserted[0]!.id;

      if (status === 'PENDING') {
        await enqueueOutboxEvent(tx, {
          topic: OUTBOX_TOPICS.PRICE_OFFER_RECEIVED,
          aggregateId: offerId,
          idempotencyKey: `price-offer-received:${offerId}`,
          payload: {
            offerId,
            listingId: listing.id,
            buyerId: params.buyerId,
            sellerId: listing.sellerId,
            offeredPriceVnd,
            discountPercent,
          },
        });
      }

      outcome = hitsAutoAcceptFloor ? 'auto_accepted' : 'pending';
      return actionOk<SubmitPriceOfferResult>({
        offerId,
        status,
        discountPercent,
        offeredPriceVnd,
        agreedPriceVnd: hitsAutoAcceptFloor ? offeredPriceVnd : null,
      });
    });

    return result;
  } finally {
    metric('campass.offers.submitted', 1, { outcome });
    metric('campass.offers.duration_ms', performance.now() - startedAt, {
      outcome,
    });
  }
}

/**
 * Người bán bấm Đồng ý hoặc Từ chối 1 chạm đối với đề nghị trả giá đang `PENDING`.
 */
export async function respondPriceOfferForSeller(params: {
  sellerId: string;
  input: RespondPriceOfferInput;
  database?: AppDatabase;
  now?: Date;
}): Promise<ActionResult<RespondPriceOfferResult>> {
  const parsed = respondPriceOfferSchema.safeParse(params.input);
  if (!parsed.success) {
    return actionErr(
      'VALIDATION_ERROR',
      parsed.error.issues[0]?.message ?? 'Phản hồi đề nghị trả giá không hợp lệ.'
    );
  }

  const database = params.database ?? db;
  const now = params.now ?? new Date();

  return database.transaction(async (tx) => {
    const rows = await tx
      .select()
      .from(priceOffers)
      .where(eq(priceOffers.id, parsed.data.offerId))
      .limit(1)
      .for('update');

    const offer = rows[0];
    if (!offer) {
      return actionErr('VALIDATION_ERROR', 'Đề nghị trả giá không tồn tại.');
    }

    if (offer.sellerId !== params.sellerId) {
      return actionErr(
        'FORBIDDEN',
        'Bạn không có quyền phản hồi đề nghị trả giá của tin đăng khác.'
      );
    }

    if (offer.status !== 'PENDING') {
      return actionErr(
        'CONFLICT',
        `Đề nghị trả giá này đã ở trạng thái ${offer.status}.`
      );
    }

    const nextStatus: Extract<PriceOfferStatus, 'ACCEPTED' | 'REJECTED'> =
      parsed.data.decision === 'ACCEPT' ? 'ACCEPTED' : 'REJECTED';

    await tx
      .update(priceOffers)
      .set({
        status: nextStatus,
        respondedAt: now,
      })
      .where(eq(priceOffers.id, offer.id));

    return actionOk({
      offerId: offer.id,
      status: nextStatus,
      agreedPriceVnd: nextStatus === 'ACCEPTED' ? offer.offeredPriceVnd : null,
    });
  });
}
