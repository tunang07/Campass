import { PGlite } from '@electric-sql/pglite';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import { unaccent } from '@electric-sql/pglite/contrib/unaccent';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import { describe, expect, it } from 'vitest';
import type { AppDatabase } from '@/db';
import { applyMigrationsToPglite } from '@/db/migrate-runner';
import * as schema from '@/db/schema';
import { DEMO_USERS, seedDatabase } from '@/db/seed';
import {
  boostListingWithCamCoin,
  grantEduVerifiedBonusInDatabase,
  settleCompletedAppointmentCamCoinInTx,
} from '@/services/camcoin.service';

describe('Phase 10 Unit Suite #2 — CamCoin Anti-Sybil Bidirectional Pair Guard & Idempotency', () => {
  it('caps pairwise rewards to 1 per 7 days in BOTH directions (A->B and B->A) and unlocks after 8 days', async () => {
    const pglite = new PGlite({ extensions: { pg_trgm, unaccent } });
    try {
      await applyMigrationsToPglite(pglite);
      const testDb = drizzle(pglite, { schema }) as unknown as AppDatabase;
      await seedDatabase(testDb);

      const allListings = await testDb.select().from(schema.listings);
      const listing1 = allListings[0]!;

      // Create 3 completed appointment records across timeline
      const day1 = new Date('2026-12-01T03:00:00.000Z');
      const day3ReverseDirection = new Date('2026-12-03T03:00:00.000Z');
      const day10AfterCooldown = new Date('2026-12-10T03:00:00.000Z');

      const [a1, a2, a3] = await testDb
        .insert(schema.meetupAppointments)
        .values([
          {
            appointmentCode: 'CP-SYBIL1',
            listingId: listing1.id,
            buyerId: DEMO_USERS.linhFpt.id,
            sellerId: DEMO_USERS.minhHust.id,
            status: 'COMPLETED_PASSED',
            meetupLandmarkId: 1,
            meetupScheduledAt: day1,
            idempotencyKey: 'sybil-test-1',
          },
          {
            appointmentCode: 'CP-SYBIL2',
            listingId: listing1.id,
            // Reversed roles (Minh is buyer, Linh is seller) 2 days later!
            buyerId: DEMO_USERS.minhHust.id,
            sellerId: DEMO_USERS.linhFpt.id,
            status: 'COMPLETED_PASSED',
            meetupLandmarkId: 1,
            meetupScheduledAt: day3ReverseDirection,
            idempotencyKey: 'sybil-test-2',
          },
          {
            appointmentCode: 'CP-SYBIL3',
            listingId: listing1.id,
            buyerId: DEMO_USERS.linhFpt.id,
            sellerId: DEMO_USERS.minhHust.id,
            status: 'COMPLETED_PASSED',
            meetupLandmarkId: 1,
            meetupScheduledAt: day10AfterCooldown,
            idempotencyKey: 'sybil-test-3',
          },
        ])
        .returning();

      // Day 1: First completed deal between Minh & Linh -> REWARDED (+15 each -> 115)
      const res1 = await testDb.transaction((tx) =>
        settleCompletedAppointmentCamCoinInTx(tx, {
          appointmentId: a1!.id,
          sellerId: DEMO_USERS.minhHust.id,
          buyerId: DEMO_USERS.linhFpt.id,
          isGiveaway: false,
          now: day1,
        })
      );
      expect(res1.rewarded).toBe(true);

      // Day 3 (Reverse role A<->B within 7 days): Anti-Sybil MUST block farming!
      const res2 = await testDb.transaction((tx) =>
        settleCompletedAppointmentCamCoinInTx(tx, {
          appointmentId: a2!.id,
          sellerId: DEMO_USERS.linhFpt.id,
          buyerId: DEMO_USERS.minhHust.id,
          isGiveaway: true,
          now: day3ReverseDirection,
        })
      );
      expect(res2.rewarded).toBe(false);

      // Day 10 (> 7 days later): Cooldown expired -> REWARDED again (+30 giveaway to Minh -> 145)
      const res3 = await testDb.transaction((tx) =>
        settleCompletedAppointmentCamCoinInTx(tx, {
          appointmentId: a3!.id,
          sellerId: DEMO_USERS.minhHust.id,
          buyerId: DEMO_USERS.linhFpt.id,
          isGiveaway: true,
          now: day10AfterCooldown,
        })
      );
      expect(res3.rewarded).toBe(true);

      const minh = (
        await testDb
          .select()
          .from(schema.users)
          .where(eq(schema.users.id, DEMO_USERS.minhHust.id))
      )[0]!;
      expect(minh.camcoinBalance).toBe(145);

      // Verify idempotent duplicate calls on Boost & Edu Grant never double-credit or double-debit
      await grantEduVerifiedBonusInDatabase(DEMO_USERS.namMinor17.id, testDb);
      const dupEdu = await grantEduVerifiedBonusInDatabase(
        DEMO_USERS.namMinor17.id,
        testDb
      );
      expect(dupEdu.ok && dupEdu.data.newBalance).toBe(250);

      const b1 = await boostListingWithCamCoin(
        {
          userId: DEMO_USERS.minhHust.id,
          listingId: listing1.id,
          idempotencyKey: 'same-idem-boost',
        },
        testDb
      );
      const b2 = await boostListingWithCamCoin(
        {
          userId: DEMO_USERS.minhHust.id,
          listingId: listing1.id,
          idempotencyKey: 'same-idem-boost',
        },
        testDb
      );
      expect(b1.ok && b1.data.balanceAfter).toBe(125);
      expect(b2.ok && b2.data.alreadyProcessed).toBe(true);
      expect(b2.ok && b2.data.balanceAfter).toBe(125);
    } finally {
      await pglite.close();
    }
  });
});
