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

      // Idempotent backfill nếu .local-pgdata cũ chưa đồng bộ Combo, ảnh 1:1 mới, danh mục SSOT hoặc còn tiền tố "Tặng 0đ "
      try {
        const [bundleRows, staleSeedRows, staleCategoryRows] = await Promise.all([
          db.execute(
            sql`SELECT count(*)::int AS c FROM public.listing_bundles`
          ),
          db.execute(
            sql`SELECT count(*)::int AS c FROM public.listings WHERE (slug = 'giai-tich-1-mi1111-dai-hoc-bach-khoa-ha-noi' AND jsonb_array_length(images) = 0) OR (slug = 'combo-cg-2-gia-do-laptop-nhom-nguyen-khoi' AND images::text NOT LIKE '%gia-do-laptop-nhom%') OR (slug = 'tang-0d-tai-lieu-lap-trinh-c-va-cau-truc-du-lieu-it3011-hust' AND title LIKE 'Tặng 0đ%')`
          ),
          db.execute(
            sql`SELECT count(*)::int AS c FROM public.categories WHERE slug = 'giao-trinh-dai-hoc' AND name <> 'Giáo trình ĐH'`
          ),
        ]);
        const bundleCount = Number(
          extractQueryRows<{ c: number }>(bundleRows)[0]?.c ?? 0
        );
        const staleSeedCount = Number(
          extractQueryRows<{ c: number }>(staleSeedRows)[0]?.c ?? 0
        );
        const staleCategoryCount = Number(
          extractQueryRows<{ c: number }>(staleCategoryRows)[0]?.c ?? 0
        );
        if (bundleCount < 3 || staleSeedCount > 0 || staleCategoryCount > 0) {
          await seedDatabase();
        }
      } catch {
        // Ignore on partial test schemas
      }
    })();
  }

  await globalThis.__campassDbBootstrappedPromise;
}
