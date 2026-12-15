import { PGlite } from '@electric-sql/pglite';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import { unaccent } from '@electric-sql/pglite/contrib/unaccent';
import { drizzle } from 'drizzle-orm/pglite';
import { describe, expect, it } from 'vitest';
import { getBundleDetailBySlug } from '@/modules/bundles';
import { createListingForUser } from '@/modules/catalog';
import { dispatchPendingOutboxBatch } from '@/modules/outbox';
import {
  getTrustPassportByUsername,
  submitAppointmentReviewForUser,
} from '@/modules/trust';
import { createWishlistAlertForUser } from '@/modules/wishlist';
import type { AppDatabase } from '@/db';
import { applyMigrationsToPglite } from '@/db/migrate-runner';
import * as schema from '@/db/schema';
import { DEMO_USERS, seedDatabase } from '@/db/seed';
import { HANOI_LANDMARKS_SEED } from '@/lib/constants/hanoi';
import {
  clearConsoleEmailsForTesting,
  getRecentConsoleEmailsForInspection,
} from '@/lib/email';
import {
  createAppointmentInDatabase,
  transitionAppointmentState,
} from '@/services/appointment.service';
import { recommendMidpointSafeSpots } from '@/services/metro-midpoint.service';

describe('Phase 7 DoD — 5-Item Room Clearing Bundle Auto-Update, Metro Haversine Midpoint, Trust Passport & Wishlist', () => {
  it('updates 5-item bundle to 4/5 remaining when 1 item passes, verifies Haversine Metro midpoint, 2-way reviews & Wishlist emails', async () => {
    const pglite = new PGlite({ extensions: { pg_trgm, unaccent } });
    try {
      await applyMigrationsToPglite(pglite);
      const testDb = drizzle(pglite, { schema }) as unknown as AppDatabase;
      await seedDatabase(testDb);

      // 1. Verify seeded 5-item Room Clearing Bundle starts at 5/5 active items
      const initialBundle = await getBundleDetailBySlug(
        'combo-chuyen-tro-fpt-hoa-lac-5-mon',
        testDb
      );
      expect(initialBundle).not.toBeNull();
      expect(initialBundle?.totalItemsCount).toBe(5);
      expect(initialBundle?.remainingActiveCount).toBe(5);

      const firstBundleItem = initialBundle!.items[0]!;
      const now = new Date('2026-12-15T02:00:00.000Z');
      const meetupTime = new Date('2026-12-16T03:00:00.000Z');

      // Minh books & completes pass on Item #1 of Linh's 5-item bundle
      const appt = await createAppointmentInDatabase(
        {
          buyerId: DEMO_USERS.minhHust.id,
          listingId: firstBundleItem.id,
          meetupLandmarkId: initialBundle!.bundle.landmarkId,
          meetupScheduledAt: meetupTime,
        },
        testDb,
        now
      );
      expect(appt.ok).toBe(true);
      if (!appt.ok) throw new Error('Expected bundle appt');

      // Review BEFORE meeting must be rejected!
      const prematureReview = await submitAppointmentReviewForUser(
        DEMO_USERS.minhHust.id,
        {
          appointmentId: appt.data.appointmentId,
          rating: 5,
          isOnTime: true,
          comment: 'Chưa gặp nhưng thử đánh giá sớm',
        },
        testDb
      );
      expect(prematureReview.ok).toBe(false);

      await transitionAppointmentState({
        actorUserId: DEMO_USERS.linhFpt.id,
        appointmentId: appt.data.appointmentId,
        transition: 'ACCEPT_RESERVE',
        database: testDb,
        now,
      });

      await transitionAppointmentState({
        actorUserId: DEMO_USERS.linhFpt.id,
        appointmentId: appt.data.appointmentId,
        transition: 'COMPLETE_PASSED',
        database: testDb,
        now: meetupTime,
      });
      await transitionAppointmentState({
        actorUserId: DEMO_USERS.minhHust.id,
        appointmentId: appt.data.appointmentId,
        transition: 'COMPLETE_PASSED',
        database: testDb,
        now: meetupTime,
      });

      // DoD Phase 7: Combo 5 món tự cập nhật 4/5 món còn lại khi 1 món chuyển PASSED
      const updatedBundle = await getBundleDetailBySlug(
        'combo-chuyen-tro-fpt-hoa-lac-5-mon',
        testDb
      );
      expect(updatedBundle?.totalItemsCount).toBe(5);
      expect(updatedBundle?.remainingActiveCount).toBe(4);
      expect(updatedBundle?.items[0]?.isCrossedOut).toBe(true);

      // 2. Submit verified 2-way review after COMPLETED_PASSED & verify /u/[username] Trust Passport (Double-Blind opens once both sides review)
      const validReview = await submitAppointmentReviewForUser(
        DEMO_USERS.minhHust.id,
        {
          appointmentId: appt.data.appointmentId,
          rating: 5,
          isOnTime: true,
          comment: 'Bạn Linh đúng hẹn tại cổng ĐH FPT Hòa Lạc, quạt Senko chạy rất êm!',
        },
        testDb
      );
      expect(validReview.ok).toBe(true);

      const counterpartyReview = await submitAppointmentReviewForUser(
        DEMO_USERS.linhFpt.id,
        {
          appointmentId: appt.data.appointmentId,
          rating: 5,
          isOnTime: true,
          comment: 'Bạn Minh đến đúng giờ và kiểm tra đồ rất lịch sự!',
        },
        testDb
      );
      expect(counterpartyReview.ok).toBe(true);

      const passport = await getTrustPassportByUsername(
        DEMO_USERS.linhFpt.username,
        testDb
      );
      expect(passport).not.toBeNull();
      expect(passport?.onTimeRatePercent).toBe(100);
      expect(passport?.reviewsCount).toBe(1);
      expect(passport?.reviews[0]?.comment).toContain('quạt Senko');

      // 3. Haversine Midpoint between Cát Linh (Đống Đa) and PTIT (Hà Đông) recommends Metro 2A intermediate stations!
      const catLinh = HANOI_LANDMARKS_SEED.find(
        (l) => l.slug === 'metro-2a-cat-linh'
      )!;
      const ptitHaDong = HANOI_LANDMARKS_SEED.find(
        (l) => l.slug === 'hv-buu-chinh-vien-thong-ptit'
      )!;
      const candidates = HANOI_LANDMARKS_SEED.map((l, idx) => ({
        ...l,
        id: idx + 1,
      }));
      const midpoints = recommendMidpointSafeSpots({
        pointA: { lat: catLinh.lat, lng: catLinh.lng },
        pointB: { lat: ptitHaDong.lat, lng: ptitHaDong.lng },
        candidates,
        requireMinorSafe: true,
        limit: 3,
      });
      expect(midpoints).toHaveLength(3);
      expect(
        midpoints.some((m) => m.landmark.landmarkType === 'METRO_STATION')
      ).toBe(true);

      // 4. Wishlist match triggers console transactional email when matching textbook is posted
      clearConsoleEmailsForTesting();
      await createWishlistAlertForUser(
        DEMO_USERS.linhFpt.id,
        {
          keyword: 'kinh te luong',
          courseCode: 'KT2026',
          district: 'HAI_BA_TRUNG',
          maxPriceVnd: 100000,
        },
        testDb
      );

      const createdMatch = await createListingForUser(
        {
          id: DEMO_USERS.minhHust.id,
          dateOfBirth: DEMO_USERS.minhHust.dateOfBirth,
        },
        {
          title: 'Giáo trình Kinh tế lượng KT2026 mới tinh',
          description: 'Sách học kỳ vừa rồi không gạch xóa, pass lại cho khóa sau',
          categoryId: 1,
          isGiveaway: false,
          isNegotiable: true,
          priceVnd: 60000,
          condition: 'LIKE_NEW',
          hanoiDistrict: 'HAI_BA_TRUNG',
          landmarkId: 1,
          meetupNote: '',
          courseCode: 'KT2026',
          universityShortName: 'KTQD NEU',
          examTag: '',
          images: [],
        },
        testDb
      );
      expect(createdMatch.ok).toBe(true);
      await dispatchPendingOutboxBatch(testDb);

      const sentEmails = getRecentConsoleEmailsForInspection();
      expect(
        sentEmails.some(
          (e) =>
            e.tag === 'WISHLIST_MATCH' && e.to === DEMO_USERS.linhFpt.email
        )
      ).toBe(true);
    } finally {
      await pglite.close();
    }
  });
});
