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
  markMediaAssetsPendingDeleteForUser,
  normalizeMediaReference,
  verifyAndAttachMediaAssetsInTx,
  type MediaAssetReference,
} from '@/modules/media';
import { actionErr, actionOk, type ActionResult } from '@/types/actions';

const MAX_LISTING_IMAGE_URL_LENGTH = 720_000;
const SAFE_DATA_IMAGE_PREFIX_REGEX =
  /^data:image\/(webp|jpeg|png|svg\+xml)(;charset=utf-8)?;(base64|utf8),/i;

function getConfiguredMediaHosts(): string[] {
  const env = getEnv();
  const hosts: string[] = [];
  for (const raw of [
    env.NEXT_PUBLIC_OCI_MEDIA_CDN_URL.trim(),
    env.NEXT_PUBLIC_R2_MEDIA_CDN_URL.trim(),
  ]) {
    if (!raw) continue;
    try {
      const parsed = new URL(raw);
      if (parsed.protocol === 'https:') {
        hosts.push(parsed.hostname.toLowerCase());
      }
    } catch {
      // ignore invalid URL
    }
  }
  return hosts;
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
    const configuredHosts = getConfiguredMediaHosts();
    const isAllowedHost =
      hostname === 'ik.imagekit.io' || configuredHosts.includes(hostname);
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
    listingLane: z
      .enum(['COMMUNITY_PASS', 'NEW_DORM_ESSENTIALS'])
      .optional()
      .default('COMMUNITY_PASS'),
    flashDropStartsAtIso: z.string().trim().max(64).nullable().optional(),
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

    if (
      data.listingLane === 'NEW_DORM_ESSENTIALS' &&
      data.isGiveaway
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['listingLane'],
        message: 'Tin tặng miễn phí 0đ luôn thuộc làn Chợ Pass Cộng Đồng P2P.',
      });
    }
  });

export type BehavioralTrustTier = 'NEW_UNVERIFIED' | 'ESTABLISHED' | 'TRUSTED';

export interface BehavioralQuotaPolicy {
  tier: BehavioralTrustTier;
  maxActiveListings: number;
  maxActiveNewEssentialsListings: number;
  stripExternalLinks: boolean;
}

