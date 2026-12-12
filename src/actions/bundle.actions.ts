'use server';

import crypto from 'node:crypto';
import { and, asc, desc, eq, inArray, isNull, ne } from 'drizzle-orm';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { ensureDatabaseReady } from '@/db/ensure-ready';
import { db, type AppDatabase } from '@/db';
import {
  categories,
  hanoiLandmarks,
  listingBundles,
  listings,
  users,
} from '@/db/schema';
import { checkMinorListingCompliance } from '@/lib/age-guard';
import { getCurrentUserProfile } from '@/lib/auth/session';
import { setMyBundleStatus } from '@/lib/bundles/my-bundles';
import { isDalAuthorizationError, requireUser } from '@/lib/dal/auth';
import { invalidateListingCaches } from '@/lib/cache';
import {
  HANOI_DISTRICTS,
  HANOI_DISTRICT_LABELS,
  type HanoiDistrict,
} from '@/lib/constants/hanoi';
import { moderateListingContent } from '@/lib/moderation';
import { consumeRateLimit } from '@/lib/rate-limit';
import { captureServerException, recordTelemetryEvent } from '@/lib/telemetry';
import { buildListingSearchText, slugifyVietnamese } from '@/lib/utils';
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

const quickBundleDraftItemSchema = z.object({
  title: z
    .string()
    .trim()
    .min(3, 'Tên từng món trong Combo tối thiểu 3 ký tự')
    .max(120, 'Tên món tối đa 120 ký tự'),
  priceVnd: z.number().int().min(0).max(50_000_000),
  isGiveaway: z.boolean().optional().default(false),
  condition: z
    .enum(['LIKE_NEW', 'GOOD', 'FAIR', 'WELL_USED'])
    .optional()
    .default('GOOD'),
  categorySlug: z.string().trim().optional(),
});

const createQuickBundleWithItemsSchema = z.object({
  title: z
    .string()
    .trim()
    .min(6, 'Tiêu đề Combo tối thiểu 6 ký tự')
    .max(120, 'Tiêu đề Combo tối đa 120 ký tự'),
  description: z
    .string()
    .trim()
    .min(8, 'Mô tả Combo tối thiểu 8 ký tự')
    .max(2000, 'Mô tả Combo tối đa 2000 ký tự'),
  hanoiDistrict: z.enum(HANOI_DISTRICTS),
  landmarkId: z.number().int().positive(),
  moveOutDeadlineIso: z.string().min(10),
  bundleDiscountNote: z.string().trim().max(140).optional().default(''),
  items: z
    .array(quickBundleDraftItemSchema)
    .min(2, 'Combo Chuyển Trọ cần ít nhất 2 món đồ')
    .max(15, 'Combo Chuyển Trọ tối đa 15 món đồ'),
});

export type CreateQuickBundleWithItemsInput = z.infer<
  typeof createQuickBundleWithItemsSchema
>;

/**
 * Tạo mới Combo Chuyển Trọ cùng toàn bộ danh sách món đồ (2–15 món) trong 1 Transaction nguyên tử.
 * Áp dụng đầy đủ Dynamic Age Gate 16–17 tuổi, Smart Moderation và lưu thật vào PostgreSQL.
 */
