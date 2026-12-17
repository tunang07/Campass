import crypto from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import { unaccent } from '@electric-sql/pglite/contrib/unaccent';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AppDatabase } from '@/db';
import { applyMigrationsToPglite } from '@/db/migrate-runner';
import * as schema from '@/db/schema';
import { DEMO_USERS, seedDatabase } from '@/db/seed';
import { moderateListingContent } from '@/lib/moderation';
import {
  buildTelegramModerationInlineKeyboard,
  processTelegramWebhookUpdate,
} from '@/modules/notifications';
import {
  applyDealCompletedMannerTemp,
  detectSybilRingInDb,
  submitAppointmentReviewForUser,
} from '@/modules/trust';

describe('Stage 6 Integration — Local Subgraph Conductance Φ(S) < 0.25 (Lollipop Sybil Defense), Expanded Moderation & 1-Tap Telegram Admin Callback', () => {
  let pglite: PGlite;
  let testDb: AppDatabase;

  beforeAll(async () => {
    pglite = new PGlite({ extensions: { pg_trgm, unaccent } });
    testDb = drizzle(pglite, { schema }) as unknown as AppDatabase;
    await applyMigrationsToPglite(pglite);
    await seedDatabase(testDb);
  }, 45_000);

  afterAll(async () => {
    await pglite?.close();
  });

  async function createQuickUser(prefix: string): Promise<string> {
    const id = crypto.randomUUID();
    const tag = `${prefix}_${crypto.randomBytes(3).toString('hex')}`;
    await testDb.insert(schema.users).values({
      id,
      username: tag,
      email: `${tag}@gmail.com`,
      fullName: `Member ${tag}`,
      dateOfBirth: '2003-06-15',
      persona: 'UNIVERSITY_STUDENT',
      hanoiDistrict: 'HAI_BA_TRUNG',
      primaryLandmarkId: 1,
    });
    return id;
  }

  async function createCompletedDeal(
    buyerId: string,
    sellerId: string,
    priceVnd = 250_000
  ): Promise<string> {
    const listingId = crypto.randomUUID();
    const apptId = crypto.randomUUID();
    const suffix = crypto.randomBytes(3).toString('hex');
    const ts = new Date('2026-12-20T06:00:00.000Z');

    await testDb.insert(schema.listings).values({
      id: listingId,
      sellerId,
      categoryId: 1,
      title: `Sách test ${suffix}`,
      searchText: `sach test ${suffix}`,
      slug: `st6-${suffix}`,
      description: 'Mô tả sách kiểm thử chống Sybil.',
      priceVnd,
      isGiveaway: false,
      condition: 'GOOD',
      hanoiDistrict: 'HAI_BA_TRUNG',
      landmarkId: 1,
      status: 'PASSED',
      images: [],
    });

    await testDb.insert(schema.meetupAppointments).values({
      id: apptId,
      appointmentCode: `S6-${suffix.toUpperCase()}`,
      listingId,
      buyerId,
      sellerId,
      agreedReferencePriceVnd: priceVnd,
      status: 'COMPLETED_PASSED',
      meetupLandmarkId: 1,
      meetupScheduledAt: ts,
      completedAt: ts,
      idempotencyKey: `st6:${apptId}`,
      createdAt: ts,
      updatedAt: ts,
    });

    return apptId;
  }

  it('catches Lollipop Sybil Cluster (4 clones + 1 cover edge into large honest graph: Φ(S) < 0.25) while sparing active honest triangles (Φ(S) >= 0.25)', async () => {
    const now = new Date('2026-12-20T07:00:00.000Z');

    // 1. Build an honest 6-user campus graph
    const realUsers = await Promise.all([
      createQuickUser('real1'),
      createQuickUser('real2'),
      createQuickUser('real3'),
      createQuickUser('real4'),
      createQuickUser('real5'),
      createQuickUser('real6'),
    ]);
    await createCompletedDeal(realUsers[0]!, realUsers[1]!);
    await createCompletedDeal(realUsers[1]!, realUsers[2]!);
    await createCompletedDeal(realUsers[2]!, realUsers[3]!);
    await createCompletedDeal(realUsers[3]!, realUsers[4]!);
    await createCompletedDeal(realUsers[4]!, realUsers[5]!);

    // 2. Build 4 Sybil clones {sA, sB, sC, sD} attached to realUsers[0] via 1 cover deal ("Lollipop stem")
    const [sA, sB, sC, sD] = await Promise.all([
      createQuickUser('sybil_a'),
      createQuickUser('sybil_b'),
      createQuickUser('sybil_c'),
      createQuickUser('sybil_d'),
    ]);
    await createCompletedDeal(sA, realUsers[0]!, 30_000); // Cover deal connecting into 10-node component!
    await createCompletedDeal(sA, sB);
    await createCompletedDeal(sB, sC);
    await createCompletedDeal(sC, sD);
    await createCompletedDeal(sB, sD);
    const lollipopClosingApptId = await createCompletedDeal(sD, sA);

    const sybilProbe = await detectSybilRingInDb(testDb, {
      userU: sD,
      userV: sA,
      excludeAppointmentId: lollipopClosingApptId,
      now,
    });
    expect(sybilProbe.isSybilRing).toBe(true);
    expect(sybilProbe.conductance).toBeDefined();
    expect(sybilProbe.conductance!).toBeLessThan(0.25);

    const tempRes = await applyDealCompletedMannerTemp(
      {
        appointmentId: lollipopClosingApptId,
        buyerId: sD,
        sellerId: sA,
        priceVnd: 250_000,
        now,
      },
      testDb
    );
    expect(tempRes.sybilRingSuppressed).toBe(true);
    expect(tempRes.buyer.deltaCelsius).toBe(0);

    // Mutual 5-star review inside Sybil ring does NOT inflate trustScore
    const beforeScoreRows = await testDb
      .select({ trustScore: schema.users.trustScore })
      .from(schema.users)
      .where(eq(schema.users.id, sA));
    const reviewRes = await submitAppointmentReviewForUser(
      sD,
      {
        appointmentId: lollipopClosingApptId,
        rating: 5,
        isOnTime: true,
        comment: 'Review bơm điểm chéo giữa các acc clone',
      },
      testDb,
      now
    );
    expect(reviewRes.ok).toBe(true);
    const afterScoreRows = await testDb
      .select({ trustScore: schema.users.trustScore })
      .from(schema.users)
      .where(eq(schema.users.id, sA));
    expect(afterScoreRows[0]?.trustScore).toBe(beforeScoreRows[0]?.trustScore);

    // 3. Active Honest Campus Triangle: {hX, hY, hZ} where each has 2 normal deals with outsiders (Φ = 6/12 = 0.50 >= 0.25)
    const [hX, hY, hZ] = await Promise.all([
      createQuickUser('honest_x'),
      createQuickUser('honest_y'),
      createQuickUser('honest_z'),
    ]);
    await createCompletedDeal(hX, realUsers[0]!);
    await createCompletedDeal(hX, realUsers[1]!);
    await createCompletedDeal(hY, realUsers[2]!);
    await createCompletedDeal(hY, realUsers[3]!);
    await createCompletedDeal(hZ, realUsers[4]!);
    await createCompletedDeal(hZ, realUsers[5]!);

    await createCompletedDeal(hX, hY);
    await createCompletedDeal(hY, hZ);
    const honestTriangleApptId = await createCompletedDeal(hZ, hX);

    const honestProbe = await detectSybilRingInDb(testDb, {
      userU: hZ,
      userV: hX,
      excludeAppointmentId: honestTriangleApptId,
      now,
    });
    expect(honestProbe.isSybilRing).toBe(false);
    expect(honestProbe.conductance).toBeGreaterThanOrEqual(0.25);
  });

  it('blocks gambling/mule bank accounts & fake IELTS certs while executing 1-tap Telegram Admin inline moderation with strict RBAC', async () => {
    expect(
      moderateListingContent({
        title: 'Cho thuê tài khoản ngân hàng và thẻ ATM giá cao',
        description: 'Nhận tiền nhanh trong ngày',
      }).verdict
    ).toBe('HARD_BLOCK');

    expect(
      moderateListingContent({
        title: 'Nhận làm chứng chỉ IELTS giả bao hậu kiểm',
        description: 'Giao tận nơi',
      }).verdict
    ).toBe('HARD_BLOCK');

    expect(
      moderateListingContent({
        title: 'Pass AirPods Pro 2 chính hãng còn hộp',
        description: 'Hẹn xem tại cổng trường Bách Khoa',
      }).verdict
    ).toBe('ALLOW');

    // Seed active listing & test 1-tap Telegram callback moderation
    const targetRows = await testDb
      .select()
      .from(schema.listings)
      .where(eq(schema.listings.status, 'ACTIVE'))
      .limit(1);
    const targetListing = targetRows[0]!;
    const keyboard = buildTelegramModerationInlineKeyboard(targetListing.id);
    expect(keyboard.inline_keyboard[0]).toHaveLength(3);

    const mockFetch: typeof fetch = async () =>
      new Response(JSON.stringify({ ok: true, result: { message_id: 1 } }), {
        status: 200,
      });

    // Unauthorized Telegram user -> MODERATION_FORBIDDEN
    const unauthCb = await processTelegramWebhookUpdate(
      {
        callback_query: {
          id: 'cb-unauth-1',
          from: { id: 999888777 },
          data: `mod:HIDE_LISTING:${targetListing.id}`,
        },
      },
      { database: testDb, fetchImpl: mockFetch }
    );
    expect(unauthCb.action).toBe('MODERATION_FORBIDDEN');

    // Link adminHanoi to Telegram chatId 111222333 -> MODERATION_APPLIED
    await testDb.insert(schema.notificationChannels).values({
      userId: DEMO_USERS.adminHanoi.id,
      channelType: 'TELEGRAM',
      destination: '111222333',
      isActive: true,
    });

    const hideCb = await processTelegramWebhookUpdate(
      {
        callback_query: {
          id: 'cb-admin-hide',
          from: { id: 111222333 },
          data: `mod:HIDE_LISTING:${targetListing.id}`,
        },
      },
      { database: testDb, fetchImpl: mockFetch }
    );
    expect(hideCb.action).toBe('MODERATION_APPLIED');

    const hiddenListing = await testDb
      .select({ status: schema.listings.status })
      .from(schema.listings)
      .where(eq(schema.listings.id, targetListing.id));
    expect(hiddenListing[0]?.status).toBe('HIDDEN_REPORTED');

    // Restore 1-tap
    const restoreCb = await processTelegramWebhookUpdate(
      {
        callback_query: {
          id: 'cb-admin-restore',
          from: { id: 111222333 },
          data: `mod:APPROVE_RESTORE:${targetListing.id}`,
        },
      },
      { database: testDb, fetchImpl: mockFetch }
    );
    expect(restoreCb.action).toBe('MODERATION_APPLIED');

    const restoredListing = await testDb
      .select({ status: schema.listings.status })
      .from(schema.listings)
      .where(eq(schema.listings.id, targetListing.id));
    expect(restoredListing[0]?.status).toBe('ACTIVE');
  });
});
