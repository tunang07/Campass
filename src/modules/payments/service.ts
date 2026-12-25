import 'server-only';

import { metric } from '@/lib/telemetry';
import { and, eq, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { db, type AppDatabase } from '@/db';
import { ensureDatabaseReady } from '@/db/ensure-ready';
import { meetupAppointments, users } from '@/db/schema';
import {
  buildUserBankAccountAad,
  decryptSensitiveText,
  encryptSensitiveText,
  isLegacyUnboundPiiV1Allowed,
} from '@/lib/crypto';
import {
  captureServerException,
  recordTelemetryEvent,
} from '@/lib/telemetry';
import { actionErr, actionOk, type ActionResult } from '@/types/actions';
import {
  findVietnamBankByBin,
  isSupportedVietnamBankBin,
  maskBankAccountNumber,
  normalizeBankAccountHolderName,
  renderVietQrP2pSvg,
  sanitizeVietQrDescription,
  VIETQR_ACCOUNT_NUMBER_REGEX,
} from './vietqr-emvco';

export const VIETQR_MEETUP_LEAD_WINDOW_MS = 2 * 60 * 60 * 1000; // Mở khóa đúng 2 giờ trước giờ hẹn

export async function getOwnPayoutBankSummaryForUser(
  userId: string,
  database: AppDatabase = db
): Promise<PayoutBankSummaryDto> {
  if (database === db) {
    await ensureDatabaseReady();
  }

  const rows = await database
    .select({
      id: users.id,
      bankBin: users.bankBin,
      bankAccountEncrypted: users.bankAccountEncrypted,
      bankAccountHolderName: users.bankAccountHolderName,
    })
    .from(users)
    .where(and(eq(users.id, userId), isNull(users.deletedAt)))
    .limit(1);

  const row = rows[0];
  if (!row) {
    return {
      hasBankConfigured: false,
      bankBin: null,
      bankShortName: null,
      maskedAccountNumber: null,
      accountHolderName: null,
    };
  }

  return buildPayoutBankSummaryFromUserRow(row);
}

export interface PayoutBankSummaryDto {
  hasBankConfigured: boolean;
  bankBin: string | null;
  bankShortName: string | null;
  maskedAccountNumber: string | null;
  accountHolderName: string | null;
}

export type MeetupVietQrUnavailableReason =
  | 'APPOINTMENT_NOT_CONFIRMED'
  | 'ZERO_PRICE_NO_TRANSFER'
  | 'UNLOCKS_2H_BEFORE_MEETUP'
  | 'SELLER_BANK_NOT_CONFIGURED';

export type MeetupVietQrDto =
  | {
      available: false;
      unlocksAtIso: string | null;
      reason: MeetupVietQrUnavailableReason;
    }
  | {
      available: true;
      qrSvg: string;
      bankShortName: string;
      accountHolderName: string | null;
      maskedAccountNumber: string;
      amountVnd: number;
      transferMemo: string;
    };

export const updateMyPayoutBankSchema = z
  .object({
    clear: z.boolean().optional().default(false),
    bankBin: z.string().trim().optional(),
    accountNumber: z.string().trim().optional(),
    accountHolderName: z.string().trim().max(80).optional(),
  })
  .superRefine((data, ctx) => {
    if (data.clear) {
      return;
    }
    if (!data.bankBin || !isSupportedVietnamBankBin(data.bankBin)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['bankBin'],
        message:
          'Vui lòng chọn ngân hàng thuộc danh sách VietQR Napas 247 được hỗ trợ.',
      });
    }
    if (
      !data.accountNumber ||
      !VIETQR_ACCOUNT_NUMBER_REGEX.test(data.accountNumber)
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['accountNumber'],
        message:
          'Số tài khoản chỉ gồm 4–19 ký tự chữ hoặc số (không khoảng trắng, không ký tự đặc biệt).',
      });
    }
  });

export type UpdateMyPayoutBankInput = z.input<typeof updateMyPayoutBankSchema>;

export const getBuyerMeetupVietQrSchema = z.object({
  appointmentId: z.string().uuid('Mã lịch hẹn không hợp lệ.'),
});

