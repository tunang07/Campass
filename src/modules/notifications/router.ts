import 'server-only';

import { metric } from '@/lib/telemetry';
import { and, eq } from 'drizzle-orm';
import { db, type AppDatabase } from '@/db';
import { authAccounts, notificationChannels, users } from '@/db/schema';
import {
  sendTransactionalEmail,
  type SendEmailInput,
} from '@/lib/email';
import {
  sendTelegramBotMessage,
  type SendTelegramMessageInput,
  type SendTelegramMessageResult,
} from './telegram';

export const EMAIL_CHAT_THROTTLE_WINDOW_MS = 2 * 60 * 60 * 1000;
export const EMAIL_CHAT_THROTTLE_DESTINATION = 'chat_throttle';

export type RoutableNotificationTopic =
  | 'NEW_CHAT_MESSAGE_NOTIFY'
  | 'PRICE_OFFER_RECEIVED'
  | 'WANTED_PITCH_RECEIVED'
  | 'APPOINTMENT_REMINDER_2H'
  | 'APPOINTMENT_NOTIFY'
  | 'WISHLIST_MATCH';

export type NotificationDeliveryChannel =
  | 'TELEGRAM'
  | 'EMAIL'
  | 'EMAIL_THROTTLED'
  | 'SKIPPED';

export type TelegramMessageSender = (
  input: SendTelegramMessageInput
) => Promise<SendTelegramMessageResult>;

export interface RouteUserNotificationInput {
  recipientUserId: string;
  topic: RoutableNotificationTopic;
  telegramText: string;
  email: SendEmailInput;
}

export interface RouteUserNotificationResult {
  channel: NotificationDeliveryChannel;
  delivered: boolean;
}

export interface NotificationRouterDeps {
  database?: AppDatabase;
  emailSender?: typeof sendTransactionalEmail;
  telegramSender?: TelegramMessageSender;
  fetchImpl?: typeof fetch;
  signal?: AbortSignal;
  now?: Date;
}

/**
 * Router thông báo đa kênh thống nhất (Cứu iPhone + Bảo vệ trần 400 email/ngày):
 * - Ưu tiên 1 (Telegram — 0đ vô hạn): nếu người nhận có kênh TELEGRAM đang `is_active = true`,
 *   gửi qua Telegram Bot API (`AbortSignal.timeout(3500)`). Khi gửi thành công, KHÔNG gửi email trùng.
 * - Ưu tiên 2 (Email Throttled): khi chưa nối Telegram:
 *   - Với `NEW_CHAT_MESSAGE_NOTIFY`: kiểm tra `last_notified_at` trên `(EMAIL_PREFS, chat_throttle)`.
 *     Nếu đã gửi email thông báo chat trong vòng 2 giờ gần nhất -> trả `{ channel: 'EMAIL_THROTTLED' }`.
 *   - Khi gửi email thành công: upsert cập nhật `last_notified_at = NOW()`.
 *   - Riêng `APPOINTMENT_REMINDER_2H`: luôn gửi email nếu chưa có Telegram, không bị chặn bởi bộ lọc 2 giờ.
 */
