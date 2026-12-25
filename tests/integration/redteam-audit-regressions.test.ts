import crypto from 'node:crypto';
import { and, eq, sql } from 'drizzle-orm';
import { NextRequest } from 'next/server';
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from 'vitest';

const mockCookieMap = new Map<string, string>();

class MockRedirectError extends Error {
  public readonly url: string;
  constructor(url: string) {
    super(`NEXT_REDIRECT:${url}`);
    this.url = url;
  }
}

vi.mock('next/headers', () => ({
  headers: vi.fn(async () => new Headers()),
  cookies: vi.fn(async () => ({
    get: (name: string) => {
      const value = mockCookieMap.get(name);
      return value !== undefined ? { name, value } : undefined;
    },
    getAll: () =>
      Array.from(mockCookieMap.entries()).map(([name, value]) => ({
        name,
        value,
      })),
    has: (name: string) => mockCookieMap.has(name),
    set: (name: string, value: string) => {
      mockCookieMap.set(name, value);
    },
    delete: (name: string) => {
      mockCookieMap.delete(name);
    },
  })),
}));

vi.mock('next/cache', () => ({
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
  updateTag: vi.fn(),
  cacheLife: vi.fn(),
  cacheTag: vi.fn(),
}));

vi.mock('next/server', async (importOriginal) => {
  const actual = await importOriginal<typeof import('next/server')>();
  return {
    ...actual,
    connection: vi.fn(async () => undefined),
  };
});

vi.mock('next/navigation', async (importOriginal) => {
  const actual = await importOriginal<typeof import('next/navigation')>();
  return {
    ...actual,
    redirect: vi.fn((url: string) => {
      throw new MockRedirectError(url);
    }),
  };
});

vi.mock('@/lib/dal/auth', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/dal/auth')>();
  return {
    ...actual,
    requireUser: vi.fn(actual.requireUser),
    requireRole: vi.fn(actual.requireRole),
    getOptionalUser: vi.fn(actual.getOptionalUser),
  };
});

import { GET as getHealth } from '@/app/api/health/route';
import { POST as postAnalyzePhoto } from '@/app/api/listings/analyze-photo/route';
import { POST as postListingView } from '@/app/api/listings/[listingId]/view/route';
import { POST as postMediaUpload } from '@/app/api/media/upload/route';
import { sanitizeRealtimeMetadata } from '@/components/chat/chat-types';
import { closeDatabaseConnections, db } from '@/db';
import { ensureDatabaseReady } from '@/db/ensure-ready';
import * as schema from '@/db/schema';
import { assertSafeSeedEnvironment, DEMO_USERS } from '@/db/seed';
import { evaluateDynamicAgeTier } from '@/lib/age-guard';
import { NATIVE_SESSION_COOKIE_NAME } from '@/lib/auth/native-session';
import { resolveClientIp } from '@/lib/client-ip';
import { isLegacyUnboundPiiV1Allowed } from '@/lib/crypto';
import {
  isDalAuthorizationError,
  requireUser,
  type AuthenticatedDalUser,
} from '@/lib/dal/auth';
import {
  requireAccountPageUser,
  requireOnboardingPageIdentity,
} from '@/lib/dal/page-guard';
import { isTrustedCamPassOrigin } from '@/lib/domain';
import {
  clearConsoleEmailsForTesting,
  getRecentConsoleEmailsForInspection,
} from '@/lib/email';
import {
  isLocalDemoAuthEnabled,
  parseEnvFromSource,
  resetEnvCacheForTesting,
} from '@/lib/env';
import {
  isSafeCdnMediaUrl,
  resolveVerifiedAssetMediaUrl,
} from '@/lib/media/safe-media-url';
import { clearRateLimitMemoryShield } from '@/lib/rate-limit';
import { buildSecurityHeaders } from '@/lib/security-headers';
import {
  createAppointmentInDatabase,
  generateDynamicHandshakePayload,
  completeAppointmentWithHandshakeForSeller,
  transitionAppointmentState,
} from '@/modules/appointments';
import { createQuickBundleWithItemsForUser } from '@/modules/bundles';
import {
  boostListingWithCamCoin,
  buildScopedBoostIdempotencyKey,
} from '@/modules/camcoin';
import {
  claimFlashGiveawayInDomain,
  isAllowedListingImageUrl,
  updateListingForUser,
} from '@/modules/catalog';
import {
  changeNativePasswordInDatabase,
  confirmNativePasswordResetInDatabase,
  registerNativeAccountInDatabase,
  requestPasswordResetForEmail,
  signInLocalDemoSchema,
  signInNativeAccountInDatabase,
} from '@/modules/identity';
import { setUserBanStatusAsStaff } from '@/modules/moderation';
import {
  generateTelegramLinkToken,
  processTelegramWebhookUpdate,
  TELEGRAM_LINK_TOKEN_CHAR_LENGTH,
} from '@/modules/notifications';
import { submitAppointmentReviewForUser } from '@/modules/trust';
import { listSavedListingCardsForUser } from '@/modules/wishlist';

const LANDMARK_1_COORDS = { lat: 21.0056, lng: 105.8433 };

function toAuthenticatedDalUser(
  row: typeof schema.users.$inferSelect
): AuthenticatedDalUser {
  const {
    phoneEncrypted,
    bankAccountEncrypted,
    ...safeColumns
  } = row;
  return {
    ...safeColumns,
    ageTier: evaluateDynamicAgeTier(row.dateOfBirth),
    hasPhoneOnFile: Boolean(phoneEncrypted && phoneEncrypted.trim().length > 0),
    hasPayoutBankOnFile: Boolean(
      bankAccountEncrypted && bankAccountEncrypted.trim().length > 0
    ),
  };
}

function setNodeEnv(value: string | undefined): void {
  const envRecord = process.env as Record<string, string | undefined>;
  if (value === undefined) {
    delete envRecord.NODE_ENV;
  } else {
    envRecord.NODE_ENV = value;
  }
}

