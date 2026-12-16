import 'server-only';

import crypto from 'node:crypto';
import { and, desc, eq, gte, inArray, isNull, lte, ne, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db, type AppDatabase } from '@/db';
import { ensureDatabaseReady } from '@/db/ensure-ready';
import {
  categories,
  hanoiLandmarks,
  listingBundles,
  listings,
  meetupAppointments,
  reports,
  users,
  type ListingImageItem,
} from '@/db/schema';
import { checkMinorListingCompliance } from '@/lib/age-guard';
import { invalidateListingCaches } from '@/lib/cache';
import {
  normalizeCourseCode,
  normalizeUniversityCode,
} from '@/lib/constants/academics';
import {
  HANOI_DISTRICTS,
  HANOI_DISTRICT_LABELS,
} from '@/lib/constants/hanoi';
import { getEnv } from '@/lib/env';
import { moderateListingContent } from '@/lib/moderation';
import { buildNormalizedListingSearchText } from '@/lib/search/normalize-vi';
import { recordTelemetryEvent } from '@/lib/telemetry';
import { slugifyVietnamese } from '@/lib/utils';
import { enqueueOutboxEvent, OUTBOX_TOPICS } from '@/lib/outbox';
import { refundAppointmentStakeIfAnyInTx } from '@/modules/camcoin';
import {
  cleanupOrphanedDraftImagesForUser,
  markEntityMediaPendingDeleteInTx,
  normalizeMediaReference,
  verifyAndAttachMediaAssetsInTx,
  type MediaAssetReference,
} from '@/modules/media';
import { actionErr, actionOk, type ActionResult } from '@/types/actions';

const MAX_LISTING_IMAGE_URL_LENGTH = 720_000;
const SAFE_DATA_IMAGE_PREFIX_REGEX =
  /^data:image\/(webp|jpeg|png|svg\+xml)(;charset=utf-8)?;(base64|utf8),/i;

function getConfiguredOciMediaHost(): string | null {
  const raw = getEnv().NEXT_PUBLIC_OCI_MEDIA_CDN_URL.trim();
  if (!raw) {
    return null;
  }
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' ? parsed.hostname.toLowerCase() : null;
  } catch {
    return null;
  }
}

export function isAllowedListingImageUrl(rawUrl: string): boolean {
  const url = rawUrl.trim();
  if (url.length === 0 || url.length > MAX_LISTING_IMAGE_URL_LENGTH) {
    return false;
  }
  if (url.startsWith('/seed-items/') || url.startsWith('/images/demo/')) {
    return /^\/(?:seed-items|images\/demo)\/[a-zA-Z0-9._/-]+$/.test(url);
  }
  if (SAFE_DATA_IMAGE_PREFIX_REGEX.test(url)) {
    return true;
  }
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:') {
      return false;
    }
    if (parsed.username || parsed.password) {
      return false;
    }
    if (parsed.port && parsed.port !== '443') {
      return false;
    }
    const hostname = parsed.hostname.toLowerCase();
    const ociMediaHost = getConfiguredOciMediaHost();
    const isAllowedHost =
      hostname === 'ik.imagekit.io' ||
      (ociMediaHost !== null && hostname === ociMediaHost);
    if (!isAllowedHost) {
      return false;
    }
    // Chặn tuyệt đối file .heic / .heif thô trên CDN để không bao giờ rò rỉ tọa độ GPS gốc
    if (/\.(heic|heif)$/i.test(parsed.pathname)) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export const imageItemSchema = z
  .object({
    url: z
      .string()
      .trim()
      .max(
        MAX_LISTING_IMAGE_URL_LENGTH,
        'Dữ liệu ảnh vượt quá kích thước cho phép'
      )
      .refine(
        (val) => val.length === 0 || isAllowedListingImageUrl(val),
        'Đường dẫn ảnh không thuộc CDN hợp lệ hoặc chưa chuyển sang WebP sạch EXIF'
      )
      .optional(),
    fileId: z
      .string()
      .trim()
      .min(1)
      .max(255)
      .regex(/^[A-Za-z0-9:._/-]+$/, 'Mã định danh tệp ảnh không hợp lệ')
      .optional(),
    assetId: z.string().uuid('Mã assetId ảnh không hợp lệ').optional(),
    storageKey: z
      .string()
      .trim()
      .min(1)
      .max(255)
      .regex(/^[A-Za-z0-9/_.-]+$/, 'Khóa lưu trữ ảnh không hợp lệ')
      .optional(),
    width: z.number().int().positive().max(8000).optional(),
    height: z.number().int().positive().max(8000).optional(),
  })
  .refine(
    (item) => Boolean(item.assetId || item.storageKey || item.fileId),
    'Mỗi ảnh đính kèm bắt buộc có assetId hoặc storageKey hợp lệ.'
  );

