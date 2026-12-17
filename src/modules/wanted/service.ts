import 'server-only';

import {
  and,
  desc,
  eq,
  gt,
  inArray,
  isNull,
  lte,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
import { z } from 'zod';
import { db, type AppDatabase } from '@/db';
import { ensureDatabaseReady } from '@/db/ensure-ready';
import {
  categories,
  hanoiLandmarks,
  listings,
  users,
  wantedPitches,
  wantedRequests,
  type WantedPitchStatus,
  type WantedRequestStatus,
} from '@/db/schema';
import {
  evaluateDynamicAgeTier,
  MINOR_16_17_MAX_PRICE_VND,
} from '@/lib/age-guard';
import {
  normalizeCourseCode,
  normalizeUniversityCode,
} from '@/lib/constants/academics';
import {
  CAMPASS_CATEGORIES,
  VALID_CATEGORY_SLUGS,
} from '@/lib/constants/categories';
import { HANOI_DISTRICTS, type HanoiDistrict } from '@/lib/constants/hanoi';
import { formatLandmarkCardShortName } from '@/lib/constants/locations';
import { hmacSha256Hex, timingSafeEqualStrings } from '@/lib/crypto';
import {
  optionalIdempotencyKeySchema,
  runWithTransactionalIdempotency,
} from '@/lib/idempotency';
import { moderateListingContent } from '@/lib/moderation';
import {
  escapeSqlLikeToken,
  stripVietnameseAccents,
} from '@/lib/search/normalize-vi';
import { enqueueOutboxEvent, OUTBOX_TOPICS } from '@/lib/outbox';
import { expandHanoiSearchQuery } from '@/modules/search';
import { actionErr, actionOk, type ActionResult } from '@/types/actions';

export const MAX_OPEN_WANTED_REQUESTS_PER_USER = 5;
export const WANTED_REQUEST_TTL_DAYS = 14;
export const WANTED_LIST_MAX_LIMIT = 24;

const WANTED_CURSOR_HMAC_CONTEXT = 'wanted_requests_keyset_v52';

const wantedKeysetCursorSchema = z.object({
  v: z.literal(1),
  createdAtIso: z.string().min(10).max(40),
  id: z.string().uuid(),
});

type WantedKeysetCursorPayload = z.infer<typeof wantedKeysetCursorSchema>;

function encodeWantedCursor(payload: WantedKeysetCursorPayload): string {
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString(
    'base64url'
  );
  const sig = hmacSha256Hex(encoded, WANTED_CURSOR_HMAC_CONTEXT).slice(0, 32);
  return `${encoded}.${sig}`;
}

function decodeWantedCursor(
  rawCursor: string | undefined
): WantedKeysetCursorPayload | null {
  if (!rawCursor) return null;
  const parts = rawCursor.trim().split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!encoded || !sig || sig.length !== 32) return null;

  const expectedSig = hmacSha256Hex(encoded, WANTED_CURSOR_HMAC_CONTEXT).slice(
    0,
    32
  );
  if (!timingSafeEqualStrings(sig, expectedSig)) return null;

  try {
    const rawJson: unknown = JSON.parse(
      Buffer.from(encoded, 'base64url').toString('utf8')
    );
    const parsed = wantedKeysetCursorSchema.safeParse(rawJson);
    if (!parsed.success) return null;
    if (Number.isNaN(new Date(parsed.data.createdAtIso).getTime())) return null;
    return parsed.data;
  } catch {
    return null;
  }
}

export const createWantedRequestSchema = z.object({
  title: z
    .string()
    .trim()
    .min(5, 'Tiêu đề cần tìm tối thiểu 5 ký tự')
    .max(100, 'Tiêu đề cần tìm tối đa 100 ký tự'),
  categorySlug: z
    .enum(VALID_CATEGORY_SLUGS)
    .optional()
    .nullable()
    .or(z.literal(''))
    .transform((v) => (v ? v : null)),
  universityCode: z
    .string()
    .trim()
    .max(24)
    .optional()
    .nullable()
    .transform((v) => (v && v.length > 0 ? v : null)),
  courseCode: z
    .string()
    .trim()
    .max(32)
    .optional()
    .nullable()
    .transform((v) => (v && v.length > 0 ? v : null)),
  hanoiDistrict: z.enum(HANOI_DISTRICTS),
  landmarkId: z.number().int().positive().optional().nullable(),
  maxBudgetVnd: z
    .number()
    .int('Ngân sách tối đa phải là số nguyên VNĐ')
    .min(0, 'Ngân sách tối đa không được âm')
    .max(50_000_000, 'Ngân sách tối đa không vượt quá 50.000.000đ'),
  note: z
    .string()
    .trim()
    .max(280, 'Ghi chú tối đa 280 ký tự')
    .optional()
    .nullable()
    .transform((v) => (v && v.length > 0 ? v : null)),
  idempotencyKey: optionalIdempotencyKeySchema,
});

export type CreateWantedRequestInput = z.input<
  typeof createWantedRequestSchema
>;

