import { sql } from 'drizzle-orm';
import { env } from '@/lib/env';
import {
  db,
  extractQueryRows,
  isPgliteUrl,
  resetPgliteClientForRecovery,
} from './index';
import { runDatabaseMigrations } from './migrate-runner';
import { seedDatabase } from './seed';

declare global {
  var __campassDbBootstrappedPromise: Promise<void> | undefined;
}

function isPgliteInitFailure(error: unknown): boolean {
  const message =
    error instanceof Error ? error.message : String(error ?? '');
  return (
    message.includes('PGlite failed to initialize') ||
    message.includes('valid checkpoint record') ||
    message.includes('PGlite is closed')
  );
}

async function bootstrapPgliteOnce(): Promise<void> {
  let result: Awaited<ReturnType<typeof runDatabaseMigrations>>;

  try {
    result = await runDatabaseMigrations(env.DATABASE_URL);
  } catch (firstError) {
    if (!isPgliteInitFailure(firstError)) {
      throw firstError;
    }

    // Tự động phục hồi `.local-pgdata` bị lỗi WAL checkpoint (thường do tắt đột ngột
    // hoặc va chạm lock trên Windows), tránh treo vĩnh viễn dev server.
    console.warn(
      '[CamPass DB] Phát hiện .local-pgdata bị lỗi WAL checkpoint; đang tự động khởi tạo lại dữ liệu mẫu cục bộ...'
    );

    try {
      await resetPgliteClientForRecovery({
        databaseUrl: env.DATABASE_URL,
        wipeCorruptedDataDir: true,
      });
      result = await runDatabaseMigrations(env.DATABASE_URL);
    } catch (diskRecoveryError) {
      if (!isPgliteInitFailure(diskRecoveryError)) {
        throw diskRecoveryError;
      }
      // Nếu tiến trình khác vẫn đang giữ lock `.local-pgdata`, fallback sạch sang memory://
      console.warn(
        '[CamPass DB] .local-pgdata đang bị tiến trình khác khóa; chuyển tạm sang PGlite in-memory cho phiên này.'
      );
      await resetPgliteClientForRecovery({
        databaseUrl: env.DATABASE_URL,
        fallbackToMemory: true,
      });
      result = await runDatabaseMigrations(env.DATABASE_URL);
    }
  }

  const skipAutoSeed =
    process.env.NEXT_PHASE === 'phase-production-build' ||
    process.env.NODE_ENV === 'production';

  if (result.applied.length > 0) {
    if (!skipAutoSeed) {
      await seedDatabase();
    }
    return;
  }

  if (skipAutoSeed) {
    return;
  }

  // Idempotent backfill nếu .local-pgdata cũ chưa đồng bộ Combo, ảnh 1:1 mới, danh mục SSOT hoặc còn tiền tố "Tặng 0đ "
  try {
    const [bundleRows, staleSeedRows, staleCategoryRows, staleAuthorRows] =
      await Promise.all([
        db.execute(
          sql`SELECT count(*)::int AS c FROM public.listing_bundles`
        ),
        db.execute(
          sql`SELECT count(*)::int AS c FROM public.listings WHERE (slug = 'giai-tich-1-mi1111-dai-hoc-bach-khoa-ha-noi' AND (jsonb_array_length(images) = 0 OR university_code IS NULL OR course_code IS NULL)) OR (slug = 'combo-cg-2-gia-do-laptop-nhom-nguyen-khoi' AND images::text NOT LIKE '%gia-do-laptop-nhom%') OR (slug = 'tang-0d-tai-lieu-lap-trinh-c-va-cau-truc-du-lieu-it3011-hust' AND title LIKE 'Tặng 0đ%') OR (slug = 'combo-cg-4-tang-0d-khay-dung-tai-lieu-3-ngan' AND category_id IN (SELECT id FROM public.categories WHERE slug = 'giao-trinh-dai-hoc'))`
        ),
        db.execute(
          sql`SELECT count(*)::int AS c FROM public.categories WHERE slug = 'giao-trinh-dai-hoc' AND name <> 'Giáo trình ĐH'`
        ),
        db.execute(
          sql`SELECT count(*)::int AS c FROM public.listing_bundles b JOIN public.users u ON u.id = b.seller_id WHERE b.slug = 'combo-don-tro-ngo-175-xuan-thuy-cau-giay-4-mon' AND u.username = 'campass_admin'`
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
    const staleAuthorCount = Number(
      extractQueryRows<{ c: number }>(staleAuthorRows)[0]?.c ?? 0
    );
    if (
      bundleCount < 3 ||
      staleSeedCount > 0 ||
      staleCategoryCount > 0 ||
      staleAuthorCount > 0
    ) {
      await seedDatabase();
    }
  } catch {
    // Ignore on partial test schemas
  }
}

export async function ensureDatabaseReady(): Promise<void> {
  if (!isPgliteUrl(env.DATABASE_URL)) {
    return;
  }

  if (globalThis.__campassDbBootstrappedPromise) {
    try {
      await globalThis.__campassDbBootstrappedPromise;
      return;
    } catch {
      // Giải phóng promise bị reject từ lần gọi lỗi trước đó để không bị poisoned singleton vĩnh viễn
      globalThis.__campassDbBootstrappedPromise = undefined;
    }
  }

  const bootstrapPromise = bootstrapPgliteOnce().catch((err) => {
    if (globalThis.__campassDbBootstrappedPromise === bootstrapPromise) {
      globalThis.__campassDbBootstrappedPromise = undefined;
    }
    throw err;
  });

  globalThis.__campassDbBootstrappedPromise = bootstrapPromise;
  await bootstrapPromise;
}
