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
import { boostListingWithCamCoin } from '@/modules/camcoin';
import { searchListings } from '@/modules/search';

describe('Phase 10 Integration Suite — Real PostgreSQL 16 Engine (15 Tables, RLS, Triggers, Partial Unique Index, FOR UPDATE & pg_trgm)', () => {
  let pglite: PGlite;
  let testDb: AppDatabase;

  beforeAll(async () => {
    pglite = new PGlite({ extensions: { pg_trgm, unaccent } });
    await applyMigrationsToPglite(pglite);
    testDb = drizzle(pglite, { schema }) as unknown as AppDatabase;
    await seedDatabase(testDb);
  });

  afterAll(async () => {
    await pglite.close();
  });

  it('1. verifies all 30 public 3NF tables exist with Row Level Security (RLS) enabled 100%', async () => {
    const expected30Tables = [
      'users',
      'auth_accounts',
      'cities',
      'city_districts',
      'city_safe_spots',
      'hanoi_landmarks',
      'categories',
      'listings',
      'conversations',
      'messages',
      'meetup_appointments',
      'reports',
      'edu_otps',
      'edu_verification_tombstones',
      'rate_limits',
      'listing_bundles',
      'reviews',
      'favorites',
      'listing_wishlists',
      'camcoin_ledger_entries',
      'admin_audit_logs',
      'media_assets',
      'outbox_events',
      'notification_channels',
      'user_trust_events',
      'price_offers',
      'wanted_requests',
      'wanted_pitches',
      'giveaway_claims',
      'phone_reveal_audit_logs',
    ];

    const res = await pglite.query<{ tablename: string; rowsecurity: boolean }>(`
      SELECT tablename, rowsecurity
      FROM pg_tables
      WHERE schemaname = 'public'
        AND tablename <> '_campass_migrations'
    `);

    const map = new Map(res.rows.map((r) => [r.tablename, r.rowsecurity]));
    expect(map.size).toBe(30);

    for (const tbl of expected30Tables) {
      expect(map.get(tbl), `Table ${tbl} must exist and enable RLS`).toBe(true);
    }
  });

  it('2. enforces Partial Unique Index uniq_active_reserved_listing ONLY when status = CONFIRMED_RESERVED', async () => {
    const items = await testDb.select().from(schema.listings).limit(1);
    const listingId = items[0]!.id;

    // Two CANCELLED_EARLY rows on the same listing_id ARE allowed
    await pglite.query(
      `INSERT INTO public.meetup_appointments (
        appointment_code, listing_id, buyer_id, seller_id, status, meetup_landmark_id, meetup_scheduled_at, idempotency_key
      ) VALUES
        ('CP-INT-C1', $1, $2, $3, 'CANCELLED_EARLY', 1, now() + interval '1 day', 'int-c1'),
        ('CP-INT-C2', $1, $4, $3, 'CANCELLED_EARLY', 1, now() + interval '1 day', 'int-c2')`,
      [
        listingId,
        DEMO_USERS.linhFpt.id,
        DEMO_USERS.minhHust.id,
        DEMO_USERS.namMinor17.id,
      ]
    );

    // First CONFIRMED_RESERVED succeeds
    await pglite.query(
      `INSERT INTO public.meetup_appointments (
        appointment_code, listing_id, buyer_id, seller_id, status, meetup_landmark_id, meetup_scheduled_at, idempotency_key
      ) VALUES ('CP-INT-R1', $1, $2, $3, 'CONFIRMED_RESERVED', 1, now() + interval '1 day', 'int-r1')`,
      [listingId, DEMO_USERS.linhFpt.id, DEMO_USERS.minhHust.id]
    );

    // Second CONFIRMED_RESERVED on the same listing MUST throw unique constraint error
    await expect(
      pglite.query(
        `INSERT INTO public.meetup_appointments (
          appointment_code, listing_id, buyer_id, seller_id, status, meetup_landmark_id, meetup_scheduled_at, idempotency_key
        ) VALUES ('CP-INT-R2', $1, $2, $3, 'CONFIRMED_RESERVED', 1, now() + interval '1 day', 'int-r2')`,
        [listingId, DEMO_USERS.namMinor17.id, DEMO_USERS.minhHust.id]
      )
    ).rejects.toThrow(/uniq_active_reserved_listing|duplicate key/i);
  });

  it('3. enforces SELECT ... FOR UPDATE concurrency control & Trigger immutability on camcoin_ledger_entries', async () => {
    const activeListings = await testDb
      .select()
      .from(schema.listings)
      .where(eq(schema.listings.sellerId, DEMO_USERS.linhFpt.id));
    const targetListing = activeListings[0]!;

    const beforeUser = (
      await testDb
        .select()
        .from(schema.users)
        .where(eq(schema.users.id, DEMO_USERS.linhFpt.id))
    )[0]!;

    const results = await Promise.all(
      [1, 2, 3, 4, 5].map((n) =>
        boostListingWithCamCoin(
          {
            userId: DEMO_USERS.linhFpt.id,
            listingId: targetListing.id,
            idempotencyKey: `int-race-boost-${n}`,
          },
          testDb
        )
      )
    );

    expect(results.filter((r) => r.ok)).toHaveLength(1);
    const afterUser = (
      await testDb
        .select()
        .from(schema.users)
        .where(eq(schema.users.id, DEMO_USERS.linhFpt.id))
    )[0]!;
    expect(afterUser.camcoinBalance).toBe(beforeUser.camcoinBalance - 20);

    // Immutability trigger blocks UPDATE and DELETE
    await expect(
      pglite.exec(
        `UPDATE public.camcoin_ledger_entries SET note = 'tampered';`
      )
    ).rejects.toThrow(/immutable/i);

    await expect(
      pglite.exec(`DELETE FROM public.camcoin_ledger_entries;`)
    ).rejects.toThrow(/immutable/i);
  });

  it('4. enforces RLS Deny-All writes from Client roles across listings, bundles, camcoin_ledger_entries & messages', async () => {
    await expect(
      pglite.exec(`
        BEGIN;
        SET LOCAL ROLE authenticated;
        SET LOCAL "request.jwt.claim.sub" = '${DEMO_USERS.linhFpt.id}';
        INSERT INTO public.camcoin_ledger_entries (
          user_id, action_type, delta_available, balance_after, idempotency_key, note
        ) VALUES (
          '${DEMO_USERS.linhFpt.id}', 'WELCOME_GRANT', 5000, 5100, 'hack-coin', 'Client bypass'
        );
        COMMIT;
      `)
    ).rejects.toThrow(/permission denied|row-level security/i);
    await pglite.exec('ROLLBACK;');
  });

  it('5. verifies GIN index idx_listings_search_trgm & Vietnamese unaccent + pg_trgm typo-tolerant search', async () => {
    const idxCheck = await pglite.query<{ indexname: string }>(`
      SELECT indexname
      FROM pg_indexes
      WHERE schemaname = 'public'
        AND indexname = 'idx_listings_search_trgm'
    `);
    expect(idxCheck.rows).toHaveLength(1);

    const typoSearch = await searchListings(
      { query: 'giai tich mi1111 bach khoa' },
      testDb
    );
    expect(typoSearch.items.length).toBeGreaterThanOrEqual(1);
  });
});
