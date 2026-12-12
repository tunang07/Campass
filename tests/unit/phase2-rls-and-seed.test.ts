import { PGlite } from '@electric-sql/pglite';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import { unaccent } from '@electric-sql/pglite/contrib/unaccent';
import { drizzle } from 'drizzle-orm/pglite';
import { describe, expect, it } from 'vitest';
import type { AppDatabase } from '@/db';
import { applyMigrationsToPglite } from '@/db/migrate-runner';
import * as schema from '@/db/schema';
import { DEMO_USERS, seedDatabase } from '@/db/seed';

describe('Phase 2 DoD — Core PostgreSQL 16 Schema, Hanoi Seed & RLS Deny-All Boundary', () => {
  it('migrates 10 core tables, seeds Hanoi landmarks/categories, and blocks Client INSERT on listings via RLS', async () => {
    const pglite = new PGlite({
      extensions: { pg_trgm, unaccent },
    });

    try {
      const applied = await applyMigrationsToPglite(pglite);
      expect(applied.length).toBeGreaterThanOrEqual(1);

      const testDb = drizzle(pglite, { schema }) as unknown as AppDatabase;
      const seedResult = await seedDatabase(testDb);

      expect(seedResult.categoriesCount).toBe(10);
      expect(seedResult.landmarksCount).toBeGreaterThanOrEqual(50);
      expect(seedResult.demoListingsCount).toBeGreaterThanOrEqual(5);

      // Verify RLS is enabled on 100% of public business tables
      const rlsTables = await pglite.query<{ tablename: string; rowsecurity: boolean }>(`
        SELECT tablename, rowsecurity
        FROM pg_tables
        WHERE schemaname = 'public'
          AND tablename <> '_campass_migrations'
      `);
      expect(rlsTables.rows.length).toBeGreaterThanOrEqual(10);
      for (const row of rlsTables.rows) {
        expect(row.rowsecurity, `Expected RLS enabled on ${row.tablename}`).toBe(true);
      }

      // Simulate Supabase JS Client authenticated role trying to INSERT directly into listings -> MUST BE REJECTED BY REVOKE + RLS
      await expect(
        pglite.exec(`
          BEGIN;
          SET LOCAL ROLE authenticated;
          SET LOCAL "request.jwt.claim.sub" = '${DEMO_USERS.minhHust.id}';
          INSERT INTO public.listings (
            seller_id, category_id, title, search_text, slug, description,
            price_vnd, hanoi_district, landmark_id
          ) VALUES (
            '${DEMO_USERS.minhHust.id}', 1, 'Bypass Client Insert', 'bypass client insert',
            'bypass-client-insert', 'Should fail RLS', 10000, 'CAU_GIAY', 1
          );
          COMMIT;
        `)
      ).rejects.toThrow(/permission denied|row-level security policy/i);
      await pglite.exec('ROLLBACK;');

      // Simulate anon role trying to read encrypted phone numbers in users -> MUST BE BLOCKED BY REVOKE (0 leaked rows)
      await expect(
        pglite.transaction(async (tx) => {
          await tx.exec('SET LOCAL ROLE anon;');
          await tx.query('SELECT id, phone_encrypted FROM public.users');
        })
      ).rejects.toThrow(/permission denied/i);
    } finally {
      await pglite.close();
    }
  });
});
