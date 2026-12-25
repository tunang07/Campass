import crypto from 'node:crypto';
import { isIP } from 'node:net';
import { PGlite } from '@electric-sql/pglite';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import { unaccent } from '@electric-sql/pglite/contrib/unaccent';
import { and, eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

let activeRequestHeaders = new Headers();

vi.mock('next/headers', () => ({
  headers: vi.fn(async () => activeRequestHeaders),
  cookies: vi.fn(async () => ({
    get: () => undefined,
    getAll: () => [],
    has: () => false,
    set: () => undefined,
    delete: () => undefined,
  })),
}));

vi.mock('next/server', async (importOriginal) => {
  const actual = await importOriginal<typeof import('next/server')>();
  return {
    ...actual,
    connection: vi.fn(async () => undefined),
  };
});

vi.mock('@/lib/dal/auth', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/dal/auth')>();
  return {
    ...actual,
    requireUser: vi.fn(actual.requireUser),
    requireRole: vi.fn(actual.requireRole),
  };
});

vi.mock('@/lib/telemetry', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/telemetry')>();
  return {
    ...actual,
    captureServerException: vi.fn(actual.captureServerException),
  };
});

import {
  closeDatabaseConnections,
  db,
  type AppDatabase,
} from '@/db';
import { ensureDatabaseReady } from '@/db/ensure-ready';
import { applyMigrationsToPglite } from '@/db/migrate-runner';
import * as schema from '@/db/schema';
import { seedDatabase } from '@/db/seed';
import { moderateListingAsStaff } from '@/modules/moderation';
import { normalizeAndValidateIp, resolveClientIp } from '@/lib/client-ip';
import {
  requireRole,
  requireUser,
  type AuthenticatedDalUser,
} from '@/lib/dal/auth';
import { resetEnvCacheForTesting } from '@/lib/env';
import {
  clearRateLimitMemoryShield,
  consumeRateLimit,
} from '@/lib/rate-limit';
import {
  buildActionIpRateLimitKey,
  executeAuthenticatedAction,
  executePublicRateLimitedAction,
} from '@/lib/security/action-gateway';
import { captureServerException } from '@/lib/telemetry';
import type { MediaStorageAdapter } from '@/modules/media';
import {
  dispatchPendingOutboxBatch,
  OUTBOX_TOPICS,
} from '@/modules/outbox';
import { actionOk } from '@/types/actions';

async function createSeededPglite(): Promise<{
  pglite: PGlite;
  testDb: AppDatabase;
}> {
  const pglite = new PGlite({ extensions: { pg_trgm, unaccent } });
  await applyMigrationsToPglite(pglite);
  const testDb = drizzle(pglite, { schema }) as unknown as AppDatabase;
  await seedDatabase(testDb);
  return { pglite, testDb };
}

async function insertTestUser(
  testDb: AppDatabase,
  overrides: Partial<typeof schema.users.$inferInsert> = {}
): Promise<typeof schema.users.$inferSelect> {
  const id = overrides.id ?? crypto.randomUUID();
  const suffix = id.replace(/-/g, '').slice(0, 10);
  const [inserted] = await testDb
    .insert(schema.users)
    .values({
      id,
      username: overrides.username ?? `u_${suffix}`,
      email: overrides.email ?? `u_${suffix}@example.com`,
      fullName: overrides.fullName ?? `User ${suffix}`,
      dateOfBirth: overrides.dateOfBirth ?? '2003-04-12',
      hanoiDistrict: overrides.hanoiDistrict ?? 'HAI_BA_TRUNG',
      primaryLandmarkId: overrides.primaryLandmarkId ?? 1,
      role: overrides.role ?? 'USER',
      isEduVerified: overrides.isEduVerified ?? true,
      mannerTempCelsius: overrides.mannerTempCelsius ?? '37.0',
      trustScore: overrides.trustScore ?? 115,
      ...overrides,
    })
    .returning();
  return inserted!;
}

