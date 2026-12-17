import 'server-only';

import crypto from 'node:crypto';
import { metric } from '@/lib/telemetry';
import { eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db, type AppDatabase } from '@/db';
import { listings, meetupAppointments, users } from '@/db/schema';
import { invalidateListingCaches } from '@/lib/cache';
import { emitRealtimePgNotify } from '@/lib/realtime/pg-notify';
import {
  buildAppointmentHandoverPinAad,
  decryptSensitiveText,
} from '@/lib/crypto';
import { getEnv } from '@/lib/env';
import { generateQrCodeSvg } from '@/lib/og/qr-svg';
import { captureServerException, recordTelemetryEvent } from '@/lib/telemetry';
import {
  toAppointmentActorDTO,
  type AppointmentTransitionActorDto,
  type BuyerHandshakeQrDto,
} from '@/modules/appointments/dto';
import { applyDealCompletedMannerTempInTx } from '@/modules/trust';
import { settleCompletedAppointmentCamCoinInTx } from '@/modules/camcoin';
import { actionErr, actionOk, type ActionResult } from '@/types/actions';

export const QR_HANDSHAKE_BUCKET_MS = 60_000;
export const QR_HANDSHAKE_LEAD_WINDOW_MS = 2 * 60 * 60 * 1000; // 2 hours before meetup
const QR_HANDSHAKE_HKDF_SALT = Buffer.from('campass-qr-handshake-salt-v1', 'utf8');
const QR_HANDSHAKE_HKDF_INFO = Buffer.from('campass-qr-handshake-hmac-v1', 'utf8');
const DEV_TEST_HANDSHAKE_HMAC_FALLBACK =
  'campass-dev-test-qr-handshake-hmac-only-v1';
const QR_TOKEN_PREFIX = 'cp1';
const SIX_DIGIT_CODE_REGEX = /^\d{6}$/;

export const getBuyerHandshakeQrSchema = z.object({
  appointmentId: z.string().uuid('Mã lịch hẹn không hợp lệ.'),
});

export type GetBuyerHandshakeQrInput = z.input<typeof getBuyerHandshakeQrSchema>;

export const completeAppointmentWithHandshakeSchema = z.object({
  appointmentId: z.string().uuid('Mã lịch hẹn không hợp lệ.'),
  handshakeInput: z
    .string()
    .trim()
    .min(6, 'Vui lòng nhập mã 6 số hoặc quét mã QR từ người mua.')
    .max(160, 'Chuỗi mã xác thực không hợp lệ.'),
});

export type CompleteAppointmentWithHandshakeInput = z.input<
  typeof completeAppointmentWithHandshakeSchema
>;

/**
 * Tách sạch khóa ký QR Handshake khỏi khóa mã hóa dữ liệu tại nghỉ (ENCRYPTION_KEY_V1_HEX):
 * - Ưu tiên tuyệt đối `HMAC_SECRET_HEX` thông qua HKDF-SHA256 tách miền.
 * - Chỉ dùng khóa dự phòng cố định dành riêng cho dev/test khi `NODE_ENV !== 'production'`.
 * - Trong production bắt buộc phải cấu hình `HMAC_SECRET_HEX` (fail-closed, không lấy khóa mã hóa PII).
 */
function resolveHandshakeSigningKey(secretOverride?: string): Buffer {
  let keyMaterial: Buffer;

  if (secretOverride !== undefined) {
    keyMaterial = Buffer.from(secretOverride, 'utf8');
  } else {
    const env = getEnv();
    if (env.HMAC_SECRET_HEX && env.HMAC_SECRET_HEX.length > 0) {
      keyMaterial = Buffer.from(env.HMAC_SECRET_HEX, 'hex');
    } else if (env.NODE_ENV !== 'production') {
      keyMaterial = Buffer.from(DEV_TEST_HANDSHAKE_HMAC_FALLBACK, 'utf8');
    } else {
      throw new Error(
        'HMAC_SECRET_HEX is required in production for QR Handshake signing'
      );
    }
  }

  return Buffer.from(
    crypto.hkdfSync(
      'sha256',
      keyMaterial,
      QR_HANDSHAKE_HKDF_SALT,
      QR_HANDSHAKE_HKDF_INFO,
      32
    )
  );
}

export function computeHandshakeBucket(nowMs: number = Date.now()): number {
  return Math.floor(nowMs / QR_HANDSHAKE_BUCKET_MS);
}