export const createListingSchema = z
  .object({
    title: z
      .string()
      .trim()
      .min(6, 'Tiêu đề tin đăng tối thiểu 6 ký tự')
      .max(120, 'Tiêu đề tối đa 120 ký tự'),
    description: z
      .string()
      .trim()
      .min(10, 'Mô tả tình trạng món đồ tối thiểu 10 ký tự')
      .max(2500, 'Mô tả tối đa 2500 ký tự'),
    categoryId: z.number().int().positive(),
    isGiveaway: z.boolean().default(false),
    isNegotiable: z.boolean().default(true),
    priceVnd: z.number().int().min(0).max(50_000_000),
    originalPriceVnd: z
      .number()
      .int()
      .positive()
      .max(100_000_000)
      .nullable()
      .optional(),
    autoAcceptFloorPriceVnd: z
      .number()
      .int()
      .positive()
      .max(50_000_000)
      .nullable()
      .optional(),
    condition: z.enum(['LIKE_NEW', 'GOOD', 'FAIR', 'WELL_USED']),
    hanoiDistrict: z.enum(HANOI_DISTRICTS),
    landmarkId: z.number().int().positive(),
    preferredMetroStationId: z.number().int().positive().nullable().optional(),
    meetupNote: z.string().trim().max(240).optional().default(''),
    universityCode: z.string().trim().max(24).optional().default(''),
    courseCode: z.string().trim().max(32).optional().default(''),
    academicTerm: z
      .enum(['', 'KY_1', 'KY_2', 'KY_HE', 'ON_THI'])
      .optional()
      .default(''),
    universityShortName: z.string().trim().max(60).optional().default(''),
    examTag: z
      .enum(['', 'THPTQG', 'HSA', 'TSA', 'IELTS', 'TOEIC', 'OTHER'])
      .optional()
      .default(''),
    images: z.array(imageItemSchema).max(5).default([]),
    bundleId: z.string().uuid().nullable().optional(),
  })
  .superRefine((data, ctx) => {
    if (
      data.autoAcceptFloorPriceVnd !== null &&
      data.autoAcceptFloorPriceVnd !== undefined
    ) {
      if (data.isGiveaway || data.priceVnd < 20_000) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['autoAcceptFloorPriceVnd'],
          message:
            'Giá sàn tự chốt bí mật chỉ áp dụng cho tin bán từ 20.000đ trở lên.',
        });
        return;
      }

      const minAllowedFloor = Math.ceil(data.priceVnd * 0.5);
      if (
        data.autoAcceptFloorPriceVnd < minAllowedFloor ||
        data.autoAcceptFloorPriceVnd >= data.priceVnd
      ) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['autoAcceptFloorPriceVnd'],
          message: `Giá sàn tự chốt phải nằm từ ${minAllowedFloor.toLocaleString('vi-VN')}đ (50%) đến thấp hơn giá niêm yết.`,
        });
      }
    }
  });

export type CreateListingInput = z.input<typeof createListingSchema>;

export async function createListingForUser(
  seller: { id: string; dateOfBirth: string },
  rawInput: CreateListingInput,
  database: AppDatabase = db,
  referenceNow?: Date
): Promise<
  ActionResult<{
    listingId: string;
    slug: string;
    status: 'ACTIVE' | 'PENDING_REVIEW';
  }>