export type GetBuyerMeetupVietQrInput = z.input<
  typeof getBuyerMeetupVietQrSchema
>;

function emptyPayoutBankSummary(): PayoutBankSummaryDto {
  return {
    hasBankConfigured: false,
    bankBin: null,
    bankShortName: null,
    maskedAccountNumber: null,
    accountHolderName: null,
  };
}

/**
 * Chiếu Strict DTO tài khoản nhận tiền cho trang /dashboard/profile:
 * KHÔNG BAO GIỜ trả STK gốc đầy đủ hay ciphertext ra Client.
 */
export function buildPayoutBankSummaryFromUserRow(row: {
  id?: string;
  userId?: string;
  bankBin: string | null;
  bankAccountEncrypted: string | null;
  bankAccountHolderName: string | null;
}): PayoutBankSummaryDto {
  if (!row.bankBin || !row.bankAccountEncrypted) {
    return emptyPayoutBankSummary();
  }

  const bank = findVietnamBankByBin(row.bankBin);
  if (!bank) {
    return emptyPayoutBankSummary();
  }

  const resolvedUserId = row.id ?? row.userId;
  let maskedAccountNumber = '****';
  try {
    const plain = decryptSensitiveText(
      row.bankAccountEncrypted,
      resolvedUserId
        ? {
            aad: buildUserBankAccountAad(resolvedUserId),
            allowLegacyUnboundV1: isLegacyUnboundPiiV1Allowed(),
          }
        : undefined
    );
    maskedAccountNumber = maskBankAccountNumber(plain);
  } catch (err) {
    captureServerException(err, {
      action: 'payments.payout_bank_summary',
      stage: 'decrypt_bank_account',
      userId: resolvedUserId,
    });
    maskedAccountNumber = '****';
  }

  return {
    hasBankConfigured: true,
    bankBin: bank.bin,
    bankShortName: bank.shortName,
    maskedAccountNumber,
    accountHolderName: row.bankAccountHolderName ?? null,
  };
}

export async function getMyPayoutBankSummaryForUser(
  userId: string,
  database: AppDatabase = db
): Promise<PayoutBankSummaryDto> {
  return getOwnPayoutBankSummaryForUser(userId, database);
}

/**
 * Lưu, cập nhật hoặc xóa tài khoản nhận chuyển khoản VietQR P2P của Seller.
 * Mã hóa STK bằng AES-256-GCM trước khi lưu DB; trả Strict DTO chỉ gồm STK đã che.
 */
export async function updatePayoutBankForUser(
  userId: string,
  rawInput: UpdateMyPayoutBankInput,
  database: AppDatabase = db
): Promise<ActionResult<PayoutBankSummaryDto>> {
  const startedAt = performance.now();
  let outcome = 'error';
  let mode = 'save';

  try {
    const parsed = updateMyPayoutBankSchema.safeParse(rawInput);
    if (!parsed.success) {
      outcome = 'validation_error';
      return actionErr(
        'VALIDATION_ERROR',
        parsed.error.issues[0]?.message ??
          'Thông tin tài khoản nhận tiền chưa hợp lệ.'
      );
    }

    mode = parsed.data.clear ? 'clear' : 'save';

    const existingRows = await database
      .select({ id: users.id })
      .from(users)
      .where(and(eq(users.id, userId), isNull(users.deletedAt)))
      .limit(1);

    if (!existingRows[0]) {
      outcome = 'unauthorized';
      return actionErr('UNAUTHORIZED', 'Tài khoản không tồn tại.');
    }

    const now = new Date();

    if (parsed.data.clear) {
      await database
        .update(users)
        .set({
          bankBin: null,
          bankAccountEncrypted: null,
          bankAccountHolderName: null,
          updatedAt: now,
        })
        .where(eq(users.id, userId));

      outcome = 'success';
      recordTelemetryEvent('profile.payout_bank_cleared', {});
      return actionOk(emptyPayoutBankSummary());
    }

    const bankBin = parsed.data.bankBin!;
    const bank = findVietnamBankByBin(bankBin);
    if (!bank) {
      outcome = 'validation_error';
      return actionErr(
        'VALIDATION_ERROR',
        'Ngân hàng không thuộc danh sách VietQR Napas 247 được hỗ trợ.'
      );
    }

    const accountNumber = parsed.data.accountNumber!;
    const encryptedAccount = encryptSensitiveText(accountNumber, {
      aad: buildUserBankAccountAad(userId),
    });
    const normalizedHolder = parsed.data.accountHolderName
      ? normalizeBankAccountHolderName(parsed.data.accountHolderName)
      : '';
    const holderNameToStore =
      normalizedHolder.length > 0 ? normalizedHolder : null;

    await database
      .update(users)
      .set({
        bankBin: bank.bin,
        bankAccountEncrypted: encryptedAccount,
        bankAccountHolderName: holderNameToStore,
        updatedAt: now,
      })
      .where(eq(users.id, userId));

    outcome = 'success';
    recordTelemetryEvent('profile.payout_bank_updated', {
      bankShortName: bank.shortName,
    });

    return actionOk({
      hasBankConfigured: true,
      bankBin: bank.bin,
      bankShortName: bank.shortName,
      maskedAccountNumber: maskBankAccountNumber(accountNumber),
      accountHolderName: holderNameToStore,
    });
  } finally {
    metric('campass.payout_bank.updated', 1, { outcome, mode });
    metric('campass.payout_bank.duration_ms', performance.now() - startedAt, {
      outcome,
      mode,
    });
  }
}