function computeBucketHmacDigest(params: {
  appointmentId: string;
  buyerId: string;
  bucket: number;
  secretOverride?: string;
}): Buffer {
  const key = resolveHandshakeSigningKey(params.secretOverride);
  return crypto
    .createHmac('sha256', key)
    .update(
      `${params.appointmentId}:${params.buyerId}:${params.bucket}`,
      'utf8'
    )
    .digest();
}

function formatFallbackCode6(digest: Buffer): string {
  const numeric = digest.readUInt32BE(0) % 1_000_000;
  return String(numeric).padStart(6, '0');
}

function formatSig16Hex(digest: Buffer): string {
  return digest.subarray(0, 8).toString('hex');
}

export interface GeneratedDynamicHandshake {
  bucket: number;
  token: string;
  fallbackCode6: string;
  qrSvg: string;
  expiresAtIso: string;
}

/**
 * Sinh payload QR Handshake động 60s không cần lưu DB:
 * - `cp1.<appointmentId>.<bucket>.<sig16hex>`
 * - Mã dự phòng 6 chữ số trích từ 4 byte đầu HMAC (mod 1_000_000)
 * - QR SVG 100% cục bộ tái sử dụng `qr-svg.ts`
 */
export function generateDynamicHandshakePayload(params: {
  appointmentId: string;
  buyerId: string;
  now?: Date;
  secretOverride?: string;
}): GeneratedDynamicHandshake {
  const nowMs = (params.now ?? new Date()).getTime();
  const bucket = computeHandshakeBucket(nowMs);
  const digest = computeBucketHmacDigest({
    appointmentId: params.appointmentId,
    buyerId: params.buyerId,
    bucket,
    secretOverride: params.secretOverride,
  });

  const sig16hex = formatSig16Hex(digest);
  const token = `${QR_TOKEN_PREFIX}.${params.appointmentId}.${bucket}.${sig16hex}`;
  const fallbackCode6 = formatFallbackCode6(digest);
  const qrSvg = generateQrCodeSvg(token, 2);
  const expiresAtIso = new Date(
    (bucket + 1) * QR_HANDSHAKE_BUCKET_MS
  ).toISOString();

  return {
    bucket,
    token,
    fallbackCode6,
    qrSvg,
    expiresAtIso,
  };
}

export type VerifyHandshakeResult =
  | {
      valid: true;
      matchedBucket: number;
      method: 'qr_token' | 'fallback_code6';
    }
  | {
      valid: false;
      reason:
        | 'MALFORMED_INPUT'
        | 'APPOINTMENT_MISMATCH'
        | 'EXPIRED_BUCKET'
        | 'INVALID_SIGNATURE';
    };

function timingSafeHexOrAsciiEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) {
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Xác thực token QR động (`cp1.<appointmentId>.<bucket>.<sig16hex>`) hoặc mã dự phòng 6 số.
 * Chấp nhận bucket `t` và `t - 1` (dung sai tối đa 120s), từ chối mọi bucket `<= t - 2` hoặc sai chữ ký.
 */
export function verifyDynamicHandshakeToken(params: {
  appointmentId: string;
  buyerId: string;
  input: string;
  now?: Date;
  secretOverride?: string;
}): VerifyHandshakeResult {
  const trimmed = params.input.trim();
  const currentBucket = computeHandshakeBucket((params.now ?? new Date()).getTime());

  // 1. Mã dự phòng 6 chữ số (đọc trực tiếp khi camera mờ/tối)
  if (SIX_DIGIT_CODE_REGEX.test(trimmed)) {
    for (const candidateBucket of [currentBucket, currentBucket - 1]) {
      const digest = computeBucketHmacDigest({
        appointmentId: params.appointmentId,
        buyerId: params.buyerId,
        bucket: candidateBucket,
        secretOverride: params.secretOverride,
      });
      const expectedCode = formatFallbackCode6(digest);
      if (timingSafeHexOrAsciiEqual(trimmed, expectedCode)) {
        return {
          valid: true,
          matchedBucket: candidateBucket,
          method: 'fallback_code6',
        };
      }
    }
    return { valid: false, reason: 'INVALID_SIGNATURE' };
  }

  // 2. Chuỗi QR payload `cp1.<appointmentId>.<bucket>.<sig16hex>`
  const parts = trimmed.split('.');
  if (parts.length !== 4) {
    return { valid: false, reason: 'MALFORMED_INPUT' };
  }

  const [prefix, tokenApptId, bucketStr, providedSig] = parts;
  if (
    prefix !== QR_TOKEN_PREFIX ||
    !tokenApptId ||
    !bucketStr ||
    !providedSig ||
    !/^\d+$/.test(bucketStr) ||
    !/^[0-9a-f]{16}$/i.test(providedSig)
  ) {
    return { valid: false, reason: 'MALFORMED_INPUT' };
  }

  if (tokenApptId !== params.appointmentId) {
    return { valid: false, reason: 'APPOINTMENT_MISMATCH' };
  }

  const bucket = Number(bucketStr);
  if (
    !Number.isSafeInteger(bucket) ||
    bucket > currentBucket ||
    bucket < currentBucket - 1
  ) {
    return { valid: false, reason: 'EXPIRED_BUCKET' };
  }

  const digest = computeBucketHmacDigest({
    appointmentId: params.appointmentId,
    buyerId: params.buyerId,
    bucket,
    secretOverride: params.secretOverride,
  });
  const expectedSig = formatSig16Hex(digest);

  if (!timingSafeHexOrAsciiEqual(providedSig.toLowerCase(), expectedSig)) {
    return { valid: false, reason: 'INVALID_SIGNATURE' };
  }

  return {
    valid: true,
    matchedBucket: bucket,
    method: 'qr_token',
  };
}

/**
 * Khóa DTO nghiêm ngặt:
 * Chỉ trả `{ qrSvg, fallbackCode6, expiresAtIso }` khi:
 * 1) `viewerUserId === appointment.buyerId` (Seller LUÔN nhận `null`),
 * 2) `appointment.status === 'CONFIRMED_RESERVED'`,
 * 3) `now >= meetupScheduledAt - 2h`.
 */
export function buildBuyerHandshakeQrForViewer(params: {
  viewerUserId: string;
  appointment: {
    id: string;
    buyerId: string;
    status: string;
    meetupScheduledAt: Date;
  };
  now?: Date;
  secretOverride?: string;
}): BuyerHandshakeQrDto | null {
  const now = params.now ?? new Date();
  if (params.viewerUserId !== params.appointment.buyerId) {
    return null;
  }
  if (params.appointment.status !== 'CONFIRMED_RESERVED') {
    return null;
  }
  if (
    now.getTime() <
    params.appointment.meetupScheduledAt.getTime() - QR_HANDSHAKE_LEAD_WINDOW_MS
  ) {
    return null;
  }

  const generated = generateDynamicHandshakePayload({
    appointmentId: params.appointment.id,
    buyerId: params.appointment.buyerId,
    now,
    secretOverride: params.secretOverride,
  });

  return {
    qrSvg: generated.qrSvg,
    fallbackCode6: generated.fallbackCode6,
    expiresAtIso: generated.expiresAtIso,
  };
}

export async function getBuyerHandshakeQrForUser(params: {
  actorUserId: string;
  appointmentId: string;
  database?: AppDatabase;
  now?: Date;
}): Promise<ActionResult<{ handshakeQr: BuyerHandshakeQrDto | null }>> {
  const parsed = getBuyerHandshakeQrSchema.safeParse({
    appointmentId: params.appointmentId,
  });
  if (!parsed.success) {
    return actionErr('VALIDATION_ERROR', 'Mã lịch hẹn không hợp lệ.');
  }

  const database = params.database ?? db;
  const rows = await database
    .select({
      id: meetupAppointments.id,
      buyerId: meetupAppointments.buyerId,
      sellerId: meetupAppointments.sellerId,
      status: meetupAppointments.status,
      meetupScheduledAt: meetupAppointments.meetupScheduledAt,
    })
    .from(meetupAppointments)
    .where(eq(meetupAppointments.id, parsed.data.appointmentId))
    .limit(1);

  const appt = rows[0];
  if (!appt) {
    return actionErr('VALIDATION_ERROR', 'Lịch hẹn không tồn tại.');
  }

  if (
    appt.buyerId !== params.actorUserId &&
    appt.sellerId !== params.actorUserId
  ) {
    return actionErr(
      'FORBIDDEN',
      'Bạn không phải thành viên tham gia lịch hẹn này.'
    );
  }

  // Strict DTO: Seller luôn nhận null; Buyer chỉ nhận trong khung [meetupScheduledAt - 2h, ...]
  const handshakeQr = buildBuyerHandshakeQrForViewer({
    viewerUserId: params.actorUserId,
    appointment: appt,
    now: params.now,
  });

  return actionOk({ handshakeQr });
}

/**
 * Hoàn tất lịch hẹn khi Người bán quét QR động 60s hoặc nhập mã dự phòng 6 chữ số của Người mua.
 * Cập nhật `COMPLETED_PASSED`, tin `PASSED`, `manner_temp_celsius` cho cả 2 bên & CamCoin trong CÙNG Transaction.
 */
export async function completeAppointmentWithHandshakeForSeller(params: {
  actorUserId: string;
  appointmentId: string;
  handshakeInput: string;
  database?: AppDatabase;
  now?: Date;
}): Promise<ActionResult<AppointmentTransitionActorDto>> {
  const startedAt = performance.now();
  let outcomeTag = 'error';

  try {
    const parsed = completeAppointmentWithHandshakeSchema.safeParse({
      appointmentId: params.appointmentId,
      handshakeInput: params.handshakeInput,
    });
    if (!parsed.success) {
      outcomeTag = 'validation_error';
      return actionErr(
        'VALIDATION_ERROR',
        parsed.error.issues[0]?.message ?? 'Mã xác thực bàn giao không hợp lệ.'
      );
    }

    const database = params.database ?? db;
    const now = params.now ?? new Date();

    let committedListingSlug: string | null = null;

    const result = await database.transaction(async (tx) => {
      const apptRows = await tx
        .select()
        .from(meetupAppointments)
        .where(eq(meetupAppointments.id, parsed.data.appointmentId))
        .for('update');

      const appt = apptRows[0];
      if (!appt) {
        outcomeTag = 'not_found';
        return actionErr('VALIDATION_ERROR', 'Lịch hẹn không tồn tại.');
      }

      if (appt.sellerId !== params.actorUserId) {
        outcomeTag = 'forbidden';
        return actionErr(
          'FORBIDDEN',
          'Chỉ người đăng tin mới được quét mã QR / nhập mã 60s từ người mua để xác nhận bàn giao.'
        );
      }

      if (appt.status !== 'CONFIRMED_RESERVED') {
        outcomeTag = 'conflict';
        return actionErr(
          'CONFLICT',
          'Lịch hẹn phải ở trạng thái Đã chốt (CONFIRMED_RESERVED) để hoàn tất.'
        );
      }

      if (
        now.getTime() <
        appt.meetupScheduledAt.getTime() - QR_HANDSHAKE_LEAD_WINDOW_MS
      ) {
        outcomeTag = 'too_early';
        return actionErr(
          'CONFLICT',
          'Chỉ mở quét QR xác nhận bàn giao trong vòng 2 giờ trước giờ hẹn trở đi.'
        );
      }

      const failedAttempts = Number(appt.pinFailedAttempts ?? 0);
      if (failedAttempts >= 5) {
        outcomeTag = 'locked';
        return actionErr(
          'RATE_LIMITED',
          'Xác thực bàn giao đã bị khóa sau 5 lần nhập sai liên tiếp.'
        );
      }

      const trimmedInput = parsed.data.handshakeInput.trim();
      const verification = verifyDynamicHandshakeToken({
        appointmentId: appt.id,
        buyerId: appt.buyerId,
        input: trimmedInput,
        now,
      });

      let verifiedMethod: 'qr_token' | 'fallback_code6' | 'handover_pin' | null =
        verification.valid ? verification.method : null;

      if (
        !verifiedMethod &&
        SIX_DIGIT_CODE_REGEX.test(trimmedInput) &&
        appt.handoverPinEncrypted
      ) {
        try {
          const decryptedPin = decryptSensitiveText(
            appt.handoverPinEncrypted,
            {
              aad: buildAppointmentHandoverPinAad(appt.id),
              allowLegacyUnboundV1: true,
            }
          ).trim();
          if (timingSafeHexOrAsciiEqual(trimmedInput, decryptedPin)) {
            verifiedMethod = 'handover_pin';
          }
        } catch (err) {
          captureServerException(err, {
            action: 'appointments.complete_with_handshake',
            stage: 'decrypt_handover_pin',
            userId: params.actorUserId,
            extra: { appointmentId: appt.id },
          });
        }
      }

      if (!verifiedMethod) {
        const nextAttempts = failedAttempts + 1;
        await tx
          .update(meetupAppointments)
          .set({
            pinFailedAttempts: nextAttempts,
            updatedAt: now,
          })
          .where(eq(meetupAppointments.id, appt.id));

        outcomeTag = 'invalid_token';
        const expiredQr =
          !verification.valid && verification.reason === 'EXPIRED_BUCKET';
        return actionErr(
          nextAttempts >= 5 ? 'RATE_LIMITED' : 'VALIDATION_ERROR',
          expiredQr
            ? `Mã QR đã quá hạn 60 giây — hãy nhờ người mua làm mới mã (còn ${Math.max(0, 5 - nextAttempts)} lần thử).`
            : `Mã QR / mã 6 số không chính xác (còn ${Math.max(0, 5 - nextAttempts)} lần thử).`
        );
      }

      const listingRows = await tx
        .select()
        .from(listings)
        .where(eq(listings.id, appt.listingId))
        .for('update');
      const listing = listingRows[0];
      if (!listing) {
        outcomeTag = 'not_found';
        return actionErr('VALIDATION_ERROR', 'Tin đăng gốc không tồn tại.');
      }

      // Khóa trước cả 2 dòng users theo thứ tự UUID tăng dần (meetup_appointments -> listings -> users)
      // chống tuyệt đối Deadlock 40P01 trước mọi UPDATE users / Manner Temp / CamCoin.
      const orderedPartyIds = Array.from(
        new Set([appt.buyerId, appt.sellerId])
      ).sort();
      for (const partyId of orderedPartyIds) {
        await tx
          .select({ id: users.id })
          .from(users)
          .where(eq(users.id, partyId))
          .for('update');
      }

      const finalBuyerConfirmedAt = appt.buyerConfirmedPassedAt ?? now;
      const finalSellerConfirmedAt = appt.sellerConfirmedPassedAt ?? now;

      await tx
        .update(meetupAppointments)
        .set({
          status: 'COMPLETED_PASSED',
          buyerConfirmedPassedAt: finalBuyerConfirmedAt,
          sellerConfirmedPassedAt: finalSellerConfirmedAt,
          completedAt: now,
          updatedAt: now,
        })
        .where(eq(meetupAppointments.id, appt.id));

      await tx
        .update(listings)
        .set({
          status: 'PASSED',
          updatedAt: now,
        })
        .where(eq(listings.id, listing.id));

      for (const partyId of orderedPartyIds) {
        await tx
          .update(users)
          .set({
            completedPassesCount: sql`${users.completedPassesCount} + 1`,
            trustScore: sql`${users.trustScore} + 5`,
            updatedAt: now,
          })
          .where(eq(users.id, partyId));
      }

      const effectivePriceVnd =
        appt.agreedReferencePriceVnd > 0
          ? Math.min(appt.agreedReferencePriceVnd, listing.priceVnd)
          : listing.priceVnd;

      // Cập nhật nhiệt độ uy tín 36.5°C cho cả 2 bên trong cùng Transaction
      await applyDealCompletedMannerTempInTx(tx, {
        appointmentId: appt.id,
        buyerId: appt.buyerId,
        sellerId: appt.sellerId,
        priceVnd: effectivePriceVnd,
        now,
      });

      await settleCompletedAppointmentCamCoinInTx(tx, {
        appointmentId: appt.id,
        sellerId: appt.sellerId,
        buyerId: appt.buyerId,
        isGiveaway: listing.isGiveaway,
        now,
      });

      await emitRealtimePgNotify(tx, {
        type: 'HANDSHAKE_COMPLETED',
        targetUserIds: [appt.buyerId, appt.sellerId],
        appointmentId: appt.id,
        listingId: listing.id,
        listingSlug: listing.slug,
      });

      committedListingSlug = listing.slug;
      recordTelemetryEvent('appointment.completed', {
        isGiveaway: listing.isGiveaway,
        method: verifiedMethod,
      });
      outcomeTag = 'success';

      return actionOk(
        toAppointmentActorDTO({
          appointmentId: appt.id,
          newStatus: 'COMPLETED_PASSED',
          awaitingCounterpartyConfirmation: false,
          buyerConfirmedAt: finalBuyerConfirmedAt.toISOString(),
          sellerConfirmedAt: finalSellerConfirmedAt.toISOString(),
          requiresPin: false,
        })
      );
    });

    if (result.ok && committedListingSlug) {
      invalidateListingCaches(committedListingSlug);
    }

    return result;
  } finally {
    metric('campass.handshake.completed', 1, { outcome: outcomeTag });
    metric('campass.handshake.duration_ms', performance.now() - startedAt, {
      outcome: outcomeTag,
    });
  }
}

export const completeAppointmentWithHandshake =
  completeAppointmentWithHandshakeForSeller;
