import 'server-only';

import crypto from 'node:crypto';
import { metric } from '@/lib/telemetry';
import { and, eq, inArray, isNull, ne } from 'drizzle-orm';
import { z } from 'zod';
import { db, type AppDatabase } from '@/db';
import { ensureDatabaseReady } from '@/db/ensure-ready';
import { notificationChannels, users } from '@/db/schema';
import { timingSafeEqualStrings } from '@/lib/crypto';
import { getEnv, type ServerEnv } from '@/lib/env';
import { claimTransactionalIdempotencyKey } from '@/lib/idempotency';
import { moderateListingAsStaff } from '@/modules/moderation';

export const TELEGRAM_LINK_TOKEN_TTL_SECONDS = 10 * 60;
export const TELEGRAM_LINK_TOKEN_BYTE_LENGTH = 44;
export const TELEGRAM_LINK_TOKEN_CHAR_LENGTH = 59;
export const TELEGRAM_API_TIMEOUT_MS = 3500;
const TELEGRAM_WEBHOOK_IDEMPOTENCY_TTL_SECONDS = 24 * 60 * 60;

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const BASE64URL_59_REGEX = /^[A-Za-z0-9_-]{59}$/;

export type TelegramLinkVerifyResult =
  | {
      valid: true;
      userId: string;
      expiresAt: Date;
    }
  | {
      valid: false;
      reason: 'INVALID_FORMAT' | 'INVALID_SIGNATURE' | 'EXPIRED';
    };

export interface TelegramConnectLinkDto {
  enabled: boolean;
  deepLinkUrl: string | null;
  expiresAtIso: string | null;
}

export interface UserNotificationStatusDto {
  telegramConnected: boolean;
  emailThrottledEnabled: boolean;
}

export interface TelegramInlineKeyboardButton {
  text: string;
  callback_data: string;
}

export interface TelegramInlineKeyboardMarkup {
  inline_keyboard: TelegramInlineKeyboardButton[][];
}

export function buildTelegramModerationInlineKeyboard(
  listingId: string
): TelegramInlineKeyboardMarkup {
  return {
    inline_keyboard: [
      [
        {
          text: '✅ Khôi phục',
          callback_data: `mod:APPROVE_RESTORE:${listingId}`,
        },
        {
          text: '🙈 Tạm ẩn',
          callback_data: `mod:HIDE_LISTING:${listingId}`,
        },
        {
          text: '🗑️ Gỡ vi phạm',
          callback_data: `mod:REMOVE_VIOLATION:${listingId}`,
        },
      ],
    ],
  };
}

export interface SendTelegramMessageInput {
  chatId: string;
  text: string;
  replyMarkup?: TelegramInlineKeyboardMarkup;
  botToken?: string;
  fetchImpl?: typeof fetch;
  signal?: AbortSignal;
}

export interface SendTelegramMessageResult {
  sent: boolean;
  reason?: 'BOT_TOKEN_NOT_CONFIGURED' | 'CHAT_BLOCKED_OR_INVALID';
  httpStatus?: number;
  messageId?: number;
}

export const telegramWebhookUpdateSchema = z.object({
  update_id: z.number().int().optional(),
  message: z
    .object({
      message_id: z.number().int().optional(),
      chat: z.object({
        id: z.union([z.number().int(), z.string().regex(/^-?\d+$/)]),
        type: z.string().optional(),
      }),
      text: z.string().max(4096).optional(),
    })
    .optional(),
  callback_query: z
    .object({
      id: z.string().min(1).max(128),
      from: z.object({
        id: z.union([z.number().int(), z.string().regex(/^-?\d+$/)]),
      }),
      message: z
        .object({
          message_id: z.number().int().optional(),
          chat: z.object({
            id: z.union([z.number().int(), z.string().regex(/^-?\d+$/)]),
          }),
        })
        .optional(),
      data: z.string().max(256).optional(),
    })
    .optional(),
});

export type TelegramWebhookUpdate = z.infer<typeof telegramWebhookUpdateSchema>;

export type TelegramWebhookProcessResult =
  | { handled: true; action: 'CONNECTED'; userId: string }
  | { handled: true; action: 'DISCONNECTED' }
  | { handled: true; action: 'INVALID_TOKEN'; reason: string }
  | { handled: true; action: 'USER_NOT_AVAILABLE' }
  | { handled: true; action: 'START_WITHOUT_TOKEN' }
  | {
      handled: true;
      action: 'MODERATION_APPLIED';
      listingId: string;
      decision: 'APPROVE_RESTORE' | 'HIDE_LISTING' | 'REMOVE_VIOLATION';
    }
  | { handled: true; action: 'MODERATION_FORBIDDEN' }
  | { handled: false; action: 'IGNORED' };

