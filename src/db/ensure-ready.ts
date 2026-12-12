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

      // Idempotent backfill nếu .local-pgdata cũ chưa có đủ 3 Combo hoặc tin mẫu cũ chưa được nâng cấp ảnh thật
      try {
        const [bundleRows, emptyImgRows] = await Promise.all([
          db.execute(
            sql`SELECT count(*)::int AS c FROM public.listing_bundles`
          ),
          db.execute(
            sql`SELECT count(*)::int AS c FROM public.listings WHERE slug = 'giai-tich-1-mi1111-dai-hoc-bach-khoa-ha-noi' AND jsonb_array_length(images) = 0`
          ),
        ]);
        const bundleCount = Number(
          extractQueryRows<{ c: number }>(bundleRows)[0]?.c ?? 0
        );
        const emptySeedImgCount = Number(
          extractQueryRows<{ c: number }>(emptyImgRows)[0]?.c ?? 0
        );
        if (bundleCount < 3 || emptySeedImgCount > 0) {
          await seedDatabase();
        }
      } catch {
        // Ignore on partial test schemas
      }
    })();
  }

  await globalThis.__campassDbBootstrappedPromise;
}
