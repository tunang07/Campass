import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { and, eq, isNull, sql } from 'drizzle-orm';
import { NextRequest } from 'next/server';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  GET as cronOutboxGet,
  POST as cronOutboxPost,
} from '@/app/api/internal/cron/outbox/route';
import { closeDatabaseConnections, db } from '@/db';
import { ensureDatabaseReady } from '@/db/ensure-ready';
import {
  categories,
  hanoiLandmarks,
  listingWishlists,
  mediaAssets,
  meetupAppointments,
  outboxEvents,
  users,
} from '@/db/schema';
import {
  clearConsoleEmailsForTesting,
  getRecentConsoleEmailsForInspection,
} from '@/lib/email';
import { resetEnvCacheForTesting } from '@/lib/env';
import {
  createAppointmentInDatabase,
  transitionAppointmentState,
} from '@/modules/appointments/service';
import { createListingForUser } from '@/modules/catalog/service';
import {
  clearDeletedMediaStorageKeysForTesting,
  getDeletedMediaStorageKeysForTesting,
} from '@/modules/media/storage';
import {
  claimPendingOutboxBatch,
  computeOutboxBackoffSeconds,
  dispatchPendingOutboxBatch,
  enqueueOutboxEvent,
  OUTBOX_TOPICS,
} from '@/modules/outbox';