const EXTERNAL_URL_STRIP_REGEX =
  /\b(?:https?:\/\/|www\.|t\.me\/|zalo\.me\/|bit\.ly\/|tinyurl\.com\/)[^\s<>"]+/gi;

export function stripExternalLinksForNewSeller(text: string): string {
  return text.replace(EXTERNAL_URL_STRIP_REGEX, '[đã ẩn liên kết ngoài]').trim();
}

/**
 * Open Access & Behavioral Rate-Limiting ($0, 0 khóa cứng .edu.vn):
 * - Mọi tài khoản đều được đăng tin & tạo Combo.
 * - Tự động mở rộng trần tin đang mở dựa trên tuổi tài khoản & lịch sử hoàn tất hẹn sạch.
 * - Khóa cứng làn "Tiện Ích Trọ Mới" tối đa 3 tin đang mở cho cá nhân thường để chống tiểu thương spam ngập chợ.
 */
export function evaluateSellerBehavioralQuota(params: {
  createdAt: Date;
  completedPassesCount: number;
  isEduVerified: boolean;
  role: 'USER' | 'MODERATOR' | 'ADMIN';
  upheldReportsCount?: number;
  now?: Date;
}): BehavioralQuotaPolicy {
  if (params.role === 'ADMIN' || params.role === 'MODERATOR') {
    return {
      tier: 'TRUSTED',
      maxActiveListings: 500,
      maxActiveNewEssentialsListings: 100,
      stripExternalLinks: false,
    };
  }

  const nowMs = (params.now ?? new Date()).getTime();
  const accountAgeMs = Math.max(0, nowMs - params.createdAt.getTime());
  const isAtLeast24hOld = accountAgeMs >= 24 * 60 * 60 * 1000;
  const hasCleanRecord = (params.upheldReportsCount ?? 0) === 0;

  if (
    hasCleanRecord &&
    (params.isEduVerified || params.completedPassesCount >= 3)
  ) {
    return {
      tier: 'TRUSTED',
      maxActiveListings: 60,
      maxActiveNewEssentialsListings: 3,
      stripExternalLinks: false,
    };
  }

  if (hasCleanRecord && (isAtLeast24hOld || params.completedPassesCount >= 1)) {
    return {
      tier: 'ESTABLISHED',
      maxActiveListings: 25,
      maxActiveNewEssentialsListings: 3,
      stripExternalLinks: false,
    };
  }

  return {
    tier: 'NEW_UNVERIFIED',
    maxActiveListings: 10,
    maxActiveNewEssentialsListings: 2,
    stripExternalLinks: true,
  };
}

function parseOptionalFlashDropStartsAt(
  isGiveaway: boolean,
  rawIso: string | null | undefined,
  now: Date
): { ok: true; value: Date | null } | { ok: false; message: string } {
  if (!isGiveaway || !rawIso || rawIso.trim().length === 0) {
    return { ok: true, value: null };
  }
  const parsed = new Date(rawIso.trim());
  if (Number.isNaN(parsed.getTime())) {
    return { ok: false, message: 'Thời điểm hẹn giờ mở phiên Flash-Drop 0đ không hợp lệ.' };
  }
  if (parsed.getTime() < now.getTime() - 60_000) {
    return {
      ok: false,
      message: 'Thời điểm hẹn giờ mở phiên Flash-Drop 0đ phải nằm ở tương lai.',
    };
  }
  if (parsed.getTime() > now.getTime() + 7 * 24 * 60 * 60 * 1000) {
    return {
      ok: false,
      message: 'Chỉ được hẹn giờ mở phiên Flash-Drop 0đ tối đa 7 ngày tới.',
    };
  }
  return { ok: true, value: parsed };
}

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
  const now = referenceNow ?? new Date();
  const effectivePriceVnd = input.isGiveaway ? 0 : input.priceVnd;
  const effectiveLane = input.isGiveaway
    ? ('COMMUNITY_PASS' as const)
    : input.listingLane;

  const flashDropParsed = parseOptionalFlashDropStartsAt(
    input.isGiveaway || effectivePriceVnd === 0,
    input.flashDropStartsAtIso,
    now
  );
  if (!flashDropParsed.ok) {
    return actionErr('VALIDATION_ERROR', flashDropParsed.message);
  }

  // 0. Kiểm tra Hạn ngạch Hành vi Mở (Open Access Behavioral Quota — 0 khóa cứng .edu.vn)
  const sellerProfileRows = await database
    .select({
      createdAt: users.createdAt,
      completedPassesCount: users.completedPassesCount,
      isEduVerified: users.isEduVerified,
      role: users.role,
    })
    .from(users)
    .where(eq(users.id, seller.id))
    .limit(1);

  const sellerProfile = sellerProfileRows[0];
  const quotaPolicy = sellerProfile
    ? evaluateSellerBehavioralQuota({
        createdAt: sellerProfile.createdAt,
        completedPassesCount: sellerProfile.completedPassesCount,
        isEduVerified: sellerProfile.isEduVerified,
        role: sellerProfile.role,
        now,
      })
    : {
        tier: 'ESTABLISHED' as const,
        maxActiveListings: 25,
        maxActiveNewEssentialsListings: 3,
        stripExternalLinks: false,
      };

  const activeCountsRows = await database
    .select({
      totalActive: sql<number>`count(*)::int`,
      newLaneActive: sql<number>`count(*) filter (where ${listings.listingLane} = 'NEW_DORM_ESSENTIALS')::int`,
    })
    .from(listings)
    .where(
      and(
        eq(listings.sellerId, seller.id),
        inArray(listings.status, ['ACTIVE', 'RESERVED', 'PENDING_REVIEW']),
        isNull(listings.deletedAt)
      )
    );

  const totalActive = Number(activeCountsRows[0]?.totalActive ?? 0);
  const newLaneActive = Number(activeCountsRows[0]?.newLaneActive ?? 0);

  if (totalActive >= quotaPolicy.maxActiveListings) {
    return actionErr(
      'RATE_LIMITED',
      `Tài khoản của bạn hiện đạt trần ${quotaPolicy.maxActiveListings} tin đang mở cùng lúc. Hãy hoàn tất hoặc đóng bớt tin cũ để tự động nâng hạn mức.`
    );
  }
  if (
    effectiveLane === 'NEW_DORM_ESSENTIALS' &&
    newLaneActive >= quotaPolicy.maxActiveNewEssentialsListings
  ) {
    return actionErr(
      'RATE_LIMITED',
      `Để bảo vệ bảng tin sinh viên khỏi spam buôn sỉ, mỗi tài khoản cá nhân chỉ được mở tối đa ${quotaPolicy.maxActiveNewEssentialsListings} tin ở làn "Tiện Ích Trọ Mới" cùng lúc.`
    );
  }

  const sanitizedDescription = quotaPolicy.stripExternalLinks
    ? stripExternalLinksForNewSeller(input.description)
    : input.description;
  const sanitizedMeetupNote = quotaPolicy.stripExternalLinks
    ? stripExternalLinksForNewSeller(input.meetupNote)
    : input.meetupNote;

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
    description: sanitizedDescription,
    meetupNote: sanitizedMeetupNote,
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
          description: sanitizedDescription,
          priceVnd: effectivePriceVnd,
          originalPriceVnd: input.originalPriceVnd ?? null,
          autoAcceptFloorPriceVnd:
            input.isGiveaway || effectivePriceVnd < 20_000
              ? null
              : (input.autoAcceptFloorPriceVnd ?? null),
          isGiveaway: input.isGiveaway || effectivePriceVnd === 0,
          flashDropStartsAt: flashDropParsed.value,
          isNegotiable: input.isGiveaway ? false : input.isNegotiable,
          listingLane: effectiveLane,
          condition: input.condition,
          academicMeta,
          universityCode: normalizedUniversityCode,
          courseCode: normalizedCourseCode,
          academicTerm: normalizedAcademicTerm,
          hanoiDistrict: input.hanoiDistrict,
          landmarkId: landmark.id,
          preferredMetroStationId: input.preferredMetroStationId ?? null,
          meetupNote: sanitizedMeetupNote || null,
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

export const updateListingSchema = z
  .object({
    listingId: z.string().uuid('Mã tin đăng cần sửa không hợp lệ'),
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
    listingLane: z
      .enum(['COMMUNITY_PASS', 'NEW_DORM_ESSENTIALS'])
      .optional()
      .default('COMMUNITY_PASS'),
    flashDropStartsAtIso: z.string().trim().max(64).nullable().optional(),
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
    if (data.listingLane === 'NEW_DORM_ESSENTIALS' && data.isGiveaway) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['listingLane'],
        message: 'Tin tặng miễn phí 0đ luôn thuộc làn Chợ Pass Cộng Đồng P2P.',
      });
    }
  });

