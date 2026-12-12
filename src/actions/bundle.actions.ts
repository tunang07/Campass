'use server';

import crypto from 'node:crypto';
import { and, asc, desc, eq, inArray, isNull, ne } from 'drizzle-orm';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { ensureDatabaseReady } from '@/db/ensure-ready';
import { db, type AppDatabase } from '@/db';
import {
  hanoiLandmarks,
  listingBundles,
  listings,
  users,
} from '@/db/schema';
import { getCurrentUserProfile } from '@/lib/auth/session';
import { invalidateListingCaches } from '@/lib/cache';
import { HANOI_DISTRICTS, type HanoiDistrict } from '@/lib/constants/hanoi';
import { captureServerException } from '@/lib/telemetry';
import { slugifyVietnamese } from '@/lib/utils';
import { searchListings, type ListingCardDto } from '@/services/search.service';
import { actionErr, actionOk, type ActionResult } from '@/types/actions';

const createBundleSchema = z.object({
  title: z.string().trim().min(8).max(120),
  description: z.string().trim().min(10).max(2000),
  hanoiDistrict: z.enum(HANOI_DISTRICTS),
  landmarkId: z.number().int().positive(),
  moveOutDeadlineIso: z.string().min(10),
  bundleDiscountNote: z.string().trim().max(140).optional().default(''),
  listingIds: z
    .array(z.string().uuid())
    .min(3, 'Combo Chuyển Trọ cần gom tối thiểu 3 món đồ')
    .max(15, 'Combo Chuyển Trọ tối đa 15 món đồ'),
});

export type CreateBundleInput = z.infer<typeof createBundleSchema>;

export async function createRoomClearingBundleForUser(
  sellerId: string,
  rawInput: CreateBundleInput,
  database: AppDatabase = db
): Promise<ActionResult<{ bundleId: string; slug: string }>> {
  const parsed = createBundleSchema.safeParse(rawInput);
  if (!parsed.success) {
    return actionErr(
      'VALIDATION_ERROR',
      parsed.error.issues[0]?.message ?? 'Thông tin Combo chưa hợp lệ'
    );
  }

  const deadline = new Date(parsed.data.moveOutDeadlineIso);
  if (Number.isNaN(deadline.getTime()) || deadline.getTime() <= Date.now()) {
    return actionErr(
      'VALIDATION_ERROR',
      'Thời hạn trả phòng (move_out_deadline) phải nằm ở tương lai.'
    );
  }

  const uniqueIds = Array.from(new Set(parsed.data.listingIds));
  if (uniqueIds.length < 3 || uniqueIds.length > 15) {
    return actionErr(
      'VALIDATION_ERROR',
      'Combo Chuyển Trọ bắt buộc gồm từ 3 đến 15 món đồ khác nhau.'
    );
  }

  const ownedRows = await database
    .select({ id: listings.id })
    .from(listings)
    .where(
      and(
        eq(listings.sellerId, sellerId),
        inArray(listings.id, uniqueIds),
        isNull(listings.deletedAt)
      )
    );

  if (ownedRows.length !== uniqueIds.length) {
    return actionErr(
      'FORBIDDEN',
      'Một số món đồ được chọn không thuộc quyền sở hữu của bạn.'
    );
  }

  const slug = slugifyVietnamese(
    parsed.data.title,
    crypto.randomBytes(3).toString('hex')
  );

  const created = await database.transaction(async (tx) => {
    const inserted = await tx
      .insert(listingBundles)
      .values({
        sellerId,
        title: parsed.data.title,
        slug,
        description: parsed.data.description,
        hanoiDistrict: parsed.data.hanoiDistrict,
        landmarkId: parsed.data.landmarkId,
        moveOutDeadline: deadline,
        bundleDiscountNote: parsed.data.bundleDiscountNote || null,
        status: 'ACTIVE',
      })
      .returning({ id: listingBundles.id, slug: listingBundles.slug });

    const bundleRow = inserted[0]!;

    await tx
      .update(listings)
      .set({
        bundleId: bundleRow.id,
        updatedAt: new Date(),
      })
      .where(inArray(listings.id, uniqueIds));

    return bundleRow;
  });

  invalidateListingCaches();
  return actionOk({ bundleId: created.id, slug: created.slug });
}

export async function createRoomClearingBundleAction(
  rawInput: CreateBundleInput
): Promise<ActionResult<{ bundleId: string; slug: string }>> {
  try {
    const profile = await getCurrentUserProfile();
    if (!profile) {
      return actionErr('UNAUTHORIZED', 'Vui lòng đăng nhập để tạo Combo Chuyển Trọ.');
    }

    await ensureDatabaseReady();
    const res = await createRoomClearingBundleForUser(profile.id, rawInput, db);
    if (res.ok) {
      revalidatePath('/');
      revalidatePath('/bundles');
      revalidatePath(`/bundles/${res.data.slug}`);
    }
    return res;
  } catch (error) {
    captureServerException(error, { action: 'createRoomClearingBundleAction' });
    return actionErr('INTERNAL_ERROR', 'Không thể tạo Combo lúc này.');
  }
}

