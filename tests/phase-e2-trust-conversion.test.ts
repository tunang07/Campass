import crypto from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { closeDatabaseConnections, db } from '@/db';
import { ensureDatabaseReady } from '@/db/ensure-ready';
import {
  categories,
  hanoiLandmarks,
  listings,
  meetupAppointments,
  outboxEvents,
  reviews,
  users,
  userTrustEvents,
} from '@/db/schema';
import { resetEnvCacheForTesting } from '@/lib/env';
import {
  completeAppointmentWithHandshakeForSeller,
  createAppointmentInDatabase,
  generateDynamicHandshakePayload,
  getAppointmentDetailForParticipant,
  getBuyerHandshakeQrForUser,
  transitionAppointmentState,
  verifyDynamicHandshakeToken,
} from '@/modules/appointments';
import {
  computeOfferedPriceVnd,
  createListingForUser,
  respondPriceOfferForSeller,
  submitPriceOfferForBuyer,
  type SubmitPriceOfferInput,
} from '@/modules/catalog';
import {
  dispatchPendingOutboxBatch,
  OUTBOX_TOPICS,
} from '@/modules/outbox';
import {
  applyDealCompletedMannerTemp,
  applyLateCancelMannerTempPenalty,
  applyNoShowMannerTempPenalty,
  canClaimGiveaway,
  computeBaseDealMannerDelta,
  getTrustPassportByUsername,
  grantEduVerifiedMannerTemp,
  parseMannerTempCelsius,
  submitAppointmentReviewForUser,
} from '@/modules/trust';
import {
  getListingDetailBySlug,
  searchListings,
} from '@/services/search.service';