export type UpdateListingInput = z.input<typeof updateListingSchema>;

export interface EditableListingDto {
  id: string;
  slug: string;
  title: string;
  description: string;
  categoryId: number;
  isGiveaway: boolean;
  isNegotiable: boolean;
  listingLane: 'COMMUNITY_PASS' | 'NEW_DORM_ESSENTIALS';
  flashDropStartsAtIso: string | null;
  priceVnd: number;
  originalPriceVnd: number | null;
  autoAcceptFloorPriceVnd: number | null;
  condition: 'LIKE_NEW' | 'GOOD' | 'FAIR' | 'WELL_USED';
  hanoiDistrict: (typeof HANOI_DISTRICTS)[number];
  landmarkId: number;
  meetupNote: string;
  universityCode: string;
  courseCode: string;
  academicTerm: '' | 'KY_1' | 'KY_2' | 'KY_HE' | 'ON_THI';
  examTag: '' | 'THPTQG' | 'HSA' | 'TSA' | 'IELTS' | 'TOEIC' | 'OTHER';
  images: ListingImageItem[];
  bundleId: string | null;
  status: string;
}

export async function getEditableListingForSeller(
  sellerId: string,
  listingId: string,
  database: AppDatabase = db
): Promise<EditableListingDto | null> {
  const parsedId = listingUuidSchema.safeParse(listingId);
  if (!parsedId.success) return null;

  if (database === db) {
    await ensureDatabaseReady();
  }

  const rows = await database
    .select()
    .from(listings)
    .where(
      and(
        eq(listings.id, parsedId.data),
        eq(listings.sellerId, sellerId),
        isNull(listings.deletedAt)
      )
    )
    .limit(1);

  const row = rows[0];
  if (!row) return null;

  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    description: row.description,
    categoryId: row.categoryId,
    isGiveaway: row.isGiveaway,
    isNegotiable: row.isNegotiable,
    listingLane: row.listingLane ?? 'COMMUNITY_PASS',
    flashDropStartsAtIso: row.flashDropStartsAt
      ? row.flashDropStartsAt.toISOString()
      : null,
    priceVnd: row.priceVnd,
    originalPriceVnd: row.originalPriceVnd,
    autoAcceptFloorPriceVnd: row.autoAcceptFloorPriceVnd,
    condition: row.condition,
    hanoiDistrict: row.hanoiDistrict,
    landmarkId: row.landmarkId,
    meetupNote: row.meetupNote ?? '',
    universityCode: row.universityCode ?? '',
    courseCode: row.courseCode ?? '',
    academicTerm: row.academicTerm ?? '',
    examTag: row.academicMeta?.examTag ?? '',
    images: row.images,
    bundleId: row.bundleId,
    status: row.status,
  };
}

/**
 * Chỉnh sửa tin đăng đã xuất bản (`Edit Listing`) bảo toàn 100% `id`, `slug`, `viewsCount`,
 * `favoritesCount` và toàn bộ phòng Chat đang thương lượng:
 * - Khóa `SELECT ... FOR UPDATE` dòng `listings`.
 * - Cấm sửa tin đang giữ chỗ (`RESERVED`), đã pass (`PASSED`) hoặc đã bị ẩn/gỡ kiểm duyệt.
 * - Cho phép mở lại tin `PAUSED_EXPIRED` về `ACTIVE`.
 * - Gắn `media_assets` mới và thu hồi (`PENDING_DELETE`) các ảnh đã gỡ khỏi danh sách.
 */
