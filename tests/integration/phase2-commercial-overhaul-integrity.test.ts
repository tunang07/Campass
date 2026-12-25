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
import { runWithTransactionalIdempotency } from '@/lib/idempotency';
import {
  createAppointmentInDatabase,
  getAppointmentDetailForParticipant,
  transitionAppointmentState,
} from '@/modules/appointments';
import { deleteMyListingForUser } from '@/modules/catalog';
import { searchListings } from '@/modules/search';
import {
  createWishlistAlertForUser,
  MAX_ACTIVE_WISHLISTS_PER_USER,
} from '@/modules/wishlist';
import { actionErr } from '@/types/actions';

describe('Phase 2 Commercial Overhaul — ACID Rollback, Snapshots, Anti-Fraud State Machine & GIN FTS', () => {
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

  it('rolls back partial DB writes inside runWithTransactionalIdempotency even when idempotencyKey is omitted', async () => {
    const markerKey = `rollback-proof-${crypto.randomUUID()}`;

    const outcome = await runWithTransactionalIdempotency(
      testDb,
      {
        scope: 'phase2.rollback_proof',
        userId: DEMO_USERS.minhHust.id,
        idempotencyKey: undefined,
      },
      async (tx) => {
        await tx.insert(schema.rateLimits).values({
          key: markerKey,
          count: 1,
          resetAt: new Date(Date.now() + 60_000),
        });
        return actionErr('CONFLICT', 'Simulated business failure after partial write');
      }
    );

    expect(outcome.ok).toBe(false);
    const leakedRows = await testDb
      .select()
      .from(schema.rateLimits)
      .where(eq(schema.rateLimits.key, markerKey));
    expect(leakedRows).toHaveLength(0);
  });

  it('blocks cross-user idempotencyKey IDOR, client-inflated price, unconsented CamCoin staking, past-time ACCEPT_RESERVE, early MET_NO_DEAL, and deleting CONFIRMED_RESERVED listings while preserving historical snapshots', async () => {
    const activeItems = await testDb
      .select()
      .from(schema.listings)
      .where(eq(schema.listings.status, 'ACTIVE'));
    const paidItem = activeItems.find(
      (item) =>
        item.sellerId === DEMO_USERS.minhHust.id &&
        !item.isGiveaway &&
        item.priceVnd >= 50_000
    );
    expect(paidItem).toBeDefined();
    if (!paidItem) return;

    const now = new Date('2026-12-26T02:00:00.000Z');
    const meetupAt = new Date('2026-12-26T06:00:00.000Z');
    const sharedIdemKey = `phase2-idem-${crypto.randomUUID()}`;

    // 1. Client-inflated agreedReferencePriceVnd > listing.priceVnd MUST be rejected
    const inflated = await createAppointmentInDatabase(
      {
        buyerId: DEMO_USERS.linhFpt.id,
        listingId: paidItem.id,
        meetupLandmarkId: 1,
        meetupScheduledAt: meetupAt,
        agreedReferencePriceVnd: paidItem.priceVnd + 50_000,
        idempotencyKey: `inflated-${crypto.randomUUID()}`,
      },
      testDb,
      now
    );
    expect(inflated.ok).toBe(false);
    if (!inflated.ok) {
      expect(inflated.code).toBe('VALIDATION_ERROR');
    }

    // 2. Valid booking WITHOUT CamCoin stake consent stores snapshots
    const booked = await createAppointmentInDatabase(
      {
        buyerId: DEMO_USERS.linhFpt.id,
        listingId: paidItem.id,
        meetupLandmarkId: 1,
        meetupScheduledAt: meetupAt,
        stakeCamCoin: false,
        idempotencyKey: sharedIdemKey,
      },
      testDb,
      now
    );
    expect(booked.ok).toBe(true);
    if (!booked.ok) return;

    // 3. Cross-user idempotencyKey replay MUST return CONFLICT (never leak User A's appointment)
    const crossUserReplay = await createAppointmentInDatabase(
      {
        buyerId: DEMO_USERS.adminHanoi.id,
        listingId: paidItem.id,
        meetupLandmarkId: 1,
        meetupScheduledAt: meetupAt,
        idempotencyKey: sharedIdemKey,
      },
      testDb,
      now
    );
    expect(crossUserReplay.ok).toBe(false);
    if (!crossUserReplay.ok) {
      expect(crossUserReplay.code).toBe('CONFLICT');
    }

    // 4. Seller CANNOT unilaterally lock Buyer's CamCoin without buyerStakeConsent
    const forcedStake = await transitionAppointmentState({
      actorUserId: DEMO_USERS.minhHust.id,
      appointmentId: booked.data.appointmentId,
      transition: 'ACCEPT_RESERVE',
      enableCamCoinStakeOnAccept: true,
      database: testDb,
      now,
    });
    expect(forcedStake.ok).toBe(false);
    if (!forcedStake.ok) {
      expect(forcedStake.code).toBe('FORBIDDEN');
    }

    // 5. Seller CANNOT accept an appointment whose meetupScheduledAt has already passed
    const pastAccept = await transitionAppointmentState({
      actorUserId: DEMO_USERS.minhHust.id,
      appointmentId: booked.data.appointmentId,
      transition: 'ACCEPT_RESERVE',
      enableCamCoinStakeOnAccept: false,
      database: testDb,
      now: new Date(meetupAt.getTime() + 60_000),
    });
    expect(pastAccept.ok).toBe(false);
    if (!pastAccept.ok) {
      expect(pastAccept.code).toBe('CONFLICT');
    }

    // 6. Legitimate ACCEPT_RESERVE succeeds
    const accepted = await transitionAppointmentState({
      actorUserId: DEMO_USERS.minhHust.id,
      appointmentId: booked.data.appointmentId,
      transition: 'ACCEPT_RESERVE',
      enableCamCoinStakeOnAccept: false,
      database: testDb,
      now,
    });
    expect(accepted.ok).toBe(true);

    // 7. Early MET_NO_DEAL (2 hours before meetup) MUST be blocked to prevent late-cancel evasion
    const earlyNoDeal = await transitionAppointmentState({
      actorUserId: DEMO_USERS.minhHust.id,
      appointmentId: booked.data.appointmentId,
      transition: 'MET_NO_DEAL',
      database: testDb,
      now: new Date(meetupAt.getTime() - 2 * 60 * 60 * 1000),
    });
    expect(earlyNoDeal.ok).toBe(false);
    if (!earlyNoDeal.ok) {
      expect(earlyNoDeal.code).toBe('CONFLICT');
    }

    // 8. Seller CANNOT delete a listing with an active CONFIRMED_RESERVED appointment
    const blockedDelete = await deleteMyListingForUser(
      DEMO_USERS.minhHust.id,
      paidItem.id,
      testDb
    );
    expect(blockedDelete.ok).toBe(false);
    if (!blockedDelete.ok) {
      expect(blockedDelete.code).toBe('CONFLICT');
    }

    // 9. Historical snapshot preserves original title & price even if listing row is mutated later
    const originalTitle = paidItem.title;
    const originalPrice = paidItem.priceVnd;
    await testDb
      .update(schema.listings)
      .set({ title: 'Tiêu đề bị sửa sau khi chốt hẹn', priceVnd: 1_000 })
      .where(eq(schema.listings.id, paidItem.id));

    const detail = await getAppointmentDetailForParticipant(
      DEMO_USERS.linhFpt.id,
      booked.data.appointmentId,
      testDb,
      now
    );
    expect(detail?.listing.title).toBe(originalTitle);
    expect(detail?.listing.priceVnd).toBe(originalPrice);
  });

  it('uses the GIN-indexed search_tsv column cleanly on PGlite and enforces active wishlist cap', async () => {
    const searchRes = await searchListings({ query: 'giai tich' }, testDb);
    expect(searchRes.items.length).toBeGreaterThan(0);

    const capUserId = crypto.randomUUID();
    await testDb.insert(schema.users).values({
      id: capUserId,
      username: `wl_cap_${crypto.randomBytes(2).toString('hex')}`,
      email: `wl_cap_${crypto.randomBytes(2).toString('hex')}@gmail.com`,
      fullName: 'Sinh Viên Test Wishlist',
      dateOfBirth: '2004-05-10',
      persona: 'UNIVERSITY_STUDENT',
      hanoiDistrict: 'HAI_BA_TRUNG',
      primaryLandmarkId: 1,
    });

    for (let i = 0; i < MAX_ACTIVE_WISHLISTS_PER_USER; i += 1) {
      const res = await createWishlistAlertForUser(
        capUserId,
        { keyword: `Giao trinh mon ${i + 1}` },
        testDb
      );
      expect(res.ok).toBe(true);
    }

    const overflow = await createWishlistAlertForUser(
      capUserId,
      { keyword: 'Mon thu 21 vuot tran' },
      testDb
    );
    expect(overflow.ok).toBe(false);
    if (!overflow.ok) {
      expect(overflow.code).toBe('RATE_LIMITED');
    }
  });
});
