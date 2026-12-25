import crypto from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import { unaccent } from '@electric-sql/pglite/contrib/unaccent';
import { and, eq, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import { NextRequest } from 'next/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { POST as telegramWebhookPost } from '@/app/api/webhooks/telegram/route';
import {
  closeDatabaseConnections,
  db,
  type AppDatabase,
} from '@/db';
import { ensureDatabaseReady } from '@/db/ensure-ready';
import { applyMigrationsToPglite } from '@/db/migrate-runner';
import * as schema from '@/db/schema';
import { DEMO_USERS, seedDatabase } from '@/db/seed';
import { resetEnvCacheForTesting } from '@/lib/env';
import type { SendEmailInput, SendEmailResult } from '@/lib/email';
import { createAppointmentInDatabase } from '@/modules/appointments/service';
import { claimFlashGiveawayInDomain } from '@/modules/catalog/giveaway-flash';
import {
  getOrCreateConversationForBuyer,
  sendChatMessageForUser,
} from '@/modules/messaging/service';
import {
  createTelegramConnectLinkForUser,
  EMAIL_CHAT_THROTTLE_DESTINATION,
  generateTelegramLinkToken,
  getNotificationStatusForUser,
  routeUserNotification,
  verifyTelegramLinkToken,
  type SendTelegramMessageInput,
  type SendTelegramMessageResult,
} from '@/modules/notifications';
import {
  dispatchPendingOutboxBatch,
  enqueueOutboxEvent,
  OUTBOX_TOPICS,
} from '@/modules/outbox';

async function createSeededPglite() {
  const pglite = new PGlite({ extensions: { pg_trgm, unaccent } });
  await applyMigrationsToPglite(pglite);
  const testDb = drizzle(pglite, { schema }) as unknown as AppDatabase;
  await seedDatabase(testDb);
  return { pglite, testDb };
}

async function createTestUser(
  testDb: AppDatabase,
  overrides: Partial<typeof schema.users.$inferInsert> = {}
): Promise<typeof schema.users.$inferSelect> {
  const id = overrides.id ?? crypto.randomUUID();
  const suffix = id.replace(/-/g, '').slice(0, 10);
  const [inserted] = await testDb
    .insert(schema.users)
    .values({
      id,
      username: overrides.username ?? `sv_${suffix}`,
      email: overrides.email ?? `sv_${suffix}@example.com`,
      fullName: overrides.fullName ?? `Sinh viên ${suffix}`,
      dateOfBirth: overrides.dateOfBirth ?? '2003-05-15',
      hanoiDistrict: overrides.hanoiDistrict ?? 'HAI_BA_TRUNG',
      primaryLandmarkId: overrides.primaryLandmarkId ?? 1,
      isEduVerified: overrides.isEduVerified ?? false,
      mannerTempCelsius: overrides.mannerTempCelsius ?? '36.5',
      trustScore: overrides.trustScore ?? 110,
      completedPassesCount: overrides.completedPassesCount ?? 1,
      ...overrides,
    })
    .returning();
  return inserted!;
}

async function createGiveawayListing(
  testDb: AppDatabase,
  params: {
    sellerId: string;
    title?: string;
    flashDropStartsAt?: Date | null;
    createdAt?: Date;
  }
): Promise<typeof schema.listings.$inferSelect> {
  const suffix = crypto.randomBytes(4).toString('hex');
  const [inserted] = await testDb
    .insert(schema.listings)
    .values({
      sellerId: params.sellerId,
      categoryId: 1,
      title: params.title ?? `Giáo trình Giải tích 0đ #${suffix}`,
      searchText: `giao trinh giai tich 0d ${suffix}`,
      slug: `giao-trinh-0d-${suffix}`,
      description: 'Tặng lại sách sạch đẹp cho bạn khóa dưới qua nhận tại cổng trường.',
      priceVnd: 0,
      isGiveaway: true,
      isNegotiable: false,
      condition: 'GOOD',
      hanoiDistrict: 'HAI_BA_TRUNG',
      landmarkId: 1,
      status: 'ACTIVE',
      flashDropStartsAt: params.flashDropStartsAt ?? null,
      createdAt:
        params.createdAt ?? new Date(Date.now() - 2 * 60 * 60 * 1000),
    })
    .returning();
  return inserted!;
}

describe('Phase E4 — Telegram 1-Tap (iPhone), Email Throttled Router & Atomic 0đ Flash-Drop', () => {
  const envSnapshot = {
    DATABASE_URL: process.env.DATABASE_URL,
    DIRECT_URL: process.env.DIRECT_URL,
    TELEGRAM_BOT_TOKEN: process.env.TELEGRAM_BOT_TOKEN,
    TELEGRAM_WEBHOOK_SECRET: process.env.TELEGRAM_WEBHOOK_SECRET,
    NEXT_PUBLIC_TELEGRAM_BOT_USERNAME:
      process.env.NEXT_PUBLIC_TELEGRAM_BOT_USERNAME,
  };

  afterEach(async () => {
    vi.restoreAllMocks();
    process.env.DATABASE_URL = envSnapshot.DATABASE_URL;
    process.env.DIRECT_URL = envSnapshot.DIRECT_URL;
    process.env.TELEGRAM_BOT_TOKEN = envSnapshot.TELEGRAM_BOT_TOKEN;
    process.env.TELEGRAM_WEBHOOK_SECRET = envSnapshot.TELEGRAM_WEBHOOK_SECRET;
    process.env.NEXT_PUBLIC_TELEGRAM_BOT_USERNAME =
      envSnapshot.NEXT_PUBLIC_TELEGRAM_BOT_USERNAME;
    resetEnvCacheForTesting();
    await closeDatabaseConnections();
  });

  it('1. generates 59-char (<=64) one-time nonce HMAC-signed Telegram link tokens and enforces fail-closed webhook security + /start & /stop', async () => {
    const userId = DEMO_USERS.minhHust.id;
    const issuedAt = new Date('2026-12-15T10:00:00.000Z');
    const { token, expiresAt } = generateTelegramLinkToken(userId, {
      now: issuedAt,
    });

    // Chính xác 59 ký tự Base64URL (44 byte gồm 8B nonce), dưới trần 64 ký tự của Telegram /start
    expect(token).toHaveLength(59);
    expect(token.length).toBeLessThanOrEqual(64);
    expect(token).toMatch(/^[A-Za-z0-9_-]{59}$/);
    expect(expiresAt.getTime() - issuedAt.getTime()).toBe(10 * 60 * 1000);

    // Xác thực hợp lệ trong hạn 10 phút
    const validRes = verifyTelegramLinkToken(token, {
      now: new Date('2026-12-15T10:09:59.000Z'),
    });
    expect(validRes.valid).toBe(true);
    if (validRes.valid) {
      expect(validRes.userId).toBe(userId);
    }

    // Từ chối khi quá hạn 10 phút
    const expiredRes = verifyTelegramLinkToken(token, {
      now: new Date('2026-12-15T10:10:01.000Z'),
    });
    expect(expiredRes).toEqual({ valid: false, reason: 'EXPIRED' });

    // Từ chối khi sửa đúng 1 byte trong payload nhị phân
    const rawBuf = Buffer.from(token, 'base64url');
    rawBuf[0] = rawBuf[0]! ^ 0x01;
    const tamperedToken = rawBuf.toString('base64url');
    const tamperedRes = verifyTelegramLinkToken(tamperedToken, {
      now: new Date('2026-12-15T10:01:00.000Z'),
    });
    expect(tamperedRes).toEqual({
      valid: false,
      reason: 'INVALID_SIGNATURE',
    });

    // Khi chưa bật bot env -> disabled
    process.env.TELEGRAM_BOT_TOKEN = '';
    process.env.NEXT_PUBLIC_TELEGRAM_BOT_USERNAME = '';
    process.env.TELEGRAM_WEBHOOK_SECRET = '';
    resetEnvCacheForTesting();
    expect(createTelegramConnectLinkForUser(userId)).toEqual({
      enabled: false,
      deepLinkUrl: null,
      expiresAtIso: null,
    });

    // Webhook fail-closed (401) khi chưa cấu hình secret
    const reqNoSecretConfig = new NextRequest(
      'http://localhost:3000/api/webhooks/telegram',
      {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-telegram-bot-api-secret-token': 'any-value',
        },
        body: JSON.stringify({ update_id: 1 }),
      }
    );
    const resNoSecretConfig = await telegramWebhookPost(reqNoSecretConfig);
    expect(resNoSecretConfig.status).toBe(401);

    // Cấu hình đủ 3 biến env Telegram + in-memory PGlite DB để kiểm thử route POST thực tế
    process.env.DATABASE_URL = 'pglite://memory';
    process.env.DIRECT_URL = 'pglite://memory';
    process.env.TELEGRAM_BOT_TOKEN = '123456:TEST_BOT_TOKEN';
    process.env.TELEGRAM_WEBHOOK_SECRET = 'super-secret-webhook-token-e4';
    process.env.NEXT_PUBLIC_TELEGRAM_BOT_USERNAME = 'CamPassHanoiBot';
    resetEnvCacheForTesting();
    await closeDatabaseConnections();
    await ensureDatabaseReady();

    const linkDto = createTelegramConnectLinkForUser(userId);
    expect(linkDto.enabled).toBe(true);
    expect(linkDto.deepLinkUrl).toMatch(
      /^https:\/\/t\.me\/CamPassHanoiBot\?start=[A-Za-z0-9_-]{59}$/
    );
    const liveToken = linkDto.deepLinkUrl!.split('?start=')[1]!;

    // Thiếu header hoặc sai secret -> 401
    const reqMissingHeader = new NextRequest(
      'http://localhost:3000/api/webhooks/telegram',
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ update_id: 2 }),
      }
    );
    expect((await telegramWebhookPost(reqMissingHeader)).status).toBe(401);

    const reqWrongSecret = new NextRequest(
      'http://localhost:3000/api/webhooks/telegram',
      {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-telegram-bot-api-secret-token': 'wrong-secret',
        },
        body: JSON.stringify({ update_id: 3 }),
      }
    );
    expect((await telegramWebhookPost(reqWrongSecret)).status).toBe(401);

    // Mock fetch gửi tin Telegram Bot API
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(
        new Response(JSON.stringify({ ok: true, result: { message_id: 77 } }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        })
      );

    // Đúng secret + lệnh /start <token> -> 200 & upsert notification_channels
    const chatId = 987654321;
    const reqStart = new NextRequest(
      'http://localhost:3000/api/webhooks/telegram',
      {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-telegram-bot-api-secret-token': 'super-secret-webhook-token-e4',
        },
        body: JSON.stringify({
          update_id: 10,
          message: {
            message_id: 101,
            chat: { id: chatId, type: 'private' },
            text: `/start ${liveToken}`,
          },
        }),
      }
    );
    const resStart = await telegramWebhookPost(reqStart);
    expect(resStart.status).toBe(200);
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    const channelsAfterStart = await db
      .select()
      .from(schema.notificationChannels)
      .where(
        and(
          eq(schema.notificationChannels.userId, userId),
          eq(schema.notificationChannels.channelType, 'TELEGRAM')
        )
      );
    expect(channelsAfterStart).toHaveLength(1);
    expect(channelsAfterStart[0]!.destination).toBe(String(chatId));
    expect(channelsAfterStart[0]!.isActive).toBe(true);

    // Strict DTO status KHÔNG lộ chatId
    const statusConnected = await getNotificationStatusForUser(userId, db);
    expect(statusConnected).toEqual({
      telegramConnected: true,
      emailThrottledEnabled: true,
    });
    expect('destination' in statusConnected).toBe(false);
    expect('chatId' in statusConnected).toBe(false);

    // Lệnh /stop -> is_active = false
    const reqStop = new NextRequest(
      'http://localhost:3000/api/webhooks/telegram',
      {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-telegram-bot-api-secret-token': 'super-secret-webhook-token-e4',
        },
        body: JSON.stringify({
          update_id: 11,
          message: {
            message_id: 102,
            chat: { id: chatId, type: 'private' },
            text: '/stop',
          },
        }),
      }
    );
    const resStop = await telegramWebhookPost(reqStop);
    expect(resStop.status).toBe(200);

    const channelsAfterStop = await db
      .select()
      .from(schema.notificationChannels)
      .where(
        and(
          eq(schema.notificationChannels.userId, userId),
          eq(schema.notificationChannels.channelType, 'TELEGRAM')
        )
      );
    expect(channelsAfterStop[0]!.isActive).toBe(false);
    expect(await getNotificationStatusForUser(userId, db)).toEqual({
      telegramConnected: false,
      emailThrottledEnabled: true,
    });
  });

  it('2. routes Telegram Priority-1 without duplicate email, throttles chat email within 2h, and never blocks APPOINTMENT_REMINDER_2H', async () => {
    const { pglite, testDb } = await createSeededPglite();
    try {
      const sellerWithTelegram = await createTestUser(testDb, {
        fullName: 'Seller Telegram',
      });
      const sellerEmailOnly = await createTestUser(testDb, {
        fullName: 'Seller Email Only',
      });
      const buyer = await createTestUser(testDb, {
        fullName: 'Buyer Chat',
      });

      // Kết nối Telegram cho sellerWithTelegram
      await testDb.insert(schema.notificationChannels).values({
        userId: sellerWithTelegram.id,
        channelType: 'TELEGRAM',
        destination: '555000111',
        isActive: true,
      });

      const listingTg = await createGiveawayListing(testDb, {
        sellerId: sellerWithTelegram.id,
        title: 'Đèn bàn học chống cận',
      });
      const listingEmail = await createGiveawayListing(testDb, {
        sellerId: sellerEmailOnly.id,
        title: 'Giá để laptop nhôm',
      });

      const convTg = await getOrCreateConversationForBuyer(
        buyer.id,
        listingTg.id,
        testDb
      );
      const convEmail = await getOrCreateConversationForBuyer(
        buyer.id,
        listingEmail.id,
        testDb
      );
      if (!convTg.ok || !convEmail.ok) {
        throw new Error('Expected conversations to open');
      }

      const emailCalls: SendEmailInput[] = [];
      const mockEmailSender = vi.fn(
        async (input: SendEmailInput): Promise<SendEmailResult> => {
          emailCalls.push(input);
          return {
            delivered: true,
            mode: 'console',
            attempts: 1,
            durationMs: 1,
          };
        }
      );

      const telegramCalls: SendTelegramMessageInput[] = [];
      const mockTelegramSender = vi.fn(
        async (
          input: SendTelegramMessageInput
        ): Promise<SendTelegramMessageResult> => {
          telegramCalls.push(input);
          return { sent: true, httpStatus: 200, messageId: 1 };
        }
      );

      // A. User có Telegram -> gửi tin chat -> nhận qua Telegram & 0 gọi email!
      const msgTg = await sendChatMessageForUser(
        buyer.id,
        {
          conversationId: convTg.data.conversationId,
          content: 'Chào bạn, đèn bàn còn không ạ?',
          messageType: 'TEXT',
        },
        testDb
      );
      expect(msgTg.ok).toBe(true);
      if (!msgTg.ok) throw new Error('Expected msgTg');

      // Xác minh idempotencyKey = 'chat-notify:' + messageId đã nằm trong outbox_events
      const outboxForMsgTg = await testDb
        .select()
        .from(schema.outboxEvents)
        .where(
          eq(
            schema.outboxEvents.idempotencyKey,
            `chat-notify:${msgTg.data.id}`
          )
        );
      expect(outboxForMsgTg).toHaveLength(1);
      expect(outboxForMsgTg[0]!.topic).toBe(
        OUTBOX_TOPICS.NEW_CHAT_MESSAGE_NOTIFY
      );

      const batchTg = await dispatchPendingOutboxBatch(testDb, {
        emailSender: mockEmailSender,
        telegramSender: mockTelegramSender,
      });
      expect(batchTg.processed).toBe(1);
      expect(telegramCalls).toHaveLength(1);
      expect(telegramCalls[0]!.chatId).toBe('555000111');
      expect(emailCalls).toHaveLength(0);

      // B. User chưa nối Telegram -> chat #1 gửi email, chat #2 trong vòng 2 giờ bị throttle (EMAIL_THROTTLED)
      // Kiểm tra luôn cửa sổ ưu tiên .edu.vn 15 phút đầu tiên tính tương đối từ listingEmail.createdAt
      const tWithinEarlyWindow = new Date(
        listingEmail.createdAt.getTime() + 5 * 60 * 1000
      );
      const blockedEarlyMsg = await sendChatMessageForUser(
        buyer.id,
        {
          conversationId: convEmail.data.conversationId,
          content: 'Mình hỏi sớm lúc mới đăng 5 phút',
          messageType: 'TEXT',
        },
        testDb,
        tWithinEarlyWindow
      );
      expect(blockedEarlyMsg.ok).toBe(false);
      if (!blockedEarlyMsg.ok) {
        expect(blockedEarlyMsg.code).toBe('FORBIDDEN');
      }

      // Sau khi qua 15 phút ưu tiên .edu.vn (tính tương đối từ listingEmail.createdAt và >= thời điểm DB hiện tại)
      const t0 = new Date(
        Math.max(
          Date.now() + 60 * 1000,
          listingEmail.createdAt.getTime() + 125 * 60 * 1000
        )
      );
      const msgEmail1 = await sendChatMessageForUser(
        buyer.id,
        {
          conversationId: convEmail.data.conversationId,
          content: 'Món giá đỡ laptop còn không bạn?',
          messageType: 'TEXT',
        },
        testDb,
        t0
      );
      expect(msgEmail1.ok).toBe(true);

      const batchEmail1 = await dispatchPendingOutboxBatch(testDb, {
        emailSender: mockEmailSender,
        telegramSender: mockTelegramSender,
        now: t0,
      });
      expect(batchEmail1.processed).toBe(1);
      expect(emailCalls).toHaveLength(1);
      expect(emailCalls[0]!.to).toBe(sellerEmailOnly.email);

      // Kiểm tra last_notified_at trên (EMAIL_PREFS, chat_throttle) đã được upsert
      const throttleRows = await testDb
        .select()
        .from(schema.notificationChannels)
        .where(
          and(
            eq(schema.notificationChannels.userId, sellerEmailOnly.id),
            eq(schema.notificationChannels.channelType, 'EMAIL_PREFS'),
            eq(
              schema.notificationChannels.destination,
              EMAIL_CHAT_THROTTLE_DESTINATION
            )
          )
        );
      expect(throttleRows).toHaveLength(1);
      expect(throttleRows[0]!.lastNotifiedAt).not.toBeNull();

      // Chat #2 sau 30 phút (vẫn trong 2 giờ) -> bị throttle, outbox vẫn PROCESSED, không gửi thêm email
      const tPlus30m = new Date(t0.getTime() + 30 * 60 * 1000);
      const directThrottleCheck = await routeUserNotification(
        {
          recipientUserId: sellerEmailOnly.id,
          topic: OUTBOX_TOPICS.NEW_CHAT_MESSAGE_NOTIFY,
          telegramText: 'Tin thứ 2',
          email: {
            to: sellerEmailOnly.email,
            tag: 'NEW_CHAT_INQUIRY',
            subject: 'Tin thứ 2',
            html: '<p>Tin 2</p>',
          },
        },
        {
          database: testDb,
          emailSender: mockEmailSender,
          telegramSender: mockTelegramSender,
          now: tPlus30m,
        }
      );
      expect(directThrottleCheck).toEqual({
        channel: 'EMAIL_THROTTLED',
        delivered: false,
      });
      expect(emailCalls).toHaveLength(1);

      const msgEmail2 = await sendChatMessageForUser(
        buyer.id,
        {
          conversationId: convEmail.data.conversationId,
          content: 'Chiều 5h gặp ở cổng trường nhé!',
          messageType: 'TEXT',
        },
        testDb,
        tPlus30m
      );
      expect(msgEmail2.ok).toBe(true);
      if (!msgEmail2.ok) throw new Error('Expected msgEmail2');

      const batchEmail2 = await dispatchPendingOutboxBatch(testDb, {
        emailSender: mockEmailSender,
        telegramSender: mockTelegramSender,
        now: tPlus30m,
      });
      expect(batchEmail2.processed).toBe(1);
      expect(emailCalls).toHaveLength(1);

      const outboxMsg2 = await testDb
        .select({ status: schema.outboxEvents.status })
        .from(schema.outboxEvents)
        .where(
          eq(
            schema.outboxEvents.idempotencyKey,
            `chat-notify:${msgEmail2.data.id}`
          )
        );
      expect(outboxMsg2[0]!.status).toBe('PROCESSED');

      // C. Riêng APPOINTMENT_REMINDER_2H luôn gửi email dù vừa nhận chat email < 2 giờ trước
      const reminderRes = await routeUserNotification(
        {
          recipientUserId: sellerEmailOnly.id,
          topic: OUTBOX_TOPICS.APPOINTMENT_REMINDER_2H,
          telegramText: 'Nhắc hẹn 2 giờ',
          email: {
            to: sellerEmailOnly.email,
            tag: 'APPOINTMENT_REMINDER',
            subject: '[CamPass] Nhắc lịch hẹn sau 2 giờ',
            html: '<p>Nhắc hẹn</p>',
          },
        },
        {
          database: testDb,
          emailSender: mockEmailSender,
          telegramSender: mockTelegramSender,
          now: tPlus30m,
        }
      );
      expect(reminderRes).toEqual({ channel: 'EMAIL', delivered: true });
      expect(emailCalls).toHaveLength(2);
      expect(emailCalls[1]!.tag).toBe('APPOINTMENT_REMINDER');
    } finally {
      await pglite.close();
    }
  });

  it('3. enforces atomic 20-user concurrency on 1 flash-drop 0đ item (1 CLAIMED, 19 ALREADY_CLAIMED) and idempotent replay', async () => {
    const { pglite, testDb } = await createSeededPglite();
    try {
      const seller = await createTestUser(testDb, { fullName: 'Người tặng' });
      const listing = await createGiveawayListing(testDb, {
        sellerId: seller.id,
        title: 'Quạt mini để bàn 0đ Giờ Vàng',
        flashDropStartsAt: null,
      });

      const contenders = await Promise.all(
        Array.from({ length: 20 }, (_, i) =>
          createTestUser(testDb, {
            fullName: `Contender ${i + 1}`,
            mannerTempCelsius: '36.5',
          })
        )
      );

      // Bắn đồng thời 20 request từ 20 user khác nhau tranh cùng 1 món 0đ
      const results = await Promise.all(
        contenders.map((user, idx) =>
          claimFlashGiveawayInDomain(testDb, {
            listingId: listing.id,
            claimerId: user.id,
            idempotencyKey: `race-claim:${listing.id}:u${idx}`,
          })
        )
      );

      const claimed = results.filter((r) => r.outcome === 'CLAIMED');
      const alreadyClaimed = results.filter(
        (r) => r.outcome === 'ALREADY_CLAIMED'
      );

      expect(claimed).toHaveLength(1);
      expect(alreadyClaimed).toHaveLength(19);

      const winnerIndex = results.findIndex((r) => r.outcome === 'CLAIMED');
      const winner = contenders[winnerIndex]!;
      const winnerRes = claimed[0]!;

      // Kiểm tra đúng 1 giveaway_claims HOLDING trong DB + listing chuyển RESERVED
      const claimsInDb = await testDb
        .select()
        .from(schema.giveawayClaims)
        .where(eq(schema.giveawayClaims.listingId, listing.id));
      expect(claimsInDb).toHaveLength(1);
      expect(claimsInDb[0]!.status).toBe('HOLDING');
      expect(claimsInDb[0]!.claimerId).toBe(winner.id);

      const [updatedListing] = await testDb
        .select({ status: schema.listings.status })
        .from(schema.listings)
        .where(eq(schema.listings.id, listing.id));
      expect(updatedListing!.status).toBe('RESERVED');

      // Chính user thắng gọi lại cùng idempotencyKey -> IDEMPOTENT_REPLAY
      const replayRes = await claimFlashGiveawayInDomain(testDb, {
        listingId: listing.id,
        claimerId: winner.id,
        idempotencyKey: `race-claim:${listing.id}:u${winnerIndex}`,
      });
      expect(replayRes.ok).toBe(true);
      expect(replayRes.outcome).toBe('IDEMPOTENT_REPLAY');
      expect(replayRes.claimId).toBe(winnerRes.claimId);
      expect(replayRes.expiresAtIso).toBe(winnerRes.expiresAtIso);
    } finally {
      await pglite.close();
    }
  });

  it('4. enforces fairness guards: manner_temp >= 34.0°C, max 2 giveaways/day UTC+7, and .edu.vn 15-min Early Access on flash_drop_starts_at', async () => {
    const { pglite, testDb } = await createSeededPglite();
    try {
      const seller = await createTestUser(testDb, { fullName: 'Seller Flash' });

      // A. Chặn user có manner_temp_celsius < 34.0°C
      const lowTempUser = await createTestUser(testDb, {
        fullName: 'Low Temp User',
        mannerTempCelsius: '33.9',
      });
      const itemLowTemp = await createGiveawayListing(testDb, {
        sellerId: seller.id,
        title: 'Bình giữ nhiệt 0đ',
      });
      const lowTempRes = await claimFlashGiveawayInDomain(testDb, {
        listingId: itemLowTemp.id,
        claimerId: lowTempUser.id,
        idempotencyKey: `low-temp:${itemLowTemp.id}`,
      });
      expect(lowTempRes.ok).toBe(false);
      expect(lowTempRes.outcome).toBe('MANNER_TEMP_TOO_LOW');

      // B. Trần công bằng 2 món 0đ/ngày theo múi giờ Asia/Ho_Chi_Minh (UTC+7)
      const regularUser = await createTestUser(testDb, {
        fullName: 'Fair User',
        mannerTempCelsius: '37.0',
      });
      const vnDayNow = new Date('2026-12-15T15:00:00.000Z'); // 22:00 UTC+7 ngày 15/12
      const twoHoursBeforeVnDayNow = new Date(
        vnDayNow.getTime() - 2 * 60 * 60 * 1000
      );
      const [g1, g2, g3] = await Promise.all([
        createGiveawayListing(testDb, {
          sellerId: seller.id,
          title: 'Món 0đ #1',
          createdAt: twoHoursBeforeVnDayNow,
        }),
        createGiveawayListing(testDb, {
          sellerId: seller.id,
          title: 'Món 0đ #2',
          createdAt: twoHoursBeforeVnDayNow,
        }),
        createGiveawayListing(testDb, {
          sellerId: seller.id,
          title: 'Món 0đ #3',
          createdAt: twoHoursBeforeVnDayNow,
        }),
      ]);

      const c1 = await claimFlashGiveawayInDomain(
        testDb,
        { listingId: g1.id, claimerId: regularUser.id, idempotencyKey: 'cap-1' },
        { now: vnDayNow }
      );
      const c2 = await claimFlashGiveawayInDomain(
        testDb,
        { listingId: g2.id, claimerId: regularUser.id, idempotencyKey: 'cap-2' },
        { now: vnDayNow }
      );
      const c3 = await claimFlashGiveawayInDomain(
        testDb,
        { listingId: g3.id, claimerId: regularUser.id, idempotencyKey: 'cap-3' },
        { now: vnDayNow }
      );

      expect(c1.outcome).toBe('CLAIMED');
      expect(c2.outcome).toBe('CLAIMED');
      expect(c3.ok).toBe(false);
      expect(c3.outcome).toBe('DAILY_GIVEAWAY_CAP_REACHED');

      // Sang 00:05 UTC+7 ngày 16/12 (17:05 UTC ngày 15/12) -> reset trần ngày mới!
      const nextVnDay = new Date('2026-12-15T17:05:00.000Z');
      const c3NextDay = await claimFlashGiveawayInDomain(
        testDb,
        {
          listingId: g3.id,
          claimerId: regularUser.id,
          idempotencyKey: 'cap-3-next-day',
        },
        { now: nextVnDay }
      );
      expect(c3NextDay.outcome).toBe('CLAIMED');

      // C. Early Access 15 phút cho .edu.vn với flash_drop_starts_at
      const dropTime = new Date('2026-12-20T13:00:00.000Z'); // 20:00 VN
      const flashItem = await createGiveawayListing(testDb, {
        sellerId: seller.id,
        title: 'Casio fx-580VN X Giờ Vàng 0đ',
        flashDropStartsAt: dropTime,
      });

      const nonEduUser = await createTestUser(testDb, {
        fullName: 'Non Edu User',
        isEduVerified: false,
      });
      const eduUser = await createTestUser(testDb, {
        fullName: 'Edu Verified Student',
        isEduVerified: true,
      });

      // Tại T - 20 phút: ngay cả .edu.vn cũng chưa được vào
      const atMinus20m = new Date(dropTime.getTime() - 20 * 60 * 1000);
      const eduTooEarly = await claimFlashGiveawayInDomain(
        testDb,
        {
          listingId: flashItem.id,
          claimerId: eduUser.id,
          idempotencyKey: 'edu-minus-20',
        },
        { now: atMinus20m }
      );
      expect(eduTooEarly.ok).toBe(false);
      expect(eduTooEarly.outcome).toBe('NOT_OPEN_YET');
      expect(eduTooEarly.opensAtIso).toBe(
        new Date(dropTime.getTime() - 15 * 60 * 1000).toISOString()
      );

      // Tại T - 10 phút: tài khoản thường bị chặn NOT_OPEN_YET (opensAtIso = dropTime), sinh viên .edu.vn được vào sớm và CLAIMED!
      const atMinus10m = new Date(dropTime.getTime() - 10 * 60 * 1000);
      const nonEduBlocked = await claimFlashGiveawayInDomain(
        testDb,
        {
          listingId: flashItem.id,
          claimerId: nonEduUser.id,
          idempotencyKey: 'non-edu-minus-10',
        },
        { now: atMinus10m }
      );
      expect(nonEduBlocked.ok).toBe(false);
      expect(nonEduBlocked.outcome).toBe('NOT_OPEN_YET');
      expect(nonEduBlocked.opensAtIso).toBe(dropTime.toISOString());

      const eduClaim = await claimFlashGiveawayInDomain(
        testDb,
        {
          listingId: flashItem.id,
          claimerId: eduUser.id,
          idempotencyKey: 'edu-minus-10',
        },
        { now: atMinus10m }
      );
      expect(eduClaim.ok).toBe(true);
      expect(eduClaim.outcome).toBe('CLAIMED');
    } finally {
      await pglite.close();
    }
  });

  it('5. auto-releases expired HOLDING claims after 15m back to ACTIVE, and protects listings converted to appointments', async () => {
    const { pglite, testDb } = await createSeededPglite();
    try {
      const seller = await createTestUser(testDb, { fullName: 'Seller Release' });
      const claimerA = await createTestUser(testDb, {
        fullName: 'Claimer Expired',
      });
      const claimerB = await createTestUser(testDb, {
        fullName: 'Claimer Converted',
      });

      const listingExpire = await createGiveawayListing(testDb, {
        sellerId: seller.id,
        title: 'Vở ghi chép 0đ (Hết hạn nhả suất)',
      });
      const listingConvert = await createGiveawayListing(testDb, {
        sellerId: seller.id,
        title: 'Áo khoác gió 0đ (Đã chốt lịch hẹn)',
      });

      // --- Kịch bản A: Giữ suất 15 phút nhưng KHÔNG đặt lịch hẹn -> hết hạn tự nhả lại ACTIVE ---
      const claimA = await claimFlashGiveawayInDomain(testDb, {
        listingId: listingExpire.id,
        claimerId: claimerA.id,
        idempotencyKey: `exp-a:${listingExpire.id}`,
      });
      expect(claimA.ok).toBe(true);
      expect(claimA.outcome).toBe('CLAIMED');

      // Tua hết hạn 15 phút trên DB để dispatcher xử lý ngay
      await testDb
        .update(schema.giveawayClaims)
        .set({ expiresAt: sql`NOW() - INTERVAL '1 minute'` })
        .where(eq(schema.giveawayClaims.id, claimA.claimId!));
      await testDb
        .update(schema.outboxEvents)
        .set({ nextRetryAt: sql`NOW() - INTERVAL '1 minute'` })
        .where(
          eq(
            schema.outboxEvents.idempotencyKey,
            `giveaway-expire:${claimA.claimId!}`
          )
        );

      const releaseBatchA = await dispatchPendingOutboxBatch(testDb);
      expect(releaseBatchA.processed).toBe(1);

      const [claimARow] = await testDb
        .select()
        .from(schema.giveawayClaims)
        .where(eq(schema.giveawayClaims.id, claimA.claimId!));
      expect(claimARow!.status).toBe('EXPIRED_RELEASED');
      expect(claimARow!.releasedAt).not.toBeNull();

      const [listingARow] = await testDb
        .select({ status: schema.listings.status })
        .from(schema.listings)
        .where(eq(schema.listings.id, listingExpire.id));
      expect(listingARow!.status).toBe('ACTIVE');

      // --- Kịch bản B: Giữ suất 15 phút VÀ đã tạo lịch hẹn -> chuyển CONVERTED_TO_APPOINTMENT, KHÔNG mở lại ACTIVE ---
      const claimB = await claimFlashGiveawayInDomain(testDb, {
        listingId: listingConvert.id,
        claimerId: claimerB.id,
        idempotencyKey: `exp-b:${listingConvert.id}`,
      });
      expect(claimB.ok).toBe(true);
      expect(claimB.outcome).toBe('CLAIMED');

      // Người giữ suất tạo lịch hẹn Safe-Spot ngay trong hạn 15 phút
      const scheduledAt = new Date(Date.now() + 3 * 60 * 60 * 1000);
      const apptRes = await createAppointmentInDatabase(
        {
          buyerId: claimerB.id,
          listingId: listingConvert.id,
          meetupLandmarkId: 1,
          meetupScheduledAt: scheduledAt,
          idempotencyKey: `appt-from-flash:${claimB.claimId!}`,
        },
        testDb
      );
      expect(apptRes.ok).toBe(true);

      const [claimBAfterAppt] = await testDb
        .select({ status: schema.giveawayClaims.status })
        .from(schema.giveawayClaims)
        .where(eq(schema.giveawayClaims.id, claimB.claimId!));
      expect(claimBAfterAppt!.status).toBe('CONVERTED_TO_APPOINTMENT');

      // Cho job GIVEAWAY_HOLD_EXPIRE_CHECK chạy sau khi quá 15 phút
      await testDb
        .update(schema.giveawayClaims)
        .set({ expiresAt: sql`NOW() - INTERVAL '2 minutes'` })
        .where(eq(schema.giveawayClaims.id, claimB.claimId!));
      await testDb
        .update(schema.outboxEvents)
        .set({ nextRetryAt: sql`NOW() - INTERVAL '2 minutes'` })
        .where(
          eq(
            schema.outboxEvents.idempotencyKey,
            `giveaway-expire:${claimB.claimId!}`
          )
        );

      // Gửi thêm 1 sự kiện kiểm tra trực tiếp nếu cần xác minh sự kiện expire của B chạy xong
      await enqueueOutboxEvent(testDb, {
        topic: OUTBOX_TOPICS.GIVEAWAY_HOLD_EXPIRE_CHECK,
        aggregateId: claimB.claimId!,
        idempotencyKey: `giveaway-expire:${claimB.claimId!}`,
        payload: { claimId: claimB.claimId!, listingId: listingConvert.id },
      });

      await dispatchPendingOutboxBatch(testDb);

      const [claimBFinal] = await testDb
        .select({ status: schema.giveawayClaims.status })
        .from(schema.giveawayClaims)
        .where(eq(schema.giveawayClaims.id, claimB.claimId!));
      expect(claimBFinal!.status).toBe('CONVERTED_TO_APPOINTMENT');

      const [listingBFinal] = await testDb
        .select({ status: schema.listings.status })
        .from(schema.listings)
        .where(eq(schema.listings.id, listingConvert.id));
      expect(listingBFinal!.status).toBe('RESERVED');
    } finally {
      await pglite.close();
    }
  });
});