export async function updateListingForUser(
  seller: { id: string; dateOfBirth: string },
  rawInput: UpdateListingInput,
  database: AppDatabase = db,
  referenceNow?: Date
): Promise<
  ActionResult<{
    listingId: string;
    slug: string;
    status: 'ACTIVE' | 'PENDING_REVIEW';
    priceDroppedPercent: number;
  }>
> {
  const parsed = updateListingSchema.safeParse(rawInput);
  if (!parsed.success) {
    return actionErr(
      'VALIDATION_ERROR',
      parsed.error.issues[0]?.message ?? 'Thông tin cập nhật tin đăng chưa hợp lệ'
    );
  }

  const input = parsed.data;
  const now = referenceNow ?? new Date();
  const effectivePriceVnd = input.isGiveaway ? 0 : input.priceVnd;
  const effectiveLane = input.isGiveaway
    ? ('COMMUNITY_PASS' as const)
    : input.listingLane;

  const flashDropParsed = parseOptionalFlashDropStartsAt(
    input.isGiveaway || effectivePriceVnd === 0,
    input.flashDropStartsAtIso,
    now
  );
  if (!flashDropParsed.ok) {
    return actionErr('VALIDATION_ERROR', flashDropParsed.message);
  }

  if (input.bundleId) {
    const bundleRows = await database
      .select({ id: listingBundles.id, sellerId: listingBundles.sellerId })
      .from(listingBundles)
      .where(eq(listingBundles.id, input.bundleId))
      .limit(1);
    if (!bundleRows[0] || bundleRows[0].sellerId !== seller.id) {
      return actionErr(
        'FORBIDDEN',
        'Combo được chọn không tồn tại hoặc không thuộc quyền sở hữu của bạn.'
      );
    }
  }

  const [catRows, lmRows, sellerRows] = await Promise.all([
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
    database
      .select({
        createdAt: users.createdAt,
        completedPassesCount: users.completedPassesCount,
        isEduVerified: users.isEduVerified,
        role: users.role,
      })
      .from(users)
      .where(eq(users.id, seller.id))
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

  const ageCompliance = checkMinorListingCompliance({
    sellerDateOfBirth: seller.dateOfBirth,
    priceVnd: effectivePriceVnd,
    categoryRequiresAdult18Plus: category.requiresAdult18Plus,
    now,
  });
  if (!ageCompliance.allowed) {
    return actionErr('AGE_RESTRICTED', ageCompliance.message);
  }
  if (ageCompliance.tier === 'MINOR_16_17' && !landmark.isMinorSafeSpot) {
    return actionErr(
      'AGE_RESTRICTED',
      'Thành viên 16–17 tuổi chỉ được chọn Điểm hẹn công cộng an toàn.'
    );
  }

  const sellerProfile = sellerRows[0];
  const quotaPolicy = sellerProfile
    ? evaluateSellerBehavioralQuota({
        createdAt: sellerProfile.createdAt,
        completedPassesCount: sellerProfile.completedPassesCount,
        isEduVerified: sellerProfile.isEduVerified,
        role: sellerProfile.role,
        now,
      })
    : {
        tier: 'ESTABLISHED' as const,
        maxActiveListings: 25,
        maxActiveNewEssentialsListings: 3,
        stripExternalLinks: false,
      };

  const sanitizedDescription = quotaPolicy.stripExternalLinks
    ? stripExternalLinksForNewSeller(input.description)
    : input.description;
  const sanitizedMeetupNote = quotaPolicy.stripExternalLinks
    ? stripExternalLinksForNewSeller(input.meetupNote)
    : input.meetupNote;

  const modResult = moderateListingContent({
    title: input.title,
    description: sanitizedDescription,
    meetupNote: sanitizedMeetupNote,
  });
  if (modResult.verdict === 'HARD_BLOCK') {
    recordTelemetryEvent('moderation.blocked', {
      rule: modResult.matchedRule ?? 'edit_blocked',
    });
    return actionErr(
      'VALIDATION_ERROR',
      modResult.reason ?? 'Nội dung cập nhật chứa mặt hàng nằm trong danh mục cấm.'
    );
  }

  const nextStatus: 'ACTIVE' | 'PENDING_REVIEW' =
    modResult.verdict === 'FLAG_FOR_REVIEW' ? 'PENDING_REVIEW' : 'ACTIVE';

  const normalizedCourseCode = normalizeCourseCode(input.courseCode);
  const normalizedUniversityCode = normalizeUniversityCode(
    input.universityCode || input.universityShortName
  );
  const normalizedAcademicTerm = input.academicTerm ? input.academicTerm : null;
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
    description: sanitizedDescription,
  });

  const txOutcome = await database.transaction(
    async (
      tx
    ): Promise<
      ActionResult<{
        listingId: string;
        slug: string;
        status: 'ACTIVE' | 'PENDING_REVIEW';
        priceDroppedPercent: number;
      }>
    > => {
      const existingRows = await tx
        .select()
        .from(listings)
        .where(and(eq(listings.id, input.listingId), isNull(listings.deletedAt)))
        .limit(1)
        .for('update');

      const existing = existingRows[0];
      if (!existing) {
        return actionErr('VALIDATION_ERROR', 'Tin đăng cần sửa không tồn tại.');
      }
      if (existing.sellerId !== seller.id) {
        return actionErr(
          'FORBIDDEN',
          'Bạn không có quyền chỉnh sửa tin đăng của người khác.'
        );
      }
      if (
        existing.status !== 'ACTIVE' &&
        existing.status !== 'PAUSED_EXPIRED'
      ) {
        return actionErr(
          'CONFLICT',
          existing.status === 'RESERVED'
            ? 'Tin đăng đang giữ chỗ cho lịch hẹn nên tạm khóa chỉnh sửa.'
            : 'Chỉ có thể chỉnh sửa tin đang mở bán (ACTIVE) hoặc tạm dừng hết hạn (PAUSED_EXPIRED).'
        );
      }

      if (
        effectiveLane === 'NEW_DORM_ESSENTIALS' &&
        existing.listingLane !== 'NEW_DORM_ESSENTIALS'
      ) {
        const laneCounts = await tx
          .select({
            cnt: sql<number>`count(*)::int`,
          })
          .from(listings)
          .where(
            and(
              eq(listings.sellerId, seller.id),
              eq(listings.listingLane, 'NEW_DORM_ESSENTIALS'),
              inArray(listings.status, ['ACTIVE', 'RESERVED', 'PENDING_REVIEW']),
              isNull(listings.deletedAt),
              ne(listings.id, existing.id)
            )
          );
        if (
          Number(laneCounts[0]?.cnt ?? 0) >=
          quotaPolicy.maxActiveNewEssentialsListings
        ) {
          return actionErr(
            'RATE_LIMITED',
            `Mỗi tài khoản cá nhân chỉ được mở tối đa ${quotaPolicy.maxActiveNewEssentialsListings} tin ở làn "Tiện Ích Trọ Mới".`
          );
        }
      }

      // Phân tách ảnh cũ giữ nguyên (bao gồm ảnh seed/demo) và ảnh media_assets mới tải lên
      const existingByRef = new Map<string, ListingImageItem>();
      for (const oldImg of existing.images) {
        if (oldImg.assetId) existingByRef.set(oldImg.assetId, oldImg);
        if (oldImg.storageKey) existingByRef.set(oldImg.storageKey, oldImg);
        if (oldImg.fileId) existingByRef.set(oldImg.fileId, oldImg);
      }

      const refsToVerify: MediaAssetReference[] = [];
      const keptRefSet = new Set<string>();
      for (const img of input.images) {
        if (img.assetId) keptRefSet.add(img.assetId);
        if (img.storageKey) keptRefSet.add(img.storageKey);
        if (img.fileId) keptRefSet.add(img.fileId);

        const isLegacyStaticKept =
          !img.assetId &&
          !img.storageKey &&
          Boolean(img.fileId && existingByRef.has(img.fileId));
        if (!isLegacyStaticKept) {
          const norm = normalizeMediaReference(img);
          if (!norm) {
            return actionErr(
              'FORBIDDEN',
              'Ảnh đính kèm thiếu mã định danh hợp lệ.'
            );
          }
          refsToVerify.push(norm);
        }
      }

      const verifiedMap = new Map<
        string,
        {
          id: string;
          storageKey: string;
          publicUrl: string | null;
          width: number | null;
          height: number | null;
        }
      >();

      if (refsToVerify.length > 0) {
        const attachRes = await verifyAndAttachMediaAssetsInTx(tx, {
          actorUserId: seller.id,
          entityType: 'LISTING',
          entityId: existing.id,
          refs: refsToVerify,
        });
        if (!attachRes.ok) {
          return attachRes;
        }
        for (const asset of attachRes.data.assets) {
          verifiedMap.set(asset.id, asset);
          verifiedMap.set(asset.storageKey, asset);
        }
      }

      const nextImages: ListingImageItem[] = input.images.map((reqImg) => {
        const matchedAsset =
          (reqImg.assetId ? verifiedMap.get(reqImg.assetId) : undefined) ??
          (reqImg.storageKey ? verifiedMap.get(reqImg.storageKey) : undefined);

        if (matchedAsset) {
          const resolvedUrl =
            matchedAsset.publicUrl &&
            isAllowedListingImageUrl(matchedAsset.publicUrl)
              ? matchedAsset.publicUrl
              : reqImg.url && isAllowedListingImageUrl(reqImg.url)
                ? reqImg.url
                : `https://ik.imagekit.io/campass/${matchedAsset.storageKey}`;
          return {
            url: resolvedUrl,
            fileId: matchedAsset.id,
            assetId: matchedAsset.id,
            storageKey: matchedAsset.storageKey,
            width: matchedAsset.width ?? reqImg.width ?? 1200,
            height: matchedAsset.height ?? reqImg.height ?? 900,
          };
        }

        const preserved =
          (reqImg.fileId ? existingByRef.get(reqImg.fileId) : undefined)!;
        return preserved;
      });

      // Đánh dấu PENDING_DELETE cho các media_assets cũ đã bị người bán gỡ khỏi tin
      const removedMediaRefs: string[] = [];
      for (const oldImg of existing.images) {
        const stillKept =
          (oldImg.assetId && keptRefSet.has(oldImg.assetId)) ||
          (oldImg.storageKey && keptRefSet.has(oldImg.storageKey)) ||
          (oldImg.fileId && keptRefSet.has(oldImg.fileId));
        if (!stillKept) {
          if (oldImg.assetId) removedMediaRefs.push(oldImg.assetId);
          else if (oldImg.storageKey) removedMediaRefs.push(oldImg.storageKey);
        }
      }
      if (removedMediaRefs.length > 0) {
        const markRes = await markMediaAssetsPendingDeleteForUser(
          seller.id,
          removedMediaRefs,
          tx,
          now
        );
        if (!markRes.ok) {
          return markRes;
        }
      }

      const oldPrice = existing.priceVnd;
      const priceDroppedPercent =
        oldPrice > 0 &&
        effectivePriceVnd > 0 &&
        effectivePriceVnd < oldPrice
          ? Math.round(((oldPrice - effectivePriceVnd) / oldPrice) * 100)
          : 0;

      await tx
        .update(listings)
        .set({
          categoryId: category.id,
          bundleId: input.bundleId ?? null,
          title: input.title,
          searchText,
          description: sanitizedDescription,
          priceVnd: effectivePriceVnd,
          originalPriceVnd: input.originalPriceVnd ?? null,
          autoAcceptFloorPriceVnd:
            input.isGiveaway || effectivePriceVnd < 20_000
              ? null
              : (input.autoAcceptFloorPriceVnd ?? null),
          isGiveaway: input.isGiveaway || effectivePriceVnd === 0,
          flashDropStartsAt: flashDropParsed.value,
          isNegotiable: input.isGiveaway ? false : input.isNegotiable,
          listingLane: effectiveLane,
          condition: input.condition,
          academicMeta,
          universityCode: normalizedUniversityCode,
          courseCode: normalizedCourseCode,
          academicTerm: normalizedAcademicTerm,
          hanoiDistrict: input.hanoiDistrict,
          landmarkId: landmark.id,
          preferredMetroStationId: input.preferredMetroStationId ?? null,
          meetupNote: sanitizedMeetupNote || null,
          images: nextImages,
          status: nextStatus,
          updatedAt: now,
        })
        .where(eq(listings.id, existing.id));

      // Khi hạ giá >= 10%, kích hoạt lại khớp Wishlist theo mức giá mới hấp dẫn hơn
      if (nextStatus === 'ACTIVE' && priceDroppedPercent >= 10) {
        await enqueueOutboxEvent(tx, {
          topic: OUTBOX_TOPICS.LISTING_PUBLISHED_MATCH_WISHLIST,
          aggregateId: existing.id,
          idempotencyKey: `listing-price-drop-wishlist:${existing.id}:${effectivePriceVnd}`,
          payload: {
            listingId: existing.id,
            slug: existing.slug,
            sellerId: seller.id,
            title: input.title,
            searchText,
            priceVnd: effectivePriceVnd,
            isGiveaway: false,
            hanoiDistrict: input.hanoiDistrict,
          },
        });
      }

      if (existing.bundleId || input.bundleId) {
        const affectedBundleIds = Array.from(
          new Set(
            [existing.bundleId, input.bundleId].filter((b): b is string =>
              Boolean(b)
            )
          )
        );
        if (affectedBundleIds.length > 0) {
          await tx
            .update(listingBundles)
            .set({ updatedAt: now })
            .where(inArray(listingBundles.id, affectedBundleIds));
        }
      }

      return actionOk({
        listingId: existing.id,
        slug: existing.slug,
        status: nextStatus,
        priceDroppedPercent,
      });
    }
  );

  if (!txOutcome.ok) {
    return txOutcome;
  }

  recordTelemetryEvent('listing.updated', {
    district: input.hanoiDistrict,
    priceDroppedPercent: txOutcome.data.priceDroppedPercent,
    status: txOutcome.data.status,
  });
  invalidateListingCaches(txOutcome.data.slug);

  return txOutcome;
}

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

