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
  sql,
} from 'drizzle-orm';
import { z } from 'zod';
import { ensureDatabaseReady } from '@/db/ensure-ready';
import { db, extractQueryRows, type AppDatabase } from '@/db';
import {
  categories,
  hanoiLandmarks,
  listingBundles,
  listings,
  meetupAppointments,
  users,
  type ListingImageItem,
} from '@/db/schema';
import {
  checkMinorListingCompliance,
  evaluateDynamicAgeTier,
  MINOR_16_17_MAX_PRICE_VND,
} from '@/lib/age-guard';
import { setMyBundleStatus } from '@/lib/bundles/my-bundles';
import {
  invalidateListingCaches,
  updateStorefrontCacheTags,
} from '@/lib/cache';
import {
  HANOI_DISTRICTS,
  HANOI_DISTRICT_LABELS,
  type HanoiDistrict,
} from '@/lib/constants/hanoi';
import {
  optionalIdempotencyKeySchema,
  runWithTransactionalIdempotency,
} from '@/lib/idempotency';
import { resolveVerifiedAssetMediaUrl } from '@/lib/media/safe-media-url';
import { moderateListingContent } from '@/lib/moderation';
import { buildNormalizedListingSearchText } from '@/lib/search/normalize-vi';
import { recordTelemetryEvent } from '@/lib/telemetry';
import { slugifyVietnamese } from '@/lib/utils';
import { enqueueOutboxEvent, OUTBOX_TOPICS } from '@/lib/outbox';
import {
  enforceSellerListingPolicyInTx,
  imageItemSchema,
  loadSellerBehavioralPolicy,
} from '@/modules/catalog';
import {
  normalizeMediaReference,
  verifyAndAttachMediaAssetsInTx,
  type MediaAssetReference,
} from '@/modules/media';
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
  idempotencyKey: optionalIdempotencyKeySchema,
});

export type CreateBundleInput = z.input<typeof createBundleSchema>;

