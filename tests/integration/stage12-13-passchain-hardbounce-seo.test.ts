import crypto from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import { unaccent } from '@electric-sql/pglite/contrib/unaccent';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import manifest from '@/app/manifest';
import robots from '@/app/robots';
import type { AppDatabase } from '@/db';
import { applyMigrationsToPglite } from '@/db/migrate-runner';
import * as schema from '@/db/schema';
import { DEMO_USERS, seedDatabase } from '@/db/seed';
import {
  buildBreadcrumbJsonLd,
  buildListingProductJsonLd,
} from '@/lib/seo/json-ld';
import { repassCompletedItemForBuyer } from '@/modules/catalog';
import {
  completeOnboardingForIdentity,
  registerNativeAccountInDatabase,
} from '@/modules/identity';
import { routeUserNotification } from '@/modules/notifications';

describe('Stage 12 & 13 Integration — Anonymous Pass-Chain (Gen 1 -> Gen 2 -> Gen 3), 0% Hard-Bounce Email Router, SEO BreadcrumbList & PWA Manifest', () => {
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

  it('enforces buyer-only Pass-Chain (Gen 1 -> Gen 2 -> Gen 3), inherits courseCode, blocks duplicates, and hides 100% of prior owners identity & private assets', async () => {
    const now = new Date('2026-12-22T08:00:00.000Z');
    const owner1 = DEMO_USERS.minhHust;
    const owner2 = DEMO_USERS.linhFpt;

    // Seed a Gen-1 textbook owned by owner1 with a private uploaded asset + courseCode MI1111
    const gen1ListingId = crypto.randomUUID();
    const privateAssetId = crypto.randomUUID();
    const gen1ApptId = crypto.randomUUID();

    await testDb.insert(schema.listings).values({
      id: gen1ListingId,
      sellerId: owner1.id,
      categoryId: 1,
      title: 'Giáo trình Giải tích 1 Bách Khoa',
      searchText: 'giao trinh giai tich 1 bach khoa mi1111 hust',
      slug: `gt1-gen1-${crypto.randomBytes(3).toString('hex')}`,
      description: 'Sách ghi chú kỹ của Minh HUST.',
      priceVnd: 60_000,
      isGiveaway: false,
      condition: 'GOOD',
      hanoiDistrict: 'HAI_BA_TRUNG',
      landmarkId: 1,
      courseCode: 'MI1111',
      universityCode: 'HUST',
      academicMeta: { courseCode: 'MI1111', universityCode: 'HUST' },
      passGeneration: 1,
      status: 'PASSED',
      images: [
        {
          url: `https://ik.imagekit.io/campass/private/${owner1.id}.webp`,
          fileId: privateAssetId,
          assetId: privateAssetId,
          storageKey: `private/${owner1.id}.webp`,
          width: 800,
          height: 600,
        },
      ],
    });

    await testDb.insert(schema.meetupAppointments).values({
      id: gen1ApptId,
      appointmentCode: 'CP-GEN1',
      listingId: gen1ListingId,
      buyerId: owner2.id,
      sellerId: owner1.id,
      agreedReferencePriceVnd: 60_000,
      status: 'COMPLETED_PASSED',
      meetupLandmarkId: 1,
      meetupScheduledAt: now,
      completedAt: now,
      idempotencyKey: `gen1:${gen1ApptId}`,
    });

    // Seller (owner1) CANNOT repass an item they already sold -> FORBIDDEN
    const sellerRepass = await repassCompletedItemForBuyer(
      owner1.id,
      { appointmentId: gen1ApptId },
      testDb,
      now
    );
    expect(sellerRepass.ok).toBe(false);
    if (!sellerRepass.ok) {
      expect(sellerRepass.code).toBe('FORBIDDEN');
    }

    // Verified buyer (owner2) 1-Tap Re-Passes -> Gen 2!
    const gen2Res = await repassCompletedItemForBuyer(
      owner2.id,
      { appointmentId: gen1ApptId, newPriceVnd: 45_000 },
      testDb,
      now
    );
    expect(gen2Res.ok).toBe(true);
    if (!gen2Res.ok) return;
    expect(gen2Res.data.passGeneration).toBe(2);

    // Duplicate repass on same appointment -> CONFLICT
    const dupRepass = await repassCompletedItemForBuyer(
      owner2.id,
      { appointmentId: gen1ApptId },
      testDb,
      now
    );
    expect(dupRepass.ok).toBe(false);
    if (!dupRepass.ok) {
      expect(dupRepass.code).toBe('CONFLICT');
    }

    const [gen2Row] = await testDb
      .select()
      .from(schema.listings)
      .where(eq(schema.listings.id, gen2Res.data.listingId));
    expect(gen2Row?.passGeneration).toBe(2);
    expect(gen2Row?.courseCode).toBe('MI1111');
    // Zero prior-owner identity or private asset leakage!
    expect(gen2Row?.description).not.toContain(owner1.username);
    expect(gen2Row?.description).not.toContain(owner1.fullName);
    expect(gen2Row?.images[0]?.assetId).toBeUndefined();
    expect(gen2Row?.images[0]?.url).not.toContain(owner1.id);

    // Sell Gen 2 to a 3rd student -> Re-Pass increments to Gen 3!
    const owner3Id = crypto.randomUUID();
    await testDb.insert(schema.users).values({
      id: owner3Id,
      username: 'sinh_vien_k70',
      email: 'k70@gmail.com',
      fullName: 'Lê Hoàng K70',
      dateOfBirth: '2005-03-10',
      persona: 'UNIVERSITY_STUDENT',
      hanoiDistrict: 'HAI_BA_TRUNG',
      primaryLandmarkId: 1,
    });
    const gen2ApptId = crypto.randomUUID();
    await testDb.insert(schema.meetupAppointments).values({
      id: gen2ApptId,
      appointmentCode: 'CP-GEN2',
      listingId: gen2Res.data.listingId,
      buyerId: owner3Id,
      sellerId: owner2.id,
      agreedReferencePriceVnd: 45_000,
      status: 'COMPLETED_PASSED',
      meetupLandmarkId: 1,
      meetupScheduledAt: now,
      completedAt: now,
      idempotencyKey: `gen2:${gen2ApptId}`,
    });

    const gen3Res = await repassCompletedItemForBuyer(
      owner3Id,
      { appointmentId: gen2ApptId, newPriceVnd: 35_000 },
      testDb,
      now
    );
    expect(gen3Res.ok).toBe(true);
    if (gen3Res.ok) {
      expect(gen3Res.data.passGeneration).toBe(3);
    }
  });

  it('enforces 0% Hard-Bounce Email Guard on unverified native accounts while delivering to verified .edu.vn addresses, and validates SEO/PWA builders', async () => {
    const now = new Date('2026-12-22T09:00:00.000Z');
    const regRes = await registerNativeAccountInDatabase(
      {
        email: 'typo.unverified.mailbox@gmail.com',
        password: 'SafePassword#2026',
      },
      testDb,
      { setSessionCookie: false, now }
    );
    expect(regRes.ok).toBe(true);
    if (!regRes.ok) return;

    await completeOnboardingForIdentity(
      { id: regRes.data.userId, email: regRes.data.email },
      {
        username: 'unverified_freshman',
        fullName: 'Tân Sinh Viên K71',
        dateOfBirth: '2006-09-02',
        persona: 'UNIVERSITY_STUDENT',
        hanoiDistrict: 'CAU_GIAY',
        primaryLandmarkId: 1,
        rawPhone: '',
        acceptTerms: true,
      },
      testDb,
      now
    );

    const sentAddresses: string[] = [];
    const mockEmailSender = async (input: { to: string }) => {
      sentAddresses.push(input.to);
      return { delivered: true, provider: 'console' as const };
    };

    // 1. Unverified native account -> 0 emails sent (0% Hard-Bounce!)
    const skippedRes = await routeUserNotification(
      {
        recipientUserId: regRes.data.userId,
        topic: 'NEW_CHAT_MESSAGE_NOTIFY',
        telegramText: 'Bạn có tin nhắn mới',
        email: {
          to: regRes.data.email,
          tag: 'NEW_CHAT_INQUIRY',
          subject: 'Tin nhắn mới',
          html: '<p>Xin chào</p>',
        },
      },
      {
        database: testDb,
        emailSender: mockEmailSender as unknown as Parameters<
          typeof routeUserNotification
        >[1] extends { emailSender?: infer E }
          ? E
          : never,
        now,
      }
    );
    expect(skippedRes.channel).toBe('SKIPPED');
    expect(sentAddresses).toHaveLength(0);

    // 2. Attach verified .edu.vn badge -> email routes exclusively to verified eduEmail!
    await testDb
      .update(schema.users)
      .set({
        isEduVerified: true,
        eduEmail: 'k71.verified@sis.hust.edu.vn',
      })
      .where(eq(schema.users.id, regRes.data.userId));

    const deliveredEduRes = await routeUserNotification(
      {
        recipientUserId: regRes.data.userId,
        topic: 'APPOINTMENT_REMINDER_2H',
        telegramText: 'Nhắc hẹn 2 giờ',
        email: {
          to: regRes.data.email,
          tag: 'APPOINTMENT_REMINDER',
          subject: 'Nhắc lịch hẹn',
          html: '<p>Nhắc lịch hẹn</p>',
        },
      },
      {
        database: testDb,
        emailSender: mockEmailSender as unknown as Parameters<
          typeof routeUserNotification
        >[1] extends { emailSender?: infer E }
          ? E
          : never,
        now,
      }
    );
    expect(deliveredEduRes.channel).toBe('EMAIL');
    expect(sentAddresses).toEqual(['k71.verified@sis.hust.edu.vn']);

    // 3. SEO & PWA builders
    const robotsCfg = robots();
    expect(robotsCfg.sitemap).toContain('/sitemap.xml');
    const firstRule = Array.isArray(robotsCfg.rules)
      ? robotsCfg.rules[0]
      : robotsCfg.rules;
    expect(firstRule?.allow).toContain('/safety');
    expect(firstRule?.allow).not.toContain('/about');
    expect(firstRule?.disallow).toContain('/login');

    const pwaManifest = manifest();
    expect(pwaManifest.display).toBe('standalone');
    expect(pwaManifest.theme_color).toBe('#065F46');
    expect(pwaManifest.icons?.[0]?.src).toBe('/icon.svg');

    const productLd = buildListingProductJsonLd({
      id: '00000000-0000-4000-8000-000000000123',
      slug: 'giai-tich-1',
      title: 'Giáo trình Giải tích 1',
      description: 'Còn mới 95%',
      images: ['/images/demo/giai-tich-bach-khoa.jpg'],
      priceVnd: 35_000,
      isGiveaway: false,
      status: 'ACTIVE',
      originUrl: 'https://campass.doantunanghy.dpdns.org',
    });
    expect(productLd.image).toEqual([
      'https://campass.doantunanghy.dpdns.org/images/demo/giai-tich-bach-khoa.jpg',
    ]);

    const bc = buildBreadcrumbJsonLd(
      [
        { name: 'Trang chủ', path: '/' },
        { name: 'Giáo trình', path: '/search?category=sach-giao-trinh' },
      ],
      'https://campass.doantunanghy.dpdns.org'
    );
    expect(bc['@type']).toBe('BreadcrumbList');
  });
});