// =============================================================================
// STAGE 12: PRIVACY-SAFE ANONYMOUS PASS-CHAIN ("1-CHẠM PASS TIẾP", Q4)
// Kế thừa thông số học thuật/danh mục & tăng pass_generation ("Đời chủ thứ N"),
// ẩn danh tuyệt đối 100% danh tính và tài nguyên ảnh cá nhân của các đời chủ trước!
// =============================================================================

export const repassCompletedItemSchema = z.object({
  appointmentId: z.string().uuid('Mã lịch hẹn bàn giao không hợp lệ.'),
  newPriceVnd: z
    .number()
    .int()
    .min(0, 'Giá pass tiếp không được âm.')
    .max(50_000_000, 'Giá tối đa 50.000.000đ.')
    .optional(),
  condition: z
    .enum(['LIKE_NEW', 'GOOD', 'FAIR', 'WELL_USED'])
    .optional(),
  meetupLandmarkId: z.number().int().positive().optional(),
  meetupNote: z.string().trim().max(240).optional().default(''),
});

export type RepassCompletedItemInput = z.input<
  typeof repassCompletedItemSchema
>;

export async function repassCompletedItemForBuyer(
  actorUserId: string,
  rawInput: RepassCompletedItemInput,
  database: AppDatabase = db,
  now: Date = new Date()
): Promise<
  ActionResult<{
    listingId: string;
    slug: string;
    passGeneration: number;
  }>
