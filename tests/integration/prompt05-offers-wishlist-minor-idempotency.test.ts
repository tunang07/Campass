import crypto from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import { unaccent } from '@electric-sql/pglite/contrib/unaccent';
import { and, eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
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
  evaluateDynamicAgeTier,
  filterCategoriesForAgeTier,
  filterLandmarksForAgeTier,
  getVietnamCurrentYmd,
  MINOR_16_17_MAX_PRICE_VND,
} from '@/lib/age-guard';
import { CURATED_UNIVERSITY_COURSE_PACKS } from '@/lib/constants/academics';
import {
  clearConsoleEmailsForTesting,
  clearEmailDeliveryLogsForTesting,
  type SendEmailInput,
  type SendEmailResult,
} from '@/lib/email';
import {
  claimTransactionalIdempotencyKey,
  runWithTransactionalIdempotency,
} from '@/lib/idempotency';
import {
  createQuickBundleWithItemsForUser,
  createRoomClearingBundleForUser,
} from '@/modules/bundles';
import {
  createListingForUser,
  PRICE_OFFER_RESPONDED_TOPIC,
  respondPriceOfferForSeller,
  submitPriceOfferForBuyer,
} from '@/modules/catalog';
import { verifyAndAttachMediaAssetsInTx } from '@/modules/media';
import {
  getOrCreateConversationForBuyer,
  queryConversationDeltaForUser,
  sendChatMessageForUser,
} from '@/modules/messaging';
import { dispatchPendingOutboxBatch } from '@/modules/outbox';
import { createWantedRequestForUser } from '@/modules/wanted';
import {
  createAppointmentInDatabase,
  transitionAppointmentState,
} from '@/modules/appointments';
import { notifyMatchingWishlistsForNewListing } from '@/modules/wishlist';
import { actionErr } from '@/types/actions';

function buildDateOfBirthForExactAge(ageYears: number, referenceNow: Date): string {
  const ymd = getVietnamCurrentYmd(referenceNow);
  const birthYear = ymd.year - ageYears;
  const safeMonth = String(ymd.month).padStart(2, '0');
  const safeDay = String(Math.min(ymd.day, 28)).padStart(2, '0');
  return `${birthYear}-${safeMonth}-${safeDay}`;
}