export interface CreatedWantedRequestDto {
  id: string;
  title: string;
  normalizedQuery: string;
  categorySlug: string | null;
  universityCode: string | null;
  courseCode: string | null;
  hanoiDistrict: HanoiDistrict;
  landmarkId: number | null;
  maxBudgetVnd: number;
  note: string | null;
  status: 'OPEN';
  expiresAt: Date;
  createdAt: Date;
}

export const pitchListingToWantedSchema = z.object({
  wantedRequestId: z.string().uuid('Mã tin cần tìm không hợp lệ.'),
  listingId: z.string().uuid('Mã tin đăng không hợp lệ.'),
  message: z
    .string()
    .trim()
    .max(200, 'Lời nhắn tối đa 200 ký tự')
    .optional()
    .nullable()
    .transform((v) => (v && v.length > 0 ? v : null)),
});

export type PitchListingToWantedInput = z.input<
  typeof pitchListingToWantedSchema
>;

export interface CreatedWantedPitchDto {
  pitchId: string;
  wantedRequestId: string;
  listingId: string;
  message: string | null;
  status: WantedPitchStatus;
  createdAt: Date;
}

export const closeWantedRequestSchema = z.object({
  wantedRequestId: z.string().uuid('Mã tin cần tìm không hợp lệ.'),
  nextStatus: z.enum(['FULFILLED', 'CLOSED']),
});

export type CloseWantedRequestInput = z.input<typeof closeWantedRequestSchema>;

export interface ClosedWantedRequestDto {
  id: string;
  status: 'FULFILLED' | 'CLOSED';
}

export const respondWantedPitchSchema = z.object({
  pitchId: z.string().uuid('Mã lời chào món không hợp lệ.'),
  decision: z.enum(['ACCEPT', 'DECLINE']),
  markRequestFulfilled: z.boolean().optional().default(false),
});

export type RespondWantedPitchInput = z.input<typeof respondWantedPitchSchema>;

export interface RespondedWantedPitchDto {
  pitchId: string;
  wantedRequestId: string;
  status: 'ACCEPTED' | 'DECLINED';
  listingId: string;
  listingSlug: string;
  requestStatus: WantedRequestStatus;
}

export interface ListOpenWantedRequestsFilter {
  district?: HanoiDistrict;
  universityCode?: string;
  categorySlug?: string;
  query?: string;
  cursor?: string;
  limit?: number;
  viewerUserId?: string;
}

export interface WantedRequestCardDto {
  id: string;
  buyerId: string;
  buyerUsername: string;
  buyerFullName: string;
  buyerIsEduVerified: boolean;
  buyerMannerTempCelsius: number;
  title: string;
  categorySlug: string | null;
  universityCode: string | null;
  courseCode: string | null;
  hanoiDistrict: HanoiDistrict;
  landmarkId: number | null;
  landmarkShortName: string | null;
  maxBudgetVnd: number;
  note: string | null;
  status: WantedRequestStatus;
  pitchCount: number;
  viewerHasPitched: boolean;
  expiresAt: Date;
  createdAt: Date;
}

export interface ListOpenWantedRequestsResult {
  items: WantedRequestCardDto[];
  nextCursor: string | null;
}

export interface ViewerActiveListingOptionDto {
  id: string;
  slug: string;
  title: string;
  priceVnd: number;
  isGiveaway: boolean;
  courseCode: string | null;
  landmarkShortName: string;
}

export interface BuyerReceivedPitchDto {
  pitchId: string;
  wantedRequestId: string;
  listingId: string;
  listingSlug: string;
  listingTitle: string;
  listingPriceVnd: number;
  listingIsGiveaway: boolean;
  sellerUsername: string;
  sellerFullName: string;
  sellerIsEduVerified: boolean;
  sellerMannerTempCelsius: number;
  message: string | null;
  createdAt: Date;
}

function isPgUniqueViolation(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const record = error as { code?: unknown; cause?: { code?: unknown } };
  return record.code === '23505' || record.cause?.code === '23505';
}

function buildNormalizedWantedQuery(params: {
  title: string;
  note: string | null;
  courseCode: string | null;
  universityCode: string | null;
}): string {
  const joined = [
    params.title,
    params.courseCode,
    params.universityCode,
    params.note,
  ]
    .filter((s): s is string => Boolean(s && s.trim().length > 0))
    .join(' ');

  const rawAscii = stripVietnameseAccents(joined)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  const expanded = expandHanoiSearchQuery(joined).normalized;

  return Array.from(
    new Set(`${expanded} ${rawAscii}`.split(/\s+/).filter(Boolean))
  ).join(' ');
}

/**
 * Tạo yêu cầu "Cần Mua / Săn Đồ Gấp" (`wanted_requests`):
 * - Khóa tài khoản `FOR UPDATE` để đảm bảo giới hạn tối đa 5 tin `OPEN`/user không thể vượt qua khi gửi song song.
 * - `expiresAt = referenceNow + 14 ngày`.
 */
