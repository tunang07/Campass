import 'server-only';

import { and, desc, eq, sql } from 'drizzle-orm';
import { db, type AppDatabase } from '@/db';
import { hanoiLandmarks, listingBundles } from '@/db/schema';
import type { HanoiDistrict } from '@/lib/constants/hanoi';
import { actionErr, actionOk, type ActionResult } from '@/types/actions';

export interface MyBundleRow {
  id: string;
  slug: string;
  title: string;
  status: 'ACTIVE' | 'CLOSED';
  hanoiDistrict: HanoiDistrict;
  landmarkShortName: string;
  moveOutDeadline: string;
  createdAt: string;
  totalItemsCount: number;
  remainingActiveCount: number;
  remainingReferencePriceVnd: number;
}

/**
 * Danh sách Combo dọn phòng của CHÍNH người dùng (lọc cứng theo `seller_id`).
 */
export async function listMyBundles(
  sellerId: string,
  database: AppDatabase = db
): Promise<MyBundleRow[]> {
  const rows = await database
    .select({
      id: listingBundles.id,
      slug: listingBundles.slug,
      title: listingBundles.title,
      status: listingBundles.status,
      hanoiDistrict: listingBundles.hanoiDistrict,
      landmarkShortName: hanoiLandmarks.shortName,
      moveOutDeadline: listingBundles.moveOutDeadline,
      createdAt: listingBundles.createdAt,
      totalItemsCount: sql<number>`(
        SELECT count(*)::int FROM listings l
        WHERE l.bundle_id = ${listingBundles.id}
          AND l.deleted_at IS NULL
          AND l.status NOT IN ('REMOVED', 'HIDDEN_REPORTED')
      )`,
      remainingActiveCount: sql<number>`(
        SELECT count(*)::int FROM listings l
        WHERE l.bundle_id = ${listingBundles.id}
          AND l.deleted_at IS NULL
          AND l.status = 'ACTIVE'
      )`,
      remainingReferencePriceVnd: sql<number>`(
        SELECT COALESCE(SUM(CASE WHEN l.is_giveaway THEN 0 ELSE l.price_vnd END), 0)::int
        FROM listings l
        WHERE l.bundle_id = ${listingBundles.id}
          AND l.deleted_at IS NULL
          AND l.status = 'ACTIVE'
      )`,
    })
    .from(listingBundles)
    .innerJoin(hanoiLandmarks, eq(listingBundles.landmarkId, hanoiLandmarks.id))
    .where(eq(listingBundles.sellerId, sellerId))
    .orderBy(desc(listingBundles.createdAt));

  return rows.map((row) => ({
    id: row.id,
    slug: row.slug,
    title: row.title,
    status: row.status,
    hanoiDistrict: row.hanoiDistrict,
    landmarkShortName: row.landmarkShortName,
    moveOutDeadline: row.moveOutDeadline.toISOString(),
    createdAt: row.createdAt.toISOString(),
    totalItemsCount: Number(row.totalItemsCount),
    remainingActiveCount: Number(row.remainingActiveCount),
    remainingReferencePriceVnd: Number(row.remainingReferencePriceVnd),
  }));
}

/**
 * Đóng / mở lại Combo của chính chủ — chống IDOR bằng điều kiện `seller_id = sellerId`.
 */
export async function setMyBundleStatus(
  sellerId: string,
  bundleId: string,
  nextStatus: 'ACTIVE' | 'CLOSED',
  database: AppDatabase = db
): Promise<ActionResult<{ bundleId: string; slug: string; status: 'ACTIVE' | 'CLOSED' }>> {
  const updated = await database
    .update(listingBundles)
    .set({ status: nextStatus, updatedAt: new Date() })
    .where(
      and(eq(listingBundles.id, bundleId), eq(listingBundles.sellerId, sellerId))
    )
    .returning({ id: listingBundles.id, slug: listingBundles.slug });

  const row = updated[0];
  if (!row) {
    return actionErr(
      'FORBIDDEN',
      'Combo không tồn tại hoặc không thuộc quyền quản lý của bạn.'
    );
  }

  return actionOk({ bundleId: row.id, slug: row.slug, status: nextStatus });
}
