'use server';

import crypto from 'node:crypto';
import { and, eq, isNull, lte, or, gte, sql } from 'drizzle-orm';
import { z } from 'zod';
import { ensureDatabaseReady } from '@/db/ensure-ready';
import { db, type AppDatabase } from '@/db';
import {
  categories,
  hanoiLandmarks,
  listings,
  reports,
  users,
} from '@/db/schema';
import { checkMinorListingCompliance } from '@/lib/age-guard';
import { getCurrentUserProfile } from '@/lib/auth/session';
import { invalidateListingCaches } from '@/lib/cache';
import {
  HANOI_DISTRICTS,
  HANOI_DISTRICT_LABELS,
} from '@/lib/constants/hanoi';
import { moderateListingContent } from '@/lib/moderation';
import { consumeRateLimit } from '@/lib/rate-limit';
import { buildNormalizedListingSearchText } from '@/lib/search/normalize-vi';
import { captureServerException, recordTelemetryEvent } from '@/lib/telemetry';
import { slugifyVietnamese } from '@/lib/utils';
import { deleteImageKitFiles } from '@/services/imagekit.service';
import { actionErr, actionOk, type ActionResult } from '@/types/actions';

const imageItemSchema = z.object({
  url: z.string().min(1),
  fileId: z.string().min(1),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
});

const createListingSchema = z.object({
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
  originalPriceVnd: z.number().int().positive().max(100_000_000).nullable().optional(),
  condition: z.enum(['LIKE_NEW', 'GOOD', 'FAIR', 'WELL_USED']),
  hanoiDistrict: z.enum(HANOI_DISTRICTS),
  landmarkId: z.number().int().positive(),
  preferredMetroStationId: z.number().int().positive().nullable().optional(),
  meetupNote: z.string().trim().max(240).optional().default(''),
  courseCode: z.string().trim().max(20).optional().default(''),
  universityShortName: z.string().trim().max(60).optional().default(''),
  examTag: z
    .enum(['', 'THPTQG', 'HSA', 'TSA', 'IELTS', 'TOEIC', 'OTHER'])
    .optional()
    .default(''),
  images: z.array(imageItemSchema).max(5).default([]),
  bundleId: z.string().uuid().nullable().optional(),
});

export type CreateListingInput = z.infer<typeof createListingSchema>;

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
      await deleteImageKitFiles(input.images.map((i) => i.fileId));
    }
    return actionErr(
      'VALIDATION_ERROR',
      modResult.reason ?? 'Tin đăng chứa mặt hàng nằm trong danh mục cấm.'
    );
  }

  const initialStatus: 'ACTIVE' | 'PENDING_REVIEW' =
    modResult.verdict === 'FLAG_FOR_REVIEW' ? 'PENDING_REVIEW' : 'ACTIVE';

  const academicMeta =
    input.courseCode || input.universityShortName || input.examTag
      ? {
          courseCode: input.courseCode ? input.courseCode.toUpperCase() : undefined,
          universityShortName: input.universityShortName || undefined,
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
    courseCode: academicMeta?.courseCode,
    schoolName: academicMeta?.universityShortName,
    landmarkName: landmark.name,
    landmarkShortName: landmark.shortName,
    districtLabel: HANOI_DISTRICT_LABELS[input.hanoiDistrict],
    categoryName: category.name,
    examTag: academicMeta?.examTag,
    description: input.description,
  });

  const shortSuffix = crypto.randomBytes(3).toString('hex');
  const slug = slugifyVietnamese(input.title, shortSuffix);

  const inserted = await database
    .insert(listings)
    .values({
      sellerId: seller.id,
      categoryId: category.id,
      bundleId: input.bundleId ?? null,
      title: input.title,
      searchText,
      slug,
      description: input.description,
      priceVnd: effectivePriceVnd,
      originalPriceVnd: input.originalPriceVnd ?? null,
      isGiveaway: input.isGiveaway || effectivePriceVnd === 0,
      isNegotiable: input.isGiveaway ? false : input.isNegotiable,
      condition: input.condition,
      academicMeta,
      hanoiDistrict: input.hanoiDistrict,
      landmarkId: landmark.id,
      preferredMetroStationId: input.preferredMetroStationId ?? null,
      meetupNote: input.meetupNote || null,
      images: input.images,
      status: initialStatus,
    })
    .returning({ id: listings.id, slug: listings.slug });

  const row = inserted[0]!;
  recordTelemetryEvent('listing.created', {
    district: input.hanoiDistrict,
    isGiveaway: input.isGiveaway,
    status: initialStatus,
  });

  // Kích hoạt khớp Wishlist thông minh ở Phase 7/9 nếu bảng listing_wishlists đã sẵn sàng
  if (initialStatus === 'ACTIVE') {
    try {
      const { notifyMatchingWishlistsForNewListing } = await import(
        '@/services/wishlist.service'
      );
      await notifyMatchingWishlistsForNewListing(
        {
          listingId: row.id,
          slug: row.slug,
          sellerId: seller.id,
          title: input.title,
          searchText,
          priceVnd: effectivePriceVnd,
          isGiveaway: input.isGiveaway || effectivePriceVnd === 0,
          hanoiDistrict: input.hanoiDistrict,
        },
        database
      );
    } catch {
      // Bỏ qua nếu module wishlist chưa kích hoạt hoặc đang ở Phase 5
    }
  }

  invalidateListingCaches(row.slug);

  return actionOk({
    listingId: row.id,
    slug: row.slug,
    status: initialStatus,
  });
}