async function createMinimalUser(overrides?: {
  email?: string;
  username?: string;
  fullName?: string;
  isEduVerified?: boolean;
  isBanned?: boolean;
  role?: 'USER' | 'ADMIN' | 'MODERATOR';
  camcoinBalance?: number;
  createdAt?: Date;
  mannerTempCelsius?: string;
}): Promise<typeof schema.users.$inferSelect> {
  const id = crypto.randomUUID();
  const suffix = id.slice(0, 8);
  const [inserted] = await db
    .insert(schema.users)
    .values({
      id,
      username: overrides?.username ?? `rt_${suffix}`,
      email: overrides?.email ?? `rt_${suffix}@example.com`,
      fullName: overrides?.fullName ?? `RedTeam User ${suffix}`,
      dateOfBirth: '2003-05-10',
      persona: 'UNIVERSITY_STUDENT',
      hanoiDistrict: 'HAI_BA_TRUNG',
      primaryLandmarkId: 1,
      isEduVerified: overrides?.isEduVerified ?? false,
      isBanned: overrides?.isBanned ?? false,
      role: overrides?.role ?? 'USER',
      camcoinBalance: overrides?.camcoinBalance ?? 120,
      camcoinStaked: 0,
      mannerTempCelsius: overrides?.mannerTempCelsius ?? '36.5',
      trustScore: 100,
      createdAt: overrides?.createdAt ?? new Date(Date.now() - 30 * 86_400_000),
    })
    .returning();
  return inserted!;
}

async function createMinimalListing(params: {
  sellerId: string;
  categoryId?: number;
  priceVnd?: number;
  isGiveaway?: boolean;
  status?:
    | 'ACTIVE'
    | 'RESERVED'
    | 'PASSED'
    | 'PAUSED_EXPIRED'
    | 'HIDDEN_REPORTED'
    | 'REMOVED';
  createdAt?: Date;
  title?: string;
}): Promise<typeof schema.listings.$inferSelect> {
  const id = crypto.randomUUID();
  const suffix = id.slice(0, 8);
  const title = params.title ?? `Đèn học RedTeam ${suffix}`;
  const isGiveaway = params.isGiveaway ?? (params.priceVnd ?? 120_000) === 0;
  const priceVnd = isGiveaway ? 0 : (params.priceVnd ?? 120_000);
  const [inserted] = await db
    .insert(schema.listings)
    .values({
      id,
      slug: `redteam-item-${suffix}`,
      sellerId: params.sellerId,
      categoryId: params.categoryId ?? 1,
      landmarkId: 1,
      title,
      description: 'Mô tả đồ dùng sinh viên phục vụ kiểm thử bảo mật nội bộ.',
      priceVnd,
      isGiveaway,
      isNegotiable: !isGiveaway,
      condition: 'GOOD',
      status: params.status ?? 'ACTIVE',
      hanoiDistrict: 'HAI_BA_TRUNG',
      searchText: `${title.toLowerCase()} den hoc`,
      images: [
        {
          url: '/images/demo/den-hoc-rang-dong.jpg',
          fileId: `demo_${suffix}`,
          width: 720,
          height: 720,
        },
      ],
      createdAt: params.createdAt ?? new Date(Date.now() - 3 * 3_600_000),
    })
    .returning();
  return inserted!;
}

