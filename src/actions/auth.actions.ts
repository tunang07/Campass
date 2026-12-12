'use server';

import crypto from 'node:crypto';
import { and, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { revalidatePath } from 'next/cache';
import { cookies, headers } from 'next/headers';
import { z } from 'zod';
import { ensureDatabaseReady } from '@/db/ensure-ready';
import { db, extractQueryRows, type AppDatabase } from '@/db';
import {
  eduOtps,
  favorites,
  listingBundles,
  listings,
  listingWishlists,
  meetupAppointments,
  users,
} from '@/db/schema';
import { DEMO_USERS } from '@/db/seed';
import { evaluateDynamicAgeTier } from '@/lib/age-guard';
import {
  encodeSignedLocalSession,
  LOCAL_DEMO_COOKIE_NAME,
} from '@/lib/auth/local-session';
import {
  getAuthenticatedIdentity,
  getCurrentUserProfile,
} from '@/lib/auth/session';
import { HANOI_DISTRICTS } from '@/lib/constants/hanoi';
import {
  encryptSensitiveText,
  hmacSha256Hex,
  normalizeVietnamPhone,
  verifyHmacSha256,
} from '@/lib/crypto';
import {
  buildEduOtpEmailHtml,
  sendTransactionalEmail,
} from '@/lib/email';
import { extractClientIp } from '@/lib/client-ip';
import { getEnv, isLocalDemoAuthEnabled } from '@/lib/env';
import { consumeRateLimit } from '@/lib/rate-limit';
import { verifyCloudflareTurnstileToken } from '@/lib/turnstile';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { captureServerException, recordTelemetryEvent } from '@/lib/telemetry';
import { isValidVietnameseEduEmail } from '@/lib/utils';
import { invalidateListingCaches } from '@/lib/cache';
import { deleteImageKitFiles } from '@/services/imagekit.service';
import { actionErr, actionOk, type ActionResult } from '@/types/actions';

const onboardingSchema = z.object({
  username: z
    .string()
    .trim()
    .toLowerCase()
    .regex(
      /^[a-z0-9_]{3,32}$/,
      'Username gồm 3–32 ký tự chữ thường, số hoặc dấu gạch dưới'
    ),
  fullName: z
    .string()
    .trim()
    .min(2, 'Họ tên tối thiểu 2 ký tự')
    .max(80, 'Họ tên tối đa 80 ký tự'),
  dateOfBirth: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Ngày sinh phải theo chuẩn YYYY-MM-DD'),
  persona: z.enum([
    'HIGH_SCHOOL_STUDENT',
    'UNIVERSITY_STUDENT',
    'YOUNG_WORKER',
  ]),
  hanoiDistrict: z.enum(HANOI_DISTRICTS),
  primaryLandmarkId: z.number().int().positive().nullable().optional(),
  rawPhone: z.string().trim().optional().default(''),
  acceptTerms: z.literal(true, {
    errorMap: () => ({
      message: 'Bạn cần đồng ý với Điều khoản cộng đồng & Chính sách bảo vệ dữ liệu',
    }),
  }),
});

export type OnboardingInput = z.infer<typeof onboardingSchema>;

export async function completeOnboardingForIdentity(
  identity: { id: string; email: string },
  rawInput: OnboardingInput,
  database: AppDatabase = db,
  referenceNow?: Date
): Promise<ActionResult<{ userId: string; username: string; ageTier: string }>> {
  const parsed = onboardingSchema.safeParse(rawInput);
  if (!parsed.success) {
    return actionErr(
      'VALIDATION_ERROR',
      parsed.error.issues[0]?.message ?? 'Thông tin đăng ký chưa hợp lệ'
    );
  }

  const input = parsed.data;

  // Dynamic Age Gate >= 16 tuổi theo múi giờ Asia/Ho_Chi_Minh (Luật BVDLCN 2025 & Luật Trẻ em 2016)
  let ageTier: ReturnType<typeof evaluateDynamicAgeTier>;
  try {
    ageTier = evaluateDynamicAgeTier(input.dateOfBirth, referenceNow);
  } catch (err) {
    return actionErr(
      'VALIDATION_ERROR',
      err instanceof Error ? err.message : 'Ngày sinh không hợp lệ'
    );
  }

  if (ageTier === 'UNDER_16') {
    return actionErr(
      'AGE_RESTRICTED',
      'CamPass chỉ dành cho thành viên từ đủ 16 tuổi trở lên theo Luật Trẻ em 2016 và Luật Bảo vệ Dữ liệu Cá nhân 2025.'
    );
  }

  let phoneEncrypted: string | null = null;
  if (input.rawPhone && input.rawPhone.length > 0) {
    try {
      const normalizedPhone = normalizeVietnamPhone(input.rawPhone);
      phoneEncrypted = encryptSensitiveText(normalizedPhone, {
        preferredVersion: 'v1',
      });
    } catch (err) {
      return actionErr(
        'VALIDATION_ERROR',
        err instanceof Error ? err.message : 'Số điện thoại không hợp lệ'
      );
    }
  }

  // Chặn tài khoản đã bị khóa vi phạm lách qua bước Onboarding
  const existingIdentityRow = await database
    .select({ id: users.id, isBanned: users.isBanned })
    .from(users)
    .where(eq(users.id, identity.id))
    .limit(1);

  if (existingIdentityRow[0]?.isBanned) {
    return actionErr(
      'FORBIDDEN',
      'Tài khoản này đã bị khóa do vi phạm quy tắc cộng đồng.'
    );
  }

  // Kiểm tra trùng username
  const duplicateUsername = await database
    .select({ id: users.id })
    .from(users)
    .where(eq(users.username, input.username))
    .limit(1);

  if (duplicateUsername.length > 0 && duplicateUsername[0]?.id !== identity.id) {
    return actionErr(
      'CONFLICT',
      'Username này đã có người sử dụng, bạn vui lòng chọn username khác.'
    );
  }

  try {
    await database.execute(
      sql`INSERT INTO auth.users (id, email) VALUES (${identity.id}::uuid, ${identity.email}) ON CONFLICT (id) DO NOTHING`
    );
  } catch {
    // Bỏ qua trên Supabase Cloud vì auth.users đã có sẵn bản ghi của phiên đăng nhập
  }

  await database
    .insert(users)
    .values({
      id: identity.id,
      username: input.username,
      email: identity.email,
      fullName: input.fullName,
      dateOfBirth: input.dateOfBirth,
      phoneEncrypted,
      persona: input.persona,
      hanoiDistrict: input.hanoiDistrict,
      primaryLandmarkId: input.primaryLandmarkId ?? null,
      termsAcceptedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: users.id,
      set: {
        username: input.username,
        email: identity.email,
        fullName: input.fullName,
        dateOfBirth: input.dateOfBirth,
        phoneEncrypted,
        persona: input.persona,
        hanoiDistrict: input.hanoiDistrict,
        primaryLandmarkId: input.primaryLandmarkId ?? null,
        termsAcceptedAt: new Date(),
        deletedAt: null,
        updatedAt: new Date(),
      },
    });

  recordTelemetryEvent('auth.onboarding_completed', {
    district: input.hanoiDistrict,
    ageTier,
  });

  return actionOk({
    userId: identity.id,
    username: input.username,
    ageTier,
  });
}

export async function completeOnboardingAction(
  rawInput: OnboardingInput
): Promise<ActionResult<{ userId: string; username: string; ageTier: string }>> {
  try {
    const identity = await getAuthenticatedIdentity();
    if (!identity) {
      return actionErr('UNAUTHORIZED', 'Bạn cần đăng nhập trước khi hoàn tất hồ sơ.');
    }

    await ensureDatabaseReady();
    const res = await completeOnboardingForIdentity(identity, rawInput, db);
    if (res.ok) {
      revalidatePath('/');
      revalidatePath('/dashboard/profile');
    }
    return res;
  } catch (error) {
    captureServerException(error, { action: 'completeOnboardingAction' });
    return actionErr('INTERNAL_ERROR', 'Không thể lưu thông tin Onboarding lúc này.');
  }
}

const updateProfileSchema = z.object({
  fullName: z.string().trim().min(2).max(80),
  hanoiDistrict: z.enum(HANOI_DISTRICTS),
  primaryLandmarkId: z.number().int().positive().nullable().optional(),
  rawPhone: z.string().trim().optional().default(''),
});

export async function updateProfileAction(
  rawInput: z.infer<typeof updateProfileSchema>
): Promise<ActionResult<{ updated: true; hasEncryptedPhone: boolean }>> {
  try {
    const profile = await getCurrentUserProfile();
    if (!profile) {
      return actionErr('UNAUTHORIZED', 'Vui lòng đăng nhập để cập nhật hồ sơ.');
    }

    const parsed = updateProfileSchema.safeParse(rawInput);
    if (!parsed.success) {
      return actionErr(
        'VALIDATION_ERROR',
        parsed.error.issues[0]?.message ?? 'Dữ liệu hồ sơ không hợp lệ'
      );
    }

    let phoneEncrypted = profile.phoneEncrypted;
    if (parsed.data.rawPhone && parsed.data.rawPhone.length > 0) {
      try {
        const normalized = normalizeVietnamPhone(parsed.data.rawPhone);
        phoneEncrypted = encryptSensitiveText(normalized, {
          preferredVersion: 'v1',
        });
      } catch (err) {
        return actionErr(
          'VALIDATION_ERROR',
          err instanceof Error ? err.message : 'Số điện thoại không hợp lệ'
        );
      }
    }

    await db
      .update(users)
      .set({
        fullName: parsed.data.fullName,
        hanoiDistrict: parsed.data.hanoiDistrict,
        primaryLandmarkId: parsed.data.primaryLandmarkId ?? null,
        phoneEncrypted,
        updatedAt: new Date(),
      })
      .where(eq(users.id, profile.id));

    revalidatePath('/dashboard/profile');
    return actionOk({
      updated: true,
      hasEncryptedPhone: Boolean(phoneEncrypted?.startsWith('v1:')),
    });
  } catch (error) {
    captureServerException(error, { action: 'updateProfileAction' });
    return actionErr('INTERNAL_ERROR', 'Không thể cập nhật hồ sơ lúc này.');
  }
}

/**
 * Xóa vĩnh viễn tài khoản & Ẩn danh PII theo Luật BVDLCN 2025 (DoD Phase 3).
 */
export async function eraseAccountPiiInDatabase(
  userId: string,
  database: AppDatabase = db
): Promise<{ deletedImageCount: number }> {
  const userRows = await database
    .select()
    .from(users)
    .where(and(eq(users.id, userId), isNull(users.deletedAt)))
    .limit(1);

  const user = userRows[0];
  if (!user) {
    return { deletedImageCount: 0 };
  }

  const userListings = await database
    .select({ id: listings.id, images: listings.images })
    .from(listings)
    .where(eq(listings.sellerId, userId));

  const fileIdsToPurge: string[] = [];
  if (user.avatarFileId) {
    fileIdsToPurge.push(user.avatarFileId);
  }
  for (const item of userListings) {
    for (const img of item.images) {
      if (img.fileId) {
        fileIdsToPurge.push(img.fileId);
      }
    }
  }

  const shortToken = userId.replace(/-/g, '').slice(0, 12);
  const now = new Date();

  const existingTablesRows = extractQueryRows<{ table_name: string }>(
    await database.execute(sql`
      SELECT table_name
      FROM information_schema.tables
      WHERE table_schema = 'public'
        AND table_name IN ('listing_bundles', 'favorites', 'listing_wishlists', 'camcoin_ledger_entries')
    `)
  );
  const availableTables = new Set(existingTablesRows.map((r) => r.table_name));

  await database.transaction(async (tx) => {
    // 0. Tìm các lịch hẹn đang mở để hoàn cọc CamCoin cho đối phương & mở khóa lại tin đăng của người khác nếu user này là Buyer đang giữ chỗ
    const activeAppts = await tx
      .select()
      .from(meetupAppointments)
      .where(
        and(
          inArray(meetupAppointments.status, [
            'PENDING_ACCEPT',
            'CONFIRMED_RESERVED',
          ]),
          sql`(${meetupAppointments.buyerId} = ${userId} OR ${meetupAppointments.sellerId} = ${userId})`
        )
      );

    if (availableTables.has('camcoin_ledger_entries') && activeAppts.length > 0) {
      const { refundAppointmentStakeIfAnyInTx } = await import(
        '@/services/camcoin.service'
      );
      for (const appt of activeAppts) {
        if (appt.status === 'CONFIRMED_RESERVED') {
          await refundAppointmentStakeIfAnyInTx(
            tx,
            appt.id,
            'ACCOUNT_DELETED_CANCEL'
          );
        }
      }
    }

    const reservedListingIdsHeldAsBuyer = activeAppts
      .filter(
        (appt) =>
          appt.status === 'CONFIRMED_RESERVED' &&
          appt.buyerId === userId &&
          appt.sellerId !== userId
      )
      .map((appt) => appt.listingId);

    if (reservedListingIdsHeldAsBuyer.length > 0) {
      await tx
        .update(listings)
        .set({
          status: 'ACTIVE',
          updatedAt: now,
        })
        .where(
          and(
            inArray(listings.id, reservedListingIdsHeldAsBuyer),
            eq(listings.status, 'RESERVED'),
            isNull(listings.deletedAt)
          )
        );
    }

    // 1. Ẩn danh triệt để PII + xóa sạch SĐT mã hóa
    await tx
      .update(users)
      .set({
        username: `deleted_${shortToken}`,
        email: `deleted_${shortToken}@anonymized.campass.local`,
        eduEmail: null,
        fullName: 'Thành viên đã xóa tài khoản',
        avatarUrl: null,
        avatarFileId: null,
        phoneEncrypted: null,
        isEduVerified: false,
        deletedAt: now,
        updatedAt: now,
      })
      .where(eq(users.id, userId));

    // 2. Gỡ toàn bộ tin đăng mở & xóa mảng ảnh
    await tx
      .update(listings)
      .set({
        status: 'REMOVED',
        images: [],
        deletedAt: now,
        updatedAt: now,
      })
      .where(eq(listings.sellerId, userId));

    // 3. Đóng toàn bộ Combo Chuyển Trọ của tài khoản đã xóa
    if (availableTables.has('listing_bundles')) {
      await tx
        .update(listingBundles)
        .set({
          status: 'CLOSED',
          updatedAt: now,
        })
        .where(eq(listingBundles.sellerId, userId));
    }

    // 4. Hủy các lịch hẹn đang chờ
    await tx
      .update(meetupAppointments)
      .set({
        status: 'CANCELLED_EARLY',
        updatedAt: now,
      })
      .where(
        and(
          inArray(meetupAppointments.status, [
            'PENDING_ACCEPT',
            'CONFIRMED_RESERVED',
          ]),
          sql`(${meetupAppointments.buyerId} = ${userId} OR ${meetupAppointments.sellerId} = ${userId})`
        )
      );

    // 5. Dọn Favorites (giảm favorites_count tương ứng), Wishlist & OTP học thuật còn tồn
    if (availableTables.has('favorites')) {
      const favRows = await tx
        .select({ listingId: favorites.listingId })
        .from(favorites)
        .where(eq(favorites.userId, userId));

      if (favRows.length > 0) {
        await tx.delete(favorites).where(eq(favorites.userId, userId));
        await tx
          .update(listings)
          .set({
            favoritesCount: sql`GREATEST(0, ${listings.favoritesCount} - 1)`,
          })
          .where(
            inArray(
              listings.id,
              favRows.map((f) => f.listingId)
            )
          );
      }
    }

    if (availableTables.has('listing_wishlists')) {
      await tx
        .delete(listingWishlists)
        .where(eq(listingWishlists.userId, userId));
    }

    await tx.delete(eduOtps).where(eq(eduOtps.userId, userId));
  });

  const cleanup = await deleteImageKitFiles(fileIdsToPurge);
  invalidateListingCaches();
  recordTelemetryEvent('auth.account_deleted');

  return { deletedImageCount: cleanup.deletedCount };
}

export async function permanentlyDeleteAccountAction(
  confirmationWord: string
): Promise<ActionResult<{ erased: true; deletedImageCount: number }>> {
  try {
    if (confirmationWord.trim().toUpperCase() !== 'XOA TAI KHOAN') {
      return actionErr(
        'VALIDATION_ERROR',
        'Vui lòng nhập chính xác cụm từ XOA TAI KHOAN để xác nhận xóa vĩnh viễn.'
      );
    }

    const identity = await getAuthenticatedIdentity();
    if (!identity) {
      return actionErr('UNAUTHORIZED', 'Phiên đăng nhập không tồn tại.');
    }

    await ensureDatabaseReady();
    const result = await eraseAccountPiiInDatabase(identity.id, db);

    // Thu hồi phiên đăng nhập ngay lập tức
    const cookieStore = await cookies();
    cookieStore.delete(LOCAL_DEMO_COOKIE_NAME);

    const env = getEnv();
    if (!env.NEXT_PUBLIC_SUPABASE_URL.includes('campass-demo.supabase.co')) {
      try {
        const supabase = await createSupabaseServerClient();
        await supabase.auth.signOut();
      } catch {
        // Bỏ qua lỗi mạng khi đăng xuất
      }
    }

    revalidatePath('/');
    return actionOk({
      erased: true,
      deletedImageCount: result.deletedImageCount,
    });
  } catch (error) {
    captureServerException(error, { action: 'permanentlyDeleteAccountAction' });
    return actionErr('INTERNAL_ERROR', 'Không thể xóa tài khoản lúc này.');
  }
}

const eduEmailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .email('Email không đúng định dạng')
  .refine(
    (email) => isValidVietnameseEduEmail(email),
    'Chỉ chấp nhận hộp thư học thuật chính thức có tên miền kết thúc bằng .edu.vn của các trường tại Việt Nam'
  );

export async function requestEduVerificationOtpAction(
  rawEduEmail: string,
  turnstileToken?: string
): Promise<
  ActionResult<{
    sentTo: string;
    mode: 'console' | 'brevo_live' | 'resend_live';
    devPreviewOtp?: string;
  }>
> {
  try {
    const profile = await getCurrentUserProfile();
    if (!profile) {
      return actionErr('UNAUTHORIZED', 'Vui lòng đăng nhập trước khi xác thực .edu.vn.');
    }

    const parsedEmail = eduEmailSchema.safeParse(rawEduEmail);
    if (!parsedEmail.success) {
      return actionErr(
        'VALIDATION_ERROR',
        parsedEmail.error.issues[0]?.message ?? 'Email .edu.vn không hợp lệ'
      );
    }

    const reqHeaders = await headers();
    const clientIp = extractClientIp(reqHeaders);

    const turnstile = await verifyCloudflareTurnstileToken({
      token: turnstileToken,
      remoteIp: clientIp,
    });
    if (!turnstile.success) {
      return actionErr(
        'FORBIDDEN',
        'Xác thực chống bot Cloudflare Turnstile chưa hợp lệ. Vui lòng thử lại.'
      );
    }

    const eduEmail = parsedEmail.data;
    const rl = await consumeRateLimit({
      key: `edu_otp:${profile.id}`,
      limit: 5,
      windowSeconds: 3600,
    });
    if (!rl.allowed) {
      return actionErr(
        'RATE_LIMITED',
        'Bạn đã yêu cầu gửi mã OTP quá 5 lần/giờ. Vui lòng thử lại sau.'
      );
    }

    // Ngưỡng chịu tải Campus CGNAT / Wifi Ký túc xá (60 OTP/giờ/IP — không chặn sinh viên thứ 11 trong cùng KTX)
    if (clientIp !== 'unknown') {
      const ipRl = await consumeRateLimit({
        key: `edu_otp_ip:${clientIp}`,
        limit: 60,
        windowSeconds: 3600,
      });
      if (!ipRl.allowed) {
        return actionErr(
          'RATE_LIMITED',
          'Mạng khu vực hiện đang gửi quá nhiều yêu cầu OTP cùng lúc. Vui lòng chờ ít phút.'
        );
      }
    }

    const existingOwner = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.eduEmail, eduEmail))
      .limit(1);

    if (existingOwner.length > 0 && existingOwner[0]?.id !== profile.id) {
      return actionErr(
        'CONFLICT',
        'Email .edu.vn này đã được xác thực cho một tài khoản khác.'
      );
    }

    const otpCode = String(crypto.randomInt(100000, 999999));
    const otpHash = hmacSha256Hex(otpCode, 'edu_otp');
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000);

    await db.insert(eduOtps).values({
      userId: profile.id,
      eduEmail,
      otpHash,
      expiresAt,
    });

    const mailRes = await sendTransactionalEmail({
      to: eduEmail,
      tag: 'EDU_OTP',
      subject: `[CamPass Hà Nội] Mã xác thực sinh viên .edu.vn: ${otpCode}`,
      html: buildEduOtpEmailHtml({
        fullName: profile.fullName,
        otpCode,
        eduEmail,
      }),
    });

    const env = getEnv();
    return actionOk({
      sentTo: eduEmail,
      mode: mailRes.mode,
      devPreviewOtp:
        env.EMAIL_MODE === 'console' && env.NODE_ENV !== 'production'
          ? otpCode
          : undefined,
    });
  } catch (error) {
    captureServerException(error, { action: 'requestEduVerificationOtpAction' });
    return actionErr('INTERNAL_ERROR', 'Không thể tạo mã OTP lúc này.');
  }
}

