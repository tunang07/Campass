'use server';

import { and, desc, eq, isNull, or, sql } from 'drizzle-orm';
import { revalidatePath } from 'next/cache';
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
import { getCurrentUserProfile } from '@/lib/auth/session';
import { captureServerException } from '@/lib/telemetry';
import { searchListings } from '@/services/search.service';
import { actionErr, actionOk, type ActionResult } from '@/types/actions';

const submitReviewSchema = z.object({
  appointmentId: z.string().uuid(),
  rating: z.number().int().min(1).max(5),
  isOnTime: z.boolean().default(true),
  comment: z
    .string()
    .trim()
    .min(4, 'Nhận xét tối thiểu 4 ký tự')
    .max(500, 'Nhận xét tối đa 500 ký tự'),
});

/**
 * Đánh giá 2 chiều xác thực — CHỈ MỞ SAU HẸN ĐÃ GẶP (COMPLETED_PASSED hoặc MET_NO_DEAL).
 */
export async function submitAppointmentReviewForUser(
  reviewerId: string,
  rawInput: z.infer<typeof submitReviewSchema>,
  database: AppDatabase = db
): Promise<ActionResult<{ reviewId: string }>> {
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

  if (
    appt.status !== 'COMPLETED_PASSED' &&
    appt.status !== 'MET_NO_DEAL'
  ) {
    return actionErr(
      'CONFLICT',
      'Chỉ có thể gửi đánh giá uy tín 2 chiều sau khi hai bên đã thực sự gặp mặt trực tiếp.'
    );
  }

  const revieweeId =
    appt.buyerId === reviewerId ? appt.sellerId : appt.buyerId;

  const existing = await database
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
    return actionErr(
      'CONFLICT',
      'Bạn đã gửi đánh giá cho lịch hẹn này rồi.'
    );
  }

  const trustDelta =
    parsed.data.rating >= 4 && parsed.data.isOnTime
      ? 3
      : parsed.data.rating <= 2
        ? -4
        : 1;

  const created = await database.transaction(async (tx) => {
    const inserted = await tx
      .insert(reviews)
      .values({
        appointmentId: appt.id,
        reviewerId,
        revieweeId,
        rating: parsed.data.rating,
        isOnTime: parsed.data.isOnTime,
        comment: parsed.data.comment,
      })
      .returning({ id: reviews.id });

    await tx
      .update(users)
      .set({
        trustScore: sql`GREATEST(0, ${users.trustScore} + ${trustDelta})`,
        updatedAt: new Date(),
      })
      .where(eq(users.id, revieweeId));

    return inserted[0]!;
  });

  return actionOk({ reviewId: created.id });
}

export async function submitAppointmentReviewAction(
  rawInput: z.infer<typeof submitReviewSchema>
): Promise<ActionResult<{ reviewId: string }>> {
  try {
    const profile = await getCurrentUserProfile();
    if (!profile) {
      return actionErr('UNAUTHORIZED', 'Vui lòng đăng nhập để gửi đánh giá.');
    }

    await ensureDatabaseReady();
    const res = await submitAppointmentReviewForUser(profile.id, rawInput, db);
    if (res.ok) {
      revalidatePath(`/appointments/${rawInput.appointmentId}`);
    }
    return res;
  } catch (error) {
    captureServerException(error, { action: 'submitAppointmentReviewAction' });
    return actionErr('INTERNAL_ERROR', 'Không thể lưu đánh giá lúc này.');
  }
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
      user: users,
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

  // Tính tỷ lệ đúng hẹn chính xác từ lịch sử hẹn gặp thực tế + cờ bùng hẹn
  const metApptRows = await database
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
    );

  const totalMet = Number(metApptRows[0]?.totalMet ?? 0);
  const totalScheduledOutcomes = totalMet + u.noShowFlags;
  const onTimeRatePercent =
    totalScheduledOutcomes === 0
      ? 100
      : Math.max(
          0,
          Math.min(100, Math.round((totalMet / totalScheduledOutcomes) * 100))
        );

  const receivedReviews = await database
    .select({
      id: reviews.id,
      rating: reviews.rating,
      isOnTime: reviews.isOnTime,
      comment: reviews.comment,
      createdAt: reviews.createdAt,
      reviewerUsername: users.username,
      reviewerFullName: users.fullName,
      reviewerEdu: users.isEduVerified,
    })
    .from(reviews)
    .innerJoin(users, eq(reviews.reviewerId, users.id))
    .where(eq(reviews.revieweeId, u.id))
    .orderBy(desc(reviews.createdAt))
    .limit(20);

  const avgRating =
    receivedReviews.length === 0
      ? 5.0
      : Number(
          (
            receivedReviews.reduce((acc, r) => acc + r.rating, 0) /
            receivedReviews.length
          ).toFixed(1)
        );

  // Active listings & bundles of this user
  const allActive = await searchListings({ limit: 24 }, database);
  const sellerListings = allActive.items.filter(
    (it) => it.sellerUsername === u.username
  );

  const sellerBundles = await database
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
    );

  // Count active listings & giveaway items in DB directly for reliability
  const [rawListingCount, rawGiveawayCount] = await Promise.all([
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

  return {
    id: u.id,
    username: u.username,
    fullName: u.fullName,
    avatarUrl: u.avatarUrl,
    isEduVerified: u.isEduVerified,
    hanoiDistrict: u.hanoiDistrict,
    landmarkShortName: found.landmarkName,
    trustScore: u.trustScore,
    completedPassesCount: u.completedPassesCount,
    giveawayItemsCount: Number(rawGiveawayCount[0]?.c ?? 0),
    onTimeRatePercent,
    averageRating: avgRating,
    reviewsCount: receivedReviews.length,
    reviews: receivedReviews,
    activeListingsCount: Number(rawListingCount[0]?.c ?? 0),
    activeListings: sellerListings,
    activeBundles: sellerBundles,
    joinedAt: u.createdAt,
  };
}
