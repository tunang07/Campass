import 'server-only';

import { asc, eq } from 'drizzle-orm';
import { db, type AppDatabase } from '@/db';
import { ensureDatabaseReady } from '@/db/ensure-ready';
import { categories } from '@/db/schema';
import {
  CAMPASS_CATEGORIES,
  CATEGORY_BY_SLUG,
  VALID_CATEGORY_SLUGS,
  type CategoryDefinition,
  type ValidCategorySlug,
} from '@/lib/constants/categories';

export {
  CAMPASS_CATEGORIES,
  CATEGORY_BY_SLUG,
  VALID_CATEGORY_SLUGS,
  type CategoryDefinition,
  type ValidCategorySlug,
};

/**
 * Truy vấn danh mục sản phẩm trực tiếp từ bảng `categories` (sắp xếp theo `sortOrder`).
 */
export async function listCategoriesFromDb(database: AppDatabase = db) {
  if (database === db) {
    await ensureDatabaseReady();
  }
  return database.select().from(categories).orderBy(asc(categories.sortOrder));
}

export async function getCategoryBySlugFromDb(
  slug: string,
  database: AppDatabase = db
) {
  if (database === db) {
    await ensureDatabaseReady();
  }
  const rows = await database
    .select()
    .from(categories)
    .where(eq(categories.slug, slug))
    .limit(1);
  return rows[0] ?? null;
}
