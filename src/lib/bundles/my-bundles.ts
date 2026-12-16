import 'server-only';

import { and, desc, eq, inArray, isNull } from 'drizzle-orm';
import { db, type AppDatabase } from '@/db';
import { ensureDatabaseReady } from '@/db/ensure-ready';
import { hanoiLandmarks, listingBundles, listings } from '@/db/schema';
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
const MAX_MY_BUNDLES_LIMIT = 50;
const MAX_MY_BUNDLE_CHILD_ITEMS_LIMIT = 500;

export async function listMyBundles(
  sellerId: string,
  database: AppDatabase = db
): Promise<MyBundleRow[]> {
  if (database === db) {
    await ensureDatabaseReady();
  }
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
    })
    .from(listingBundles)
    .innerJoin(hanoiLandmarks, eq(listingBundles.landmarkId, hanoiLandmarks.id))
    .where(eq(listingBundles.sellerId, sellerId))
    .orderBy(desc(listingBundles.createdAt))
    .limit(MAX_MY_BUNDLES_LIMIT);

  if (rows.length === 0) {
    return [];
  }

  const bundleIds = rows.map((row) => row.id);
  const childRows = await database
    .select({
      bundleId: listings.bundleId,
      status: listings.status,
      isGiveaway: listings.isGiveaway,
      priceVnd: listings.priceVnd,
    })
    .from(listings)
    .where(
      and(
        inArray(listings.bundleId, bundleIds),
        isNull(listings.deletedAt)
      )
    )
    .orderBy(desc(listings.createdAt))
    .limit(MAX_MY_BUNDLE_CHILD_ITEMS_LIMIT);

  const statsByBundleId = new Map<
    string,
    {
      totalItemsCount: number;
      remainingActiveCount: number;
      remainingReferencePriceVnd: number;
    }
  >();

  for (const item of childRows) {
    if (!item.bundleId) {
      continue;
    }
    const acc = statsByBundleId.get(item.bundleId) ?? {
      totalItemsCount: 0,
      remainingActiveCount: 0,
      remainingReferencePriceVnd: 0,
    };

    if (item.status !== 'REMOVED' && item.status !== 'HIDDEN_REPORTED') {
      acc.totalItemsCount += 1;
    }
    if (item.status === 'ACTIVE') {
      acc.remainingActiveCount += 1;
      acc.remainingReferencePriceVnd += item.isGiveaway ? 0 : item.priceVnd;
    }

    statsByBundleId.set(item.bundleId, acc);
  }

  return rows.map((row) => {
    const stats = statsByBundleId.get(row.id);
    return {
      id: row.id,
      slug: row.slug,
      title: row.title,
      status: row.status,
      hanoiDistrict: row.hanoiDistrict,
      landmarkShortName: row.landmarkShortName,
      moveOutDeadline: row.moveOutDeadline.toISOString(),
      createdAt: row.createdAt.toISOString(),
      totalItemsCount: stats?.totalItemsCount ?? 0,
      remainingActiveCount: stats?.remainingActiveCount ?? 0,
      remainingReferencePriceVnd: stats?.remainingReferencePriceVnd ?? 0,
    };
  });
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
