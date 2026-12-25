import 'server-only';

import { and, desc, eq, isNotNull, isNull, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { ensureDatabaseReady } from '@/db/ensure-ready';
import { db, type AppDatabase } from '@/db';
import {
  hanoiLandmarks,
  listingBundles,
  listings,
  meetupAppointments,
  reviews,
  users,
} from '@/db/schema';
import { enqueueOutboxEvent, OUTBOX_TOPICS } from '@/lib/outbox';
import {
  detectSybilRingInDb,
  parseMannerTempCelsius,
} from '@/modules/trust/manner-temp';
import { searchListings } from '@/modules/search';
import { actionErr, actionOk, type ActionResult } from '@/types/actions';

export const REVIEW_BLIND_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

export const submitReviewSchema = z.object({
  appointmentId: z.string().uuid('Mã lịch hẹn không hợp lệ'),
  rating: z.number().int().min(1).max(5),
  isOnTime: z.boolean().default(true),
  comment: z
    .string()
    .trim()
    .min(4, 'Nhận xét tối thiểu 4 ký tự')
    .max(500, 'Nhận xét tối đa 500 ký tự'),
});

export type SubmitAppointmentReviewInput = z.input<typeof submitReviewSchema>;

export function computeReviewTrustDelta(
  rating: number,
  isOnTime: boolean
): number {
  return rating >= 4 && isOnTime ? 3 : rating <= 2 ? -4 : 1;
}

export async function applyTrustScoreForRevealedReviewsInTx(
  tx: Parameters<Parameters<AppDatabase['transaction']>[0]>[0],
  params: {
    appointmentId: string;
    revealedReviews: Array<{
      reviewerId: string;
      revieweeId: string;
      rating: number;
      isOnTime: boolean;
    }>;
    now: Date;
  }
): Promise<void> {
  for (const rev of params.revealedReviews) {
    let effectiveTrustDelta = computeReviewTrustDelta(rev.rating, rev.isOnTime);
    if (effectiveTrustDelta > 0) {
      const sybilCheck = await detectSybilRingInDb(tx, {
        userU: rev.reviewerId,
        userV: rev.revieweeId,
        excludeAppointmentId: params.appointmentId,
        now: params.now,
      });
      if (sybilCheck.isSybilRing) {
        effectiveTrustDelta = 0;
      }
    }

    if (effectiveTrustDelta !== 0) {
      await tx
        .update(users)
        .set({
          trustScore: sql`GREATEST(0, ${users.trustScore} + ${effectiveTrustDelta})`,
          updatedAt: params.now,
        })
        .where(eq(users.id, rev.revieweeId));
    }
  }
}

/**
 * Đánh giá mù hai chiều 7 ngày (Double-Blind Review) — CHỈ MỞ SAU HẸN ĐÃ GẶP (COMPLETED_PASSED hoặc MET_NO_DEAL).
 * - Chèn review với `published_at = NULL` và TRÌ HOÃN cộng/trừ `trustScore` cho tới khi mở công khai
 *   (chống lộ sớm đối phương đã chấm tốt/xấu thông qua biến động `trustScore` trên trang cá nhân).
 * - Nếu đối phương đã đánh giá cho cùng `appointment_id`: mở công khai đồng thời cả 2 (`published_at = NOW()`) & cộng/trừ `trustScore`.
 * - Nếu đối phương chưa đánh giá: ghi sự kiện `REVIEW_BLIND_WINDOW_PUBLISH` vào `outbox_events` sau 7 ngày.
 */
export async function submitAppointmentReviewForUser(
  reviewerId: string,
  rawInput: SubmitAppointmentReviewInput,
  database: AppDatabase = db,
  now: Date = new Date()
): Promise<ActionResult<{ reviewId: string; published: boolean }>> {
  const parsed = submitReviewSchema.safeParse(rawInput);
  if (!parsed.success) {
    return actionErr(
      'VALIDATION_ERROR',
      parsed.error.issues[0]?.message ?? 'Nội dung đánh giá chưa hợp lệ'
    );
  }

  const apptRows = await database
    .select()
    .from(meetupAppointments)
    .where(eq(meetupAppointments.id, parsed.data.appointmentId))
    .limit(1);

  const appt = apptRows[0];
  if (!appt) {
    return actionErr('VALIDATION_ERROR', 'Lịch hẹn không tồn tại.');
  }

  if (appt.buyerId !== reviewerId && appt.sellerId !== reviewerId) {
    return actionErr(
      'FORBIDDEN',
      'Chỉ hai thành viên trực tiếp tham gia lịch hẹn mới có quyền đánh giá.'
    );
  }

  if (appt.status !== 'COMPLETED_PASSED' && appt.status !== 'MET_NO_DEAL') {
    return actionErr(
      'CONFLICT',
      'Chỉ có thể gửi đánh giá uy tín 2 chiều sau khi hai bên đã thực sự gặp mặt trực tiếp.'
    );
  }

  const revieweeId = appt.buyerId === reviewerId ? appt.sellerId : appt.buyerId;

  let txOutcome: ActionResult<{ reviewId: string; published: boolean }>;
  try {
    txOutcome = await database.transaction(async (tx) => {
      // Khóa lịch hẹn để tránh race condition khi cả 2 bên hoặc cùng 1 bên gửi đánh giá song song (MED-02)
      await tx
        .select({ id: meetupAppointments.id })
        .from(meetupAppointments)
        .where(eq(meetupAppointments.id, appt.id))
        .limit(1)
        .for('update');

      const existing = await tx
        .select({ id: reviews.id })
        .from(reviews)
        .where(
          and(
            eq(reviews.appointmentId, appt.id),
            eq(reviews.reviewerId, reviewerId)
          )
        )
        .limit(1);

      if (existing.length > 0) {
        return actionErr('CONFLICT', 'Bạn đã gửi đánh giá cho lịch hẹn này rồi.');
      }

      const inserted = await tx
        .insert(reviews)
        .values({
          appointmentId: appt.id,
          reviewerId,
          revieweeId,
          rating: parsed.data.rating,
          isOnTime: parsed.data.isOnTime,
          comment: parsed.data.comment,
          publishedAt: null,
        })
        .returning({ id: reviews.id });

      const counterpartyReviews = await tx
        .select({ id: reviews.id })
        .from(reviews)
        .where(
          and(
            eq(reviews.appointmentId, appt.id),
            eq(reviews.reviewerId, revieweeId)
          )
        )
        .limit(1);

      let published = false;
      if (counterpartyReviews.length > 0) {
        const newlyPublished = await tx
          .update(reviews)
          .set({ publishedAt: sql`NOW()` })
          .where(
            and(
              eq(reviews.appointmentId, appt.id),
              isNull(reviews.publishedAt)
            )
          )
          .returning({
            reviewerId: reviews.reviewerId,
            revieweeId: reviews.revieweeId,
            rating: reviews.rating,
            isOnTime: reviews.isOnTime,
          });

        await applyTrustScoreForRevealedReviewsInTx(tx, {
          appointmentId: appt.id,
          revealedReviews: newlyPublished,
          now,
        });
        published = true;
      } else {
        await enqueueOutboxEvent(tx, {
          topic: OUTBOX_TOPICS.REVIEW_BLIND_WINDOW_PUBLISH,
          aggregateId: appt.id,
          idempotencyKey: `review-reveal:${appt.id}`,
          nextRetryAt: new Date(now.getTime() + REVIEW_BLIND_WINDOW_MS),
          payload: { appointmentId: appt.id },
        });
      }

      return actionOk({ reviewId: inserted[0]!.id, published });
    });
  } catch (error) {
    const pgErr = error as { code?: unknown; cause?: { code?: unknown } } | null;
    const pgCode =
      typeof pgErr?.code === 'string'
        ? pgErr.code
        : typeof pgErr?.cause?.code === 'string'
          ? pgErr.cause.code
          : '';
    if (pgCode === '23505') {
      return actionErr('CONFLICT', 'Bạn đã gửi đánh giá cho lịch hẹn này rồi.');
    }
    throw error;
  }

  return txOutcome;
}

export async function getTrustPassportByUsername(
  username: string,
  database: AppDatabase = db
) {
  if (database === db) {
    await ensureDatabaseReady();
  }

  const userRows = await database
    .select({
      user: {
        id: users.id,
        username: users.username,
        fullName: users.fullName,
        avatarUrl: users.avatarUrl,
        isEduVerified: users.isEduVerified,
        hanoiDistrict: users.hanoiDistrict,
        trustScore: users.trustScore,
        mannerTempCelsius: users.mannerTempCelsius,
        completedPassesCount: users.completedPassesCount,
        noShowFlags: users.noShowFlags,
        createdAt: users.createdAt,
      },
      landmarkName: hanoiLandmarks.shortName,
    })
    .from(users)
    .leftJoin(hanoiLandmarks, eq(users.primaryLandmarkId, hanoiLandmarks.id))
    .where(
      and(
        eq(users.username, username.toLowerCase()),
        isNull(users.deletedAt),
        eq(users.isBanned, false)
      )
    )
    .limit(1);

  const found = userRows[0];
  if (!found) {
    return null;
  }

  const u = found.user;

  const [
    metApptRows,
    receivedReviews,
    sellerListingsResult,
    sellerBundles,
    rawListingCount,
    rawGiveawayCount,
  ] = await Promise.all([
    database
      .select({
        totalMet: sql<number>`count(*)::int`,
      })
      .from(meetupAppointments)
      .where(
        and(
          or(
            eq(meetupAppointments.buyerId, u.id),
            eq(meetupAppointments.sellerId, u.id)
          ),
          sql`${meetupAppointments.status} IN ('COMPLETED_PASSED', 'MET_NO_DEAL')`
        )
      ),
    database
      .select({
        id: reviews.id,
        rating: reviews.rating,
        isOnTime: reviews.isOnTime,
        comment: reviews.comment,
        publishedAt: reviews.publishedAt,
        createdAt: reviews.createdAt,
        reviewerUsername: users.username,
        reviewerFullName: users.fullName,
        reviewerEdu: users.isEduVerified,
      })
      .from(reviews)
      .innerJoin(users, eq(reviews.reviewerId, users.id))
      .where(and(eq(reviews.revieweeId, u.id), isNotNull(reviews.publishedAt)))
      .orderBy(desc(reviews.publishedAt))
      .limit(20),
    // Truy vấn trực tiếp theo sellerId có Index (idx_listings_seller_status_created) thay vì lấy 24 tin toàn sàn rồi .filter() JS
    searchListings({ sellerId: u.id, limit: 24 }, database),
    database
      .select({
        id: listingBundles.id,
        slug: listingBundles.slug,
        title: listingBundles.title,
        moveOutDeadline: listingBundles.moveOutDeadline,
      })
      .from(listingBundles)
      .where(
        and(
          eq(listingBundles.sellerId, u.id),
          eq(listingBundles.status, 'ACTIVE')
        )
      )
      .orderBy(desc(listingBundles.createdAt))
      .limit(20),
    database
      .select({ c: sql<number>`count(*)::int` })
      .from(listings)
      .where(
        and(
          eq(listings.sellerId, u.id),
          eq(listings.status, 'ACTIVE'),
          isNull(listings.deletedAt)
        )
      ),
    database
      .select({ c: sql<number>`count(*)::int` })
      .from(listings)
      .where(
        and(
          eq(listings.sellerId, u.id),
          eq(listings.isGiveaway, true),
          isNull(listings.deletedAt)
        )
      ),
  ]);

  const totalMet = Number(metApptRows[0]?.totalMet ?? 0);
  const totalScheduledOutcomes = totalMet + u.noShowFlags;
  const onTimeRatePercent =
    totalScheduledOutcomes === 0
      ? 100
      : Math.max(
          0,
          Math.min(100, Math.round((totalMet / totalScheduledOutcomes) * 100))
        );

  const avgRating =
    receivedReviews.length === 0
      ? 5.0
      : Number(
          (
            receivedReviews.reduce((acc, r) => acc + r.rating, 0) /
            receivedReviews.length
          ).toFixed(1)
        );

  return {
    id: u.id,
    username: u.username,
    fullName: u.fullName,
    avatarUrl: u.avatarUrl,
    isEduVerified: u.isEduVerified,
    hanoiDistrict: u.hanoiDistrict,
    landmarkShortName: found.landmarkName,
    trustScore: u.trustScore,
    mannerTempCelsius: parseMannerTempCelsius(u.mannerTempCelsius),
    completedPassesCount: u.completedPassesCount,
    giveawayItemsCount: Number(rawGiveawayCount[0]?.c ?? 0),
    onTimeRatePercent,
    averageRating: avgRating,
    reviewsCount: receivedReviews.length,
    reviews: receivedReviews,
    activeListingsCount: Number(rawListingCount[0]?.c ?? 0),
    activeListings: sellerListingsResult.items,
    activeBundles: sellerBundles,
    joinedAt: u.createdAt,
  };
}

export async function hasUserReviewedAppointment(
  appointmentId: string,
  reviewerId: string,
  database: AppDatabase = db
): Promise<boolean> {
  if (database === db) {
    await ensureDatabaseReady();
  }
  const existing = await database
    .select({ id: reviews.id })
    .from(reviews)
    .where(
      and(
        eq(reviews.appointmentId, appointmentId),
        eq(reviews.reviewerId, reviewerId)
      )
    )
    .limit(1);
  return existing.length > 0;
}