> {
  const parsed = createListingSchema.safeParse(rawInput);
  if (!parsed.success) {
    return actionErr(
      'VALIDATION_ERROR',
      parsed.error.issues[0]?.message ?? 'Thông tin bài đăng chưa hợp lệ'
    );
  }

  const input = parsed.data;
  const effectivePriceVnd = input.isGiveaway ? 0 : input.priceVnd;

  // Chống IDOR khi gắn tin vào Combo: Bắt buộc xác minh Combo thuộc chính seller.id
  if (input.bundleId) {
    const bundleRows = await database
      .select({ id: listingBundles.id, sellerId: listingBundles.sellerId })
      .from(listingBundles)
      .where(eq(listingBundles.id, input.bundleId))
      .limit(1);
    const targetBundle = bundleRows[0];
    if (!targetBundle || targetBundle.sellerId !== seller.id) {
      return actionErr(
        'FORBIDDEN',
        'Combo được chọn không tồn tại hoặc không thuộc quyền sở hữu của bạn.'
      );
    }
  }

  // 1. Tải danh mục & điểm mốc để kiểm chứng ràng buộc 18+
  const [catRows, lmRows] = await Promise.all([
    database
      .select()
      .from(categories)
      .where(eq(categories.id, input.categoryId))
      .limit(1),
    database
      .select()
      .from(hanoiLandmarks)
      .where(eq(hanoiLandmarks.id, input.landmarkId))
      .limit(1),
  ]);

  const category = catRows[0];
  const landmark = lmRows[0];

  if (!category || !landmark) {
    return actionErr(
      'VALIDATION_ERROR',
      'Danh mục hoặc điểm hẹn trường/ga Metro không tồn tại.'
    );
  }

  // 2. Kiểm tra Ràng buộc Độ tuổi Động MINOR_16_17 (Điều 21 Bộ luật Dân sự 2015)
  const ageCompliance = checkMinorListingCompliance({
    sellerDateOfBirth: seller.dateOfBirth,
    priceVnd: effectivePriceVnd,
    categoryRequiresAdult18Plus: category.requiresAdult18Plus,
    now: referenceNow,
  });

  if (!ageCompliance.allowed) {
    return actionErr('AGE_RESTRICTED', ageCompliance.message);
  }

  if (ageCompliance.tier === 'MINOR_16_17' && !landmark.isMinorSafeSpot) {
    return actionErr(
      'AGE_RESTRICTED',
      'Thành viên 16–17 tuổi chỉ được chọn Điểm hẹn công cộng an toàn (cổng trường, nhà sách, ga Metro).'
    );
  }

  // 3. Bộ lọc Nội dung Thông minh Không Chặn Oan (Allowlist + Word-Boundary Regex)
  const modResult = moderateListingContent({
    title: input.title,
    description: input.description,
    meetupNote: input.meetupNote,
  });

  if (modResult.verdict === 'HARD_BLOCK') {
    recordTelemetryEvent('moderation.blocked', {
      rule: modResult.matchedRule ?? 'unknown',
    });
    if (input.images.length > 0) {
      const ownCandidateRefs = input.images
        .map((img) => img.assetId ?? img.storageKey ?? img.fileId ?? '')
        .filter((ref) => ref.length > 0);
      if (ownCandidateRefs.length > 0) {
        await cleanupOrphanedDraftImagesForUser(
          seller.id,
          ownCandidateRefs,
          database
        ).catch(() => undefined);
      }
    }
    return actionErr(
      'VALIDATION_ERROR',
      modResult.reason ?? 'Tin đăng chứa mặt hàng nằm trong danh mục cấm.'
    );
  }

  const initialStatus: 'ACTIVE' | 'PENDING_REVIEW' =
    modResult.verdict === 'FLAG_FOR_REVIEW' ? 'PENDING_REVIEW' : 'ACTIVE';

  const normalizedCourseCode = normalizeCourseCode(input.courseCode);
  const normalizedUniversityCode = normalizeUniversityCode(
    input.universityCode || input.universityShortName
  );
  const normalizedAcademicTerm = input.academicTerm
    ? input.academicTerm
    : null;

  const academicMeta =
    normalizedCourseCode ||
    normalizedUniversityCode ||
    input.universityShortName ||
    normalizedAcademicTerm ||
    input.examTag
      ? {
          courseCode: normalizedCourseCode ?? undefined,
          universityCode: normalizedUniversityCode ?? undefined,
          universityShortName:
            input.universityShortName ||
            normalizedUniversityCode ||
            undefined,
          academicTerm: normalizedAcademicTerm ?? undefined,
          examTag: input.examTag
            ? (input.examTag as
                | 'THPTQG'
                | 'HSA'
                | 'TSA'
                | 'IELTS'
                | 'TOEIC'
                | 'OTHER')
            : undefined,
        }
      : null;

  const searchText = buildNormalizedListingSearchText({
    title: input.title,
    courseCode: normalizedCourseCode,
    schoolName: [
      normalizedUniversityCode,
      academicMeta?.universityShortName,
    ]
      .filter(Boolean)
      .join(' '),
    landmarkName: landmark.name,
    landmarkShortName: landmark.shortName,
    districtLabel: HANOI_DISTRICT_LABELS[input.hanoiDistrict],
    categoryName: category.name,
    examTag: academicMeta?.examTag,
    description: input.description,
  });

  const shortSuffix = crypto.randomBytes(3).toString('hex');
  const slug = slugifyVietnamese(input.title, shortSuffix);
  const newListingId = crypto.randomUUID();

  const mediaRefs: MediaAssetReference[] = [];
  for (const img of input.images) {
    const normalized = normalizeMediaReference(img);
    if (!normalized) {
      return actionErr(
        'FORBIDDEN',
        'Ảnh đính kèm thiếu mã định danh hợp lệ.'
      );
    }
    mediaRefs.push(normalized);
  }

  const createTxOutcome = await database.transaction(
    async (
      tx
    ): Promise<
      | { ok: true; id: string; slug: string }
      | { ok: false; result: ActionResult<never> }
    > => {
      let verifiedImages: ListingImageItem[] = [];

      if (mediaRefs.length > 0) {
        const attachRes = await verifyAndAttachMediaAssetsInTx(tx, {
          actorUserId: seller.id,
          entityType: 'LISTING',
          entityId: newListingId,
          refs: mediaRefs,
        });
        if (!attachRes.ok) {
          return { ok: false, result: attachRes };
        }

        verifiedImages = attachRes.data.assets.map((asset, idx) => {
          const requested = input.images[idx];
          const resolvedUrl =
            asset.publicUrl && isAllowedListingImageUrl(asset.publicUrl)
              ? asset.publicUrl
              : requested?.url && isAllowedListingImageUrl(requested.url)
                ? requested.url
                : `https://ik.imagekit.io/campass/${asset.storageKey}`;

          return {
            url: resolvedUrl,
            fileId: asset.id,
            assetId: asset.id,
            storageKey: asset.storageKey,
            width: asset.width ?? requested?.width ?? 1200,
            height: asset.height ?? requested?.height ?? 900,
          };
        });
      }

      const inserted = await tx
        .insert(listings)
        .values({
          id: newListingId,
          sellerId: seller.id,
          categoryId: category.id,
          bundleId: input.bundleId ?? null,
          title: input.title,
          searchText,
          slug,
          description: input.description,
          priceVnd: effectivePriceVnd,
          originalPriceVnd: input.originalPriceVnd ?? null,
          autoAcceptFloorPriceVnd:
            input.isGiveaway || effectivePriceVnd < 20_000
              ? null
              : (input.autoAcceptFloorPriceVnd ?? null),
          isGiveaway: input.isGiveaway || effectivePriceVnd === 0,
          isNegotiable: input.isGiveaway ? false : input.isNegotiable,
          condition: input.condition,
          academicMeta,
          universityCode: normalizedUniversityCode,
          courseCode: normalizedCourseCode,
          academicTerm: normalizedAcademicTerm,
          hanoiDistrict: input.hanoiDistrict,
          landmarkId: landmark.id,
          preferredMetroStationId: input.preferredMetroStationId ?? null,
          meetupNote: input.meetupNote || null,
          images: verifiedImages,
          status: initialStatus,
        })
        .returning({ id: listings.id, slug: listings.slug });

      const insertedRow = inserted[0]!;

      if (initialStatus === 'ACTIVE') {
        await enqueueOutboxEvent(tx, {
          topic: OUTBOX_TOPICS.LISTING_PUBLISHED_MATCH_WISHLIST,
          aggregateId: insertedRow.id,
          idempotencyKey: `listing-published-wishlist:${insertedRow.id}`,
          payload: {
            listingId: insertedRow.id,
            slug: insertedRow.slug,
            sellerId: seller.id,
            title: input.title,
            searchText,
            priceVnd: effectivePriceVnd,
            isGiveaway: input.isGiveaway || effectivePriceVnd === 0,
            hanoiDistrict: input.hanoiDistrict,
          },
        });
      }

      return { ok: true, id: insertedRow.id, slug: insertedRow.slug };
    }
  );

  if (!createTxOutcome.ok) {
    return createTxOutcome.result;
  }

  const row = { id: createTxOutcome.id, slug: createTxOutcome.slug };
  recordTelemetryEvent('listing.created', {
    district: input.hanoiDistrict,
    isGiveaway: input.isGiveaway,
    status: initialStatus,
  });

  invalidateListingCaches(row.slug);

  return actionOk({
    listingId: row.id,
    slug: row.slug,
    status: initialStatus,
  });
}