export async function createQuickBundleWithItemsForUser(
  seller: { id: string; dateOfBirth: string },
  rawInput: CreateQuickBundleWithItemsInput,
  database: AppDatabase = db,
  referenceNow?: Date
): Promise<ActionResult<{ bundleId: string; slug: string; itemCount: number }>> {
  const parsed = createQuickBundleWithItemsSchema.safeParse(rawInput);
  if (!parsed.success) {
    return actionErr(
      'VALIDATION_ERROR',
      parsed.error.issues[0]?.message ?? 'Thông tin Combo chưa hợp lệ'
    );
  }

  const input = parsed.data;
  const now = referenceNow ?? new Date();
  const deadline = new Date(input.moveOutDeadlineIso);
  if (Number.isNaN(deadline.getTime()) || deadline.getTime() <= now.getTime()) {
    return actionErr(
      'VALIDATION_ERROR',
      'Thời hạn trả phòng (move_out_deadline) phải nằm ở tương lai.'
    );
  }

  const [allCats, lmRows] = await Promise.all([
    database.select().from(categories),
    database
      .select()
      .from(hanoiLandmarks)
      .where(eq(hanoiLandmarks.id, input.landmarkId))
      .limit(1),
  ]);

  const landmark = lmRows[0];
  if (!landmark || allCats.length === 0) {
    return actionErr(
      'VALIDATION_ERROR',
      'Điểm hẹn an toàn hoặc danh mục không tồn tại.'
    );
  }

  const defaultCat =
    allCats.find((c) => c.slug === 'noi-that-phong-tro') ??
    allCats.find((c) => !c.requiresAdult18Plus) ??
    allCats[0]!;

  // Kiểm duyệt nội dung chung của Combo
  const bundleMod = moderateListingContent({
    title: input.title,
    description: `${input.description} ${input.bundleDiscountNote}`,
  });
  if (bundleMod.verdict === 'HARD_BLOCK') {
    recordTelemetryEvent('moderation.blocked', {
      rule: bundleMod.matchedRule ?? 'bundle_blocked',
    });
    return actionErr(
      'VALIDATION_ERROR',
      bundleMod.reason ?? 'Combo chứa nội dung thuộc danh mục cấm.'
    );
  }

  const preparedItems: Array<{
    title: string;
    slug: string;
    description: string;
    searchText: string;
    categoryId: number;
    priceVnd: number;
    isGiveaway: boolean;
    condition: 'LIKE_NEW' | 'GOOD' | 'FAIR' | 'WELL_USED';
    status: 'ACTIVE' | 'PENDING_REVIEW';
  }> = [];

  for (let idx = 0; idx < input.items.length; idx += 1) {
    const draft = input.items[idx]!;
    const matchedCat = draft.categorySlug
      ? allCats.find((c) => c.slug === draft.categorySlug) ?? defaultCat
      : defaultCat;
    const effectiveGiveaway = draft.isGiveaway || draft.priceVnd <= 0;
    const effectivePrice = effectiveGiveaway ? 0 : draft.priceVnd;

    const ageCheck = checkMinorListingCompliance({
      sellerDateOfBirth: seller.dateOfBirth,
      priceVnd: effectivePrice,
      categoryRequiresAdult18Plus: matchedCat.requiresAdult18Plus,
      now,
    });
    if (!ageCheck.allowed) {
      return actionErr('AGE_RESTRICTED', ageCheck.message);
    }
    if (ageCheck.tier === 'MINOR_16_17' && !landmark.isMinorSafeSpot) {
      return actionErr(
        'AGE_RESTRICTED',
        'Thành viên 16–17 tuổi chỉ được chọn Điểm hẹn công cộng an toàn có bảo vệ.'
      );
    }

    const itemMod = moderateListingContent({
      title: draft.title,
      description: input.description,
    });
    if (itemMod.verdict === 'HARD_BLOCK') {
      recordTelemetryEvent('moderation.blocked', {
        rule: itemMod.matchedRule ?? 'bundle_item_blocked',
      });
      return actionErr(
        'VALIDATION_ERROR',
        itemMod.reason ?? `Món "${draft.title}" thuộc danh mục hàng cấm.`
      );
    }

    const itemStatus: 'ACTIVE' | 'PENDING_REVIEW' =
      bundleMod.verdict === 'FLAG_FOR_REVIEW' ||
      itemMod.verdict === 'FLAG_FOR_REVIEW'
        ? 'PENDING_REVIEW'
        : 'ACTIVE';

    const itemDesc = `${draft.title} — thuộc Combo "${input.title}". Hẹn xem trực tiếp tại ${landmark.shortName} (${HANOI_DISTRICT_LABELS[input.hanoiDistrict]}).`;
    const itemSlug = slugifyVietnamese(
      draft.title,
      `${crypto.randomBytes(3).toString('hex')}${idx + 1}`
    );

    preparedItems.push({
      title: draft.title,
      slug: itemSlug,
      description: itemDesc,
      searchText: buildListingSearchText([
        draft.title,
        input.title,
        input.description,
        HANOI_DISTRICT_LABELS[input.hanoiDistrict],
        landmark.name,
        landmark.shortName,
      ]),
      categoryId: matchedCat.id,
      priceVnd: effectivePrice,
      isGiveaway: effectiveGiveaway,
      condition: draft.condition,
      status: itemStatus,
    });
  }

  const bundleSlug = slugifyVietnamese(
    input.title,
    crypto.randomBytes(3).toString('hex')
  );

  const created = await database.transaction(async (tx) => {
    const insertedBundle = await tx
      .insert(listingBundles)
      .values({
        sellerId: seller.id,
        title: input.title,
        slug: bundleSlug,
        description: input.description,
        hanoiDistrict: input.hanoiDistrict,
        landmarkId: landmark.id,
        moveOutDeadline: deadline,
        bundleDiscountNote: input.bundleDiscountNote || null,
        status: 'ACTIVE',
      })
      .returning({ id: listingBundles.id, slug: listingBundles.slug });

    const bundleRow = insertedBundle[0]!;

    await tx.insert(listings).values(
      preparedItems.map((it) => ({
        sellerId: seller.id,
        categoryId: it.categoryId,
        bundleId: bundleRow.id,
        title: it.title,
        searchText: it.searchText,
        slug: it.slug,
        description: it.description,
        priceVnd: it.priceVnd,
        isGiveaway: it.isGiveaway,
        isNegotiable: !it.isGiveaway,
        condition: it.condition,
        hanoiDistrict: input.hanoiDistrict,
        landmarkId: landmark.id,
        meetupNote: input.bundleDiscountNote || null,
        images: [],
        status: it.status,
      }))
    );

    return bundleRow;
  });

  invalidateListingCaches();
  return actionOk({
    bundleId: created.id,
    slug: created.slug,
    itemCount: preparedItems.length,
  });
}