> {
  const parsed = repassCompletedItemSchema.safeParse(rawInput);
  if (!parsed.success) {
    return actionErr(
      'VALIDATION_ERROR',
      parsed.error.issues[0]?.message ?? 'Yêu cầu Pass Tiếp không hợp lệ.'
    );
  }
  const input = parsed.data;

  if (database === db) {
    await ensureDatabaseReady();
  }

  let createdSlug: string | null = null;

  const txRes = await database.transaction(async (tx) => {
    const apptRows = await tx
      .select()
      .from(meetupAppointments)
      .where(eq(meetupAppointments.id, input.appointmentId))
      .for('update');
    const appt = apptRows[0];
    if (!appt) {
      return actionErr('VALIDATION_ERROR', 'Lịch hẹn gốc không tồn tại.');
    }
    if (appt.buyerId !== actorUserId) {
      return actionErr(
        'FORBIDDEN',
        'Chỉ người mua đã nhận bàn giao món đồ mới có quyền bấm 1-Chạm Pass Tiếp.'
      );
    }
    if (appt.status !== 'COMPLETED_PASSED') {
      return actionErr(
        'CONFLICT',
        'Chỉ có thể Pass Tiếp sau khi lịch hẹn đã hoàn tất bàn giao (COMPLETED_PASSED).'
      );
    }

    const existingRepass = await tx
      .select({ id: listings.id })
      .from(listings)
      .where(
        and(
          eq(listings.sourcePassedAppointmentId, appt.id),
          isNull(listings.deletedAt),
          ne(listings.status, 'REMOVED')
        )
      )
      .limit(1);
    if (existingRepass.length > 0) {
      return actionErr(
        'CONFLICT',
        'Bạn đã khởi tạo tin Pass Tiếp cho món đồ từ lịch hẹn này rồi.'
      );
    }

    const [sourceListingRows, buyerRows] = await Promise.all([
      tx
        .select()
        .from(listings)
        .where(eq(listings.id, appt.listingId))
        .limit(1),
      tx
        .select()
        .from(users)
        .where(and(eq(users.id, actorUserId), isNull(users.deletedAt)))
        .limit(1),
    ]);

    const sourceListing = sourceListingRows[0];
    const actor = buyerRows[0];
    if (!sourceListing || !actor || actor.isBanned) {
      return actionErr(
        'FORBIDDEN',
        'Không thể khởi tạo tin Pass Tiếp cho tài khoản hoặc tin đăng này.'
      );
    }

    const targetLandmarkId =
      input.meetupLandmarkId ??
      actor.primaryLandmarkId ??
      appt.meetupLandmarkId;
    const [catRows, lmRows] = await Promise.all([
      tx
        .select()
        .from(categories)
        .where(eq(categories.id, sourceListing.categoryId))
        .limit(1),
      tx
        .select()
        .from(hanoiLandmarks)
        .where(eq(hanoiLandmarks.id, targetLandmarkId))
        .limit(1),
    ]);
    const category = catRows[0];
    const landmark = lmRows[0];
    if (!category || !landmark) {
      return actionErr(
        'VALIDATION_ERROR',
        'Danh mục hoặc điểm hẹn an toàn không tồn tại.'
      );
    }

    const suggestedPrice =
      input.newPriceVnd !== undefined
        ? input.newPriceVnd
        : sourceListing.isGiveaway
          ? 0
          : Math.max(
              0,
              Math.round((sourceListing.priceVnd * 0.85) / 1000) * 1000
            );
    const isGiveaway = suggestedPrice === 0;

    const ageCheck = checkMinorListingCompliance({
      sellerDateOfBirth: actor.dateOfBirth,
      priceVnd: suggestedPrice,
      categoryRequiresAdult18Plus: category.requiresAdult18Plus,
      now,
    });
    if (!ageCheck.allowed) {
      return actionErr('AGE_RESTRICTED', ageCheck.message);
    }
    if (ageCheck.tier === 'MINOR_16_17' && !landmark.isMinorSafeSpot) {
      return actionErr(
        'AGE_RESTRICTED',
        'Thành viên 16–17 tuổi cần chọn Điểm hẹn công cộng an toàn có bảo vệ.'
      );
    }

    const nextGeneration = Math.max(2, (sourceListing.passGeneration ?? 1) + 1);
    const cleanTitle = sourceListing.title.replace(/^\[TẶNG 0Đ\]\s*/i, '').trim();
    const newId = crypto.randomUUID();
    const newSlug = slugifyVietnamese(
      cleanTitle,
      crypto.randomBytes(3).toString('hex')
    );

    const safeInitialImages: ListingImageItem[] =
      sourceListing.images.every(
        (img) => img.url.startsWith('/seed-items/') && !img.assetId
      ) && sourceListing.images.length > 0
        ? sourceListing.images
        : [
            {
              url: category.isAcademic
                ? '/seed-items/book-calc.svg'
                : '/seed-items/desk-lamp.svg',
              fileId: `repass_gen${nextGeneration}_placeholder`,
              width: 800,
              height: 600,
            },
          ];

    const anonymousDesc = `${cleanTitle} — Món đồ tuần hoàn đời chủ thứ ${nextGeneration} trên CamPass. Bạn có thể xem trực tiếp tại ${landmark.shortName} (${HANOI_DISTRICT_LABELS[landmark.district]}).`;

    const searchText = buildNormalizedListingSearchText({
      title: cleanTitle,
      courseCode: sourceListing.courseCode,
      schoolName: sourceListing.universityCode ?? '',
      landmarkName: landmark.name,
      landmarkShortName: landmark.shortName,
      districtLabel: HANOI_DISTRICT_LABELS[landmark.district],
      categoryName: category.name,
      description: anonymousDesc,
    });

    await tx.insert(listings).values({
      id: newId,
      sellerId: actor.id,
      categoryId: category.id,
      title: cleanTitle,
      searchText,
      slug: newSlug,
      description: anonymousDesc,
      priceVnd: suggestedPrice,
      originalPriceVnd:
        sourceListing.originalPriceVnd ??
        (sourceListing.priceVnd > 0 ? sourceListing.priceVnd : null),
      isGiveaway,
      isNegotiable: !isGiveaway,
      listingLane: 'COMMUNITY_PASS',
      passGeneration: nextGeneration,
      sourcePassedAppointmentId: appt.id,
      condition: input.condition ?? sourceListing.condition,
      hanoiDistrict: landmark.district,
      landmarkId: landmark.id,
      academicMeta: sourceListing.academicMeta,
      courseCode: sourceListing.courseCode,
      universityCode: sourceListing.universityCode,
      academicTerm: sourceListing.academicTerm,
      meetupNote: input.meetupNote || null,
      images: safeInitialImages,
      status: 'ACTIVE',
      createdAt: now,
      updatedAt: now,
    });

    await enqueueOutboxEvent(tx, {
      topic: OUTBOX_TOPICS.LISTING_PUBLISHED_MATCH_WISHLIST,
      aggregateId: newId,
      idempotencyKey: `listing-published-wishlist:${newId}`,
      payload: {
        listingId: newId,
        slug: newSlug,
        sellerId: actor.id,
        title: cleanTitle,
        searchText,
        priceVnd: suggestedPrice,
        isGiveaway,
        hanoiDistrict: landmark.district,
      },
    });

    createdSlug = newSlug;
    return actionOk({
      listingId: newId,
      slug: newSlug,
      passGeneration: nextGeneration,
    });
  });

  if (txRes.ok && createdSlug) {
    recordTelemetryEvent('listing.repassed', {
      passGeneration: txRes.data.passGeneration,
    });
    invalidateListingCaches(createdSlug);
  }

  return txRes;
}
