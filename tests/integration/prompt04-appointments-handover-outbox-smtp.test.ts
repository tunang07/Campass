import { PGlite } from '@electric-sql/pglite';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import { unaccent } from '@electric-sql/pglite/contrib/unaccent';
import { and, eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import nodemailer, { type Transporter } from 'nodemailer';
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import type { AppDatabase } from '@/db';
import { applyMigrationsToPglite } from '@/db/migrate-runner';
import * as schema from '@/db/schema';
import { DEMO_USERS, seedDatabase } from '@/db/seed';
import {
  clearConsoleEmailsForTesting,
  clearEmailDeliveryLogsForTesting,
  closeSmtpTransportPool,
  getSmtpTransportPoolStateForTesting,
  sendTransactionalEmail,
  type SendEmailInput,
  type SendEmailResult,
} from '@/lib/email';
import { resetEnvCacheForTesting } from '@/lib/env';
import { completeAppointmentWithHandshake } from '@/modules/appointments';
import {
  dispatchPendingOutboxBatch,
  enqueueOutboxEvent,
  OUTBOX_TOPICS,
} from '@/modules/outbox';
import {
  createAppointmentInDatabase,
  getAppointmentDetailForParticipant,
  transitionAppointmentState,
} from '@/modules/appointments';
import { dispatchUpcomingAppointmentReminders } from '@/modules/appointments';
import { submitPriceOfferForBuyer } from '@/modules/catalog';

describe('Prompt 04 Integration — Unified T-2h Handover, FLAG_NO_SHOW Forfeiture, 0đ Zombie Recovery, Telegram-First Outbox & Singleton Pooled OCI SMTP', () => {
  let pglite: PGlite;
  let testDb: AppDatabase;

  beforeAll(async () => {
    pglite = new PGlite({ extensions: { pg_trgm, unaccent } });
    testDb = drizzle(pglite, { schema }) as unknown as AppDatabase;
    await applyMigrationsToPglite(pglite);
    await seedDatabase(testDb);
  }, 45_000);

  afterAll(async () => {
    await pglite?.close();
  });

  afterEach(() => {
    closeSmtpTransportPool();
    clearConsoleEmailsForTesting();
    clearEmailDeliveryLogsForTesting();
    resetEnvCacheForTesting();
    vi.restoreAllMocks();
  });

  it('Test 1: enforces T-2h PIN secrecy gate and accepts both 60s HMAC fallbackCode6 and static 6-digit PIN in completeAppointmentWithHandshake with 0 failed attempts', async () => {
    const baseNow = new Date('2026-12-18T02:00:00.000Z'); // 09:00 VN
    const scheduledPlus6h = new Date(baseNow.getTime() + 6 * 60 * 60 * 1000); // 15:00 VN

    const activeListings = await testDb
      .select()
      .from(schema.listings)
      .where(
        and(
          eq(schema.listings.status, 'ACTIVE'),
          eq(schema.listings.isGiveaway, false)
        )
      )
      .limit(2);

    const listing1 = activeListings[0]!;
    const listing2 = activeListings[1]!;
    const buyer1Id =
      listing1.sellerId === DEMO_USERS.linhFpt.id
        ? DEMO_USERS.minhHust.id
        : DEMO_USERS.linhFpt.id;

    // 1. Tạo và chốt lịch hẹn #1 cách hiện tại +6 giờ
    const created1 = await createAppointmentInDatabase(
      {
        buyerId: buyer1Id,
        listingId: listing1.id,
        meetupLandmarkId: 1,
        meetupScheduledAt: scheduledPlus6h,
        idempotencyKey: 'p04-test1-appt-1',
      },
      testDb,
      baseNow
    );
    expect(created1.ok).toBe(true);
    if (!created1.ok) return;

    const accepted1 = await transitionAppointmentState({
      actorUserId: listing1.sellerId,
      appointmentId: created1.data.appointmentId,
      transition: 'ACCEPT_RESERVE',
      database: testDb,
      now: baseNow,
    });
    expect(accepted1.ok).toBe(true);

    // Trước ngưỡng T - 2h (+6h): Buyer KHÔNG được nhận mã PIN tĩnh hay QR sớm
    const detailBeforeWindow = await getAppointmentDetailForParticipant(
      buyer1Id,
      created1.data.appointmentId,
      testDb,
      baseNow
    );
    expect(detailBeforeWindow).not.toBeNull();
    expect(detailBeforeWindow?.buyerHandoverPinToReadInPerson).toBeNull();
    expect(detailBeforeWindow?.buyerHandshakeQr).toBeNull();

    // Bước vào khung T - 1h: mở cả QR 60s (fallbackCode6) và PIN 6 số
    const atTMinus1h = new Date(scheduledPlus6h.getTime() - 60 * 60 * 1000);
    const detailInWindow1 = await getAppointmentDetailForParticipant(
      buyer1Id,
      created1.data.appointmentId,
      testDb,
      atTMinus1h
    );
    expect(detailInWindow1?.buyerHandoverPinToReadInPerson).toMatch(/^\d{6}$/);
    expect(detailInWindow1?.buyerHandshakeQr?.fallbackCode6).toMatch(/^\d{6}$/);

    // Nhánh A: Seller hoàn tất bằng mã dự phòng HMAC 60s `fallbackCode6`
    const dynamicCode6 = detailInWindow1!.buyerHandshakeQr!.fallbackCode6;
    const doneByHmacCode = await completeAppointmentWithHandshake({
      actorUserId: listing1.sellerId,
      appointmentId: created1.data.appointmentId,
      handshakeInput: dynamicCode6,
      database: testDb,
      now: atTMinus1h,
    });
    expect(doneByHmacCode.ok).toBe(true);
    if (doneByHmacCode.ok) {
      expect(doneByHmacCode.data.newStatus).toBe('COMPLETED_PASSED');
    }

    const [appt1After] = await testDb
      .select()
      .from(schema.meetupAppointments)
      .where(eq(schema.meetupAppointments.id, created1.data.appointmentId));
    expect(appt1After?.status).toBe('COMPLETED_PASSED');
    expect(appt1After?.pinFailedAttempts).toBe(0);

    // Nhánh B: Tạo lịch hẹn #2 trong khung T - 1h và hoàn tất qua `completeAppointmentWithHandshake` bằng Mã PIN 6 số của cuộc hẹn
    const buyer2Id =
      listing2.sellerId === DEMO_USERS.linhFpt.id
        ? DEMO_USERS.minhHust.id
        : DEMO_USERS.linhFpt.id;

    const created2 = await createAppointmentInDatabase(
      {
        buyerId: buyer2Id,
        listingId: listing2.id,
        meetupLandmarkId: 1,
        meetupScheduledAt: scheduledPlus6h,
        idempotencyKey: 'p04-test1-appt-2',
      },
      testDb,
      baseNow
    );
    expect(created2.ok).toBe(true);
    if (!created2.ok) return;

    await transitionAppointmentState({
      actorUserId: listing2.sellerId,
      appointmentId: created2.data.appointmentId,
      transition: 'ACCEPT_RESERVE',
      database: testDb,
      now: baseNow,
    });

    const detailInWindow2 = await getAppointmentDetailForParticipant(
      buyer2Id,
      created2.data.appointmentId,
      testDb,
      atTMinus1h
    );
    const staticAppointmentPin6 =
      detailInWindow2?.buyerHandoverPinToReadInPerson ?? '';
    expect(staticAppointmentPin6).toMatch(/^\d{6}$/);

    const doneByStaticPin = await completeAppointmentWithHandshake({
      actorUserId: listing2.sellerId,
      appointmentId: created2.data.appointmentId,
      handshakeInput: staticAppointmentPin6,
      database: testDb,
      now: atTMinus1h,
    });
    expect(doneByStaticPin.ok).toBe(true);
    if (doneByStaticPin.ok) {
      expect(doneByStaticPin.data.newStatus).toBe('COMPLETED_PASSED');
    }

    const [appt2After] = await testDb
      .select()
      .from(schema.meetupAppointments)
      .where(eq(schema.meetupAppointments.id, created2.data.appointmentId));
    expect(appt2After?.status).toBe('COMPLETED_PASSED');
    expect(appt2After?.pinFailedAttempts).toBe(0);
  });

  it('Test 2: forfeits offender CamCoin stake, refunds reporter stake (+15), penalizes -2.5°C, unlocks listing to ACTIVE, and enqueues APPOINTMENT_NOTIFY on FLAG_NO_SHOW', async () => {
    const tCreate = new Date('2026-12-18T03:00:00.000Z');
    const tMeetup = new Date('2026-12-18T06:00:00.000Z'); // 13:00 VN
    const tAfterMeetup = new Date('2026-12-18T06:30:00.000Z');

    const [targetListing] = await testDb
      .select()
      .from(schema.listings)
      .where(
        and(
          eq(schema.listings.status, 'ACTIVE'),
          eq(schema.listings.isGiveaway, false)
        )
      )
      .limit(1);
    expect(targetListing).toBeDefined();
    const listing = targetListing!;

    const sellerId = listing.sellerId;
    const buyerId =
      sellerId === DEMO_USERS.linhFpt.id
        ? DEMO_USERS.minhHust.id
        : DEMO_USERS.linhFpt.id;

    await testDb
      .update(schema.users)
      .set({
        camcoinBalance: 100,
        camcoinStaked: 0,
        mannerTempCelsius: '36.5',
      })
      .where(eq(schema.users.id, sellerId));
    await testDb
      .update(schema.users)
      .set({
        camcoinBalance: 100,
        camcoinStaked: 0,
        mannerTempCelsius: '36.5',
      })
      .where(eq(schema.users.id, buyerId));

    const created = await createAppointmentInDatabase(
      {
        buyerId,
        listingId: listing.id,
        meetupLandmarkId: 1,
        meetupScheduledAt: tMeetup,
        stakeCamCoin: true,
        idempotencyKey: 'p04-test2-noshow-stake',
      },
      testDb,
      tCreate
    );
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    const accepted = await transitionAppointmentState({
      actorUserId: sellerId,
      appointmentId: created.data.appointmentId,
      transition: 'ACCEPT_RESERVE',
      enableCamCoinStakeOnAccept: true,
      database: testDb,
      now: tCreate,
    });
    expect(accepted.ok).toBe(true);

    const [buyerLocked] = await testDb
      .select()
      .from(schema.users)
      .where(eq(schema.users.id, buyerId));
    const [sellerLocked] = await testDb
      .select()
      .from(schema.users)
      .where(eq(schema.users.id, sellerId));
    expect(buyerLocked?.camcoinBalance).toBe(85);
    expect(buyerLocked?.camcoinStaked).toBe(15);
    expect(sellerLocked?.camcoinBalance).toBe(85);
    expect(sellerLocked?.camcoinStaked).toBe(15);

    // Seller Check-in tại điểm hẹn lúc T - 5p rồi báo cáo Buyer bùng hẹn sau T + 30p (>= 20p ân hạn)
    const sellerCheckIn = await transitionAppointmentState({
      actorUserId: sellerId,
      appointmentId: created.data.appointmentId,
      transition: 'CHECK_IN_AT_SPOT',
      database: testDb,
      now: new Date(tMeetup.getTime() - 5 * 60 * 1000),
    });
    expect(sellerCheckIn.ok).toBe(true);

    // Seller báo cáo Buyer bùng hẹn sau giờ hẹn
    const flagged = await transitionAppointmentState({
      actorUserId: sellerId,
      appointmentId: created.data.appointmentId,
      transition: 'FLAG_NO_SHOW',
      database: testDb,
      now: tAfterMeetup,
    });
    expect(flagged.ok).toBe(true);
    if (flagged.ok) {
      expect(flagged.data.newStatus).toBe('NO_SHOW_FLAGGED');
    }

    const [buyerAfter] = await testDb
      .select()
      .from(schema.users)
      .where(eq(schema.users.id, buyerId));
    const [sellerAfter] = await testDb
      .select()
      .from(schema.users)
      .where(eq(schema.users.id, sellerId));
    const [listingAfter] = await testDb
      .select()
      .from(schema.listings)
      .where(eq(schema.listings.id, listing.id));
    const notifyEvents = await testDb
      .select()
      .from(schema.outboxEvents)
      .where(
        and(
          eq(schema.outboxEvents.topic, OUTBOX_TOPICS.APPOINTMENT_NOTIFY),
          eq(schema.outboxEvents.aggregateId, created.data.appointmentId)
        )
      );

    expect(Number(buyerAfter?.mannerTempCelsius)).toBeCloseTo(34.0, 1);
    expect(buyerAfter?.camcoinStaked).toBe(0);
    expect(buyerAfter?.camcoinBalance).toBe(85);

    expect(sellerAfter?.camcoinStaked).toBe(0);
    expect(sellerAfter?.camcoinBalance).toBe(100);

    expect(listingAfter?.status).toBe('ACTIVE');
    const noShowOutbox = notifyEvents.find(
      (ev) => ev.payload.eventType === 'NO_SHOW'
    );
    expect(noShowOutbox).toBeDefined();
  });

  it('Test 3: recovers 0đ Flash-Drop giveaway listing from zombie RESERVED on CANCEL_EARLY (PENDING_ACCEPT) so a second student can claim immediately', async () => {
    const now = new Date('2026-12-18T04:00:00.000Z');
    const scheduledAt = new Date('2026-12-18T08:00:00.000Z');

    const [giveawayItem] = await testDb
      .insert(schema.listings)
      .values({
        sellerId: DEMO_USERS.minhHust.id,
        categoryId: 1,
        title: 'Tặng Giáo Trình Giải Tích 1 Bách Khoa 0đ',
        searchText: 'tang giao trinh giai tich 1 bach khoa 0d',
        slug: 'tang-giao-trinh-giai-tich-1-p04-test3',
        description: 'Tặng lại cho khóa dưới cần ôn thi cuối kỳ',
        priceVnd: 0,
        isGiveaway: true,
        isNegotiable: false,
        condition: 'GOOD',
        hanoiDistrict: 'HAI_BA_TRUNG',
        landmarkId: 1,
        images: [],
        status: 'ACTIVE',
        createdAt: new Date(now.getTime() - 60 * 60 * 1000),
        updatedAt: now,
      })
      .returning();
    expect(giveawayItem).toBeDefined();
    const item = giveawayItem!;

    // Sinh viên 1 (Linh FPT) bấm nhận giữ suất Flash-Drop 0đ -> listings.status = 'RESERVED' + giveaway_claims = 'HOLDING'
    await testDb
      .update(schema.listings)
      .set({ status: 'RESERVED', updatedAt: now })
      .where(eq(schema.listings.id, item.id));

    const [claim1] = await testDb
      .insert(schema.giveawayClaims)
      .values({
        listingId: item.id,
        claimerId: DEMO_USERS.linhFpt.id,
        idempotencyKey: 'p04-flash-claim-student-1',
        status: 'HOLDING',
        expiresAt: new Date(now.getTime() + 15 * 60 * 1000),
        createdAt: now,
      })
      .returning();
    expect(claim1).toBeDefined();

    // Chuyển tiếp thành lịch hẹn PENDING_ACCEPT -> giveaway_claims chuyển sang CONVERTED_TO_APPOINTMENT
    const appt1 = await createAppointmentInDatabase(
      {
        buyerId: DEMO_USERS.linhFpt.id,
        listingId: item.id,
        meetupLandmarkId: 1,
        meetupScheduledAt: scheduledAt,
        idempotencyKey: 'p04-giveaway-appt-student-1',
      },
      testDb,
      now
    );
    expect(appt1.ok).toBe(true);
    if (!appt1.ok) return;

    const [convertedClaim] = await testDb
      .select()
      .from(schema.giveawayClaims)
      .where(eq(schema.giveawayClaims.id, claim1!.id));
    expect(convertedClaim?.status).toBe('CONVERTED_TO_APPOINTMENT');

    // Sinh viên 1 bấm CANCEL_EARLY ngay khi lịch hẹn đang ở PENDING_ACCEPT
    const cancelled = await transitionAppointmentState({
      actorUserId: DEMO_USERS.linhFpt.id,
      appointmentId: appt1.data.appointmentId,
      transition: 'CANCEL_EARLY',
      database: testDb,
      now,
    });
    expect(cancelled.ok).toBe(true);

    const [unlockedListing] = await testDb
      .select()
      .from(schema.listings)
      .where(eq(schema.listings.id, item.id));
    const [releasedClaim] = await testDb
      .select()
      .from(schema.giveawayClaims)
      .where(eq(schema.giveawayClaims.id, claim1!.id));

    expect(unlockedListing?.status).toBe('ACTIVE');
    expect(releasedClaim?.status).toBe('CANCELLED');
    expect(releasedClaim?.releasedAt).not.toBeNull();

    // Sinh viên thứ 2 khác Sinh viên 1 và Seller có thể giữ suất 0đ nguyên tử và tạo lịch hẹn mới ngay lập tức!
    const candidateBuyers = await testDb
      .select({ id: schema.users.id })
      .from(schema.users)
      .where(eq(schema.users.isBanned, false));
    const secondStudent = candidateBuyers.find(
      (u) =>
        u.id !== DEMO_USERS.minhHust.id && u.id !== DEMO_USERS.linhFpt.id
    );
    expect(secondStudent).toBeDefined();
    const secondStudentId = secondStudent!.id;

    const lockedForSecond = await testDb
      .update(schema.listings)
      .set({ status: 'RESERVED', updatedAt: now })
      .where(
        and(
          eq(schema.listings.id, item.id),
          eq(schema.listings.status, 'ACTIVE')
        )
      )
      .returning({ id: schema.listings.id });
    expect(lockedForSecond).toHaveLength(1);

    const [claim2] = await testDb
      .insert(schema.giveawayClaims)
      .values({
        listingId: item.id,
        claimerId: secondStudentId,
        idempotencyKey: 'p04-flash-claim-student-2',
        status: 'HOLDING',
        expiresAt: new Date(now.getTime() + 15 * 60 * 1000),
        createdAt: now,
      })
      .returning();
    expect(claim2?.status).toBe('HOLDING');

    const appt2 = await createAppointmentInDatabase(
      {
        buyerId: secondStudentId,
        listingId: item.id,
        meetupLandmarkId: 1,
        meetupScheduledAt: scheduledAt,
        idempotencyKey: 'p04-giveaway-appt-student-2',
      },
      testDb,
      now
    );
    expect(appt2.ok).toBe(true);
    if (!appt2.ok) return;

    // Đồng thời kiểm chứng hủy muộn (< 2h trước giờ hẹn) trên lịch CONFIRMED_RESERVED kích hoạt phạt LATE_CANCEL (-0.8°C)
    await testDb
      .update(schema.users)
      .set({ mannerTempCelsius: '36.5' })
      .where(eq(schema.users.id, secondStudentId));

    const accepted2 = await transitionAppointmentState({
      actorUserId: DEMO_USERS.minhHust.id,
      appointmentId: appt2.data.appointmentId,
      transition: 'ACCEPT_RESERVE',
      database: testDb,
      now,
    });
    expect(accepted2.ok).toBe(true);

    const tLateCancel = new Date(scheduledAt.getTime() - 45 * 60 * 1000);
    const lateCancelled = await transitionAppointmentState({
      actorUserId: secondStudentId,
      appointmentId: appt2.data.appointmentId,
      transition: 'CANCEL_EARLY',
      database: testDb,
      now: tLateCancel,
    });
    expect(lateCancelled.ok).toBe(true);

    const [secondStudentAfterCancel] = await testDb
      .select({ mannerTempCelsius: schema.users.mannerTempCelsius })
      .from(schema.users)
      .where(eq(schema.users.id, secondStudentId));
    // Chặng 2: Hủy < 1 tiếng (T - 45p) phạt -1.5°C (36.5 -> 35.0)
    expect(Number(secondStudentAfterCancel?.mannerTempCelsius)).toBeCloseTo(
      35.0,
      1
    );
  });

  it('Test 4: eliminates duplicate 2h reminder emails across repeated sweeps and routes APPOINTMENT_NOTIFY Telegram-First ($0) with automatic Email fallback', async () => {
    const prevTgToken = process.env.TELEGRAM_BOT_TOKEN;
    try {
      // Xả sạch các sự kiện Outbox của Test 1-3 trước khi đếm chính xác ở Test 4
      await testDb
        .update(schema.outboxEvents)
        .set({ status: 'PROCESSED' })
        .where(eq(schema.outboxEvents.status, 'PENDING'));

      process.env.TELEGRAM_BOT_TOKEN = '123456:TEST_BOT_TOKEN_PROMPT04';
      resetEnvCacheForTesting();

      const now = new Date();
      const scheduledIn90m = new Date(now.getTime() + 90 * 60 * 1000);

      const [dedicatedItem] = await testDb
        .insert(schema.listings)
        .values({
          sellerId: DEMO_USERS.minhHust.id,
          categoryId: 1,
          title: 'Sách Cấu Trúc Dữ Liệu & Giải Thuật HUST',
          searchText: 'sach cau truc du lieu giai thuat hust',
          slug: 'sach-ctdl-gt-hust-p04-test4',
          description: 'Sách còn mới 95%, đầy đủ phụ lục',
          priceVnd: 65_000,
          isGiveaway: false,
          isNegotiable: true,
          condition: 'LIKE_NEW',
          hanoiDistrict: 'HAI_BA_TRUNG',
          landmarkId: 1,
          images: [],
          status: 'ACTIVE',
          createdAt: now,
          updatedAt: now,
        })
        .returning();
      const item = dedicatedItem!;
      const buyerId = DEMO_USERS.linhFpt.id;
      const sellerId = DEMO_USERS.minhHust.id;

      const created = await createAppointmentInDatabase(
        {
          buyerId,
          listingId: item.id,
          meetupLandmarkId: 1,
          meetupScheduledAt: scheduledIn90m,
          idempotencyKey: 'p04-test4-rem-90m',
        },
        testDb,
        now
      );
      expect(created.ok).toBe(true);
      if (!created.ok) return;

      const accepted = await transitionAppointmentState({
        actorUserId: sellerId,
        appointmentId: created.data.appointmentId,
        transition: 'ACCEPT_RESERVE',
        database: testDb,
        now,
      });
      expect(accepted.ok).toBe(true);

      // Gọi dispatchUpcomingAppointmentReminders() 2 lần liên tiếp -> 0 tạo bản ghi trùng, 0 bắn email trực tiếp
      const sweep1 = await dispatchUpcomingAppointmentReminders(testDb, now);
      const sweep2 = await dispatchUpcomingAppointmentReminders(testDb, now);
      expect(sweep1.emailsDispatched).toBe(0);
      expect(sweep2.emailsDispatched).toBe(0);

      const reminderRowsInOutbox = await testDb
        .select()
        .from(schema.outboxEvents)
        .where(
          and(
            eq(
              schema.outboxEvents.topic,
              OUTBOX_TOPICS.APPOINTMENT_REMINDER_2H
            ),
            eq(schema.outboxEvents.aggregateId, created.data.appointmentId)
          )
        );
      expect(reminderRowsInOutbox).toHaveLength(1);

      const sentEmails: SendEmailInput[] = [];
      const mockEmailSender = vi.fn(
        async (input: SendEmailInput): Promise<SendEmailResult> => {
          sentEmails.push(input);
          return {
            delivered: true,
            mode: 'console',
            attempts: 1,
            durationMs: 1,
          };
        }
      );

      await dispatchPendingOutboxBatch(testDb, {
        emailSender: mockEmailSender,
        now,
      });

      const reminderEmailsFirstPass = sentEmails.filter((e) =>
        e.subject.includes('Nhắc lịch hẹn')
      );
      expect(reminderEmailsFirstPass).toHaveLength(2);

      // Quét lại nhắc hẹn + chạy Outbox lần nữa -> 0 email nhắc hẹn phát sinh thêm!
      const sweep3 = await dispatchUpcomingAppointmentReminders(testDb, now);
      expect(sweep3.emailsDispatched).toBe(0);
      await dispatchPendingOutboxBatch(testDb, {
        emailSender: mockEmailSender,
        now,
      });
      const reminderEmailsSecondPass = sentEmails.filter((e) =>
        e.subject.includes('Nhắc lịch hẹn')
      );
      expect(reminderEmailsSecondPass).toHaveLength(2);

      // Thiết lập kênh Telegram active cho Buyer & mock fetch tới Telegram Bot API
      const [tgChannel] = await testDb
        .insert(schema.notificationChannels)
        .values({
          userId: buyerId,
          channelType: 'TELEGRAM',
          destination: '887766554',
          isActive: true,
        })
        .returning();
      expect(tgChannel).toBeDefined();

      const fetchSpy = vi
        .spyOn(globalThis, 'fetch')
        .mockResolvedValue(
          new Response(
            JSON.stringify({ ok: true, result: { message_id: 901 } }),
            {
              status: 200,
              headers: { 'content-type': 'application/json' },
            }
          )
        );

      mockEmailSender.mockClear();

      await enqueueOutboxEvent(testDb, {
        topic: OUTBOX_TOPICS.APPOINTMENT_NOTIFY,
        aggregateId: created.data.appointmentId,
        idempotencyKey: 'p04-test4-tg-first-notify',
        payload: {
          appointmentId: created.data.appointmentId,
          eventType: 'CONFIRMED_RESERVED',
        },
      });

      await dispatchPendingOutboxBatch(testDb, {
        emailSender: mockEmailSender,
        now,
      });

      expect(fetchSpy).toHaveBeenCalledTimes(1);
      expect(String(fetchSpy.mock.calls[0]?.[0])).toContain(
        'api.telegram.org/bot'
      );
      expect(mockEmailSender).not.toHaveBeenCalled();

      // Khi tắt kênh Telegram -> tự động fallback sang emailSender
      await testDb
        .update(schema.notificationChannels)
        .set({ isActive: false })
        .where(eq(schema.notificationChannels.id, tgChannel!.id));

      fetchSpy.mockClear();
      await enqueueOutboxEvent(testDb, {
        topic: OUTBOX_TOPICS.APPOINTMENT_NOTIFY,
        aggregateId: created.data.appointmentId,
        idempotencyKey: 'p04-test4-email-fallback-notify',
        payload: {
          appointmentId: created.data.appointmentId,
          eventType: 'CONFIRMED_RESERVED',
        },
      });

      await dispatchPendingOutboxBatch(testDb, {
        emailSender: mockEmailSender,
        now,
      });

      expect(fetchSpy).not.toHaveBeenCalled();
      expect(mockEmailSender).toHaveBeenCalledTimes(1);
    } finally {
      if (prevTgToken === undefined) {
        delete process.env.TELEGRAM_BOT_TOKEN;
      } else {
        process.env.TELEGRAM_BOT_TOKEN = prevTgToken;
      }
      resetEnvCacheForTesting();
    }
  });

  it('Test 5: reuses a single pooled Nodemailer SMTP transport across multiple sends (0 per-mail .close()), aborts in <150ms on AbortController.abort(), and tears down via closeSmtpTransportPool()', async () => {
    const prevEnv = {
      EMAIL_MODE: process.env.EMAIL_MODE,
      OCI_SMTP_HOST: process.env.OCI_SMTP_HOST,
      OCI_SMTP_PORT: process.env.OCI_SMTP_PORT,
      OCI_SMTP_USER: process.env.OCI_SMTP_USER,
      OCI_SMTP_PASS: process.env.OCI_SMTP_PASS,
      BREVO_SENDER_EMAIL: process.env.BREVO_SENDER_EMAIL,
      BREVO_SENDER_NAME: process.env.BREVO_SENDER_NAME,
    };

    try {
      process.env.EMAIL_MODE = 'oci_smtp_live';
      process.env.OCI_SMTP_HOST = 'smtp.email.ap-singapore-1.oci.oraclecloud.com';
      process.env.OCI_SMTP_PORT = '587';
      process.env.OCI_SMTP_USER = 'ocid1.user.oc1..campasssmtp';
      process.env.OCI_SMTP_PASS = 'oci-smtp-secret-token';
      process.env.BREVO_SENDER_EMAIL = 'noreply@campass.id.vn';
      process.env.BREVO_SENDER_NAME = 'CamPass Hanoi';
      resetEnvCacheForTesting();
      closeSmtpTransportPool();

      let sendCounter = 0;
      let shouldHangForever = false;

      const sendMailMock = vi.fn(async () => {
        if (shouldHangForever) {
          return new Promise<{ messageId: string }>(() => {
            // Treo mô phỏng kết nối SMTP đứt gãy không phản hồi
          });
        }
        sendCounter += 1;
        return { messageId: `<oci-pooled-${sendCounter}@campass.id.vn>` };
      });
      const closeMock = vi.fn();
      const onMock = vi.fn();

      const fakeTransporter = {
        sendMail: sendMailMock,
        close: closeMock,
        on: onMock,
      } as unknown as Transporter;

      const createTransportSpy = vi
        .spyOn(nodemailer, 'createTransport')
        .mockReturnValue(fakeTransporter);

      // 1. Gửi 3 email liên tiếp -> chỉ tạo 1 pooled transport duy nhất, KHÔNG gọi .close() sau từng bức thư
      for (let i = 1; i <= 3; i += 1) {
        const res = await sendTransactionalEmail(
          {
            to: `sv${i}@hust.edu.vn`,
            subject: `Mã OTP xác thực #${i}`,
            html: '<p>Mã xác thực 654321</p>',
            tag: 'EDU_OTP',
          },
          { skipDbQuotaTracking: true }
        );
        expect(res.delivered).toBe(true);
        expect(res.mode).toBe('oci_smtp_live');
      }

      expect(createTransportSpy).toHaveBeenCalledTimes(1);
      const transportConfig = createTransportSpy.mock.calls[0]?.[0] as Record<
        string,
        unknown
      >;
      expect(transportConfig.pool).toBe(true);
      expect(transportConfig.maxConnections).toBe(3);
      expect(transportConfig.maxMessages).toBe(100);
      expect(transportConfig.connectionTimeout).toBe(4_000);
      expect(transportConfig.greetingTimeout).toBe(4_000);
      expect(transportConfig.socketTimeout).toBe(6_000);
      expect(sendMailMock).toHaveBeenCalledTimes(3);
      expect(closeMock).not.toHaveBeenCalled();
      expect(getSmtpTransportPoolStateForTesting().active).toBe(true);

      // 2. Hủy ngay lập tức dưới < 150ms khi AbortController bị .abort()
      shouldHangForever = true;
      const abortController = new AbortController();
      const abortTimer = setTimeout(() => {
        abortController.abort();
      }, 20);

      const startedMs = performance.now();
      try {
        await expect(
          sendTransactionalEmail(
            {
              to: 'sv-timeout@vnu.edu.vn',
              subject: 'Kiểm tra AbortSignal SMTP',
              html: '<p>Test abort</p>',
              tag: 'APPOINTMENT_REMINDER',
            },
            {
              skipDbQuotaTracking: true,
              signal: abortController.signal,
              maxAttempts: 2,
            }
          )
        ).rejects.toThrow(/hủy|Abort/i);
      } finally {
        clearTimeout(abortTimer);
      }
      const elapsedMs = performance.now() - startedMs;
      expect(elapsedMs).toBeLessThan(150);

      // 3. Dọn sạch tường minh bằng closeSmtpTransportPool()
      closeSmtpTransportPool();
      expect(closeMock).toHaveBeenCalledTimes(1);
      expect(getSmtpTransportPoolStateForTesting().active).toBe(false);
    } finally {
      closeSmtpTransportPool();
      for (const [key, val] of Object.entries(prevEnv)) {
        if (val === undefined) {
          delete process.env[key];
        } else {
          process.env[key] = val;
        }
      }
      resetEnvCacheForTesting();
    }
  });

  it('Test 6 (Stage 2): eliminates [T-3h, T-2h) dead zone with 30% CamCoin slash, enforces 100% slash <1h, supports 1-tap mutual reschedule, blocks couch-sniper FLAG_NO_SHOW, and rejects offers when isNegotiable=false', async () => {
    const t0 = new Date('2026-12-19T01:00:00.000Z'); // 08:00 VN
    const tMeetup = new Date('2026-12-19T06:00:00.000Z'); // 13:00 VN
    const sellerId = DEMO_USERS.minhHust.id;
    const buyerId = DEMO_USERS.linhFpt.id;

    // 6a. Tin đặt isNegotiable = false -> Backend chặn cứng submitPriceOfferForBuyer
    const [fixedListing] = await testDb
      .insert(schema.listings)
      .values({
        sellerId,
        categoryId: 1,
        title: 'Bàn học gỗ sồi giá cố định không mặc cả',
        searchText: 'ban hoc go soi gia co dinh khong mac ca',
        slug: 'ban-hoc-gia-co-dinh-stage2',
        description: 'Bàn còn mới 98%, giá đăng để bán nhanh không thương lượng.',
        priceVnd: 300_000,
        isGiveaway: false,
        isNegotiable: false,
        condition: 'LIKE_NEW',
        hanoiDistrict: 'HAI_BA_TRUNG',
        landmarkId: 1,
        images: [],
        status: 'ACTIVE',
        createdAt: t0,
        updatedAt: t0,
      })
      .returning();
    expect(fixedListing).toBeDefined();

    const blockedOffer = await submitPriceOfferForBuyer({
      buyerId,
      input: {
        listingId: fixedListing!.id,
        discountPercent: 10,
        idempotencyKey: 'stage2-non-negotiable-offer-block',
      },
      database: testDb,
      now: t0,
    });
    expect(blockedOffer.ok).toBe(false);
    if (!blockedOffer.ok) {
      expect(blockedOffer.code).toBe('VALIDATION_ERROR');
    }

    // 6b. Hủy ở đúng T - 2h30m (vùng chết cũ): KHÔNG bị kẹt CONFLICT, cắt 30% cọc (5/15 CamCoin) đền đối phương & phạt -0.4°C
    await testDb
      .update(schema.users)
      .set({ camcoinBalance: 100, camcoinStaked: 0, mannerTempCelsius: '36.5' })
      .where(eq(schema.users.id, sellerId));
    await testDb
      .update(schema.users)
      .set({ camcoinBalance: 100, camcoinStaked: 0, mannerTempCelsius: '36.5' })
      .where(eq(schema.users.id, buyerId));

    const apptMid = await createAppointmentInDatabase(
      {
        buyerId,
        listingId: fixedListing!.id,
        meetupLandmarkId: 1,
        meetupScheduledAt: tMeetup,
        stakeCamCoin: true,
        idempotencyKey: 'stage2-appt-mid-zone-2h30m',
      },
      testDb,
      t0
    );
    expect(apptMid.ok).toBe(true);
    if (!apptMid.ok) return;

    await transitionAppointmentState({
      actorUserId: sellerId,
      appointmentId: apptMid.data.appointmentId,
      transition: 'ACCEPT_RESERVE',
      enableCamCoinStakeOnAccept: true,
      database: testDb,
      now: t0,
    });

    const tMinus2h30m = new Date(tMeetup.getTime() - 150 * 60 * 1000);
    const midCancelled = await transitionAppointmentState({
      actorUserId: buyerId,
      appointmentId: apptMid.data.appointmentId,
      transition: 'CANCEL_EARLY',
      database: testDb,
      now: tMinus2h30m,
    });
    expect(midCancelled.ok).toBe(true);
    if (midCancelled.ok) {
      expect(midCancelled.data.slashedCamcoin).toBe(5);
    }

    const [buyerMidAfter] = await testDb
      .select()
      .from(schema.users)
      .where(eq(schema.users.id, buyerId));
    const [sellerMidAfter] = await testDb
      .select()
      .from(schema.users)
      .where(eq(schema.users.id, sellerId));
    // Zero-sum conservation: 95 + 105 = 200 (0 lạm phát CamCoin!)
    expect(buyerMidAfter?.camcoinBalance).toBe(95);
    expect(buyerMidAfter?.camcoinStaked).toBe(0);
    expect(Number(buyerMidAfter?.mannerTempCelsius)).toBeCloseTo(36.1, 1);
    expect(sellerMidAfter?.camcoinBalance).toBe(105);
    expect(sellerMidAfter?.camcoinStaked).toBe(0);

    // 6c. Dời giờ đồng thuận 1 lần (0 phạt) + Chặn ngồi nhà bấm FLAG_NO_SHOW khi đối phương đã Check-in hoặc trước T+20p
    const apptResched = await createAppointmentInDatabase(
      {
        buyerId,
        listingId: fixedListing!.id,
        meetupLandmarkId: 1,
        meetupScheduledAt: tMeetup,
        stakeCamCoin: true,
        idempotencyKey: 'stage2-appt-reschedule-checkin',
      },
      testDb,
      t0
    );
    expect(apptResched.ok).toBe(true);
    if (!apptResched.ok) return;

    await transitionAppointmentState({
      actorUserId: sellerId,
      appointmentId: apptResched.data.appointmentId,
      transition: 'ACCEPT_RESERVE',
      enableCamCoinStakeOnAccept: true,
      database: testDb,
      now: t0,
    });

    const newMeetup = new Date(tMeetup.getTime() + 2 * 60 * 60 * 1000); // 15:00 VN
    const proposed = await transitionAppointmentState({
      actorUserId: buyerId,
      appointmentId: apptResched.data.appointmentId,
      transition: 'PROPOSE_RESCHEDULE',
      proposedScheduledAt: newMeetup,
      database: testDb,
      now: tMinus2h30m,
    });
    expect(proposed.ok).toBe(true);

    // Chính người đề xuất tự bấm ACCEPT_RESCHEDULE -> FORBIDDEN
    const selfAccept = await transitionAppointmentState({
      actorUserId: buyerId,
      appointmentId: apptResched.data.appointmentId,
      transition: 'ACCEPT_RESCHEDULE',
      database: testDb,
      now: tMinus2h30m,
    });
    expect(selfAccept.ok).toBe(false);

    // Đối phương đồng ý -> cập nhật giờ mới thành công, khóa dời lần 2
    const acceptedResched = await transitionAppointmentState({
      actorUserId: sellerId,
      appointmentId: apptResched.data.appointmentId,
      transition: 'ACCEPT_RESCHEDULE',
      database: testDb,
      now: tMinus2h30m,
    });
    expect(acceptedResched.ok).toBe(true);

    const secondResched = await transitionAppointmentState({
      actorUserId: sellerId,
      appointmentId: apptResched.data.appointmentId,
      transition: 'PROPOSE_RESCHEDULE',
      proposedScheduledAt: new Date(newMeetup.getTime() + 3600 * 1000),
      database: testDb,
      now: tMinus2h30m,
    });
    expect(secondResched.ok).toBe(false);

    // Buyer đến cổng trường bấm Check-in lúc T_new - 10p; Seller ngồi ở nhà lúc T_new + 25p đòi bấm FLAG_NO_SHOW hại Buyer -> BỊ CHẶN CỨNG!
    const buyerCheckedIn = await transitionAppointmentState({
      actorUserId: buyerId,
      appointmentId: apptResched.data.appointmentId,
      transition: 'CHECK_IN_AT_SPOT',
      database: testDb,
      now: new Date(newMeetup.getTime() - 10 * 60 * 1000),
    });
    expect(buyerCheckedIn.ok).toBe(true);

    // Bấm FLAG_NO_SHOW ở T_new + 10p (chưa đủ 20p ân hạn kẹt xe) -> BỊ CHẶN
    const tooEarlyNoShow = await transitionAppointmentState({
      actorUserId: buyerId,
      appointmentId: apptResched.data.appointmentId,
      transition: 'FLAG_NO_SHOW',
      database: testDb,
      now: new Date(newMeetup.getTime() + 10 * 60 * 1000),
    });
    expect(tooEarlyNoShow.ok).toBe(false);

    // Seller chưa Check-in đòi bấm FLAG_NO_SHOW hại Buyer đã Check-in lúc T_new + 25p -> BỊ CHẶN CONFLICT
    const couchSniperNoShow = await transitionAppointmentState({
      actorUserId: sellerId,
      appointmentId: apptResched.data.appointmentId,
      transition: 'FLAG_NO_SHOW',
      database: testDb,
      now: new Date(newMeetup.getTime() + 25 * 60 * 1000),
    });
    expect(couchSniperNoShow.ok).toBe(false);
    if (!couchSniperNoShow.ok) {
      expect(couchSniperNoShow.code).toBe('CONFLICT');
    }

    // Buyer (đã Check-in) báo Seller bùng hẹn lúc T_new + 25p -> THÀNH CÔNG + Seller gửi phản biện trong 24h
    const validBuyerNoShow = await transitionAppointmentState({
      actorUserId: buyerId,
      appointmentId: apptResched.data.appointmentId,
      transition: 'FLAG_NO_SHOW',
      database: testDb,
      now: new Date(newMeetup.getTime() + 25 * 60 * 1000),
    });
    expect(validBuyerNoShow.ok).toBe(true);

    const appealRes = await transitionAppointmentState({
      actorUserId: sellerId,
      appointmentId: apptResched.data.appointmentId,
      transition: 'APPEAL_NO_SHOW',
      noShowAppealNote: 'Xe buýt bị thủng lốp trên đường Giải Phóng, mình có nhắn báo trong chat.',
      database: testDb,
      now: new Date(newMeetup.getTime() + 2 * 60 * 60 * 1000),
    });
    expect(appealRes.ok).toBe(true);
    if (appealRes.ok) {
      expect(appealRes.data.noShowDisputeStatus).toBe('APPEALED');
    }
  });
});