export async function createWantedRequestForUser(
  actorUserId: string,
  rawInput: CreateWantedRequestInput,
  database: AppDatabase = db,
  referenceNow: Date = new Date()
): Promise<ActionResult<CreatedWantedRequestDto>> {
  const parsed = createWantedRequestSchema.safeParse(rawInput);
  if (!parsed.success) {
    return actionErr(
      'VALIDATION_ERROR',
      parsed.error.issues[0]?.message ?? 'Thông tin yêu cầu cần tìm chưa hợp lệ.'
    );
  }

  const input = parsed.data;

  const modResult = moderateListingContent({
    title: input.title,
    description: input.note ?? input.title,
  });
  if (modResult.verdict === 'HARD_BLOCK') {
    return actionErr(
      'VALIDATION_ERROR',
      modResult.reason ?? 'Nội dung cần tìm chứa mặt hàng nằm trong danh mục cấm.'
    );
  }

  const normalizedCourseCode = normalizeCourseCode(input.courseCode);
  const normalizedUniversityCode = normalizeUniversityCode(input.universityCode);
  const normalizedQuery = buildNormalizedWantedQuery({
    title: input.title,
    note: input.note,
    courseCode: normalizedCourseCode,
    universityCode: normalizedUniversityCode,
  });

  let selectedLandmark: { id: number; isMinorSafeSpot: boolean } | null = null;
  if (input.landmarkId) {
    const lmRows = await database
      .select({
        id: hanoiLandmarks.id,
        isMinorSafeSpot: hanoiLandmarks.isMinorSafeSpot,
      })
      .from(hanoiLandmarks)
      .where(eq(hanoiLandmarks.id, input.landmarkId))
      .limit(1);
    if (!lmRows[0]) {
      return actionErr('VALIDATION_ERROR', 'Điểm mốc hẹn gặp không tồn tại.');
    }
    selectedLandmark = lmRows[0];
  }

  let categoryRequiresAdult18Plus = false;
  if (input.categorySlug) {
    const catRows = await database
      .select({ requiresAdult18Plus: categories.requiresAdult18Plus })
      .from(categories)
      .where(eq(categories.slug, input.categorySlug))
      .limit(1);
    const staticCat = CAMPASS_CATEGORIES.find(
      (c) => c.slug === input.categorySlug
    );
    categoryRequiresAdult18Plus = Boolean(
      catRows[0]?.requiresAdult18Plus || staticCat?.requiresAdult18Plus
    );
  }

  const expiresAt = new Date(
    referenceNow.getTime() + WANTED_REQUEST_TTL_DAYS * 24 * 60 * 60 * 1000
  );

  const txResult = await runWithTransactionalIdempotency(
    database,
    {
      scope: 'wanted.create_request',
      userId: actorUserId,
      idempotencyKey: input.idempotencyKey,
      now: referenceNow,
    },
    async (tx): Promise<ActionResult<CreatedWantedRequestDto>> => {
      // Khóa dòng user để chống race condition lách giới hạn 5 tin OPEN & kiểm tra rào chắn độ tuổi động
      const userRows = await tx
        .select({
          id: users.id,
          dateOfBirth: users.dateOfBirth,
          isBanned: users.isBanned,
        })
        .from(users)
        .where(and(eq(users.id, actorUserId), isNull(users.deletedAt)))
        .limit(1)
        .for('update');

      const actorUser = userRows[0];
      if (!actorUser) {
        return actionErr('UNAUTHORIZED', 'Tài khoản không tồn tại hoặc đã bị xóa.');
      }
      if (actorUser.isBanned) {
        return actionErr('FORBIDDEN', 'Tài khoản đã bị khóa.');
      }

      const ageTier = evaluateDynamicAgeTier(
        actorUser.dateOfBirth,
        referenceNow
      );
      if (ageTier === 'UNDER_16') {
        return actionErr(
          'AGE_RESTRICTED',
          'Tài khoản dưới 16 tuổi không được phép đăng tin cần mua trên CamPass.'
        );
      }
      if (ageTier === 'MINOR_16_17') {
        if (categoryRequiresAdult18Plus) {
          return actionErr(
            'AGE_RESTRICTED',
            'Thành viên 16–17 tuổi không được đăng tìm các danh mục tài sản yêu cầu từ đủ 18 tuổi trở lên.'
          );
        }
        if (input.maxBudgetVnd > MINOR_16_17_MAX_PRICE_VND) {
          return actionErr(
            'AGE_RESTRICTED',
            'Thành viên 16–17 tuổi chỉ được đăng tin cần tìm với ngân sách tối đa 3.000.000 VNĐ.'
          );
        }
        if (selectedLandmark && !selectedLandmark.isMinorSafeSpot) {
          return actionErr(
            'AGE_RESTRICTED',
            'Thành viên 16–17 tuổi chỉ được chọn Điểm hẹn công cộng an toàn có bảo vệ.'
          );
        }
      }

      // Đánh dấu EXPIRED cho các tin cũ đã quá hạn của chính user trước khi đếm
      await tx
        .update(wantedRequests)
        .set({ status: 'EXPIRED', updatedAt: referenceNow })
        .where(
          and(
            eq(wantedRequests.buyerId, actorUserId),
            eq(wantedRequests.status, 'OPEN'),
            lte(wantedRequests.expiresAt, referenceNow)
          )
        );

      const countRows = await tx
        .select({ count: sql<number>`count(*)::int` })
        .from(wantedRequests)
        .where(
          and(
            eq(wantedRequests.buyerId, actorUserId),
            eq(wantedRequests.status, 'OPEN'),
            gt(wantedRequests.expiresAt, referenceNow)
          )
        );

      const activeOpenCount = Number(countRows[0]?.count ?? 0);
      if (activeOpenCount >= MAX_OPEN_WANTED_REQUESTS_PER_USER) {
        return actionErr(
          'CONFLICT',
          `Bạn chỉ được mở tối đa ${MAX_OPEN_WANTED_REQUESTS_PER_USER} tin cần tìm cùng lúc. Vui lòng đóng bớt tin cũ trước khi tạo thêm.`
        );
      }

      const inserted = await tx
        .insert(wantedRequests)
        .values({
          buyerId: actorUserId,
          title: input.title,
          normalizedQuery,
          categorySlug: input.categorySlug,
          universityCode: normalizedUniversityCode,
          courseCode: normalizedCourseCode,
          hanoiDistrict: input.hanoiDistrict,
          landmarkId: input.landmarkId ?? null,
          maxBudgetVnd: input.maxBudgetVnd,
          note: input.note,
          status: 'OPEN',
          expiresAt,
          createdAt: referenceNow,
          updatedAt: referenceNow,
        })
        .returning({
          id: wantedRequests.id,
          title: wantedRequests.title,
          normalizedQuery: wantedRequests.normalizedQuery,
          categorySlug: wantedRequests.categorySlug,
          universityCode: wantedRequests.universityCode,
          courseCode: wantedRequests.courseCode,
          hanoiDistrict: wantedRequests.hanoiDistrict,
          landmarkId: wantedRequests.landmarkId,
          maxBudgetVnd: wantedRequests.maxBudgetVnd,
          note: wantedRequests.note,
          expiresAt: wantedRequests.expiresAt,
          createdAt: wantedRequests.createdAt,
        });

      const created = inserted[0]!;
      return actionOk({
        id: created.id,
        title: created.title,
        normalizedQuery: created.normalizedQuery,
        categorySlug: created.categorySlug,
        universityCode: created.universityCode,
        courseCode: created.courseCode,
        hanoiDistrict: created.hanoiDistrict as HanoiDistrict,
        landmarkId: created.landmarkId,
        maxBudgetVnd: created.maxBudgetVnd,
        note: created.note,
        status: 'OPEN',
        expiresAt: created.expiresAt,
        createdAt: created.createdAt,
      });
    }
  );

  return txResult;
}