export async function routeUserNotification(
  input: RouteUserNotificationInput,
  deps?: NotificationRouterDeps
): Promise<RouteUserNotificationResult> {
  const database = deps?.database ?? db;
  const emailSender = deps?.emailSender ?? sendTransactionalEmail;
  const telegramSender = deps?.telegramSender ?? sendTelegramBotMessage;
  const now = deps?.now ?? new Date();

  // 1. Ưu tiên 1: Kênh Telegram 0đ vô hạn
  const telegramRows = await database
    .select({
      id: notificationChannels.id,
      destination: notificationChannels.destination,
    })
    .from(notificationChannels)
    .where(
      and(
        eq(notificationChannels.userId, input.recipientUserId),
        eq(notificationChannels.channelType, 'TELEGRAM'),
        eq(notificationChannels.isActive, true)
      )
    )
    .limit(1);

  const activeTelegram = telegramRows[0];
  if (activeTelegram) {
    const tgResult = await telegramSender({
      chatId: activeTelegram.destination,
      text: input.telegramText,
      fetchImpl: deps?.fetchImpl,
      signal: deps?.signal,
    });

    if (tgResult.sent) {
      await database
        .update(notificationChannels)
        .set({ lastNotifiedAt: now })
        .where(eq(notificationChannels.id, activeTelegram.id));

      metric('campass.notifications.routed', 1, {
        topic: input.topic,
        channel: 'TELEGRAM',
      });
      return {
        channel: 'TELEGRAM',
        delivered: true,
      };
    }

    if (tgResult.reason === 'CHAT_BLOCKED_OR_INVALID') {
      await database
        .update(notificationChannels)
        .set({ isActive: false })
        .where(eq(notificationChannels.id, activeTelegram.id));
    }
  }

  // 2. Ưu tiên 2: Khóa 0% Hard-Bounce Email cho tài khoản Native tự chủ chưa xác thực email
  //    Chỉ gửi email khi: (a) người dùng đã xác thực .edu.vn (ưu tiên gửi vào eduEmail),
  //    hoặc (b) người dùng đã có emailVerifiedAt, hoặc (c) tài khoản legacy không thuộc auth_accounts.
  let effectiveRecipientEmail = input.email.to;
  const [userRows, nativeAuthRows] = await Promise.all([
    database
      .select({
        isEduVerified: users.isEduVerified,
        eduEmail: users.eduEmail,
        emailVerifiedAt: users.emailVerifiedAt,
      })
      .from(users)
      .where(eq(users.id, input.recipientUserId))
      .limit(1),
    database
      .select({ id: authAccounts.id })
      .from(authAccounts)
      .where(eq(authAccounts.id, input.recipientUserId))
      .limit(1),
  ]);

  const recipientProfile = userRows[0];
  const isNativeAccount = nativeAuthRows.length > 0;
  if (isNativeAccount && recipientProfile) {
    if (recipientProfile.emailVerifiedAt === null) {
      if (recipientProfile.isEduVerified && recipientProfile.eduEmail) {
        effectiveRecipientEmail = recipientProfile.eduEmail;
      } else {
        metric('campass.notifications.routed', 1, {
          topic: input.topic,
          channel: 'SKIPPED_UNVERIFIED_EMAIL',
        });
        return {
          channel: 'SKIPPED',
          delivered: false,
        };
      }
    }
  }

  // 3. Ưu tiên 3: Email Throttled (bảo vệ trần 400 email/ngày)
  const isChatMessage = input.topic === 'NEW_CHAT_MESSAGE_NOTIFY';
  if (isChatMessage) {
    const prefRows = await database
      .select({
        isActive: notificationChannels.isActive,
        lastNotifiedAt: notificationChannels.lastNotifiedAt,
      })
      .from(notificationChannels)
      .where(
        and(
          eq(notificationChannels.userId, input.recipientUserId),
          eq(notificationChannels.channelType, 'EMAIL_PREFS'),
          eq(notificationChannels.destination, EMAIL_CHAT_THROTTLE_DESTINATION)
        )
      )
      .limit(1);

    const pref = prefRows[0];
    if (pref && !pref.isActive) {
      metric('campass.notifications.routed', 1, {
        topic: input.topic,
        channel: 'SKIPPED',
      });
      return {
        channel: 'SKIPPED',
        delivered: false,
      };
    }

    if (
      pref?.lastNotifiedAt &&
      now.getTime() - pref.lastNotifiedAt.getTime() <
        EMAIL_CHAT_THROTTLE_WINDOW_MS
    ) {
      metric('campass.notifications.routed', 1, {
        topic: input.topic,
        channel: 'EMAIL_THROTTLED',
      });
      return {
        channel: 'EMAIL_THROTTLED',
        delivered: false,
      };
    }
  }

  const emailRes = await emailSender(
    {
      ...input.email,
      to: effectiveRecipientEmail,
    },
    {
      database,
      maxAttempts: 1,
      ...(deps?.signal ? { signal: deps.signal } : {}),
    }
  );

  if (emailRes.delivered) {
    const skipChatThrottleStamp =
      input.topic === 'APPOINTMENT_REMINDER_2H' ||
      input.topic === 'APPOINTMENT_NOTIFY' ||
      input.topic === 'WISHLIST_MATCH';
    if (!skipChatThrottleStamp) {
      await database
        .insert(notificationChannels)
        .values({
          userId: input.recipientUserId,
          channelType: 'EMAIL_PREFS',
          destination: EMAIL_CHAT_THROTTLE_DESTINATION,
          isActive: true,
          lastNotifiedAt: now,
        })
        .onConflictDoUpdate({
          target: [
            notificationChannels.userId,
            notificationChannels.channelType,
            notificationChannels.destination,
          ],
          set: {
            lastNotifiedAt: now,
          },
        });
    }

    metric('campass.notifications.routed', 1, {
      topic: input.topic,
      channel: 'EMAIL',
    });
    return {
      channel: 'EMAIL',
      delivered: true,
    };
  }

  metric('campass.notifications.routed', 1, {
    topic: input.topic,
    channel: 'SKIPPED',
  });
  return {
    channel: 'SKIPPED',
    delivered: false,
  };
}
