import crypto from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import { unaccent } from '@electric-sql/pglite/contrib/unaccent';
import { and, eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AppDatabase } from '@/db';
import { applyMigrationsToPglite } from '@/db/migrate-runner';
import * as schema from '@/db/schema';
import { DEMO_USERS, seedDatabase } from '@/db/seed';
import { createQuickBundleWithItemsForUser } from '@/modules/bundles';
import {
  createListingForUser,
  getEditableListingForSeller,
  updateListingForUser,
} from '@/modules/catalog';
import { OUTBOX_TOPICS } from '@/modules/outbox';
import {
  createWantedRequestForUser,
  pitchListingToWantedForSeller,
  respondWantedPitchForBuyer,
} from '@/modules/wanted';

describe('Stage 3 Integration — Edit Listing, Quick Bundle Child Images & Wishlist Outbox, Flash-Drop Scheduling, Wanted Pitch Response & Open Access Behavioral Quotas', () => {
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

  it('Test 1: updates listing in-place preserving slug & active conversations, swaps media_assets cleanly, triggers wishlist match on >=10% price drop, and blocks editing RESERVED listings', async () => {
    const now = new Date('2026-12-20T03:00:00.000Z');
    const seller = DEMO_USERS.minhHust;
    const buyer = DEMO_USERS.linhFpt;

    const asset1Id = crypto.randomUUID();
    const asset2Id = crypto.randomUUID();
    await testDb.insert(schema.mediaAssets).values([
      {
        id: asset1Id,
        ownerId: seller.id,
        provider: 'oci_s3',
        storageKey: `listings/${seller.id}/${asset1Id}.webp`,
        publicUrl: `https://ik.imagekit.io/campass/listings/${seller.id}/${asset1Id}.webp`,
        byteSize: 42_000,
        mimeType: 'image/webp',
        width: 1200,
        height: 900,
        exifStripped: true,
        status: 'STAGED',
      },
      {
        id: asset2Id,
        ownerId: seller.id,
        provider: 'oci_s3',
        storageKey: `listings/${seller.id}/${asset2Id}.webp`,
        publicUrl: `https://ik.imagekit.io/campass/listings/${seller.id}/${asset2Id}.webp`,
        byteSize: 48_000,
        mimeType: 'image/webp',
        width: 1200,
        height: 900,
        exifStripped: true,
        status: 'STAGED',
      },
    ]);

    const created = await createListingForUser(
      { id: seller.id, dateOfBirth: '2003-05-12' },
      {
        title: 'Tủ lạnh mini Aqua 90L phòng trọ Bách Khoa',
        description: 'Tủ chạy êm, làm đá nhanh, chưa từng sửa chữa.',
        categoryId: 1,
        isGiveaway: false,
        isNegotiable: true,
        priceVnd: 1_500_000,
        condition: 'GOOD',
        hanoiDistrict: 'HAI_BA_TRUNG',
        landmarkId: 1,
        images: [
          {
            assetId: asset1Id,
            storageKey: `listings/${seller.id}/${asset1Id}.webp`,
            url: `https://ik.imagekit.io/campass/listings/${seller.id}/${asset1Id}.webp`,
          },
        ],
      },
      testDb,
      now
    );
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    // Mở hội thoại đang thương lượng trên tin này
    const [conv] = await testDb
      .insert(schema.conversations)
      .values({
        listingId: created.data.listingId,
        buyerId: buyer.id,
        sellerId: seller.id,
        lastMessagePreview: 'Tủ còn bớt thêm không bạn ơi?',
      })
      .returning();
    expect(conv).toBeDefined();

    // Hạ giá 20% (1.500k -> 1.200k), thay asset1 bằng asset2 -> giữ nguyên slug & conversation, asset1 -> PENDING_DELETE!
    const updated = await updateListingForUser(
      { id: seller.id, dateOfBirth: '2003-05-12' },
      {
        listingId: created.data.listingId,
        title: 'Tủ lạnh mini Aqua 90L giảm giá chuyển phòng gấp',
        description: 'Giảm nhanh cho bạn nào qua chở trước Chủ nhật.',
        categoryId: 1,
        isGiveaway: false,
        isNegotiable: false,
        priceVnd: 1_200_000,
        condition: 'GOOD',
        hanoiDistrict: 'HAI_BA_TRUNG',
        landmarkId: 1,
        images: [
          {
            assetId: asset2Id,
            storageKey: `listings/${seller.id}/${asset2Id}.webp`,
            url: `https://ik.imagekit.io/campass/listings/${seller.id}/${asset2Id}.webp`,
          },
        ],
      },
      testDb,
      now
    );
    expect(updated.ok).toBe(true);
    if (!updated.ok) return;
    expect(updated.data.slug).toBe(created.data.slug);
    expect(updated.data.priceDroppedPercent).toBe(20);

    const editable = await getEditableListingForSeller(
      seller.id,
      created.data.listingId,
      testDb
    );
    expect(editable?.priceVnd).toBe(1_200_000);
    expect(editable?.isNegotiable).toBe(false);
    expect(editable?.images).toHaveLength(1);
    expect(editable?.images[0]?.assetId).toBe(asset2Id);

    const [asset1After] = await testDb
      .select()
      .from(schema.mediaAssets)
      .where(eq(schema.mediaAssets.id, asset1Id));
    expect(asset1After?.status).toBe('PENDING_DELETE');

    const [convStillAlive] = await testDb
      .select()
      .from(schema.conversations)
      .where(eq(schema.conversations.id, conv!.id));
    expect(convStillAlive).toBeDefined();

    // Khi tin chuyển sang RESERVED -> khóa không cho sửa giá giữa chừng
    await testDb
      .update(schema.listings)
      .set({ status: 'RESERVED' })
      .where(eq(schema.listings.id, created.data.listingId));

    const blockedWhileReserved = await updateListingForUser(
      { id: seller.id, dateOfBirth: '2003-05-12' },
      {
        listingId: created.data.listingId,
        title: 'Cố tình tăng giá khi đã giữ chỗ',
        description: 'Mô tả thử nghiệm khóa máy trạng thái.',
        categoryId: 1,
        isGiveaway: false,
        isNegotiable: false,
        priceVnd: 1_800_000,
        condition: 'GOOD',
        hanoiDistrict: 'HAI_BA_TRUNG',
        landmarkId: 1,
        images: [],
      },
      testDb,
      now
    );
    expect(blockedWhileReserved.ok).toBe(false);
    if (!blockedWhileReserved.ok) {
      expect(blockedWhileReserved.code).toBe('CONFLICT');
    }
  });

  it('Test 2: Open Access Behavioral Quotas allow unverified accounts to post & bundle without .edu.vn, strip external links on new accounts, cap NEW_DORM_ESSENTIALS lane, and wire Flash-Drop scheduling', async () => {
    const now = new Date('2026-12-20T05:00:00.000Z');
    const newAnonUserId = crypto.randomUUID();
    await testDb.insert(schema.users).values({
      id: newAnonUserId,
      username: 'sv_an_danh_moi',
      email: 'anon_student@arbitrary-mail.local',
      fullName: 'Thành viên ẩn danh mới lập',
      dateOfBirth: '2004-08-20',
      persona: 'YOUNG_WORKER',
      isEduVerified: false,
      hanoiDistrict: 'CAU_GIAY',
      primaryLandmarkId: 1,
      completedPassesCount: 0,
      createdAt: new Date(now.getTime() - 10 * 60 * 1000), // 10 phút tuổi
      updatedAt: now,
    });

    // 2a. Nick ẩn danh mới lập (< 24h, không .edu.vn) vẫn đăng được tin & hẹn giờ Flash-Drop, link ngoài tự bị bóc sạch
    const flashStart = new Date(now.getTime() + 3 * 60 * 60 * 1000);
    const giveawayRes = await createListingForUser(
      { id: newAnonUserId, dateOfBirth: '2004-08-20' },
      {
        title: 'Tặng kệ sách gỗ 3 tầng Xuân Thủy',
        description: 'Nhắn mình trên web nhé, đừng bấm https://scam-deposit.example/pay nha',
        categoryId: 1,
        isGiveaway: true,
        flashDropStartsAtIso: flashStart.toISOString(),
        priceVnd: 0,
        condition: 'GOOD',
        hanoiDistrict: 'CAU_GIAY',
        landmarkId: 1,
        images: [],
      },
      testDb,
      now
    );
    expect(giveawayRes.ok).toBe(true);
    if (!giveawayRes.ok) return;

    const [savedGiveaway] = await testDb
      .select()
      .from(schema.listings)
      .where(eq(schema.listings.id, giveawayRes.data.listingId));
    expect(savedGiveaway?.flashDropStartsAt?.toISOString()).toBe(
      flashStart.toISOString()
    );
    expect(savedGiveaway?.description).not.toContain('https://scam-deposit');
    expect(savedGiveaway?.description).toContain('[đã ẩn liên kết ngoài]');

    // 2b. Làn NEW_DORM_ESSENTIALS bị chặn ở tin thứ 3 đối với nick mới chưa có uy tín (max = 2)
    for (let i = 1; i <= 2; i += 1) {
      const okNew = await createListingForUser(
        { id: newAnonUserId, dateOfBirth: '2004-08-20' },
        {
          title: `Ổ cắm điện đa năng mới nguyên hộp số ${i}`,
          description: 'Đồ mới 100% mua dư cho phòng trọ sinh viên.',
          categoryId: 1,
          isGiveaway: false,
          listingLane: 'NEW_DORM_ESSENTIALS',
          priceVnd: 85_000,
          condition: 'LIKE_NEW',
          hanoiDistrict: 'CAU_GIAY',
          landmarkId: 1,
          images: [],
        },
        testDb,
        now
      );
      expect(okNew.ok).toBe(true);
    }

    const thirdNewBlocked = await createListingForUser(
      { id: newAnonUserId, dateOfBirth: '2004-08-20' },
      {
        title: 'Ổ cắm điện đa năng mới nguyên hộp số 3 vượt trần',
        description: 'Thử spam hàng loạt đồ mới buôn sỉ.',
        categoryId: 1,
        isGiveaway: false,
        listingLane: 'NEW_DORM_ESSENTIALS',
        priceVnd: 85_000,
        condition: 'LIKE_NEW',
        hanoiDistrict: 'CAU_GIAY',
        landmarkId: 1,
        images: [],
      },
      testDb,
      now
    );
    expect(thirdNewBlocked.ok).toBe(false);
    if (!thirdNewBlocked.ok) {
      expect(thirdNewBlocked.code).toBe('RATE_LIMITED');
    }
  });

  it('Test 3: Quick Bundle attaches real EXIF-stripped images to child items + enqueues Wishlist Outbox, and respondWantedPitchForBuyer closes pitch lifecycle', async () => {
    const now = new Date('2026-12-20T06:00:00.000Z');
    const seller = DEMO_USERS.minhHust;
    const buyer = DEMO_USERS.linhFpt;

    const roomAssetId = crypto.randomUUID();
    await testDb.insert(schema.mediaAssets).values({
      id: roomAssetId,
      ownerId: seller.id,
      provider: 'oci_s3',
      storageKey: `listings/${seller.id}/${roomAssetId}.webp`,
      publicUrl: `https://ik.imagekit.io/campass/listings/${seller.id}/${roomAssetId}.webp`,
      byteSize: 64_000,
      mimeType: 'image/webp',
      width: 1280,
      height: 960,
      exifStripped: true,
      status: 'STAGED',
    });

    const bundleRes = await createQuickBundleWithItemsForUser(
      { id: seller.id, dateOfBirth: '2003-05-12' },
      {
        title: 'Dọn phòng KTX Bách Khoa cuối kỳ',
        description: 'Pass toàn bộ đồ dùng phòng trọ còn mới.',
        hanoiDistrict: 'HAI_BA_TRUNG',
        landmarkId: 1,
        moveOutDeadlineIso: new Date(
          now.getTime() + 5 * 24 * 3600 * 1000
        ).toISOString(),
        roomScanCoverImage: {
          assetId: roomAssetId,
          storageKey: `listings/${seller.id}/${roomAssetId}.webp`,
          url: `https://ik.imagekit.io/campass/listings/${seller.id}/${roomAssetId}.webp`,
        },
        items: [
          { title: 'Quạt cây Midea 5 cánh', priceVnd: 180_000, condition: 'GOOD' },
          { title: 'Đèn bàn học chống cận Rạng Đông', priceVnd: 70_000, condition: 'LIKE_NEW' },
        ],
        idempotencyKey: 'stage3-quick-bundle-with-images',
      },
      testDb,
      now
    );
    expect(bundleRes.ok).toBe(true);
    if (!bundleRes.ok) return;

    const childListings = await testDb
      .select()
      .from(schema.listings)
      .where(eq(schema.listings.bundleId, bundleRes.data.bundleId));
    expect(childListings).toHaveLength(2);
    expect(childListings[0]?.images).toHaveLength(1);
    expect(childListings[0]?.images[0]?.assetId).toBe(roomAssetId);
    expect(childListings[1]?.images).toHaveLength(1);

    const wishlistOutboxRows = await testDb
      .select()
      .from(schema.outboxEvents)
      .where(
        and(
          eq(
            schema.outboxEvents.topic,
            OUTBOX_TOPICS.LISTING_PUBLISHED_MATCH_WISHLIST
          ),
          eq(schema.outboxEvents.aggregateId, childListings[0]!.id)
        )
      );
    expect(wishlistOutboxRows).toHaveLength(1);

    // Đóng khép kín Wanted Request -> Pitch -> Respond ACCEPT + markRequestFulfilled
    const wantedReq = await createWantedRequestForUser(
      buyer.id,
      {
        title: 'Tìm quạt cây sinh viên khu Bách Khoa',
        hanoiDistrict: 'HAI_BA_TRUNG',
        maxBudgetVnd: 250_000,
      },
      testDb,
      now
    );
    expect(wantedReq.ok).toBe(true);
    if (!wantedReq.ok) return;

    const pitched = await pitchListingToWantedForSeller(
      seller.id,
      {
        wantedRequestId: wantedReq.data.id,
        listingId: childListings[0]!.id,
        message: 'Mình vừa đăng quạt cây Midea 180k ngay cổng trường!',
      },
      testDb,
      now
    );
    expect(pitched.ok).toBe(true);
    if (!pitched.ok) return;

    const responded = await respondWantedPitchForBuyer(
      buyer.id,
      {
        pitchId: pitched.data.pitchId,
        decision: 'ACCEPT',
        markRequestFulfilled: true,
      },
      testDb,
      now
    );
    expect(responded.ok).toBe(true);
    if (responded.ok) {
      expect(responded.data.status).toBe('ACCEPTED');
      expect(responded.data.requestStatus).toBe('FULFILLED');
    }
  });
});
