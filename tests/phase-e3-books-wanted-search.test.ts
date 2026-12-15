import crypto from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { closeDatabaseConnections, db } from '@/db';
import { ensureDatabaseReady } from '@/db/ensure-ready';
import {
  categories,
  hanoiLandmarks,
  listings,
  outboxEvents,
  users,
  type AcademicTerm,
} from '@/db/schema';
import { normalizeCourseCode } from '@/lib/constants/academics';
import { resetEnvCacheForTesting } from '@/lib/env';
import { findBookSwapMatches } from '@/modules/books';
import { createListingForUser } from '@/modules/catalog';
import { OUTBOX_TOPICS } from '@/modules/outbox';
import { expandHanoiSearchQuery } from '@/modules/search';
import {
  closeWantedRequestForBuyer,
  createWantedRequestForUser,
  listOpenWantedRequests,
  pitchListingToWantedForSeller,
} from '@/modules/wanted';
import { searchListings } from '@/services/search.service';

describe('Phase E3 — Hanoi Slang & Radius Search, Book-Swap Matcher & Wanted Board', () => {
  let hustLandmarkId = 1;
  let neuLandmarkId = 1;
  let huceLandmarkId = 1;
  let fptHoaLacLandmarkId = 1;
  let textbookCatId = 1;
  let applianceCatId = 1;

  async function seedUser(params: {
    prefix: string;
    mannerTemp?: string;
    isEduVerified?: boolean;
  }): Promise<{ id: string; username: string }> {
    const id = crypto.randomUUID();
    const suffix = crypto.randomBytes(3).toString('hex');
    const username = `${params.prefix}_${suffix}`;
    await db.insert(users).values({
      id,
      username,
      email: `${username}@hust.edu.vn`,
      fullName: `SV ${username}`,
      dateOfBirth: '2003-05-20',
      persona: 'UNIVERSITY_STUDENT',
      isEduVerified: params.isEduVerified ?? true,
      hanoiDistrict: 'HAI_BA_TRUNG',
      primaryLandmarkId: hustLandmarkId,
      mannerTempCelsius: params.mannerTemp ?? '36.5',
    });
    return { id, username };
  }

  async function seedListing(params: {
    sellerId: string;
    categoryId: number;
    landmarkId: number;
    district: 'HAI_BA_TRUNG' | 'THACH_THAT';
    title: string;
    searchText: string;
    priceVnd: number;
    universityCode?: string | null;
    courseCode?: string | null;
    academicTerm?: AcademicTerm | null;
    createdAt?: Date;
  }): Promise<{ id: string; slug: string }> {
    const id = crypto.randomUUID();
    const suffix = crypto.randomBytes(3).toString('hex');
    const slug = `e3-${suffix}`;
    const ts = params.createdAt ?? new Date();
    await db.insert(listings).values({
      id,
      sellerId: params.sellerId,
      categoryId: params.categoryId,
      title: params.title,
      searchText: params.searchText,
      slug,
      description: 'Tin đăng kiểm thử tự động Phase E3.',
      priceVnd: params.priceVnd,
      isGiveaway: params.priceVnd === 0,
      condition: 'GOOD',
      universityCode: params.universityCode ?? null,
      courseCode: params.courseCode ?? null,
      academicTerm: params.academicTerm ?? null,
      hanoiDistrict: params.district,
      landmarkId: params.landmarkId,
      status: 'ACTIVE',
      images: [],
      createdAt: ts,
      updatedAt: ts,
    });
    return { id, slug };
  }

  beforeAll(async () => {
    await closeDatabaseConnections();
    process.env.DATABASE_URL = 'pglite://memory';
    resetEnvCacheForTesting();
    globalThis.__campassDbBootstrappedPromise = undefined;
    await ensureDatabaseReady();

    const [lmRows, catRows] = await Promise.all([
      db
        .select({ id: hanoiLandmarks.id, slug: hanoiLandmarks.slug })
        .from(hanoiLandmarks),
      db
        .select({ id: categories.id, slug: categories.slug })
        .from(categories),
    ]);

    const lmBySlug = new Map(lmRows.map((r) => [r.slug, r.id]));
    const catBySlug = new Map(catRows.map((r) => [r.slug, r.id]));

    hustLandmarkId = lmBySlug.get('dh-bach-khoa-hust')!;
    neuLandmarkId = lmBySlug.get('dh-kinh-te-quoc-dan-neu')!;
    huceLandmarkId = lmBySlug.get('dh-xay-dung-huce')!;
    fptHoaLacLandmarkId = lmBySlug.get('dh-fpt-hoa-lac')!;
    textbookCatId = catBySlug.get('giao-trinh-dai-hoc')!;
    applianceCatId = catBySlug.get('dien-gia-dung-sinh-vien')!;

    expect(hustLandmarkId).toBeGreaterThan(0);
    expect(fptHoaLacLandmarkId).toBeGreaterThan(0);
    expect(textbookCatId).toBeGreaterThan(0);
  });

  afterAll(async () => {
    await closeDatabaseConnections();
  });

  describe('1. Hanoi Slang Dictionary & SQL Radius Pre-Filter + Nearest Keyset Pagination', () => {
    it('mở rộng chính xác "gt1 bk" và "ca nau mi" và tìm khớp đúng tin mục tiêu', async () => {
      const gt1Expanded = expandHanoiSearchQuery('gt1 bk');
      expect(gt1Expanded.normalized).toBe('giai tich 1 bach khoa');
      expect(gt1Expanded.expandedTerms).toContain('giai tich 1');
      expect(gt1Expanded.expandedTerms).toContain('bach khoa');
      expect(gt1Expanded.detectedUniversityCode).toBe('HUST');

      const caNauMiExpanded = expandHanoiSearchQuery('ca nau mi');
      expect(caNauMiExpanded.normalized).toBe('noi lau dien mini');
      expect(caNauMiExpanded.expandedTerms).toContain('noi lau dien mini');

      const seller = await seedUser({ prefix: 'e3_slang' });
      const uniqueTag = `e3slang${crypto.randomBytes(2).toString('hex')}`;

      const gt1Book = await seedListing({
        sellerId: seller.id,
        categoryId: textbookCatId,
        landmarkId: hustLandmarkId,
        district: 'HAI_BA_TRUNG',
        title: `Giáo trình Giải tích 1 Bách Khoa ${uniqueTag}`,
        searchText: `giao trinh giai tich 1 bach khoa ${uniqueTag}`,
        priceVnd: 45_000,
        universityCode: 'HUST',
        courseCode: 'MI1111',
      });

      const miniPot = await seedListing({
        sellerId: seller.id,
        categoryId: applianceCatId,
        landmarkId: fptHoaLacLandmarkId,
        district: 'THACH_THAT',
        title: `Nồi lẩu điện mini Bear 1.5L ${uniqueTag}`,
        searchText: `noi lau dien mini bear 1 5l fpt hoa lac ${uniqueTag}`,
        priceVnd: 160_000,
      });

      const gt1Res = await searchListings(
        { query: `gt1 bk ${uniqueTag}`, limit: 10 },
        db
      );
      expect(gt1Res.items.map((i) => i.id)).toContain(gt1Book.id);
      expect(gt1Res.items.map((i) => i.id)).not.toContain(miniPot.id);

      const potRes = await searchListings(
        { query: `ca nau mi ${uniqueTag}`, limit: 10 },
        db
      );
      expect(potRes.items.map((i) => i.id)).toContain(miniPot.id);
      expect(potRes.items.map((i) => i.id)).not.toContain(gt1Book.id);
    });

    it('lọc bán kính 2km quanh Bách Khoa loại bỏ tin Hòa Lạc (~30km) TRƯỚC LIMIT và phân trang Keyset nearest 2 trang không lặp/không sót', async () => {
      const seller = await seedUser({ prefix: 'e3_geo' });
      const geoToken = `e3geo${crypto.randomBytes(3).toString('hex')}`;
      const baseNow = Date.now();

      // 4 tin Hòa Lạc mới nhất (sẽ đẩy hết top nếu lọc sau LIMIT!)
      const hoaLacIds: string[] = [];
      for (let i = 0; i < 4; i++) {
        const item = await seedListing({
          sellerId: seller.id,
          categoryId: applianceCatId,
          landmarkId: fptHoaLacLandmarkId,
          district: 'THACH_THAT',
          title: `Quạt mini Hòa Lạc #${i} ${geoToken}`,
          searchText: `quat mini hoa lac ${geoToken}`,
          priceVnd: 100_000 + i * 5_000,
          createdAt: new Date(baseNow + 60_000 + i * 1_000),
        });
        hoaLacIds.push(item.id);
      }

      // 5 tin trong bán kính <= 2km quanh Bách Khoa (HUST 0km, HUCE ~0.2km, NEU ~0.5km)
      const nearbyIds: string[] = [];
      const nearbyLandmarks = [
        hustLandmarkId,
        hustLandmarkId,
        huceLandmarkId,
        neuLandmarkId,
        neuLandmarkId,
      ];
      for (let i = 0; i < nearbyLandmarks.length; i++) {
        const item = await seedListing({
          sellerId: seller.id,
          categoryId: applianceCatId,
          landmarkId: nearbyLandmarks[i]!,
          district: 'HAI_BA_TRUNG',
          title: `Quạt mini Bách Khoa #${i} ${geoToken}`,
          searchText: `quat mini bach khoa ${geoToken}`,
          priceVnd: 80_000 + i * 5_000,
          createdAt: new Date(baseNow - 60_000 - i * 1_000),
        });
        nearbyIds.push(item.id);
      }

      // Trang 1: limit = 3, radiusKm = 2 quanh HUST, sort = nearest
      const page1 = await searchListings(
        {
          query: geoToken,
          originLandmarkId: 'dh-bach-khoa-hust',
          radiusKm: 2,
          sort: 'nearest',
          limit: 3,
        },
        db
      );

      expect(page1.items).toHaveLength(3);
      expect(page1.nextCursor).not.toBeNull();
      for (const item of page1.items) {
        expect(hoaLacIds).not.toContain(item.id);
        expect(item.distanceKm).not.toBeNull();
        expect(item.distanceKm!).toBeLessThanOrEqual(2);
      }

      // Trang 2: truyền HMAC Keyset Cursor từ Trang 1
      const page2 = await searchListings(
        {
          query: geoToken,
          originLandmarkId: 'dh-bach-khoa-hust',
          radiusKm: 2,
          sort: 'nearest',
          cursor: page1.nextCursor!,
          limit: 3,
        },
        db
      );

      expect(page2.items).toHaveLength(2);
      expect(page2.nextCursor).toBeNull();

      const allReturned = [...page1.items, ...page2.items];
      const uniqueIds = new Set(allReturned.map((x) => x.id));
      expect(uniqueIds.size).toBe(5);
      for (const id of nearbyIds) {
        expect(uniqueIds.has(id)).toBe(true);
      }
      for (const id of hoaLacIds) {
        expect(uniqueIds.has(id)).toBe(false);
      }

      // Khoảng cách tăng dần không giảm across pages
      for (let i = 1; i < allReturned.length; i++) {
        expect(allReturned[i]!.distanceKm!).toBeGreaterThanOrEqual(
          allReturned[i - 1]!.distanceKm!
        );
      }
    });
  });

  describe('2. Book-Swap Matcher & Mutual 1-1 Swap Detection', () => {
    it('xếp Seller có 3/3 mã môn lên trên Seller có 1/3 mã môn và phát hiện chính xác Mutual 1-1 Swap', async () => {
      const sellerFull = await seedUser({
        prefix: 'e3_swap_full',
        mannerTemp: '39.2',
      });
      const sellerSingle = await seedUser({
        prefix: 'e3_swap_one',
        mannerTemp: '42.0',
      });
      const viewer = await seedUser({ prefix: 'e3_swap_viewer' });

      // Dùng bộ mã môn độc lập cho test để tránh nhiễu với seed
      const code1 = 'E3M101';
      const code2 = 'E3M102';
      const code3 = 'E3M103';
      const offeringCode = 'E3M201';

      // SellerFull có đủ 3/3 cuốn
      for (const code of [code1, code2, code3]) {
        await seedListing({
          sellerId: sellerFull.id,
          categoryId: textbookCatId,
          landmarkId: hustLandmarkId,
          district: 'HAI_BA_TRUNG',
          title: `Giáo trình ${code} HUST`,
          searchText: `giao trinh ${code.toLowerCase()} hust`,
          priceVnd: 35_000,
          universityCode: 'HUST',
          courseCode: code,
          academicTerm: 'KY_1',
        });
      }

      // SellerSingle chỉ có 1/3 cuốn (dù nhiệt độ cao hơn vẫn phải đứng sau)
      await seedListing({
        sellerId: sellerSingle.id,
        categoryId: textbookCatId,
        landmarkId: hustLandmarkId,
        district: 'HAI_BA_TRUNG',
        title: `Giáo trình ${code1} HUST bản đẹp`,
        searchText: `giao trinh ${code1.toLowerCase()} hust`,
        priceVnd: 25_000,
        universityCode: 'HUST',
        courseCode: code1,
        academicTerm: 'KY_1',
      });

      // SellerFull đồng thời mở wanted_request cần đúng mã môn viewer đang có (offeringCode)
      const wantedRes = await createWantedRequestForUser(
        sellerFull.id,
        {
          title: `Cần tìm gấp giáo trình ${offeringCode}`,
          hanoiDistrict: 'HAI_BA_TRUNG',
          maxBudgetVnd: 60_000,
          universityCode: 'HUST',
          courseCode: ` ${offeringCode.toLowerCase()} `,
          categorySlug: 'giao-trinh-dai-hoc',
        },
        db
      );
      expect(wantedRes.ok).toBe(true);

      const matches = await findBookSwapMatches(db, {
        universityCode: 'HUST',
        neededCourseCodes: [code1, code2, code3],
        offeringCourseCodes: [offeringCode],
        viewerUserId: viewer.id,
      });

      expect(matches.sellerBundles.length).toBeGreaterThanOrEqual(2);
      expect(matches.sellerBundles[0]!.seller.id).toBe(sellerFull.id);
      expect(matches.sellerBundles[0]!.matchedCoursesCount).toBe(3);
      expect(matches.sellerBundles[0]!.requestedCoursesCount).toBe(3);
      expect(matches.sellerBundles[0]!.totalPriceVnd).toBe(105_000);
      expect(matches.sellerBundles[0]!.summaryLabel).toContain(
        'Đang có 3/3 cuốn bạn cần'
      );
      expect(matches.sellerBundles[0]!.hasMutualSwap).toBe(true);
      expect(matches.sellerBundles[0]!.mutualBadgeLabel).toBe(
        'Khớp đổi chéo 1-1!'
      );

      expect(matches.sellerBundles[1]!.seller.id).toBe(sellerSingle.id);
      expect(matches.sellerBundles[1]!.matchedCoursesCount).toBe(1);
      expect(matches.sellerBundles[1]!.hasMutualSwap).toBe(false);

      expect(matches.mutualSwaps).toHaveLength(1);
      expect(matches.mutualSwaps[0]!.partner.id).toBe(sellerFull.id);
      expect(matches.mutualSwaps[0]!.badgeLabel).toBe('Khớp đổi chéo 1-1!');
      expect(matches.mutualSwaps[0]!.partnerNeedsCourses).toEqual([
        offeringCode,
      ]);
    });
  });

  describe('3. Reverse Marketplace Anti-IDOR, Cap 5 OPEN & Transactional Outbox', () => {
    it('chặn mở quá 5 tin OPEN, chống IDOR khi chào/đóng, chặn chào trùng và ghi Outbox WANTED_PITCH_RECEIVED', async () => {
      const buyerA = await seedUser({ prefix: 'e3_buyer_a' });
      const sellerB = await seedUser({ prefix: 'e3_seller_b' });

      const createdIds: string[] = [];
      for (let i = 1; i <= 5; i++) {
        const res = await createWantedRequestForUser(
          buyerA.id,
          {
            title: `Cần tìm gấp quạt cây mini #${i}`,
            hanoiDistrict: 'CAU_GIAY',
            maxBudgetVnd: 150_000,
            categorySlug: 'dien-gia-dung-sinh-vien',
          },
          db
        );
        expect(res.ok).toBe(true);
        if (res.ok) createdIds.push(res.data.id);
      }

      // Tin thứ 6 phải bị chặn bởi cap 5 OPEN/user
      const sixth = await createWantedRequestForUser(
        buyerA.id,
        {
          title: 'Cần tìm thêm bàn gấp thứ 6',
          hanoiDistrict: 'CAU_GIAY',
          maxBudgetVnd: 120_000,
        },
        db
      );
      expect(sixth.ok).toBe(false);
      if (!sixth.ok) {
        expect(sixth.code).toBe('CONFLICT');
      }

      const targetWantedId = createdIds[0]!;

      // Tạo listing thuộc User A và listing thuộc User B
      const listingOfA = await seedListing({
        sellerId: buyerA.id,
        categoryId: applianceCatId,
        landmarkId: hustLandmarkId,
        district: 'HAI_BA_TRUNG',
        title: 'Quạt cây của User A',
        searchText: 'quat cay cua user a',
        priceVnd: 120_000,
      });
      const listingOfB = await seedListing({
        sellerId: sellerB.id,
        categoryId: applianceCatId,
        landmarkId: hustLandmarkId,
        district: 'HAI_BA_TRUNG',
        title: 'Quạt cây của User B',
        searchText: 'quat cay cua user b',
        priceVnd: 110_000,
      });

      // Chống IDOR: User B dùng listingId của User A để chào món -> FORBIDDEN
      const idorPitch = await pitchListingToWantedForSeller(
        sellerB.id,
        {
          wantedRequestId: targetWantedId,
          listingId: listingOfA.id,
          message: 'Chào ké đồ người khác',
        },
        db
      );
      expect(idorPitch.ok).toBe(false);
      if (!idorPitch.ok) {
        expect(idorPitch.code).toBe('FORBIDDEN');
      }

      // Chặn tự chào vào bài của chính mình -> FORBIDDEN
      const selfPitch = await pitchListingToWantedForSeller(
        buyerA.id,
        {
          wantedRequestId: targetWantedId,
          listingId: listingOfA.id,
        },
        db
      );
      expect(selfPitch.ok).toBe(false);
      if (!selfPitch.ok) {
        expect(selfPitch.code).toBe('FORBIDDEN');
      }

      // Chào hợp lệ từ User B với listing của User B -> OK + Outbox WANTED_PITCH_RECEIVED
      const validPitch = await pitchListingToWantedForSeller(
        sellerB.id,
        {
          wantedRequestId: targetWantedId,
          listingId: listingOfB.id,
          message: 'Mình có sẵn ở Cầu Giấy, gặp chiều nay nhé!',
        },
        db
      );
      expect(validPitch.ok).toBe(true);
      if (!validPitch.ok) return;

      const outboxRows = await db
        .select()
        .from(outboxEvents)
        .where(
          and(
            eq(outboxEvents.topic, OUTBOX_TOPICS.WANTED_PITCH_RECEIVED),
            eq(outboxEvents.aggregateId, validPitch.data.pitchId)
          )
        );
      expect(outboxRows).toHaveLength(1);
      expect(outboxRows[0]!.payload.wantedRequestId).toBe(targetWantedId);
      expect(outboxRows[0]!.payload.listingId).toBe(listingOfB.id);

      // Chặn chào trùng cùng 1 listing -> CONFLICT
      const duplicatePitch = await pitchListingToWantedForSeller(
        sellerB.id,
        {
          wantedRequestId: targetWantedId,
          listingId: listingOfB.id,
        },
        db
      );
      expect(duplicatePitch.ok).toBe(false);
      if (!duplicatePitch.ok) {
        expect(duplicatePitch.code).toBe('CONFLICT');
      }

      // Kiểm tra listOpenWantedRequests trả về đúng pitchCount & phân trang Keyset <= 24
      const listPage1 = await listOpenWantedRequests(
        { district: 'CAU_GIAY', limit: 3, viewerUserId: sellerB.id },
        db
      );
      expect(listPage1.items).toHaveLength(3);
      expect(listPage1.nextCursor).not.toBeNull();

      const listPage2 = await listOpenWantedRequests(
        {
          district: 'CAU_GIAY',
          limit: 3,
          cursor: listPage1.nextCursor!,
          viewerUserId: sellerB.id,
        },
        db
      );
      const combinedWanted = [...listPage1.items, ...listPage2.items];
      const pitchedCard = combinedWanted.find((it) => it.id === targetWantedId);
      expect(pitchedCard?.pitchCount).toBe(1);
      expect(pitchedCard?.viewerHasPitched).toBe(true);

      // Chống IDOR khi đóng tin: User B đóng tin của User A -> FORBIDDEN
      const idorClose = await closeWantedRequestForBuyer(
        sellerB.id,
        { wantedRequestId: targetWantedId, nextStatus: 'CLOSED' },
        db
      );
      expect(idorClose.ok).toBe(false);
      if (!idorClose.ok) {
        expect(idorClose.code).toBe('FORBIDDEN');
      }

      // Chủ bài User A đóng sang FULFILLED -> OK, mở lại slot thứ 5
      const ownerClose = await closeWantedRequestForBuyer(
        buyerA.id,
        { wantedRequestId: targetWantedId, nextStatus: 'FULFILLED' },
        db
      );
      expect(ownerClose.ok).toBe(true);

      const afterCloseCreate = await createWantedRequestForUser(
        buyerA.id,
        {
          title: 'Cần tìm bàn gấp sau khi đóng 1 tin cũ',
          hanoiDistrict: 'CAU_GIAY',
          maxBudgetVnd: 120_000,
        },
        db
      );
      expect(afterCloseCreate.ok).toBe(true);
    });
  });

  describe('4. Course Code Normalization & PGlite Index Query Compatibility', () => {
    it('chuẩn hóa " mi 1111 " -> "MI1111" và lưu/truy vấn qua index mới không lỗi trên PGlite', async () => {
      expect(normalizeCourseCode(' mi 1111 ')).toBe('MI1111');
      expect(normalizeCourseCode('prf 192')).toBe('PRF192');
      expect(normalizeCourseCode('  int-2204  ')).toBe('INT-2204');
      expect(normalizeCourseCode('   ')).toBeNull();

      const seller = await seedUser({ prefix: 'e3_norm' });
      const created = await createListingForUser(
        { id: seller.id, dateOfBirth: '2003-05-20' },
        {
          title: 'Giáo trình Giải tích 1 Bách Khoa mới 95%',
          description:
            'Sách in rõ nét, có ghi chú bài tập đầy đủ, hẹn gặp cổng Parabol.',
          categoryId: textbookCatId,
          isGiveaway: false,
          isNegotiable: true,
          priceVnd: 40_000,
          condition: 'LIKE_NEW',
          hanoiDistrict: 'HAI_BA_TRUNG',
          landmarkId: hustLandmarkId,
          universityCode: 'HUST',
          courseCode: ' mi 1111 ',
          academicTerm: 'KY_1',
          images: [],
        },
        db
      );

      expect(created.ok).toBe(true);
      if (!created.ok) return;

      const [saved] = await db
        .select({
          universityCode: listings.universityCode,
          courseCode: listings.courseCode,
          academicTerm: listings.academicTerm,
        })
        .from(listings)
        .where(eq(listings.id, created.data.listingId))
        .limit(1);

      expect(saved?.universityCode).toBe('HUST');
      expect(saved?.courseCode).toBe('MI1111');
      expect(saved?.academicTerm).toBe('KY_1');

      // Xác minh truy vấn theo cặp (university_code, course_code) khớp trên PGlite
      const swapCheck = await findBookSwapMatches(db, {
        universityCode: 'HUST',
        neededCourseCodes: [' mi 1111 '],
      });
      expect(
        swapCheck.sellerBundles.some((b) =>
          b.listings.some((l) => l.id === created.data.listingId)
        )
      ).toBe(true);
    });
  });
});