/**
 * Chào 1 tin đăng `ACTIVE` của chính mình vào yêu cầu cần tìm đang `OPEN` trong 1 chạm:
 * - Chống IDOR tuyệt đối: `listing.sellerId === actorUserId` và `listing.status === 'ACTIVE'`.
 * - Chặn tự chào vào bài của chính mình (`wanted.buyerId === actorUserId`).
 * - Chặn chào trùng (`UNIQUE (wanted_request_id, listing_id)`).
 * - Ghi sự kiện `WANTED_PITCH_RECEIVED` vào `outbox_events` ngay trong cùng Transaction.
 */
export async function pitchListingToWantedForSeller(
  actorUserId: string,
  rawInput: PitchListingToWantedInput,
  database: AppDatabase = db,
  referenceNow: Date = new Date()
): Promise<ActionResult<CreatedWantedPitchDto>> {
  const parsed = pitchListingToWantedSchema.safeParse(rawInput);
  if (!parsed.success) {
    return actionErr(
      'VALIDATION_ERROR',
      parsed.error.issues[0]?.message ?? 'Dữ liệu chào món không hợp lệ.'
    );
  }

  const input = parsed.data;

  try {
    return await database.transaction(
      async (tx): Promise<ActionResult<CreatedWantedPitchDto>> => {
        const wantedRows = await tx
          .select({
            id: wantedRequests.id,
            buyerId: wantedRequests.buyerId,
            title: wantedRequests.title,
            status: wantedRequests.status,
            expiresAt: wantedRequests.expiresAt,
          })
          .from(wantedRequests)
          .where(eq(wantedRequests.id, input.wantedRequestId))
          .limit(1)
          .for('update');

        const wanted = wantedRows[0];
        if (!wanted) {
          return actionErr('VALIDATION_ERROR', 'Tin cần tìm không tồn tại.');
        }

        if (wanted.status !== 'OPEN' || wanted.expiresAt <= referenceNow) {
          return actionErr(
            'CONFLICT',
            'Tin cần tìm này đã đóng hoặc hết hạn nhận chào món.'
          );
        }

        if (wanted.buyerId === actorUserId) {
          return actionErr(
            'FORBIDDEN',
            'Bạn không thể tự chào món vào tin cần tìm của chính mình.'
          );
        }

        const listingRows = await tx
          .select({
            id: listings.id,
            sellerId: listings.sellerId,
            slug: listings.slug,
            title: listings.title,
            priceVnd: listings.priceVnd,
            status: listings.status,
          })
          .from(listings)
          .where(and(eq(listings.id, input.listingId), isNull(listings.deletedAt)))
          .limit(1);

        const listing = listingRows[0];
        if (!listing) {
          return actionErr(
            'VALIDATION_ERROR',
            'Tin đăng dùng để chào món không tồn tại hoặc đã xóa.'
          );
        }

        // Chống IDOR tuyệt đối: không cho phép dùng listingId của người khác
        if (listing.sellerId !== actorUserId) {
          return actionErr(
            'FORBIDDEN',
            'Bạn không có quyền sử dụng tin đăng của người khác để chào món.'
          );
        }

        if (listing.status !== 'ACTIVE') {
          return actionErr(
            'CONFLICT',
            'Chỉ được chào các tin đăng đang ở trạng thái hiển thị (ACTIVE).'
          );
        }

        const dupRows = await tx
          .select({ id: wantedPitches.id })
          .from(wantedPitches)
          .where(
            and(
              eq(wantedPitches.wantedRequestId, wanted.id),
              eq(wantedPitches.listingId, listing.id)
            )
          )
          .limit(1);

        if (dupRows.length > 0) {
          return actionErr(
            'CONFLICT',
            'Bạn đã chào món đồ này cho tin cần tìm trên rồi.'
          );
        }

        const inserted = await tx
          .insert(wantedPitches)
          .values({
            wantedRequestId: wanted.id,
            sellerId: actorUserId,
            listingId: listing.id,
            message: input.message,
            status: 'SENT',
            createdAt: referenceNow,
          })
          .returning({
            id: wantedPitches.id,
            wantedRequestId: wantedPitches.wantedRequestId,
            listingId: wantedPitches.listingId,
            message: wantedPitches.message,
            status: wantedPitches.status,
            createdAt: wantedPitches.createdAt,
          });

        const pitch = inserted[0]!;

        await enqueueOutboxEvent(tx, {
          topic: OUTBOX_TOPICS.WANTED_PITCH_RECEIVED,
          aggregateId: pitch.id,
          idempotencyKey: `wanted-pitch:${wanted.id}:${listing.id}`,
          payload: {
            pitchId: pitch.id,
            wantedRequestId: wanted.id,
            wantedTitle: wanted.title,
            buyerId: wanted.buyerId,
            sellerId: actorUserId,
            listingId: listing.id,
            listingSlug: listing.slug,
            listingTitle: listing.title,
            listingPriceVnd: listing.priceVnd,
            message: pitch.message,
          },
        });

        return actionOk({
          pitchId: pitch.id,
          wantedRequestId: pitch.wantedRequestId,
          listingId: pitch.listingId,
          message: pitch.message,
          status: pitch.status,
          createdAt: pitch.createdAt,
        });
      }
    );
  } catch (error) {
    if (isPgUniqueViolation(error)) {
      return actionErr(
        'CONFLICT',
        'Bạn đã chào món đồ này cho tin cần tìm trên rồi.'
      );
    }
    throw error;
  }
}

