import crypto from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import { unaccent } from '@electric-sql/pglite/contrib/unaccent';
import { asc, eq, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { extractQueryRows, type AppDatabase } from '@/db';
import {
  applyMigrationsToPglite,
  computeMigrationChecksumSha256,
  listOrderedSqlMigrations,
} from '@/db/migrate-runner';
import * as schema from '@/db/schema';
import {
  categories,
  giveawayClaims,
  hanoiLandmarks,
  listingBundles,
  listings,
  mediaAssets,
  meetupAppointments,
  outboxEvents,
  phoneRevealAuditLogs,
  priceOffers,
  users,
  userTrustEvents,
  wantedRequests,
} from '@/db/schema';
import {
  assertSafeSeedEnvironment,
  DEMO_USERS,
  SEED_FATAL_ERROR_MESSAGE,
  seedDatabase,
} from '@/db/seed';
import {
  completeAppointmentWithHandshakeForSeller,
  generateDynamicHandshakePayload,
} from '@/modules/appointments/qr-handshake';
import { claimFlashGiveawayInDomain } from '@/modules/catalog/giveaway-flash';
import {
  createAppointmentInDatabase,
  revealAppointmentPhoneForParticipant,
  transitionAppointmentState,
} from '@/modules/appointments';
import { boostListingWithCamCoin } from '@/modules/camcoin';

describe('Prompt 03 — PostgreSQL Kernel Hardening, Least-Privilege Role, 26-Table Lifecycle & Lock-Order Anti-Deadlock', () => {
  let pglite: PGlite;
  let testDb: AppDatabase;
  let defaultCategoryId: number;
  let defaultLandmarkId: number;

  beforeAll(async () => {
    pglite = new PGlite({
      extensions: {
        unaccent,
        pg_trgm,
      },
    });
    await applyMigrationsToPglite(pglite);
    testDb = drizzle(pglite, { schema }) as unknown as AppDatabase;
    await seedDatabase(testDb);

    const [catRow] = await testDb
      .select({ id: categories.id })
      .from(categories)
      .where(eq(categories.slug, 'giao-trinh-dai-hoc'))
      .limit(1);
    const [lmRow] = await testDb
      .select({ id: hanoiLandmarks.id })
      .from(hanoiLandmarks)
      .where(eq(hanoiLandmarks.slug, 'dh-bach-khoa-hust'))
      .limit(1);

    if (!catRow || !lmRow) {
      throw new Error('Seeded category or landmark missing in Prompt 03 test setup');
    }
    defaultCategoryId = catRow.id;
    defaultLandmarkId = lmRow.id;
  }, 60_000);

  afterAll(async () => {
    await pglite.close();
  });

  it('Test 1: enforces immutability triggers on user_trust_events & phone_reveal_audit_logs and preserves all 25 phone reveals', async () => {
    const baseNow = new Date('2026-12-16T09:00:00.000Z');
    const meetupAt = new Date(baseNow.getTime() + 6 * 60 * 60 * 1000);

    // 1. Insert a user_trust_events row and assert UPDATE & DELETE are blocked by trigger
    const [insertedTrustEvent] = await testDb
      .insert(userTrustEvents)
      .values({
        userId: DEMO_USERS.minhHust.id,
        counterpartyId: DEMO_USERS.linhFpt.id,
        eventType: 'DEAL_COMPLETED',
        deltaCelsius: '0.2',
        resultingTempCelsius: '36.7',
        reason: 'Prompt 03 immutability trigger verification',
      })
      .returning({ id: userTrustEvents.id });

    expect(insertedTrustEvent?.id).toBeDefined();

    await expect(
      pglite.query(
        'UPDATE public.user_trust_events SET delta_celsius = 5.0 WHERE id = $1',
        [insertedTrustEvent!.id]
      )
    ).rejects.toThrow(/user_trust_events is append-only/i);

    await expect(
      pglite.query('DELETE FROM public.user_trust_events WHERE id = $1', [
        insertedTrustEvent!.id,
      ])
    ).rejects.toThrow(/user_trust_events is append-only/i);

    // 2. Create a listing + confirmed appointment and execute 25 phone reveals
    const [listing] = await testDb
      .insert(listings)
      .values({
        sellerId: DEMO_USERS.minhHust.id,
        categoryId: defaultCategoryId,
        title: 'Giáo trình Giải tích 2 kiểm thử nhật ký mở khóa SĐT 25 lần',
        searchText: 'giao trinh giai tich 2 kiem thu nhat ky mo khoa sdt',
        slug: `p03-phone-audit-${crypto.randomUUID().slice(0, 8)}`,
        description: 'Sách kiểm thử nhật ký mở khóa SĐT pháp y bất biến.',
        priceVnd: 60_000,
        isGiveaway: false,
        hanoiDistrict: 'HAI_BA_TRUNG',
        landmarkId: defaultLandmarkId,
        status: 'ACTIVE',
      })
      .returning();

    const createdAppt = await createAppointmentInDatabase(
      {
        buyerId: DEMO_USERS.linhFpt.id,
        listingId: listing!.id,
        meetupLandmarkId: defaultLandmarkId,
        meetupScheduledAt: meetupAt,
        idempotencyKey: `p03-appt-phone-${crypto.randomUUID()}`,
      },
      testDb,
      baseNow
    );
    expect(createdAppt.ok).toBe(true);
    if (!createdAppt.ok) return;

    const appointmentId = createdAppt.data.appointmentId;
    const accepted = await transitionAppointmentState({
      actorUserId: DEMO_USERS.minhHust.id,
      appointmentId,
      transition: 'ACCEPT_RESERVE',
      database: testDb,
      now: new Date(baseNow.getTime() + 60_000),
    });
    expect(accepted.ok).toBe(true);

    const firstRevealAt = new Date(baseNow.getTime() + 2 * 60_000);
    for (let i = 0; i < 25; i += 1) {
      // Mỗi lần cách nhau 25 phút để đi qua cửa sổ rate-limit hợp lệ (5 lần/15p & 20 lần/1h)
      const stepNow = new Date(firstRevealAt.getTime() + i * 25 * 60_000);
      const revealRes = await revealAppointmentPhoneForParticipant({
        actorUserId: i % 2 === 0 ? DEMO_USERS.linhFpt.id : DEMO_USERS.minhHust.id,
        appointmentId,
        clientIp: `203.113.140.${10 + i}`,
        database: testDb,
        now: stepNow,
      });
      expect(revealRes.ok).toBe(true);
    }

    const auditRows = await testDb
      .select()
      .from(phoneRevealAuditLogs)
      .where(eq(phoneRevealAuditLogs.appointmentId, appointmentId))
      .orderBy(asc(phoneRevealAuditLogs.createdAt));

    expect(auditRows).toHaveLength(25);
    expect(auditRows[0]?.createdAt.toISOString()).toBe(
      firstRevealAt.toISOString()
    );
    expect(auditRows[0]?.revealerUserId).toBe(DEMO_USERS.linhFpt.id);
    expect(auditRows[0]?.targetUserId).toBe(DEMO_USERS.minhHust.id);
    expect(auditRows[0]?.clientIpHash).toBeTruthy();

    // Tóm tắt JSONB cũ vẫn giữ tương thích ngược tối đa 20 mục, không mất dòng 1 trong bảng append-only
    const [apptAfter] = await testDb
      .select({
        phoneRevealCount: meetupAppointments.phoneRevealCount,
        phoneRevealAuditLog: meetupAppointments.phoneRevealAuditLog,
      })
      .from(meetupAppointments)
      .where(eq(meetupAppointments.id, appointmentId));

    expect(apptAfter?.phoneRevealCount).toBe(25);
    expect(apptAfter?.phoneRevealAuditLog).toHaveLength(20);

    // 3. Chặn cứng UPDATE & DELETE trực tiếp trên phone_reveal_audit_logs
    await expect(
      pglite.query(
        `UPDATE public.phone_reveal_audit_logs SET client_ip_hash = 'tampered' WHERE id = $1`,
        [auditRows[0]!.id]
      )
    ).rejects.toThrow(/phone_reveal_audit_logs is append-only/i);

    await expect(
      pglite.query(
        'DELETE FROM public.phone_reveal_audit_logs WHERE id = $1',
        [auditRows[0]!.id]
      )
    ).rejects.toThrow(/phone_reveal_audit_logs is append-only/i);
  });

  it('Test 2: enforces wanted_requests FK/district constraints and least-privilege campass_runtime grants', async () => {
    const expiresAt = new Date('2026-12-25T00:00:00.000Z');

    // 1. Reject invalid category_slug via fk_wanted_requests_category_slug
    await expect(
      pglite.query(
        `INSERT INTO public.wanted_requests (
          buyer_id, title, normalized_query, category_slug, hanoi_district, max_budget_vnd, expires_at
        ) VALUES ($1, 'Cần mua sách', 'can mua sach', 'slug-khong-ton-tai-999', 'CAU_GIAY', 50000, $2)`,
        [DEMO_USERS.linhFpt.id, expiresAt.toISOString()]
      )
    ).rejects.toThrow(/fk_wanted_requests_category_slug/i);

    // 2. Reject garbage hanoi_district via chk_wanted_requests_hanoi_district
    await expect(
      pglite.query(
        `INSERT INTO public.wanted_requests (
          buyer_id, title, normalized_query, category_slug, hanoi_district, max_budget_vnd, expires_at
        ) VALUES ($1, 'Cần mua sách', 'can mua sach', 'giao-trinh-dai-hoc', 'QUAN_1_TPHCM', 50000, $2)`,
        [DEMO_USERS.linhFpt.id, expiresAt.toISOString()]
      )
    ).rejects.toThrow(/chk_wanted_requests_hanoi_district/i);

    // 3. Verify campass_runtime role attributes & table privilege revocations
    const roleCheck = await pglite.query<{
      rolname: string;
      rolsuper: boolean;
      rolbypassrls: boolean;
      rolcreatedb: boolean;
      rolcreaterole: boolean;
    }>(
      `SELECT rolname, rolsuper, rolbypassrls, rolcreatedb, rolcreaterole
       FROM pg_roles
       WHERE rolname = 'campass_runtime'`
    );

    expect(roleCheck.rows).toHaveLength(1);
    expect(roleCheck.rows[0]).toEqual({
      rolname: 'campass_runtime',
      rolsuper: false,
      rolbypassrls: false,
      rolcreatedb: false,
      rolcreaterole: false,
    });

    const forbiddenGrants = await pglite.query<{
      table_name: string;
      privilege_type: string;
    }>(
      `SELECT table_name, privilege_type
       FROM information_schema.role_table_grants
       WHERE grantee = 'campass_runtime'
         AND table_schema = 'public'
         AND table_name IN (
           'camcoin_ledger_entries',
           'admin_audit_logs',
           'user_trust_events',
           'phone_reveal_audit_logs'
         )
         AND privilege_type IN ('UPDATE', 'DELETE', 'TRUNCATE')`
    );
    expect(forbiddenGrants.rows).toHaveLength(0);

    const allowedAppendGrants = await pglite.query<{
      table_name: string;
      privilege_type: string;
    }>(
      `SELECT table_name, privilege_type
       FROM information_schema.role_table_grants
       WHERE grantee = 'campass_runtime'
         AND table_schema = 'public'
         AND table_name IN (
           'camcoin_ledger_entries',
           'admin_audit_logs',
           'user_trust_events',
           'phone_reveal_audit_logs'
         )
         AND privilege_type IN ('SELECT', 'INSERT')`
    );
    // 4 tables x 2 privileges (SELECT + INSERT) = 8 grants
    expect(allowedAppendGrants.rows).toHaveLength(8);

    // 4. Verify RLS enabled on phone_reveal_audit_logs, _campass_migrations, and auth.users
    const rlsCheck = await pglite.query<{
      nspname: string;
      relname: string;
      relrowsecurity: boolean;
    }>(
      `SELECT n.nspname, c.relname, c.relrowsecurity
       FROM pg_class c
       JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE (n.nspname = 'public' AND c.relname IN ('phone_reveal_audit_logs', '_campass_migrations'))
          OR (n.nspname = 'auth' AND c.relname = 'users')`
    );
    expect(rlsCheck.rows).toHaveLength(3);
    for (const row of rlsCheck.rows) {
      expect(row.relrowsecurity).toBe(true);
    }

    // 5. Verify all Migration 0013 indexes exist in pg_indexes
    const expectedIndexes = [
      'idx_phone_reveal_audit_appt_created',
      'idx_phone_reveal_audit_revealer_created',
      'idx_listing_bundles_status_created',
      'idx_listing_bundles_seller_created',
      'idx_listing_bundles_active_deadline',
      'idx_edu_otps_user_created',
      'idx_edu_otps_expires_at',
      'idx_listing_wishlists_user_created',
      'idx_favorites_listing_id',
      'idx_rate_limits_reset_at',
      'idx_listings_landmark_id',
      'idx_wanted_requests_user_created',
      'idx_wanted_requests_query_trgm',
      'idx_camcoin_ledger_created_desc',
      'idx_conversations_buyer_unread',
      'idx_conversations_seller_unread',
    ];
    const indexCheck = await pglite.query<{ indexname: string }>(
      `SELECT indexname
       FROM pg_indexes
       WHERE schemaname = 'public'
         AND indexname = ANY($1::text[])`,
      [expectedIndexes]
    );
    expect(indexCheck.rows.map((r) => r.indexname).sort()).toEqual(
      [...expectedIndexes].sort()
    );
  });

  it('Test 3: cleans/expires 26-table lifecycle artifacts safely and recovers 0đ Flash-Drop Zombie RESERVED listings', async () => {
    const now = new Date('2026-12-16T12:00:00.000Z');
    const daysAgo = (d: number) => new Date(now.getTime() - d * 24 * 60 * 60 * 1000);
    const hoursAgo = (h: number) => new Date(now.getTime() - h * 60 * 60 * 1000);
    const daysAhead = (d: number) => new Date(now.getTime() + d * 24 * 60 * 60 * 1000);

    const [paidListing] = await testDb
      .insert(listings)
      .values({
        sellerId: DEMO_USERS.minhHust.id,
        categoryId: defaultCategoryId,
        title: 'Máy tính Casio kiểm thử dọn dẹp vòng đời 26 bảng',
        searchText: 'may tinh casio kiem thu don dep vong doi',
        slug: `p03-lifecycle-paid-${crypto.randomUUID().slice(0, 8)}`,
        description: 'Tin đăng phục vụ kiểm thử campass_nightly_cleanup.',
        priceVnd: 200_000,
        isGiveaway: false,
        hanoiDistrict: 'HAI_BA_TRUNG',
        landmarkId: defaultLandmarkId,
        status: 'ACTIVE',
      })
      .returning();

    // 1. outbox_events: PROCESSED 20d (stale) vs PROCESSED 2d (fresh)
    const [staleOutbox] = await testDb
      .insert(outboxEvents)
      .values({
        topic: 'TEST_LIFECYCLE',
        aggregateId: 'stale-20d',
        payload: { test: true },
        status: 'PROCESSED',
        processedAt: daysAgo(20),
        createdAt: daysAgo(20),
      })
      .returning({ id: outboxEvents.id });

    const [freshOutbox] = await testDb
      .insert(outboxEvents)
      .values({
        topic: 'TEST_LIFECYCLE',
        aggregateId: 'fresh-2d',
        payload: { test: true },
        status: 'PROCESSED',
        processedAt: daysAgo(2),
        createdAt: daysAgo(2),
      })
      .returning({ id: outboxEvents.id });

    // 2. price_offers: PENDING 30h (stale -> EXPIRED) vs PENDING 2h (fresh -> PENDING)
    const [staleOffer] = await testDb
      .insert(priceOffers)
      .values({
        listingId: paidListing!.id,
        buyerId: DEMO_USERS.linhFpt.id,
        sellerId: DEMO_USERS.minhHust.id,
        listPriceVnd: 200_000,
        discountPercent: 10,
        offeredPriceVnd: 180_000,
        status: 'PENDING',
        createdAt: hoursAgo(30),
      })
      .returning({ id: priceOffers.id });

    const [freshOffer] = await testDb
      .insert(priceOffers)
      .values({
        listingId: paidListing!.id,
        buyerId: DEMO_USERS.linhUlis.id,
        sellerId: DEMO_USERS.minhHust.id,
        listPriceVnd: 200_000,
        discountPercent: 5,
        offeredPriceVnd: 190_000,
        status: 'PENDING',
        createdAt: hoursAgo(2),
      })
      .returning({ id: priceOffers.id });

    // 3. wanted_requests: OPEN expired 2d ago vs OPEN expires 5d ahead
    const [staleWanted] = await testDb
      .insert(wantedRequests)
      .values({
        buyerId: DEMO_USERS.linhFpt.id,
        title: 'Tìm giáo trình Giải tích đã quá hạn',
        normalizedQuery: 'tim giao trinh giai tich da qua han',
        categorySlug: 'giao-trinh-dai-hoc',
        hanoiDistrict: 'CAU_GIAY',
        maxBudgetVnd: 50_000,
        status: 'OPEN',
        expiresAt: daysAgo(2),
        createdAt: daysAgo(9),
      })
      .returning({ id: wantedRequests.id });

    const [freshWanted] = await testDb
      .insert(wantedRequests)
      .values({
        buyerId: DEMO_USERS.linhFpt.id,
        title: 'Tìm giáo trình Đại số còn hạn',
        normalizedQuery: 'tim giao trinh dai so con han',
        categorySlug: 'giao-trinh-dai-hoc',
        hanoiDistrict: 'CAU_GIAY',
        maxBudgetVnd: 60_000,
        status: 'OPEN',
        expiresAt: daysAhead(5),
        createdAt: hoursAgo(3),
      })
      .returning({ id: wantedRequests.id });

    // 4. listing_bundles: ACTIVE past move_out_deadline vs ACTIVE future deadline
    const [staleBundle] = await testDb
      .insert(listingBundles)
      .values({
        sellerId: DEMO_USERS.minhHust.id,
        title: 'Combo dọn trọ đã quá hạn trả phòng',
        slug: `p03-stale-bundle-${crypto.randomUUID().slice(0, 8)}`,
        description: 'Combo kiểm thử tự đóng khi quá move_out_deadline.',
        hanoiDistrict: 'HAI_BA_TRUNG',
        landmarkId: defaultLandmarkId,
        moveOutDeadline: daysAgo(1),
        status: 'ACTIVE',
      })
      .returning({ id: listingBundles.id });

    const [freshBundle] = await testDb
      .insert(listingBundles)
      .values({
        sellerId: DEMO_USERS.minhHust.id,
        title: 'Combo dọn trọ còn hạn trả phòng',
        slug: `p03-fresh-bundle-${crypto.randomUUID().slice(0, 8)}`,
        description: 'Combo còn hạn phải được giữ nguyên ACTIVE.',
        hanoiDistrict: 'HAI_BA_TRUNG',
        landmarkId: defaultLandmarkId,
        moveOutDeadline: daysAhead(4),
        status: 'ACTIVE',
      })
      .returning({ id: listingBundles.id });

    // 5. media_assets: DELETED 40d ago vs DELETED 5d ago
    const [staleMedia] = await testDb
      .insert(mediaAssets)
      .values({
        ownerId: DEMO_USERS.minhHust.id,
        provider: 'oci_s3',
        storageKey: `listings/p03-stale-${crypto.randomUUID()}.webp`,
        byteSize: 32_000,
        mimeType: 'image/webp',
        exifStripped: true,
        status: 'DELETED',
        createdAt: daysAgo(45),
        deletedAt: daysAgo(40),
      })
      .returning({ id: mediaAssets.id });

    const [freshMedia] = await testDb
      .insert(mediaAssets)
      .values({
        ownerId: DEMO_USERS.minhHust.id,
        provider: 'oci_s3',
        storageKey: `listings/p03-fresh-${crypto.randomUUID()}.webp`,
        byteSize: 32_000,
        mimeType: 'image/webp',
        exifStripped: true,
        status: 'DELETED',
        createdAt: daysAgo(6),
        deletedAt: daysAgo(5),
      })
      .returning({ id: mediaAssets.id });

    await testDb.execute(
      sql`SELECT public.campass_nightly_cleanup(${now.toISOString()}::timestamptz)`
    );

    const remainingStaleOutbox = await testDb
      .select({ id: outboxEvents.id })
      .from(outboxEvents)
      .where(eq(outboxEvents.id, staleOutbox!.id));
    const remainingFreshOutbox = await testDb
      .select({ id: outboxEvents.id })
      .from(outboxEvents)
      .where(eq(outboxEvents.id, freshOutbox!.id));
    expect(remainingStaleOutbox).toHaveLength(0);
    expect(remainingFreshOutbox).toHaveLength(1);

    const [staleOfferAfter] = await testDb
      .select({ status: priceOffers.status })
      .from(priceOffers)
      .where(eq(priceOffers.id, staleOffer!.id));
    const [freshOfferAfter] = await testDb
      .select({ status: priceOffers.status })
      .from(priceOffers)
      .where(eq(priceOffers.id, freshOffer!.id));
    expect(staleOfferAfter?.status).toBe('EXPIRED');
    expect(freshOfferAfter?.status).toBe('PENDING');

    const [staleWantedAfter] = await testDb
      .select({ status: wantedRequests.status })
      .from(wantedRequests)
      .where(eq(wantedRequests.id, staleWanted!.id));
    const [freshWantedAfter] = await testDb
      .select({ status: wantedRequests.status })
      .from(wantedRequests)
      .where(eq(wantedRequests.id, freshWanted!.id));
    expect(staleWantedAfter?.status).toBe('EXPIRED');
    expect(freshWantedAfter?.status).toBe('OPEN');

    const [staleBundleAfter] = await testDb
      .select({ status: listingBundles.status })
      .from(listingBundles)
      .where(eq(listingBundles.id, staleBundle!.id));
    const [freshBundleAfter] = await testDb
      .select({ status: listingBundles.status })
      .from(listingBundles)
      .where(eq(listingBundles.id, freshBundle!.id));
    expect(staleBundleAfter?.status).toBe('CLOSED');
    expect(freshBundleAfter?.status).toBe('ACTIVE');

    const remainingStaleMedia = await testDb
      .select({ id: mediaAssets.id })
      .from(mediaAssets)
      .where(eq(mediaAssets.id, staleMedia!.id));
    const remainingFreshMedia = await testDb
      .select({ id: mediaAssets.id })
      .from(mediaAssets)
      .where(eq(mediaAssets.id, freshMedia!.id));
    expect(remainingStaleMedia).toHaveLength(0);
    expect(remainingFreshMedia).toHaveLength(1);

    // 6. Flash-Drop Zombie RESERVED 0đ recovery when PENDING_ACCEPT expires after 25 hours
    const [zombieGiveaway] = await testDb
      .insert(listings)
      .values({
        sellerId: DEMO_USERS.minhHust.id,
        categoryId: defaultCategoryId,
        title: 'Tặng 0đ tài liệu Giải tích kẹt RESERVED do người bán không phản hồi 25h',
        searchText: 'tang 0d tai lieu giai tich ket reserved',
        slug: `p03-zombie-0d-${crypto.randomUUID().slice(0, 8)}`,
        description: 'Món đồ 0đ phải tự mở lại ACTIVE khi PENDING_ACCEPT quá 24h.',
        priceVnd: 0,
        isGiveaway: true,
        isNegotiable: false,
        hanoiDistrict: 'HAI_BA_TRUNG',
        landmarkId: defaultLandmarkId,
        status: 'RESERVED',
      })
      .returning();

    await testDb.insert(giveawayClaims).values({
      listingId: zombieGiveaway!.id,
      claimerId: DEMO_USERS.linhFpt.id,
      status: 'CONVERTED_TO_APPOINTMENT',
      expiresAt: hoursAgo(24.75),
      createdAt: hoursAgo(25),
    });

    const [stalePendingAppt] = await testDb
      .insert(meetupAppointments)
      .values({
        appointmentCode: `CP-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
        listingId: zombieGiveaway!.id,
        buyerId: DEMO_USERS.linhFpt.id,
        sellerId: DEMO_USERS.minhHust.id,
        agreedReferencePriceVnd: 0,
        status: 'PENDING_ACCEPT',
        meetupLandmarkId: defaultLandmarkId,
        meetupScheduledAt: daysAhead(1),
        idempotencyKey: `p03-zombie-appt-${crypto.randomUUID()}`,
        createdAt: hoursAgo(25),
        updatedAt: hoursAgo(25),
      })
      .returning({ id: meetupAppointments.id });

    await testDb.execute(
      sql`SELECT public.campass_expire_stale_appointments(${now.toISOString()}::timestamptz)`
    );

    const [apptAfterExpire] = await testDb
      .select({ status: meetupAppointments.status })
      .from(meetupAppointments)
      .where(eq(meetupAppointments.id, stalePendingAppt!.id));
    const [giveawayAfterExpire] = await testDb
      .select({ status: listings.status })
      .from(listings)
      .where(eq(listings.id, zombieGiveaway!.id));

    expect(apptAfterExpire?.status).toBe('EXPIRED_NO_RESPONSE');
    expect(giveawayAfterExpire?.status).toBe('ACTIVE');
  });

  it('Test 4: records 64-hex SHA-256 checksums for migrations 0001..0013 and blocks production/remote demo seeding', async () => {
    const diskMigrations = listOrderedSqlMigrations();
    expect(diskMigrations.length).toBeGreaterThanOrEqual(13);

    const dbMigrations = await pglite.query<{
      name: string;
      checksum_sha256: string | null;
    }>(
      'SELECT name, checksum_sha256 FROM public._campass_migrations ORDER BY name ASC'
    );

    expect(dbMigrations.rows).toHaveLength(diskMigrations.length);
    for (const file of diskMigrations) {
      const recorded = dbMigrations.rows.find((r) => r.name === file.name);
      expect(recorded).toBeDefined();
      expect(recorded?.checksum_sha256).toMatch(/^[0-9a-f]{64}$/);
      expect(recorded?.checksum_sha256).toBe(
        computeMigrationChecksumSha256(file.sqlContent)
      );
    }

    // Tamper detection & legacy NULL backfill verification
    const targetName = '0013_kernel_hardening_indexes_and_audit.sql';
    const targetFile = diskMigrations.find((f) => f.name === targetName)!;

    await pglite.query(
      'UPDATE public._campass_migrations SET checksum_sha256 = $1 WHERE name = $2',
      ['0'.repeat(64), targetName]
    );
    await expect(applyMigrationsToPglite(pglite)).rejects.toThrow(
      /Checksum drift detected/i
    );

    await pglite.query(
      'UPDATE public._campass_migrations SET checksum_sha256 = NULL WHERE name = $1',
      [targetName]
    );
    await applyMigrationsToPglite(pglite);
    const backfilled = await pglite.query<{ checksum_sha256: string | null }>(
      'SELECT checksum_sha256 FROM public._campass_migrations WHERE name = $1',
      [targetName]
    );
    expect(backfilled.rows[0]?.checksum_sha256).toBe(targetFile.checksumSha256);

    // Production & Remote Seed Kill-Switch verification
    expect(() =>
      assertSafeSeedEnvironment({
        nodeEnv: 'production',
        databaseUrl: 'postgresql://postgres:postgres@localhost:5432/campass',
      })
    ).toThrow(SEED_FATAL_ERROR_MESSAGE);

    expect(() =>
      assertSafeSeedEnvironment({
        nodeEnv: 'production',
        databaseUrl: 'postgresql://postgres:postgres@152.67.10.20:5432/campass',
        allowRemoteDevSeed: 'I_UNDERSTAND_NON_PROD',
      })
    ).toThrow(SEED_FATAL_ERROR_MESSAGE);

    expect(() =>
      assertSafeSeedEnvironment({
        nodeEnv: 'development',
        databaseUrl:
          'postgresql://campass_migrator:secret@db.oracle-prod.example.com:5432/campass',
      })
    ).toThrow(SEED_FATAL_ERROR_MESSAGE);

    expect(() =>
      assertSafeSeedEnvironment({
        nodeEnv: 'development',
        databaseUrl:
          'postgresql://campass_migrator:secret@db.staging.example.com:5432/campass',
        allowRemoteDevSeed: 'I_UNDERSTAND_NON_PROD',
      })
    ).not.toThrow();

    expect(() =>
      assertSafeSeedEnvironment({
        nodeEnv: 'test',
        databaseUrl: 'pglite://./.local-pgdata',
      })
    ).not.toThrow();
  });

  it('Test 5: runs concurrent boost, handshake completion, flash claim, and stale expiry on overlapping users without lock conflict or CamCoin drift', async () => {
    const now = new Date('2026-12-16T15:00:00.000Z');

    // Reset overlapping users to deterministic CamCoin state (200 available, 0 staked)
    for (const uid of [
      DEMO_USERS.minhHust.id,
      DEMO_USERS.linhFpt.id,
      DEMO_USERS.linhUlis.id,
    ]) {
      await testDb
        .update(users)
        .set({
          camcoinBalance: 200,
          camcoinStaked: 0,
          updatedAt: now,
        })
        .where(eq(users.id, uid));
    }

    // (A) Active listing owned by minhHust for concurrent Boost (-20 CamCoin)
    const [boostListing] = await testDb
      .insert(listings)
      .values({
        sellerId: DEMO_USERS.minhHust.id,
        categoryId: defaultCategoryId,
        title: 'Bàn học gỗ sồi kiểm thử Boost đồng thời không Deadlock',
        searchText: 'ban hoc go soi kiem thu boost dong thoi',
        slug: `p03-stress-boost-${crypto.randomUUID().slice(0, 8)}`,
        description: 'Kiểm thử thứ tự khóa listings -> users khi đẩy tin 24h.',
        priceVnd: 95_000,
        isGiveaway: false,
        hanoiDistrict: 'HAI_BA_TRUNG',
        landmarkId: defaultLandmarkId,
        status: 'ACTIVE',
      })
      .returning();

    // (B) Confirmed staked appointment (minhHust seller, linhFpt buyer, 15 staked each) ready for QR handshake
    const [handshakeListing] = await testDb
      .insert(listings)
      .values({
        sellerId: DEMO_USERS.minhHust.id,
        categoryId: defaultCategoryId,
        title: 'Đèn bàn học chống cận kiểm thử bàn giao QR đồng thời',
        searchText: 'den ban hoc chong can kiem thu ban giao qr',
        slug: `p03-stress-qr-${crypto.randomUUID().slice(0, 8)}`,
        description: 'Kiểm thử hoàn tất bàn giao QR Handshake song song.',
        priceVnd: 110_000,
        isGiveaway: false,
        hanoiDistrict: 'HAI_BA_TRUNG',
        landmarkId: defaultLandmarkId,
        status: 'ACTIVE',
      })
      .returning();

    const meetupSoon = new Date(now.getTime() + 30 * 60 * 1000);
    const createdQrAppt = await createAppointmentInDatabase(
      {
        buyerId: DEMO_USERS.linhFpt.id,
        listingId: handshakeListing!.id,
        meetupLandmarkId: defaultLandmarkId,
        meetupScheduledAt: meetupSoon,
        stakeCamCoin: true,
        idempotencyKey: `p03-stress-qr-appt-${crypto.randomUUID()}`,
      },
      testDb,
      new Date(now.getTime() - 60 * 60 * 1000)
    );
    expect(createdQrAppt.ok).toBe(true);
    if (!createdQrAppt.ok) return;

    const acceptedQrAppt = await transitionAppointmentState({
      actorUserId: DEMO_USERS.minhHust.id,
      appointmentId: createdQrAppt.data.appointmentId,
      transition: 'ACCEPT_RESERVE',
      enableCamCoinStakeOnAccept: true,
      database: testDb,
      now: new Date(now.getTime() - 45 * 60 * 1000),
    });
    expect(acceptedQrAppt.ok).toBe(true);

    // (C) Stale confirmed staked appointment (> 48h past scheduled time, linhUlis buyer, minhHust seller, 15 staked each)
    const [staleReservedListing] = await testDb
      .insert(listings)
      .values({
        sellerId: DEMO_USERS.minhHust.id,
        categoryId: defaultCategoryId,
        title: 'Kệ sách 3 tầng kiểm thử hoàn cọc tự động song song',
        searchText: 'ke sach 3 tang kiem thu hoan coc tu dong',
        slug: `p03-stress-stale-${crypto.randomUUID().slice(0, 8)}`,
        description: 'Kiểm thử campass_expire_stale_appointments song song.',
        priceVnd: 85_000,
        isGiveaway: false,
        hanoiDistrict: 'HAI_BA_TRUNG',
        landmarkId: defaultLandmarkId,
        status: 'RESERVED',
      })
      .returning();

    // Lock 15 staked on minhHust & linhUlis for the stale appointment
    await testDb
      .update(users)
      .set({
        camcoinBalance: sql`${users.camcoinBalance} - 15`,
        camcoinStaked: sql`${users.camcoinStaked} + 15`,
      })
      .where(eq(users.id, DEMO_USERS.minhHust.id));
    await testDb
      .update(users)
      .set({
        camcoinBalance: sql`${users.camcoinBalance} - 15`,
        camcoinStaked: sql`${users.camcoinStaked} + 15`,
      })
      .where(eq(users.id, DEMO_USERS.linhUlis.id));

    await testDb.insert(meetupAppointments).values({
      appointmentCode: `CP-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
      listingId: staleReservedListing!.id,
      buyerId: DEMO_USERS.linhUlis.id,
      sellerId: DEMO_USERS.minhHust.id,
      agreedReferencePriceVnd: 85_000,
      status: 'CONFIRMED_RESERVED',
      meetupLandmarkId: defaultLandmarkId,
      meetupScheduledAt: new Date(now.getTime() - 50 * 60 * 60 * 1000),
      stakedCamcoinEach: 15,
      idempotencyKey: `p03-stress-stale-appt-${crypto.randomUUID()}`,
    });

    // (D) Active 0đ giveaway listing owned by minhHust for concurrent Flash-Drop claim
    const [flashGiveawayListing] = await testDb
      .insert(listings)
      .values({
        sellerId: DEMO_USERS.minhHust.id,
        categoryId: defaultCategoryId,
        title: 'Tặng 0đ tài liệu Cấu trúc dữ liệu kiểm thử đua khóa',
        searchText: 'tang 0d tai lieu cau truc du lieu kiem thu dua khoa',
        slug: `p03-stress-flash-${crypto.randomUUID().slice(0, 8)}`,
        description: 'Kiểm thử claimFlashGiveawayInDomain khóa listings trước users.',
        priceVnd: 0,
        isGiveaway: true,
        isNegotiable: false,
        hanoiDistrict: 'HAI_BA_TRUNG',
        landmarkId: defaultLandmarkId,
        status: 'ACTIVE',
      })
      .returning();

    const qrPayload = generateDynamicHandshakePayload({
      appointmentId: createdQrAppt.data.appointmentId,
      buyerId: DEMO_USERS.linhFpt.id,
      now,
    });

    // Fire overlapping operations concurrently!
    const [
      boostRes1,
      boostRes2,
      handshakeRes,
      expireRawRes,
      flashClaimFpt,
      flashClaimUlis,
    ] = await Promise.all([
      boostListingWithCamCoin(
        {
          userId: DEMO_USERS.minhHust.id,
          listingId: boostListing!.id,
          idempotencyKey: `p03-boost-1-${boostListing!.id}`,
          now,
        },
        testDb
      ),
      boostListingWithCamCoin(
        {
          userId: DEMO_USERS.minhHust.id,
          listingId: boostListing!.id,
          idempotencyKey: `p03-boost-2-${boostListing!.id}`,
          now,
        },
        testDb
      ),
      completeAppointmentWithHandshakeForSeller({
        actorUserId: DEMO_USERS.minhHust.id,
        appointmentId: createdQrAppt.data.appointmentId,
        handshakeInput: qrPayload.token,
        database: testDb,
        now,
      }),
      testDb.execute(
        sql`SELECT public.campass_expire_stale_appointments(${now.toISOString()}::timestamptz) AS res`
      ),
      claimFlashGiveawayInDomain(
        testDb,
        {
          listingId: flashGiveawayListing!.id,
          claimerId: DEMO_USERS.linhFpt.id,
        },
        { now }
      ),
      claimFlashGiveawayInDomain(
        testDb,
        {
          listingId: flashGiveawayListing!.id,
          claimerId: DEMO_USERS.linhUlis.id,
        },
        { now }
      ),
    ]);

    // Exactly 1 boost debit succeeded (-20 CamCoin), the concurrent duplicate gets CONFLICT
    const boostSuccessCount = [boostRes1, boostRes2].filter((r) => r.ok).length;
    expect(boostSuccessCount).toBe(1);

    expect(handshakeRes.ok).toBe(true);

    const expireRows = extractQueryRows<{
      res: { expired_unconfirmed_count: number };
    }>(expireRawRes);
    expect(
      Number(expireRows[0]?.res?.expired_unconfirmed_count ?? 0)
    ).toBeGreaterThanOrEqual(1);

    // Exactly 1 flash claimer wins the 0đ item
    const claimedFlashCount = [flashClaimFpt, flashClaimUlis].filter(
      (r) => r.ok && r.outcome === 'CLAIMED'
    ).length;
    expect(claimedFlashCount).toBe(1);

    // Verify CamCoin balances & zero lingering staked coins across all 3 users:
    // - minhHust: 200 initial - 20 (boost) + 15 (completed pass bonus, stake refunded) + 0 (stale stake refunded) = 195, staked = 0
    // - linhFpt:  200 initial + 15 (completed pass bonus, stake refunded) = 215, staked = 0
    // - linhUlis: 200 initial + 0 (stale stake refunded) = 200, staked = 0
    const finalUsers = await testDb
      .select({
        id: users.id,
        camcoinBalance: users.camcoinBalance,
        camcoinStaked: users.camcoinStaked,
      })
      .from(users);

    const byId = new Map(finalUsers.map((u) => [u.id, u]));
    expect(byId.get(DEMO_USERS.minhHust.id)).toEqual({
      id: DEMO_USERS.minhHust.id,
      camcoinBalance: 195,
      camcoinStaked: 0,
    });
    expect(byId.get(DEMO_USERS.linhFpt.id)).toEqual({
      id: DEMO_USERS.linhFpt.id,
      camcoinBalance: 215,
      camcoinStaked: 0,
    });
    expect(byId.get(DEMO_USERS.linhUlis.id)).toEqual({
      id: DEMO_USERS.linhUlis.id,
      camcoinBalance: 200,
      camcoinStaked: 0,
    });
  });
});
