import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const mockedCacheLifeCalls: Array<unknown> = [];
const mockedCacheTagCalls: Array<string[]> = [];
const mockedUpdateTagCalls: string[] = [];
const mockedRevalidateTagCalls: Array<{ tag: string; profile: unknown }> = [];
const mockedRevalidatePathCalls: string[] = [];

vi.mock('next/cache', () => ({
  cacheLife: (profile: unknown) => {
    mockedCacheLifeCalls.push(profile);
  },
  cacheTag: (...tags: string[]) => {
    mockedCacheTagCalls.push(tags);
  },
  updateTag: (tag: string) => {
    mockedUpdateTagCalls.push(tag);
  },
  revalidateTag: (tag: string, profile: unknown) => {
    mockedRevalidateTagCalls.push({ tag, profile });
  },
  revalidatePath: (targetPath: string) => {
    mockedRevalidatePathCalls.push(targetPath);
  },
}));

import { closeDatabaseConnections, db } from '@/db';
import { ensureDatabaseReady } from '@/db/ensure-ready';
import {
  categories,
  hanoiLandmarks,
  listingBundles,
  listings,
  meetupAppointments,
  reviews,
  users,
} from '@/db/schema';
import {
  decodeSignedLocalSession,
  encodeSignedLocalSession,
} from '@/lib/auth/local-session';
import { updateStorefrontCacheTags } from '@/lib/cache';
import {
  getCachedActiveBundles,
  getCachedBundleDetailBySlug,
  getCachedListingDetailBySlug,
  getCachedProfileByUsername,
  getCachedReferenceData,
  getCachedStorefrontHomeFeed,
} from '@/lib/dal/cached-storefront';
import { resetEnvCacheForTesting } from '@/lib/env';
import { buildContentSecurityPolicy } from '@/lib/security-headers';

const FORBIDDEN_SENSITIVE_KEYS = new Set([
  'autoAcceptFloorPriceVnd',
  'bankAccountEncrypted',
  'bankAccountHolderName',
  'bankBin',
  'phoneEncrypted',
  'phoneHash',
  'dateOfBirth',
  'sellerDateOfBirth',
  'eduEmail',
  'eduEmailHash',
  'email',
  'telegramChatId',
  'handoverPinHash',
]);

function collectForbiddenKeys(
  value: unknown,
  currentPath = 'root',
  found: string[] = []
): string[] {
  if (value === null || value === undefined || typeof value !== 'object') {
    return found;
  }
  if (value instanceof Date) {
    return found;
  }
  if (Array.isArray(value)) {
    value.forEach((item, index) =>
      collectForbiddenKeys(item, `${currentPath}[${index}]`, found)
    );
    return found;
  }
  for (const [key, nested] of Object.entries(value as Record<string, unknown>)) {
    const nextPath = `${currentPath}.${key}`;
    if (FORBIDDEN_SENSITIVE_KEYS.has(key)) {
      found.push(nextPath);
    }
    collectForbiddenKeys(nested, nextPath, found);
  }
  return found;
}

function walkTsFiles(dir: string): string[] {
  const results: string[] = [];
  if (!fs.existsSync(dir)) return results;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkTsFiles(full));
    } else if (entry.name.endsWith('.ts') || entry.name.endsWith('.tsx')) {
      results.push(full);
    }
  }
  return results;
}

