import { sql } from 'drizzle-orm';
import { env } from '@/lib/env';
import { db, extractQueryRows, isPgliteUrl } from './index';
import { runDatabaseMigrations } from './migrate-runner';
import { seedDatabase } from './seed';

declare global {
  var __campassDbBootstrappedPromise: Promise<void> | undefined;
}

export async function ensureDatabaseReady(): Promise<void> {
  if (!isPgliteUrl(env.DATABASE_URL)) {
    return;
  }

  if (!globalThis.__campassDbBootstrappedPromise) {
    globalThis.__campassDbBootstrappedPromise = (async () => {
      const result = await runDatabaseMigrations(env.DATABASE_URL);
      if (result.applied.length > 0) {
        await seedDatabase();
        return;
      }

      // Idempotent backfill nếu .local-pgdata cũ chưa có đủ dữ liệu mẫu 3 Combo cụm trường
      try {
        const rows = extractQueryRows<{ c: number }>(
          await db.execute(
            sql`SELECT count(*)::int AS c FROM public.listing_bundles`
          )
        );
        if (Number(rows[0]?.c ?? 0) < 3) {
          await seedDatabase();
        }
      } catch {
        // Ignore on partial test schemas
      }
    })();
  }

  await globalThis.__campassDbBootstrappedPromise;
}