export async function verifyEduVerificationOtpAction(
  otpCodeInput: string
): Promise<ActionResult<{ eduEmail: string }>> {
  try {
    const profile = await getCurrentUserProfile();
    if (!profile) {
      return actionErr('UNAUTHORIZED', 'Vui lòng đăng nhập để xác thực OTP.');
    }

    const cleanOtp = otpCodeInput.trim();
    if (!/^\d{6}$/.test(cleanOtp)) {
      return actionErr('VALIDATION_ERROR', 'Mã OTP phải gồm đúng 6 chữ số.');
    }

    const latestRows = await db
      .select()
      .from(eduOtps)
      .where(and(eq(eduOtps.userId, profile.id), isNull(eduOtps.verifiedAt)))
      .orderBy(desc(eduOtps.createdAt))
      .limit(1);

    const record = latestRows[0];
    if (!record) {
      return actionErr('VALIDATION_ERROR', 'Không tìm thấy yêu cầu OTP nào đang chờ.');
    }

    if (record.expiresAt.getTime() < Date.now()) {
      return actionErr('VALIDATION_ERROR', 'Mã OTP đã hết hạn sau 10 phút.');
    }

    if (record.attempts >= 5) {
      return actionErr(
        'RATE_LIMITED',
        'Bạn đã nhập sai OTP quá 5 lần. Vui lòng yêu cầu mã mới.'
      );
    }

    const isValid = verifyHmacSha256(cleanOtp, record.otpHash, 'edu_otp');
    if (!isValid) {
      await db
        .update(eduOtps)
        .set({ attempts: record.attempts + 1 })
        .where(eq(eduOtps.id, record.id));
      return actionErr('VALIDATION_ERROR', 'Mã OTP không chính xác.');
    }

    if (!isValidVietnameseEduEmail(record.eduEmail)) {
      return actionErr(
        'VALIDATION_ERROR',
        'Tên miền hộp thư học thuật không hợp lệ.'
      );
    }

    const conflictInsideTx = await db.transaction(async (tx) => {
      const ownerRows = await tx
        .select({ id: users.id })
        .from(users)
        .where(eq(users.eduEmail, record.eduEmail))
        .limit(1);

      if (ownerRows.length > 0 && ownerRows[0]?.id !== profile.id) {
        return true;
      }

      await tx
        .update(eduOtps)
        .set({ verifiedAt: new Date() })
        .where(eq(eduOtps.id, record.id));

      await tx
        .update(users)
        .set({
          eduEmail: record.eduEmail,
          isEduVerified: true,
          trustScore: sql`${users.trustScore} + 25`,
          updatedAt: new Date(),
        })
        .where(eq(users.id, profile.id));

      return false;
    });

    if (conflictInsideTx) {
      return actionErr(
        'CONFLICT',
        'Email .edu.vn này vừa được gắn cho một tài khoản khác.'
      );
    }

    recordTelemetryEvent('auth.edu_verified');
    try {
      const { grantEduVerifiedBonusInDatabase } = await import(
        '@/services/camcoin.service'
      );
      await grantEduVerifiedBonusInDatabase(profile.id, db);
    } catch {
      // Bỏ qua nếu đang chạy test riêng trước migration 0003
    }
    revalidatePath('/dashboard/verification');
    revalidatePath('/dashboard/profile');
    revalidatePath('/dashboard/camcoin');

    return actionOk({ eduEmail: record.eduEmail });
  } catch (error) {
    captureServerException(error, { action: 'verifyEduVerificationOtpAction' });
    return actionErr('INTERNAL_ERROR', 'Không thể xác minh mã OTP lúc này.');
  }
}

