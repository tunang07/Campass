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
  createAppointmentInDatabase,
  getAppointmentDetailForParticipant,
  transitionAppointmentState,
} from '@/modules/appointments';
import {
  boostListingWithCamCoin,
  grantEduVerifiedBonusInDatabase,
} from '@/modules/camcoin';
import { searchListings } from '@/modules/search';

describe('Phase 8 DoD — Immutable CamCoin Ledger Trigger, 5x Concurrent Boost Race Protection, Anti-Sybil & 6-Digit PIN Stake', () => {
  it('blocks UPDATE/DELETE via Postgres Trigger, deducts 20 CamCoin only ONCE on 5 concurrent Boosts, and enforces Anti-Sybil + 6-digit PIN', async () => {
    const pglite = new PGlite({ extensions: { pg_trgm, unaccent } });
    try {
      await applyMigrationsToPglite(pglite);
      const testDb = drizzle(pglite, { schema }) as unknown as AppDatabase;
      await seedDatabase(testDb);

      // 1. Grant +150 .edu.vn bonus idempotently (100 -> 250)
      const eduGrant1 = await grantEduVerifiedBonusInDatabase(
        DEMO_USERS.minhHust.id,
        testDb
      );
      const eduGrant2 = await grantEduVerifiedBonusInDatabase(
        DEMO_USERS.minhHust.id,
        testDb
      );
      expect(eduGrant1.ok && eduGrant1.data.newBalance).toBe(250);
      expect(eduGrant2.ok && eduGrant2.data.rewarded).toBe(false);

      // 2. DoD Phase 8: Attempting UPDATE or DELETE on camcoin_ledger_entries MUST be blocked by Postgres Trigger!
      await expect(
        pglite.exec(
          `UPDATE public.camcoin_ledger_entries SET delta_available = 999999;`
        )
      ).rejects.toThrow(/immutable \(append-only\)/i);

      await expect(
        pglite.exec(`DELETE FROM public.camcoin_ledger_entries;`)
      ).rejects.toThrow(/immutable \(append-only\)/i);

      // 3. DoD Phase 8: Fire 5 concurrent Boost requests on the same listing simultaneously -> ONLY 1 deducts 20 CamCoin!
      const minhItems = await searchListings(
        { query: 'giai tich bach khoa' },
        testDb
      );
      const targetListingId = minhItems.items[0]!.id;

      const concurrentResults = await Promise.all(
        [1, 2, 3, 4, 5].map((i) =>
          boostListingWithCamCoin(
            {
              userId: DEMO_USERS.minhHust.id,
              listingId: targetListingId,
              idempotencyKey: `concurrent-boost-attempt-${i}`,
            },
            testDb
          )
        )
      );

      const succeededBoosts = concurrentResults.filter((r) => r.ok);
      expect(succeededBoosts).toHaveLength(1);

      const minhAfterBoost = (
        await testDb
          .select()
          .from(schema.users)
          .where(eq(schema.users.id, DEMO_USERS.minhHust.id))
      )[0]!;
      expect(minhAfterBoost.camcoinBalance).toBe(230); // 250 - 20 = 230 (deducted ONCE!)

      // 4. Staked 15 CamCoin + 6-Digit PIN + 7-Day Anti-Sybil verification
      const giveawayItems = await searchListings(
        { onlyGiveaway: true, sellerId: DEMO_USERS.minhHust.id },
        testDb
      );
      const giveawayListing = giveawayItems.items[0]!;
      const now = new Date('2026-12-15T02:00:00.000Z');
      const meetupAt = new Date('2026-12-16T03:00:00.000Z');

      const appt1 = await createAppointmentInDatabase(
        {
          buyerId: DEMO_USERS.linhFpt.id,
          listingId: giveawayListing.id,
          meetupLandmarkId: 1,
          meetupScheduledAt: meetupAt,
          stakeCamCoin: true,
        },
        testDb,
        now
      );
      expect(appt1.ok).toBe(true);
      if (!appt1.ok) throw new Error('Expected appt1');

      const acceptStaked = await transitionAppointmentState({
        actorUserId: DEMO_USERS.minhHust.id,
        appointmentId: appt1.data.appointmentId,
        transition: 'ACCEPT_RESERVE',
        enableCamCoinStakeOnAccept: true,
        database: testDb,
        now,
      });
      expect(acceptStaked.ok).toBe(true);
      if (!acceptStaked.ok) throw new Error('Expected staked accept');
      expect('generatedHandoverPin' in acceptStaked.data).toBe(false);

      // Seller CANNOT see PIN, only Buyer (Linh) sees buyerHandoverPinToReadInPerson
      const buyerDetail = await getAppointmentDetailForParticipant(
        DEMO_USERS.linhFpt.id,
        appt1.data.appointmentId,
        testDb
      );
      const sellerDetail = await getAppointmentDetailForParticipant(
        DEMO_USERS.minhHust.id,
        appt1.data.appointmentId,
        testDb
      );
      expect(sellerDetail?.buyerHandoverPinToReadInPerson).toBeNull();
      const pin = buyerDetail?.buyerHandoverPinToReadInPerson ?? '';
      expect(pin).toMatch(/^\d{6}$/);

      // Wrong 6-digit PIN is rejected
      const wrongPinAttempt = await transitionAppointmentState({
        actorUserId: DEMO_USERS.minhHust.id,
        appointmentId: appt1.data.appointmentId,
        transition: 'COMPLETE_PASSED',
        handoverPinInput: '000000',
        database: testDb,
        now: meetupAt,
      });
      expect(wrongPinAttempt.ok).toBe(false);

      // Correct 6-digit PIN refunds 15 stake + awards +30 giveaway bonus to Minh (230 -> 260) & +15 to Linh (100 -> 115)
      const rightPinAttempt = await transitionAppointmentState({
        actorUserId: DEMO_USERS.minhHust.id,
        appointmentId: appt1.data.appointmentId,
        transition: 'COMPLETE_PASSED',
        handoverPinInput: pin,
        database: testDb,
        now: meetupAt,
      });
      expect(rightPinAttempt.ok).toBe(true);

      const minhAfterPass1 = (
        await testDb
          .select()
          .from(schema.users)
          .where(eq(schema.users.id, DEMO_USERS.minhHust.id))
      )[0]!;
      expect(minhAfterPass1.camcoinBalance).toBe(260);
      expect(minhAfterPass1.camcoinStaked).toBe(0);

      // 5. Anti-Sybil: 2nd completed appointment between Minh & Linh 1 day later gets ZERO bonus CamCoin!
      const appt2 = await createAppointmentInDatabase(
        {
          buyerId: DEMO_USERS.linhFpt.id,
          listingId: targetListingId,
          meetupLandmarkId: 1,
          meetupScheduledAt: new Date('2026-12-17T03:00:00.000Z'),
        },
        testDb,
        new Date('2026-12-16T05:00:00.000Z')
      );
      if (!appt2.ok) throw new Error('Expected appt2');

      const appt2MeetupAt = new Date('2026-12-17T03:00:00.000Z');
      await transitionAppointmentState({
        actorUserId: DEMO_USERS.minhHust.id,
        appointmentId: appt2.data.appointmentId,
        transition: 'ACCEPT_RESERVE',
        database: testDb,
        now: new Date('2026-12-16T06:00:00.000Z'),
      });
      await transitionAppointmentState({
        actorUserId: DEMO_USERS.minhHust.id,
        appointmentId: appt2.data.appointmentId,
        transition: 'COMPLETE_PASSED',
        database: testDb,
        now: appt2MeetupAt,
      });
      await transitionAppointmentState({
        actorUserId: DEMO_USERS.linhFpt.id,
        appointmentId: appt2.data.appointmentId,
        transition: 'COMPLETE_PASSED',
        database: testDb,
        now: appt2MeetupAt,
      });

      const minhAfterSybilAttempt = (
        await testDb
          .select()
          .from(schema.users)
          .where(eq(schema.users.id, DEMO_USERS.minhHust.id))
      )[0]!;
      expect(minhAfterSybilAttempt.camcoinBalance).toBe(260); // Still 260 — Anti-Sybil blocked 2nd reward in same week!
    } finally {
      await pglite.close();
    }
  });
});