export async function createQuickBundleWithItemsAction(
  rawInput: CreateQuickBundleWithItemsInput
): Promise<ActionResult<{ bundleId: string; slug: string; itemCount: number }>> {
  try {
    const profile = await getCurrentUserProfile();
    if (!profile) {
      return actionErr(
        'UNAUTHORIZED',
        'Vui lòng đăng nhập để xuất bản Combo Chuyển Trọ.'
      );
    }

    const rl = await consumeRateLimit({
      key: `create_quick_bundle:${profile.id}`,
      limit: 6,
      windowSeconds: 3600,
    });
    if (!rl.allowed) {
      return actionErr(
        'RATE_LIMITED',
        'Bạn đã tạo tối đa 6 Combo trong 1 giờ qua. Vui lòng thử lại sau.'
      );
    }

    await ensureDatabaseReady();
    const res = await createQuickBundleWithItemsForUser(
      { id: profile.id, dateOfBirth: profile.dateOfBirth },
      rawInput,
      db
    );
    if (res.ok) {
      revalidatePath('/');
      revalidatePath('/bundles');
      revalidatePath(`/bundles/${res.data.slug}`);
      revalidatePath('/dashboard');
      revalidatePath('/dashboard/listings');
    }
    return res;
  } catch (error) {
    captureServerException(error, {
      action: 'createQuickBundleWithItemsAction',
    });
    return actionErr('INTERNAL_ERROR', 'Không thể tạo Combo lúc này.');
  }
}

