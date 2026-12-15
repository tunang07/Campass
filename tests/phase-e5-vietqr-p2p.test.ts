import crypto from 'node:crypto';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { closeDatabaseConnections, db } from '@/db';
import { ensureDatabaseReady } from '@/db/ensure-ready';
import {
  categories,
  hanoiLandmarks,
  listings,
  meetupAppointments,
  users,
} from '@/db/schema';
import { encryptSensitiveText } from '@/lib/crypto';
import { resetEnvCacheForTesting } from '@/lib/env';
import {
  createAppointmentInDatabase,
  generateDynamicHandshakePayload,
  transitionAppointmentState,
} from '@/modules/appointments';
import { eraseAccountPiiInDatabase } from '@/modules/identity';
import {
  buildVietQrEmvcoPayload,
  computeCrc16CcittFalse,
  getBuyerMeetupVietQrForUser,
  getMyPayoutBankSummaryForUser,
  renderVietQrP2pSvg,
  updatePayoutBankForUser,
  VIETNAM_BANKS_SSOT,
} from '@/modules/payments';
import { getTrustPassportByUsername } from '@/modules/trust';
import {
  getListingDetailBySlug,
  searchListings,
} from '@/services/search.service';

function parseEmvTlvMap(payload: string): Map<string, string> {
  const result = new Map<string, string>();
  let offset = 0;
  while (offset < payload.length) {
    const tag = payload.slice(offset, offset + 2);
    const len = Number(payload.slice(offset + 2, offset + 4));
    const value = payload.slice(offset + 4, offset + 4 + len);
    result.set(tag, value);
    offset += 4 + len;
  }
  return result;
}