/**
 * Đóng tin cần tìm sang `FULFILLED` hoặc `CLOSED` — chỉ chủ sở hữu `buyer_id` mới được phép.
 */
export async function closeWantedRequestForBuyer(
  actorUserId: string,
  rawInput: CloseWantedRequestInput,
  database: AppDatabase = db
): Promise<ActionResult<ClosedWantedRequestDto>> {
  const parsed = closeWantedRequestSchema.safeParse(rawInput);
  if (!parsed.success) {
    return actionErr(
      'VALIDATION_ERROR',
      parsed.error.issues[0]?.message ?? 'Yêu cầu đóng tin không hợp lệ.'
    );
  }

  const rows = await database
    .select({
      id: wantedRequests.id,
      buyerId: wantedRequests.buyerId,
      status: wantedRequests.status,
    })
    .from(wantedRequests)
    .where(eq(wantedRequests.id, parsed.data.wantedRequestId))
    .limit(1);

  const existing = rows[0];
  if (!existing) {
    return actionErr('VALIDATION_ERROR', 'Tin cần tìm không tồn tại.');
  }

  if (existing.buyerId !== actorUserId) {
    return actionErr(
      'FORBIDDEN',
      'Bạn không có quyền đóng tin cần tìm của người khác.'
    );
  }

  if (existing.status !== 'OPEN') {
    return actionErr('CONFLICT', 'Tin cần tìm này đã được đóng trước đó.');
  }

  await database
    .update(wantedRequests)
    .set({
      status: parsed.data.nextStatus,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(wantedRequests.id, existing.id),
        eq(wantedRequests.buyerId, actorUserId)
      )
    );

  return actionOk({
    id: existing.id,
    status: parsed.data.nextStatus,
  });
}