function resolveTelegramLinkHmacKey(secretKeyOverride?: Buffer): Buffer {
  if (secretKeyOverride && secretKeyOverride.length >= 16) {
    return secretKeyOverride;
  }

  const env = getEnv();
  const baseHex =
    env.HMAC_SECRET_HEX && env.HMAC_SECRET_HEX.length === 64
      ? env.HMAC_SECRET_HEX
      : env.ENCRYPTION_KEY_V1_HEX;

  const derived = crypto.hkdfSync(
    'sha256',
    Buffer.from(baseHex, 'hex'),
    Buffer.from('campass-e4-telegram-link-salt', 'utf8'),
    Buffer.from('campass-telegram-start-token-v1', 'utf8'),
    32
  );
  return Buffer.from(derived);
}

function uuidTo16Bytes(userId: string): Buffer {
  const normalized = userId.trim().toLowerCase();
  if (!UUID_REGEX.test(normalized)) {
    throw new Error('userId phải đúng định dạng UUID chuẩn để tạo mã liên kết Telegram.');
  }
  const hex = normalized.replace(/-/g, '');
  return Buffer.from(hex, 'hex');
}

function bytes16ToUuid(bytes: Buffer): string {
  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

/**
 * Sinh mã liên kết Telegram 1-chạm dùng 1 lần (one-time nonce) chuẩn giới hạn <= 64 ký tự của Telegram (`/start <payload>`):
 * - Đóng gói nhị phân đúng 44 byte: 16B UUID + 4B uint32BE expiresAtUnixSec + 8B random nonce + 16B đầu HMAC-SHA256.
 * - Mã hóa Base64URL -> chính xác 59 ký tự `[A-Za-z0-9_-]` (<= 64 ký tự Telegram).
 */
export function generateTelegramLinkToken(
  userId: string,
  options?: {
    now?: Date;
    ttlSeconds?: number;
    secretKey?: Buffer;
  }
): { token: string; expiresAt: Date } {
  const now = options?.now ?? new Date();
  const ttlSeconds = Math.max(
    60,
    Math.trunc(options?.ttlSeconds ?? TELEGRAM_LINK_TOKEN_TTL_SECONDS)
  );
  const expiresAtUnixSec = Math.floor(now.getTime() / 1000) + ttlSeconds;

  const uuidBytes = uuidTo16Bytes(userId);
  const expBytes = Buffer.allocUnsafe(4);
  expBytes.writeUInt32BE(expiresAtUnixSec, 0);
  const nonceBytes = crypto.randomBytes(8);

  const payload28 = Buffer.concat([uuidBytes, expBytes, nonceBytes]);
  const key = resolveTelegramLinkHmacKey(options?.secretKey);
  const mac16 = crypto
    .createHmac('sha256', key)
    .update(payload28)
    .digest()
    .subarray(0, 16);

  const raw44 = Buffer.concat([payload28, mac16]);
  const token = raw44.toString('base64url');

  return {
    token,
    expiresAt: new Date(expiresAtUnixSec * 1000),
  };
}

/**
 * Xác thực mã liên kết Telegram 59 ký tự (44 byte kèm 8-byte nonce) bằng `crypto.timingSafeEqual` và kiểm tra hạn dùng 10 phút.
 */
export function verifyTelegramLinkToken(
  token: string,
  options?: {
    now?: Date;
    secretKey?: Buffer;
  }
): TelegramLinkVerifyResult {
  const cleanToken = token.trim();
  if (!BASE64URL_59_REGEX.test(cleanToken)) {
    return { valid: false, reason: 'INVALID_FORMAT' };
  }

  const raw = Buffer.from(cleanToken, 'base64url');
  if (
    raw.length !== TELEGRAM_LINK_TOKEN_BYTE_LENGTH ||
    raw.toString('base64url') !== cleanToken
  ) {
    return { valid: false, reason: 'INVALID_FORMAT' };
  }

  const payload28 = raw.subarray(0, 28);
  const providedMac16 = raw.subarray(28, 44);
  const key = resolveTelegramLinkHmacKey(options?.secretKey);
  const expectedMac16 = crypto
    .createHmac('sha256', key)
    .update(payload28)
    .digest()
    .subarray(0, 16);

  if (!crypto.timingSafeEqual(providedMac16, expectedMac16)) {
    return { valid: false, reason: 'INVALID_SIGNATURE' };
  }

  const expiresAtUnixSec = raw.readUInt32BE(16);
  const now = options?.now ?? new Date();
  const nowUnixSec = Math.floor(now.getTime() / 1000);
  if (nowUnixSec >= expiresAtUnixSec) {
    return { valid: false, reason: 'EXPIRED' };
  }

  const userId = bytes16ToUuid(raw.subarray(0, 16));
  return {
    valid: true,
    userId,
    expiresAt: new Date(expiresAtUnixSec * 1000),
  };
}

/**
 * Xác thực header `x-telegram-bot-api-secret-token` fail-closed bằng `crypto.timingSafeEqual`.
 */
export function verifyTelegramWebhookSecret(
  providedSecret: string | null | undefined,
  expectedSecret?: string
): boolean {
  const expected = (expectedSecret ?? getEnv().TELEGRAM_WEBHOOK_SECRET).trim();
  const provided = (providedSecret ?? '').trim();

  if (expected.length === 0 || provided.length === 0) {
    return false;
  }

  return timingSafeEqualStrings(provided, expected);
}

export function isTelegramBotConfigured(
  currentEnv: ServerEnv = getEnv()
): boolean {
  const username = currentEnv.NEXT_PUBLIC_TELEGRAM_BOT_USERNAME.trim().replace(
    /^@/,
    ''
  );
  const token = currentEnv.TELEGRAM_BOT_TOKEN.trim();
  return username.length > 0 && token.length > 0;
}

export function createTelegramConnectLinkForUser(
  userId: string,
  options?: {
    now?: Date;
    envOverride?: ServerEnv;
  }
): TelegramConnectLinkDto {
  const currentEnv = options?.envOverride ?? getEnv();
  const botUsername =
    currentEnv.NEXT_PUBLIC_TELEGRAM_BOT_USERNAME.trim().replace(/^@/, '');
  const botToken = currentEnv.TELEGRAM_BOT_TOKEN.trim();

  if (botUsername.length === 0 || botToken.length === 0) {
    return {
      enabled: false,
      deepLinkUrl: null,
      expiresAtIso: null,
    };
  }

  const { token, expiresAt } = generateTelegramLinkToken(userId, {
    now: options?.now,
  });

  return {
    enabled: true,
    deepLinkUrl: `https://t.me/${encodeURIComponent(botUsername)}?start=${token}`,
    expiresAtIso: expiresAt.toISOString(),
  };
}

export async function sendTelegramBotMessage(
  input: SendTelegramMessageInput
): Promise<SendTelegramMessageResult> {
  const botToken = (input.botToken ?? getEnv().TELEGRAM_BOT_TOKEN).trim();
  if (botToken.length === 0) {
    return {
      sent: false,
      reason: 'BOT_TOKEN_NOT_CONFIGURED',
    };
  }

  const startedAt = performance.now();
  const fetchFn = input.fetchImpl ?? fetch;
  const timeoutSignal = AbortSignal.timeout(TELEGRAM_API_TIMEOUT_MS);
  const requestSignal = input.signal
    ? AbortSignal.any([input.signal, timeoutSignal])
    : timeoutSignal;

  try {
    const response = await fetchFn(
      `https://api.telegram.org/bot${botToken}/sendMessage`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          chat_id: input.chatId,
          text: input.text,
          disable_web_page_preview: true,
          ...(input.replyMarkup ? { reply_markup: input.replyMarkup } : {}),
        }),
        signal: requestSignal,
      }
    );

    if (response.ok) {
      let messageId: number | undefined;
      try {
        const body = (await response.json()) as {
          ok?: boolean;
          result?: { message_id?: number };
        };
        messageId = body.result?.message_id;
      } catch {
        messageId = undefined;
      }
      metric('campass.notifications.telegram_send', 1, { outcome: 'sent' });
      return {
        sent: true,
        httpStatus: response.status,
        messageId,
      };
    }

    if (response.status === 403 || response.status === 400) {
      metric('campass.notifications.telegram_send', 1, {
        outcome: 'chat_blocked',
      });
      return {
        sent: false,
        reason: 'CHAT_BLOCKED_OR_INVALID',
        httpStatus: response.status,
      };
    }

    const errText = await response.text().catch(() => '');
    metric('campass.notifications.telegram_send', 1, { outcome: 'http_error' });
    throw new Error(
      `[TelegramBot] API trả mã lỗi ${response.status}: ${errText.slice(0, 200)}`
    );
  } catch (error) {
    if (
      error instanceof Error &&
      !error.message.startsWith('[TelegramBot] API trả mã lỗi')
    ) {
      metric('campass.notifications.telegram_send', 1, {
        outcome: 'network_error',
      });
    }
    throw error;
  } finally {
    metric(
      'campass.notifications.telegram_send_duration_ms',
      performance.now() - startedAt
    );
  }
}