export async function createListingAction(
  rawInput: CreateListingInput
): Promise<
  ActionResult<{
    listingId: string;
    slug: string;
    status: 'ACTIVE' | 'PENDING_REVIEW';
  }>
> {
  try {
    const profile = await getCurrentUserProfile();
    if (!profile) {
      return actionErr('UNAUTHORIZED', 'Vui lòng đăng nhập để đăng tin pass đồ.');
    }

    const rl = await consumeRateLimit({
      key: `create_listing:${profile.id}`,
      limit: 15,
      windowSeconds: 3600,
    });
    if (!rl.allowed) {
      return actionErr(
        'RATE_LIMITED',
        'Bạn đã đăng tối đa 15 tin trong 1 giờ qua. Vui lòng thử lại sau.'
      );
    }

    await ensureDatabaseReady();
    return await createListingForUser(
      { id: profile.id, dateOfBirth: profile.dateOfBirth },
      rawInput,
      db
    );
  } catch (error) {
    captureServerException(error, { action: 'createListingAction' });
    return actionErr('INTERNAL_ERROR', 'Không thể lưu tin đăng lúc này.');
  }
}

export async function deleteMyListingForUser(
  userId: string,
  listingId: string,
  database: AppDatabase = db
): Promise<ActionResult<{ deleted: true; removedImages: number }>> {
  const rows = await database
    .select()
    .from(listings)
    .where(and(eq(listings.id, listingId), isNull(listings.deletedAt)))
    .limit(1);

  const item = rows[0];
  if (!item) {
    return actionErr('VALIDATION_ERROR', 'Tin đăng không tồn tại hoặc đã xóa.');
  }

  // Chống IDOR: Bắt buộc kiểm tra quyền sở hữu seller_id = userId
  if (item.sellerId !== userId) {
    return actionErr('FORBIDDEN', 'Bạn không có quyền xóa tin đăng của người khác.');
  }

  const fileIds = item.images.map((img) => img.fileId).filter(Boolean);
  const now = new Date();

  await database
    .update(listings)
    .set({
      status: 'REMOVED',
      images: [],
      deletedAt: now,
      updatedAt: now,
    })
    .where(and(eq(listings.id, listingId), eq(listings.sellerId, userId)));

  const cleanup = await deleteImageKitFiles(fileIds);
  invalidateListingCaches(item.slug);

  return actionOk({
    deleted: true,
    removedImages: cleanup.deletedCount,
  });
}

