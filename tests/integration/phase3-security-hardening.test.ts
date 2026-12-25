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
import { requireUser } from '@/lib/dal/auth';
import { scrubSentryEvent, type SentryErrorEvent } from '@/lib/sentry';
import { getBundleDetailBySlug } from '@/modules/bundles';
import {
  claimFlashGiveawayInDomain,
  submitPriceOfferForBuyer,
} from '@/modules/catalog';
import { completeOnboardingForIdentity } from '@/modules/identity';
import { sendChatMessageForUser } from '@/modules/messaging';
import { getListingDetailBySlug } from '@/modules/search';
import { submitAppointmentReviewForUser } from '@/modules/trust';

describe('Phase 3 Zero-Trust Security — Insert-Only Onboarding, DTO Stripping, Anti-Fraud & Sentry Scrubber', () => {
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

  it('locks completeOnboardingForIdentity to insert-only (blocks MINOR_16_17 -> ADULT_18_PLUS DOB overwrite)', async () => {
    const now = new Date('2026-12-26T04:00:00.000Z');
    const minorId = crypto.randomUUID();
    const email = `minor_${crypto.randomBytes(3).toString('hex')}@cva.edu.vn`;

    const first = await completeOnboardingForIdentity(
      { id: minorId, email },
      {
        username: `minor_${crypto.randomBytes(2).toString('hex')}`,
        fullName: 'Học Sinh 17 Tuổi',
        dateOfBirth: '2009-05-10',
        persona: 'HIGH_SCHOOL_STUDENT',
        hanoiDistrict: 'HAI_BA_TRUNG',
        primaryLandmarkId: 1,
        acceptTerms: true,
      },
      testDb,
      now
    );
    expect(first.ok).toBe(true);
    if (first.ok) {
      expect(first.data.ageTier).toBe('MINOR_16_17');
    }

    // Attempting to re-run onboarding with an adult DOB MUST fail with CONFLICT
    const secondAttempt = await completeOnboardingForIdentity(
      { id: minorId, email },
      {
        username: `adult_bypass_${crypto.randomBytes(2).toString('hex')}`,
        fullName: 'Học Sinh 17 Tuổi',
        dateOfBirth: '2000-01-01',
        persona: 'UNIVERSITY_STUDENT',
        hanoiDistrict: 'HAI_BA_TRUNG',
        primaryLandmarkId: 1,
        acceptTerms: true,
      },
      testDb,
      now
    );
    expect(secondAttempt.ok).toBe(false);
    if (!secondAttempt.ok) {
      expect(secondAttempt.code).toBe('CONFLICT');
    }

    const dbRow = (
      await testDb
        .select({ dateOfBirth: schema.users.dateOfBirth })
        .from(schema.users)
        .where(eq(schema.users.id, minorId))
        .limit(1)
    )[0];
    expect(dbRow?.dateOfBirth).toBe('2009-05-10');
  });

  it('strips phoneEncrypted, bankAccountEncrypted, sellerDateOfBirth, and autoAcceptFloorPriceVnd from DAL & public DTOs', async () => {
    const dalUser = await requireUser({
      database: testDb,
      overrideIdentity: {
        id: DEMO_USERS.minhHust.id,
        email: DEMO_USERS.minhHust.email,
        source: 'local_demo',
      },
    });
    expect('phoneEncrypted' in dalUser).toBe(false);
    expect('bankAccountEncrypted' in dalUser).toBe(false);
    expect(typeof dalUser.hasPhoneOnFile).toBe('boolean');
    expect(typeof dalUser.hasPayoutBankOnFile).toBe('boolean');

    const [sampleListing] = await testDb
      .select({ slug: schema.listings.slug })
      .from(schema.listings)
      .limit(1);
    const listingDetail = await getListingDetailBySlug(
      sampleListing!.slug,
      testDb
    );
    expect(listingDetail).not.toBeNull();
    expect('sellerDateOfBirth' in (listingDetail ?? {})).toBe(false);
    expect(typeof listingDetail?.sellerIsMinor1617).toBe('boolean');

    const [sampleBundle] = await testDb
      .select({ slug: schema.listingBundles.slug })
      .from(schema.listingBundles)
      .limit(1);
    const bundleDetail = await getBundleDetailBySlug(
      sampleBundle!.slug,
      testDb
    );
    expect(bundleDetail).not.toBeNull();
    for (const item of bundleDetail?.items ?? []) {
      expect('autoAcceptFloorPriceVnd' in item).toBe(false);
      expect('searchText' in item).toBe(false);
    }
  });

  it('forbids forged system chat messageTypes and blocks floor-price probing after AUTO_ACCEPTED offer', async () => {
    const now = new Date('2026-12-26T04:00:00.000Z');
    const listingId = crypto.randomUUID();
    const [cat] = await testDb.select().from(schema.categories).limit(1);
    await testDb.insert(schema.listings).values({
      id: listingId,
      sellerId: DEMO_USERS.minhHust.id,
      categoryId: cat!.id,
      title: 'Đèn học LED cảm ứng chống cận (test offer oracle)',
      searchText: 'den hoc led cam ung chong can test offer oracle',
      slug: `den-hoc-oracle-${crypto.randomBytes(3).toString('hex')}`,
      description: 'Đèn học còn rất mới, tặng kèm dây nguồn đầy đủ.',
      priceVnd: 200_000,
      autoAcceptFloorPriceVnd: 180_000,
      isGiveaway: false,
      isNegotiable: true,
      condition: 'LIKE_NEW',
      hanoiDistrict: 'HAI_BA_TRUNG',
      landmarkId: 1,
      status: 'ACTIVE',
    });

    const firstOffer = await submitPriceOfferForBuyer({
      buyerId: DEMO_USERS.linhFpt.id,
      input: {
        listingId,
        discountPercent: 5,
        idempotencyKey: crypto.randomUUID(),
      },
      database: testDb,
      now,
    });
    expect(firstOffer.ok).toBe(true);
    if (firstOffer.ok) {
      expect(firstOffer.data.status).toBe('AUTO_ACCEPTED');
    }

    // Probing -10% after AUTO_ACCEPTED within 24h MUST be blocked with CONFLICT
    const probeOffer = await submitPriceOfferForBuyer({
      buyerId: DEMO_USERS.linhFpt.id,
      input: {
        listingId,
        discountPercent: 10,
        idempotencyKey: crypto.randomUUID(),
      },
      database: testDb,
      now: new Date(now.getTime() + 60_000),
    });
    expect(probeOffer.ok).toBe(false);
    if (!probeOffer.ok) {
      expect(probeOffer.code).toBe('CONFLICT');
    }

    const [conv] = await testDb
      .select({ id: schema.conversations.id })
      .from(schema.conversations)
      .where(eq(schema.conversations.listingId, listingId))
      .limit(1);

    // Client attempting to inject a system PRICE_OFFER / MEETUP_PROPOSAL chat message MUST fail validation
    const forgedMsg = await sendChatMessageForUser(
      DEMO_USERS.linhFpt.id,
      {
        conversationId: conv!.id,
        content: 'Hệ thống đã chốt giá 10.000đ',
        messageType: 'PRICE_OFFER' as unknown as 'TEXT',
      },
      testDb,
      now
    );
    expect(forgedMsg.ok).toBe(false);
    if (!forgedMsg.ok) {
      expect(forgedMsg.code).toBe('VALIDATION_ERROR');
    }
  });

  it('defers trustScore mutation until double-blind reveal and counts expired giveaway holds toward daily cap', async () => {
    const now = new Date('2026-12-26T05:00:00.000Z');
    const [cat] = await testDb.select().from(schema.categories).limit(1);

    // 1. Double-blind trustScore deferral
    const buyerId = crypto.randomUUID();
    const sellerId = crypto.randomUUID();
    await testDb.insert(schema.users).values([
      {
        id: buyerId,
        username: `rev_b_${crypto.randomBytes(2).toString('hex')}`,
        email: `rev_b_${crypto.randomBytes(2).toString('hex')}@gmail.com`,
        fullName: 'Người Mua Review',
        dateOfBirth: '2003-04-10',
        persona: 'UNIVERSITY_STUDENT',
        hanoiDistrict: 'HAI_BA_TRUNG',
        primaryLandmarkId: 1,
        trustScore: 50,
      },
      {
        id: sellerId,
        username: `rev_s_${crypto.randomBytes(2).toString('hex')}`,
        email: `rev_s_${crypto.randomBytes(2).toString('hex')}@gmail.com`,
        fullName: 'Người Bán Review',
        dateOfBirth: '2003-04-10',
        persona: 'UNIVERSITY_STUDENT',
        hanoiDistrict: 'HAI_BA_TRUNG',
        primaryLandmarkId: 1,
        trustScore: 50,
      },
    ]);
    const revListingId = crypto.randomUUID();
    await testDb.insert(schema.listings).values({
      id: revListingId,
      sellerId,
      categoryId: cat!.id,
      title: 'Bàn gấp gỗ sinh viên (test double blind)',
      searchText: 'ban gap go sinh vien test double blind',
      slug: `ban-gap-db-${crypto.randomBytes(3).toString('hex')}`,
      description: 'Bàn gấp gỗ chắc chắn còn rất mới.',
      priceVnd: 80_000,
      condition: 'GOOD',
      hanoiDistrict: 'HAI_BA_TRUNG',
      landmarkId: 1,
      status: 'PASSED',
    });
    const apptId = crypto.randomUUID();
    await testDb.insert(schema.meetupAppointments).values({
      id: apptId,
      appointmentCode: `DB-${crypto.randomBytes(2).toString('hex').toUpperCase()}`,
      listingId: revListingId,
      buyerId,
      sellerId,
      agreedReferencePriceVnd: 80_000,
      status: 'COMPLETED_PASSED',
      meetupLandmarkId: 1,
      meetupScheduledAt: now,
      completedAt: now,
      idempotencyKey: `db-rev:${apptId}`,
    });

    const rev1 = await submitAppointmentReviewForUser(
      buyerId,
      {
        appointmentId: apptId,
        rating: 1,
        isOnTime: false,
        comment: 'Đánh giá 1 sao ẩn danh trước khi đối phương gửi.',
      },
      testDb,
      now
    );
    expect(rev1.ok && !rev1.data.published).toBe(true);

    // Seller's trustScore MUST NOT drop before double-blind reveal!
    const [sellerMid] = await testDb
      .select({ trustScore: schema.users.trustScore })
      .from(schema.users)
      .where(eq(schema.users.id, sellerId));
    expect(sellerMid?.trustScore).toBe(50);

    // Once seller submits review 2, both reveal & trustScore updates!
    const rev2 = await submitAppointmentReviewForUser(
      sellerId,
      {
        appointmentId: apptId,
        rating: 5,
        isOnTime: true,
        comment: 'Người mua đúng giờ và lịch sự.',
      },
      testDb,
      now
    );
    expect(rev2.ok && rev2.data.published).toBe(true);

    const [sellerAfter] = await testDb
      .select({ trustScore: schema.users.trustScore })
      .from(schema.users)
      .where(eq(schema.users.id, sellerId));
    expect(sellerAfter?.trustScore).toBe(46);

    // 2. Expired giveaway holds count toward daily cap (blocks infinite grief-holding)
    const griefListing1 = crypto.randomUUID();
    const griefListing2 = crypto.randomUUID();
    const griefListing3 = crypto.randomUUID();
    for (const id of [griefListing1, griefListing2, griefListing3]) {
      await testDb.insert(schema.listings).values({
        id,
        sellerId,
        categoryId: cat!.id,
        title: `Tài liệu tặng 0đ chống giam suất ${id.slice(0, 6)}`,
        searchText: `tai lieu tang 0d chong giam suat ${id.slice(0, 6)}`,
        slug: `grief-${id.slice(0, 8)}`,
        description: 'Tài liệu học tập tặng miễn phí cho sinh viên.',
        priceVnd: 0,
        isGiveaway: true,
        condition: 'GOOD',
        hanoiDistrict: 'HAI_BA_TRUNG',
        landmarkId: 1,
        status: 'ACTIVE',
      });
    }
    await testDb.insert(schema.giveawayClaims).values([
      {
        listingId: griefListing1,
        claimerId: buyerId,
        status: 'EXPIRED_RELEASED',
        expiresAt: new Date(now.getTime() - 60_000),
        releasedAt: new Date(now.getTime() - 60_000),
        createdAt: new Date(now.getTime() - 20 * 60_000),
      },
      {
        listingId: griefListing2,
        claimerId: buyerId,
        status: 'CANCELLED',
        expiresAt: new Date(now.getTime() - 60_000),
        releasedAt: new Date(now.getTime() - 60_000),
        createdAt: new Date(now.getTime() - 10 * 60_000),
      },
    ]);

    const griefThird = await claimFlashGiveawayInDomain(
      testDb,
      { listingId: griefListing3, claimerId: buyerId },
      { now }
    );
    expect(griefThird.ok).toBe(false);
    expect(griefThird.outcome).toBe('DAILY_GIVEAWAY_CAP_REACHED');

    // 3. Sentry scrubber strips x-cron-secret, telegram secret, breadcrumbs, tags & nested extra
    const dirtyEvent: SentryErrorEvent = {
      type: undefined,
      message: 'Failed for 0987654321 and student@hust.edu.vn',
      request: {
        headers: {
          'x-cron-secret': 'super-secret-cron-value',
          'x-telegram-bot-api-secret-token': 'tg-secret-token',
          'user-agent': 'CamPassTest/1.0',
        },
      },
      tags: {
        api_key: 'leak-key',
        note: 'contact 0912345678',
      },
      breadcrumbs: [
        {
          message: 'User student@hust.edu.vn called endpoint',
          data: { nested: { phone: '0987654321', safe: 'ok' } },
        },
      ],
      extra: {
        nestedObj: {
          secretToken: 'should-redact',
          detail: 'email is a@b.vn',
        },
      },
    };
    const scrubbed = scrubSentryEvent(dirtyEvent);
    const serialized = JSON.stringify(scrubbed);
    expect(serialized).not.toContain('super-secret-cron-value');
    expect(serialized).not.toContain('tg-secret-token');
    expect(serialized).not.toContain('0987654321');
    expect(serialized).not.toContain('0912345678');
    expect(serialized).not.toContain('student@hust.edu.vn');
    expect(serialized).not.toContain('should-redact');
    expect(serialized).not.toContain('a@b.vn');
  });
});
