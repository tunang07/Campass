import 'server-only';

import crypto from 'node:crypto';
import {
  and,
  asc,
  desc,
  eq,
  inArray,
  isNull,
  ne,
  notInArray,
} from 'drizzle-orm';
import { z } from 'zod';
import { ensureDatabaseReady } from '@/db/ensure-ready';
import { db, type AppDatabase } from '@/db';
import {
  categories,
  hanoiLandmarks,
  listingBundles,
  listings,
  meetupAppointments,
  users,
} from '@/db/schema';
import { checkMinorListingCompliance } from '@/lib/age-guard';
import { setMyBundleStatus } from '@/lib/bundles/my-bundles';
import { invalidateListingCaches } from '@/lib/cache';
import {
  HANOI_DISTRICTS,
  HANOI_DISTRICT_LABELS,
  type HanoiDistrict,
} from '@/lib/constants/hanoi';
import { moderateListingContent } from '@/lib/moderation';
import { recordTelemetryEvent } from '@/lib/telemetry';
import { buildListingSearchText, slugifyVietnamese } from '@/lib/utils';
import {
  searchListings,
  type ListingCardDto,
} from '@/services/search.service';
import { actionErr, actionOk, type ActionResult } from '@/types/actions';

export const createBundleSchema = z.object({
  title: z.string().trim().min(6, 'Tiêu đề Combo tối thiểu 6 ký tự').max(120),
  description: z
    .string()
    .trim()
    .min(10, 'Mô tả Combo tối thiểu 10 ký tự')
    .max(2000),
  hanoiDistrict: z.enum(HANOI_DISTRICTS),
  landmarkId: z.number().int().positive(),
  moveOutDeadlineIso: z.string().min(10),
  bundleDiscountNote: z.string().trim().max(140).optional().default(''),
  listingIds: z
    .array(z.string().uuid('Mã tin đăng trong Combo không hợp lệ'))
    .min(2, 'Combo Chuyển Trọ cần gom tối thiểu 2 món đồ')
    .max(15, 'Combo Chuyển Trọ tối đa 15 món đồ'),
});

export type CreateBundleInput = z.input<typeof createBundleSchema>;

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
  if (uniqueIds.length < 2 || uniqueIds.length > 15) {
    return actionErr(
      'VALIDATION_ERROR',
      'Combo Chuyển Trọ bắt buộc gồm từ 2 đến 15 món đồ khác nhau.'
    );
  }

  const mod = moderateListingContent({
    title: parsed.data.title,
    description: `${parsed.data.description} ${parsed.data.bundleDiscountNote}`,
  });
  if (mod.verdict === 'HARD_BLOCK') {
    recordTelemetryEvent('moderation.blocked', {
      rule: mod.matchedRule ?? 'bundle_blocked',
    });
    return actionErr(
      'VALIDATION_ERROR',
      mod.reason ?? 'Combo chứa nội dung thuộc danh mục cấm.'
    );
  }

  // Chỉ cho phép gom các tin ACTIVE thuộc đúng chủ sở hữu (chặn gom tin bị ẩn/kiểm duyệt)
  const ownedRows = await database
    .select({ id: listings.id })
    .from(listings)
    .where(
      and(
        eq(listings.sellerId, sellerId),
        eq(listings.status, 'ACTIVE'),
        inArray(listings.id, uniqueIds),
        isNull(listings.deletedAt)
      )
    )
    .limit(15);

  if (ownedRows.length !== uniqueIds.length) {
    return actionErr(
      'FORBIDDEN',
      'Một số món đồ được chọn không thuộc quyền sở hữu của bạn hoặc không ở trạng thái đang mở bán (ACTIVE).'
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
      .where(
        and(
          inArray(listings.id, uniqueIds),
          eq(listings.sellerId, sellerId),
          eq(listings.status, 'ACTIVE')
        )
      );

    return bundleRow;
  });

  invalidateListingCaches();
  return actionOk({ bundleId: created.id, slug: created.slug });
}

export const quickBundleDraftItemSchema = z.object({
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
  shortDescription: z.string().trim().max(240).optional().default(''),
});

