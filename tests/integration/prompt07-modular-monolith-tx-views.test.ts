import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import { unaccent } from '@electric-sql/pglite/contrib/unaccent';
import { and, eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import ts from 'typescript';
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
import { seedDatabase } from '@/db/seed';
import {
  clearConsoleEmailsForTesting,
  getRecentConsoleEmailsForInspection,
} from '@/lib/email';
import { resetEnvCacheForTesting } from '@/lib/env';
import { createRoomClearingBundleForUser } from '@/modules/bundles';
import {
  clearListingViewDedupeMemory,
  recordListingViewIfEligible,
  submitListingReportForUser,
} from '@/modules/catalog';
import {
  completeOnboardingForIdentity,
  requestEduVerificationOtpForUser,
  verifyEduVerificationOtpForUser,
} from '@/modules/identity';
import { defaultMediaStorageAdapter } from '@/modules/media';

function walkTsFiles(dir: string): string[] {
  const out: string[] = [];
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...walkTsFiles(full));
    } else if (full.endsWith('.ts') || full.endsWith('.tsx')) {
      out.push(full);
    }
  }
  return out;
}

function findRuntimeDbImports(dir: string): string[] {
  const violations: string[] = [];
  for (const file of walkTsFiles(dir)) {
    const text = fs.readFileSync(file, 'utf8');
    const sf = ts.createSourceFile(
      file,
      text,
      ts.ScriptTarget.Latest,
      true,
      file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS
    );
    for (const stmt of sf.statements) {
      if (
        ts.isImportDeclaration(stmt) &&
        ts.isStringLiteral(stmt.moduleSpecifier)
      ) {
        const spec = stmt.moduleSpecifier.text;
        const targetsDb = spec === '@/db' || spec.startsWith('@/db/');
        if (!targetsDb) continue;

        const clause = stmt.importClause;
        if (clause?.isTypeOnly) {
          continue;
        }
        const named = clause?.namedBindings;
        if (
          !clause?.name &&
          named &&
          ts.isNamedImports(named) &&
          named.elements.length > 0 &&
          named.elements.every((el) => el.isTypeOnly)
        ) {
          continue;
        }
        violations.push(`${path.relative(process.cwd(), file)} -> ${spec}`);
      }
    }
  }
  return violations;
}