export async function signInLocalDemoAccountAction(params: {
  demoKey?: keyof typeof DEMO_USERS;
  customEmail?: string;
}): Promise<ActionResult<{ redirectTo: string }>> {
  const env = getEnv();
  if (!isLocalDemoAuthEnabled(env)) {
    return actionErr(
      'FORBIDDEN',
      'Chế độ đăng nhập thử nghiệm cục bộ đã khóa cứng trên Production & Vercel.'
    );
  }

  await ensureDatabaseReady();
  const cookieStore = await cookies();

  if (params.demoKey && DEMO_USERS[params.demoKey]) {
    const target = DEMO_USERS[params.demoKey];
    const token = encodeSignedLocalSession({
      userId: target.id,
      email: target.email,
      issuedAt: Date.now(),
    });
    cookieStore.set(LOCAL_DEMO_COOKIE_NAME, token, {
      httpOnly: true,
      sameSite: 'lax',
      path: '/',
      maxAge: 60 * 60 * 24 * 7,
    });
    return actionOk({ redirectTo: '/' });
  }

  const email = z.string().trim().toLowerCase().email().safeParse(params.customEmail);
  if (!email.success) {
    return actionErr('VALIDATION_ERROR', 'Vui lòng nhập email hợp lệ.');
  }

  const existing = await db
    .select({ id: users.id, isBanned: users.isBanned })
    .from(users)
    .where(and(eq(users.email, email.data), isNull(users.deletedAt)))
    .limit(1);

  if (existing[0]?.isBanned) {
    return actionErr(
      'FORBIDDEN',
      'Tài khoản này đã bị khóa do vi phạm quy tắc cộng đồng.'
    );
  }

  const userId = existing[0]?.id ?? crypto.randomUUID();
  const token = encodeSignedLocalSession({
    userId,
    email: email.data,
    issuedAt: Date.now(),
  });
  cookieStore.set(LOCAL_DEMO_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    maxAge: 60 * 60 * 24 * 7,
  });

  return actionOk({
    redirectTo: existing.length > 0 ? '/' : '/onboarding',
  });
}

export async function signOutAction(): Promise<ActionResult<{ signedOut: true }>> {
  const cookieStore = await cookies();
  cookieStore.delete(LOCAL_DEMO_COOKIE_NAME);

  const env = getEnv();
  if (!env.NEXT_PUBLIC_SUPABASE_URL.includes('campass-demo.supabase.co')) {
    try {
      const supabase = await createSupabaseServerClient();
      await supabase.auth.signOut();
    } catch {
      // Ignore network disconnect on signout
    }
  }

  revalidatePath('/');
  return actionOk({ signedOut: true });
}