/**
 * Chế độ Chủ sở hữu trên `/bundles/[slug]`:
 * Bấm 1 chạm để gạch ngang món vừa pass xong (PASSED) hoặc Hoàn tác (ACTIVE) với chống IDOR.
 */
export async function toggleBundleItemPassedAction(params: {
  listingId: string;
  bundleSlug: string;
  markAsPassed: boolean;
}): Promise<ActionResult<{ listingId: string; newStatus: 'ACTIVE' | 'PASSED' }>> {
  try {
    const profile = await getCurrentUserProfile();
    if (!profile) {
      return actionErr('UNAUTHORIZED', 'Vui lòng đăng nhập để cập nhật trạng thái món.');
    }

    await ensureDatabaseReady();

    const rows = await db
      .select({
        id: listings.id,
        sellerId: listings.sellerId,
        slug: listings.slug,
        status: listings.status,
      })
      .from(listings)
      .where(and(eq(listings.id, params.listingId), isNull(listings.deletedAt)))
      .limit(1);

    const item = rows[0];
    if (!item) {
      return actionErr('VALIDATION_ERROR', 'Món đồ không tồn tại.');
    }

    if (item.sellerId !== profile.id) {
      return actionErr('FORBIDDEN', 'Bạn chỉ được cập nhật món đồ trong Combo của chính mình.');
    }

    if (item.status === 'RESERVED') {
      return actionErr(
        'CONFLICT',
        'Món đồ này đang có lịch hẹn giữ chỗ — hãy hoàn tất trong mục Lịch hẹn.'
      );
    }

    const nextStatus: 'ACTIVE' | 'PASSED' = params.markAsPassed ? 'PASSED' : 'ACTIVE';

    await db
      .update(listings)
      .set({
        status: nextStatus,
        updatedAt: new Date(),
      })
      .where(and(eq(listings.id, item.id), eq(listings.sellerId, profile.id)));

    invalidateListingCaches(item.slug);
    revalidatePath('/');
    revalidatePath('/bundles');
    revalidatePath(`/bundles/${params.bundleSlug}`);
    revalidatePath(`/items/${item.slug}`);

    return actionOk({ listingId: item.id, newStatus: nextStatus });
  } catch (error) {
    captureServerException(error, { action: 'toggleBundleItemPassedAction' });
    return actionErr('INTERNAL_ERROR', 'Không thể cập nhật trạng thái món lúc này.');
  }
}

export async function getBundleDetailBySlug(
  slug: string,
  database: AppDatabase = db
) {
  if (database === db) {
    await ensureDatabaseReady();
  }

  const bundleRows = await database
    .select({
      bundle: listingBundles,
      sellerUsername: users.username,
      sellerFullName: users.fullName,
      sellerAvatarUrl: users.avatarUrl,
      sellerIsEduVerified: users.isEduVerified,
      sellerTrustScore: users.trustScore,
      sellerCompletedPasses: users.completedPassesCount,
      landmarkName: hanoiLandmarks.name,
      landmarkShortName: hanoiLandmarks.shortName,
      landmarkSafeHint: hanoiLandmarks.safeSpotHint,
    })
    .from(listingBundles)
    .innerJoin(users, eq(listingBundles.sellerId, users.id))
    .innerJoin(
      hanoiLandmarks,
      eq(listingBundles.landmarkId, hanoiLandmarks.id)
    )
    .where(eq(listingBundles.slug, slug))
    .limit(1);

  const head = bundleRows[0];
  if (!head) {
    return null;
  }

  const itemRows = await database
    .select()
    .from(listings)
    .where(
      and(
        eq(listings.bundleId, head.bundle.id),
        isNull(listings.deletedAt)
      )
    )
    .orderBy(asc(listings.createdAt));

  const items = itemRows.map((it) => ({
    ...it,
    isCrossedOut: it.status !== 'ACTIVE',
  }));

  const totalItemsCount = items.length;
  const remainingActiveCount = items.filter((it) => it.status === 'ACTIVE').length;
  const remainingReferencePriceVnd = items
    .filter((it) => it.status === 'ACTIVE')
    .reduce((acc, it) => acc + it.priceVnd, 0);

  return {
    ...head,
    items,
    totalItemsCount,
    remainingActiveCount,
    remainingReferencePriceVnd,
  };
}