function findModuleBarrelCycles(modulesRoot: string): string[] {
  const domains = fs
    .readdirSync(modulesRoot, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort();

  const graph = new Map<string, Set<string>>();
  for (const domain of domains) {
    const deps = new Set<string>();
    for (const file of walkTsFiles(path.join(modulesRoot, domain))) {
      const text = fs.readFileSync(file, 'utf8');
      const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
      for (const stmt of sf.statements) {
        if (
          (ts.isImportDeclaration(stmt) || ts.isExportDeclaration(stmt)) &&
          stmt.moduleSpecifier &&
          ts.isStringLiteral(stmt.moduleSpecifier)
        ) {
          const match = /^@\/modules\/([^/]+)/.exec(stmt.moduleSpecifier.text);
          if (match?.[1] && match[1] !== domain) {
            deps.add(match[1]);
          }
        }
      }
    }
    graph.set(domain, deps);
  }

  const cycles: string[] = [];
  const state = new Map<string, 0 | 1 | 2>();
  const stack: string[] = [];

  function dfs(node: string): void {
    state.set(node, 1);
    stack.push(node);
    for (const next of graph.get(node) ?? []) {
      const nextState = state.get(next) ?? 0;
      if (nextState === 1) {
        const idx = stack.indexOf(next);
        cycles.push([...stack.slice(idx), next].join(' -> '));
      } else if (nextState === 0 && graph.has(next)) {
        dfs(next);
      }
    }
    stack.pop();
    state.set(node, 2);
  }

  for (const domain of domains) {
    if ((state.get(domain) ?? 0) === 0) {
      dfs(domain);
    }
  }
  return cycles;
}

describe('Phase 3 / Prompt 07 — Modular Monolith, Atomic Transactions, ImageKit Retry & $0 Views Counter', () => {
  let pglite: PGlite;
  let testDb: AppDatabase;
  let defaultCategoryId = 1;
  let defaultLandmarkId = 1;

  beforeAll(async () => {
    pglite = new PGlite({ extensions: { pg_trgm, unaccent } });
    await applyMigrationsToPglite(pglite);
    testDb = drizzle(pglite, { schema }) as unknown as AppDatabase;
    await seedDatabase(testDb);

    const [catRow] = await testDb
      .select({ id: schema.categories.id })
      .from(schema.categories)
      .limit(1);
    const [lmRow] = await testDb
      .select({ id: schema.hanoiLandmarks.id })
      .from(schema.hanoiLandmarks)
      .limit(1);

    defaultCategoryId = catRow?.id ?? 1;
    defaultLandmarkId = lmRow?.id ?? 1;
  });

  afterEach(() => {
    clearListingViewDedupeMemory();
    vi.restoreAllMocks();
    resetEnvCacheForTesting();
  });

  afterAll(async () => {
    await pglite.close();
  });

  it('[Test 1] verifies src/services is completely removed, 0 runtime @/db imports exist in src/app or src/components, and 0 module barrel cycles exist', () => {
    const projectRoot = process.cwd();
    expect(fs.existsSync(path.join(projectRoot, 'src', 'services'))).toBe(
      false
    );

    const appViolations = findRuntimeDbImports(
      path.join(projectRoot, 'src', 'app')
    );
    const componentViolations = findRuntimeDbImports(
      path.join(projectRoot, 'src', 'components')
    );
    const moduleCycles = findModuleBarrelCycles(
      path.join(projectRoot, 'src', 'modules')
    );

    expect(appViolations).toEqual([]);
    expect(componentViolations).toEqual([]);
    expect(moduleCycles).toEqual([]);
  });

  it('[Test 2] atomically commits isEduVerified, +1.5°C manner temp event, and +150 CamCoin ledger entry in 1 transaction', async () => {
    clearConsoleEmailsForTesting();
    const studentId = crypto.randomUUID();
    const eduEmail = `p07.${studentId.slice(0, 8)}@sis.hust.edu.vn`;

    const onboard = await completeOnboardingForIdentity(
      { id: studentId, email: `personal.${studentId.slice(0, 8)}@gmail.com` },
      {
        username: `sv_p07_${studentId.slice(0, 8)}`,
        fullName: 'Nguyễn Minh Hoàng',
        dateOfBirth: '2004-04-12',
        persona: 'UNIVERSITY_STUDENT',
        hanoiDistrict: 'HAI_BA_TRUNG',
        primaryLandmarkId: defaultLandmarkId,
        rawPhone: '0971234567',
        acceptTerms: true,
      },
      testDb
    );
    expect(onboard.ok).toBe(true);

    const reqRes = await requestEduVerificationOtpForUser(
      { id: studentId, fullName: 'Nguyễn Minh Hoàng' },
      eduEmail,
      testDb
    );
    expect(reqRes.ok).toBe(true);

    const otp = getRecentConsoleEmailsForInspection()[0]?.extractedOtp;
    expect(otp).toMatch(/^\d{6}$/);

    const verifyRes = await verifyEduVerificationOtpForUser(
      studentId,
      otp!,
      testDb
    );
    expect(verifyRes.ok).toBe(true);

    const [userRow] = await testDb
      .select()
      .from(schema.users)
      .where(eq(schema.users.id, studentId))
      .limit(1);

    expect(userRow?.isEduVerified).toBe(true);
    expect(userRow?.eduEmail).toBe(eduEmail);
    expect(userRow?.trustScore).toBe(125); // 100 + 25
    expect(Number(userRow?.mannerTempCelsius)).toBeCloseTo(38.0, 1); // 36.5 + 1.5
    expect(userRow?.camcoinBalance).toBe(250); // 100 + 150

    const trustEvents = await testDb
      .select()
      .from(schema.userTrustEvents)
      .where(
        and(
          eq(schema.userTrustEvents.userId, studentId),
          eq(schema.userTrustEvents.eventType, 'EDU_VERIFIED')
        )
      );
    expect(trustEvents).toHaveLength(1);
    expect(Number(trustEvents[0]?.deltaCelsius)).toBeCloseTo(1.5, 1);

    const ledgerEntries = await testDb
      .select()
      .from(schema.camcoinLedgerEntries)
      .where(
        and(
          eq(schema.camcoinLedgerEntries.userId, studentId),
          eq(schema.camcoinLedgerEntries.actionType, 'EDU_VERIFIED_BONUS')
        )
      );
    expect(ledgerEntries).toHaveLength(1);
    expect(ledgerEntries[0]?.deltaAvailable).toBe(150);
  });

  it('[Test 3] preserves RESERVED listing status under >=3 trusted reports, auto-hides ACTIVE listings, and rolls back bundles with < 2 ACTIVE items', async () => {
    const refNow = new Date('2026-12-20T09:00:00.000Z');
    const tenDaysAgo = new Date(refNow.getTime() - 10 * 24 * 60 * 60 * 1000);

    const sellerId = crypto.randomUUID();
    await testDb.insert(schema.users).values({
      id: sellerId,
      username: `seller_p07_${sellerId.slice(0, 6)}`,
      email: `seller_${sellerId.slice(0, 6)}@hust.edu.vn`,
      fullName: 'Người bán P07',
      dateOfBirth: '2003-03-10',
      persona: 'UNIVERSITY_STUDENT',
      isEduVerified: true,
      hanoiDistrict: 'HAI_BA_TRUNG',
      primaryLandmarkId: defaultLandmarkId,
      createdAt: tenDaysAgo,
    });

    const reporterIds: string[] = [];
    for (let i = 0; i < 3; i += 1) {
      const rid = crypto.randomUUID();
      reporterIds.push(rid);
      await testDb.insert(schema.users).values({
        id: rid,
        username: `rep_p07_${i}_${rid.slice(0, 5)}`,
        email: `rep_${i}_${rid.slice(0, 5)}@vnu.edu.vn`,
        fullName: `Người báo cáo ${i + 1}`,
        dateOfBirth: '2003-05-01',
        persona: 'UNIVERSITY_STUDENT',
        isEduVerified: true,
        hanoiDistrict: 'CAU_GIAY',
        primaryLandmarkId: defaultLandmarkId,
        createdAt: tenDaysAgo,
      });
    }

    const reservedListingId = crypto.randomUUID();
    const activeListingId = crypto.randomUUID();

    await testDb.insert(schema.listings).values([
      {
        id: reservedListingId,
        sellerId,
        categoryId: defaultCategoryId,
        title: 'Giáo trình Giải tích 1 đang giữ lịch hẹn',
        slug: `reserved-p07-${reservedListingId.slice(0, 8)}`,
        description: 'Sách chính hãng đang giữ chỗ cho bạn cùng khóa.',
        searchText: 'giao trinh giai tich 1 bach khoa',
        priceVnd: 50_000,
        isGiveaway: false,
        condition: 'GOOD',
        status: 'RESERVED',
        hanoiDistrict: 'HAI_BA_TRUNG',
        landmarkId: defaultLandmarkId,
        images: [],
      },
      {
        id: activeListingId,
        sellerId,
        categoryId: defaultCategoryId,
        title: 'Bàn học gấp gọn sinh viên còn mới',
        slug: `active-p07-${activeListingId.slice(0, 8)}`,
        description: 'Bàn học chắc chắn tại Hai Bà Trưng.',
        searchText: 'ban hoc gap gon sinh vien hai ba trung',
        priceVnd: 120_000,
        isGiveaway: false,
        condition: 'GOOD',
        status: 'ACTIVE',
        hanoiDistrict: 'HAI_BA_TRUNG',
        landmarkId: defaultLandmarkId,
        images: [],
      },
    ]);

    // 3a. 3 trusted reports on RESERVED listing -> reports saved, status MUST stay RESERVED
    for (const rid of reporterIds) {
      const repRes = await submitListingReportForUser(
        rid,
        {
          listingId: reservedListingId,
          reason: 'SCAM_SUSPECTED',
          detail: 'Đề nghị Staff kiểm tra bài đăng có dấu hiệu bất thường.',
        },
        testDb,
        refNow
      );
      expect(repRes.ok).toBe(true);
      if (repRes.ok) {
        expect(repRes.data.autoHidden).toBe(false);
      }
    }

    const reservedReports = await testDb
      .select()
      .from(schema.reports)
      .where(eq(schema.reports.listingId, reservedListingId));
    expect(reservedReports).toHaveLength(3);

    const [reservedAfter] = await testDb
      .select({ status: schema.listings.status })
      .from(schema.listings)
      .where(eq(schema.listings.id, reservedListingId))
      .limit(1);
    expect(reservedAfter?.status).toBe('RESERVED');

    // 3b. Bundle creation with 1 ACTIVE + 1 RESERVED -> MUST rollback & create 0 bundles
    const bundleTitle = `Combo P07 Rollback ${sellerId.slice(0, 6)}`;
    const bundleRes = await createRoomClearingBundleForUser(
      sellerId,
      {
        title: bundleTitle,
        description: 'Gom đồ chuyển trọ cuối kỳ khu vực Bách Khoa.',
        hanoiDistrict: 'HAI_BA_TRUNG',
        landmarkId: defaultLandmarkId,
        moveOutDeadlineIso: new Date(
          refNow.getTime() + 5 * 24 * 60 * 60 * 1000
        ).toISOString(),
        listingIds: [activeListingId, reservedListingId],
      },
      testDb,
      refNow
    );
    expect(bundleRes.ok).toBe(false);
    if (!bundleRes.ok) {
      expect(bundleRes.code).toBe('CONFLICT');
    }

    const createdBundles = await testDb
      .select()
      .from(schema.listingBundles)
      .where(eq(schema.listingBundles.title, bundleTitle));
    expect(createdBundles).toHaveLength(0);

    // 3c. 3 trusted reports on ACTIVE listing -> auto-hides to HIDDEN_REPORTED on 3rd report
    let thirdAutoHidden = false;
    for (let idx = 0; idx < reporterIds.length; idx += 1) {
      const repRes = await submitListingReportForUser(
        reporterIds[idx]!,
        {
          listingId: activeListingId,
          reason: 'SPAM_DUPLICATE',
          detail: 'Bài đăng trùng lặp nhiều lần gây nhiễu bảng tin.',
        },
        testDb,
        refNow
      );
      expect(repRes.ok).toBe(true);
      if (repRes.ok && idx === 2) {
        thirdAutoHidden = repRes.data.autoHidden;
      }
    }
    expect(thirdAutoHidden).toBe(true);

    const [activeAfter] = await testDb
      .select({ status: schema.listings.status })
      .from(schema.listings)
      .where(eq(schema.listings.id, activeListingId))
      .limit(1);
    expect(activeAfter?.status).toBe('HIDDEN_REPORTED');
  });

  it('[Test 4] throws retryable error on ImageKit 503/429 lookup failure and cleanly resolves 404 absence', async () => {
    const prevKey = process.env.IMAGEKIT_PRIVATE_KEY;
    const prevProvider = process.env.MEDIA_STORAGE_PROVIDER;

    try {
      process.env.IMAGEKIT_PRIVATE_KEY = 'private_live_test_key_p07';
      process.env.MEDIA_STORAGE_PROVIDER = 'imagekit';
      resetEnvCacheForTesting();

      // 4a. 503 Service Unavailable -> MUST throw so Outbox Worker retries
      const fetch503 = vi
        .spyOn(globalThis, 'fetch')
        .mockResolvedValueOnce(new Response('Service Unavailable', { status: 503 }));

      await expect(
        defaultMediaStorageAdapter.deleteByStorageKeys([
          'users/u-p07/asset-503.webp',
        ])
      ).rejects.toThrow(/ImageKit Lookup Failed.*503/);
      expect(fetch503).toHaveBeenCalledTimes(1);

      // 4b. 429 Too Many Requests -> MUST throw so Outbox Worker retries with backoff
      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
        new Response('Rate limit exceeded', { status: 429 })
      );

      await expect(
        defaultMediaStorageAdapter.deleteByStorageKeys([
          'users/u-p07/asset-429.webp',
        ])
      ).rejects.toThrow(/ImageKit Lookup Failed.*429/);

      // 4c. 404 Not Found -> already absent, resolves cleanly without throwing
      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
        new Response('Not Found', { status: 404 })
      );

      const res404 = await defaultMediaStorageAdapter.deleteByStorageKeys([
        'users/u-p07/asset-404.webp',
      ]);
      expect(res404).toEqual({ deletedCount: 0, mode: 'imagekit_live' });
    } finally {
      if (prevKey === undefined) {
        delete process.env.IMAGEKIT_PRIVATE_KEY;
      } else {
        process.env.IMAGEKIT_PRIVATE_KEY = prevKey;
      }
      if (prevProvider === undefined) {
        delete process.env.MEDIA_STORAGE_PROVIDER;
      } else {
        process.env.MEDIA_STORAGE_PROVIDER = prevProvider;
      }
      resetEnvCacheForTesting();
    }
  });

  it('[Test 5] enforces $0 anti-spam views_count dedupe (5x Guest A => +1, Seller => +0, Guest B => 2)', async () => {
    clearListingViewDedupeMemory();

    const sellerId = crypto.randomUUID();
    const guestBUserId = crypto.randomUUID();
    const listingId = crypto.randomUUID();

    await testDb.insert(schema.users).values([
      {
        id: sellerId,
        username: `view_seller_${sellerId.slice(0, 6)}`,
        email: `vseller_${sellerId.slice(0, 6)}@hust.edu.vn`,
        fullName: 'Chủ tin Views Test',
        dateOfBirth: '2003-07-01',
        persona: 'UNIVERSITY_STUDENT',
        hanoiDistrict: 'CAU_GIAY',
        primaryLandmarkId: defaultLandmarkId,
      },
      {
        id: guestBUserId,
        username: `view_guestb_${guestBUserId.slice(0, 6)}`,
        email: `vguestb_${guestBUserId.slice(0, 6)}@vnu.edu.vn`,
        fullName: 'Khách B Views Test',
        dateOfBirth: '2004-08-01',
        persona: 'UNIVERSITY_STUDENT',
        hanoiDistrict: 'CAU_GIAY',
        primaryLandmarkId: defaultLandmarkId,
      },
    ]);

    await testDb.insert(schema.listings).values({
      id: listingId,
      sellerId,
      categoryId: defaultCategoryId,
      title: 'Máy tính Casio FX-580VN X test lượt xem',
      slug: `views-test-${listingId.slice(0, 8)}`,
      description: 'Còn bảo hành chính hãng Bitex.',
      searchText: 'may tinh casio fx 580vn x',
      priceVnd: 450_000,
      isGiveaway: false,
      condition: 'LIKE_NEW',
      status: 'ACTIVE',
      hanoiDistrict: 'CAU_GIAY',
      landmarkId: defaultLandmarkId,
      images: [],
    });

    const baseNowMs = new Date('2026-12-20T10:00:00.000Z').getTime();

    // Guest A refreshes 5 times within the same 30-minute window -> strictly +1
    for (let i = 0; i < 5; i += 1) {
      const res = await recordListingViewIfEligible(
        {
          listingId,
          viewerUserId: null,
          clientIp: '203.0.113.10',
          nowMs: baseNowMs + i * 15_000,
        },
        testDb
      );
      if (i === 0) {
        expect(res).toEqual({
          counted: true,
          reason: 'COUNTED',
          viewsCount: 1,
        });
      } else {
        expect(res).toEqual({ counted: false, reason: 'DEDUPED' });
      }
    }

    // Seller views own listing -> strictly +0
    const selfRes = await recordListingViewIfEligible(
      {
        listingId,
        viewerUserId: sellerId,
        clientIp: '203.0.113.11',
        nowMs: baseNowMs + 60_000,
      },
      testDb
    );
    expect(selfRes).toEqual({ counted: false, reason: 'SKIPPED' });

    // Guest B (distinct viewer/IP) views listing -> increments to 2
    const guestBRes = await recordListingViewIfEligible(
      {
        listingId,
        viewerUserId: guestBUserId,
        clientIp: '203.0.113.20',
        nowMs: baseNowMs + 90_000,
      },
      testDb
    );
    expect(guestBRes).toEqual({
      counted: true,
      reason: 'COUNTED',
      viewsCount: 2,
    });

    const [listingRow] = await testDb
      .select({ viewsCount: schema.listings.viewsCount })
      .from(schema.listings)
      .where(eq(schema.listings.id, listingId))
      .limit(1);
    expect(listingRow?.viewsCount).toBe(2);
  });
});