export const listingUuidSchema = z.string().uuid('Mã tin đăng không hợp lệ.');

export async function deleteMyListingForUser(
  userId: string,
  listingId: string,
  database: AppDatabase = db
): Promise<ActionResult<{ deleted: true; removedImages: number }>> {
  const parsedId = listingUuidSchema.safeParse(listingId);
  if (!parsedId.success) {
    return actionErr('VALIDATION_ERROR', 'Mã tin đăng không hợp lệ.');
  }

  const txOutcome = await database.transaction(
    async (
      tx
    ): Promise<
      | {
          ok: true;
          slug: string;
          markedAssetCount: number;
          legacyFileIds: string[];
        }
      | { ok: false; result: ActionResult<never> }
    > => {
      const rows = await tx
        .select()
        .from(listings)
        .where(and(eq(listings.id, parsedId.data), isNull(listings.deletedAt)))
        .limit(1)
        .for('update');

      const item = rows[0];
      if (!item) {
        return {
          ok: false,
          result: actionErr(
            'VALIDATION_ERROR',
            'Tin đăng không tồn tại hoặc đã xóa.'
          ),
        };
      }

      if (item.sellerId !== userId) {
        return {
          ok: false,
          result: actionErr(
            'FORBIDDEN',
            'Bạn không có quyền xóa tin đăng của người khác.'
          ),
        };
      }

      const now = new Date();

      // Hoàn cọc CamCoin & hủy các lịch hẹn đang chờ / đang giữ chỗ trên tin này để không giam cọc của người mua
      const openAppts = await tx
        .select()
        .from(meetupAppointments)
        .where(
          and(
            eq(meetupAppointments.listingId, item.id),
            inArray(meetupAppointments.status, [
              'PENDING_ACCEPT',
              'CONFIRMED_RESERVED',
            ])
          )
        )
        .limit(50);

      if (openAppts.length > 0) {
        const stakedAppts = openAppts.filter((a) => a.stakedCamcoinEach > 0);
        if (stakedAppts.length > 0) {
          for (const appt of stakedAppts) {
            await refundAppointmentStakeIfAnyInTx(
              tx,
              appt.id,
              'SELLER_LISTING_DELETED'
            );
          }
        }

        await tx
          .update(meetupAppointments)
          .set({
            status: 'CANCELLED_EARLY',
            updatedAt: now,
          })
          .where(
            inArray(
              meetupAppointments.id,
              openAppts.map((a) => a.id)
            )
          );
      }

      const extraRefs = item.images.flatMap((img) =>
        [img.assetId, img.storageKey, img.fileId].filter(
          (val): val is string => Boolean(val && val.trim().length > 0)
        )
      );

      const markedMedia = await markEntityMediaPendingDeleteInTx(tx, {
        actorUserId: userId,
        entityType: 'LISTING',
        entityId: item.id,
        extraRefs,
        now,
      });

      const trackedSet = new Set<string>([
        ...markedMedia.markedIds,
        ...markedMedia.markedStorageKeys,
      ]);

      const legacyFileIds = item.images
        .map((img) => img.fileId)
        .filter(
          (id): id is string =>
            Boolean(id) &&
            !trackedSet.has(id) &&
            !id.startsWith(`users/${userId}/`)
        );

      for (const asset of markedMedia.markedAssets) {
        await enqueueOutboxEvent(tx, {
          topic: OUTBOX_TOPICS.MEDIA_STORAGE_PURGE,
          aggregateId: asset.id,
          idempotencyKey: `media-purge:${asset.id}`,
          payload: {
            assetId: asset.id,
            storageKey: asset.storageKey,
          },
        });
      }

      if (legacyFileIds.length > 0) {
        await enqueueOutboxEvent(tx, {
          topic: OUTBOX_TOPICS.MEDIA_STORAGE_PURGE,
          aggregateId: item.id,
          idempotencyKey: `media-purge-legacy:listing:${item.id}`,
          payload: {
            legacyFileIds,
          },
        });
      }

      await tx
        .update(listings)
        .set({
          status: 'REMOVED',
          images: [],
          deletedAt: now,
          updatedAt: now,
        })
        .where(and(eq(listings.id, item.id), eq(listings.sellerId, userId)));

      return {
        ok: true,
        slug: item.slug,
        markedAssetCount: markedMedia.markedIds.length,
        legacyFileIds,
      };
    }
  );

  if (!txOutcome.ok) {
    return txOutcome.result;
  }

  invalidateListingCaches(txOutcome.slug);

  return actionOk({
    deleted: true,
    removedImages:
      txOutcome.markedAssetCount + txOutcome.legacyFileIds.length,
  });
}