/**
 * Chế độ Chủ sở hữu trên `/bundles/[slug]` & Drawer:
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

export interface ActiveBundleItemSummary {
  id: string;
  slug: string;
  title: string;
  priceVnd: number;
  isGiveaway: boolean;
  status: string;
  isPassed: boolean;
  condition: 'LIKE_NEW' | 'GOOD' | 'FAIR' | 'WELL_USED';
  imageUrl?: string;
}

export interface ActiveBundleSummary {
  id: string;
  slug: string;
  sellerId: string;
  title: string;
  description: string;
  hanoiDistrict: HanoiDistrict;
  landmarkId: number;
  landmarkName: string;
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
  items: ActiveBundleItemSummary[];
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
      sellerId: listingBundles.sellerId,
      title: listingBundles.title,
      description: listingBundles.description,
      hanoiDistrict: listingBundles.hanoiDistrict,
      landmarkId: listingBundles.landmarkId,
      landmarkName: hanoiLandmarks.name,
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
    .where(
      and(
        eq(listingBundles.status, 'ACTIVE'),
        isNull(users.deletedAt),
        eq(users.isBanned, false)
      )
    )
    .orderBy(desc(listingBundles.createdAt));

  if (bundles.length === 0) {
    return [];
  }

  const bundleIds = bundles.map((b) => b.id);
  const bundleItems = await database
    .select({
      id: listings.id,
      slug: listings.slug,
      bundleId: listings.bundleId,
      title: listings.title,
      priceVnd: listings.priceVnd,
      isGiveaway: listings.isGiveaway,
      condition: listings.condition,
      status: listings.status,
      images: listings.images,
    })
    .from(listings)
    .where(
      and(inArray(listings.bundleId, bundleIds), isNull(listings.deletedAt))
    )
    .orderBy(asc(listings.createdAt));

  const itemsByBundle = new Map<string, ActiveBundleItemSummary[]>();

  for (const row of bundleItems) {
    if (!row.bundleId) continue;
    if (row.status === 'REMOVED' || row.status === 'HIDDEN_REPORTED') continue;
    const list = itemsByBundle.get(row.bundleId) ?? [];
    list.push({
      id: row.id,
      slug: row.slug,
      title: row.title,
      priceVnd: row.priceVnd,
      isGiveaway: row.isGiveaway,
      condition: row.condition,
      status: row.status,
      isPassed: row.status !== 'ACTIVE',
      imageUrl: row.images[0]?.url,
    });
    itemsByBundle.set(row.bundleId, list);
  }

  return bundles.map((b) => {
    const items = itemsByBundle.get(b.id) ?? [];
    const activeItems = items.filter((i) => !i.isPassed);
    const previewImages = items.slice(0, 4).map((i) => ({
      url: i.imageUrl ?? '',
      title: i.title,
    }));

    return {
      ...b,
      totalItemsCount: items.length,
      remainingActiveCount: activeItems.length,
      remainingReferencePriceVnd: activeItems.reduce(
        (acc, it) => acc + (it.isGiveaway ? 0 : it.priceVnd),
        0
      ),
      previewImages,
      items,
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

const toggleMyBundleStatusSchema = z.object({
  bundleId: z.string().uuid(),
  nextStatus: z.enum(['ACTIVE', 'CLOSED']),
});

/**
 * Đóng / mở lại Combo của chính mình trên `/dashboard/bundles` (chống IDOR theo `seller_id`).
 */
export async function toggleMyBundleStatusAction(rawInput: {
  bundleId: string;
  nextStatus: 'ACTIVE' | 'CLOSED';
}): Promise<
  ActionResult<{ bundleId: string; slug: string; status: 'ACTIVE' | 'CLOSED' }>
> {
  try {
    let profile: Awaited<ReturnType<typeof requireUser>>;
    try {
      profile = await requireUser();
    } catch (error) {
      if (isDalAuthorizationError(error)) {
        return actionErr(
          error.code === 'UNAUTHENTICATED' ? 'UNAUTHORIZED' : 'FORBIDDEN',
          error.message
        );
      }
      return actionErr('UNAUTHORIZED', 'Vui lòng đăng nhập.');
    }

    const parsed = toggleMyBundleStatusSchema.safeParse(rawInput);
    if (!parsed.success) {
      return actionErr('VALIDATION_ERROR', 'Yêu cầu cập nhật Combo không hợp lệ.');
    }

    await ensureDatabaseReady();
    const res = await setMyBundleStatus(
      profile.id,
      parsed.data.bundleId,
      parsed.data.nextStatus,
      db
    );

    if (res.ok) {
      invalidateListingCaches();
      revalidatePath('/');
      revalidatePath('/bundles');
      revalidatePath(`/bundles/${res.data.slug}`);
      revalidatePath('/dashboard');
      revalidatePath('/dashboard/bundles');
    }
    return res;
  } catch (error) {
    captureServerException(error, { action: 'toggleMyBundleStatusAction' });
    return actionErr('INTERNAL_ERROR', 'Không thể cập nhật Combo lúc này.');
  }
}