/**
 * Phản hồi lời chào món (`wanted_pitches`: `SENT -> ACCEPTED | DECLINED`) cho chủ tin cần tìm:
 * - Khóa `wanted_pitches` & `wanted_requests` chống IDOR và race condition.
 * - Khi `ACCEPT` kèm `markRequestFulfilled = true`, đóng luôn `wanted_requests -> FULFILLED`.
 */
export async function respondWantedPitchForBuyer(
  actorUserId: string,
  rawInput: RespondWantedPitchInput,
  database: AppDatabase = db,
  now: Date = new Date()
): Promise<ActionResult<RespondedWantedPitchDto>> {
  const parsed = respondWantedPitchSchema.safeParse(rawInput);
  if (!parsed.success) {
    return actionErr(
      'VALIDATION_ERROR',
      parsed.error.issues[0]?.message ?? 'Yêu cầu phản hồi lời chào không hợp lệ.'
    );
  }

  const input = parsed.data;

  return database.transaction(async (tx) => {
    const pitchRows = await tx
      .select()
      .from(wantedPitches)
      .where(eq(wantedPitches.id, input.pitchId))
      .limit(1)
      .for('update');

    const pitch = pitchRows[0];
    if (!pitch) {
      return actionErr('VALIDATION_ERROR', 'Lời chào món không tồn tại.');
    }

    const reqRows = await tx
      .select()
      .from(wantedRequests)
      .where(eq(wantedRequests.id, pitch.wantedRequestId))
      .limit(1)
      .for('update');

    const req = reqRows[0];
    if (!req) {
      return actionErr('VALIDATION_ERROR', 'Tin cần tìm gốc không tồn tại.');
    }

    if (req.buyerId !== actorUserId) {
      return actionErr(
        'FORBIDDEN',
        'Chỉ chủ tin cần tìm mới có quyền phản hồi lời chào món này.'
      );
    }

    const listingRows = await tx
      .select({ id: listings.id, slug: listings.slug })
      .from(listings)
      .where(eq(listings.id, pitch.listingId))
      .limit(1);
    const targetListing = listingRows[0];
    if (!targetListing) {
      return actionErr('VALIDATION_ERROR', 'Món đồ được chào đã bị gỡ.');
    }

    const nextPitchStatus: 'ACCEPTED' | 'DECLINED' =
      input.decision === 'ACCEPT' ? 'ACCEPTED' : 'DECLINED';

    if (pitch.status !== 'SENT' && pitch.status !== nextPitchStatus) {
      return actionErr(
        'CONFLICT',
        'Lời chào món này đã được bạn phản hồi trước đó.'
      );
    }

    await tx
      .update(wantedPitches)
      .set({ status: nextPitchStatus })
      .where(eq(wantedPitches.id, pitch.id));

    let nextRequestStatus: WantedRequestStatus = req.status;
    if (
      nextPitchStatus === 'ACCEPTED' &&
      input.markRequestFulfilled &&
      req.status === 'OPEN'
    ) {
      nextRequestStatus = 'FULFILLED';
      await tx
        .update(wantedRequests)
        .set({ status: 'FULFILLED', updatedAt: now })
        .where(eq(wantedRequests.id, req.id));
    }

    return actionOk({
      pitchId: pitch.id,
      wantedRequestId: req.id,
      status: nextPitchStatus,
      listingId: targetListing.id,
      listingSlug: targetListing.slug,
      requestStatus: nextRequestStatus,
    });
  });
}

/**
 * Danh sách công khai các tin Cần tìm đang `OPEN` với lọc Quận / Trường / Danh mục / Từ khóa,
 * đếm `pitchCount` không N+1 và phân trang Keyset `(created_at DESC, id DESC)` (`LIMIT <= 24`).
 */