export function buildMeetupTransferMemo(appointmentCode: string): string {
  const cleanCode = appointmentCode.trim().replace(/^CP[-_\s]+/i, '');
  return sanitizeVietQrDescription(`CP ${cleanCode || appointmentCode}`);
}

/**
 * Sinh VietQR P2P trực tiếp chuẩn EMVCo Napas 247 cho cuộc hẹn đã chốt (COMMUNITY_P2P_ZERO_FEE).
 * 4 điều kiện bắt buộc tại Server:
 * 1) actorUserId là Buyer hoặc Seller của lịch hẹn (người lạ -> FORBIDDEN)
 * 2) status === 'CONFIRMED_RESERVED'
 * 3) agreedReferencePriceVnd > 0 (đồ tặng 0đ không hiện QR chuyển tiền)
 * 4) now >= meetupScheduledAt - 2 giờ (chống gạ chuyển cọc sớm)
 */
export async function getBuyerMeetupVietQrForUser(params: {
  actorUserId: string;
  appointmentId: string;
  database?: AppDatabase;
  now?: Date;
}): Promise<ActionResult<MeetupVietQrDto>> {
  const startedAt = performance.now();
  let outcome = 'error';

  try {
    const parsed = getBuyerMeetupVietQrSchema.safeParse({
      appointmentId: params.appointmentId,
    });
    if (!parsed.success) {
      outcome = 'validation_error';
      return actionErr('VALIDATION_ERROR', 'Mã lịch hẹn không hợp lệ.');
    }

    const database = params.database ?? db;
    if (database === db) {
      await ensureDatabaseReady();
    }
    const now = params.now ?? new Date();

    const rows = await database
      .select({
        id: meetupAppointments.id,
        appointmentCode: meetupAppointments.appointmentCode,
        buyerId: meetupAppointments.buyerId,
        sellerId: meetupAppointments.sellerId,
        status: meetupAppointments.status,
        agreedReferencePriceVnd: meetupAppointments.agreedReferencePriceVnd,
        meetupScheduledAt: meetupAppointments.meetupScheduledAt,
        sellerBankBin: users.bankBin,
        sellerBankAccountEncrypted: users.bankAccountEncrypted,
        sellerBankAccountHolderName: users.bankAccountHolderName,
        sellerDeletedAt: users.deletedAt,
      })
      .from(meetupAppointments)
      .innerJoin(users, eq(meetupAppointments.sellerId, users.id))
      .where(eq(meetupAppointments.id, parsed.data.appointmentId))
      .limit(1);

    const row = rows[0];
    if (!row) {
      outcome = 'not_found';
      return actionErr('VALIDATION_ERROR', 'Lịch hẹn không tồn tại.');
    }

    const isBuyer = row.buyerId === params.actorUserId;
    const isSeller = row.sellerId === params.actorUserId;
    if (!isBuyer && !isSeller) {
      outcome = 'forbidden';
      return actionErr(
        'FORBIDDEN',
        'Bạn không phải thành viên tham gia lịch hẹn này.'
      );
    }

    if (row.status !== 'CONFIRMED_RESERVED') {
      outcome = 'not_confirmed';
      return actionOk({
        available: false,
        unlocksAtIso: null,
        reason: 'APPOINTMENT_NOT_CONFIRMED',
      });
    }

    if (row.agreedReferencePriceVnd <= 0) {
      outcome = 'zero_price';
      return actionOk({
        available: false,
        unlocksAtIso: null,
        reason: 'ZERO_PRICE_NO_TRANSFER',
      });
    }

    const unlocksAtMs =
      row.meetupScheduledAt.getTime() - VIETQR_MEETUP_LEAD_WINDOW_MS;
    if (now.getTime() < unlocksAtMs) {
      outcome = 'locked_too_early';
      return actionOk({
        available: false,
        unlocksAtIso: new Date(unlocksAtMs).toISOString(),
        reason: 'UNLOCKS_2H_BEFORE_MEETUP',
      });
    }

    if (
      row.sellerDeletedAt ||
      !row.sellerBankBin ||
      !row.sellerBankAccountEncrypted
    ) {
      outcome = 'seller_unconfigured';
      return actionOk({
        available: false,
        unlocksAtIso: null,
        reason: 'SELLER_BANK_NOT_CONFIGURED',
      });
    }

    const bank = findVietnamBankByBin(row.sellerBankBin);
    if (!bank) {
      outcome = 'seller_unconfigured';
      return actionOk({
        available: false,
        unlocksAtIso: null,
        reason: 'SELLER_BANK_NOT_CONFIGURED',
      });
    }

    let decryptedAccountNumber: string;
    try {
      decryptedAccountNumber = decryptSensitiveText(
        row.sellerBankAccountEncrypted,
        {
          aad: buildUserBankAccountAad(row.sellerId),
          allowLegacyUnboundV1: isLegacyUnboundPiiV1Allowed(),
        }
      ).trim();
    } catch (err) {
      captureServerException(err, {
        action: 'payments.get_buyer_meetup_vietqr',
        stage: 'decrypt_bank_account',
        userId: row.sellerId,
        extra: { appointmentId: row.id },
      });
      outcome = 'decrypt_error';
      return actionErr(
        'INTERNAL_ERROR',
        'Không thể tạo mã VietQR lúc này. Hai bên vui lòng thanh toán trực tiếp tại điểm hẹn.'
      );
    }

    if (!VIETQR_ACCOUNT_NUMBER_REGEX.test(decryptedAccountNumber)) {
      outcome = 'seller_unconfigured';
      return actionOk({
        available: false,
        unlocksAtIso: null,
        reason: 'SELLER_BANK_NOT_CONFIGURED',
      });
    }

    const transferMemo = buildMeetupTransferMemo(row.appointmentCode);
    const qrSvg = renderVietQrP2pSvg({
      bankBin: bank.bin,
      accountNumber: decryptedAccountNumber,
      amountVnd: row.agreedReferencePriceVnd,
      description: transferMemo,
    });

    const viewerRole = isBuyer ? 'BUYER' : 'SELLER';
    recordTelemetryEvent('appointment.vietqr_rendered', {
      viewerRole,
      bankShortName: bank.shortName,
    });
    outcome = 'available';

    return actionOk({
      available: true,
      qrSvg,
      bankShortName: bank.shortName,
      accountHolderName: row.sellerBankAccountHolderName ?? null,
      maskedAccountNumber: maskBankAccountNumber(decryptedAccountNumber),
      amountVnd: row.agreedReferencePriceVnd,
      transferMemo,
    });
  } finally {
    metric('campass.vietqr.requested', 1, { outcome });
    metric('campass.vietqr.duration_ms', performance.now() - startedAt, {
      outcome,
    });
  }
}