describe('Prompt 05 Integration — Civilized Price Offers, SQL Keyset Wishlist, MINOR_16_17 Guardrails, Course Packs & Transactional Idempotency', () => {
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
    clearConsoleEmailsForTesting();
    clearEmailDeliveryLogsForTesting();
    vi.restoreAllMocks();
  });

  it('Test 1: closes the Price Offer -> Chat Message -> Delta Sync -> Buyer Outbox Notification -> Appointment Price Lock lifecycle and blocks tampered prices & non-ACTIVE approvals', async () => {
    // Dùng mốc giờ Việt Nam 09:00 ngày hiện tại (tránh hardcode lịch dương bị hết hạn theo đồng hồ thực)
    const nowUtc = new Date();
    const vnMorning = new Date(
      Date.UTC(
        nowUtc.getUTCFullYear(),
        nowUtc.getUTCMonth(),
        nowUtc.getUTCDate() + 1,
        2,
        0,
        0,
        0
      )
    );
    const baseNow = vnMorning; // 09:00 Asia/Ho_Chi_Minh ngày mai
    const meetupAt = new Date(vnMorning.getTime() + 5 * 3600 * 1000); // 14:00 Asia/Ho_Chi_Minh ngày mai

    const safeLandmarks = await testDb
      .select()
      .from(schema.hanoiLandmarks)
      .where(eq(schema.hanoiLandmarks.isMinorSafeSpot, true))
      .limit(1);
    const safeLm = safeLandmarks[0]!;

    const createdListing = await createListingForUser(
      {
        id: DEMO_USERS.minhHust.id,
        dateOfBirth: DEMO_USERS.minhHust.dateOfBirth,
      },
      {
        title: 'Giáo trình Cấu trúc dữ liệu & Giải thuật HUST mới 98%',
        description:
          'Sách bìa cứng giữ kỹ không rách trang nào, hẹn tại cổng Parabol Bách Khoa.',
        categoryId: 1,
        isGiveaway: false,
        isNegotiable: true,
        priceVnd: 200_000,
        condition: 'LIKE_NEW',
        hanoiDistrict: safeLm.district,
        landmarkId: safeLm.id,
        images: [],
      },
      testDb
    );
    expect(createdListing.ok).toBe(true);
    if (!createdListing.ok) return;
    const listingId = createdListing.data.listingId;

    // 1. Buyer A (linhFpt) gửi trả giá -15% (170.000đ) -> PENDING + tạo tin nhắn PRICE_OFFER trong hội thoại
    const buyerAOffer = await submitPriceOfferForBuyer({
      buyerId: DEMO_USERS.linhFpt.id,
      input: {
        listingId,
        discountPercent: 15,
        idempotencyKey: crypto.randomUUID(),
      },
      database: testDb,
      now: baseNow,
    });
    expect(buyerAOffer.ok).toBe(true);
    if (!buyerAOffer.ok) return;
    expect(buyerAOffer.data.status).toBe('PENDING');
    expect(buyerAOffer.data.offeredPriceVnd).toBe(170_000);

    const convARows = await testDb
      .select()
      .from(schema.conversations)
      .where(
        and(
          eq(schema.conversations.listingId, listingId),
          eq(schema.conversations.buyerId, DEMO_USERS.linhFpt.id)
        )
      );
    expect(convARows).toHaveLength(1);
    const convA = convARows[0]!;
    expect(convA.unreadCountSeller).toBeGreaterThanOrEqual(1);

    const deltaPending = await queryConversationDeltaForUser(
      DEMO_USERS.minhHust.id,
      { conversationId: convA.id },
      testDb
    );
    expect(deltaPending.ok).toBe(true);
    if (deltaPending.ok) {
      expect(
        deltaPending.data.messages.some((m) => m.messageType === 'PRICE_OFFER')
      ).toBe(true);
      expect(deltaPending.data.activePriceOffer?.id).toBe(
        buyerAOffer.data.offerId
      );
      expect(deltaPending.data.activePriceOffer?.status).toBe('PENDING');
      expect(deltaPending.data.activePriceOffer?.offeredPriceVnd).toBe(170_000);
    }

    // Buyer B (linhUlis) cũng gửi 1 đề nghị trả giá -10% (180.000đ) đang PENDING
    const buyerBOffer = await submitPriceOfferForBuyer({
      buyerId: DEMO_USERS.linhUlis.id,
      input: {
        listingId,
        discountPercent: 10,
        idempotencyKey: crypto.randomUUID(),
      },
      database: testDb,
      now: baseNow,
    });
    expect(buyerBOffer.ok).toBe(true);
    if (!buyerBOffer.ok) return;

    // 2. Seller chấp nhận đề nghị của Buyer A -> ACCEPTED + tin nhắn chat + Outbox gửi thông báo về cho Buyer A
    const respondAccept = await respondPriceOfferForSeller({
      sellerId: DEMO_USERS.minhHust.id,
      input: {
        offerId: buyerAOffer.data.offerId,
        decision: 'ACCEPT',
      },
      database: testDb,
      now: new Date(baseNow.getTime() + 60_000),
    });
    expect(respondAccept.ok).toBe(true);
    if (!respondAccept.ok) return;
    expect(respondAccept.data.status).toBe('ACCEPTED');
    expect(respondAccept.data.agreedPriceVnd).toBe(170_000);

    const respondedOutboxRows = await testDb
      .select()
      .from(schema.outboxEvents)
      .where(
        and(
          eq(schema.outboxEvents.topic, PRICE_OFFER_RESPONDED_TOPIC),
          eq(schema.outboxEvents.aggregateId, buyerAOffer.data.offerId)
        )
      );
    expect(respondedOutboxRows).toHaveLength(1);

    const sentBuyerNotifications: SendEmailInput[] = [];
    const mockEmailSender = vi.fn(
      async (input: SendEmailInput): Promise<SendEmailResult> => {
        sentBuyerNotifications.push(input);
        return {
          delivered: true,
          mode: 'console',
          messageId: `msg-${crypto.randomUUID()}`,
          attempts: 1,
          durationMs: 1,
        };
      }
    );
    await dispatchPendingOutboxBatch(testDb, {
      emailSender: mockEmailSender,
      now: new Date(baseNow.getTime() + 120_000),
    });
    expect(
      sentBuyerNotifications.some(
        (mail) =>
          mail.to === DEMO_USERS.linhFpt.email &&
          mail.subject.includes('170.000đ')
      )
    ).toBe(true);

    const deltaAccepted = await queryConversationDeltaForUser(
      DEMO_USERS.linhFpt.id,
      { conversationId: convA.id },
      testDb
    );
    expect(deltaAccepted.ok).toBe(true);
    if (deltaAccepted.ok) {
      expect(deltaAccepted.data.activePriceOffer?.status).toBe('ACCEPTED');
      expect(
        deltaAccepted.data.messages.filter((m) => m.messageType === 'PRICE_OFFER')
          .length
      ).toBeGreaterThanOrEqual(2);
    }

    // 3. Buyer khác (namMinor17) CHƯA có price_offers được duyệt cố tình đầu độc agreedReferencePriceVnd thấp hơn giá niêm yết -> BỊ CHẶN!
    const forgedPriceAppt = await createAppointmentInDatabase(
      {
        buyerId: DEMO_USERS.namMinor17.id,
        listingId,
        meetupLandmarkId: safeLm.id,
        meetupScheduledAt: meetupAt,
        agreedReferencePriceVnd: 120_000,
        idempotencyKey: `p05-forged-price-${crypto.randomUUID()}`,
      },
      testDb,
      new Date(baseNow.getTime() + 180_000)
    );
    expect(forgedPriceAppt.ok).toBe(false);

    // 4. Buyer A tạo lịch hẹn (không truyền giá hoặc truyền giá mặc định) -> tự động khóa đúng agreedReferencePriceVnd = 170.000đ
    const buyerAAppt = await createAppointmentInDatabase(
      {
        buyerId: DEMO_USERS.linhFpt.id,
        listingId,
        meetupLandmarkId: safeLm.id,
        meetupScheduledAt: meetupAt,
        idempotencyKey: `p05-accepted-offer-appt-${crypto.randomUUID()}`,
      },
      testDb,
      new Date(baseNow.getTime() + 180_000)
    );
    expect(buyerAAppt.ok).toBe(true);
    if (!buyerAAppt.ok) return;

    const [savedApptRow] = await testDb
      .select()
      .from(schema.meetupAppointments)
      .where(
        eq(schema.meetupAppointments.id, buyerAAppt.data.appointmentId)
      );
    expect(savedApptRow?.agreedReferencePriceVnd).toBe(170_000);

    // 5. Khi tin chuyển sang RESERVED (và PASSED), Seller thử duyệt đề nghị trả giá của Buyer B -> BỊ CHẶN CONFLICT!
    const reserveRes = await transitionAppointmentState({
      actorUserId: DEMO_USERS.minhHust.id,
      appointmentId: buyerAAppt.data.appointmentId,
      transition: 'ACCEPT_RESERVE',
      database: testDb,
      now: new Date(baseNow.getTime() + 240_000),
    });
    expect(reserveRes.ok).toBe(true);

    const blockedOnReserved = await respondPriceOfferForSeller({
      sellerId: DEMO_USERS.minhHust.id,
      input: {
        offerId: buyerBOffer.data.offerId,
        decision: 'ACCEPT',
      },
      database: testDb,
      now: new Date(baseNow.getTime() + 300_000),
    });
    expect(blockedOnReserved.ok).toBe(false);
    if (!blockedOnReserved.ok) {
      expect(blockedOnReserved.code).toBe('CONFLICT');
    }

    await testDb
      .update(schema.listings)
      .set({ status: 'PASSED' })
      .where(eq(schema.listings.id, listingId));

    const blockedOnPassed = await respondPriceOfferForSeller({
      sellerId: DEMO_USERS.minhHust.id,
      input: {
        offerId: buyerBOffer.data.offerId,
        decision: 'ACCEPT',
      },
      database: testDb,
      now: new Date(baseNow.getTime() + 360_000),
    });
    expect(blockedOnPassed.ok).toBe(false);
    if (!blockedOnPassed.ok) {
      expect(blockedOnPassed.code).toBe('CONFLICT');
    }

    // 6. Khi tin mở lại ACTIVE nhưng lời trả giá đã quá hạn 24h -> tự cập nhật sang EXPIRED và trả CONFLICT
    await testDb
      .update(schema.listings)
      .set({ status: 'ACTIVE' })
      .where(eq(schema.listings.id, listingId));

    const blockedExpired = await respondPriceOfferForSeller({
      sellerId: DEMO_USERS.minhHust.id,
      input: {
        offerId: buyerBOffer.data.offerId,
        decision: 'ACCEPT',
      },
      database: testDb,
      now: new Date(baseNow.getTime() + 25 * 3600 * 1000),
    });
    expect(blockedExpired.ok).toBe(false);
    if (!blockedExpired.ok) {
      expect(blockedExpired.code).toBe('CONFLICT');
    }
    const [expiredOfferRow] = await testDb
      .select({ status: schema.priceOffers.status })
      .from(schema.priceOffers)
      .where(eq(schema.priceOffers.id, buyerBOffer.data.offerId));
    expect(expiredOfferRow?.status).toBe('EXPIRED');
  });

  it('Test 2: scans > 120 active wishlists via SQL keyset pagination without 50-row starvation and deduplicates per recipient user', async () => {
    const suffix = crypto.randomBytes(3).toString('hex');
    const student115Id = crypto.randomUUID();
    const student120And125Id = crypto.randomUUID();
    const distractorStudentId = crypto.randomUUID();

    await testDb.insert(schema.users).values([
      {
        id: student115Id,
        email: `wl115_${suffix}@sis.hust.edu.vn`,
        username: `wl115_${suffix}`,
        fullName: 'Sinh viên Dòng 115',
        dateOfBirth: '2004-05-10',
        hanoiDistrict: 'HAI_BA_TRUNG',
        isEduVerified: true,
      },
      {
        id: student120And125Id,
        email: `wl120_125_${suffix}@sis.hust.edu.vn`,
        username: `wl120_${suffix}`,
        fullName: 'Sinh viên Dòng 120 & 125',
        dateOfBirth: '2004-08-20',
        hanoiDistrict: 'HAI_BA_TRUNG',
        isEduVerified: true,
      },
      {
        id: distractorStudentId,
        email: `wldistract_${suffix}@vnu.edu.vn`,
        username: `wldis_${suffix}`,
        fullName: 'Sinh viên Quận Khác',
        dateOfBirth: '2003-03-15',
        hanoiDistrict: 'LONG_BIEN',
        isEduVerified: true,
      },
    ]);

    const makeOrderedUuid = (index: number): string =>
      `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`;

    const rowsToInsert: Array<typeof schema.listingWishlists.$inferInsert> = [];
    for (let i = 1; i <= 130; i += 1) {
      const id = makeOrderedUuid(10_000 + i);
      if (i <= 100) {
        // 100 dòng đầu không khớp ở quận LONG_BIEN
        rowsToInsert.push({
          id,
          userId: distractorStudentId,
          keyword: `giao trinh giai tich ${suffix}`,
          courseCode: null,
          district: 'LONG_BIEN',
          maxPriceVnd: 200_000,
          isActive: true,
        });
      } else if (i === 115) {
        // Dòng 115 khớp với bài đăng mới (dùng tiếng lóng "gt1 bk")
        rowsToInsert.push({
          id,
          userId: student115Id,
          keyword: 'gt1 bk',
          courseCode: 'MI1111',
          district: 'HAI_BA_TRUNG',
          maxPriceVnd: 120_000,
          isActive: true,
        });
      } else if (i === 120 || i === 125) {
        // Dòng 120 và 125 cùng thuộc 1 sinh viên và cùng khớp bài đăng mới
        rowsToInsert.push({
          id,
          userId: student120And125Id,
          keyword: i === 120 ? 'giai tich 1' : `sach mi1111 ${suffix}`,
          courseCode: 'MI1111',
          district: i === 120 ? 'HAI_BA_TRUNG' : null,
          maxPriceVnd: 150_000,
          isActive: true,
        });
      } else {
        // Các dòng nhiễu khác tại HAI_BA_TRUNG không khớp từ khóa / mã môn
        rowsToInsert.push({
          id,
          userId: distractorStudentId,
          keyword: `tu lanh mini khong khop ${i}`,
          courseCode: 'SSH9999',
          district: 'HAI_BA_TRUNG',
          maxPriceVnd: 150_000,
          isActive: true,
        });
      }
    }

    await testDb.insert(schema.listingWishlists).values(rowsToInsert);

    const deliveredEmails: SendEmailInput[] = [];
    const mockEmailSender = vi.fn(
      async (mail: SendEmailInput): Promise<SendEmailResult> => {
        deliveredEmails.push(mail);
        return {
          delivered: true,
          mode: 'console',
          messageId: `wl-mail-${crypto.randomUUID()}`,
          attempts: 1,
          durationMs: 1,
        };
      }
    );

    const notifiedCount = await notifyMatchingWishlistsForNewListing(
      {
        listingId: crypto.randomUUID(),
        slug: `giao-trinh-giai-tich-1-mi1111-${suffix}`,
        sellerId: DEMO_USERS.minhHust.id,
        title: `Giáo trình Giải tích 1 MI1111 Bách Khoa (${suffix})`,
        searchText: `giao trinh giai tich 1 bach khoa hust mi1111 ${suffix}`,
        priceVnd: 75_000,
        isGiveaway: false,
        hanoiDistrict: 'HAI_BA_TRUNG',
        courseCode: 'MI1111',
      },
      testDb,
      {
        // Ngay cả khi kích thước mỗi trang keyset là 40 dòng (< 50), vòng lặp vẫn quét tới dòng 130
        limit: 40,
        emailSender: mockEmailSender,
        now: new Date('2026-12-18T04:00:00.000Z'),
      }
    );

    const mailsTo115 = deliveredEmails.filter(
      (m) => m.to === `wl115_${suffix}@sis.hust.edu.vn`
    );
    const mailsTo120And125 = deliveredEmails.filter(
      (m) => m.to === `wl120_125_${suffix}@sis.hust.edu.vn`
    );

    expect(mailsTo115).toHaveLength(1);
    expect(mailsTo120And125).toHaveLength(1);
    expect(notifiedCount).toBeGreaterThanOrEqual(2);
  });

  it('Test 3: enforces MINOR_16_17 guardrails (<= 3,000,000 VND, non-18+ categories, minor-safe landmarks) across Bundles and Wanted Board', async () => {
    const referenceNow = new Date();
    const dob17 = buildDateOfBirthForExactAge(17, referenceNow);
    expect(evaluateDynamicAgeTier(dob17, referenceNow)).toBe('MINOR_16_17');

    const suffix = crypto.randomBytes(3).toString('hex');
    const minor17UserId = crypto.randomUUID();
    await testDb.insert(schema.users).values({
      id: minor17UserId,
      email: `hs17_${suffix}@cva.edu.vn`,
      username: `hs17_${suffix}`,
      fullName: 'Học sinh 17 Tuổi Chu Văn An',
      dateOfBirth: dob17,
      hanoiDistrict: 'CAU_GIAY',
      isEduVerified: false,
    });

    const [allCategories, allLandmarks] = await Promise.all([
      testDb.select().from(schema.categories),
      testDb.select().from(schema.hanoiLandmarks),
    ]);

    const filteredCats = filterCategoriesForAgeTier(
      allCategories,
      'MINOR_16_17'
    );
    expect(filteredCats.every((c) => !c.requiresAdult18Plus)).toBe(true);

    const filteredLms = filterLandmarksForAgeTier(allLandmarks, 'MINOR_16_17');
    expect(filteredLms.every((l) => l.isMinorSafeSpot)).toBe(true);

    const safeLm = allLandmarks.find((l) => l.isMinorSafeSpot)!;
    let unsafeLm = allLandmarks.find((l) => !l.isMinorSafeSpot);
    if (!unsafeLm) {
      const [insertedUnsafe] = await testDb
        .insert(schema.hanoiLandmarks)
        .values({
          slug: `ngo-nho-khong-bao-ve-${suffix}`,
          name: 'Ngõ trọ sâu không có chốt bảo vệ',
          shortName: 'Ngõ trọ sâu',
          district: 'CAU_GIAY',
          landmarkType: 'OFFICE_HUB',
          lat: 21.036,
          lng: 105.79,
          safeSpotHint: 'Đầu ngõ nhỏ buổi tối',
          isMinorSafeSpot: false,
        })
        .returning();
      unsafeLm = insertedUnsafe!;
    }

    const futureDeadlineIso = new Date(
      referenceNow.getTime() + 5 * 24 * 3600 * 1000
    ).toISOString();

    // A. Bundles: Chặn tổng giá Combo 4.500.000đ (> 3.000.000đ)
    const bundleOverPrice = await createQuickBundleWithItemsForUser(
      { id: minor17UserId, dateOfBirth: dob17 },
      {
        title: 'Combo dọn góc học tập cuối năm học',
        description: 'Gom bàn học gỗ và ghế xoay còn mới nguyên cho các bạn cần',
        hanoiDistrict: safeLm.district,
        landmarkId: safeLm.id,
        moveOutDeadlineIso: futureDeadlineIso,
        items: [
          {
            title: 'Bàn học gỗ tự nhiên 1m2',
            priceVnd: 2_500_000,
            categorySlug: 'noi-that-phong-tro',
          },
          {
            title: 'Ghế công thái học lưới',
            priceVnd: 2_000_000, // Tổng = 4.500.000đ > MINOR_16_17_MAX_PRICE_VND
            categorySlug: 'noi-that-phong-tro',
          },
        ],
      },
      testDb,
      referenceNow
    );
    expect(bundleOverPrice.ok).toBe(false);
    if (!bundleOverPrice.ok) {
      expect(bundleOverPrice.code).toBe('AGE_RESTRICTED');
    }

    // B. Bundles: Chặn danh mục requiresAdult18Plus = true
    const bundleAdultCat = await createQuickBundleWithItemsForUser(
      { id: minor17UserId, dateOfBirth: dob17 },
      {
        title: 'Combo đồ công nghệ học tập',
        description: 'Pass máy tính cũ và chuột không dây tại cổng trường',
        hanoiDistrict: safeLm.district,
        landmarkId: safeLm.id,
        moveOutDeadlineIso: futureDeadlineIso,
        items: [
          {
            title: 'Laptop học lập trình cũ',
            priceVnd: 2_200_000,
            categorySlug: 'thiet-bi-gia-tri-cao-18-plus',
          },
          {
            title: 'Chuột không dây Logitech',
            priceVnd: 150_000,
            categorySlug: 'phu-kien-cong-nghe',
          },
        ],
      },
      testDb,
      referenceNow
    );
    expect(bundleAdultCat.ok).toBe(false);
    if (!bundleAdultCat.ok) {
      expect(bundleAdultCat.code).toBe('AGE_RESTRICTED');
    }

    // C. Bundles: Chặn điểm hẹn isMinorSafeSpot = false
    const bundleUnsafeSpot = await createQuickBundleWithItemsForUser(
      { id: minor17UserId, dateOfBirth: dob17 },
      {
        title: 'Combo sách ôn thi THPT Quốc gia',
        description: 'Bộ sách luyện đề Toán Lý Hóa mới tinh chưa khoanh đáp án',
        hanoiDistrict: unsafeLm.district,
        landmarkId: unsafeLm.id,
        moveOutDeadlineIso: futureDeadlineIso,
        items: [
          {
            title: 'Bộ đề Toán THPTQG 2026',
            priceVnd: 80_000,
            categorySlug: 'on-thi-thpt-ielts-hsa-tsa',
          },
          {
            title: 'Bộ đề Vật lý THPTQG 2026',
            priceVnd: 80_000,
            categorySlug: 'on-thi-thpt-ielts-hsa-tsa',
          },
        ],
      },
      testDb,
      referenceNow
    );
    expect(bundleUnsafeSpot.ok).toBe(false);
    if (!bundleUnsafeSpot.ok) {
      expect(bundleUnsafeSpot.code).toBe('AGE_RESTRICTED');
    }

    // D. Bundles: Hạ xuống <= 3.000.000đ + danh mục thường + điểm hẹn an toàn -> Thành công!
    const bundleAllowed = await createQuickBundleWithItemsForUser(
      { id: minor17UserId, dateOfBirth: dob17 },
      {
        title: 'Combo sách ôn thi IELTS & Casio FX-580',
        description: 'Gom trọn bộ sách Cambridge IELTS và máy tính Casio chính hãng',
        hanoiDistrict: safeLm.district,
        landmarkId: safeLm.id,
        moveOutDeadlineIso: futureDeadlineIso,
        items: [
          {
            title: 'Bộ sách Cambridge IELTS 16-18',
            priceVnd: 220_000,
            categorySlug: 'on-thi-thpt-ielts-hsa-tsa',
          },
          {
            title: 'Máy tính Casio FX-580VN X',
            priceVnd: 450_000,
            categorySlug: 'dung-cu-hoc-tap-casio',
          },
        ],
      },
      testDb,
      referenceNow
    );
    expect(bundleAllowed.ok).toBe(true);

    // Kiểm tra thêm createRoomClearingBundleForUser khi tổng 2 món vượt 3.000.000đ
    const item1 = await createListingForUser(
      { id: minor17UserId, dateOfBirth: dob17 },
      {
        title: 'Xe đạp địa hình đi học khung nhôm',
        description: 'Xe đạp thể thao đi học hàng ngày phanh đĩa chắc chắn',
        categoryId: allCategories.find((c) => c.slug === 'xe-dap-di-hoc')!.id,
        isGiveaway: false,
        isNegotiable: true,
        priceVnd: 1_800_000,
        condition: 'GOOD',
        hanoiDistrict: safeLm.district,
        landmarkId: safeLm.id,
        images: [],
      },
      testDb
    );
    const item2 = await createListingForUser(
      { id: minor17UserId, dateOfBirth: dob17 },
      {
        title: 'Tủ sách gỗ thông 5 tầng phòng học',
        description: 'Tủ sách gỗ thông lắp ghép chắc chắn còn rất mới',
        categoryId: allCategories.find((c) => c.slug === 'noi-that-phong-tro')!
          .id,
        isGiveaway: false,
        isNegotiable: true,
        priceVnd: 1_700_000,
        condition: 'GOOD',
        hanoiDistrict: safeLm.district,
        landmarkId: safeLm.id,
        images: [],
      },
      testDb
    );
    expect(item1.ok && item2.ok).toBe(true);
    if (item1.ok && item2.ok) {
      const existingOverTotal = await createRoomClearingBundleForUser(
        minor17UserId,
        {
          title: 'Combo xe đạp và tủ sách gỗ thông',
          description: 'Tổng 3.500.000đ vượt trần 3.000.000đ của học sinh 16-17 tuổi',
          hanoiDistrict: safeLm.district,
          landmarkId: safeLm.id,
          moveOutDeadlineIso: futureDeadlineIso,
          listingIds: [item1.data.listingId, item2.data.listingId],
        },
        testDb,
        referenceNow
      );
      expect(existingOverTotal.ok).toBe(false);
      if (!existingOverTotal.ok) {
        expect(existingOverTotal.code).toBe('AGE_RESTRICTED');
      }
    }

    // E. Wanted Board: Chặn ngân sách 4.500.000đ, danh mục 18+, điểm hẹn không an toàn
    expect(MINOR_16_17_MAX_PRICE_VND).toBe(3_000_000);

    const wantedOverBudget = await createWantedRequestForUser(
      minor17UserId,
      {
        title: 'Cần tìm xe đạp thể thao Giant đi học',
        hanoiDistrict: safeLm.district,
        landmarkId: safeLm.id,
        maxBudgetVnd: 4_500_000,
        categorySlug: 'xe-dap-di-hoc',
      },
      testDb,
      referenceNow
    );
    expect(wantedOverBudget.ok).toBe(false);
    if (!wantedOverBudget.ok) {
      expect(wantedOverBudget.code).toBe('AGE_RESTRICTED');
    }

    const wantedAdultCat = await createWantedRequestForUser(
      minor17UserId,
      {
        title: 'Cần tìm máy ảnh cũ tập chụp CLB trường',
        hanoiDistrict: safeLm.district,
        landmarkId: safeLm.id,
        maxBudgetVnd: 2_000_000,
        categorySlug: 'thiet-bi-gia-tri-cao-18-plus',
      },
      testDb,
      referenceNow
    );
    expect(wantedAdultCat.ok).toBe(false);
    if (!wantedAdultCat.ok) {
      expect(wantedAdultCat.code).toBe('AGE_RESTRICTED');
    }

    const wantedUnsafeSpot = await createWantedRequestForUser(
      minor17UserId,
      {
        title: 'Cần mua máy tính Casio FX-580VN X cũ',
        hanoiDistrict: unsafeLm.district,
        landmarkId: unsafeLm.id,
        maxBudgetVnd: 350_000,
        categorySlug: 'dung-cu-hoc-tap-casio',
      },
      testDb,
      referenceNow
    );
    expect(wantedUnsafeSpot.ok).toBe(false);
    if (!wantedUnsafeSpot.ok) {
      expect(wantedUnsafeSpot.code).toBe('AGE_RESTRICTED');
    }

    const wantedAllowed = await createWantedRequestForUser(
      minor17UserId,
      {
        title: 'Cần mua máy tính Casio FX-580VN X ôn thi',
        hanoiDistrict: safeLm.district,
        landmarkId: safeLm.id,
        maxBudgetVnd: 350_000,
        categorySlug: 'dung-cu-hoc-tap-casio',
      },
      testDb,
      referenceNow
    );
    expect(wantedAllowed.ok).toBe(true);
  });

  it('Test 4: blocks double-submit with same idempotencyKey, releases lock on transaction rollback, and prevents cross-listing media_assets attachment', async () => {
    const now = new Date('2026-12-18T05:00:00.000Z');
    const sharedKey = `idem-4g-tap-${crypto.randomUUID()}`;

    // 1. Lần 1 thất bại trong transaction (trả actionErr -> rollback) => khóa idempotency tự động nhả ra!
    const failedTxAttempt = await runWithTransactionalIdempotency(
      testDb,
      {
        scope: 'catalog.create_listing',
        userId: DEMO_USERS.minhHust.id,
        idempotencyKey: sharedKey,
        now,
      },
      async () =>
        actionErr('VALIDATION_ERROR', 'Giả lập lỗi nghiệp vụ khiến transaction rollback.')
    );
    expect(failedTxAttempt.ok).toBe(false);

    // Gửi lại cùng khóa sau khi sửa dữ liệu -> được phép claim thành công!
    const retryAfterRollback = await runWithTransactionalIdempotency(
      testDb,
      {
        scope: 'catalog.create_listing',
        userId: DEMO_USERS.minhHust.id,
        idempotencyKey: sharedKey,
        now,
      },
      async (tx) =>
        createListingForUser(
          {
            id: DEMO_USERS.minhHust.id,
            dateOfBirth: DEMO_USERS.minhHust.dateOfBirth,
          },
          {
            title: 'Đèn bàn học chống cận Rạng Đông ánh sáng vàng',
            description:
              'Đèn bàn học sinh viên bóng LED tiết kiệm điện, hẹn gặp tại cổng trường.',
            categoryId: 4,
            isGiveaway: false,
            isNegotiable: true,
            priceVnd: 95_000,
            condition: 'LIKE_NEW',
            hanoiDistrict: 'HAI_BA_TRUNG',
            landmarkId: 1,
            images: [],
          },
          tx as unknown as AppDatabase
        )
    );
    expect(retryAfterRollback.ok).toBe(true);
    if (!retryAfterRollback.ok) return;
    const listingAId = retryAfterRollback.data.listingId;

    // Bấm đúp lần 2 với CÙNG idempotencyKey -> BỊ CHẶN CONFLICT, không sinh bản ghi thứ 2!
    const duplicateListingTap = await runWithTransactionalIdempotency(
      testDb,
      {
        scope: 'catalog.create_listing',
        userId: DEMO_USERS.minhHust.id,
        idempotencyKey: sharedKey,
        now,
      },
      async (tx) =>
        createListingForUser(
          {
            id: DEMO_USERS.minhHust.id,
            dateOfBirth: DEMO_USERS.minhHust.dateOfBirth,
          },
          {
            title: 'Đèn bàn học chống cận Rạng Đông bản sao trùng lặp',
            description:
              'Bản ghi này tuyệt đối không được phép chèn vào DB khi bấm đúp.',
            categoryId: 4,
            isGiveaway: false,
            isNegotiable: true,
            priceVnd: 95_000,
            condition: 'LIKE_NEW',
            hanoiDistrict: 'HAI_BA_TRUNG',
            landmarkId: 1,
            images: [],
          },
          tx as unknown as AppDatabase
        )
    );
    expect(duplicateListingTap.ok).toBe(false);
    if (!duplicateListingTap.ok) {
      expect(duplicateListingTap.code).toBe('CONFLICT');
    }

    // Kiểm chứng tương tự trên sendChatMessageForUser (chống nhân đôi tin chat khi 4G chập chờn)
    const openedConv = await getOrCreateConversationForBuyer(
      DEMO_USERS.linhFpt.id,
      listingAId,
      testDb,
      now
    );
    expect(openedConv.ok).toBe(true);
    if (!openedConv.ok) return;

    const chatIdemKey = `chat-msg-${crypto.randomUUID()}`;
    const msgFirst = await sendChatMessageForUser(
      DEMO_USERS.linhFpt.id,
      {
        conversationId: openedConv.data.conversationId,
        content: 'Đèn bàn này còn bóng zin không bạn ơi?',
        messageType: 'TEXT',
        idempotencyKey: chatIdemKey,
      },
      testDb,
      now
    );
    expect(msgFirst.ok).toBe(true);

    const msgDuplicate = await sendChatMessageForUser(
      DEMO_USERS.linhFpt.id,
      {
        conversationId: openedConv.data.conversationId,
        content: 'Đèn bàn này còn bóng zin không bạn ơi?',
        messageType: 'TEXT',
        idempotencyKey: chatIdemKey,
      },
      testDb,
      now
    );
    expect(msgDuplicate.ok).toBe(false);
    if (!msgDuplicate.ok) {
      expect(msgDuplicate.code).toBe('CONFLICT');
    }

    const msgRowsInConv = await testDb
      .select()
      .from(schema.messages)
      .where(
        eq(schema.messages.conversationId, openedConv.data.conversationId)
      );
    expect(msgRowsInConv).toHaveLength(1);

    // Kiểm chứng claimTransactionalIdempotencyKey trực tiếp khi transaction throw -> rollback nhả khóa
    const rawRollbackKey = `raw-tx-rb-${crypto.randomUUID()}`;
    await expect(
      testDb.transaction(async (tx) => {
        const claim = await claimTransactionalIdempotencyKey(tx, {
          scope: 'raw.rollback_test',
          userId: DEMO_USERS.minhHust.id,
          idempotencyKey: rawRollbackKey,
          now,
        });
        expect(claim.claimed).toBe(true);
        throw new Error('SIMULATED_DB_FAILURE');
      })
    ).rejects.toThrow('SIMULATED_DB_FAILURE');

    const claimAfterThrow = await testDb.transaction(async (tx) =>
      claimTransactionalIdempotencyKey(tx, {
        scope: 'raw.rollback_test',
        userId: DEMO_USERS.minhHust.id,
        idempotencyKey: rawRollbackKey,
        now,
      })
    );
    expect(claimAfterThrow.claimed).toBe(true);

    // 2. Chống gắn trùng 1 media_assets đã ATTACHED cho listingA sang listingB khác
    const secondListingRes = await createListingForUser(
      {
        id: DEMO_USERS.minhHust.id,
        dateOfBirth: DEMO_USERS.minhHust.dateOfBirth,
      },
      {
        title: 'Kệ sách để bàn 3 tầng gỗ MDF chống ẩm',
        description: 'Kệ sách để bàn lắp sẵn tiện lợi, pass tại Bách Khoa.',
        categoryId: 4,
        isGiveaway: false,
        isNegotiable: true,
        priceVnd: 65_000,
        condition: 'GOOD',
        hanoiDistrict: 'HAI_BA_TRUNG',
        landmarkId: 1,
        images: [],
      },
      testDb
    );
    expect(secondListingRes.ok).toBe(true);
    if (!secondListingRes.ok) return;
    const listingBId = secondListingRes.data.listingId;

    const sharedAssetId = crypto.randomUUID();
    const sharedStorageKey = `listings/${DEMO_USERS.minhHust.id}/p05-${sharedAssetId}.webp`;
    await testDb.insert(schema.mediaAssets).values({
      id: sharedAssetId,
      ownerId: DEMO_USERS.minhHust.id,
      provider: 'oci_s3',
      storageKey: sharedStorageKey,
      publicUrl: `https://cdn.campass.vn/${sharedStorageKey}`,
      byteSize: 48_000,
      mimeType: 'image/webp',
      width: 800,
      height: 600,
      exifStripped: true,
      status: 'STAGED',
    });

    const attachToA = await verifyAndAttachMediaAssetsInTx(testDb, {
      actorUserId: DEMO_USERS.minhHust.id,
      entityType: 'LISTING',
      entityId: listingAId,
      refs: [{ assetId: sharedAssetId, storageKey: sharedStorageKey }],
    });
    expect(attachToA.ok).toBe(true);

    // Gắn lặp lại cho CHÍNH listingA (idempotent) vẫn hợp lệ
    const reattachSameEntityA = await verifyAndAttachMediaAssetsInTx(testDb, {
      actorUserId: DEMO_USERS.minhHust.id,
      entityType: 'LISTING',
      entityId: listingAId,
      refs: [{ assetId: sharedAssetId, storageKey: sharedStorageKey }],
    });
    expect(reattachSameEntityA.ok).toBe(true);

    // Thử đính kèm cùng asset đã ATTACHED cho listingA sang listingB mới -> TỪ CHỐI TUYỆT ĐỐI!
    const crossAttachToB = await verifyAndAttachMediaAssetsInTx(testDb, {
      actorUserId: DEMO_USERS.minhHust.id,
      entityType: 'LISTING',
      entityId: listingBId,
      refs: [{ assetId: sharedAssetId, storageKey: sharedStorageKey }],
    });
    expect(crossAttachToB.ok).toBe(false);

    const [assetAfterCrossAttempt] = await testDb
      .select()
      .from(schema.mediaAssets)
      .where(eq(schema.mediaAssets.id, sharedAssetId));
    expect(assetAfterCrossAttempt?.attachedEntityId).toBe(listingAId);

    // Đảm bảo danh mục gói học phần gợi ý trên /book-swap minh bạch 100%, không chứa hồ sơ sinh viên giả lập
    expect(CURATED_UNIVERSITY_COURSE_PACKS.length).toBeGreaterThanOrEqual(12);
    for (const pack of CURATED_UNIVERSITY_COURSE_PACKS) {
      expect(pack.courseCodes.length).toBeGreaterThanOrEqual(3);
      expect('isEduVerified' in pack).toBe(false);
      expect('mannerTempCelsius' in pack).toBe(false);
      expect('username' in pack).toBe(false);
    }
  });
});