export async function listOpenWantedRequests(
  filter: ListOpenWantedRequestsFilter = {},
  database: AppDatabase = db
): Promise<ListOpenWantedRequestsResult> {
  if (database === db) {
    await ensureDatabaseReady();
  }
  const pageSize = Math.min(
    Math.max(Math.trunc(filter.limit ?? 18), 1),
    WANTED_LIST_MAX_LIMIT
  );
  const now = new Date();
  const decodedCursor = decodeWantedCursor(filter.cursor);

  const conditions: SQL[] = [
    eq(wantedRequests.status, 'OPEN'),
    gt(wantedRequests.expiresAt, now),
    isNull(users.deletedAt),
    eq(users.isBanned, false),
  ];

  if (filter.district) {
    conditions.push(eq(wantedRequests.hanoiDistrict, filter.district));
  }

  if (filter.universityCode) {
    const normalizedUni = normalizeUniversityCode(filter.universityCode);
    if (normalizedUni) {
      conditions.push(eq(wantedRequests.universityCode, normalizedUni));
    }
  }

  if (filter.categorySlug) {
    conditions.push(eq(wantedRequests.categorySlug, filter.categorySlug));
  }

  if (filter.query && filter.query.trim().length > 0) {
    const expanded = expandHanoiSearchQuery(filter.query);
    for (const group of expanded.tokenGroups) {
      const matchTokens = (tokens: readonly string[]): SQL => {
        const conds = tokens.map(
          (tok) =>
            sql`${wantedRequests.normalizedQuery} ILIKE ${`%${escapeSqlLikeToken(tok)}%`}`
        );
        return conds.length === 1 ? conds[0]! : and(...conds)!;
      };
      const branches: SQL[] = [matchTokens(group.originalTokens)];
      if (group.isExpanded) {
        branches.push(matchTokens(group.expandedTokens));
      }
      if (group.courseCode) {
        branches.push(eq(wantedRequests.courseCode, group.courseCode));
      }
      conditions.push(branches.length === 1 ? branches[0]! : or(...branches)!);
    }
  }

  if (decodedCursor) {
    const cCreated = sql`${decodedCursor.createdAtIso}::timestamptz`;
    const cId = sql`${decodedCursor.id}::uuid`;
    conditions.push(
      or(
        sql`${wantedRequests.createdAt} < ${cCreated}`,
        and(
          sql`${wantedRequests.createdAt} = ${cCreated}`,
          sql`${wantedRequests.id} < ${cId}`
        )
      )!
    );
  }

  const rows = await database
    .select({
      id: wantedRequests.id,
      buyerId: wantedRequests.buyerId,
      buyerUsername: users.username,
      buyerFullName: users.fullName,
      buyerIsEduVerified: users.isEduVerified,
      buyerMannerTempCelsius: users.mannerTempCelsius,
      title: wantedRequests.title,
      categorySlug: wantedRequests.categorySlug,
      universityCode: wantedRequests.universityCode,
      courseCode: wantedRequests.courseCode,
      hanoiDistrict: wantedRequests.hanoiDistrict,
      landmarkId: wantedRequests.landmarkId,
      landmarkShortName: hanoiLandmarks.shortName,
      maxBudgetVnd: wantedRequests.maxBudgetVnd,
      note: wantedRequests.note,
      status: wantedRequests.status,
      expiresAt: wantedRequests.expiresAt,
      createdAt: wantedRequests.createdAt,
    })
    .from(wantedRequests)
    .innerJoin(users, eq(wantedRequests.buyerId, users.id))
    .leftJoin(hanoiLandmarks, eq(wantedRequests.landmarkId, hanoiLandmarks.id))
    .where(and(...conditions))
    .orderBy(desc(wantedRequests.createdAt), desc(wantedRequests.id))
    .limit(pageSize + 1);

  const hasMore = rows.length > pageSize;
  const slice = hasMore ? rows.slice(0, pageSize) : rows;
  const pageIds = slice.map((r) => r.id);

  const pitchCountMap = new Map<string, number>();
  const viewerPitchedSet = new Set<string>();

  if (pageIds.length > 0) {
    const pitchCountRows = await database
      .select({
        wantedRequestId: wantedPitches.wantedRequestId,
        count: sql<number>`count(*)::int`,
      })
      .from(wantedPitches)
      .where(inArray(wantedPitches.wantedRequestId, pageIds))
      .groupBy(wantedPitches.wantedRequestId);

    for (const row of pitchCountRows) {
      pitchCountMap.set(row.wantedRequestId, Number(row.count ?? 0));
    }

    if (filter.viewerUserId) {
      const viewerRows = await database
        .select({ wantedRequestId: wantedPitches.wantedRequestId })
        .from(wantedPitches)
        .where(
          and(
            inArray(wantedPitches.wantedRequestId, pageIds),
            eq(wantedPitches.sellerId, filter.viewerUserId)
          )
        );
      for (const row of viewerRows) {
        viewerPitchedSet.add(row.wantedRequestId);
      }
    }
  }

  const items: WantedRequestCardDto[] = slice.map((row) => {
    const parsedTemp = Number(row.buyerMannerTempCelsius);
    return {
      id: row.id,
      buyerId: row.buyerId,
      buyerUsername: row.buyerUsername,
      buyerFullName: row.buyerFullName,
      buyerIsEduVerified: row.buyerIsEduVerified,
      buyerMannerTempCelsius: Number.isFinite(parsedTemp) ? parsedTemp : 36.5,
      title: row.title,
      categorySlug: row.categorySlug,
      universityCode: row.universityCode,
      courseCode: row.courseCode,
      hanoiDistrict: row.hanoiDistrict as HanoiDistrict,
      landmarkId: row.landmarkId,
      landmarkShortName: row.landmarkShortName
        ? formatLandmarkCardShortName(row.landmarkShortName)
        : null,
      maxBudgetVnd: row.maxBudgetVnd,
      note: row.note,
      status: row.status,
      pitchCount: pitchCountMap.get(row.id) ?? 0,
      viewerHasPitched: viewerPitchedSet.has(row.id),
      expiresAt: row.expiresAt,
      createdAt: row.createdAt,
    };
  });

  const last = slice[slice.length - 1];
  const nextCursor =
    hasMore && last
      ? encodeWantedCursor({
          v: 1,
          createdAtIso: last.createdAt.toISOString(),
          id: last.id,
        })
      : null;

  return { items, nextCursor };
}