export async function disconnectTelegramForUser(
  userId: string,
  database: AppDatabase = db
): Promise<{ disconnected: true }> {
  await database
    .update(notificationChannels)
    .set({ isActive: false })
    .where(
      and(
        eq(notificationChannels.userId, userId),
        eq(notificationChannels.channelType, 'TELEGRAM')
      )
    );

  return { disconnected: true };
}

/**
 * Trả Strict DTO trạng thái kênh thông báo — TUYỆT ĐỐI không bao giờ truy vấn hay trả về `destination` (`chatId`).
 */
export async function getNotificationStatusForUser(
  userId: string,
  database: AppDatabase = db
): Promise<UserNotificationStatusDto> {
  if (database === db) {
    await ensureDatabaseReady();
  }
  const rows = await database
    .select({
      channelType: notificationChannels.channelType,
      isActive: notificationChannels.isActive,
    })
    .from(notificationChannels)
    .where(eq(notificationChannels.userId, userId));

  const telegramConnected = rows.some(
    (row) => row.channelType === 'TELEGRAM' && row.isActive
  );
  const emailPrefRows = rows.filter((row) => row.channelType === 'EMAIL_PREFS');
  const emailThrottledEnabled =
    emailPrefRows.length === 0 || emailPrefRows.some((row) => row.isActive);

  return {
    telegramConnected,
    emailThrottledEnabled,
  };
}