export const reportListingSchema = z.object({
  listingId: z.string().uuid('Mã tin đăng không hợp lệ'),
  reason: z.enum([
    'PROHIBITED_ITEM',
    'SCAM_SUSPECTED',
    'SPAM_DUPLICATE',
    'INAPPROPRIATE_CONTENT',
    'OFF_PLATFORM_DEPOSIT_SCAM',
  ]),
  detail: z
    .string()
    .trim()
    .min(5, 'Vui lòng mô tả ngắn gọn lý do báo cáo')
    .max(500),
});

export type ReportListingInput = z.input<typeof reportListingSchema>;

/**
 * Báo cáo tin vi phạm & Cơ chế tự ẩn bài chống Weaponized Reporting:
 * Chỉ tự động ẩn bài (HIDDEN_REPORTED) khi nhận >= 3 báo cáo từ các tài khoản KHÁC NHAU
 * có tuổi đời >= 3 ngày VÀ đã xác thực .edu.vn HOẶC đã có >= 1 lần pass thật.
 */
export async function submitListingReportForUser(
  reporterId: string,
  rawInput: ReportListingInput,
  database: AppDatabase = db,
  referenceNow: Date = new Date()
): Promise<ActionResult<{ reported: true; autoHidden: boolean }>> {
  const parsed = reportListingSchema.safeParse(rawInput);
  if (!parsed.success) {
    return actionErr(
      'VALIDATION_ERROR',
      parsed.error.issues[0]?.message ?? 'Nội dung báo cáo không hợp lệ'
    );
  }

  const threeDaysAgo = new Date(
    referenceNow.getTime() - 3 * 24 * 60 * 60 * 1000
  );

  const txOutcome = await database.transaction(
    async (
      tx
    ): Promise<
      | {
          ok: true;
          slug: string;
          autoHidden: boolean;
          trustedReportersCount: number;
        }
      | { ok: false; result: ActionResult<never> }
    > => {
      // Khóa dòng listings FOR UPDATE ngay đầu transaction để chống race giữa báo cáo & chốt lịch hẹn
      const targetRows = await tx
        .select({
          id: listings.id,
          sellerId: listings.sellerId,
          slug: listings.slug,
          status: listings.status,
        })
        .from(listings)
        .where(
          and(eq(listings.id, parsed.data.listingId), isNull(listings.deletedAt))
        )
        .limit(1)
        .for('update');

      const target = targetRows[0];
      if (!target) {
        return {
          ok: false,
          result: actionErr('VALIDATION_ERROR', 'Tin đăng không tồn tại.'),
        };
      }

      if (target.sellerId === reporterId) {
        return {
          ok: false,
          result: actionErr(
            'FORBIDDEN',
            'Bạn không thể tự báo cáo tin đăng của chính mình.'
          ),
        };
      }

      const dup = await tx
        .select({ id: reports.id })
        .from(reports)
        .where(
          and(
            eq(reports.listingId, target.id),
            eq(reports.reporterId, reporterId)
          )
        )
        .limit(1);

      if (dup.length > 0) {
        return {
          ok: false,
          result: actionErr(
            'CONFLICT',
            'Bạn đã gửi báo cáo cho tin đăng này trước đó.'
          ),
        };
      }

      await tx.insert(reports).values({
        listingId: target.id,
        reporterId,
        reason: parsed.data.reason,
        detail: parsed.data.detail,
        status: 'OPEN',
      });

      const trustedCountRows = await tx
        .select({
          count: sql<number>`count(distinct ${reports.reporterId})::int`,
        })
        .from(reports)
        .innerJoin(users, eq(reports.reporterId, users.id))
        .where(
          and(
            eq(reports.listingId, target.id),
            eq(reports.status, 'OPEN'),
            eq(users.isBanned, false),
            isNull(users.deletedAt),
            lte(users.createdAt, threeDaysAgo),
            or(
              eq(users.isEduVerified, true),
              gte(users.completedPassesCount, 1)
            )
          )
        );

      const trustedReportersCount = Number(trustedCountRows[0]?.count ?? 0);
      let autoHidden = false;

      // Chỉ tự động tạm ẩn khi tin đang ACTIVE hoặc PENDING_REVIEW;
      // tuyệt đối bảo toàn RESERVED (đang giữ cọc lịch hẹn) và PASSED (đã bàn giao).
      const canAutoHide =
        target.status === 'ACTIVE' || target.status === 'PENDING_REVIEW';

      if (trustedReportersCount >= 3 && canAutoHide) {
        await tx
          .update(listings)
          .set({
            status: 'HIDDEN_REPORTED',
            updatedAt: referenceNow,
          })
          .where(
            and(
              eq(listings.id, target.id),
              inArray(listings.status, ['ACTIVE', 'PENDING_REVIEW'])
            )
          );
        autoHidden = true;
      }

      return {
        ok: true,
        slug: target.slug,
        autoHidden,
        trustedReportersCount,
      };
    }
  );

  if (!txOutcome.ok) {
    return txOutcome.result;
  }

  if (txOutcome.autoHidden) {
    recordTelemetryEvent('listing.auto_hidden', {
      trustedReportersCount: txOutcome.trustedReportersCount,
    });
    invalidateListingCaches(txOutcome.slug);
  }

  recordTelemetryEvent('listing.reported', { reason: parsed.data.reason });
  return actionOk({ reported: true, autoHidden: txOutcome.autoHidden });
}