/**
 * Tải danh sách tin đăng `ACTIVE` của chính người xem để chọn chào món trong 1 chạm trên `/wanted`.
 */
export async function listViewerActiveListingsForPitch(
  viewerUserId: string,
  database: AppDatabase = db
): Promise<ViewerActiveListingOptionDto[]> {
  if (database === db) {
    await ensureDatabaseReady();
  }
  const rows = await database
    .select({
      id: listings.id,
      slug: listings.slug,
      title: listings.title,
      priceVnd: listings.priceVnd,
      isGiveaway: listings.isGiveaway,
      courseCode: listings.courseCode,
      landmarkShortName: hanoiLandmarks.shortName,
    })
    .from(listings)
    .innerJoin(hanoiLandmarks, eq(listings.landmarkId, hanoiLandmarks.id))
    .where(
      and(
        eq(listings.sellerId, viewerUserId),
        eq(listings.status, 'ACTIVE'),
        isNull(listings.deletedAt)
      )
    )
    .orderBy(desc(listings.createdAt))
    .limit(30);

  return rows.map((r) => ({
    id: r.id,
    slug: r.slug,
    title: r.title,
    priceVnd: r.priceVnd,
    isGiveaway: r.isGiveaway,
    courseCode: r.courseCode,
    landmarkShortName: formatLandmarkCardShortName(r.landmarkShortName),
  }));
}

/**
 * Tải danh sách các lượt chào món nhận được cho các tin cần tìm thuộc chính `buyerId`.
 */
export async function listReceivedPitchesForBuyer(
  buyerId: string,
  wantedRequestIds: readonly string[],
  database: AppDatabase = db
): Promise<Record<string, BuyerReceivedPitchDto[]>> {
  if (wantedRequestIds.length === 0) {
    return {};
  }
  if (database === db) {
    await ensureDatabaseReady();
  }

  const rows = await database
    .select({
      pitchId: wantedPitches.id,
      wantedRequestId: wantedPitches.wantedRequestId,
      listingId: listings.id,
      listingSlug: listings.slug,
      listingTitle: listings.title,
      listingPriceVnd: listings.priceVnd,
      listingIsGiveaway: listings.isGiveaway,
      sellerUsername: users.username,
      sellerFullName: users.fullName,
      sellerIsEduVerified: users.isEduVerified,
      sellerMannerTempCelsius: users.mannerTempCelsius,
      message: wantedPitches.message,
      createdAt: wantedPitches.createdAt,
    })
    .from(wantedPitches)
    .innerJoin(
      wantedRequests,
      eq(wantedPitches.wantedRequestId, wantedRequests.id)
    )
    .innerJoin(listings, eq(wantedPitches.listingId, listings.id))
    .innerJoin(users, eq(wantedPitches.sellerId, users.id))
    .where(
      and(
        eq(wantedRequests.buyerId, buyerId),
        inArray(wantedPitches.wantedRequestId, [...wantedRequestIds]),
        isNull(listings.deletedAt),
        isNull(users.deletedAt),
        eq(users.isBanned, false)
      )
    )
    .orderBy(desc(wantedPitches.createdAt))
    .limit(50);

  const grouped: Record<string, BuyerReceivedPitchDto[]> = {};
  for (const row of rows) {
    const parsedTemp = Number(row.sellerMannerTempCelsius);
    const list = grouped[row.wantedRequestId] ?? [];
    list.push({
      pitchId: row.pitchId,
      wantedRequestId: row.wantedRequestId,
      listingId: row.listingId,
      listingSlug: row.listingSlug,
      listingTitle: row.listingTitle,
      listingPriceVnd: row.listingPriceVnd,
      listingIsGiveaway: row.listingIsGiveaway,
      sellerUsername: row.sellerUsername,
      sellerFullName: row.sellerFullName,
      sellerIsEduVerified: row.sellerIsEduVerified,
      sellerMannerTempCelsius: Number.isFinite(parsedTemp) ? parsedTemp : 36.5,
      message: row.message,
      createdAt: row.createdAt,
    });
    grouped[row.wantedRequestId] = list;
  }

  return grouped;
}

/**
 * Trả về tập ID các tin Cần tìm mà `viewerUserId` đã từng chào món (`wanted_pitches`),
 * tách riêng khỏi danh sách công khai `'use cache'` để khách vãng lai đạt 0ms RAM cache.
 */
export async function listViewerPitchedWantedRequestIds(
  viewerUserId: string,
  wantedRequestIds: readonly string[],
  database: AppDatabase = db
): Promise<string[]> {
  if (wantedRequestIds.length === 0) {
    return [];
  }
  if (database === db) {
    await ensureDatabaseReady();
  }

  const rows = await database
    .select({ wantedRequestId: wantedPitches.wantedRequestId })
    .from(wantedPitches)
    .where(
      and(
        inArray(wantedPitches.wantedRequestId, [...wantedRequestIds]),
        eq(wantedPitches.sellerId, viewerUserId)
      )
    )
    .limit(WANTED_LIST_MAX_LIMIT);

  return rows.map((row) => row.wantedRequestId);
}