describe('Phase 1C — Transactional Outbox, Cron Security & DR Drill Safety', () => {
  const originalDatabaseUrl = process.env.DATABASE_URL;
  const originalCronSecret = process.env.CRON_SECRET;
  const originalEmailMode = process.env.EMAIL_MODE;

  let sellerUser!: { id: string; dateOfBirth: string; email: string };
  let buyerUser!: { id: string; dateOfBirth: string; email: string };
  let safeCategoryId!: number;
  let safeLandmarkId!: number;

  beforeAll(async () => {
    await closeDatabaseConnections();
    globalThis.__campassDbBootstrappedPromise = undefined;

    process.env.DATABASE_URL = 'pglite://memory';
    process.env.EMAIL_MODE = 'console';
    delete process.env.CRON_SECRET;
    resetEnvCacheForTesting();

    await ensureDatabaseReady();

    const userRows = await db
      .select({
        id: users.id,
        dateOfBirth: users.dateOfBirth,
        email: users.email,
      })
      .from(users)
      .where(and(isNull(users.deletedAt), eq(users.isBanned, false)))
      .limit(5);

    expect(userRows.length).toBeGreaterThanOrEqual(2);
    sellerUser = userRows[0]!;
    buyerUser = userRows[1]!;

    const catRows = await db
      .select({ id: categories.id })
      .from(categories)
      .where(eq(categories.requiresAdult18Plus, false))
      .limit(1);
    expect(catRows[0]).toBeDefined();
    safeCategoryId = catRows[0]!.id;

    const landmarkRows = await db
      .select({ id: hanoiLandmarks.id })
      .from(hanoiLandmarks)
      .where(eq(hanoiLandmarks.isMinorSafeSpot, true))
      .limit(1);
    expect(landmarkRows[0]).toBeDefined();
    safeLandmarkId = landmarkRows[0]!.id;
  });

  beforeEach(async () => {
    await db.delete(outboxEvents);
    clearConsoleEmailsForTesting();
    clearDeletedMediaStorageKeysForTesting();
  });

  afterAll(async () => {
    await closeDatabaseConnections();
    globalThis.__campassDbBootstrappedPromise = undefined;

    if (originalDatabaseUrl === undefined) {
      delete process.env.DATABASE_URL;
    } else {
      process.env.DATABASE_URL = originalDatabaseUrl;
    }
    if (originalCronSecret === undefined) {
      delete process.env.CRON_SECRET;
    } else {
      process.env.CRON_SECRET = originalCronSecret;
    }
    if (originalEmailMode === undefined) {
      delete process.env.EMAIL_MODE;
    } else {
      process.env.EMAIL_MODE = originalEmailMode;
    }
    resetEnvCacheForTesting();
  });

  it('1. Idempotent Enqueue & Success Dispatch: deduplicates by idempotencyKey and marks PROCESSED with processed_at', async () => {
    const idemKey = `test-idem:${crypto.randomUUID()}`;
    const first = await enqueueOutboxEvent(db, {
      topic: 'TEST_SUCCESS_TOPIC',
      aggregateId: 'agg-1',
      idempotencyKey: idemKey,
      payload: { hello: 'campass' },
    });
    const duplicate = await enqueueOutboxEvent(db, {
      topic: 'TEST_SUCCESS_TOPIC',
      aggregateId: 'agg-1',
      idempotencyKey: idemKey,
      payload: { hello: 'duplicate' },
    });

    expect(first.enqueued).toBe(true);
    expect(first.id).not.toBeNull();
    expect(duplicate.enqueued).toBe(false);
    expect(duplicate.id).toBeNull();

    const rowsBefore = await db
      .select()
      .from(outboxEvents)
      .where(eq(outboxEvents.idempotencyKey, idemKey));
    expect(rowsBefore).toHaveLength(1);
    expect(rowsBefore[0]?.status).toBe('PENDING');

    const handledIds: number[] = [];
    const stats = await dispatchPendingOutboxBatch(db, {
      limit: 50,
      handlers: {
        TEST_SUCCESS_TOPIC: async ({ event }) => {
          handledIds.push(event.id);
        },
      },
    });

    expect(stats).toEqual({
      claimed: 1,
      processed: 1,
      retried: 0,
      deadLettered: 0,
    });
    expect(handledIds).toEqual([first.id!]);

    const rowsAfter = await db
      .select()
      .from(outboxEvents)
      .where(eq(outboxEvents.id, first.id!));
    expect(rowsAfter[0]?.status).toBe('PROCESSED');
    expect(rowsAfter[0]?.processedAt).toBeInstanceOf(Date);
    expect(rowsAfter[0]?.lastError).toBeNull();
    expect(rowsAfter[0]?.attempts).toBe(1);
  });

  it('2. Exponential Backoff & Dead Letter: retries with future next_retry_at then moves to DEAD_LETTER at max_attempts', async () => {
    expect([1, 2, 3, 4, 5].map(computeOutboxBackoffSeconds)).toEqual([
      15, 60, 240, 960, 3840,
    ]);

    const idemKey = `test-fail:${crypto.randomUUID()}`;
    const enq = await enqueueOutboxEvent(db, {
      topic: 'TEST_FAILING_TOPIC',
      aggregateId: 'agg-fail',
      idempotencyKey: idemKey,
      payload: { fail: true },
      maxAttempts: 2,
    });
    expect(enq.enqueued).toBe(true);

    const beforeFirstAttempt = Date.now();
    const firstRun = await dispatchPendingOutboxBatch(db, {
      limit: 50,
      handlers: {
        TEST_FAILING_TOPIC: async () => {
          throw new Error('Upstream SMTP 503 temporary outage');
        },
      },
    });

    expect(firstRun).toEqual({
      claimed: 1,
      processed: 0,
      retried: 1,
      deadLettered: 0,
    });

    const afterFirst = (
      await db.select().from(outboxEvents).where(eq(outboxEvents.id, enq.id!))
    )[0]!;
    expect(afterFirst.status).toBe('PENDING');
    expect(afterFirst.attempts).toBe(1);
    expect(afterFirst.nextRetryAt.getTime()).toBeGreaterThan(
      beforeFirstAttempt + 10_000
    );
    expect(afterFirst.lastError).toContain('Upstream SMTP 503');

    // Không thể claim lại khi chưa đến next_retry_at
    const earlyClaim = await claimPendingOutboxBatch(db, 50);
    expect(earlyClaim).toHaveLength(0);

    // Đưa next_retry_at về quá khứ để chạy lần thử cuối (attempt 2 === max_attempts 2)
    await db
      .update(outboxEvents)
      .set({ nextRetryAt: sql`NOW() - INTERVAL '1 second'` })
      .where(eq(outboxEvents.id, enq.id!));

    const secondRun = await dispatchPendingOutboxBatch(db, {
      limit: 50,
      handlers: {
        TEST_FAILING_TOPIC: async () => {
          throw new Error('Permanent delivery failure 550');
        },
      },
    });

    expect(secondRun).toEqual({
      claimed: 1,
      processed: 0,
      retried: 0,
      deadLettered: 1,
    });

    const afterSecond = (
      await db.select().from(outboxEvents).where(eq(outboxEvents.id, enq.id!))
    )[0]!;
    expect(afterSecond.status).toBe('DEAD_LETTER');
    expect(afterSecond.attempts).toBe(2);
    expect(afterSecond.lastError).toContain('Permanent delivery failure 550');
  });

  it('3. Critical Path Decoupling: createListing ACTIVE does not send email synchronously and writes exactly 1 LISTING_PUBLISHED_MATCH_WISHLIST event', async () => {
    const uniqueCourseToken = `CS${crypto.randomBytes(2).toString('hex').toUpperCase()}`;

    await db.insert(listingWishlists).values({
      userId: buyerUser.id,
      keyword: `giao trinh ${uniqueCourseToken}`,
      courseCode: uniqueCourseToken,
      district: 'HAI_BA_TRUNG',
      maxPriceVnd: 150_000,
      isActive: true,
    });

    const createRes = await createListingForUser(
      sellerUser,
      {
        title: `Giáo trình ${uniqueCourseToken} còn mới nguyên`,
        description: `Sách ${uniqueCourseToken} ghi chú rõ ràng, pass nhanh tại cổng trường Bách Khoa.`,
        categoryId: safeCategoryId,
        isGiveaway: false,
        isNegotiable: true,
        priceVnd: 85_000,
        condition: 'LIKE_NEW',
        hanoiDistrict: 'HAI_BA_TRUNG',
        landmarkId: safeLandmarkId,
        courseCode: uniqueCourseToken,
        images: [],
      },
      db
    );

    expect(createRes.ok).toBe(true);
    if (!createRes.ok) return;
    expect(createRes.data.status).toBe('ACTIVE');

    // Đường găng tuyệt đối KHÔNG gửi email đồng bộ
    expect(getRecentConsoleEmailsForInspection()).toHaveLength(0);

    const outboxRows = await db
      .select()
      .from(outboxEvents)
      .where(
        and(
          eq(outboxEvents.topic, OUTBOX_TOPICS.LISTING_PUBLISHED_MATCH_WISHLIST),
          eq(outboxEvents.aggregateId, createRes.data.listingId)
        )
      );
    expect(outboxRows).toHaveLength(1);
    expect(outboxRows[0]?.status).toBe('PENDING');

    // Khi dispatcher chạy ngoài luồng, email Wishlist mới được gửi đi
    const dispatchStats = await dispatchPendingOutboxBatch(db, { limit: 50 });
    expect(dispatchStats.processed).toBe(1);
    expect(
      getRecentConsoleEmailsForInspection().some(
        (m) => m.tag === 'WISHLIST_MATCH' && m.to === buyerUser.email
      )
    ).toBe(true);
  });

  it('4. Stale Reminder Guard: skips sending APPOINTMENT_REMINDER_2H when appointment is cancelled before dispatch and marks PROCESSED', async () => {
    const listingRes = await createListingForUser(
      sellerUser,
      {
        title: 'Máy tính Casio fx-580VN X chính hãng cần pass',
        description:
          'Máy dùng giữ gìn, còn nguyên nắp trượt, hẹn test máy trực tiếp tại cổng trường.',
        categoryId: safeCategoryId,
        isGiveaway: false,
        isNegotiable: false,
        priceVnd: 120_000,
        condition: 'GOOD',
        hanoiDistrict: 'HAI_BA_TRUNG',
        landmarkId: safeLandmarkId,
        images: [],
      },
      db
    );
    expect(listingRes.ok).toBe(true);
    if (!listingRes.ok) return;

    // Đặt lịch hẹn vào khung giờ ban ngày Hà Nội (10:00 VN ngày mai) để luôn hợp lệ cả với thành viên 16-17 tuổi
    const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000);
    const scheduledAt = new Date(
      Date.UTC(
        tomorrow.getUTCFullYear(),
        tomorrow.getUTCMonth(),
        tomorrow.getUTCDate(),
        3,
        0,
        0
      )
    );

    const apptRes = await createAppointmentInDatabase(
      {
        buyerId: buyerUser.id,
        listingId: listingRes.data.listingId,
        meetupLandmarkId: safeLandmarkId,
        meetupScheduledAt: scheduledAt,
      },
      db
    );
    expect(apptRes.ok).toBe(true);
    if (!apptRes.ok) return;

    const confirmRes = await transitionAppointmentState({
      actorUserId: sellerUser.id,
      appointmentId: apptRes.data.appointmentId,
      transition: 'ACCEPT_RESERVE',
      database: db,
    });
    expect(confirmRes.ok).toBe(true);

    const expectedReminderKey = `appt-rem-2h:${apptRes.data.appointmentId}`;
    const reminderRows = await db
      .select()
      .from(outboxEvents)
      .where(eq(outboxEvents.idempotencyKey, expectedReminderKey));
    expect(reminderRows).toHaveLength(1);
    expect(reminderRows[0]?.topic).toBe(OUTBOX_TOPICS.APPOINTMENT_REMINDER_2H);
    expect(reminderRows[0]?.nextRetryAt.getTime()).toBe(
      scheduledAt.getTime() - 2 * 60 * 60 * 1000
    );

    // Hủy lịch hẹn trước khi sự kiện nhắc hẹn đến giờ dispatch
    await db
      .update(meetupAppointments)
      .set({ status: 'CANCELLED_EARLY' })
      .where(eq(meetupAppointments.id, apptRes.data.appointmentId));

    // Dọn các outbox phụ và đẩy riêng APPOINTMENT_REMINDER_2H về trạng thái đến hạn ngay lập tức
    await db
      .delete(outboxEvents)
      .where(sql`${outboxEvents.idempotencyKey} <> ${expectedReminderKey}`);
    await db
      .update(outboxEvents)
      .set({ nextRetryAt: sql`NOW() - INTERVAL '1 minute'` })
      .where(eq(outboxEvents.idempotencyKey, expectedReminderKey));

    clearConsoleEmailsForTesting();

    const stats = await dispatchPendingOutboxBatch(db, { limit: 50 });
    expect(stats).toEqual({
      claimed: 1,
      processed: 1,
      retried: 0,
      deadLettered: 0,
    });

    // Không gửi bất kỳ email nhắc hẹn nào vì lịch hẹn đã hủy
    expect(getRecentConsoleEmailsForInspection()).toHaveLength(0);

    const updatedReminder = (
      await db
        .select()
        .from(outboxEvents)
        .where(eq(outboxEvents.idempotencyKey, expectedReminderKey))
    )[0]!;
    expect(updatedReminder.status).toBe('PROCESSED');
    expect(updatedReminder.processedAt).toBeInstanceOf(Date);
  });

  it('5. Cron Auth & DR Script Safety: enforces fail-closed CRON_SECRET timingSafeEqual and verifies stdin-pipe gpg + PGPASSWORD isolation', async () => {
    const cronUrl = 'http://localhost:3000/api/internal/cron/outbox';

    // 5a. CRON_SECRET chưa cấu hình -> fail closed HTTP 401
    delete process.env.CRON_SECRET;
    resetEnvCacheForTesting();

    const resUnconfigured = await cronOutboxGet(new NextRequest(cronUrl));
    expect(resUnconfigured.status).toBe(401);

    // 5b. CRON_SECRET đã cấu hình -> sai hoặc thiếu header phải trả HTTP 401
    const configuredSecret = 'super_secret_cron_token_phase1c_2026';
    process.env.CRON_SECRET = configuredSecret;
    resetEnvCacheForTesting();

    const resMissingHeader = await cronOutboxPost(
      new NextRequest(cronUrl, { method: 'POST' })
    );
    expect(resMissingHeader.status).toBe(401);

    const resWrongHeader = await cronOutboxGet(
      new NextRequest(cronUrl, {
        headers: { Authorization: 'Bearer wrong_secret_value' },
      })
    );
    expect(resWrongHeader.status).toBe(401);

    // 5c. Đúng secret -> gom stale STAGED (>24h) media_assets + dispatch outbox trả HTTP 200
    const staleAssetId = crypto.randomUUID();
    const staleStorageKey = `users/${sellerUser.id}/${staleAssetId}.webp`;
    const over24HoursAgo = new Date(Date.now() - 26 * 60 * 60 * 1000);

    await db.insert(mediaAssets).values({
      id: staleAssetId,
      ownerId: sellerUser.id,
      provider: 'imagekit_stub',
      storageKey: staleStorageKey,
      publicUrl: 'data:image/webp;base64,UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//73v/+BiOh/AAA=',
      byteSize: 1024,
      mimeType: 'image/webp',
      width: 100,
      height: 100,
      exifStripped: true,
      status: 'STAGED',
      createdAt: over24HoursAgo,
    });

    const resAuthorizedGet = await cronOutboxGet(
      new NextRequest(cronUrl, {
        headers: { Authorization: `Bearer ${configuredSecret}` },
      })
    );
    expect(resAuthorizedGet.status).toBe(200);
    const bodyGet = (await resAuthorizedGet.json()) as {
      ok: boolean;
      sweptMedia: number;
      stats: {
        claimed: number;
        processed: number;
        retried: number;
        deadLettered: number;
      };
    };
    expect(bodyGet.ok).toBe(true);
    expect(bodyGet.sweptMedia).toBe(1);
    expect(bodyGet.stats.processed).toBe(1);

    const purgedAsset = (
      await db
        .select()
        .from(mediaAssets)
        .where(eq(mediaAssets.id, staleAssetId))
    )[0]!;
    expect(purgedAsset.status).toBe('DELETED');
    expect(purgedAsset.deletedAt).toBeInstanceOf(Date);
    expect(getDeletedMediaStorageKeysForTesting()).toContain(staleStorageKey);

    // 5d. Hỗ trợ cả POST với header x-cron-secret
    const resAuthorizedPost = await cronOutboxPost(
      new NextRequest(cronUrl, {
        method: 'POST',
        headers: { 'x-cron-secret': configuredSecret },
      })
    );
    expect(resAuthorizedPost.status).toBe(200);
    const bodyPost = (await resAuthorizedPost.json()) as {
      ok: boolean;
      sweptMedia: number;
    };
    expect(bodyPost.ok).toBe(true);
    expect(bodyPost.sweptMedia).toBe(0);

    // 5e. Kiểm tra tĩnh scripts/dr-restore-drill.ts: dùng --passphrase-fd 0 qua stdin và không truyền --passphrase trên argv
    const drScriptPath = path.resolve(
      process.cwd(),
      'scripts/dr-restore-drill.ts'
    );
    const drScriptContent = fs.readFileSync(drScriptPath, 'utf8');

    expect(drScriptContent).toMatch(/['"]--passphrase-fd['"]\s*,\s*['"]0['"]/);
    expect(drScriptContent).toContain('child.stdin.write');
    expect(drScriptContent).toContain('child.stdin.end');
    expect(drScriptContent).toContain('PGPASSWORD');
    expect(drScriptContent).not.toMatch(/['"]--passphrase['"]/);
    expect(drScriptContent).not.toMatch(/--passphrase\s+[^\s-]/);
  });
});