/* -------------------------------------------------------------------------- */
/* $0 Anti-Spam Listing View Counter (In-Memory Bounded Dedupe + Atomic SQL)  */
/* -------------------------------------------------------------------------- */

const VIEW_DEDUPE_MAX_ENTRIES = 25_000;
const VIEW_DEDUPE_TTL_MS = 30 * 60 * 1000; // 30 phút
const listingViewUuidSchema = z.string().uuid();
const listingViewDedupeMap = new Map<string, number>();

export function clearListingViewDedupeMemory(): void {
  listingViewDedupeMap.clear();
}

function buildListingViewDedupeHash(
  viewerOrIp: string,
  listingId: string
): string {
  return crypto
    .createHash('sha256')
    .update(`${viewerOrIp}:${listingId}`, 'utf8')
    .digest('hex');
}

function pruneListingViewDedupeIfNeeded(nowMs: number): void {
  if (listingViewDedupeMap.size < VIEW_DEDUPE_MAX_ENTRIES) {
    return;
  }
  for (const [key, expiresAtMs] of listingViewDedupeMap) {
    if (expiresAtMs <= nowMs) {
      listingViewDedupeMap.delete(key);
    }
  }
  while (listingViewDedupeMap.size >= VIEW_DEDUPE_MAX_ENTRIES) {
    const oldestKey = listingViewDedupeMap.keys().next().value;
    if (!oldestKey) {
      break;
    }
    listingViewDedupeMap.delete(oldestKey);
  }
}