export interface ActiveBundleSummary {
  id: string;
  slug: string;
  title: string;
  hanoiDistrict: HanoiDistrict;
  moveOutDeadline: Date;
  bundleDiscountNote: string | null;
  landmarkShortName: string;
  sellerUsername: string;
  sellerFullName: string;
  sellerIsEduVerified: boolean;
  totalItemsCount: number;
  remainingActiveCount: number;
  remainingReferencePriceVnd: number;
  previewImages: Array<{ url: string; title: string }>;
}

export async function listActiveBundles(
  database: AppDatabase = db
): Promise<ActiveBundleSummary[]> {
  if (database === db) {
    await ensureDatabaseReady();
  }

  const bundles = await database
    .select({
      id: listingBundles.id,
      slug: listingBundles.slug,
      title: listingBundles.title,
      hanoiDistrict: listingBundles.hanoiDistrict,
      moveOutDeadline: listingBundles.moveOutDeadline,
      bundleDiscountNote: listingBundles.bundleDiscountNote,
      landmarkShortName: hanoiLandmarks.shortName,
      sellerUsername: users.username,
      sellerFullName: users.fullName,
      sellerIsEduVerified: users.isEduVerified,
    })
    .from(listingBundles)
    .innerJoin(users, eq(listingBundles.sellerId, users.id))
    .innerJoin(
      hanoiLandmarks,
      eq(listingBundles.landmarkId, hanoiLandmarks.id)
    )
    .where(eq(listingBundles.status, 'ACTIVE'))
    .orderBy(desc(listingBundles.createdAt));

  if (bundles.length === 0) {
    return [];
  }

  const bundleIds = bundles.map((b) => b.id);
  const bundleItems = await database
    .select({
      bundleId: listings.bundleId,
      title: listings.title,
      priceVnd: listings.priceVnd,
      status: listings.status,
      images: listings.images,
    })
    .from(listings)
    .where(
      and(inArray(listings.bundleId, bundleIds), isNull(listings.deletedAt))
    )
    .orderBy(asc(listings.createdAt));

  const itemsByBundle = new Map<
    string,
    Array<{
      title: string;
      priceVnd: number;
      status: string;
      images: Array<{ url: string }>;
    }>
  >();

  for (const row of bundleItems) {
    if (!row.bundleId) continue;
    const list = itemsByBundle.get(row.bundleId) ?? [];
    list.push({
      title: row.title,
      priceVnd: row.priceVnd,
      status: row.status,
      images: row.images,
    });
    itemsByBundle.set(row.bundleId, list);
  }

  return bundles.map((b) => {
    const items = itemsByBundle.get(b.id) ?? [];
    const activeItems = items.filter((i) => i.status === 'ACTIVE');
    const previewImages = items.slice(0, 4).map((i) => ({
      url: i.images[0]?.url ?? '',
      title: i.title,
    }));

    return {
      ...b,
      totalItemsCount: items.length,
      remainingActiveCount: activeItems.length,
      remainingReferencePriceVnd: activeItems.reduce(
        (acc, it) => acc + it.priceVnd,
        0
      ),
      previewImages,
    };
  });
}

export async function getNearbyListingsForBundle(params: {
  district: HanoiDistrict;
  excludeBundleId: string;
  limit?: number;
}): Promise<ListingCardDto[]> {
  const limit = params.limit ?? 4;
  const local = await searchListings({
    district: params.district,
    limit: limit + 6,
  });
  const filteredLocal = local.items.filter(
    (it) => it.bundleId !== params.excludeBundleId
  );
  if (filteredLocal.length >= limit) {
    return filteredLocal.slice(0, limit);
  }

  // Fallback to city-wide active items not in this bundle
  const broader = await searchListings({ limit: limit + 8 });
  const seen = new Set(filteredLocal.map((i) => i.id));
  const combined = [...filteredLocal];
  for (const item of broader.items) {
    if (item.bundleId !== params.excludeBundleId && !seen.has(item.id)) {
      seen.add(item.id);
      combined.push(item);
      if (combined.length >= limit) break;
    }
  }
  return combined;
}

export async function countMyActiveListingsNotInBundle(
  userId: string,
  database: AppDatabase = db
): Promise<Array<{ id: string; title: string; priceVnd: number; isGiveaway: boolean }>> {
  return database
    .select({
      id: listings.id,
      title: listings.title,
      priceVnd: listings.priceVnd,
      isGiveaway: listings.isGiveaway,
    })
    .from(listings)
    .where(
      and(
        eq(listings.sellerId, userId),
        eq(listings.status, 'ACTIVE'),
        isNull(listings.deletedAt),
        ne(listings.status, 'REMOVED')
      )
    )
    .orderBy(desc(listings.createdAt));
}