export const createQuickBundleWithItemsSchema = z.object({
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

export type CreateQuickBundleWithItemsInput = z.input<
  typeof createQuickBundleWithItemsSchema
>;

export async function createQuickBundleWithItemsForUser(
  seller: { id: string; dateOfBirth: string },
  rawInput: CreateQuickBundleWithItemsInput,
  database: AppDatabase = db,
  referenceNow?: Date
): Promise<
  ActionResult<{ bundleId: string; slug: string; itemCount: number }>
> {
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
    database.select().from(categories).limit(50),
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

    const itemDesc = draft.shortDescription
      ? `${draft.shortDescription} — Thuộc Combo "${input.title}". Hẹn xem trực tiếp tại ${landmark.shortName} (${HANOI_DISTRICT_LABELS[input.hanoiDistrict]}).`
      : `${draft.title} — thuộc Combo "${input.title}". Hẹn xem trực tiếp tại ${landmark.shortName} (${HANOI_DISTRICT_LABELS[input.hanoiDistrict]}).`;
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

export const toggleBundleItemPassedSchema = z.object({
  listingId: z.string().uuid('Mã tin đăng không hợp lệ'),
  bundleSlug: z.string().trim().min(2).max(160),
  markAsPassed: z.boolean(),
});

export type ToggleBundleItemPassedInput = z.input<
  typeof toggleBundleItemPassedSchema
>;

/**
 * [P0-3 Hardened] Chế độ Chủ sở hữu trên `/bundles/[slug]`:
 * - Xác minh Combo tồn tại và thuộc `sellerId`.
 * - Xác minh `item.bundleId === bundle.id` và `item.sellerId === sellerId`.
 * - Khóa Máy trạng thái: CHỈ cho phép chuyển đổi 2 chiều giữa `ACTIVE <-> PASSED` (và cấm mở lại `ACTIVE` nếu đã có lịch hẹn `COMPLETED_PASSED` chính thức).
 * - Cấm tuyệt đối chạm vào `PENDING_REVIEW`, `HIDDEN_REPORTED`, `REMOVED`, `RESERVED`, `PAUSED_EXPIRED`.
 * - Cập nhật `listing_bundles.updated_at` để cache-bust ảnh Poster OG `?v=...` tức thì.
 */
export async function toggleBundleItemPassedForSeller(
  sellerId: string,
  rawInput: ToggleBundleItemPassedInput,
  database: AppDatabase = db
): Promise<
  ActionResult<{
    listingId: string;
    itemSlug: string;
    bundleSlug: string;
    newStatus: 'ACTIVE' | 'PASSED';
  }>
> {
  const parsed = toggleBundleItemPassedSchema.safeParse(rawInput);
  if (!parsed.success) {
    return actionErr(
      'VALIDATION_ERROR',
      parsed.error.issues[0]?.message ?? 'Yêu cầu cập nhật không hợp lệ.'
    );
  }
  const params = parsed.data;

  const outcome = await database.transaction(
    async (
      tx
    ): Promise<
      | {
          ok: true;
          listingId: string;
          itemSlug: string;
          bundleSlug: string;
          newStatus: 'ACTIVE' | 'PASSED';
        }
      | { ok: false; result: ActionResult<never> }
    > => {
      const bundleRows = await tx
        .select({
          id: listingBundles.id,
          slug: listingBundles.slug,
          sellerId: listingBundles.sellerId,
        })
        .from(listingBundles)
        .where(eq(listingBundles.slug, params.bundleSlug))
        .limit(1);

      const bundle = bundleRows[0];
      if (!bundle || bundle.sellerId !== sellerId) {
        return {
          ok: false,
          result: actionErr(
            'FORBIDDEN',
            'Combo không tồn tại hoặc không thuộc quyền sở hữu của bạn.'
          ),
        };
      }

      const itemRows = await tx
        .select({
          id: listings.id,
          sellerId: listings.sellerId,
          bundleId: listings.bundleId,
          slug: listings.slug,
          status: listings.status,
        })
        .from(listings)
        .where(and(eq(listings.id, params.listingId), isNull(listings.deletedAt)))
        .limit(1)
        .for('update');

      const item = itemRows[0];
      if (!item) {
        return {
          ok: false,
          result: actionErr('VALIDATION_ERROR', 'Món đồ không tồn tại.'),
        };
      }

      if (item.sellerId !== sellerId || item.bundleId !== bundle.id) {
        return {
          ok: false,
          result: actionErr(
            'FORBIDDEN',
            'Món đồ này không thuộc Combo của bạn.'
          ),
        };
      }

      if (
        item.status === 'PENDING_REVIEW' ||
        item.status === 'HIDDEN_REPORTED' ||
        item.status === 'REMOVED'
      ) {
        return {
          ok: false,
          result: actionErr(
            'FORBIDDEN',
            'Món đồ đang trong trạng thái kiểm duyệt hoặc đã bị ẩn/gỡ — không thể tự khôi phục từ Combo.'
          ),
        };
      }

      if (item.status === 'RESERVED') {
        return {
          ok: false,
          result: actionErr(
            'CONFLICT',
            'Món đồ này đang có lịch hẹn giữ chỗ — hãy hoàn tất trong mục Lịch hẹn.'
          ),
        };
      }

      const nextStatus: 'ACTIVE' | 'PASSED' = params.markAsPassed
        ? 'PASSED'
        : 'ACTIVE';

      if (params.markAsPassed) {
        if (item.status !== 'ACTIVE' && item.status !== 'PASSED') {
          return {
            ok: false,
            result: actionErr(
              'CONFLICT',
              'Chỉ món đồ đang mở bán mới có thể đánh dấu Đã Pass.'
            ),
          };
        }
      } else {
        if (item.status !== 'PASSED' && item.status !== 'ACTIVE') {
          return {
            ok: false,
            result: actionErr(
              'CONFLICT',
              'Không thể mở bán lại món đồ ở trạng thái hiện tại.'
            ),
          };
        }

        // Chặn hoàn tác về ACTIVE nếu món đồ đã được bàn giao qua lịch hẹn chính thức (COMPLETED_PASSED)
        const completedAppts = await tx
          .select({ id: meetupAppointments.id })
          .from(meetupAppointments)
          .where(
            and(
              eq(meetupAppointments.listingId, item.id),
              eq(meetupAppointments.status, 'COMPLETED_PASSED')
            )
          )
          .limit(1);

        if (completedAppts.length > 0) {
          return {
            ok: false,
            result: actionErr(
              'CONFLICT',
              'Món đồ này đã hoàn tất bàn giao qua lịch hẹn xác thực nên không thể hoàn tác mở bán lại.'
            ),
          };
        }
      }

      const now = new Date();
      await tx
        .update(listings)
        .set({
          status: nextStatus,
          updatedAt: now,
        })
        .where(and(eq(listings.id, item.id), eq(listings.sellerId, sellerId)));

      await tx
        .update(listingBundles)
        .set({ updatedAt: now })
        .where(eq(listingBundles.id, bundle.id));

      return {
        ok: true,
        listingId: item.id,
        itemSlug: item.slug,
        bundleSlug: bundle.slug,
        newStatus: nextStatus,
      };
    }
  );

  if (!outcome.ok) {
    return outcome.result;
  }

  invalidateListingCaches(outcome.itemSlug);
  return actionOk(outcome);
}

export const toggleMyBundleStatusSchema = z.object({
  bundleId: z.string().uuid('Mã Combo không hợp lệ'),
  nextStatus: z.enum(['ACTIVE', 'CLOSED']),
});

export type ToggleMyBundleStatusInput = z.input<
  typeof toggleMyBundleStatusSchema
>;

export async function toggleMyBundleStatusForSeller(
  sellerId: string,
  rawInput: ToggleMyBundleStatusInput,
  database: AppDatabase = db
): Promise<
  ActionResult<{ bundleId: string; slug: string; status: 'ACTIVE' | 'CLOSED' }>
> {
  const parsed = toggleMyBundleStatusSchema.safeParse(rawInput);
  if (!parsed.success) {
    return actionErr('VALIDATION_ERROR', 'Yêu cầu cập nhật Combo không hợp lệ.');
  }

  const res = await setMyBundleStatus(
    sellerId,
    parsed.data.bundleId,
    parsed.data.nextStatus,
    database
  );
  if (res.ok) {
    invalidateListingCaches();
  }
  return res;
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
    .where(
      and(
        eq(listingBundles.slug, slug),
        isNull(users.deletedAt),
        eq(users.isBanned, false)
      )
    )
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
        isNull(listings.deletedAt),
        notInArray(listings.status, [
          'REMOVED',
          'HIDDEN_REPORTED',
          'PENDING_REVIEW',
        ])
      )
    )
    .orderBy(asc(listings.createdAt))
    .limit(50);

  const items = itemRows.map((it) => ({
    ...it,
    isCrossedOut: it.status !== 'ACTIVE',
  }));

  const totalItemsCount = items.length;
  const remainingActiveCount = items.filter(
    (it) => it.status === 'ACTIVE'
  ).length;
  const remainingReferencePriceVnd = items
    .filter((it) => it.status === 'ACTIVE')
    .reduce((acc, it) => acc + (it.isGiveaway ? 0 : it.priceVnd), 0);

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
    .orderBy(desc(listingBundles.createdAt))
    .limit(50);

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
      and(
        inArray(listings.bundleId, bundleIds),
        isNull(listings.deletedAt),
        notInArray(listings.status, [
          'REMOVED',
          'HIDDEN_REPORTED',
          'PENDING_REVIEW',
        ])
      )
    )
    .orderBy(asc(listings.createdAt))
    .limit(100);

  const itemsByBundle = new Map<string, ActiveBundleItemSummary[]>();

  for (const row of bundleItems) {
    if (!row.bundleId) continue;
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
): Promise<
  Array<{ id: string; title: string; priceVnd: number; isGiveaway: boolean }>
> {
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
        isNull(listings.bundleId),
        ne(listings.status, 'REMOVED')
      )
    )
    .orderBy(desc(listings.createdAt))
    .limit(100);
}