describe('Prompt 01 Regression — 2-Tier Atomic Rate-Limit, ActionGateway Hardening, Client IP & OCI S3 Moderation Purge', () => {
  const envSnapshot = {
    DATABASE_URL: process.env.DATABASE_URL,
    DIRECT_URL: process.env.DIRECT_URL,
    TRUST_CLOUDFLARE_PROXY: process.env.TRUST_CLOUDFLARE_PROXY,
  };

  beforeEach(() => {
    activeRequestHeaders = new Headers();
    clearRateLimitMemoryShield();
    vi.clearAllMocks();
  });

  afterEach(async () => {
    clearRateLimitMemoryShield();
    process.env.DATABASE_URL = envSnapshot.DATABASE_URL;
    process.env.DIRECT_URL = envSnapshot.DIRECT_URL;
    if (envSnapshot.TRUST_CLOUDFLARE_PROXY === undefined) {
      delete process.env.TRUST_CLOUDFLARE_PROXY;
    } else {
      process.env.TRUST_CLOUDFLARE_PROXY = envSnapshot.TRUST_CLOUDFLARE_PROXY;
    }
    resetEnvCacheForTesting();
    await closeDatabaseConnections();
  });

  it('Test A: enforces atomic 40-call concurrency on a fresh key (15 allowed, 25 blocked, no lost-update) and accurately resets after window expiry', async () => {
    const { pglite, testDb } = await createSeededPglite();
    try {
      const key = 'prompt01:atomic:concurrency:key';
      const limit = 15;
      const windowSeconds = 60;
      const t0 = new Date('2026-12-16T08:00:00.000Z');

      // Đợt 1: 40 lời gọi đồng thời trên cùng 1 key mới tinh
      const wave1 = await Promise.all(
        Array.from({ length: 40 }, () =>
          consumeRateLimit({
            key,
            limit,
            windowSeconds,
            database: testDb,
            now: t0,
          })
        )
      );

      const allowedWave1 = wave1.filter((r) => r.allowed);
      const blockedWave1 = wave1.filter((r) => !r.allowed);
      expect(allowedWave1).toHaveLength(15);
      expect(blockedWave1).toHaveLength(25);

      // Kiểm tra trong DB không bị ghi đè count lùi về 1
      const [rowAfterWave1] = await testDb
        .select()
        .from(schema.rateLimits)
        .where(eq(schema.rateLimits.key, key));
      expect(rowAfterWave1).toBeDefined();
      expect(rowAfterWave1!.count).toBeGreaterThan(limit);

      // Gọi thêm khi đang bị chặn ở Tầng 1 RAM -> từ chối ngay mà không tăng thêm count trong DB
      const countBeforeShieldHit = rowAfterWave1!.count;
      const shieldRejected = await consumeRateLimit({
        key,
        limit,
        windowSeconds,
        database: testDb,
        now: new Date(t0.getTime() + 10_000),
      });
      expect(shieldRejected.allowed).toBe(false);
      expect(shieldRejected.remaining).toBe(0);

      const [rowAfterShieldHit] = await testDb
        .select()
        .from(schema.rateLimits)
        .where(eq(schema.rateLimits.key, key));
      expect(rowAfterShieldHit!.count).toBe(countBeforeShieldHit);

      // Đợt 2: Giả lập thời gian vượt quá resetAt -> cửa sổ mới reset chuẩn xác, 20 lời gọi đồng thời chỉ cho qua đúng 15
      const tAfterReset = new Date(
        rowAfterWave1!.resetAt.getTime() + 5_000
      );
      const wave2 = await Promise.all(
        Array.from({ length: 20 }, () =>
          consumeRateLimit({
            key,
            limit,
            windowSeconds,
            database: testDb,
            now: tAfterReset,
          })
        )
      );

      const allowedWave2 = wave2.filter((r) => r.allowed);
      const blockedWave2 = wave2.filter((r) => !r.allowed);
      expect(allowedWave2).toHaveLength(15);
      expect(blockedWave2).toHaveLength(5);
    } finally {
      await pglite.close();
    }
  });

  it('Test B: separates DB infra crash (INTERNAL_ERROR + telemetry) from Auth errors, blocks invalid Zod before DB writes, and enforces unknown IP fallback limit', async () => {
    process.env.DATABASE_URL = 'pglite://memory';
    process.env.DIRECT_URL = 'pglite://memory';
    resetEnvCacheForTesting();
    await closeDatabaseConnections();
    await ensureDatabaseReady();

    const payloadSchema = z.object({
      title: z.string().trim().min(5, 'Tiêu đề tối thiểu 5 ký tự.'),
    });

    // B1. Khi chưa đăng nhập (DalAuthorizationError thực tế) -> trả UNAUTHORIZED và KHÔNG báo lỗi crash hạ tầng
    const unauthRes = await executeAuthenticatedAction(
      { actionName: 'prompt01UnauthCheck' },
      payloadSchema,
      { title: 'Giáo trình Đại số' },
      async ({ input }) => actionOk({ echoed: input.title })
    );
    expect(unauthRes.ok).toBe(false);
    if (!unauthRes.ok) {
      expect(unauthRes.code).toBe('UNAUTHORIZED');
    }
    expect(captureServerException).not.toHaveBeenCalled();

    // B2. Khi tầng xác thực ném lỗi sập DB / timeout bất ngờ -> trả INTERNAL_ERROR (tuyệt đối không trả UNAUTHORIZED) & ghi telemetry
    const dbCrashError = new Error(
      'PostgresError: remaining connection slots are reserved for superuser'
    );
    vi.mocked(requireUser).mockRejectedValueOnce(dbCrashError);

    const crashRes = await executeAuthenticatedAction(
      { actionName: 'prompt01DbCrashCheck' },
      payloadSchema,
      { title: 'Giáo trình Đại số' },
      async ({ input }) => actionOk({ echoed: input.title })
    );
    expect(crashRes.ok).toBe(false);
    if (!crashRes.ok) {
      expect(crashRes.code).toBe('INTERNAL_ERROR');
      expect(crashRes.code).not.toBe('UNAUTHORIZED');
    }
    expect(captureServerException).toHaveBeenCalledWith(dbCrashError, {
      action: 'prompt01DbCrashCheck',
      stage: 'auth_resolution',
    });

    // B3. Payload sai Zod bị chặn ở tầng CPU trước khi ghi xuống bảng rate_limits (0 dòng ghi DB)
    const insertedActorRow = await insertTestUser(db, {
      username: 'sv_hust_p01',
      email: 'sv_hust@sis.hust.edu.vn',
      fullName: 'Sinh viên Bách Khoa',
      isEduVerified: true,
    });
    const { phoneEncrypted: _omittedPhone, ...safeActorFields } =
      insertedActorRow;
    void _omittedPhone;
    const mockActor: AuthenticatedDalUser = {
      ...safeActorFields,
      ageTier: 'ADULT_18_PLUS',
      hasPhoneOnFile: false,
    };
    vi.mocked(requireUser).mockResolvedValue(mockActor);

    const invalidZodActionName = 'prompt01ZodBeforeDb';
    const invalidRes = await executeAuthenticatedAction(
      {
        actionName: invalidZodActionName,
        rateLimit: { limit: 5, windowSeconds: 60 },
        ipRateLimit: { limit: 2, windowSeconds: 60 },
      },
      payloadSchema,
      { title: 'abc' }, // < 5 ký tự -> sai Zod
      async ({ input }) => actionOk({ echoed: input.title })
    );
    expect(invalidRes.ok).toBe(false);
    if (!invalidRes.ok) {
      expect(invalidRes.code).toBe('VALIDATION_ERROR');
    }

    const rateRowsAfterInvalidZod = await db
      .select()
      .from(schema.rateLimits)
      .where(
        eq(
          schema.rateLimits.key,
          buildActionIpRateLimitKey(invalidZodActionName, 'unknown')
        )
      );
    expect(rateRowsAfterInvalidZod).toHaveLength(0);

    // B4. Khi clientIp === 'unknown' (không có header IP biên), ipRateLimit vẫn chặn chặt qua khóa dự phòng
    const unknownIpActionName = 'prompt01UnknownIpFallback';
    activeRequestHeaders = new Headers(); // Không có cf-connecting-ip hay x-vercel-forwarded-for -> clientIp === 'unknown'

    const call1 = await executePublicRateLimitedAction(
      {
        actionName: unknownIpActionName,
        ipRateLimit: { limit: 2, windowSeconds: 60 },
      },
      payloadSchema,
      { title: 'Hợp lệ lần 1' },
      async ({ clientIp }) => actionOk({ clientIp })
    );
    const call2 = await executePublicRateLimitedAction(
      {
        actionName: unknownIpActionName,
        ipRateLimit: { limit: 2, windowSeconds: 60 },
      },
      payloadSchema,
      { title: 'Hợp lệ lần 2' },
      async ({ clientIp }) => actionOk({ clientIp })
    );
    const call3 = await executePublicRateLimitedAction(
      {
        actionName: unknownIpActionName,
        ipRateLimit: { limit: 2, windowSeconds: 60 },
      },
      payloadSchema,
      { title: 'Bị chặn ở lần 3' },
      async ({ clientIp }) => actionOk({ clientIp })
    );

    expect(call1.ok).toBe(true);
    if (call1.ok) {
      expect(call1.data.clientIp).toBe('unknown');
    }
    expect(call2.ok).toBe(true);
    expect(call3.ok).toBe(false);
    if (!call3.ok) {
      expect(call3.code).toBe('RATE_LIMITED');
    }

    // Khi khóa unknown IP đã nằm trong Tầng 1 RAM Shield, ngay cả payload sai Zod cũng bị chặn RATE_LIMITED ngay 0ms
    const call4BlockedInRam = await executePublicRateLimitedAction(
      {
        actionName: unknownIpActionName,
        ipRateLimit: { limit: 2, windowSeconds: 60 },
      },
      payloadSchema,
      { title: 'x' },
      async ({ clientIp }) => actionOk({ clientIp })
    );
    expect(call4BlockedInRam.ok).toBe(false);
    if (!call4BlockedInRam.ok) {
      expect(call4BlockedInRam.code).toBe('RATE_LIMITED');
    }
  });

  it('Test C: defends resolveClientIp against Cloudflare header spoofing without cf-ray and rejects dirty IPs or garbage ports', () => {
    process.env.TRUST_CLOUDFLARE_PROXY = 'true';

    // 1. Có cf-connecting-ip hợp lệ nhưng THIẾU cf-ray -> từ chối, trả 'unknown'
    const noCfRay = resolveClientIp(
      new Headers({
        'cf-connecting-ip': '203.0.113.45',
      })
    );
    expect(noCfRay.ip).toBe('unknown');
    expect(noCfRay.source).toBe('fallback');

    // 2. cf-ray chỉ toàn khoảng trắng -> từ chối
    const blankCfRay = resolveClientIp(
      new Headers({
        'cf-connecting-ip': '203.0.113.45',
        'cf-ray': '    ',
      })
    );
    expect(blankCfRay.ip).toBe('unknown');

    // 3. Có cf-ray nhưng chuỗi IP bẩn, SQL payload, danh sách phẩy hoặc port rác -> không bao giờ trả chuỗi không phải IP hợp lệ
    const dirtyCandidates = [
      "127.0.0.1' OR 1=1--",
      '203.0.113.10, 10.0.0.1',
      '203.0.113.10:99999',
      '203.0.113.10:0',
      '203.0.113.10:notaport',
      '203.0.113.10%eth0',
      '[2001:db8::1]:70000',
      '[2001:db8::1]:abc',
      'fe80::1%eth0;DROP_TABLE',
      '999.999.999.999',
      '',
    ];

    for (const dirty of dirtyCandidates) {
      expect(normalizeAndValidateIp(dirty)).toBeNull();
      const resolved = resolveClientIp(
        new Headers({
          'cf-connecting-ip': dirty,
          'cf-ray': '8f9a1b2c3d4e5f60-HAN',
        })
      );
      expect(resolved.ip).toBe('unknown');
    }

    // 4. Chuẩn hóa đúng IPv4 kèm port hợp lệ và IPv6 kèm zone index / port khi đi kèm cf-ray + origin secret hợp lệ
    const prevCfSecret = process.env.CLOUDFLARE_ORIGIN_SECRET;
    try {
      // Thiếu secret header -> từ chối tin cf-connecting-ip (chống IP spoofing)
      const missingSecretRes = resolveClientIp(
        new Headers({
          'cf-connecting-ip': '203.0.113.77',
          'cf-ray': '8f9a1b2c3d4e5f60-HAN',
        })
      );
      expect(missingSecretRes.ip).toBe('unknown');

      process.env.CLOUDFLARE_ORIGIN_SECRET = 'cf-origin-shared-secret-test-v1';

      const validIpv4WithPort = resolveClientIp(
        new Headers({
          'cf-connecting-ip': '  203.0.113.77:8443 ',
          'cf-ray': '8f9a1b2c3d4e5f60-HAN',
          'x-campass-cf-origin-secret': 'cf-origin-shared-secret-test-v1',
        })
      );
      expect(validIpv4WithPort.ip).toBe('203.0.113.77');
      expect(isIP(validIpv4WithPort.ip)).toBe(4);
      expect(validIpv4WithPort.source).toBe('cf-connecting-ip');

      const validIpv6WithZoneAndPort = resolveClientIp(
        new Headers({
          'cf-connecting-ip': '[FE80::1%eth0]:443',
          'cf-ray': '8f9a1b2c3d4e5f60-HAN',
          'x-campass-cf-origin-secret': 'cf-origin-shared-secret-test-v1',
        })
      );
      expect(validIpv6WithZoneAndPort.ip).toBe('fe80::1');
      expect(isIP(validIpv6WithZoneAndPort.ip)).toBe(6);
    } finally {
      if (prevCfSecret === undefined) delete process.env.CLOUDFLARE_ORIGIN_SECRET;
      else process.env.CLOUDFLARE_ORIGIN_SECRET = prevCfSecret;
    }
  });

  it('Test D: atomically marks ATTACHED media_assets PENDING_DELETE, enqueues MEDIA_STORAGE_PURGE outbox event, and records immutable audit log on REMOVE_VIOLATION', async () => {
    const { pglite, testDb } = await createSeededPglite();
    try {
      // Khôi phục bản gốc requireRole cho kiểm thử tích hợp PGlite thực
      const actualDalAuth =
        await vi.importActual<typeof import('@/lib/dal/auth')>(
          '@/lib/dal/auth'
        );
      vi.mocked(requireRole).mockImplementation(actualDalAuth.requireRole);

      const seller = await insertTestUser(testDb, {
        role: 'USER',
        fullName: 'Seller Vi Phạm',
      });
      const admin = await insertTestUser(testDb, {
        role: 'ADMIN',
        fullName: 'Admin Kiểm Duyệt',
      });
      const reporter = await insertTestUser(testDb, {
        role: 'USER',
        fullName: 'Sinh viên Báo Cáo',
      });

      const assetId = crypto.randomUUID();
      const storageKey = `users/${seller.id}/${assetId}.webp`;
      const publicUrl = `https://cdn.campass.vn/${storageKey}`;

      const [listing] = await testDb
        .insert(schema.listings)
        .values({
          sellerId: seller.id,
          categoryId: 1,
          title: 'Tin đăng chứa ảnh vi phạm quy chế',
          searchText: 'tin dang chua anh vi pham quy che',
          slug: `tin-vi-pham-${assetId.slice(0, 8)}`,
          description: 'Mô tả tin đăng phục vụ kiểm thử gỡ bài vi phạm.',
          priceVnd: 150_000,
          isGiveaway: false,
          isNegotiable: false,
          condition: 'GOOD',
          hanoiDistrict: 'HAI_BA_TRUNG',
          landmarkId: 1,
          status: 'ACTIVE',
          images: [
            {
              url: publicUrl,
              fileId: assetId,
              width: 800,
              height: 600,
            },
          ],
        })
        .returning();
      expect(listing).toBeDefined();

      await testDb.insert(schema.mediaAssets).values({
        id: assetId,
        ownerId: seller.id,
        provider: 'oci_s3',
        storageKey,
        publicUrl,
        byteSize: 42_000,
        mimeType: 'image/webp',
        width: 800,
        height: 600,
        exifStripped: true,
        status: 'ATTACHED',
        attachedEntityType: 'LISTING',
        attachedEntityId: listing!.id,
      });

      await testDb.insert(schema.reports).values({
        reporterId: reporter.id,
        listingId: listing!.id,
        reason: 'PROHIBITED_ITEM',
        detail: 'Ảnh hàng hóa vi phạm nội quy chợ sinh viên.',
        status: 'OPEN',
      });

      const modRes = await moderateListingAsStaff(
        {
          listingId: listing!.id,
          decision: 'REMOVE_VIOLATION',
          reason: 'Xác nhận ảnh vi phạm quy định, gỡ vĩnh viễn và xóa OCI S3.',
        },
        {
          database: testDb,
          overrideIdentity: {
            id: admin.id,
            email: admin.email,
            source: 'local_demo',
          },
          clientIp: '203.0.113.99',
        }
      );

      expect(modRes.ok).toBe(true);
      if (modRes.ok) {
        expect(modRes.data.newStatus).toBe('REMOVED');
      }

      // 1. Tin đăng đã chuyển sang REMOVED, xóa sạch mảng images JSONB và gắn deletedAt
      const [updatedListing] = await testDb
        .select()
        .from(schema.listings)
        .where(eq(schema.listings.id, listing!.id));
      expect(updatedListing!.status).toBe('REMOVED');
      expect(updatedListing!.images).toEqual([]);
      expect(updatedListing!.deletedAt).not.toBeNull();

      // 2. Bản ghi media_assets trên OCI S3 đã chuyển sang PENDING_DELETE
      const [updatedAsset] = await testDb
        .select()
        .from(schema.mediaAssets)
        .where(eq(schema.mediaAssets.id, assetId));
      expect(updatedAsset!.status).toBe('PENDING_DELETE');
      expect(updatedAsset!.deletedAt).not.toBeNull();

      // 3. Có sự kiện MEDIA_STORAGE_PURGE trong outbox_events để Outbox Worker xóa vật lý trên OCI S3
      const outboxRows = await testDb
        .select()
        .from(schema.outboxEvents)
        .where(
          and(
            eq(schema.outboxEvents.topic, OUTBOX_TOPICS.MEDIA_STORAGE_PURGE),
            eq(schema.outboxEvents.idempotencyKey, `media-purge:${assetId}`)
          )
        );
      expect(outboxRows).toHaveLength(1);
      expect(outboxRows[0]!.status).toBe('PENDING');
      expect(outboxRows[0]!.payload).toEqual({
        assetId,
        storageKey,
      });

      // 4. Có bản ghi kiểm toán bất biến trong admin_audit_logs
      const auditRows = await testDb
        .select()
        .from(schema.adminAuditLogs)
        .where(
          and(
            eq(schema.adminAuditLogs.targetType, 'LISTING'),
            eq(schema.adminAuditLogs.targetId, listing!.id),
            eq(schema.adminAuditLogs.action, 'LISTING_REMOVE_VIOLATION')
          )
        );
      expect(auditRows).toHaveLength(1);
      expect(auditRows[0]!.actorId).toBe(admin.id);
      expect(auditRows[0]!.ipHash).not.toBeNull();

      // 5. Khi Outbox Dispatcher chạy với OCI S3 adapter -> tệp trên OCI S3 bị xóa thực sự & media_assets chuyển DELETED
      const deletedKeysOnOci: string[] = [];
      const mockOciAdapter: MediaStorageAdapter = {
        uploadWebp: async () => ({
          provider: 'cf_r2',
          storageKey,
          url: publicUrl,
        }),
        deleteByStorageKeys: async (keys) => {
          deletedKeysOnOci.push(...keys);
          return {
            deletedCount: keys.length,
            mode: 'cf_r2_live',
          };
        },
      };

      const batchStats = await dispatchPendingOutboxBatch(testDb, {
        storageAdapter: mockOciAdapter,
      });
      expect(batchStats.processed).toBeGreaterThanOrEqual(1);
      expect(deletedKeysOnOci).toEqual([storageKey]);

      const [purgedAsset] = await testDb
        .select()
        .from(schema.mediaAssets)
        .where(eq(schema.mediaAssets.id, assetId));
      expect(purgedAsset!.status).toBe('DELETED');
    } finally {
      await pglite.close();
    }
  });
});