describe('Phase E5 — VietQR P2P Direct (EMVCo Napas 247), Anti-Deposit-Scam Window, PDPL Erasure & Tech Debt', () => {
  let landmarkId = 1;
  let bookCatId = 1;

  async function seedUser(prefix: string): Promise<{
    id: string;
    username: string;
  }> {
    const id = crypto.randomUUID();
    const suffix = crypto.randomBytes(3).toString('hex');
    const username = `${prefix}_${suffix}`;
    await db.insert(users).values({
      id,
      username,
      email: `${username}@hust.edu.vn`,
      fullName: `Sinh viên ${username}`,
      dateOfBirth: '2003-06-15',
      persona: 'UNIVERSITY_STUDENT',
      isEduVerified: true,
      hanoiDistrict: 'HAI_BA_TRUNG',
      primaryLandmarkId: landmarkId,
      phoneEncrypted: encryptSensitiveText('0912345678', {
        preferredVersion: 'v1',
      }),
    });
    return { id, username };
  }

  beforeAll(async () => {
    await closeDatabaseConnections();
    process.env.DATABASE_URL = 'pglite://memory';
    resetEnvCacheForTesting();
    globalThis.__campassDbBootstrappedPromise = undefined;
    await ensureDatabaseReady();

    const [lmRows, catRows] = await Promise.all([
      db.select({ id: hanoiLandmarks.id }).from(hanoiLandmarks).limit(1),
      db.select({ id: categories.id }).from(categories).limit(1),
    ]);
    landmarkId = lmRows[0]!.id;
    bookCatId = catRows[0]!.id;
  });

  afterAll(async () => {
    await closeDatabaseConnections();
  });

  describe('1. EMVCo Napas 247 TLV & CRC-16/CCITT-FALSE', () => {
    it('khớp vector chuẩn CRC-16/CCITT-FALSE ("123456789" -> "29B1"), đóng gói đúng TLV & vẽ SVG cục bộ', () => {
      expect(VIETNAM_BANKS_SSOT.length).toBeGreaterThanOrEqual(15);
      expect(computeCrc16CcittFalse('123456789')).toBe('29B1');

      const payload = buildVietQrEmvcoPayload({
        bankBin: '970436',
        accountNumber: '0123456789',
        amountVnd: 185_000,
        description: 'CP AB12CD Giáo trình ĐH Bách Khoa rất dài!',
      });

      expect(payload.startsWith('000201010212')).toBe(true);

      const topTags = parseEmvTlvMap(payload);
      expect(topTags.get('00')).toBe('01');
      expect(topTags.get('01')).toBe('12');
      expect(topTags.get('53')).toBe('704');
      expect(topTags.get('54')).toBe('185000');
      expect(topTags.get('58')).toBe('VN');

      const tag38 = parseEmvTlvMap(topTags.get('38') ?? '');
      expect(tag38.get('00')).toBe('A000000727');
      expect(tag38.get('02')).toBe('QRIBFTTA');

      const beneficiary = parseEmvTlvMap(tag38.get('01') ?? '');
      expect(beneficiary.get('00')).toBe('970436');
      expect(beneficiary.get('01')).toBe('0123456789');

      const tag62 = parseEmvTlvMap(topTags.get('62') ?? '');
      const desc = tag62.get('08') ?? '';
      expect(desc.length).toBeGreaterThan(0);
      expect(desc.length).toBeLessThanOrEqual(25);
      expect(desc).toMatch(/^[A-Za-z0-9 ]+$/);
      expect(desc.startsWith('CP AB12CD Giao trinh DH')).toBe(true);

      // Kiểm chứng CRC-16 ở cuối (tag 63 độ dài 04)
      const providedCrc = topTags.get('63') ?? '';
      expect(providedCrc).toMatch(/^[0-9A-F]{4}$/);
      expect(payload.slice(-8, -4)).toBe('6304');
      expect(computeCrc16CcittFalse(payload.slice(0, -4))).toBe(providedCrc);

      // Static QR khi amountVnd = 0 không gắn tag 54 và dùng tag 01 = '11'
      const staticPayload = buildVietQrEmvcoPayload({
        bankBin: '970422',
        accountNumber: '88886666',
        amountVnd: 0,
      });
      const staticTags = parseEmvTlvMap(staticPayload);
      expect(staticTags.get('01')).toBe('11');
      expect(staticTags.has('54')).toBe(false);
      expect(staticTags.has('62')).toBe(false);

      // Render SVG cục bộ (0 URL ngoài như img.vietqr.io)
      const svg = renderVietQrP2pSvg({
        bankBin: '970436',
        accountNumber: '0123456789',
        amountVnd: 185_000,
        description: 'CP AB12CD',
      });
      expect(svg).toContain('<svg ');
      expect(svg).toContain('</svg>');
      expect(svg).not.toContain('vietqr.io');
    });
  });

  describe('2. Validation & Anti-Leak (Profile DTO & Public DTO)', () => {
    it('từ chối BIN ngoài danh sách / STK ký tự lạ và không bao giờ rò rỉ STK gốc qua Profile hay Public DTO', async () => {
      expect(() =>
        buildVietQrEmvcoPayload({
          bankBin: '999999',
          accountNumber: '0123456789',
          amountVnd: 100_000,
        })
      ).toThrow();

      expect(() =>
        buildVietQrEmvcoPayload({
          bankBin: '970436',
          accountNumber: '0123-4567!',
          amountVnd: 100_000,
        })
      ).toThrow();

      const seller = await seedUser('e5_seller_leak');
      const rawSecretAccount = '19036543216789';

      const invalidBinRes = await updatePayoutBankForUser(
        seller.id,
        {
          bankBin: '999999',
          accountNumber: rawSecretAccount,
          accountHolderName: 'Nguyễn Văn Minh',
        },
        db
      );
      expect(invalidBinRes.ok).toBe(false);
      if (!invalidBinRes.ok) {
        expect(invalidBinRes.code).toBe('VALIDATION_ERROR');
      }

      const invalidAcctRes = await updatePayoutBankForUser(
        seller.id,
        {
          bankBin: '970407',
          accountNumber: '1903 6543-6789',
          accountHolderName: 'Nguyễn Văn Minh',
        },
        db
      );
      expect(invalidAcctRes.ok).toBe(false);
      if (!invalidAcctRes.ok) {
        expect(invalidAcctRes.code).toBe('VALIDATION_ERROR');
      }

      const saved = await updatePayoutBankForUser(
        seller.id,
        {
          bankBin: '970407',
          accountNumber: rawSecretAccount,
          accountHolderName: 'Nguyễn Văn Minh',
        },
        db
      );
      expect(saved.ok).toBe(true);
      if (!saved.ok) return;

      expect(saved.data).toEqual({
        hasBankConfigured: true,
        bankBin: '970407',
        bankShortName: 'Techcombank',
        maskedAccountNumber: '****6789',
        accountHolderName: 'NGUYEN VAN MINH',
      });
      expect(JSON.stringify(saved.data)).not.toContain(rawSecretAccount);

      // Kiểm tra trong DB thực sự đã mã hóa AES-256-GCM
      const dbRow = await db
        .select({
          bankBin: users.bankBin,
          bankAccountEncrypted: users.bankAccountEncrypted,
          bankAccountHolderName: users.bankAccountHolderName,
        })
        .from(users)
        .where(eq(users.id, seller.id))
        .limit(1);

      expect(dbRow[0]?.bankBin).toBe('970407');
      expect(dbRow[0]?.bankAccountHolderName).toBe('NGUYEN VAN MINH');
      expect(dbRow[0]?.bankAccountEncrypted).toMatch(/^v[12]:/);
      expect(dbRow[0]?.bankAccountEncrypted).not.toContain(rawSecretAccount);

      // Profile summary DTO chỉ trả ****6789
      const profileSummary = await getMyPayoutBankSummaryForUser(seller.id, db);
      expect(profileSummary.maskedAccountNumber).toBe('****6789');
      expect(JSON.stringify(profileSummary)).not.toContain(rawSecretAccount);

      // Public Listing & Public Profile tuyệt đối không lộ STK hay ciphertext
      const slug = `e5-no-leak-${crypto.randomBytes(3).toString('hex')}`;
      await db.insert(listings).values({
        sellerId: seller.id,
        categoryId: bookCatId,
        title: 'Giáo trình Giải tích 2 HUST mới tinh E5',
        searchText: 'giao trinh giai tich 2 hust moi tinh e5',
        slug,
        description: 'Sách sạch đẹp không ghi chép, gặp trực tiếp cổng Trần Đại Nghĩa.',
        priceVnd: 95_000,
        isGiveaway: false,
        condition: 'LIKE_NEW',
        hanoiDistrict: 'HAI_BA_TRUNG',
        landmarkId,
        status: 'ACTIVE',
        images: [],
      });

      const [publicDetail, searchResult, publicPassport] = await Promise.all([
        getListingDetailBySlug(slug, db),
        searchListings({ query: 'giai tich 2 hust' }, db),
        getTrustPassportByUsername(seller.username, db),
      ]);

      const serializedPublic = JSON.stringify({
        publicDetail,
        searchResult,
        publicPassport,
      });
      expect(serializedPublic).not.toContain(rawSecretAccount);
      expect(serializedPublic).not.toContain('bankAccountEncrypted');
      expect(serializedPublic).not.toContain(
        dbRow[0]?.bankAccountEncrypted ?? '__unused__'
      );
    });
  });

  describe('3. Anti-Deposit-Scam Time Window (T-2h) & Access Control', () => {
    it('khóa trước T-2h (UNLOCKS_2H_BEFORE_MEETUP), mở trong T-2h với đúng số tiền & qrSvg, chặn người lạ (FORBIDDEN) và bỏ qua đồ 0đ', async () => {
      const seller = await seedUser('e5_win_seller');
      const buyer = await seedUser('e5_win_buyer');
      const stranger = await seedUser('e5_win_stranger');
      const rawAccount = '00112233445566';

      const bankRes = await updatePayoutBankForUser(
        seller.id,
        {
          bankBin: '970436',
          accountNumber: rawAccount,
          accountHolderName: 'Trần Thị Lan',
        },
        db
      );
      expect(bankRes.ok).toBe(true);

      const paidListingId = crypto.randomUUID();
      await db.insert(listings).values({
        id: paidListingId,
        sellerId: seller.id,
        categoryId: bookCatId,
        title: 'Máy tính Casio fx-580VN X chính hãng E5',
        searchText: 'may tinh casio fx 580vn x chinh hang e5',
        slug: `e5-casio-${crypto.randomBytes(3).toString('hex')}`,
        description: 'Còn tem bảo hành, kiểm tra trực tiếp khi gặp.',
        priceVnd: 320_000,
        isGiveaway: false,
        condition: 'LIKE_NEW',
        hanoiDistrict: 'HAI_BA_TRUNG',
        landmarkId,
        status: 'ACTIVE',
        images: [],
      });

      const baseNow = new Date('2026-12-22T06:00:00.000Z');
      const scheduledAt = new Date('2026-12-22T12:00:00.000Z'); // +6h sau baseNow

      const created = await createAppointmentInDatabase(
        {
          buyerId: buyer.id,
          listingId: paidListingId,
          meetupLandmarkId: landmarkId,
          meetupScheduledAt: scheduledAt,
        },
        db,
        baseNow
      );
      expect(created.ok).toBe(true);
      if (!created.ok) return;

      const apptId = created.data.appointmentId;

      // Khi chưa CONFIRMED_RESERVED -> không hiện QR
      const pendingRes = await getBuyerMeetupVietQrForUser({
        actorUserId: buyer.id,
        appointmentId: apptId,
        database: db,
        now: new Date('2026-12-22T11:30:00.000Z'),
      });
      expect(pendingRes.ok).toBe(true);
      if (pendingRes.ok) {
        expect(pendingRes.data.available).toBe(false);
        if (!pendingRes.data.available) {
          expect(pendingRes.data.reason).toBe('APPOINTMENT_NOT_CONFIRMED');
        }
      }

      const accepted = await transitionAppointmentState({
        actorUserId: seller.id,
        appointmentId: apptId,
        transition: 'ACCEPT_RESERVE',
        database: db,
        now: baseNow,
      });
      expect(accepted.ok).toBe(true);

      // 1) Trước mốc T-2h (10:00Z): tại 09:59Z phải bị khóa UNLOCKS_2H_BEFORE_MEETUP
      const tooEarlyRes = await getBuyerMeetupVietQrForUser({
        actorUserId: buyer.id,
        appointmentId: apptId,
        database: db,
        now: new Date('2026-12-22T09:59:00.000Z'),
      });
      expect(tooEarlyRes.ok).toBe(true);
      if (tooEarlyRes.ok) {
        expect(tooEarlyRes.data.available).toBe(false);
        if (!tooEarlyRes.data.available) {
          expect(tooEarlyRes.data.reason).toBe('UNLOCKS_2H_BEFORE_MEETUP');
          expect(tooEarlyRes.data.unlocksAtIso).toBe('2026-12-22T10:00:00.000Z');
        }
      }

      // 2) Trong khung T-2h (tại 10:30Z): Buyer mở được VietQR hợp lệ
      const unlockedRes = await getBuyerMeetupVietQrForUser({
        actorUserId: buyer.id,
        appointmentId: apptId,
        database: db,
        now: new Date('2026-12-22T10:30:00.000Z'),
      });
      expect(unlockedRes.ok).toBe(true);
      if (unlockedRes.ok) {
        expect(unlockedRes.data.available).toBe(true);
        if (unlockedRes.data.available) {
          expect(unlockedRes.data.amountVnd).toBe(320_000);
          expect(unlockedRes.data.bankShortName).toBe('Vietcombank');
          expect(unlockedRes.data.accountHolderName).toBe('TRAN THI LAN');
          expect(unlockedRes.data.maskedAccountNumber).toBe('****5566');
          expect(unlockedRes.data.transferMemo).toMatch(/^CP [A-Z0-9 ]+$/);
          expect(unlockedRes.data.qrSvg).toContain('<svg ');
          expect(unlockedRes.data.qrSvg).not.toContain('vietqr.io');
          expect(JSON.stringify(unlockedRes.data)).not.toContain(rawAccount);
        }
      }

      // 3) Seller xem trước chính mã của mình trong khung T-2h -> được phép
      const sellerPreviewRes = await getBuyerMeetupVietQrForUser({
        actorUserId: seller.id,
        appointmentId: apptId,
        database: db,
        now: new Date('2026-12-22T10:30:00.000Z'),
      });
      expect(sellerPreviewRes.ok && sellerPreviewRes.data.available).toBe(true);

      // 4) Người lạ không thuộc lịch hẹn -> FORBIDDEN
      const strangerRes = await getBuyerMeetupVietQrForUser({
        actorUserId: stranger.id,
        appointmentId: apptId,
        database: db,
        now: new Date('2026-12-22T10:30:00.000Z'),
      });
      expect(strangerRes.ok).toBe(false);
      if (!strangerRes.ok) {
        expect(strangerRes.code).toBe('FORBIDDEN');
      }

      // 5) Đồ tặng 0đ (agreedReferencePriceVnd = 0) -> không hiện QR chuyển tiền
      const giveawayListingId = crypto.randomUUID();
      await db.insert(listings).values({
        id: giveawayListingId,
        sellerId: seller.id,
        categoryId: bookCatId,
        title: 'Tài liệu ôn thi miễn phí 0đ E5',
        searchText: 'tai lieu on thi mien phi 0d e5',
        slug: `e5-free-${crypto.randomBytes(3).toString('hex')}`,
        description: 'Tặng lại khóa dưới miễn phí.',
        priceVnd: 0,
        isGiveaway: true,
        condition: 'GOOD',
        hanoiDistrict: 'HAI_BA_TRUNG',
        landmarkId,
        status: 'ACTIVE',
        images: [],
      });

      const freeApptId = crypto.randomUUID();
      await db.insert(meetupAppointments).values({
        id: freeApptId,
        appointmentCode: `E5-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
        listingId: giveawayListingId,
        buyerId: buyer.id,
        sellerId: seller.id,
        agreedReferencePriceVnd: 0,
        status: 'CONFIRMED_RESERVED',
        meetupLandmarkId: landmarkId,
        meetupScheduledAt: scheduledAt,
        idempotencyKey: `e5-free:${freeApptId}`,
      });

      const freeQrRes = await getBuyerMeetupVietQrForUser({
        actorUserId: buyer.id,
        appointmentId: freeApptId,
        database: db,
        now: new Date('2026-12-22T11:30:00.000Z'),
      });
      expect(freeQrRes.ok).toBe(true);
      if (freeQrRes.ok) {
        expect(freeQrRes.data.available).toBe(false);
        if (!freeQrRes.data.available) {
          expect(freeQrRes.data.reason).toBe('ZERO_PRICE_NO_TRANSFER');
        }
      }
    });
  });

  describe('4. PDPL Erasure Completeness', () => {
    it('xóa sạch đồng thời phone_encrypted, bank_bin, bank_account_encrypted và bank_account_holder_name khi xóa tài khoản', async () => {
      const targetUser = await seedUser('e5_pdpl_erase');

      const saveRes = await updatePayoutBankForUser(
        targetUser.id,
        {
          bankBin: '970422',
          accountNumber: '098765432100',
          accountHolderName: 'Lê Hoàng Nam',
        },
        db
      );
      expect(saveRes.ok).toBe(true);

      await eraseAccountPiiInDatabase(targetUser.id, db);

      const afterRows = await db
        .select({
          phoneEncrypted: users.phoneEncrypted,
          bankBin: users.bankBin,
          bankAccountEncrypted: users.bankAccountEncrypted,
          bankAccountHolderName: users.bankAccountHolderName,
          deletedAt: users.deletedAt,
        })
        .from(users)
        .where(eq(users.id, targetUser.id))
        .limit(1);

      expect(afterRows[0]?.deletedAt).not.toBeNull();
      expect(afterRows[0]?.phoneEncrypted).toBeNull();
      expect(afterRows[0]?.bankBin).toBeNull();
      expect(afterRows[0]?.bankAccountEncrypted).toBeNull();
      expect(afterRows[0]?.bankAccountHolderName).toBeNull();
    });
  });

  describe('5. QR Handshake Key Separation (Nợ kỹ thuật E2)', () => {
    it('tách sạch khóa ký HMAC_SECRET_HEX khỏi khóa mã hóa dữ liệu tại nghỉ ENCRYPTION_KEY_V1_HEX', () => {
      const prevHmac = process.env.HMAC_SECRET_HEX;
      const prevEnc = process.env.ENCRYPTION_KEY_V1_HEX;
      const fixedNow = new Date('2026-12-22T10:30:00.000Z');
      const apptId = crypto.randomUUID();
      const buyerId = crypto.randomUUID();

      try {
        process.env.HMAC_SECRET_HEX = 'a'.repeat(64);
        process.env.ENCRYPTION_KEY_V1_HEX = '1'.repeat(64);
        resetEnvCacheForTesting();
        const sigWithEnc1 = generateDynamicHandshakePayload({
          appointmentId: apptId,
          buyerId,
          now: fixedNow,
        });

        // Thay đổi hoàn toàn khóa mã hóa PII (ENCRYPTION_KEY_V1_HEX) -> chữ ký QR Handshake PHẢI giữ nguyên
        process.env.ENCRYPTION_KEY_V1_HEX = '2'.repeat(64);
        resetEnvCacheForTesting();
        const sigWithEnc2 = generateDynamicHandshakePayload({
          appointmentId: apptId,
          buyerId,
          now: fixedNow,
        });

        expect(sigWithEnc2.token).toBe(sigWithEnc1.token);
        expect(sigWithEnc2.fallbackCode6).toBe(sigWithEnc1.fallbackCode6);

        // Thay đổi HMAC_SECRET_HEX -> chữ ký QR Handshake PHẢI đổi theo
        process.env.HMAC_SECRET_HEX = 'b'.repeat(64);
        resetEnvCacheForTesting();
        const sigWithNewHmac = generateDynamicHandshakePayload({
          appointmentId: apptId,
          buyerId,
          now: fixedNow,
        });

        expect(sigWithNewHmac.token).not.toBe(sigWithEnc1.token);
      } finally {
        if (prevHmac === undefined) {
          delete process.env.HMAC_SECRET_HEX;
        } else {
          process.env.HMAC_SECRET_HEX = prevHmac;
        }
        if (prevEnc === undefined) {
          delete process.env.ENCRYPTION_KEY_V1_HEX;
        } else {
          process.env.ENCRYPTION_KEY_V1_HEX = prevEnc;
        }
        resetEnvCacheForTesting();
      }
    });
  });
});