export async function deleteMyListingAction(
  listingId: string
): Promise<ActionResult<{ deleted: true; removedImages: number }>> {
  try {
    const profile = await getCurrentUserProfile();
    if (!profile) {
      return actionErr('UNAUTHORIZED', 'Vui lòng đăng nhập để quản lý tin đăng.');
    }

    await ensureDatabaseReady();
    return await deleteMyListingForUser(profile.id, listingId, db);
  } catch (error) {
    captureServerException(error, { action: 'deleteMyListingAction' });
    return actionErr('INTERNAL_ERROR', 'Không thể xóa tin đăng lúc này.');
  }
}

const reportListingSchema = z.object({
  listingId: z.string().uuid(),
  reason: z.enum([
    'PROHIBITED_ITEM',
    'SCAM_SUSPECTED',
    'SPAM_DUPLICATE',
    'INAPPROPRIATE_CONTENT',
    'OFF_PLATFORM_DEPOSIT_SCAM',
  ]),
  detail: z.string().trim().min(5, 'Vui lòng mô tả ngắn gọn lý do báo cáo').max(500),
});

/**
 * Báo cáo tin vi phạm & Cơ chế tự ẩn bài chống Weaponized Reporting:
 * Chỉ tự động ẩn bài (HIDDEN_REPORTED) khi nhận >= 3 báo cáo từ các tài khoản KHÁC NHAU có tuổi đời >= 3 ngày!
 */
export async function submitListingReportForUser(
  reporterId: string,
  rawInput: z.infer<typeof reportListingSchema>,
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

  const targetRows = await database
    .select({
      id: listings.id,
      sellerId: listings.sellerId,
      slug: listings.slug,
      status: listings.status,
    })
    .from(listings)
    .where(and(eq(listings.id, parsed.data.listingId), isNull(listings.deletedAt)))
    .limit(1);

  const target = targetRows[0];
  if (!target) {
    return actionErr('VALIDATION_ERROR', 'Tin đăng không tồn tại.');
  }

  if (target.sellerId === reporterId) {
    return actionErr('FORBIDDEN', 'Bạn không thể tự báo cáo tin đăng của chính mình.');
  }

  const dup = await database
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
    return actionErr('CONFLICT', 'Bạn đã gửi báo cáo cho tin đăng này trước đó.');
  }

  await database.insert(reports).values({
    listingId: target.id,
    reporterId,
    reason: parsed.data.reason,
    detail: parsed.data.detail,
    status: 'OPEN',
  });

  // Đếm số lượng tài khoản uy tín (tuổi >= 3 ngày VÀ đã xác thực .edu.vn HOẶC đã có >= 1 lần pass thật)
  // để chặn đứng tấn công nuôi 3 nick Google 72 giờ đồng loạt dìm bài (Anti-Brigading v4.1)
  const threeDaysAgo = new Date(referenceNow.getTime() - 3 * 24 * 60 * 60 * 1000);

  const trustedCountRows = await database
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

  if (trustedReportersCount >= 3 && target.status === 'ACTIVE') {
    await database
      .update(listings)
      .set({
        status: 'HIDDEN_REPORTED',
        updatedAt: new Date(),
      })
      .where(eq(listings.id, target.id));

    autoHidden = true;
    recordTelemetryEvent('listing.auto_hidden', {
      trustedReportersCount,
    });
    invalidateListingCaches(target.slug);
  }

  recordTelemetryEvent('listing.reported', { reason: parsed.data.reason });
  return actionOk({ reported: true, autoHidden });
}

export async function reportListingAction(
  rawInput: z.infer<typeof reportListingSchema>
): Promise<ActionResult<{ reported: true; autoHidden: boolean }>> {
  try {
    const profile = await getCurrentUserProfile();
    if (!profile) {
      return actionErr('UNAUTHORIZED', 'Vui lòng đăng nhập để gửi báo cáo cộng đồng.');
    }

    await ensureDatabaseReady();
    return await submitListingReportForUser(profile.id, rawInput, db);
  } catch (error) {
    captureServerException(error, { action: 'reportListingAction' });
    return actionErr('INTERNAL_ERROR', 'Không thể gửi báo cáo lúc này.');
  }
}