export interface RecordListingViewResult {
  counted: boolean;
  reason: 'COUNTED' | 'INVALID_ID' | 'DEDUPED' | 'SKIPPED';
  viewsCount?: number;
}

/**
 * Ghi nhận lượt xem tin đăng (`listings.views_count`) chống spam F5 với chi phí $0:
 * - Bộ lọc khử trùng Bounded Map trên RAM (`max 25_000 entries`, TTL 30 phút) theo `sha256(viewerUserId ?? clientIp : listingId)`.
 * - 1 câu `UPDATE` nguyên tử nhẹ; bỏ qua chính chủ tự xem bài (`seller_id <> viewerUserId`) và tin không ở trạng thái `ACTIVE`.
 * - Không xóa cache `'use cache'` của Storefront để bảo toàn 128MB RAM cache.
 */
export async function recordListingViewIfEligible(
  params: {
    listingId: string;
    viewerUserId?: string | null;
    clientIp: string;
    nowMs?: number;
  },
  database: AppDatabase = db
): Promise<RecordListingViewResult> {
  const parsedId = listingViewUuidSchema.safeParse(params.listingId);
  if (!parsedId.success) {
    return { counted: false, reason: 'INVALID_ID' };
  }

  const nowMs = params.nowMs ?? Date.now();
  const normalizedViewerId = params.viewerUserId?.trim() || null;
  const dedupeIdentity =
    normalizedViewerId ?? (params.clientIp.trim() || 'unknown');
  const dedupeKey = buildListingViewDedupeHash(dedupeIdentity, parsedId.data);

  const existingExpiry = listingViewDedupeMap.get(dedupeKey);
  if (existingExpiry !== undefined && existingExpiry > nowMs) {
    return { counted: false, reason: 'DEDUPED' };
  }

  if (database === db) {
    await ensureDatabaseReady();
  }

  const whereClause = normalizedViewerId
    ? and(
        eq(listings.id, parsedId.data),
        eq(listings.status, 'ACTIVE'),
        isNull(listings.deletedAt),
        ne(listings.sellerId, normalizedViewerId)
      )
    : and(
        eq(listings.id, parsedId.data),
        eq(listings.status, 'ACTIVE'),
        isNull(listings.deletedAt)
      );

  const updated = await database
    .update(listings)
    .set({
      viewsCount: sql`${listings.viewsCount} + 1`,
    })
    .where(whereClause)
    .returning({ viewsCount: listings.viewsCount });

  pruneListingViewDedupeIfNeeded(nowMs);
  listingViewDedupeMap.set(dedupeKey, nowMs + VIEW_DEDUPE_TTL_MS);

  const row = updated[0];
  if (!row) {
    return { counted: false, reason: 'SKIPPED' };
  }

  return {
    counted: true,
    reason: 'COUNTED',
    viewsCount: Number(row.viewsCount),
  };
}

export async function listSellerListingsForDashboard(
  sellerId: string,
  database: AppDatabase = db
) {
  if (database === db) {
    await ensureDatabaseReady();
  }

  return database
    .select()
    .from(listings)
    .where(and(eq(listings.sellerId, sellerId), isNull(listings.deletedAt)))
    .orderBy(desc(listings.createdAt))
    .limit(100);
}
