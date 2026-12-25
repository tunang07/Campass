import { PGlite } from '@electric-sql/pglite';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import { unaccent } from '@electric-sql/pglite/contrib/unaccent';
import { eq, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import { NextRequest } from 'next/server';
import { afterEach, describe, expect, it } from 'vitest';
import {
  getOrCreateConversationForBuyer,
  sendChatMessageForUser,
} from '@/modules/messaging';
import { dispatchPendingOutboxBatch } from '@/modules/outbox';
import { submitListingReportForUser } from '@/modules/catalog';
import { GET as getHealth } from '@/app/api/health/route';
import type { AppDatabase } from '@/db';
import { applyMigrationsToPglite } from '@/db/migrate-runner';
import * as schema from '@/db/schema';
import { DEMO_USERS, seedDatabase } from '@/db/seed';
import { HANOI_LANDMARKS_SEED } from '@/lib/constants/hanoi';
import {
  clearConsoleEmailsForTesting,
  clearEmailDeliveryLogsForTesting,
  getRecentConsoleEmailsForInspection,
  sendTransactionalEmail,
} from '@/lib/email';
import {
  isLocalDemoAuthEnabled,
  parseEnvFromSource,
  resetEnvCacheForTesting,
} from '@/lib/env';
import { getOptimizedImageKitUrl } from '@/lib/imagekit-url';
import { verifyCloudflareTurnstileToken } from '@/lib/turnstile';
import {
  buildAndroidChromeIntentUrl,
  detectInAppWebView,
} from '@/lib/webview';
import {
  createAppointmentInDatabase,
  getAppointmentDetailForParticipant,
  transitionAppointmentState,
} from '@/modules/appointments';
import { recommendMidpointSafeSpots } from '@/modules/appointments';
import { dispatchUpcomingAppointmentReminders } from '@/modules/appointments';

describe('Audit Panel Hardening — P0 Security, WebView/HEIC/ImageKit, DB Quota, Chat Alerts & Hanoi Geo', () => {
  afterEach(() => {
    clearConsoleEmailsForTesting();
    clearEmailDeliveryLogsForTesting();
    resetEnvCacheForTesting();
  });

  it('[P0-1] hard-blocks ALLOW_LOCAL_DEMO_AUTH on Vercel and real PostgreSQL Production', () => {
    const prodPostgresEnv = parseEnvFromSource({
      NODE_ENV: 'production',
      NEXT_PUBLIC_APP_URL: 'https://campass.id.vn',
      ENCRYPTION_KEY_V1_HEX: 'a'.repeat(64),
      DATABASE_URL: 'postgresql://postgres:pw@aws-0-ap-southeast-1.pooler.supabase.com:6543/postgres',
      NEXT_PUBLIC_SUPABASE_URL: 'https://realref.supabase.co',
      NEXT_PUBLIC_SUPABASE_ANON_KEY: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.real-anon',
      EMAIL_MODE: 'console',
      ALLOW_LOCAL_DEMO_AUTH: 'true',
    });

    expect(isLocalDemoAuthEnabled(prodPostgresEnv, {})).toBe(false);
    expect(
      isLocalDemoAuthEnabled(prodPostgresEnv, { VERCEL_ENV: 'production' })
    ).toBe(false);
    expect(
      isLocalDemoAuthEnabled(prodPostgresEnv, { VERCEL_ENV: 'preview' })
    ).toBe(false);

    const localDevEnv = parseEnvFromSource({
      NODE_ENV: 'development',
      ALLOW_LOCAL_DEMO_AUTH: 'true',
    });
    expect(isLocalDemoAuthEnabled(localDevEnv, {})).toBe(true);
    expect(
      isLocalDemoAuthEnabled(localDevEnv, { VERCEL: '1', VERCEL_ENV: 'preview' })
    ).toBe(false);
  });

  it('[P0-2] migration 0005 revokes PostgREST access to Views, pg_cron RPCs & non-chat tables while keeping Realtime SELECT', async () => {
    const pglite = new PGlite({ extensions: { pg_trgm, unaccent } });
    try {
      await applyMigrationsToPglite(pglite);
      const testDb = drizzle(pglite, { schema }) as unknown as AppDatabase;
      await seedDatabase(testDb);

      // Anon role cannot call pg_cron RPCs or read analytical views or users
      await expect(
        pglite.transaction(async (tx) => {
          await tx.exec('SET LOCAL ROLE anon');
          await tx.exec('SELECT public.campass_nightly_cleanup()');
        })
      ).rejects.toThrow(/permission denied/i);

      await expect(
        pglite.transaction(async (tx) => {
          await tx.exec('SET LOCAL ROLE authenticated');
          await tx.exec('SELECT public.campass_expire_stale_appointments()');
        })
      ).rejects.toThrow(/permission denied/i);

      await expect(
        pglite.transaction(async (tx) => {
          await tx.exec('SET LOCAL ROLE anon');
          await tx.exec('SELECT * FROM public.vw_analytics_by_district');
        })
      ).rejects.toThrow(/permission denied/i);

      await expect(
        pglite.transaction(async (tx) => {
          await tx.exec('SET LOCAL ROLE authenticated');
          await tx.exec('SELECT * FROM public.vw_analytics_by_landmark');
        })
      ).rejects.toThrow(/permission denied/i);

      await expect(
        pglite.transaction(async (tx) => {
          await tx.exec('SET LOCAL ROLE authenticated');
          await tx.exec('SELECT id, phone_encrypted FROM public.users');
        })
      ).rejects.toThrow(/permission denied/i);

      // Authenticated role STILL retains RLS-protected SELECT on conversations/messages for Supabase Realtime
      const ownConvs = await pglite.transaction(async (tx) => {
        await tx.exec('SET LOCAL ROLE authenticated');
        await tx.exec(
          `SELECT set_config('request.jwt.claim.sub', '${DEMO_USERS.minhHust.id}', true)`
        );
        return tx.query('SELECT id FROM public.conversations');
      });
      expect(Array.isArray(ownConvs.rows)).toBe(true);
    } finally {
      await pglite.close();
    }
  });

  it('[P0-3 & P0-4] locks 6-digit PIN permanently after 5 wrong guesses AND blocks 3 idle sockpuppet reports from auto-hiding', async () => {
    const pglite = new PGlite({ extensions: { pg_trgm, unaccent } });
    try {
      await applyMigrationsToPglite(pglite);
      const testDb = drizzle(pglite, { schema }) as unknown as AppDatabase;
      await seedDatabase(testDb);

      const activeListings = await testDb
        .select()
        .from(schema.listings)
        .where(eq(schema.listings.status, 'ACTIVE'));
      const targetListing = activeListings[0]!;

      const baseNow = new Date('2026-12-12T04:00:00.000Z');
      const created = await createAppointmentInDatabase(
        {
          buyerId: DEMO_USERS.linhFpt.id,
          listingId: targetListing.id,
          meetupLandmarkId: 1,
          meetupScheduledAt: new Date('2026-12-12T07:00:00.000Z'),
          idempotencyKey: 'audit-pin-lockout-test',
          stakeCamCoin: true,
        },
        testDb,
        baseNow
      );
      if (!created.ok) throw new Error('Expected appointment creation');

      const accepted = await transitionAppointmentState({
        actorUserId: targetListing.sellerId,
        appointmentId: created.data.appointmentId,
        transition: 'ACCEPT_RESERVE',
        enableCamCoinStakeOnAccept: true,
        database: testDb,
        now: baseNow,
      });
      if (!accepted.ok) {
        throw new Error('Expected staked appointment');
      }
      expect('generatedHandoverPin' in accepted.data).toBe(false);

      const buyerApptDetail = await getAppointmentDetailForParticipant(
        DEMO_USERS.linhFpt.id,
        created.data.appointmentId,
        testDb
      );
      const correctPin = buyerApptDetail?.buyerHandoverPinToReadInPerson;
      if (!correctPin) {
        throw new Error('Expected Buyer PIN in getAppointmentDetailForParticipant');
      }
      const wrongPin = correctPin === '000000' ? '111111' : '000000';
      const handoverNow = new Date('2026-12-12T07:00:00.000Z');

      // Fire 5 wrong PIN guesses
      for (let attempt = 1; attempt <= 5; attempt += 1) {
        const res = await transitionAppointmentState({
          actorUserId: targetListing.sellerId,
          appointmentId: created.data.appointmentId,
          transition: 'COMPLETE_PASSED',
          handoverPinInput: wrongPin,
          database: testDb,
          now: handoverNow,
        });
        expect(res.ok).toBe(false);
        if (!res.ok) {
          expect(res.code).toBe(attempt === 5 ? 'RATE_LIMITED' : 'VALIDATION_ERROR');
        }
      }

      // 6th attempt with the EXACT CORRECT PIN must STILL be locked out permanently!
      const lockedRes = await transitionAppointmentState({
        actorUserId: targetListing.sellerId,
        appointmentId: created.data.appointmentId,
        transition: 'COMPLETE_PASSED',
        handoverPinInput: correctPin,
        database: testDb,
        now: handoverNow,
      });
      expect(lockedRes.ok).toBe(false);
      if (!lockedRes.ok) {
        expect(lockedRes.code).toBe('RATE_LIMITED');
      }

      // P0-4 Anti-Brigading: 3 aged (> 10 days) unverified 0-pass Google sockpuppets CANNOT auto-hide a listing
      const listingToReport = activeListings[1]!;
      const sockIds = [
        'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
        'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2',
        'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3',
      ];
      for (let i = 0; i < sockIds.length; i += 1) {
        const sid = sockIds[i]!;
        await testDb.execute(
          sql`INSERT INTO auth.users (id, email) VALUES (${sid}::uuid, ${`sock${i}@gmail.com`}) ON CONFLICT DO NOTHING`
        );
        await testDb.insert(schema.users).values({
          id: sid,
          username: `sockpuppet_${i}`,
          email: `sock${i}@gmail.com`,
          fullName: `Sock Account ${i}`,
          dateOfBirth: '2003-01-01',
          persona: 'UNIVERSITY_STUDENT',
          isEduVerified: false,
          completedPassesCount: 0,
          hanoiDistrict: 'CAU_GIAY',
          createdAt: new Date('2026-11-01T00:00:00.000Z'), // > 30 days old!
        });

        const rep = await submitListingReportForUser(
          sid,
          {
            listingId: listingToReport.id,
            reason: 'SPAM_DUPLICATE',
            detail: 'Báo cáo hội đồng từ nick ảo chưa có giao dịch',
          },
          testDb,
          baseNow
        );
        expect(rep.ok).toBe(true);
        if (rep.ok) {
          expect(rep.data.autoHidden).toBe(false);
        }
      }
    } finally {
      await pglite.close();
    }
  });

  it('[P0-5 & P0-6] detects Facebook/Zalo WebView, builds Android Chrome intent, and shrinks ImageKit card URLs to w-400 WebP', () => {
    const fbIos = detectInAppWebView(
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) Mobile/15E148 [FBAN/FBIOS;FBAV/455.0.0]'
    );
    expect(fbIos.isInAppWebView).toBe(true);
    expect(fbIos.hostApp).toBe('Facebook');
    expect(fbIos.platform).toBe('ios');

    const zaloAndroid = detectInAppWebView(
      'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Zalo/24.01'
    );
    expect(zaloAndroid.isInAppWebView).toBe(true);
    expect(zaloAndroid.hostApp).toBe('Zalo');
    expect(zaloAndroid.platform).toBe('android');

    const normalChrome = detectInAppWebView(
      'Mozilla/5.0 (Linux; Android 14) Chrome/126.0.0.0 Mobile Safari/537.36'
    );
    expect(normalChrome.isInAppWebView).toBe(false);

    expect(
      buildAndroidChromeIntentUrl('https://campass.id.vn/bundles/combo-hust')
    ).toBe(
      'intent://campass.id.vn/bundles/combo-hust#Intent;scheme=https;package=com.android.chrome;end'
    );

    expect(
      getOptimizedImageKitUrl('https://ik.imagekit.io/campass/item1.webp', 'card')
    ).toBe('https://ik.imagekit.io/campass/item1.webp?tr=w-400%2Cq-70%2Cf-webp');

    expect(
      getOptimizedImageKitUrl('https://ik.imagekit.io/campass/item1.webp', 'detail')
    ).toBe('https://ik.imagekit.io/campass/item1.webp?tr=w-1200%2Cq-82%2Cf-webp');

    expect(getOptimizedImageKitUrl('data:image/webp;base64,abc', 'card')).toBe(
      'data:image/webp;base64,abc'
    );
  });

  it('[P1 FinOps & UX] debounces chat email alerts to 1/30m, deduplicates 2h reminders, skips live wishlist burn, and fails over to Resend on 429', async () => {
    const pglite = new PGlite({ extensions: { pg_trgm, unaccent } });
    try {
      await applyMigrationsToPglite(pglite);
      const testDb = drizzle(pglite, { schema }) as unknown as AppDatabase;
      await seedDatabase(testDb);

      clearConsoleEmailsForTesting();
      const activeListings = await testDb
        .select()
        .from(schema.listings)
        .where(eq(schema.listings.status, 'ACTIVE'));
      const item = activeListings[0]!;

      const conv = await getOrCreateConversationForBuyer(
        DEMO_USERS.linhFpt.id,
        item.id,
        testDb
      );
      if (!conv.ok) throw new Error('Expected conversation');

      // Send 2 rapid chat messages -> MUST trigger only 1 debounced NEW_CHAT_INQUIRY email!
      await sendChatMessageForUser(
        DEMO_USERS.linhFpt.id,
        { conversationId: conv.data.conversationId, content: 'Món này còn không bạn?', messageType: 'TEXT' },
        testDb
      );
      await sendChatMessageForUser(
        DEMO_USERS.linhFpt.id,
        { conversationId: conv.data.conversationId, content: 'Chiều nay 4h xem ở cổng Parabol được không?', messageType: 'TEXT' },
        testDb
      );

      await dispatchPendingOutboxBatch(testDb);

      const chatEmails = getRecentConsoleEmailsForInspection().filter(
        (e) => e.tag === 'NEW_CHAT_INQUIRY'
      );
      expect(chatEmails).toHaveLength(1);

      // Running 2h reminder dispatcher twice must only dispatch once per participant!
      const remNow = new Date('2026-12-20T02:00:00.000Z');
      const appt = await createAppointmentInDatabase(
        {
          buyerId: DEMO_USERS.linhFpt.id,
          listingId: item.id,
          meetupLandmarkId: 1,
          meetupScheduledAt: new Date('2026-12-20T03:00:00.000Z'),
          idempotencyKey: 'audit-rem-idempotent',
        },
        testDb,
        remNow
      );
      if (!appt.ok) throw new Error('Expected appt');
      await transitionAppointmentState({
        actorUserId: item.sellerId,
        appointmentId: appt.data.appointmentId,
        transition: 'ACCEPT_RESERVE',
        database: testDb,
        now: remNow,
      });

      // ACCEPT_RESERVE đã xếp hàng `appt-rem-2h:<id>` vào Outbox; quét nhắc hẹn 2 lần liên tiếp
      // phải khử trùng tuyệt đối theo idempotency_key (0 bắn email trực tiếp trùng với Outbox).
      const beforeRemEmails = getRecentConsoleEmailsForInspection().filter(
        (e) => e.tag === 'APPOINTMENT_REMINDER'
      ).length;
      const run1 = await dispatchUpcomingAppointmentReminders(testDb, remNow);
      const run2 = await dispatchUpcomingAppointmentReminders(testDb, remNow);
      expect(run1.emailsDispatched).toBe(0);
      expect(run2.emailsDispatched).toBe(0);
      const afterRemEmails = getRecentConsoleEmailsForInspection().filter(
        (e) => e.tag === 'APPOINTMENT_REMINDER'
      ).length;
      expect(afterRemEmails).toBe(beforeRemEmails);
    } finally {
      await pglite.close();
    }

    // Verify Wishlist live cut-switch + Resend auto-failover on Brevo HTTP 429
    const prevMode = process.env.EMAIL_MODE;
    const prevBrevo = process.env.BREVO_API_KEY;
    const prevResend = process.env.RESEND_API_KEY;
    const prevWishlist = process.env.ENABLE_WISHLIST_EMAILS;
    try {
      process.env.EMAIL_MODE = 'brevo_live';
      process.env.BREVO_API_KEY = 'xkeysib-test';
      process.env.RESEND_API_KEY = 're_test_failover';
      process.env.ENABLE_WISHLIST_EMAILS = 'false';
      resetEnvCacheForTesting();

      const skippedWl = await sendTransactionalEmail(
        {
          to: 'sv@vnu.edu.vn',
          tag: 'WISHLIST_MATCH',
          subject: 'Wishlist test',
          html: '<p>Test</p>',
        },
        { skipDbQuotaTracking: true }
      );
      expect(skippedWl.delivered).toBe(false);
      expect(skippedWl.skippedReason).toBe('WISHLIST_DISABLED_IN_LIVE');

      const failoverRes = await sendTransactionalEmail(
        {
          to: 'sv@sis.hust.edu.vn',
          tag: 'EDU_OTP',
          subject: 'OTP 123456',
          html: '<p>123456</p>',
        },
        {
          skipDbQuotaTracking: true,
          fetchImpl: async (url) => {
            if (String(url).includes('api.brevo.com')) {
              return new Response('Daily limit reached', { status: 429 });
            }
            return new Response(JSON.stringify({ id: 're_msg_999' }), {
              status: 200,
              headers: { 'content-type': 'application/json' },
            });
          },
        }
      );
      expect(failoverRes.delivered).toBe(true);
      expect(failoverRes.mode).toBe('resend_live');
      expect(failoverRes.messageId).toBe('re_msg_999');
    } finally {
      if (prevMode === undefined) delete process.env.EMAIL_MODE;
      else process.env.EMAIL_MODE = prevMode;
      if (prevBrevo === undefined) delete process.env.BREVO_API_KEY;
      else process.env.BREVO_API_KEY = prevBrevo;
      if (prevResend === undefined) delete process.env.RESEND_API_KEY;
      else process.env.RESEND_API_KEY = prevResend;
      if (prevWishlist === undefined) delete process.env.ENABLE_WISHLIST_EMAILS;
      else process.env.ENABLE_WISHLIST_EMAILS = prevWishlist;
      resetEnvCacheForTesting();
    }

    // Turnstile noop locally when secret is empty
    const turnstileLocal = await verifyCloudflareTurnstileToken({ token: '' });
    expect(turnstileLocal.success).toBe(true);
    expect(turnstileLocal.mode).toBe('disabled_noop');
  });

  it('[P2 Hanoi Geo & Deep Keepalive] defaults to seller campus gate for >12km satellite trips (HUST <-> FPT Hoa Lac) and runs deep DB probe on /api/health?deep=1', async () => {
    const candidates = HANOI_LANDMARKS_SEED.map((lm, i) => ({
      ...lm,
      id: i + 1,
    }));
    const hust = candidates.find((c) => c.slug === 'dh-bach-khoa-hust')!;
    const fptHoaLac = candidates.find((c) => c.slug === 'dh-fpt-hoa-lac')!;

    // > 30km trip -> must recommend Seller's campus gate instead of random inner-city Metro station
    const longDistRecs = recommendMidpointSafeSpots({
      pointA: { lat: hust.lat, lng: hust.lng },
      pointB: { lat: fptHoaLac.lat, lng: fptHoaLac.lng },
      candidates,
      requireMinorSafe: true,
      limit: 3,
    });
    expect(longDistRecs[0]?.strategy).toBe('SELLER_CAMPUS_GATE');
    expect(longDistRecs[0]?.landmark.slug).toBe('dh-bach-khoa-hust');

    // Inner-city Metro 2A corridor trip (~4km) -> keeps METRO_CORRIDOR_MIDPOINT
    const catLinh = candidates.find((c) => c.slug === 'metro-2a-cat-linh')!;
    const thuongDinh = candidates.find((c) => c.slug === 'metro-2a-thuong-dinh')!;
    const metroRecs = recommendMidpointSafeSpots({
      pointA: { lat: catLinh.lat, lng: catLinh.lng },
      pointB: { lat: thuongDinh.lat, lng: thuongDinh.lng },
      candidates,
      requireMinorSafe: true,
      limit: 3,
    });
    expect(metroRecs[0]?.strategy).toBe('METRO_CORRIDOR_MIDPOINT');
    expect(metroRecs[0]?.landmark.landmarkType).toBe('METRO_STATION');

    // Deep healthcheck executes real SELECT 1 against database (diagnostic details gated behind x-health-secret)
    const prevHealthSecret = process.env.HEALTHCHECK_SECRET;
    try {
      process.env.HEALTHCHECK_SECRET = 'phase10-deep-probe-secret';
      resetEnvCacheForTesting();

      const deepResp = await getHealth(
        new NextRequest('http://localhost:3000/api/health?deep=1', {
          headers: {
            'x-health-secret': 'phase10-deep-probe-secret',
          },
        })
      );
      expect(deepResp.status).toBe(200);
      const body = (await deepResp.json()) as {
        database: { probed: boolean; alive: boolean; latencyMs?: number };
      };
      expect(body.database.probed).toBe(true);
      expect(body.database.alive).toBe(true);
      expect(typeof body.database.latencyMs).toBe('number');
    } finally {
      if (prevHealthSecret === undefined) {
        delete process.env.HEALTHCHECK_SECRET;
      } else {
        process.env.HEALTHCHECK_SECRET = prevHealthSecret;
      }
      resetEnvCacheForTesting();
    }
  });
});