export async function createRoomClearingBundleForUser(
  sellerId: string,
  rawInput: CreateBundleInput,
  database: AppDatabase = db,
  referenceNow: Date = new Date()
): Promise<ActionResult<{ bundleId: string; slug: string }>> {
  const parsed = createBundleSchema.safeParse(rawInput);
  if (!parsed.success) {
    return actionErr(
      'VALIDATION_ERROR',
      parsed.error.issues[0]?.message ?? 'Thông tin Combo chưa hợp lệ'
    );
  }

  const deadline = new Date(parsed.data.moveOutDeadlineIso);
  if (
    Number.isNaN(deadline.getTime()) ||
    deadline.getTime() <= referenceNow.getTime()
  ) {
    return actionErr(
      'VALIDATION_ERROR',
      'Thời hạn trả phòng (move_out_deadline) phải nằm ở tương lai.'
    );
  }

  const uniqueIds = Array.from(new Set(parsed.data.listingIds)).sort();
  if (uniqueIds.length < 2 || uniqueIds.length > 15) {
    return actionErr(
      'VALIDATION_ERROR',
      'Combo Chuyển Trọ bắt buộc gồm từ 2 đến 15 món đồ khác nhau.'
    );
  }

  const [sellerRows, landmarkRows] = await Promise.all([
    database
      .select({
        id: users.id,
        dateOfBirth: users.dateOfBirth,
        isBanned: users.isBanned,
        deletedAt: users.deletedAt,
      })
      .from(users)
      .where(eq(users.id, sellerId))
      .limit(1),
    database
      .select({
        id: hanoiLandmarks.id,
        isMinorSafeSpot: hanoiLandmarks.isMinorSafeSpot,
      })
      .from(hanoiLandmarks)
      .where(eq(hanoiLandmarks.id, parsed.data.landmarkId))
      .limit(1),
  ]);

  const sellerRow = sellerRows[0];
  if (!sellerRow || sellerRow.deletedAt !== null || sellerRow.isBanned) {
    return actionErr('FORBIDDEN', 'Tài khoản không hợp lệ hoặc đã bị khóa.');
  }

  const landmarkRow = landmarkRows[0];
  if (!landmarkRow) {
    return actionErr('VALIDATION_ERROR', 'Điểm hẹn an toàn không tồn tại.');
  }

  const sellerAgeTier = evaluateDynamicAgeTier(
    sellerRow.dateOfBirth,
    referenceNow
  );
  if (sellerAgeTier === 'UNDER_16') {
    return actionErr(
      'AGE_RESTRICTED',
      'Tài khoản dưới 16 tuổi không được phép tạo Combo trên CamPass.'
    );
  }
  if (sellerAgeTier === 'MINOR_16_17' && !landmarkRow.isMinorSafeSpot) {
    return actionErr(
      'AGE_RESTRICTED',
      'Thành viên 16–17 tuổi chỉ được chọn Điểm hẹn công cộng an toàn có bảo vệ.'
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

  const slug = slugifyVietnamese(
    parsed.data.title,
    crypto.randomBytes(3).toString('hex')
  );

  class BundleTxRollbackError extends Error {
    readonly result: ActionResult<never>;
    constructor(result: ActionResult<never>) {
      super('BUNDLE_TX_ROLLBACK');
      this.result = result;
    }
  }

  let txOutcome: ActionResult<{ bundleId: string; slug: string }>;
  try {
    txOutcome = await runWithTransactionalIdempotency(
      database,
      {
        scope: 'bundles.create_bundle',
        userId: sellerId,
        idempotencyKey: parsed.data.idempotencyKey,
        now: referenceNow,
      },
      async (tx) => {
        // Tuân thủ Hiến pháp Khóa dòng: khóa danh sách listings theo ORDER BY id ASC FOR UPDATE
        const lockedRows = await tx
          .select({
            id: listings.id,
            sellerId: listings.sellerId,
            status: listings.status,
            deletedAt: listings.deletedAt,
            bundleId: listings.bundleId,
            priceVnd: listings.priceVnd,
            isGiveaway: listings.isGiveaway,
            categoryId: listings.categoryId,
          })
          .from(listings)
          .where(inArray(listings.id, uniqueIds))
          .orderBy(asc(listings.id))
          .for('update');

        if (lockedRows.length !== uniqueIds.length) {
          throw new BundleTxRollbackError(
            actionErr(
              'FORBIDDEN',
              'Một số món đồ được chọn không tồn tại hoặc không thuộc quyền sở hữu của bạn.'
            )
          );
        }

        const ownedActiveRows = lockedRows.filter(
          (row) =>
            row.sellerId === sellerId &&
            row.deletedAt === null &&
            row.status === 'ACTIVE'
        );

        if (
          ownedActiveRows.length !== uniqueIds.length ||
          ownedActiveRows.length < 2
        ) {
          throw new BundleTxRollbackError(
            actionErr(
              'CONFLICT',
              'Combo Chuyển Trọ cần tối thiểu 2 món đồ thuộc quyền sở hữu của bạn đang ở trạng thái mở bán (ACTIVE).'
            )
          );
        }

        const existingBundleIds = Array.from(
          new Set(
            ownedActiveRows
              .map((row) => row.bundleId)
              .filter((id): id is string => Boolean(id))
          )
        );
        if (existingBundleIds.length > 0) {
          const conflictingActiveBundles = await tx
            .select({ id: listingBundles.id })
            .from(listingBundles)
            .where(
              and(
                inArray(listingBundles.id, existingBundleIds),
                eq(listingBundles.status, 'ACTIVE')
              )
            )
            .limit(1);

          if (conflictingActiveBundles.length > 0) {
            throw new BundleTxRollbackError(
              actionErr(
                'CONFLICT',
                'Một số món đồ đã thuộc một Combo đang hoạt động khác.'
              )
            );
          }
        }

        if (sellerAgeTier === 'MINOR_16_17') {
          const catIds = Array.from(
            new Set(ownedActiveRows.map((row) => row.categoryId))
          );
          const catRows = await tx
            .select({
              id: categories.id,
              requiresAdult18Plus: categories.requiresAdult18Plus,
            })
            .from(categories)
            .where(inArray(categories.id, catIds));

          if (catRows.some((c) => c.requiresAdult18Plus)) {
            throw new BundleTxRollbackError(
              actionErr(
                'AGE_RESTRICTED',
                'Thành viên 16–17 tuổi không được đưa món đồ thuộc danh mục 18+ vào Combo.'
              )
            );
          }

          const totalReferencePriceVnd = ownedActiveRows.reduce(
            (sum, r) => sum + (r.isGiveaway ? 0 : r.priceVnd),
            0
          );
          if (
            ownedActiveRows.some(
              (r) => !r.isGiveaway && r.priceVnd > MINOR_16_17_MAX_PRICE_VND
            ) ||
            totalReferencePriceVnd > MINOR_16_17_MAX_PRICE_VND
          ) {
            throw new BundleTxRollbackError(
              actionErr(
                'AGE_RESTRICTED',
                'Thành viên 16–17 tuổi chỉ được tạo Combo có giá từng món và tổng giá trị tham chiếu tối đa 3.000.000 VNĐ.'
              )
            );
          }
        }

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

        const updatedListings = await tx
          .update(listings)
          .set({
            bundleId: bundleRow.id,
            updatedAt: referenceNow,
          })
          .where(
            and(
              inArray(listings.id, uniqueIds),
              eq(listings.sellerId, sellerId),
              eq(listings.status, 'ACTIVE'),
              isNull(listings.deletedAt)
            )
          )
          .returning({ id: listings.id });

        if (updatedListings.length < 2 || updatedListings.length !== uniqueIds.length) {
          throw new BundleTxRollbackError(
            actionErr(
              'CONFLICT',
              'Không đủ tối thiểu 2 món đồ ACTIVE hợp lệ để tạo Combo Chuyển Trọ.'
            )
          );
        }

        return actionOk({ bundleId: bundleRow.id, slug: bundleRow.slug });
      }
    );
  } catch (error) {
    if (error instanceof BundleTxRollbackError) {
      return error.result;
    }
    throw error;
  }

  if (!txOutcome.ok) {
    return txOutcome;
  }

  invalidateListingCaches();
  return txOutcome;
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
  images: z.array(imageItemSchema).max(3).optional().default([]),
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
  roomScanCoverImage: imageItemSchema.optional(),
  items: z
    .array(quickBundleDraftItemSchema)
    .min(2, 'Combo Chuyển Trọ cần ít nhất 2 món đồ')
    .max(15, 'Combo Chuyển Trọ tối đa 15 món đồ'),
  idempotencyKey: optionalIdempotencyKeySchema,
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

  const [allCats, lmRows, sellerPolicy] = await Promise.all([
    database.select().from(categories).limit(50),
    database
      .select()
      .from(hanoiLandmarks)
      .where(eq(hanoiLandmarks.id, input.landmarkId))
      .limit(1),
    loadSellerBehavioralPolicy(database, seller.id, now),
  ]);

  const landmark = lmRows[0];
  if (!landmark || allCats.length === 0) {
    return actionErr(
      'VALIDATION_ERROR',
      'Điểm hẹn an toàn hoặc danh mục không tồn tại.'
    );
  }

  const sanitizedBundleDescription = sellerPolicy.sanitizeText(
    input.description
  );
  const sanitizedBundleDiscountNote = sellerPolicy.sanitizeText(
    input.bundleDiscountNote
  );

  const defaultCat =
    allCats.find((c) => c.slug === 'noi-that-phong-tro') ??
    allCats.find((c) => !c.requiresAdult18Plus) ??
    allCats[0]!;

  const bundleMod = moderateListingContent({
    title: input.title,
    description: `${sanitizedBundleDescription} ${sanitizedBundleDiscountNote}`,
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

  const sellerAgeTier = evaluateDynamicAgeTier(seller.dateOfBirth, now);
  if (sellerAgeTier === 'UNDER_16') {
    return actionErr(
      'AGE_RESTRICTED',
      'Tài khoản dưới 16 tuổi không được phép tạo Combo trên CamPass.'
    );
  }
  if (sellerAgeTier === 'MINOR_16_17' && !landmark.isMinorSafeSpot) {
    return actionErr(
      'AGE_RESTRICTED',
      'Thành viên 16–17 tuổi chỉ được chọn Điểm hẹn công cộng an toàn có bảo vệ.'
    );
  }

  const preparedItems: Array<{
    id: string;
    title: string;
    slug: string;
    description: string;
    searchText: string;
    categoryId: number;
    priceVnd: number;
    isGiveaway: boolean;
    condition: 'LIKE_NEW' | 'GOOD' | 'FAIR' | 'WELL_USED';
    status: 'ACTIVE' | 'PENDING_REVIEW';
    requestedImages: Array<z.output<typeof imageItemSchema>>;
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

    const sanitizedShortDesc = draft.shortDescription
      ? sellerPolicy.sanitizeText(draft.shortDescription)
      : '';
    const itemMod = moderateListingContent({
      title: draft.title,
      description: `${sanitizedBundleDescription} ${sanitizedShortDesc}`.trim(),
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

    const itemDesc = sanitizedShortDesc
      ? `${sanitizedShortDesc} — Thuộc Combo "${input.title}". Hẹn xem trực tiếp tại ${landmark.shortName} (${HANOI_DISTRICT_LABELS[input.hanoiDistrict]}).`
      : `${draft.title} — thuộc Combo "${input.title}". Hẹn xem trực tiếp tại ${landmark.shortName} (${HANOI_DISTRICT_LABELS[input.hanoiDistrict]}).`;
    const itemSlug = slugifyVietnamese(
      draft.title,
      `${crypto.randomBytes(3).toString('hex')}${idx + 1}`
    );

    preparedItems.push({
      id: crypto.randomUUID(),
      title: draft.title,
      slug: itemSlug,
      description: itemDesc,
      searchText: buildNormalizedListingSearchText({
        title: draft.title,
        landmarkName: landmark.name,
        landmarkShortName: landmark.shortName,
        districtLabel: HANOI_DISTRICT_LABELS[input.hanoiDistrict],
        categoryName: matchedCat.name,
        description: `${input.title} ${sanitizedBundleDescription} ${sanitizedShortDesc}`,
      }),
      categoryId: matchedCat.id,
      priceVnd: effectivePrice,
      isGiveaway: effectiveGiveaway,
      condition: draft.condition,
      status: itemStatus,
      requestedImages:
        draft.images && draft.images.length > 0 ? draft.images : [],
    });
  }

  if (sellerAgeTier === 'MINOR_16_17') {
    const totalBundleReferenceVnd = preparedItems.reduce(
      (sum, it) => sum + (it.isGiveaway ? 0 : it.priceVnd),
      0
    );
    if (totalBundleReferenceVnd > MINOR_16_17_MAX_PRICE_VND) {
      return actionErr(
        'AGE_RESTRICTED',
        'Thành viên 16–17 tuổi chỉ được tạo Combo có tổng giá trị tham chiếu tối đa 3.000.000 VNĐ.'
      );
    }
  }

  const bundleSlug = slugifyVietnamese(
    input.title,
    crypto.randomBytes(3).toString('hex')
  );

  const txOutcome = await runWithTransactionalIdempotency(
    database,
    {
      scope: 'bundles.create_quick_bundle',
      userId: seller.id,
      idempotencyKey: input.idempotencyKey,
      now,
    },
    async (tx) => {
      // HIGH-03: Kiểm tra hạn mức tin đang mở nguyên tử trong transaction trước khi tạo Combo 2-15 món
      const policyCheck = await enforceSellerListingPolicyInTx(tx, {
        sellerId: seller.id,
        incomingListingCount: preparedItems.length,
        lockUserRow: true,
        now,
      });
      if (!policyCheck.ok) {
        return policyCheck.result;
      }

      const insertedBundle = await tx
        .insert(listingBundles)
        .values({
          sellerId: seller.id,
          title: input.title,
          slug: bundleSlug,
          description: sanitizedBundleDescription,
          hanoiDistrict: input.hanoiDistrict,
          landmarkId: landmark.id,
          moveOutDeadline: deadline,
          bundleDiscountNote: sanitizedBundleDiscountNote || null,
          status: 'ACTIVE',
        })
        .returning({ id: listingBundles.id, slug: listingBundles.slug });

      const bundleRow = insertedBundle[0]!;

      let verifiedRoomCoverImage: ListingImageItem | null = null;
      if (input.roomScanCoverImage) {
        const coverNorm = normalizeMediaReference(input.roomScanCoverImage);
        if (!coverNorm) {
          return actionErr(
            'FORBIDDEN',
            'Ảnh chụp tổng quan phòng thiếu mã định danh hợp lệ.'
          );
        }
        const coverAttachRes = await verifyAndAttachMediaAssetsInTx(tx, {
          actorUserId: seller.id,
          entityType: 'BUNDLE',
          entityId: bundleRow.id,
          refs: [coverNorm],
        });
        if (!coverAttachRes.ok) {
          return coverAttachRes;
        }
        const coverAsset = coverAttachRes.data.assets[0]!;
        verifiedRoomCoverImage = {
          url: resolveVerifiedAssetMediaUrl(coverAsset),
          fileId: coverAsset.id,
          assetId: coverAsset.id,
          storageKey: coverAsset.storageKey,
          width: coverAsset.width ?? input.roomScanCoverImage.width ?? 1200,
          height: coverAsset.height ?? input.roomScanCoverImage.height ?? 900,
        };
      }

      const resolvedImagesByItemId = new Map<string, ListingImageItem[]>();
      for (const it of preparedItems) {
        if (it.requestedImages.length === 0) {
          resolvedImagesByItemId.set(
            it.id,
            verifiedRoomCoverImage ? [verifiedRoomCoverImage] : []
          );
          continue;
        }
        const refs: MediaAssetReference[] = [];
        for (const reqImg of it.requestedImages) {
          const norm = normalizeMediaReference(reqImg);
          if (!norm) {
            return actionErr(
              'FORBIDDEN',
              `Ảnh đính kèm của món "${it.title}" thiếu mã định danh hợp lệ.`
            );
          }
          refs.push(norm);
        }
        const attachRes = await verifyAndAttachMediaAssetsInTx(tx, {
          actorUserId: seller.id,
          entityType: 'LISTING',
          entityId: it.id,
          refs,
        });
        if (!attachRes.ok) {
          return attachRes;
        }
        const verifiedImgs: ListingImageItem[] = attachRes.data.assets.map(
          (asset, idx) => {
            const requested = it.requestedImages[idx];
            return {
              url: resolveVerifiedAssetMediaUrl(asset),
              fileId: asset.id,
              assetId: asset.id,
              storageKey: asset.storageKey,
              width: asset.width ?? requested?.width ?? 1200,
              height: asset.height ?? requested?.height ?? 900,
            };
          }
        );
        resolvedImagesByItemId.set(it.id, verifiedImgs);
      }

      await tx.insert(listings).values(
        preparedItems.map((it) => ({
          id: it.id,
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
          meetupNote: sanitizedBundleDiscountNote || null,
          images: resolvedImagesByItemId.get(it.id) ?? [],
          status: it.status,
        }))
      );

      for (const it of preparedItems) {
        if (it.status === 'ACTIVE') {
          await enqueueOutboxEvent(tx, {
            topic: OUTBOX_TOPICS.LISTING_PUBLISHED_MATCH_WISHLIST,
            aggregateId: it.id,
            idempotencyKey: `listing-published-wishlist:${it.id}`,
            payload: {
              listingId: it.id,
              slug: it.slug,
              sellerId: seller.id,
              title: it.title,
              searchText: it.searchText,
              priceVnd: it.priceVnd,
              isGiveaway: it.isGiveaway,
              hanoiDistrict: input.hanoiDistrict,
            },
          });
        }
      }

      return actionOk({
        bundleId: bundleRow.id,
        slug: bundleRow.slug,
        itemCount: preparedItems.length,
      });
    }
  );

  if (!txOutcome.ok) {
    return txOutcome;
  }

  invalidateListingCaches();
  return txOutcome;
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

  invalidateListingCaches(outcome.itemSlug, {
    bundleSlug: outcome.bundleSlug,
  });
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
    updateStorefrontCacheTags({ home: true, bundleSlug: res.data.slug });
    invalidateListingCaches(undefined, { bundleSlug: res.data.slug });
  }
  return res;
}

export async function getBundleDetailBySlug(
  slug: string,
  database: AppDatabase = db,
  options?: { includeClosed?: boolean }
) {
  if (database === db) {
    await ensureDatabaseReady();
  }

  const includeClosed = options?.includeClosed === true;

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
      includeClosed
        ? and(
            eq(listingBundles.slug, slug),
            isNull(users.deletedAt),
            eq(users.isBanned, false)
          )
        : and(
            eq(listingBundles.slug, slug),
            eq(listingBundles.status, 'ACTIVE'),
            isNull(users.deletedAt),
            eq(users.isBanned, false)
          )
    )
    .limit(1);

  const head = bundleRows[0];
  if (!head) {
    return null;
  }

  // Explicit safe projection: TUYỆT ĐỐI loại trừ `autoAcceptFloorPriceVnd` (bí mật) & `searchText` khỏi public DTO
  const itemRows = await database
    .select({
      id: listings.id,
      sellerId: listings.sellerId,
      categoryId: listings.categoryId,
      bundleId: listings.bundleId,
      title: listings.title,
      slug: listings.slug,
      description: listings.description,
      priceVnd: listings.priceVnd,
      originalPriceVnd: listings.originalPriceVnd,
      isGiveaway: listings.isGiveaway,
      flashDropStartsAt: listings.flashDropStartsAt,
      isNegotiable: listings.isNegotiable,
      listingLane: listings.listingLane,
      passGeneration: listings.passGeneration,
      condition: listings.condition,
      academicMeta: listings.academicMeta,
      universityCode: listings.universityCode,
      courseCode: listings.courseCode,
      academicTerm: listings.academicTerm,
      hanoiDistrict: listings.hanoiDistrict,
      landmarkId: listings.landmarkId,
      preferredMetroStationId: listings.preferredMetroStationId,
      meetupNote: listings.meetupNote,
      images: listings.images,
      status: listings.status,
      viewsCount: listings.viewsCount,
      favoritesCount: listings.favoritesCount,
      boostedUntil: listings.boostedUntil,
      createdAt: listings.createdAt,
      updatedAt: listings.updatedAt,
    })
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

export interface PublicActiveBundleSummaryDto {
  id: string;
  slug: string;
  sellerId: string;
  title: string;
  description: string;
  hanoiDistrict: HanoiDistrict;
  landmarkId: number;
  landmarkName: string;
  landmarkShortName: string;
  moveOutDeadlineIso: string;
  bundleDiscountNote: string | null;
  sellerUsername: string;
  sellerFullName: string;
  sellerIsEduVerified: boolean;
  totalItemsCount: number;
  remainingActiveCount: number;
  availableItemsCount: number;
  passedItemsCount: number;
  remainingReferencePriceVnd: number;
  previewImages: Array<{ url: string; title: string }>;
  previewItems: ActiveBundleItemSummary[];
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
  availableItemsCount: number;
  passedItemsCount: number;
  remainingReferencePriceVnd: number;
  previewImages: Array<{ url: string; title: string }>;
  items: ActiveBundleItemSummary[];
}

function parseJsonImagesArray(
  raw: ListingImageItem[] | string | null | undefined
): ListingImageItem[] {
  if (Array.isArray(raw)) {
    return raw;
  }
  if (typeof raw === 'string' && raw.trim().length > 0) {
    try {
      const parsed = JSON.parse(raw) as unknown;
      return Array.isArray(parsed) ? (parsed as ListingImageItem[]) : [];
    } catch {
      return [];
    }
  }
  return [];
}

/**
 * Truy vấn chuẩn duy nhất cho Kệ Combo công khai (`status = 'ACTIVE'`):
 * - Không bao giờ cắt ngang `.limit(120)` toàn cục khiến các Combo mới/cũ bị `0 món / 0đ`.
 * - Dùng `GROUP BY bundle_id` để tổng hợp chính xác 100% số lượng món và tổng giá trị còn lại.
 * - Dùng `ROW_NUMBER() OVER (PARTITION BY bundle_id ORDER BY CASE WHEN status = 'ACTIVE' THEN 0 ELSE 1 END, created_at ASC) <= 4`
 *   để lấy đúng tối đa 4 món preview đầu tiên trên mỗi Combo.
 */
export async function queryPublicActiveBundles(
  limit = 50,
  database: AppDatabase = db
): Promise<PublicActiveBundleSummaryDto[]> {
  if (database === db) {
    await ensureDatabaseReady();
  }

  const safeLimit = Math.min(Math.max(Math.trunc(limit), 1), 50);

  const bundleRows = await database
    .select({
      id: listingBundles.id,
      slug: listingBundles.slug,
      sellerId: listingBundles.sellerId,
      title: listingBundles.title,
      description: listingBundles.description,
      hanoiDistrict: listingBundles.hanoiDistrict,
      landmarkId: listingBundles.landmarkId,
      landmarkName: hanoiLandmarks.name,
      landmarkShortName: hanoiLandmarks.shortName,
      moveOutDeadline: listingBundles.moveOutDeadline,
      bundleDiscountNote: listingBundles.bundleDiscountNote,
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
    .orderBy(desc(listingBundles.createdAt), desc(listingBundles.id))
    .limit(safeLimit);

  if (bundleRows.length === 0) {
    return [];
  }

  const bundleIds = bundleRows.map((b) => b.id);
  const idFragments = bundleIds.map((id) => sql`${id}::uuid`);

  const [aggRows, previewRowsRaw] = await Promise.all([
    database
      .select({
        bundleId: listings.bundleId,
        totalItemsCount: sql<number>`COUNT(*)::int`,
        availableItemsCount: sql<number>`COUNT(*) FILTER (WHERE ${listings.status} = 'ACTIVE')::int`,
        passedItemsCount: sql<number>`COUNT(*) FILTER (WHERE ${listings.status} <> 'ACTIVE')::int`,
        remainingReferencePriceVnd: sql<number>`COALESCE(SUM(CASE WHEN ${listings.status} = 'ACTIVE' AND NOT ${listings.isGiveaway} THEN ${listings.priceVnd} ELSE 0 END), 0)::int`,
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
      .groupBy(listings.bundleId),
    database.execute(sql`
      SELECT
        ranked.id,
        ranked.slug,
        ranked.bundle_id,
        ranked.title,
        ranked.price_vnd,
        ranked.is_giveaway,
        ranked.condition,
        ranked.status,
        ranked.images
      FROM (
        SELECT
          l.id,
          l.slug,
          l.bundle_id,
          l.title,
          l.price_vnd,
          l.is_giveaway,
          l.condition,
          l.status,
          l.images,
          ROW_NUMBER() OVER (
            PARTITION BY l.bundle_id
            ORDER BY CASE WHEN l.status = 'ACTIVE' THEN 0 ELSE 1 END, l.created_at ASC, l.id ASC
          ) AS rn
        FROM public.listings l
        WHERE l.bundle_id IN (${sql.join(idFragments, sql`, `)})
          AND l.deleted_at IS NULL
          AND l.status NOT IN ('REMOVED', 'HIDDEN_REPORTED', 'PENDING_REVIEW')
      ) AS ranked
      WHERE ranked.rn <= 4
      ORDER BY ranked.bundle_id, ranked.rn ASC
    `),
  ]);

  const aggByBundleId = new Map<
    string,
    {
      totalItemsCount: number;
      availableItemsCount: number;
      passedItemsCount: number;
      remainingReferencePriceVnd: number;
    }
  >();
  for (const agg of aggRows) {
    if (!agg.bundleId) continue;
    aggByBundleId.set(agg.bundleId, {
      totalItemsCount: Number(agg.totalItemsCount ?? 0),
      availableItemsCount: Number(agg.availableItemsCount ?? 0),
      passedItemsCount: Number(agg.passedItemsCount ?? 0),
      remainingReferencePriceVnd: Number(agg.remainingReferencePriceVnd ?? 0),
    });
  }

  const previewRows = extractQueryRows<{
    id: string;
    slug: string;
    bundle_id: string;
    title: string;
    price_vnd: number;
    is_giveaway: boolean;
    condition: 'LIKE_NEW' | 'GOOD' | 'FAIR' | 'WELL_USED';
    status: string;
    images: ListingImageItem[] | string | null;
  }>(previewRowsRaw);

  const previewByBundleId = new Map<string, ActiveBundleItemSummary[]>();
  for (const row of previewRows) {
    if (!row.bundle_id) continue;
    const images = parseJsonImagesArray(row.images);
    const list = previewByBundleId.get(row.bundle_id) ?? [];
    list.push({
      id: row.id,
      slug: row.slug,
      title: row.title,
      priceVnd: Number(row.price_vnd ?? 0),
      isGiveaway: Boolean(row.is_giveaway),
      condition: row.condition,
      status: row.status,
      isPassed: row.status !== 'ACTIVE',
      imageUrl: images[0]?.url,
    });
    previewByBundleId.set(row.bundle_id, list);
  }

  return bundleRows.map((b) => {
    const agg = aggByBundleId.get(b.id) ?? {
      totalItemsCount: 0,
      availableItemsCount: 0,
      passedItemsCount: 0,
      remainingReferencePriceVnd: 0,
    };
    const previewItems = previewByBundleId.get(b.id) ?? [];
    const previewImages = previewItems.slice(0, 4).map((it) => ({
      url: it.imageUrl ?? '',
      title: it.title,
    }));

    return {
      id: b.id,
      slug: b.slug,
      sellerId: b.sellerId,
      title: b.title,
      description: b.description,
      hanoiDistrict: b.hanoiDistrict,
      landmarkId: b.landmarkId,
      landmarkName: b.landmarkName,
      landmarkShortName: b.landmarkShortName,
      moveOutDeadlineIso: b.moveOutDeadline.toISOString(),
      bundleDiscountNote: b.bundleDiscountNote,
      sellerUsername: b.sellerUsername,
      sellerFullName: b.sellerFullName,
      sellerIsEduVerified: b.sellerIsEduVerified,
      totalItemsCount: agg.totalItemsCount,
      remainingActiveCount: agg.availableItemsCount,
      availableItemsCount: agg.availableItemsCount,
      passedItemsCount: agg.passedItemsCount,
      remainingReferencePriceVnd: agg.remainingReferencePriceVnd,
      previewImages,
      previewItems,
    };
  });
}

export async function listActiveBundles(
  database: AppDatabase = db
): Promise<ActiveBundleSummary[]> {
  const summaries = await queryPublicActiveBundles(50, database);
  return summaries.map((b) => ({
    id: b.id,
    slug: b.slug,
    sellerId: b.sellerId,
    title: b.title,
    description: b.description,
    hanoiDistrict: b.hanoiDistrict,
    landmarkId: b.landmarkId,
    landmarkName: b.landmarkName,
    landmarkShortName: b.landmarkShortName,
    moveOutDeadline: new Date(b.moveOutDeadlineIso),
    bundleDiscountNote: b.bundleDiscountNote,
    sellerUsername: b.sellerUsername,
    sellerFullName: b.sellerFullName,
    sellerIsEduVerified: b.sellerIsEduVerified,
    totalItemsCount: b.totalItemsCount,
    remainingActiveCount: b.remainingActiveCount,
    availableItemsCount: b.availableItemsCount,
    passedItemsCount: b.passedItemsCount,
    remainingReferencePriceVnd: b.remainingReferencePriceVnd,
    previewImages: b.previewImages,
    items: b.previewItems,
  }));
}

export async function countMyActiveListingsNotInBundle(
  userId: string,
  database: AppDatabase = db
): Promise<
  Array<{ id: string; title: string; priceVnd: number; isGiveaway: boolean }>
> {
  if (database === db) {
    await ensureDatabaseReady();
  }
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

export async function listSellerActiveListingsForBundle(
  sellerId: string,
  database: AppDatabase = db
): Promise<
  Array<{
    id: string;
    title: string;
    priceVnd: number;
    isGiveaway: boolean;
    requiresAdult18Plus: boolean;
  }>
> {
  if (database === db) {
    await ensureDatabaseReady();
  }
  return database
    .select({
      id: listings.id,
      title: listings.title,
      priceVnd: listings.priceVnd,
      isGiveaway: listings.isGiveaway,
      requiresAdult18Plus: categories.requiresAdult18Plus,
    })
    .from(listings)
    .innerJoin(categories, eq(listings.categoryId, categories.id))
    .where(
      and(
        eq(listings.sellerId, sellerId),
        eq(listings.status, 'ACTIVE'),
        isNull(listings.deletedAt)
      )
    );
}

export async function listActiveBundleOptionsForSeller(
  sellerId: string,
  database: AppDatabase = db
): Promise<Array<{ id: string; title: string }>> {
  if (database === db) {
    await ensureDatabaseReady();
  }
  return database
    .select({ id: listingBundles.id, title: listingBundles.title })
    .from(listingBundles)
    .where(
      and(
        eq(listingBundles.sellerId, sellerId),
        eq(listingBundles.status, 'ACTIVE')
      )
    );
}