describe('Red-Team Security & Business Logic Audit Regressions (CRIT-01..04, HIGH-01..10, MED-02..05)', () => {
  const savedNodeEnv = process.env.NODE_ENV;
  const savedCfSecret = process.env.CLOUDFLARE_ORIGIN_SECRET;
  const savedTrustCf = process.env.TRUST_CLOUDFLARE_PROXY;
  const savedHealthSecret = process.env.HEALTHCHECK_SECRET;
  const savedAllowLegacyPii = process.env.ALLOW_LEGACY_UNBOUND_PII_V1;
  const savedAllowLocalDemo = process.env.ALLOW_LOCAL_DEMO_AUTH;

  let testCategoryId = 1;
  let adminUser: typeof schema.users.$inferSelect;
  let landmark1Coords = LANDMARK_1_COORDS;

  beforeAll(async () => {
    await ensureDatabaseReady();
    const [cats, lms] = await Promise.all([
      db.select({ id: schema.categories.id }).from(schema.categories).limit(1),
      db
        .select({
          lat: schema.hanoiLandmarks.lat,
          lng: schema.hanoiLandmarks.lng,
        })
        .from(schema.hanoiLandmarks)
        .where(eq(schema.hanoiLandmarks.id, 1))
        .limit(1),
    ]);
    testCategoryId = cats[0]?.id ?? 1;
    if (lms[0]) {
      landmark1Coords = lms[0];
    }

    const admins = await db
      .select()
      .from(schema.users)
      .where(eq(schema.users.id, DEMO_USERS.adminHanoi.id))
      .limit(1);
    adminUser = admins[0] ?? (await createMinimalUser({ role: 'ADMIN' }));
  });

  afterEach(() => {
    mockCookieMap.clear();
    clearRateLimitMemoryShield();
    clearConsoleEmailsForTesting();
    setNodeEnv(savedNodeEnv);
    if (savedCfSecret === undefined) delete process.env.CLOUDFLARE_ORIGIN_SECRET;
    else process.env.CLOUDFLARE_ORIGIN_SECRET = savedCfSecret;
    if (savedTrustCf === undefined) delete process.env.TRUST_CLOUDFLARE_PROXY;
    else process.env.TRUST_CLOUDFLARE_PROXY = savedTrustCf;
    if (savedHealthSecret === undefined) delete process.env.HEALTHCHECK_SECRET;
    else process.env.HEALTHCHECK_SECRET = savedHealthSecret;
    if (savedAllowLegacyPii === undefined)
      delete process.env.ALLOW_LEGACY_UNBOUND_PII_V1;
    else process.env.ALLOW_LEGACY_UNBOUND_PII_V1 = savedAllowLegacyPii;
    if (savedAllowLocalDemo === undefined)
      delete process.env.ALLOW_LOCAL_DEMO_AUTH;
    else process.env.ALLOW_LOCAL_DEMO_AUTH = savedAllowLocalDemo;
    resetEnvCacheForTesting();
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    await closeDatabaseConnections();
  });

  it('CRIT-01: enforces physical check-in proof & bilateral check-in for staked MET_NO_DEAL, prevents asset IDOR, and protects FLAG_NO_SHOW', async () => {
    const seller = await createMinimalUser({ camcoinBalance: 200 });
    const buyer = await createMinimalUser({ camcoinBalance: 200 });
    const attacker = await createMinimalUser({ camcoinBalance: 200 });
    const listing = await createMinimalListing({
      sellerId: seller.id,
      categoryId: testCategoryId,
      priceVnd: 100_000,
    });

    const baseNow = new Date('2026-12-26T04:00:00.000Z');
    const scheduledAt = new Date(baseNow.getTime() + 4 * 3_600_000);

    const created = await createAppointmentInDatabase(
      {
        listingId: listing.id,
        buyerId: buyer.id,
        meetupLandmarkId: 1,
        meetupScheduledAt: scheduledAt,
        agreedReferencePriceVnd: 100_000,
        stakeCamCoin: true,
      },
      db,
      baseNow
    );
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    const accepted = await transitionAppointmentState({
      actorUserId: seller.id,
      appointmentId: created.data.appointmentId,
      transition: 'ACCEPT_RESERVE',
      enableCamCoinStakeOnAccept: true,
      database: db,
      now: baseNow,
    });
    expect(accepted.ok).toBe(true);

    // 1. Staked appointment rejects ONE_TAP check-in without GPS or verified photo
    const oneTapRes = await transitionAppointmentState({
      actorUserId: buyer.id,
      appointmentId: created.data.appointmentId,
      transition: 'CHECK_IN_AT_SPOT',
      database: db,
      now: scheduledAt,
    });
    expect(oneTapRes.ok).toBe(false);
    if (!oneTapRes.ok) {
      expect(oneTapRes.code).toBe('VALIDATION_ERROR');
    }

    // 2. Uploading another user's STAGED asset as check-in proof fails ownership (IDOR)
    const attackerAssetId = crypto.randomUUID();
    const buyerAssetId = crypto.randomUUID();
    await db.insert(schema.mediaAssets).values([
      {
        id: attackerAssetId,
        ownerId: attacker.id,
        provider: 'imagekit',
        storageKey: `campass/checkins/attacker_${attackerAssetId}.webp`,
        publicUrl: `https://ik.imagekit.io/campass/checkins/attacker_${attackerAssetId}.webp`,
        mimeType: 'image/webp',
        byteSize: 2048,
        width: 800,
        height: 600,
        exifStripped: true,
        status: 'STAGED',
      },
      {
        id: buyerAssetId,
        ownerId: buyer.id,
        provider: 'imagekit',
        storageKey: `campass/checkins/buyer_${buyerAssetId}.webp`,
        publicUrl: `https://ik.imagekit.io/campass/checkins/buyer_${buyerAssetId}.webp`,
        mimeType: 'image/webp',
        byteSize: 2048,
        width: 800,
        height: 600,
        exifStripped: true,
        status: 'STAGED',
      },
    ]);

    const idorCheckIn = await transitionAppointmentState({
      actorUserId: buyer.id,
      appointmentId: created.data.appointmentId,
      transition: 'CHECK_IN_AT_SPOT',
      checkInProofAssetId: attackerAssetId,
      database: db,
      now: scheduledAt,
    });
    expect(idorCheckIn.ok).toBe(false);
    if (!idorCheckIn.ok) {
      expect(idorCheckIn.code).toBe('FORBIDDEN');
    }

    // 3. Valid photo proof attaches STAGED -> ATTACHED
    const buyerPhotoCheckIn = await transitionAppointmentState({
      actorUserId: buyer.id,
      appointmentId: created.data.appointmentId,
      transition: 'CHECK_IN_AT_SPOT',
      checkInProofAssetId: buyerAssetId,
      database: db,
      now: scheduledAt,
    });
    expect(buyerPhotoCheckIn.ok).toBe(true);

    const [attachedAsset] = await db
      .select({ status: schema.mediaAssets.status })
      .from(schema.mediaAssets)
      .where(eq(schema.mediaAssets.id, buyerAssetId))
      .limit(1);
    expect(attachedAsset?.status).toBe('ATTACHED');

    // 4. Unilateral MET_NO_DEAL rejected when only buyer checked in
    const unilateralMet = await transitionAppointmentState({
      actorUserId: buyer.id,
      appointmentId: created.data.appointmentId,
      transition: 'MET_NO_DEAL',
      database: db,
      now: new Date(scheduledAt.getTime() + 5 * 60_000),
    });
    expect(unilateralMet.ok).toBe(false);

    // 5. Seller without physical check-in cannot FLAG_NO_SHOW on staked appointment
    const badNoShow = await transitionAppointmentState({
      actorUserId: seller.id,
      appointmentId: created.data.appointmentId,
      transition: 'FLAG_NO_SHOW',
      database: db,
      now: new Date(scheduledAt.getTime() + 25 * 60_000),
    });
    expect(badNoShow.ok).toBe(false);

    // 6. Seller checks in with landmark GPS -> bilateral MET_NO_DEAL now allowed & completes cleanly
    const sellerGpsCheckIn = await transitionAppointmentState({
      actorUserId: seller.id,
      appointmentId: created.data.appointmentId,
      transition: 'CHECK_IN_AT_SPOT',
      checkInClientLat: landmark1Coords.lat,
      checkInClientLng: landmark1Coords.lng,
      database: db,
      now: new Date(scheduledAt.getTime() + 6 * 60_000),
    });
    expect(sellerGpsCheckIn.ok).toBe(true);

    const bilateralMet = await transitionAppointmentState({
      actorUserId: seller.id,
      appointmentId: created.data.appointmentId,
      transition: 'MET_NO_DEAL',
      database: db,
      now: new Date(scheduledAt.getTime() + 10 * 60_000),
    });
    expect(bilateralMet.ok).toBe(true);

    // MED-02: Duplicate review returns CONFLICT cleanly (in-tx check + 23505 handling)
    const rev1 = await submitAppointmentReviewForUser(
      buyer.id,
      {
        appointmentId: created.data.appointmentId,
        rating: 5,
        isOnTime: true,
        comment: 'Gặp mặt đúng giờ, rất lịch sự.',
      },
      db,
      new Date(scheduledAt.getTime() + 15 * 60_000)
    );
    expect(rev1.ok).toBe(true);

    const revDup = await submitAppointmentReviewForUser(
      buyer.id,
      {
        appointmentId: created.data.appointmentId,
        rating: 5,
        isOnTime: true,
        comment: 'Gửi trùng đánh giá.',
      },
      db,
      new Date(scheduledAt.getTime() + 16 * 60_000)
    );
    expect(revDup.ok).toBe(false);
    if (!revDup.ok) {
      expect(revDup.code).toBe('CONFLICT');
    }
  });

  it('CRIT-02: isolates local demo auth strictly to dev+pglite, removes customEmail, and blocks seed on Vercel/production', () => {
    const prodEnv = parseEnvFromSource(
      {
        NODE_ENV: 'production',
        DATABASE_URL: 'pglite://./.local-pgdata',
        ALLOW_LOCAL_DEMO_AUTH: 'true',
        ENCRYPTION_KEY_V1_HEX: 'a'.repeat(64),
        NEXT_PUBLIC_SUPABASE_URL: 'https://ref.supabase.co',
        NEXT_PUBLIC_SUPABASE_ANON_KEY: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.valid',
        EMAIL_MODE: 'brevo_live',
        BREVO_API_KEY: 'xkeysib-test-key',
      },
      { enforceRuntimeGuards: false }
    );
    expect(isLocalDemoAuthEnabled(prodEnv)).toBe(false);

    const vercelEnv = parseEnvFromSource(
      {
        NODE_ENV: 'development',
        VERCEL: '1',
        DATABASE_URL: 'pglite://./.local-pgdata',
        ALLOW_LOCAL_DEMO_AUTH: 'true',
        ENCRYPTION_KEY_V1_HEX: 'a'.repeat(64),
      },
      { enforceRuntimeGuards: false }
    );
    expect(isLocalDemoAuthEnabled(vercelEnv, { VERCEL: '1' })).toBe(false);

    const schemaRejectsMissingDemoKey = signInLocalDemoSchema.safeParse({
      customEmail: DEMO_USERS.adminHanoi.email,
    });
    expect(schemaRejectsMissingDemoKey.success).toBe(false);

    const stripped = signInLocalDemoSchema.parse({
      demoKey: 'minhHust',
      customEmail: DEMO_USERS.adminHanoi.email,
    });
    expect('customEmail' in stripped).toBe(false);

    expect(() =>
      assertSafeSeedEnvironment({ nodeEnv: 'production', databaseUrl: 'pglite://memory' })
    ).toThrow();
    expect(() =>
      assertSafeSeedEnvironment({
        nodeEnv: 'development',
        vercel: '1',
        databaseUrl: 'pglite://memory',
      })
    ).toThrow();
  });

  it('CRIT-03: makes Telegram link token single-use (59 chars), keeps one active chatId per user, and deduplicates webhook update_id', async () => {
    const staff = await createMinimalUser({ role: 'MODERATOR' });
    const listing = await createMinimalListing({
      sellerId: (await createMinimalUser()).id,
      categoryId: testCategoryId,
      status: 'HIDDEN_REPORTED',
    });

    const issued = generateTelegramLinkToken(staff.id);
    expect(issued.token.length).toBe(TELEGRAM_LINK_TOKEN_CHAR_LENGTH);
    expect(issued.token.length).toBeLessThanOrEqual(64);

    // Pre-existing stale Telegram chatId must be deactivated on new link
    await db.insert(schema.notificationChannels).values({
      userId: staff.id,
      channelType: 'TELEGRAM',
      destination: '999000111',
      isActive: true,
    });

    const firstLink = await processTelegramWebhookUpdate(
      {
        update_id: 900101,
        message: {
          chat: { id: 888000222, type: 'private' },
          text: `/start ${issued.token}`,
        },
      },
      { database: db, fetchImpl: async () => new Response('{}', { status: 200 }) }
    );
    expect(firstLink).toEqual({
      handled: true,
      action: 'CONNECTED',
      userId: staff.id,
    });

    const activeChannels = await db
      .select({ destination: schema.notificationChannels.destination })
      .from(schema.notificationChannels)
      .where(
        and(
          eq(schema.notificationChannels.userId, staff.id),
          eq(schema.notificationChannels.channelType, 'TELEGRAM'),
          eq(schema.notificationChannels.isActive, true)
        )
      );
    expect(activeChannels.map((c) => c.destination)).toEqual(['888000222']);

    // Replay same token with a different update_id -> rejected
    const replayLink = await processTelegramWebhookUpdate(
      {
        update_id: 900102,
        message: {
          chat: { id: 777000333, type: 'private' },
          text: `/start ${issued.token}`,
        },
      },
      { database: db, fetchImpl: async () => new Response('{}', { status: 200 }) }
    );
    expect(replayLink).toEqual({
      handled: true,
      action: 'INVALID_TOKEN',
      reason: 'REPLAYED',
    });

    // Webhook retry with same update_id & callback_query.id -> ignored
    const modFirst = await processTelegramWebhookUpdate(
      {
        update_id: 900201,
        callback_query: {
          id: 'cb-replay-test-1',
          from: { id: 888000222 },
          data: `mod:APPROVE_RESTORE:${listing.id}`,
        },
      },
      { database: db, fetchImpl: async () => new Response('{}', { status: 200 }) }
    );
    expect(modFirst).toEqual({
      handled: true,
      action: 'MODERATION_APPLIED',
      listingId: listing.id,
      decision: 'APPROVE_RESTORE',
    });

    const modRetry = await processTelegramWebhookUpdate(
      {
        update_id: 900201,
        callback_query: {
          id: 'cb-replay-test-1',
          from: { id: 888000222 },
          data: `mod:REMOVE_VIOLATION:${listing.id}`,
        },
      },
      { database: db, fetchImpl: async () => new Response('{}', { status: 200 }) }
    );
    expect(modRetry).toEqual({ handled: false, action: 'IGNORED' });
  });

  it('CRIT-04: blocks non-.edu.vn users from claiming regular 0d giveaways within the first 15 minutes', async () => {
    const seller = await createMinimalUser({ isEduVerified: true });
    const nonEduBuyer = await createMinimalUser({ isEduVerified: false });
    const now = new Date('2026-12-26T08:00:00.000Z');
    const giveaway = await createMinimalListing({
      sellerId: seller.id,
      categoryId: testCategoryId,
      isGiveaway: true,
      priceVnd: 0,
      createdAt: new Date(now.getTime() - 2 * 60_000),
    });

    const res = await claimFlashGiveawayInDomain(
      db,
      { listingId: giveaway.id, claimerId: nonEduBuyer.id },
      { now }
    );
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.outcome).toBe('NOT_OPEN_YET');
      expect(res.opensAtIso).toBeTruthy();
    }
  });

  it('HIGH-01 & HIGH-02: blocks spoofed cf-connecting-ip without origin secret and blocks SVG/traversal/foreign CDN URLs', () => {
    process.env.TRUST_CLOUDFLARE_PROXY = 'true';
    process.env.CLOUDFLARE_ORIGIN_SECRET = 'cf-origin-super-secret-value';
    resetEnvCacheForTesting();

    const spoofed = resolveClientIp(
      new Headers({
        'cf-ray': '8f1234567890-HAN',
        'cf-connecting-ip': '203.113.152.10',
      })
    );
    expect(spoofed.source).not.toBe('cf-connecting-ip');

    const verified = resolveClientIp(
      new Headers({
        'cf-ray': '8f1234567890-HAN',
        'cf-connecting-ip': '203.113.152.10',
        'x-campass-cf-origin-secret': 'cf-origin-super-secret-value',
      })
    );
    expect(verified.source).toBe('cf-connecting-ip');
    expect(verified.ip).toBe('203.113.152.10');

    expect(isAllowedListingImageUrl('data:image/svg+xml;base64,PHN2Zz4=')).toBe(
      false
    );
    expect(isAllowedListingImageUrl('/images/demo/../secret.webp')).toBe(false);
    expect(isAllowedListingImageUrl('https://evil.example.com/x.webp')).toBe(
      false
    );
    expect(isSafeCdnMediaUrl('https://ik.imagekit.io/campass/a.svg')).toBe(
      false
    );
    expect(isSafeCdnMediaUrl('https://ik.imagekit.io/campass/a.heic')).toBe(
      false
    );

    const safeResolved = resolveVerifiedAssetMediaUrl({
      publicUrl: 'https://evil.example.com/phish.webp',
      storageKey: 'campass/safe-key.webp',
    });
    expect(safeResolved).not.toContain('evil.example.com');
    expect(safeResolved).toContain('campass/safe-key.webp');

    const meta = sanitizeRealtimeMetadata({
      attachments: [
        {
          assetId: 'a1',
          url: 'https://evil.example.com/track.webp',
          storageKey: 'k1',
        },
        {
          assetId: 'a2',
          url: 'https://ik.imagekit.io/campass/real.webp',
          storageKey: 'k2',
        },
      ],
    });
    expect(meta?.attachments).toHaveLength(1);
    expect(meta?.attachments?.[0]?.assetId).toBe('a2');
  });

  it('HIGH-03: enforces seller behavioral quota and external-link stripping on quick bundles and PAUSED_EXPIRED reactivation', async () => {
    const newSeller = await createMinimalUser({
      isEduVerified: false,
      createdAt: new Date(Date.now() - 2 * 3_600_000),
    });

    // Seed 2 upheld reports so tier restricts active listings tightly
    const reporter = await createMinimalUser();
    const reportedListing = await createMinimalListing({
      sellerId: newSeller.id,
      categoryId: testCategoryId,
      status: 'REMOVED',
    });
    await db.insert(schema.reports).values([
      {
        listingId: reportedListing.id,
        reporterId: reporter.id,
        reason: 'SPAM_DUPLICATE',
        detail: 'Quảng cáo ngoài luồng lần 1',
        status: 'RESOLVED_REMOVED',
      },
      {
        listingId: reportedListing.id,
        reporterId: (await createMinimalUser()).id,
        reason: 'SCAM_SUSPECTED',
        detail: 'Quảng cáo ngoài luồng lần 2',
        status: 'RESOLVED_REMOVED',
      },
    ]);

    // First verify link stripping works in bundle creation when seller has < max listings
    const okBundle = await createQuickBundleWithItemsForUser(
      { id: newSeller.id, dateOfBirth: '2003-05-10' },
      {
        title: 'Combo dọn trọ Bách Khoa',
        description: 'Liên hệ https://scam.example.com hoặc www.phish.vn để cọc',
        hanoiDistrict: 'HAI_BA_TRUNG',
        landmarkId: 1,
        moveOutDeadlineIso: new Date(Date.now() + 7 * 86_400_000).toISOString(),
        bundleDiscountNote: 'Xem thêm tại https://evil.example.com',
        items: [
          {
            title: 'Quạt bàn Senko',
            priceVnd: 90_000,
            shortDescription: 'Inbox https://badlink.example.com ngay',
          },
          {
            title: 'Đèn học Rạng Đông',
            priceVnd: 60_000,
            shortDescription: 'Còn mới, hẹn tại cổng trường',
          },
        ],
      },
      db
    );
    expect(okBundle.ok).toBe(true);
    if (okBundle.ok) {
      const [savedBundle] = await db
        .select({
          description: schema.listingBundles.description,
          bundleDiscountNote: schema.listingBundles.bundleDiscountNote,
        })
        .from(schema.listingBundles)
        .where(eq(schema.listingBundles.id, okBundle.data.bundleId))
        .limit(1);
      expect(savedBundle?.description).not.toContain('scam.example.com');
      expect(savedBundle?.bundleDiscountNote).not.toContain('evil.example.com');
    }

    // Fill remaining active listings up to maxActiveListings (10) -> PAUSED_EXPIRED reactivation blocked
    for (let i = 0; i < 8; i += 1) {
      await createMinimalListing({
        sellerId: newSeller.id,
        categoryId: testCategoryId,
        status: 'ACTIVE',
      });
    }

    const pausedListing = await createMinimalListing({
      sellerId: newSeller.id,
      categoryId: testCategoryId,
      status: 'PAUSED_EXPIRED',
    });

    const reactivateRes = await updateListingForUser(
      { id: newSeller.id, dateOfBirth: newSeller.dateOfBirth },
      {
        listingId: pausedListing.id,
        title: pausedListing.title,
        description: pausedListing.description,
        categoryId: testCategoryId,
        isGiveaway: false,
        isNegotiable: true,
        priceVnd: pausedListing.priceVnd,
        condition: 'GOOD',
        hanoiDistrict: 'HAI_BA_TRUNG',
        landmarkId: 1,
        images: [],
      },
      db
    );
    expect(reactivateRes.ok).toBe(false);
    if (!reactivateRes.ok) {
      expect(reactivateRes.code).toBe('RATE_LIMITED');
    }
  });

  it('HIGH-04: fails closed with 422 EXIF_STRIP_FAILED on corrupted JPEG > 64B without deducting AI daily quota', async () => {
    const user = await createMinimalUser();
    vi.mocked(requireUser).mockResolvedValueOnce(toAuthenticatedDalUser(user));

    const fakeCorruptJpeg = new Uint8Array(128);
    fakeCorruptJpeg[0] = 0xff;
    fakeCorruptJpeg[1] = 0xd8;
    fakeCorruptJpeg[2] = 0xff;
    fakeCorruptJpeg[3] = 0xe0;

    const req = new NextRequest(
      'http://localhost:3000/api/listings/analyze-photo',
      {
        method: 'POST',
        headers: {
          'content-type': 'image/jpeg',
          origin: 'http://localhost:3000',
        },
        body: fakeCorruptJpeg,
      }
    );

    const res = await postAnalyzePhoto(req);
    expect(res.status).toBe(422);
    expect(res.headers.get('cache-control')).toContain('private');
    expect(res.headers.get('cache-control')).toContain('no-store');
    const json = (await res.json()) as { code: string };
    expect(json.code).toBe('EXIF_STRIP_FAILED');

    const rlRows = await db
      .select({ count: schema.rateLimits.count })
      .from(schema.rateLimits)
      .where(sql`${schema.rateLimits.key} LIKE ${`ai:daily_behavioral:${user.id}%`}`);
    expect(rlRows).toHaveLength(0);
  });

  it('HIGH-05: separates register/signin rate limits, prevents enumeration, bumps sessionVersion on ban, and supports native password change/reset', async () => {
    const email = `native_rt_${crypto.randomUUID().slice(0, 8)}@example.com`;
    const initialPassword = 'StrongPassword!123';
    const nextPassword = 'EvenStrongerPass!456';
    const finalPassword = 'ResetFinalPass!789';

    const reg = await registerNativeAccountInDatabase(
      { email, password: initialPassword },
      db,
      { setSessionCookie: true }
    );
    expect(reg.ok).toBe(true);
    if (!reg.ok) return;

    await db.insert(schema.users).values({
      id: reg.data.userId,
      username: `nat_${reg.data.userId.slice(0, 8)}`,
      email,
      fullName: 'Native Hardening Test',
      dateOfBirth: '2003-04-12',
      persona: 'UNIVERSITY_STUDENT',
      hanoiDistrict: 'CAU_GIAY',
      primaryLandmarkId: 1,
      role: 'USER',
      sessionVersion: 1,
    });

    // Exhaust register bucket (10 attempts) -> duplicate message stays generic & does not lock out sign-in
    let dupMessage = '';
    for (let i = 0; i < 10; i += 1) {
      const dup = await registerNativeAccountInDatabase(
        { email, password: initialPassword },
        db,
        { setSessionCookie: false }
      );
      expect(dup.ok).toBe(false);
      if (!dup.ok && i === 0) {
        dupMessage = dup.message;
      }
    }
    expect(dupMessage).not.toMatch(/đã tồn tại|already exists/i);

    const signInOk = await signInNativeAccountInDatabase(
      { email, password: initialPassword },
      db,
      { setSessionCookie: true }
    );
    expect(signInOk.ok).toBe(true);

    // Change password bumps sessionVersion
    const changed = await changeNativePasswordInDatabase(
      reg.data.userId,
      { currentPassword: initialPassword, newPassword: nextPassword },
      db,
      { setSessionCookie: false }
    );
    expect(changed.ok).toBe(true);
    if (!changed.ok) return;
    expect(changed.data.nextSessionVersion).toBe(2);

    // Old cookie (sessionVersion=1) is now rejected by requireUser
    await expect(requireUser()).rejects.toSatisfy(
      (err: unknown) => isDalAuthorizationError(err) && err.code === 'UNAUTHENTICATED'
    );

    // Forgot + Confirm reset OTP flow
    const resetReq = await requestPasswordResetForEmail({ email }, db);
    expect(resetReq.ok).toBe(true);
    const otpMail = getRecentConsoleEmailsForInspection()[0];
    expect(otpMail?.extractedOtp).toMatch(/^\d{6}$/);

    const resetDone = await confirmNativePasswordResetInDatabase(
      {
        email,
        otpCode: otpMail!.extractedOtp!,
        newPassword: finalPassword,
      },
      db
    );
    expect(resetDone.ok).toBe(true);
    if (!resetDone.ok) return;
    expect(resetDone.data.nextSessionVersion).toBe(3);

    // Sign in with new password and store cookie
    const signInFinal = await signInNativeAccountInDatabase(
      { email, password: finalPassword },
      db,
      { setSessionCookie: true }
    );
    expect(signInFinal.ok).toBe(true);
    expect(mockCookieMap.has(NATIVE_SESSION_COOKIE_NAME)).toBe(true);

    // Admin bans user -> both users.sessionVersion & authAccounts.sessionVersion increment
    const banRes = await setUserBanStatusAsStaff(
      {
        targetUserId: reg.data.userId,
        isBanned: true,
        reason: 'Vi phạm chính sách bảo mật thử nghiệm',
      },
      {
        database: db,
        overrideIdentity: {
          id: adminUser.id,
          email: adminUser.email,
          source: 'local_demo',
        },
      }
    );
    expect(banRes.ok).toBe(true);

    const [[uRow], [aRow]] = await Promise.all([
      db
        .select({
          isBanned: schema.users.isBanned,
          sessionVersion: schema.users.sessionVersion,
        })
        .from(schema.users)
        .where(eq(schema.users.id, reg.data.userId))
        .limit(1),
      db
        .select({ sessionVersion: schema.authAccounts.sessionVersion })
        .from(schema.authAccounts)
        .where(eq(schema.authAccounts.id, reg.data.userId))
        .limit(1),
    ]);
    expect(uRow?.isBanned).toBe(true);
    expect(uRow?.sessionVersion).toBe(4);
    expect(aRow?.sessionVersion).toBe(4);

    // Old native cookie fails requireUser after ban
    await expect(requireUser()).rejects.toSatisfy(
      (err: unknown) => isDalAuthorizationError(err)
    );
  });

  it('HIGH-06: namespaces CamCoin boost idempotencyKey per user + listing without cross-user collisions', async () => {
    const userA = await createMinimalUser({ camcoinBalance: 100 });
    const userB = await createMinimalUser({ camcoinBalance: 100 });
    const listingA = await createMinimalListing({
      sellerId: userA.id,
      categoryId: testCategoryId,
    });
    const listingB = await createMinimalListing({
      sellerId: userB.id,
      categoryId: testCategoryId,
    });

    const sharedClientKey = 'shared-boost-idem-key-1234';
    expect(
      buildScopedBoostIdempotencyKey(userA.id, listingA.id, sharedClientKey)
    ).not.toBe(
      buildScopedBoostIdempotencyKey(userB.id, listingB.id, sharedClientKey)
    );

    const resA = await boostListingWithCamCoin(
      { userId: userA.id, listingId: listingA.id, idempotencyKey: sharedClientKey },
      db
    );
    const resB = await boostListingWithCamCoin(
      { userId: userB.id, listingId: listingB.id, idempotencyKey: sharedClientKey },
      db
    );
    expect(resA.ok).toBe(true);
    expect(resB.ok).toBe(true);
    if (resA.ok && resB.ok) {
      expect(resA.data.alreadyProcessed).toBe(false);
      expect(resB.data.alreadyProcessed).toBe(false);
      expect(resA.data.balanceAfter).toBe(80);
      expect(resB.data.balanceAfter).toBe(80);
    }
  });

  it('HIGH-07: cancels sibling PENDING_ACCEPT appointments when completing via QR handshake', async () => {
    const seller = await createMinimalUser();
    const buyer1 = await createMinimalUser();
    const buyer2 = await createMinimalUser();
    const listing = await createMinimalListing({
      sellerId: seller.id,
      categoryId: testCategoryId,
      priceVnd: 80_000,
    });

    const baseNow = new Date('2026-12-26T05:00:00.000Z');
    const appt1 = await createAppointmentInDatabase(
      {
        listingId: listing.id,
        buyerId: buyer1.id,
        meetupLandmarkId: 1,
        meetupScheduledAt: new Date(baseNow.getTime() + 4 * 3_600_000),
        agreedReferencePriceVnd: 80_000,
      },
      db,
      baseNow
    );
    const appt2 = await createAppointmentInDatabase(
      {
        listingId: listing.id,
        buyerId: buyer2.id,
        meetupLandmarkId: 1,
        meetupScheduledAt: new Date(baseNow.getTime() + 5 * 3_600_000),
        agreedReferencePriceVnd: 80_000,
      },
      db,
      baseNow
    );
    expect(appt1.ok).toBe(true);
    expect(appt2.ok).toBe(true);
    if (!appt1.ok || !appt2.ok) return;

    const accepted = await transitionAppointmentState({
      actorUserId: seller.id,
      appointmentId: appt1.data.appointmentId,
      transition: 'ACCEPT_RESERVE',
      database: db,
      now: baseNow,
    });
    expect(accepted.ok).toBe(true);

    // Re-insert a sibling PENDING_ACCEPT to simulate concurrent pre-acceptance proposal
    const siblingId = crypto.randomUUID();
    await db.insert(schema.meetupAppointments).values({
      id: siblingId,
      appointmentCode: `CP-${siblingId.slice(0, 6).toUpperCase()}`,
      listingId: listing.id,
      buyerId: buyer2.id,
      sellerId: seller.id,
      meetupLandmarkId: 1,
      meetupScheduledAt: new Date(baseNow.getTime() + 6 * 3_600_000),
      agreedReferencePriceVnd: 80_000,
      idempotencyKey: `sibling-${siblingId}`,
      status: 'PENDING_ACCEPT',
    });

    const handoverNow = new Date(baseNow.getTime() + 3.5 * 3_600_000);
    const handshake = generateDynamicHandshakePayload({
      appointmentId: appt1.data.appointmentId,
      buyerId: buyer1.id,
      now: handoverNow,
    });

    const done = await completeAppointmentWithHandshakeForSeller({
      actorUserId: seller.id,
      appointmentId: appt1.data.appointmentId,
      handshakeInput: handshake.token,
      database: db,
      now: handoverNow,
    });
    expect(done.ok).toBe(true);

    const [siblingAfter] = await db
      .select({ status: schema.meetupAppointments.status })
      .from(schema.meetupAppointments)
      .where(eq(schema.meetupAppointments.id, siblingId))
      .limit(1);
    expect(siblingAfter?.status).toBe('CANCELLED_EARLY');
  });

  it('HIGH-08: filters hidden, removed, and banned-seller items out of saved listings', async () => {
    const viewer = await createMinimalUser();
    const okSeller = await createMinimalUser({ isBanned: false });
    const bannedSeller = await createMinimalUser({ isBanned: true });

    const visibleItem = await createMinimalListing({
      sellerId: okSeller.id,
      categoryId: testCategoryId,
      status: 'ACTIVE',
    });
    const hiddenItem = await createMinimalListing({
      sellerId: okSeller.id,
      categoryId: testCategoryId,
      status: 'HIDDEN_REPORTED',
    });
    const bannedSellerItem = await createMinimalListing({
      sellerId: bannedSeller.id,
      categoryId: testCategoryId,
      status: 'ACTIVE',
    });

    await db.insert(schema.favorites).values([
      { userId: viewer.id, listingId: visibleItem.id },
      { userId: viewer.id, listingId: hiddenItem.id },
      { userId: viewer.id, listingId: bannedSellerItem.id },
    ]);

    const cards = await listSavedListingCardsForUser(viewer.id, db);
    const ids = cards.map((c) => c.id);
    expect(ids).toContain(visibleItem.id);
    expect(ids).not.toContain(hiddenItem.id);
    expect(ids).not.toContain(bannedSellerItem.id);
  });

  it('HIGH-09, HIGH-10, MED-03, MED-04 & MED-05: blocks cross-site mutating API calls, redirects banned users, and hardens headers/health/PII flags', async () => {
    // HIGH-09: CSRF Origin / Sec-Fetch-Site rejections
    const makeCrossSiteReq = (url: string) =>
      new NextRequest(url, {
        method: 'POST',
        headers: {
          origin: 'https://evil.example.com',
          'sec-fetch-site': 'cross-site',
        },
      });

    for (const resp of [
      await postMediaUpload(
        makeCrossSiteReq('http://localhost:3000/api/media/upload')
      ),
      await postAnalyzePhoto(
        makeCrossSiteReq('http://localhost:3000/api/listings/analyze-photo')
      ),
      await postListingView(
        makeCrossSiteReq(
          `http://localhost:3000/api/listings/${crypto.randomUUID()}/view`
        ),
        { params: Promise.resolve({ listingId: crypto.randomUUID() }) }
      ),
    ]) {
      expect(resp.status).toBe(403);
      expect(resp.headers.get('cache-control')).toContain('private');
      expect(resp.headers.get('cache-control')).toContain('no-store');
    }

    // HIGH-10: Page guards redirect banned users to /login?error=account_suspended
    const bannedUser = await createMinimalUser({ isBanned: true });
    const { DalAuthorizationError } = await import('@/lib/dal/auth');
    vi.mocked(requireUser).mockRejectedValueOnce(
      new DalAuthorizationError('BANNED', 403, 'Tài khoản bị khóa')
    );
    await expect(requireAccountPageUser('/dashboard/saved')).rejects.toMatchObject({
      url: '/login?error=account_suspended',
    });

    const { encodeSignedLocalSession, LOCAL_DEMO_COOKIE_NAME } = await import(
      '@/lib/auth/local-session'
    );
    process.env.ALLOW_LOCAL_DEMO_AUTH = 'true';
    setNodeEnv('development');
    resetEnvCacheForTesting();
    mockCookieMap.set(
      LOCAL_DEMO_COOKIE_NAME,
      encodeSignedLocalSession({
        userId: bannedUser.id,
        email: bannedUser.email,
        issuedAt: Date.now(),
      })
    );
    await expect(requireOnboardingPageIdentity()).rejects.toMatchObject({
      url: '/login?error=account_suspended',
    });

    // MED-04: HSTS omitted on non-production
    const devHeaders = buildSecurityHeaders({ isProduction: false });
    expect(
      devHeaders.find((h) => h.key === 'Strict-Transport-Security')
    ).toBeUndefined();

    // HIGH-09 + MED-03 + MED-05 under production env
    const prodEnvBackup: Record<string, string | undefined> = {
      ENCRYPTION_KEY_V1_HEX: process.env.ENCRYPTION_KEY_V1_HEX,
      HMAC_SECRET_HEX: process.env.HMAC_SECRET_HEX,
      DATABASE_URL: process.env.DATABASE_URL,
      DIRECT_URL: process.env.DIRECT_URL,
      NEXT_PUBLIC_APP_URL: process.env.NEXT_PUBLIC_APP_URL,
      NEXT_PUBLIC_SUPPORT_EMAIL: process.env.NEXT_PUBLIC_SUPPORT_EMAIL,
      NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
      NEXT_PUBLIC_SUPABASE_ANON_KEY: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
      NEXT_PUBLIC_IMAGEKIT_URL_ENDPOINT:
        process.env.NEXT_PUBLIC_IMAGEKIT_URL_ENDPOINT,
      IMAGEKIT_PRIVATE_KEY: process.env.IMAGEKIT_PRIVATE_KEY,
      EMAIL_MODE: process.env.EMAIL_MODE,
      BREVO_API_KEY: process.env.BREVO_API_KEY,
      BREVO_SENDER_EMAIL: process.env.BREVO_SENDER_EMAIL,
      BREVO_SENDER_NAME: process.env.BREVO_SENDER_NAME,
      NEXT_PUBLIC_TURNSTILE_SITE_KEY:
        process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY,
      TURNSTILE_SECRET_KEY: process.env.TURNSTILE_SECRET_KEY,
      CRON_SECRET: process.env.CRON_SECRET,
      NEXT_PUBLIC_SENTRY_DSN: process.env.NEXT_PUBLIC_SENTRY_DSN,
    };
    try {
      setNodeEnv('production');
      process.env.NEXT_PUBLIC_APP_URL = 'https://campass.vn';
      process.env.NEXT_PUBLIC_SUPPORT_EMAIL = 'support@campass.vn';
      process.env.ENCRYPTION_KEY_V1_HEX = 'a'.repeat(64);
      process.env.HMAC_SECRET_HEX = 'b'.repeat(64);
      process.env.DATABASE_URL = 'postgresql://postgres:pw@127.0.0.1:5432/campass';
      process.env.DIRECT_URL = 'postgresql://postgres:pw@127.0.0.1:5432/campass';
      process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://ref.supabase.co';
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.valid';
      process.env.NEXT_PUBLIC_IMAGEKIT_URL_ENDPOINT = 'https://ik.imagekit.io/campass';
      process.env.IMAGEKIT_PRIVATE_KEY = 'private_live_123';
      process.env.EMAIL_MODE = 'brevo_live';
      process.env.BREVO_API_KEY = 'xkeysib-test-live-key';
      process.env.BREVO_SENDER_EMAIL = 'noreply@campass.vn';
      process.env.BREVO_SENDER_NAME = 'CamPass Ha Noi';
      process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY = '0x4AAAAAA_valid_site_key';
      process.env.TURNSTILE_SECRET_KEY = '0x4AAAAAA_valid_secret_key';
      process.env.CRON_SECRET = 'cron-prod-secret-at-least-16-chars';
      process.env.HEALTHCHECK_SECRET = 'prod-health-secret-123456';
      process.env.NEXT_PUBLIC_SENTRY_DSN = 'https://public@o123.ingest.sentry.io/456';
      delete process.env.ALLOW_LEGACY_UNBOUND_PII_V1;
      resetEnvCacheForTesting();

      expect(isTrustedCamPassOrigin('http://localhost:3000')).toBe(false);
      expect(isLegacyUnboundPiiV1Allowed()).toBe(false);

      const deepUnauthResp = await getHealth(
        new NextRequest('https://campass.vn/api/health?deep=1')
      );
      expect(deepUnauthResp.status).toBe(200);
      const deepPayload = (await deepUnauthResp.json()) as Record<string, unknown>;
      expect(deepPayload).not.toHaveProperty('database');
      expect(deepPayload).not.toHaveProperty('edge');
    } finally {
      for (const [k, v] of Object.entries(prodEnvBackup)) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
      resetEnvCacheForTesting();
    }
  });
});