export async function answerTelegramCallbackQuery(input: {
  callbackQueryId: string;
  text?: string;
  botToken?: string;
  fetchImpl?: typeof fetch;
}): Promise<void> {
  const botToken = (input.botToken ?? getEnv().TELEGRAM_BOT_TOKEN).trim();
  if (!botToken) {
    return;
  }
  const fetchFn = input.fetchImpl ?? fetch;
  try {
    await fetchFn(
      `https://api.telegram.org/bot${botToken}/answerCallbackQuery`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          callback_query_id: input.callbackQueryId,
          ...(input.text ? { text: input.text.slice(0, 180) } : {}),
        }),
        signal: AbortSignal.timeout(TELEGRAM_API_TIMEOUT_MS),
      }
    );
  } catch {
    // Non-fatal UI spinner dismissal
  }
}

export async function processTelegramWebhookUpdate(
  rawBody: unknown,
  deps?: {
    database?: AppDatabase;
    fetchImpl?: typeof fetch;
    now?: Date;
  }
): Promise<TelegramWebhookProcessResult> {
  const parsed = telegramWebhookUpdateSchema.safeParse(rawBody);
  if (!parsed.success) {
    return { handled: false, action: 'IGNORED' };
  }

  const database = deps?.database ?? db;
  if (database === db) {
    await ensureDatabaseReady();
  }
  const now = deps?.now ?? new Date();

  // CRIT-03: Khử trùng lặp nguyên tử webhook update_id & callback_query.id trên public.rate_limits (TTL 24h)
  if (typeof parsed.data.update_id === 'number') {
    const updateClaim = await claimTransactionalIdempotencyKey(database, {
      scope: 'telegram.webhook_update',
      userId: 'telegram_webhook',
      idempotencyKey: String(parsed.data.update_id),
      ttlSeconds: TELEGRAM_WEBHOOK_IDEMPOTENCY_TTL_SECONDS,
      now,
    });
    if (!updateClaim.claimed) {
      return { handled: false, action: 'IGNORED' };
    }
  }

  if (parsed.data.callback_query?.data) {
    const cb = parsed.data.callback_query;
    const cbClaim = await claimTransactionalIdempotencyKey(database, {
      scope: 'telegram.webhook_cb',
      userId: 'telegram_webhook',
      idempotencyKey: cb.id,
      ttlSeconds: TELEGRAM_WEBHOOK_IDEMPOTENCY_TTL_SECONDS,
      now,
    });
    if (!cbClaim.claimed) {
      return { handled: false, action: 'IGNORED' };
    }
    const modMatch =
      /^mod:(APPROVE_RESTORE|HIDE_LISTING|REMOVE_VIOLATION):([0-9a-f-]{36})$/i.exec(
        cb.data!.trim()
      );
    if (modMatch) {
      const decision = modMatch[1]!.toUpperCase() as
        | 'APPROVE_RESTORE'
        | 'HIDE_LISTING'
        | 'REMOVE_VIOLATION';
      const listingId = modMatch[2]!.toLowerCase();
      const senderChatId = String(cb.from.id);
      const replyChatId = cb.message ? String(cb.message.chat.id) : senderChatId;

      const staffRows = await database
        .select({
          id: users.id,
          email: users.email,
          fullName: users.fullName,
          role: users.role,
          sessionVersion: users.sessionVersion,
        })
        .from(notificationChannels)
        .innerJoin(users, eq(notificationChannels.userId, users.id))
        .where(
          and(
            eq(notificationChannels.channelType, 'TELEGRAM'),
            eq(notificationChannels.destination, senderChatId),
            eq(notificationChannels.isActive, true),
            inArray(users.role, ['ADMIN', 'MODERATOR']),
            eq(users.isBanned, false),
            isNull(users.deletedAt)
          )
        )
        .limit(1);

      const staff = staffRows[0];
      if (!staff) {
        await answerTelegramCallbackQuery({
          callbackQueryId: cb.id,
          text: 'Bạn không có quyền kiểm duyệt.',
          fetchImpl: deps?.fetchImpl,
        });
        await sendTelegramBotMessage({
          chatId: replyChatId,
          text: '⛔ Tài khoản Telegram này chưa gắn với quyền ADMIN / MODERATOR trên CamPass.',
          fetchImpl: deps?.fetchImpl,
        }).catch(() => undefined);
        return { handled: true, action: 'MODERATION_FORBIDDEN' };
      }

      const modRes = await moderateListingAsStaff(
        {
          listingId,
          decision,
          reason: `Kiểm duyệt 1-chạm qua Telegram Bot bởi ${staff.fullName}`,
        },
        {
          database,
          overrideIdentity: {
            id: staff.id,
            email: staff.email,
            source: 'native_pg',
            sessionVersion: staff.sessionVersion,
          },
        }
      );

      await answerTelegramCallbackQuery({
        callbackQueryId: cb.id,
        text: modRes.ok
          ? `Đã áp dụng ${decision}`
          : modRes.message.slice(0, 160),
        fetchImpl: deps?.fetchImpl,
      });

      await sendTelegramBotMessage({
        chatId: replyChatId,
        text: modRes.ok
          ? `✅ Đã xử lý kiểm duyệt (${decision}) cho tin ${modRes.data.slug} -> ${modRes.data.newStatus}.`
          : `⚠️ Không thể áp dụng kiểm duyệt: ${modRes.message}`,
        fetchImpl: deps?.fetchImpl,
      }).catch(() => undefined);

      return {
        handled: true,
        action: 'MODERATION_APPLIED',
        listingId,
        decision,
      };
    }
  }

  if (!parsed.data.message?.text) {
    return { handled: false, action: 'IGNORED' };
  }
  const chatId = String(parsed.data.message.chat.id);
  const text = parsed.data.message.text.trim();

  const startWithTokenMatch =
    /^\/start(?:@[A-Za-z0-9_]+)?\s+([A-Za-z0-9_-]+)$/.exec(text);
  if (startWithTokenMatch) {
    const token = startWithTokenMatch[1]!;
    const verification = verifyTelegramLinkToken(token, { now });

    if (!verification.valid) {
      await sendTelegramBotMessage({
        chatId,
        text:
          verification.reason === 'EXPIRED'
            ? 'Liên kết kích hoạt CamPass đã hết hạn (10 phút). Vui lòng quay lại trang Tài khoản trên CamPass để tạo liên kết mới.'
            : 'Mã liên kết CamPass không hợp lệ. Vui lòng mở nút "Kết nối Telegram 1 chạm" trên CamPass để thử lại.',
        fetchImpl: deps?.fetchImpl,
      }).catch(() => undefined);

      return {
        handled: true,
        action: 'INVALID_TOKEN',
        reason: verification.reason,
      };
    }

    const userRows = await database
      .select({
        id: users.id,
        fullName: users.fullName,
        isBanned: users.isBanned,
        deletedAt: users.deletedAt,
      })
      .from(users)
      .where(
        and(
          eq(users.id, verification.userId),
          eq(users.isBanned, false),
          isNull(users.deletedAt)
        )
      )
      .limit(1);

    const targetUser = userRows[0];
    if (!targetUser) {
      return { handled: true, action: 'USER_NOT_AVAILABLE' };
    }

    const tokenDigestHex = crypto
      .createHash('sha256')
      .update(token, 'utf8')
      .digest('hex');
    const remainingTtlSeconds = Math.max(
      60,
      Math.ceil((verification.expiresAt.getTime() - now.getTime()) / 1000) + 60
    );

    const txOutcome = await database.transaction(async (tx) => {
      // CRIT-03: Tiêu thụ 1 lần duy nhất mã liên kết Telegram nguyên tử trong transaction (chống Replay Takeover)
      const tokenClaim = await claimTransactionalIdempotencyKey(tx, {
        scope: 'telegram.link_token',
        userId: verification.userId,
        idempotencyKey: tokenDigestHex,
        ttlSeconds: remainingTtlSeconds,
        now,
      });

      if (!tokenClaim.claimed) {
        return { replayed: true as const };
      }

      // Vô hiệu hóa toàn bộ kênh TELEGRAM cũ của chính user và chatId trùng trên tài khoản khác
      // (1 user chỉ có đúng 1 chatId active tại một thời điểm)
      await tx
        .update(notificationChannels)
        .set({ isActive: false })
        .where(
          and(
            eq(notificationChannels.userId, targetUser.id),
            eq(notificationChannels.channelType, 'TELEGRAM')
          )
        );

      await tx
        .update(notificationChannels)
        .set({ isActive: false })
        .where(
          and(
            eq(notificationChannels.channelType, 'TELEGRAM'),
            eq(notificationChannels.destination, chatId),
            ne(notificationChannels.userId, targetUser.id)
          )
        );

      await tx
        .insert(notificationChannels)
        .values({
          userId: targetUser.id,
          channelType: 'TELEGRAM',
          destination: chatId,
          isActive: true,
        })
        .onConflictDoUpdate({
          target: [
            notificationChannels.userId,
            notificationChannels.channelType,
            notificationChannels.destination,
          ],
          set: {
            isActive: true,
          },
        });

      return { replayed: false as const };
    });

    if (txOutcome.replayed) {
      await sendTelegramBotMessage({
        chatId,
        text: 'Liên kết kích hoạt CamPass này đã được sử dụng hoặc hết hạn. Vui lòng quay lại trang Tài khoản trên CamPass để tạo liên kết mới.',
        fetchImpl: deps?.fetchImpl,
      }).catch(() => undefined);

      return {
        handled: true,
        action: 'INVALID_TOKEN',
        reason: 'REPLAYED',
      };
    }

    await sendTelegramBotMessage({
      chatId,
      text: `Chào ${targetUser.fullName}! Bạn đã bật thành công thông báo CamPass tức thì trên Telegram (hỗ trợ iPhone). Gửi /stop bất cứ lúc nào để tắt.`,
      fetchImpl: deps?.fetchImpl,
    }).catch(() => undefined);

    return {
      handled: true,
      action: 'CONNECTED',
      userId: targetUser.id,
    };
  }

  if (/^\/start(?:@[A-Za-z0-9_]+)?$/.test(text)) {
    await sendTelegramBotMessage({
      chatId,
      text: 'Để kết nối tài khoản CamPass, hãy vào mục Tài khoản trên CamPass và bấm "Kết nối Telegram 1 chạm".',
      fetchImpl: deps?.fetchImpl,
    }).catch(() => undefined);

    return { handled: true, action: 'START_WITHOUT_TOKEN' };
  }

  if (/^\/stop(?:@[A-Za-z0-9_]+)?(?:\s.*)?$/.test(text)) {
    await database
      .update(notificationChannels)
      .set({ isActive: false })
      .where(
        and(
          eq(notificationChannels.channelType, 'TELEGRAM'),
          eq(notificationChannels.destination, chatId)
        )
      );

    await sendTelegramBotMessage({
      chatId,
      text: 'Bạn đã tắt thông báo CamPass qua Telegram. Bạn có thể bật lại bất cứ lúc nào trong trang Tài khoản CamPass.',
      fetchImpl: deps?.fetchImpl,
    }).catch(() => undefined);

    return { handled: true, action: 'DISCONNECTED' };
  }

  return { handled: false, action: 'IGNORED' };
}