describe('Phase E2 — Manner Temp 36.5°C, QR Handshake 60s, 1-Tap Offers & Double-Blind Review', () => {
  let landmarkId = 1;
  let furnitureCatId = 1;

  async function seedTestUser(params: {
    prefix: string;
    isEduVerified?: boolean;
    mannerTemp?: string;
  }): Promise<{ id: string; username: string }> {
    const id = crypto.randomUUID();
    const suffix = crypto.randomBytes(3).toString('hex');
    const username = `${params.prefix}_${suffix}`;
    await db.insert(users).values({
      id,
      username,
      email: `${username}@hust.edu.vn`,
      fullName: `Sinh viên ${username}`,
      dateOfBirth: '2003-04-15',
      persona: 'UNIVERSITY_STUDENT',
      isEduVerified: params.isEduVerified ?? false,
      hanoiDistrict: 'HAI_BA_TRUNG',
      primaryLandmarkId: landmarkId,
      mannerTempCelsius: params.mannerTemp ?? '36.5',
    });
    return { id, username };
  }

  async function seedCompletedAppointment(params: {
    buyerId: string;
    sellerId: string;
    priceVnd: number;
    completedAt?: Date;
  }): Promise<{ appointmentId: string; listingId: string }> {
    const listingId = crypto.randomUUID();
    const appointmentId = crypto.randomUUID();
    const suffix = crypto.randomBytes(3).toString('hex');
    const ts = params.completedAt ?? new Date();

    await db.insert(listings).values({
      id: listingId,
      sellerId: params.sellerId,
      categoryId: furnitureCatId,
      title: `Món đồ test E2 ${suffix}`,
      searchText: `mon do test e2 ${suffix}`,
      slug: `e2-item-${suffix}`,
      description: 'Món đồ kiểm thử tự động cho Phase E2.',
      priceVnd: params.priceVnd,
      isGiveaway: params.priceVnd === 0,
      condition: 'GOOD',
      hanoiDistrict: 'HAI_BA_TRUNG',
      landmarkId,
      status: 'PASSED',
      images: [],
    });

    await db.insert(meetupAppointments).values({
      id: appointmentId,
      appointmentCode: `E2-${suffix.toUpperCase()}`,
      listingId,
      buyerId: params.buyerId,
      sellerId: params.sellerId,
      agreedReferencePriceVnd: params.priceVnd,
      status: 'COMPLETED_PASSED',
      meetupLandmarkId: landmarkId,
      meetupScheduledAt: ts,
      completedAt: ts,
      idempotencyKey: `e2-completed:${appointmentId}`,
      createdAt: ts,
      updatedAt: ts,
    });

    return { appointmentId, listingId };
  }

  beforeAll(async () => {
    await closeDatabaseConnections();
    process.env.DATABASE_URL = 'pglite://memory';
    resetEnvCacheForTesting();
    globalThis.__campassDbBootstrappedPromise = undefined;
    await ensureDatabaseReady();

    const [lmRows, catRows] = await Promise.all([
      db.select({ id: hanoiLandmarks.id }).from(hanoiLandmarks).limit(1),
      db
        .select({ id: categories.id })
        .from(categories)
        .where(eq(categories.slug, 'noi-that-phong-tro'))
        .limit(1),
    ]);

    landmarkId = lmRows[0]!.id;
    furnitureCatId = catRows[0]!.id;
  });

  afterAll(async () => {
    await closeDatabaseConnections();
  });

  describe('1. Manner Temp 36.5°C & Anti-Sybil Ring', () => {
    it('cộng +1.5°C đúng 1 lần khi xác thực .edu.vn và giảm dần theo số lần giao dịch cùng cặp', async () => {
      const u1 = await seedTestUser({ prefix: 'e2_edu_u1' });
      const u2 = await seedTestUser({ prefix: 'e2_edu_u2' });

      const firstEdu = await grantEduVerifiedMannerTemp(u1.id, db);
      expect(firstEdu.alreadyGranted).toBe(false);
      expect(firstEdu.deltaCelsius).toBe(1.5);
      expect(firstEdu.resultingTempCelsius).toBe(38.0);

      // Gọi lần 2 -> không cộng lặp
      const secondEdu = await grantEduVerifiedMannerTemp(u1.id, db);
      expect(secondEdu.alreadyGranted).toBe(true);
      expect(secondEdu.deltaCelsius).toBe(0);
      expect(secondEdu.resultingTempCelsius).toBe(38.0);

      // Lặp giao dịch cùng cặp (u1, u2) ở mức giá 500.000đ -> giảm dần theo 1 / (1 + 2*c)
      const d0 = computeBaseDealMannerDelta(0, 500_000);
      const d1 = computeBaseDealMannerDelta(1, 500_000);
      const d2 = computeBaseDealMannerDelta(2, 500_000);
      expect(d0).toBe(0.8);
      expect(d1).toBe(0.3);
      expect(d2).toBe(0.2);
      expect(d0).toBeGreaterThan(d1);
      expect(d1).toBeGreaterThan(d2);

      const appt1 = await seedCompletedAppointment({
        buyerId: u1.id,
        sellerId: u2.id,
        priceVnd: 500_000,
      });
      const res1 = await applyDealCompletedMannerTemp(
        {
          appointmentId: appt1.appointmentId,
          buyerId: u1.id,
          sellerId: u2.id,
          priceVnd: 500_000,
        },
        db
      );
      expect(res1.buyer.deltaCelsius).toBe(0.8);

      const appt2 = await seedCompletedAppointment({
        buyerId: u1.id,
        sellerId: u2.id,
        priceVnd: 500_000,
      });
      const res2 = await applyDealCompletedMannerTemp(
        {
          appointmentId: appt2.appointmentId,
          buyerId: u1.id,
          sellerId: u2.id,
          priceVnd: 500_000,
        },
        db
      );
      expect(res2.buyer.deltaCelsius).toBe(0.3);
      expect(res2.buyer.deltaCelsius).toBeLessThan(res1.buyer.deltaCelsius);
    });

    it('cắt trần tăng hàng tuần tối đa +2.0°C / 7 ngày cho mỗi user', async () => {
      const capUser = await seedTestUser({ prefix: 'e2_cap_main' });
      const partners = await Promise.all([
        seedTestUser({ prefix: 'e2_cap_p1' }),
        seedTestUser({ prefix: 'e2_cap_p2' }),
        seedTestUser({ prefix: 'e2_cap_p3' }),
        seedTestUser({ prefix: 'e2_cap_p4' }),
      ]);

      const deltas: number[] = [];
      for (const partner of partners) {
        const appt = await seedCompletedAppointment({
          buyerId: capUser.id,
          sellerId: partner.id,
          priceVnd: 500_000, // base = +0.8°C
        });
        const outcome = await applyDealCompletedMannerTemp(
          {
            appointmentId: appt.appointmentId,
            buyerId: capUser.id,
            sellerId: partner.id,
            priceVnd: 500_000,
          },
          db
        );
        deltas.push(outcome.buyer.deltaCelsius);
      }

      // 0.8 + 0.8 + 0.4 (trimmed) + 0.0 (capped) = 2.0°C tổng tuần
      expect(deltas).toEqual([0.8, 0.8, 0.4, 0]);
      const [row] = await db
        .select({ mannerTempCelsius: users.mannerTempCelsius })
        .from(users)
        .where(eq(users.id, capUser.id))
        .limit(1);
      expect(parseMannerTempCelsius(row?.mannerTempCelsius)).toBe(38.5);
    });

    it('triệt tiêu về 0 và ghi SYBIL_RING_SUPPRESSED khi phát hiện vòng tròn 3 tài khoản khép kín A->B->C->A', async () => {
      const userA = await seedTestUser({ prefix: 'e2_ring_a' });
      const userB = await seedTestUser({ prefix: 'e2_ring_b' });
      const userC = await seedTestUser({ prefix: 'e2_ring_c' });

      // A -> B (hợp lệ)
      const ab = await seedCompletedAppointment({
        buyerId: userA.id,
        sellerId: userB.id,
        priceVnd: 300_000,
      });
      const abRes = await applyDealCompletedMannerTemp(
        {
          appointmentId: ab.appointmentId,
          buyerId: userA.id,
          sellerId: userB.id,
          priceVnd: 300_000,
        },
        db
      );
      expect(abRes.sybilRingSuppressed).toBe(false);
      expect(abRes.buyer.deltaCelsius).toBeGreaterThan(0);

      // B -> C (chưa khép kín -> hợp lệ)
      const bc = await seedCompletedAppointment({
        buyerId: userB.id,
        sellerId: userC.id,
        priceVnd: 300_000,
      });
      const bcRes = await applyDealCompletedMannerTemp(
        {
          appointmentId: bc.appointmentId,
          buyerId: userB.id,
          sellerId: userC.id,
          priceVnd: 300_000,
        },
        db
      );
      expect(bcRes.sybilRingSuppressed).toBe(false);

      // C -> A (khép vòng tròn 3 tài khoản {A, B, C} không có giao dịch với người ngoài -> PHẢI TRIỆT TIÊU!)
      const ca = await seedCompletedAppointment({
        buyerId: userC.id,
        sellerId: userA.id,
        priceVnd: 300_000,
      });
      const caRes = await applyDealCompletedMannerTemp(
        {
          appointmentId: ca.appointmentId,
          buyerId: userC.id,
          sellerId: userA.id,
          priceVnd: 300_000,
        },
        db
      );

      expect(caRes.sybilRingSuppressed).toBe(true);
      expect(caRes.buyer.deltaCelsius).toBe(0);
      expect(caRes.seller.deltaCelsius).toBe(0);
      expect(caRes.buyer.reason).toBe('SYBIL_RING_SUPPRESSED');
      expect(caRes.seller.reason).toBe('SYBIL_RING_SUPPRESSED');

      const trustLogRows = await db
        .select()
        .from(userTrustEvents)
        .where(
          and(
            eq(userTrustEvents.appointmentId, ca.appointmentId),
            eq(userTrustEvents.reason, 'SYBIL_RING_SUPPRESSED')
          )
        );
      expect(trustLogRows).toHaveLength(2);
    });

    it('phạt NO_SHOW -2.5°C, hủy sát giờ -0.8°C và khóa canClaimGiveaway khi < 34.0°C', async () => {
      const flaker = await seedTestUser({ prefix: 'e2_flaker' });
      const reporter = await seedTestUser({ prefix: 'e2_reporter' });

      expect(canClaimGiveaway(36.5)).toBe(true);
      expect(canClaimGiveaway(34.0)).toBe(true);
      expect(canClaimGiveaway(33.9)).toBe(false);

      // NO_SHOW lần 1: 36.5 -> 34.0
      const p1 = await applyNoShowMannerTempPenalty(
        { absentUserId: flaker.id, reporterUserId: reporter.id },
        db
      );
      expect(p1.deltaCelsius).toBe(-2.5);
      expect(p1.resultingTempCelsius).toBe(34.0);
      expect(canClaimGiveaway(p1.resultingTempCelsius)).toBe(true);

      // Hủy sát giờ < 2h: 34.0 -> 33.2 (< 34.0 -> khóa nhận đồ tặng 0đ)
      const p2 = await applyLateCancelMannerTempPenalty(
        { actorUserId: flaker.id, counterpartyId: reporter.id },
        db
      );
      expect(p2.deltaCelsius).toBe(-0.8);
      expect(p2.resultingTempCelsius).toBe(33.2);
      expect(canClaimGiveaway(p2.resultingTempCelsius)).toBe(false);

      // Kiểm chứng server chặn thật khi flaker đặt lịch nhận đồ tặng 0đ
      const giveawaySeller = await seedTestUser({
        prefix: 'e2_giveaway_seller',
      });
      const giveawayId = crypto.randomUUID();
      await db.insert(listings).values({
        id: giveawayId,
        sellerId: giveawaySeller.id,
        categoryId: furnitureCatId,
        title: 'Sách tặng miễn phí cho sinh viên Bách Khoa',
        searchText: 'sach tang mien phi cho sinh vien bach khoa',
        slug: `e2-giveaway-${crypto.randomBytes(3).toString('hex')}`,
        description: 'Tặng miễn phí tại cổng trường.',
        priceVnd: 0,
        isGiveaway: true,
        condition: 'GOOD',
        hanoiDistrict: 'HAI_BA_TRUNG',
        landmarkId,
        status: 'ACTIVE',
        createdAt: new Date(Date.now() - 60 * 60 * 1000),
        images: [],
      });

      const blockedGiveaway = await createAppointmentInDatabase(
        {
          buyerId: flaker.id,
          listingId: giveawayId,
          meetupLandmarkId: landmarkId,
          meetupScheduledAt: new Date(Date.now() + 24 * 3600 * 1000),
        },
        db
      );
      expect(blockedGiveaway.ok).toBe(false);
      if (!blockedGiveaway.ok) {
        expect(blockedGiveaway.code).toBe('FORBIDDEN');
      }
    });
  });

  describe('2. QR Handshake 60s (Stateless HMAC, Strict Buyer-Only DTO & Atomic Settlement)', () => {
    it('Buyer lấy được qrSvg + fallbackCode6 trong khung giờ, Seller DTO luôn null; chấp nhận t & t-1, từ chối t-2 và chữ ký giả', async () => {
      const seller = await seedTestUser({ prefix: 'e2_qr_seller' });
      const buyer = await seedTestUser({ prefix: 'e2_qr_buyer' });
      const listingId = crypto.randomUUID();

      await db.insert(listings).values({
        id: listingId,
        sellerId: seller.id,
        categoryId: furnitureCatId,
        title: 'Bàn học gỗ thông 100cm pass nhanh E2',
        searchText: 'ban hoc go thong 100cm pass nhanh e2',
        slug: `e2-qr-item-${crypto.randomBytes(3).toString('hex')}`,
        description: 'Bàn chắc chắn, kiểm tra trực tiếp tại cổng trường.',
        priceVnd: 220_000,
        isGiveaway: false,
        condition: 'LIKE_NEW',
        hanoiDistrict: 'HAI_BA_TRUNG',
        landmarkId,
        status: 'ACTIVE',
        images: [],
      });

      const baseNow = new Date('2026-12-20T08:00:00.000Z');
      const scheduledAt = new Date('2026-12-20T12:00:00.000Z'); // +4h sau baseNow

      const created = await createAppointmentInDatabase(
        {
          buyerId: buyer.id,
          listingId,
          meetupLandmarkId: landmarkId,
          meetupScheduledAt: scheduledAt,
        },
        db,
        baseNow
      );
      expect(created.ok).toBe(true);
      if (!created.ok) return;

      const apptId = created.data.appointmentId;
      const accepted = await transitionAppointmentState({
        actorUserId: seller.id,
        appointmentId: apptId,
        transition: 'ACCEPT_RESERVE',
        database: db,
        now: baseNow,
      });
      expect(accepted.ok).toBe(true);

      // Ngoài khung giờ (> 2h trước hẹn): Buyer vẫn chưa thấy QR
      const buyerTooEarly = await getAppointmentDetailForParticipant(
        buyer.id,
        apptId,
        db,
        new Date('2026-12-20T09:00:00.000Z') // -3h
      );
      expect(buyerTooEarly?.buyerHandshakeQr).toBeNull();

      // Trong khung giờ (tại giờ hẹn): Buyer lấy được qrSvg + fallbackCode6; Seller LUÔN null!
      const meetupNow = new Date('2026-12-20T11:30:15.000Z'); // -30 phút
      const buyerDetail = await getAppointmentDetailForParticipant(
        buyer.id,
        apptId,
        db,
        meetupNow
      );
      const sellerDetail = await getAppointmentDetailForParticipant(
        seller.id,
        apptId,
        db,
        meetupNow
      );
      const sellerQrActionRes = await getBuyerHandshakeQrForUser({
        actorUserId: seller.id,
        appointmentId: apptId,
        database: db,
        now: meetupNow,
      });

      expect(buyerDetail?.buyerHandshakeQr).not.toBeNull();
      expect(buyerDetail?.buyerHandshakeQr?.qrSvg).toContain('<svg ');
      expect(buyerDetail?.buyerHandshakeQr?.fallbackCode6).toMatch(/^\d{6}$/);
      expect(sellerDetail?.buyerHandshakeQr).toBeNull();
      expect(sellerQrActionRes.ok && sellerQrActionRes.data.handshakeQr).toBeNull();

      // Kiểm chứng bucket t, t-1, t-2 và chữ ký giả 1 ký tự
      const payloadT = generateDynamicHandshakePayload({
        appointmentId: apptId,
        buyerId: buyer.id,
        now: meetupNow,
      });
      const payloadTMinus1 = generateDynamicHandshakePayload({
        appointmentId: apptId,
        buyerId: buyer.id,
        now: new Date(meetupNow.getTime() - 60_000),
      });
      const payloadTMinus2 = generateDynamicHandshakePayload({
        appointmentId: apptId,
        buyerId: buyer.id,
        now: new Date(meetupNow.getTime() - 120_000),
      });

      expect(
        verifyDynamicHandshakeToken({
          appointmentId: apptId,
          buyerId: buyer.id,
          input: payloadT.token,
          now: meetupNow,
        }).valid
      ).toBe(true);

      expect(
        verifyDynamicHandshakeToken({
          appointmentId: apptId,
          buyerId: buyer.id,
          input: payloadTMinus1.token,
          now: meetupNow,
        }).valid
      ).toBe(true);

      expect(
        verifyDynamicHandshakeToken({
          appointmentId: apptId,
          buyerId: buyer.id,
          input: payloadT.fallbackCode6,
          now: meetupNow,
        }).valid
      ).toBe(true);

      const expiredCheck = verifyDynamicHandshakeToken({
        appointmentId: apptId,
        buyerId: buyer.id,
        input: payloadTMinus2.token,
        now: meetupNow,
      });
      expect(expiredCheck.valid).toBe(false);
      if (!expiredCheck.valid) {
        expect(expiredCheck.reason).toBe('EXPIRED_BUCKET');
      }

      // Sửa 1 ký tự cuối của chữ ký -> bị từ chối
      const lastChar = payloadT.token.slice(-1);
      const tamperedToken = `${payloadT.token.slice(0, -1)}${lastChar === 'a' ? 'b' : 'a'}`;
      const tamperedCheck = verifyDynamicHandshakeToken({
        appointmentId: apptId,
        buyerId: buyer.id,
        input: tamperedToken,
        now: meetupNow,
      });
      expect(tamperedCheck.valid).toBe(false);
      if (!tamperedCheck.valid) {
        expect(tamperedCheck.reason).toBe('INVALID_SIGNATURE');
      }

      // Seller hoàn tất bằng QR động -> COMPLETED_PASSED + tăng nhiệt độ uy tín cả 2 bên
      const completedRes = await completeAppointmentWithHandshakeForSeller({
        actorUserId: seller.id,
        appointmentId: apptId,
        handshakeInput: payloadT.token,
        database: db,
        now: meetupNow,
      });
      expect(completedRes.ok).toBe(true);
      if (completedRes.ok) {
        expect(completedRes.data.newStatus).toBe('COMPLETED_PASSED');
      }

      const [updatedBuyer] = await db
        .select({ mannerTempCelsius: users.mannerTempCelsius })
        .from(users)
        .where(eq(users.id, buyer.id))
        .limit(1);
      const [updatedSeller] = await db
        .select({ mannerTempCelsius: users.mannerTempCelsius })
        .from(users)
        .where(eq(users.id, seller.id))
        .limit(1);
      expect(parseMannerTempCelsius(updatedBuyer?.mannerTempCelsius)).toBeGreaterThan(36.5);
      expect(parseMannerTempCelsius(updatedSeller?.mannerTempCelsius)).toBeGreaterThan(36.5);
    });
  });

  describe('3. 1-Tap Polite Offer (-5% / -10% / -15%) & Secret Auto-Accept Floor', () => {
    it('ẩn hoàn toàn autoAcceptFloorPriceVnd khỏi Public DTO, chặn discount ngoài {5,10,15}, tự chốt AUTO_ACCEPTED và ghi outbox khi PENDING', async () => {
      const seller = await seedTestUser({ prefix: 'e2_offer_seller' });
      const buyerAuto = await seedTestUser({ prefix: 'e2_offer_buyer1' });
      const buyerPending = await seedTestUser({ prefix: 'e2_offer_buyer2' });

      // Tạo tin 200.000đ với giá sàn bí mật 185.000đ
      // -5% = 190.000đ >= 185.000đ -> AUTO_ACCEPTED
      // -15% = 170.000đ < 185.000đ -> PENDING + Outbox PRICE_OFFER_RECEIVED
      const createdListing = await createListingForUser(
        { id: seller.id, dateOfBirth: '2003-04-15' },
        {
          title: 'Ghế xoay công thái học sinh viên còn mới',
          description: 'Ghế ngồi học êm lưng, nâng hạ thủy lực còn mượt mà.',
          categoryId: furnitureCatId,
          isGiveaway: false,
          isNegotiable: true,
          priceVnd: 200_000,
          autoAcceptFloorPriceVnd: 185_000,
          condition: 'LIKE_NEW',
          hanoiDistrict: 'HAI_BA_TRUNG',
          landmarkId,
          images: [],
        },
        db
      );
      expect(createdListing.ok).toBe(true);
      if (!createdListing.ok) return;

      const { listingId, slug } = createdListing.data;

      // 1. Kiểm chứng Public Listing DTO (cả search & detail) KHÔNG chứa autoAcceptFloorPriceVnd
      const detailDto = await getListingDetailBySlug(slug, db);
      expect(detailDto).not.toBeNull();
      expect('autoAcceptFloorPriceVnd' in (detailDto as object)).toBe(false);

      const searchRes = await searchListings({ sellerId: seller.id }, db);
      const foundCard = searchRes.items.find((i) => i.id === listingId);
      expect(foundCard).toBeDefined();
      expect('autoAcceptFloorPriceVnd' in (foundCard as object)).toBe(false);

      // 2. Discount ngoài {5, 10, 15} bị Zod chặn
      const badDiscount = await submitPriceOfferForBuyer({
        buyerId: buyerAuto.id,
        input: {
          listingId,
          discountPercent: 25 as 5,
          idempotencyKey: crypto.randomUUID(),
        } as SubmitPriceOfferInput,
        database: db,
      });
      expect(badDiscount.ok).toBe(false);
      if (!badDiscount.ok) {
        expect(badDiscount.code).toBe('VALIDATION_ERROR');
      }

      // 3. Offer -5% (190.000đ >= 185.000đ) -> AUTO_ACCEPTED ngay lập tức
      expect(computeOfferedPriceVnd(200_000, 5)).toBe(190_000);
      const autoRes = await submitPriceOfferForBuyer({
        buyerId: buyerAuto.id,
        input: {
          listingId,
          discountPercent: 5,
          idempotencyKey: crypto.randomUUID(),
        },
        database: db,
      });
      expect(autoRes.ok).toBe(true);
      if (autoRes.ok) {
        expect(autoRes.data.status).toBe('AUTO_ACCEPTED');
        expect(autoRes.data.agreedPriceVnd).toBe(190_000);
      }

      // 4. Offer -15% (170.000đ < 185.000đ) -> PENDING + ghi outbox_events PRICE_OFFER_RECEIVED
      expect(computeOfferedPriceVnd(200_000, 15)).toBe(170_000);
      const pendingRes = await submitPriceOfferForBuyer({
        buyerId: buyerPending.id,
        input: {
          listingId,
          discountPercent: 15,
          idempotencyKey: crypto.randomUUID(),
        },
        database: db,
      });
      expect(pendingRes.ok).toBe(true);
      if (!pendingRes.ok) return;
      expect(pendingRes.data.status).toBe('PENDING');
      expect(pendingRes.data.agreedPriceVnd).toBeNull();

      const offerOutboxRows = await db
        .select()
        .from(outboxEvents)
        .where(
          and(
            eq(outboxEvents.topic, OUTBOX_TOPICS.PRICE_OFFER_RECEIVED),
            eq(outboxEvents.aggregateId, pendingRes.data.offerId)
          )
        );
      expect(offerOutboxRows).toHaveLength(1);

      // Seller đồng ý 1 chạm -> ACCEPTED
      const acceptRes = await respondPriceOfferForSeller({
        sellerId: seller.id,
        input: { offerId: pendingRes.data.offerId, decision: 'ACCEPT' },
        database: db,
      });
      expect(acceptRes.ok).toBe(true);
      if (acceptRes.ok) {
        expect(acceptRes.data.status).toBe('ACCEPTED');
        expect(acceptRes.data.agreedPriceVnd).toBe(170_000);
      }
    });
  });

  describe('4. Double-Blind Review 7 ngày & Outbox Auto-Reveal', () => {
    it('ẩn Review 1 (published_at IS NULL), mở đồng thời cả 2 khi có Review 2, và mở khóa review đơn lẻ qua REVIEW_BLIND_WINDOW_PUBLISH', async () => {
      const seller = await seedTestUser({ prefix: 'e2_rev_seller' });
      const buyer = await seedTestUser({ prefix: 'e2_rev_buyer' });

      // Lịch hẹn 1: kiểm chứng cả 2 bên cùng đánh giá -> mở ngay lập tức
      const apptBoth = await seedCompletedAppointment({
        buyerId: buyer.id,
        sellerId: seller.id,
        priceVnd: 120_000,
      });

      const rev1 = await submitAppointmentReviewForUser(
        buyer.id,
        {
          appointmentId: apptBoth.appointmentId,
          rating: 5,
          isOnTime: true,
          comment: 'Bạn bán rất nhiệt tình, đúng giờ tại cổng trường!',
        },
        db
      );
      expect(rev1.ok).toBe(true);
      if (rev1.ok) {
        expect(rev1.data.published).toBe(false);
      }

      // Kiểm chứng Review 1 ẩn khỏi truy vấn công khai (published_at IS NULL)
      const [rev1Row] = await db
        .select({ publishedAt: reviews.publishedAt })
        .from(reviews)
        .where(eq(reviews.id, rev1.ok ? rev1.data.reviewId : ''))
        .limit(1);
      expect(rev1Row?.publishedAt).toBeNull();

      const sellerPassportBefore = await getTrustPassportByUsername(
        seller.username,
        db
      );
      expect(sellerPassportBefore?.reviewsCount).toBe(0);
      expect(sellerPassportBefore?.reviews).toHaveLength(0);

      // Kiểm chứng sự kiện REVIEW_BLIND_WINDOW_PUBLISH đã được xếp lịch sau 7 ngày
      const revealOutbox = await db
        .select()
        .from(outboxEvents)
        .where(
          and(
            eq(outboxEvents.topic, OUTBOX_TOPICS.REVIEW_BLIND_WINDOW_PUBLISH),
            eq(outboxEvents.aggregateId, apptBoth.appointmentId)
          )
        );
      expect(revealOutbox).toHaveLength(1);

      // Review 2 (Seller -> Buyer) kích hoạt công khai đồng thời cả 2 đánh giá!
      const rev2 = await submitAppointmentReviewForUser(
        seller.id,
        {
          appointmentId: apptBoth.appointmentId,
          rating: 5,
          isOnTime: true,
          comment: 'Bạn mua lịch sự, kiểm tra đồ kỹ và đúng hẹn.',
        },
        db
      );
      expect(rev2.ok).toBe(true);
      if (rev2.ok) {
        expect(rev2.data.published).toBe(true);
      }

      const [sellerPassportAfter, buyerPassportAfter] = await Promise.all([
        getTrustPassportByUsername(seller.username, db),
        getTrustPassportByUsername(buyer.username, db),
      ]);
      expect(sellerPassportAfter?.reviewsCount).toBe(1);
      expect(buyerPassportAfter?.reviewsCount).toBe(1);

      // Lịch hẹn 2: chỉ có 1 review đơn lẻ -> handler REVIEW_BLIND_WINDOW_PUBLISH mở khóa sau 7 ngày
      const sellerSolo = await seedTestUser({ prefix: 'e2_solo_seller' });
      const buyerSolo = await seedTestUser({ prefix: 'e2_solo_buyer' });
      const apptSolo = await seedCompletedAppointment({
        buyerId: buyerSolo.id,
        sellerId: sellerSolo.id,
        priceVnd: 90_000,
      });

      const soloRev = await submitAppointmentReviewForUser(
        buyerSolo.id,
        {
          appointmentId: apptSolo.appointmentId,
          rating: 4,
          isOnTime: true,
          comment: 'Sách sạch đẹp như mô tả, cảm ơn bạn nhiều!',
        },
        db
      );
      expect(soloRev.ok).toBe(true);

      const beforeDispatch = await getTrustPassportByUsername(
        sellerSolo.username,
        db
      );
      expect(beforeDispatch?.reviewsCount).toBe(0);

      // Đẩy next_retry_at về quá khứ mô phỏng đã qua hạn 7 ngày -> chạy Outbox Dispatcher
      await db
        .update(outboxEvents)
        .set({ nextRetryAt: new Date(Date.now() - 1000) })
        .where(
          and(
            eq(outboxEvents.topic, OUTBOX_TOPICS.REVIEW_BLIND_WINDOW_PUBLISH),
            eq(outboxEvents.aggregateId, apptSolo.appointmentId)
          )
        );

      const dispatchStats = await dispatchPendingOutboxBatch(db, { limit: 20 });
      expect(dispatchStats.processed).toBeGreaterThanOrEqual(1);

      const afterDispatch = await getTrustPassportByUsername(
        sellerSolo.username,
        db
      );
      expect(afterDispatch?.reviewsCount).toBe(1);
      expect(afterDispatch?.reviews[0]?.comment).toContain('Sách sạch đẹp');
    });
  });
});
