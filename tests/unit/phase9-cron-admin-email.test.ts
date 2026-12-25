import { PGlite } from '@electric-sql/pglite';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import { unaccent } from '@electric-sql/pglite/contrib/unaccent';
import { eq, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import { describe, expect, it } from 'vitest';
import { moderateListingAsStaff } from '@/modules/moderation';
import { getAdminOverviewData } from '@/lib/dal/admin';
import { createListingForUser } from '@/modules/catalog';
import { dispatchPendingOutboxBatch } from '@/modules/outbox';
import { createWishlistAlertForUser } from '@/modules/wishlist';
import { extractQueryRows, type AppDatabase } from '@/db';
import { applyMigrationsToPglite } from '@/db/migrate-runner';
import * as schema from '@/db/schema';
import { DEMO_USERS, seedDatabase } from '@/db/seed';
import {
  buildEduOtpEmailHtml,
  clearConsoleEmailsForTesting,
  getRecentConsoleEmailsForInspection,
  sendTransactionalEmail,
} from '@/lib/email';
import {
  createAppointmentInDatabase,
  transitionAppointmentState,
} from '@/modules/appointments';
import { dispatchUpcomingAppointmentReminders } from '@/modules/appointments';

describe('Phase 9 DoD — pg_cron Stored Procedures, Analytical Views, /admin RBAC & 3 EmailProvider Flows', () => {
  it('enforces ADMIN role, runs 1-click moderation, executes pg_cron expiry/cleanup procedures, and verifies all 3 console email flows', async () => {
    const pglite = new PGlite({ extensions: { pg_trgm, unaccent } });
    try {
      await applyMigrationsToPglite(pglite);
      const testDb = drizzle(pglite, { schema }) as unknown as AppDatabase;
      await seedDatabase(testDb);

      // 1. Create a FLAG_FOR_REVIEW listing and verify USER role cannot moderate, while ADMIN moderates in 1 click
      const flagged = await createListingForUser(
        {
          id: DEMO_USERS.minhHust.id,
          dateOfBirth: DEMO_USERS.minhHust.dateOfBirth,
        },
        {
          title: 'Bàn học gỗ cần pass gấp',
          description: 'Ai lấy vui lòng chuyển khoản cọc trước 50k nhé',
          categoryId: 4,
          isGiveaway: false,
          isNegotiable: true,
          priceVnd: 120000,
          condition: 'GOOD',
          hanoiDistrict: 'HAI_BA_TRUNG',
          landmarkId: 1,
          meetupNote: '',
          courseCode: '',
          universityShortName: '',
          examTag: '',
          images: [],
        },
        testDb
      );
      expect(flagged.ok && flagged.data.status).toBe('PENDING_REVIEW');
      if (!flagged.ok) throw new Error('Expected flagged listing');

      const forbiddenAttempt = await moderateListingAsStaff(
        {
          listingId: flagged.data.listingId,
          decision: 'REMOVE_VIOLATION',
          reason: 'Thử gỡ bài bằng tài khoản USER',
        },
        {
          database: testDb,
          overrideIdentity: {
            id: DEMO_USERS.linhFpt.id,
            email: DEMO_USERS.linhFpt.email,
            source: 'local_demo',
          },
        }
      );
      expect(forbiddenAttempt.ok).toBe(false);
      if (!forbiddenAttempt.ok) {
        expect(forbiddenAttempt.code).toBe('FORBIDDEN');
      }

      const adminRemove = await moderateListingAsStaff(
        {
          listingId: flagged.data.listingId,
          decision: 'REMOVE_VIOLATION',
          reason: 'Nội dung yêu cầu cọc trước vi phạm quy định',
        },
        {
          database: testDb,
          overrideIdentity: {
            id: DEMO_USERS.adminHanoi.id,
            email: DEMO_USERS.adminHanoi.email,
            source: 'local_demo',
          },
        }
      );
      expect(adminRemove.ok && adminRemove.data.newStatus).toBe('REMOVED');

      // 2. Verify pg_cron Stored Procedures:
      //    - PENDING_ACCEPT > 24h -> EXPIRED_NO_RESPONSE
      //    - CONFIRMED_RESERVED > 48h -> EXPIRED_UNCONFIRMED + listing -> PAUSED_EXPIRED + stake refunded!
      const allActive = await testDb
        .select()
        .from(schema.listings)
        .where(eq(schema.listings.status, 'ACTIVE'));
      const itemA = allActive[0]!;
      const itemB = allActive[1]!;

      const baseNow = new Date('2026-12-10T02:00:00.000Z');
      const pendingAppt = await createAppointmentInDatabase(
        {
          buyerId: DEMO_USERS.linhFpt.id,
          listingId: itemA.id,
          meetupLandmarkId: 1,
          meetupScheduledAt: new Date('2026-12-10T05:00:00.000Z'),
        },
        testDb,
        baseNow
      );
      if (!pendingAppt.ok) throw new Error('Expected pendingAppt');
      await testDb.execute(
        sql`UPDATE public.meetup_appointments SET created_at = '2026-12-10T02:00:00.000Z'::timestamptz WHERE id = ${pendingAppt.data.appointmentId}::uuid`
      );

      const confirmedAppt = await createAppointmentInDatabase(
        {
          buyerId: DEMO_USERS.minhHust.id,
          listingId: itemB.id,
          meetupLandmarkId: 1,
          meetupScheduledAt: new Date('2026-12-10T04:00:00.000Z'),
          idempotencyKey: 'phase9-confirmed-stale',
          stakeCamCoin: true,
        },
        testDb,
        baseNow
      );
      if (!confirmedAppt.ok) throw new Error('Expected confirmedAppt');

      await transitionAppointmentState({
        actorUserId: itemB.sellerId,
        appointmentId: confirmedAppt.data.appointmentId,
        transition: 'ACCEPT_RESERVE',
        enableCamCoinStakeOnAccept: true,
        database: testDb,
        now: baseNow,
      });

      // Run campass_expire_stale_appointments 72 hours later
      const cronFuture = '2026-12-13T08:00:00.000Z';
      const cronOutput = extractQueryRows<{
        res: {
          expired_pending_count: number;
          expired_unconfirmed_count: number;
        };
      }>(
        await testDb.execute(
          sql`SELECT public.campass_expire_stale_appointments(${cronFuture}::timestamptz) AS res`
        )
      );
      expect(cronOutput[0]?.res.expired_pending_count).toBe(1);
      expect(cronOutput[0]?.res.expired_unconfirmed_count).toBe(1);

      const pausedListing = (
        await testDb
          .select()
          .from(schema.listings)
          .where(eq(schema.listings.id, itemB.id))
      )[0]!;
      expect(pausedListing.status).toBe('PAUSED_EXPIRED');

      // Insert expired OTP & rate_limit and verify campass_nightly_cleanup() purges them
      await testDb.insert(schema.eduOtps).values({
        userId: DEMO_USERS.minhHust.id,
        eduEmail: 'expired@sis.hust.edu.vn',
        otpHash: 'a'.repeat(64),
        expiresAt: new Date('2026-12-01T00:00:00.000Z'),
      });
      await testDb.insert(schema.rateLimits).values({
        key: 'expired_rl_key',
        count: 5,
        resetAt: new Date('2026-12-01T00:00:00.000Z'),
      });

      const cleanupRes = extractQueryRows<{
        res: { deleted_otps: number; deleted_rate_limits: number };
      }>(
        await testDb.execute(
          sql`SELECT public.campass_nightly_cleanup(${cronFuture}::timestamptz) AS res`
        )
      );
      expect(cleanupRes[0]?.res.deleted_otps).toBeGreaterThanOrEqual(1);
      expect(cleanupRes[0]?.res.deleted_rate_limits).toBeGreaterThanOrEqual(1);

      // 3. Verify Analytical Views on /admin (enforces requireRole(['ADMIN', 'MODERATOR']) in DAL)
      await expect(
        getAdminOverviewData({
          database: testDb,
          overrideIdentity: {
            id: DEMO_USERS.minhHust.id,
            email: DEMO_USERS.minhHust.email,
            source: 'local_demo',
          },
        })
      ).rejects.toMatchObject({
        code: 'FORBIDDEN',
        status: 403,
      });

      const dashboardData = await getAdminOverviewData({
        database: testDb,
        overrideIdentity: {
          id: DEMO_USERS.adminHanoi.id,
          email: DEMO_USERS.adminHanoi.email,
          source: 'local_demo',
        },
      });
      expect(dashboardData.districtAnalytics.length).toBeGreaterThanOrEqual(2);
      expect(dashboardData.landmarkAnalytics.length).toBeGreaterThanOrEqual(2);

      // 4. Verify all 3 EmailProvider flows in EMAIL_MODE=console: EDU_OTP, APPOINTMENT_REMINDER, WISHLIST_MATCH
      clearConsoleEmailsForTesting();

      // Flow A: EDU_OTP
      await sendTransactionalEmail({
        to: 'sv@sis.hust.edu.vn',
        tag: 'EDU_OTP',
        subject: '[CamPass] OTP 654321',
        html: buildEduOtpEmailHtml({
          fullName: 'Sinh Viên HUST',
          otpCode: '654321',
          eduEmail: 'sv@sis.hust.edu.vn',
        }),
      });

      // Flow B: APPOINTMENT_REMINDER (2h window)
      const reminderNow = new Date('2026-12-20T02:00:00.000Z');
      const itemC = allActive[2]!;
      const upcomingAppt = await createAppointmentInDatabase(
        {
          buyerId: DEMO_USERS.linhFpt.id,
          listingId: itemC.id,
          meetupLandmarkId: 1,
          meetupScheduledAt: new Date('2026-12-20T03:30:00.000Z'), // 1.5h later (10:30 AM VN)
          idempotencyKey: 'phase9-reminder-2h',
        },
        testDb,
        reminderNow
      );
      if (!upcomingAppt.ok) throw new Error('Expected upcomingAppt');
      await transitionAppointmentState({
        actorUserId: itemC.sellerId,
        appointmentId: upcomingAppt.data.appointmentId,
        transition: 'ACCEPT_RESERVE',
        database: testDb,
        now: reminderNow,
      });

      // ACCEPT_RESERVE đã xếp hàng sẵn `appt-rem-2h:<id>` vào Transactional Outbox;
      // gọi thêm dispatchUpcomingAppointmentReminders phải khử trùng idempotent (0 bắn đúp trực tiếp).
      const remResult = await dispatchUpcomingAppointmentReminders(
        testDb,
        reminderNow
      );
      expect(remResult.emailsDispatched).toBe(0);

      // Flow C: WISHLIST_MATCH
      await createWishlistAlertForUser(
        DEMO_USERS.namMinor17.id,
        {
          keyword: 'vat ly dai cuong',
          courseCode: 'PH1110',
          district: 'HAI_BA_TRUNG',
          maxPriceVnd: null,
        },
        testDb
      );
      await createListingForUser(
        {
          id: DEMO_USERS.minhHust.id,
          dateOfBirth: DEMO_USERS.minhHust.dateOfBirth,
        },
        {
          title: 'Giáo trình Vật lý đại cương 1 PH1110 Bách Khoa',
          description: 'Sách đẹp nguyên bìa tặng kèm bài tập giải sẵn',
          categoryId: 1,
          isGiveaway: true,
          isNegotiable: false,
          priceVnd: 0,
          condition: 'LIKE_NEW',
          hanoiDistrict: 'HAI_BA_TRUNG',
          landmarkId: 1,
          meetupNote: '',
          courseCode: 'PH1110',
          universityShortName: 'Bách Khoa HUST',
          examTag: '',
          images: [],
        },
        testDb
      );
      await dispatchPendingOutboxBatch(testDb);

      const tagsSent = new Set(
        getRecentConsoleEmailsForInspection().map((e) => e.tag)
      );
      expect(tagsSent.has('EDU_OTP')).toBe(true);
      expect(tagsSent.has('APPOINTMENT_REMINDER')).toBe(true);
      expect(tagsSent.has('WISHLIST_MATCH')).toBe(true);
    } finally {
      await pglite.close();
    }
  });
});