describe('Phase 1D — Next.js 16.5 use cache Public DTOs, Tag Invalidation & Hygiene', () => {
  const originalDatabaseUrl = process.env.DATABASE_URL;

  const sellerId = crypto.randomUUID();
  const buyerId = crypto.randomUUID();
  const sellerUsername = 'phase1d_seller_hust';
  const buyerUsername = 'phase1d_buyer_neu';
  const listingSlug = 'phase1d-giao-trinh-giai-tich-1';
  const pendingListingSlug = 'phase1d-tin-cho-duyet';
  const bundleSlug = 'phase1d-combo-don-tro-bk';

  let categoryId!: number;
  let landmarkId!: number;

  beforeAll(async () => {
    await closeDatabaseConnections();
    globalThis.__campassDbBootstrappedPromise = undefined;
    process.env.DATABASE_URL = 'pglite://memory';
    resetEnvCacheForTesting();
    await ensureDatabaseReady();

    const [catRow] = await db.select().from(categories).limit(1);
    const [lmRow] = await db.select().from(hanoiLandmarks).limit(1);
    if (!catRow || !lmRow) {
      throw new Error('Seed categories/landmarks missing in PGlite memory DB');
    }
    categoryId = catRow.id;
    landmarkId = lmRow.id;

    // Tạo seller chứa đầy đủ các cột nhạy cảm (PII/secret) để khẳng định DTO cache KHÔNG lộ 1 trường nào
    await db.insert(users).values([
      {
        id: sellerId,
        email: 'seller.secret@example.com',
        eduEmail: 'seller.secret@sis.hust.edu.vn',
        isEduVerified: true,
        username: sellerUsername,
        fullName: 'Nguyễn Minh Quân',
        dateOfBirth: '2003-08-19',
        phoneEncrypted: 'enc:v1:secret-phone-0987654321',
        bankBin: '970436',
        bankAccountEncrypted: 'enc:v1:secret-bank-1234567890',
        bankAccountHolderName: 'NGUYEN MINH QUAN',
        hanoiDistrict: 'HAI_BA_TRUNG',
        primaryLandmarkId: landmarkId,
        trustScore: 120,
        mannerTempCelsius: '38.2',
        completedPassesCount: 4,
      },
      {
        id: buyerId,
        email: 'buyer.secret@example.com',
        username: buyerUsername,
        fullName: 'Trần Thu Hà',
        dateOfBirth: '2004-04-12',
        phoneEncrypted: 'enc:v1:secret-phone-0912345678',
        hanoiDistrict: 'HAI_BA_TRUNG',
        primaryLandmarkId: landmarkId,
      },
    ]);

    const bundleId = crypto.randomUUID();
    await db.insert(listingBundles).values({
      id: bundleId,
      sellerId,
      title: 'Combo dọn trọ Bách Khoa 1D',
      slug: bundleSlug,
      description: 'Thanh lý nhanh toàn bộ đồ góc học tập trước khi ra trường.',
      hanoiDistrict: 'HAI_BA_TRUNG',
      landmarkId,
      moveOutDeadline: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      bundleDiscountNote: 'Lấy từ 2 món bớt thêm 20k',
      status: 'ACTIVE',
    });

    const activeListingId = crypto.randomUUID();
    await db.insert(listings).values([
      {
        id: activeListingId,
        sellerId,
        categoryId,
        bundleId,
        title: 'Giáo trình Giải tích 1 HUST bản đẹp',
        searchText: 'giao trinh giai tich 1 hust mi1111',
        slug: listingSlug,
        description: 'Sách ít ghi chú, nhận tại cổng Parabol.',
        priceVnd: 85_000,
        autoAcceptFloorPriceVnd: 65_000,
        isGiveaway: false,
        isNegotiable: true,
        condition: 'LIKE_NEW',
        status: 'ACTIVE',
        hanoiDistrict: 'HAI_BA_TRUNG',
        landmarkId,
        images: [],
      },
      {
        id: crypto.randomUUID(),
        sellerId,
        categoryId,
        title: 'Tin đang chờ duyệt không được lọt cache công khai',
        searchText: 'tin cho duyet',
        slug: pendingListingSlug,
        description: 'Nội dung chờ kiểm duyệt.',
        priceVnd: 50_000,
        autoAcceptFloorPriceVnd: 40_000,
        isGiveaway: false,
        isNegotiable: false,
        condition: 'GOOD',
        status: 'PENDING_REVIEW',
        hanoiDistrict: 'HAI_BA_TRUNG',
        landmarkId,
        images: [],
      },
    ]);

    const appt1Id = crypto.randomUUID();
    const appt2Id = crypto.randomUUID();
    await db.insert(meetupAppointments).values([
      {
        id: appt1Id,
        appointmentCode: 'CP-1D-PUB',
        idempotencyKey: `phase1d-appt-pub-${appt1Id}`,
        listingId: activeListingId,
        buyerId,
        sellerId,
        meetupLandmarkId: landmarkId,
        meetupScheduledAt: new Date(Date.now() - 24 * 60 * 60 * 1000),
        status: 'COMPLETED_PASSED',
        agreedReferencePriceVnd: 85_000,
      },
      {
        id: appt2Id,
        appointmentCode: 'CP-1D-BLIND',
        idempotencyKey: `phase1d-appt-blind-${appt2Id}`,
        listingId: activeListingId,
        buyerId,
        sellerId,
        meetupLandmarkId: landmarkId,
        meetupScheduledAt: new Date(Date.now() - 12 * 60 * 60 * 1000),
        status: 'COMPLETED_PASSED',
        agreedReferencePriceVnd: 85_000,
      },
    ]);

    // 1 review đã công khai (publishedAt != null) và 1 review đang khóa mù (publishedAt = null)
    await db.insert(reviews).values([
      {
        id: crypto.randomUUID(),
        appointmentId: appt1Id,
        reviewerId: buyerId,
        revieweeId: sellerId,
        rating: 5,
        isOnTime: true,
        comment: 'Đúng giờ, sách rất mới (đã công khai).',
        publishedAt: new Date(Date.now() - 3600 * 1000),
      },
      {
        id: crypto.randomUUID(),
        appointmentId: appt2Id,
        reviewerId: buyerId,
        revieweeId: sellerId,
        rating: 2,
        isOnTime: false,
        comment: 'SECRET_BLIND_REVIEW_MUST_NOT_LEAK',
        publishedAt: null,
      },
    ]);
  });

  beforeEach(() => {
    mockedCacheLifeCalls.length = 0;
    mockedCacheTagCalls.length = 0;
    mockedUpdateTagCalls.length = 0;
    mockedRevalidateTagCalls.length = 0;
    mockedRevalidatePathCalls.length = 0;
  });

  afterAll(async () => {
    await closeDatabaseConnections();
    globalThis.__campassDbBootstrappedPromise = undefined;
    if (originalDatabaseUrl === undefined) {
      delete process.env.DATABASE_URL;
    } else {
      process.env.DATABASE_URL = originalDatabaseUrl;
    }
    resetEnvCacheForTesting();
  });

  it('caches reference data with cacheLife("days") and cacheTag("reference-data") without sensitive fields', async () => {
    const ref = await getCachedReferenceData();
    expect(ref.categories.length).toBeGreaterThan(0);
    expect(ref.landmarks.length).toBeGreaterThan(0);
    expect(mockedCacheLifeCalls).toContain('days');
    expect(mockedCacheTagCalls.flat()).toContain('reference-data');
    expect(collectForbiddenKeys(ref)).toEqual([]);
  });

  it('returns clean Public DTO from getCachedStorefrontHomeFeed & getCachedActiveBundles with cacheLife("minutes") + storefront-home tag', async () => {
    const home = await getCachedStorefrontHomeFeed('all', 'all', 25);
    expect(home.listings.some((item) => item.slug === listingSlug)).toBe(true);
    expect(home.listings.some((item) => item.slug === pendingListingSlug)).toBe(
      false
    );
    expect(home.bundles.some((b) => b.slug === bundleSlug)).toBe(true);
    expect(mockedCacheLifeCalls).toContain('minutes');
    expect(mockedCacheTagCalls.flat()).toContain('storefront-home');
    expect(collectForbiddenKeys(home)).toEqual([]);

    const activeBundles = await getCachedActiveBundles(20);
    expect(activeBundles.some((b) => b.slug === bundleSlug)).toBe(true);
    expect(collectForbiddenKeys(activeBundles)).toEqual([]);
  });

  it('returns clean Public DTO from getCachedListingDetailBySlug with 0 PII/secret fields and excludes PENDING_REVIEW', async () => {
    const detail = await getCachedListingDetailBySlug(listingSlug);
    expect(detail).not.toBeNull();
    expect(detail?.slug).toBe(listingSlug);
    expect(detail?.sellerIsMinor1617).toBe(false);
    expect(mockedCacheLifeCalls).toContain('minutes');
    expect(mockedCacheTagCalls.flat()).toContain(`listing-${listingSlug}`);
    expect(collectForbiddenKeys(detail)).toEqual([]);

    // Không rò rỉ dữ liệu nhạy cảm qua JSON serialize
    const serialized = JSON.stringify(detail);
    expect(serialized).not.toContain('secret-phone');
    expect(serialized).not.toContain('secret-bank');
    expect(serialized).not.toContain('2003-08-19');
    expect(serialized).not.toContain('autoAcceptFloorPriceVnd');

    const pending = await getCachedListingDetailBySlug(pendingListingSlug);
    expect(pending).toBeNull();
  });

  it('returns clean Public DTO from getCachedBundleDetailBySlug without autoAcceptFloorPriceVnd or seller PII', async () => {
    const detail = await getCachedBundleDetailBySlug(bundleSlug);
    expect(detail).not.toBeNull();
    expect(detail?.bundle.slug).toBe(bundleSlug);
    expect(detail?.items.length).toBe(1);
    expect(mockedCacheLifeCalls).toContain('minutes');
    expect(mockedCacheTagCalls.flat()).toContain(`bundle-${bundleSlug}`);
    expect(collectForbiddenKeys(detail)).toEqual([]);

    const serialized = JSON.stringify(detail);
    expect(serialized).not.toContain('autoAcceptFloorPriceVnd');
    expect(serialized).not.toContain('secret-phone');
    expect(serialized).not.toContain('secret-bank');
  });

  it('returns clean Public DTO from getCachedProfileByUsername and strictly filters out reviews with published_at IS NULL', async () => {
    const profile = await getCachedProfileByUsername(sellerUsername);
    expect(profile).not.toBeNull();
    expect(profile?.username).toBe(sellerUsername);
    expect(mockedCacheLifeCalls).toContain('minutes');
    expect(mockedCacheTagCalls.flat()).toContain(`profile-${sellerUsername}`);
    expect(collectForbiddenKeys(profile)).toEqual([]);

    // Chỉ có đúng 1 review đã công khai; review khóa mù (published_at IS NULL) bị lọc tuyệt đối
    expect(profile?.reviewsCount).toBe(1);
    expect(profile?.reviews).toHaveLength(1);
    expect(profile?.reviews[0]?.comment).toContain('đã công khai');
    expect(JSON.stringify(profile)).not.toContain(
      'SECRET_BLIND_REVIEW_MUST_NOT_LEAK'
    );
    expect(JSON.stringify(profile)).not.toContain('secret-phone');
    expect(JSON.stringify(profile)).not.toContain('secret-bank');
    expect(JSON.stringify(profile)).not.toContain('2003-08-19');
  });

  it('invokes updateTag with exact Next.js 16 tag names for read-your-own-writes invalidation', () => {
    updateStorefrontCacheTags({
      home: true,
      referenceData: true,
      listingSlug,
      bundleSlug,
      profileUsername: 'Phase1D_Seller_HUST',
    });

    expect(mockedUpdateTagCalls).toEqual(
      expect.arrayContaining([
        'storefront-home',
        'reference-data',
        `listing-${listingSlug}`,
        `bundle-${bundleSlug}`,
        `profile-${sellerUsername}`,
      ])
    );
  });

  it('verifies zero unstable_cache dead code in src/, static StorefrontLayout, and clean Production CSP', () => {
    const projectRoot = process.cwd();
    const srcFiles = walkTsFiles(path.join(projectRoot, 'src'));
    const filesWithUnstableCache = srcFiles
      .filter((file) =>
        fs.readFileSync(file, 'utf8').includes('unstable_cache')
      )
      .map((file) => path.relative(projectRoot, file));
    expect(filesWithUnstableCache).toEqual([]);

    const nextConfigSrc = fs.readFileSync(
      path.join(projectRoot, 'next.config.ts'),
      'utf8'
    );
    expect(nextConfigSrc).toContain('cacheComponents: true');

    const storefrontLayoutSrc = fs.readFileSync(
      path.join(projectRoot, 'src', 'app', '(storefront)', 'layout.tsx'),
      'utf8'
    );
    expect(storefrontLayoutSrc).not.toContain('getOptionalUser');
    expect(storefrontLayoutSrc).not.toContain('cookies(');
    expect(storefrontLayoutSrc).not.toContain('headers(');

    const prodCsp = buildContentSecurityPolicy({ isProduction: true });
    expect(prodCsp).not.toContain("'unsafe-eval'");
    expect(prodCsp).not.toContain('nonce-');

    // Khẳng định 0 route segment config cũ không tương thích với cacheComponents trong toàn bộ src/app/
    const appFiles = walkTsFiles(path.join(projectRoot, 'src', 'app'));
    const incompatibleConfigRegex =
      /export\s+const\s+(runtime|dynamic|revalidate|fetchCache|dynamicParams|experimental_ppr)\b/;
    const offendingRoutes = appFiles
      .filter((file) => incompatibleConfigRegex.test(fs.readFileSync(file, 'utf8')))
      .map((file) => path.relative(projectRoot, file));
    expect(offendingRoutes).toEqual([]);
  });

  it('defers Date.now() in decodeSignedLocalSession until token format & HMAC are verified', () => {
    const dateNowSpy = vi.spyOn(Date, 'now');
    try {
      expect(decodeSignedLocalSession(undefined)).toBeNull();
      expect(decodeSignedLocalSession('')).toBeNull();
      expect(decodeSignedLocalSession('invalid-without-dot')).toBeNull();
      expect(decodeSignedLocalSession('bad.sig')).toBeNull();
      expect(dateNowSpy).not.toHaveBeenCalled();

      const fixedNow = 1_760_000_000_000;
      const validToken = encodeSignedLocalSession({
        userId: sellerId,
        email: 'seller@example.com',
        issuedAt: fixedNow - 10_000,
      });
      const decodedWithExplicitNow = decodeSignedLocalSession(
        validToken,
        fixedNow
      );
      expect(decodedWithExplicitNow?.userId).toBe(sellerId);
      expect(dateNowSpy).not.toHaveBeenCalled();

      dateNowSpy.mockReturnValue(fixedNow);
      const decodedWithLazyNow = decodeSignedLocalSession(validToken);
      expect(decodedWithLazyNow?.userId).toBe(sellerId);
      expect(dateNowSpy).toHaveBeenCalledTimes(1);
    } finally {
      dateNowSpy.mockRestore();
    }
  });
});
