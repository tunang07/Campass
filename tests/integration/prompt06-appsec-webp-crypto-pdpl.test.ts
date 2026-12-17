import crypto from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import { unaccent } from '@electric-sql/pglite/contrib/unaccent';
import { and, eq, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import { NextRequest } from 'next/server';
import { afterEach, describe, expect, it } from 'vitest';
import { GET as getHealth } from '@/app/api/health/route';
import { GET as getBundlePoster4x5 } from '@/app/api/og/bundle-poster/[slug]/route';
import { extractQueryRows, type AppDatabase } from '@/db';
import { applyMigrationsToPglite } from '@/db/migrate-runner';
import * as schema from '@/db/schema';
import { DEMO_USERS, seedDatabase } from '@/db/seed';
import { buildLocalSessionCookieOptions } from '@/lib/auth/local-session';
import {
  buildAppointmentHandoverPinAad,
  buildUserBankAccountAad,
  buildUserPhoneAad,
  decryptSensitiveText,
  encryptSensitiveText,
  rotateEncryptedPayload,
} from '@/lib/crypto';
import {
  DOMAIN_TOPOLOGY,
  PUBLIC_SUPPORT_EMAIL,
  resolvePublicSupportEmail,
} from '@/lib/domain';
import { resetEnvCacheForTesting } from '@/lib/env';
import {
  analyzeListingPhotoForUser,
  sanitizePhotoAnalysisOutput,
} from '@/lib/media/analyze-photo';
import { clearRateLimitMemoryShield } from '@/lib/rate-limit';
import { scrubPiiText } from '@/lib/sentry';
import { snapRoomPhotoToBundleItemsForUser } from '@/modules/ai';
import {
  completeOnboardingForUser,
  eraseAccountPiiInDatabase,
} from '@/modules/identity';
import {
  MAX_WEBP_DIMENSION_PX,
  MAX_WEBP_TOTAL_PIXELS,
  sanitizeWebpRiffBuffer,
  WebpSanitizerError,
} from '@/modules/media';
import { OUTBOX_TOPICS } from '@/modules/outbox';
import {
  getMyPayoutBankSummaryForUser,
  updatePayoutBankForUser,
} from '@/modules/payments';
import {
  ALL_PROTECTED_PUBLIC_TABLES,
  buildPostgrestSecurityProbes,
} from '../../scripts/verify-supabase-postgrest-pentest';

const TEST_KEY_V1 =
  '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
const TEST_KEY_V2 =
  'fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210';

function buildRiffWebpContainer(
  chunks: Array<{ fourCC: string; payload: Uint8Array }>
): Uint8Array {
  let totalLength = 12;
  for (const chunk of chunks) {
    totalLength += 8 + chunk.payload.byteLength + (chunk.payload.byteLength & 1);
  }

  const out = new Uint8Array(totalLength);
  const view = new DataView(out.buffer, out.byteOffset, out.byteLength);
  out.set(Buffer.from('RIFF', 'ascii'), 0);
  view.setUint32(4, totalLength - 8, true);
  out.set(Buffer.from('WEBP', 'ascii'), 8);

  let offset = 12;
  for (const chunk of chunks) {
    out.set(Buffer.from(chunk.fourCC, 'ascii'), offset);
    view.setUint32(offset + 4, chunk.payload.byteLength, true);
    out.set(chunk.payload, offset + 8);
    const pad = chunk.payload.byteLength & 1;
    if (pad === 1) {
      out[offset + 8 + chunk.payload.byteLength] = 0x00;
    }
    offset += 8 + chunk.payload.byteLength + pad;
  }

  return out;
}

function buildVp8xChunkPayload(params: {
  flags: number;
  width: number;
  height: number;
}): Uint8Array {
  const payload = new Uint8Array(10);
  payload[0] = params.flags & 0xff;
  const wMinus1 = params.width - 1;
  const hMinus1 = params.height - 1;
  payload[4] = wMinus1 & 0xff;
  payload[5] = (wMinus1 >> 8) & 0xff;
  payload[6] = (wMinus1 >> 16) & 0xff;
  payload[7] = hMinus1 & 0xff;
  payload[8] = (hMinus1 >> 8) & 0xff;
  payload[9] = (hMinus1 >> 16) & 0xff;
  return payload;
}

function buildVp8LosslessPayload(width: number, height: number): Uint8Array {
  const payload = new Uint8Array(6);
  const view = new DataView(payload.buffer);
  payload[0] = 0x2f;
  const packedBits = (((width - 1) & 0x3fff) | (((height - 1) & 0x3fff) << 14)) >>> 0;
  view.setUint32(1, packedBits, true);
  payload[5] = 0x00;
  return payload;
}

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

describe('Prompt 06 Integration — WebP Bomb Defense, Crypto v2 + AAD, Anti-Resurrection, Health/Sentry Hygiene & PDPL 2025 26-Table RLS/Erasure', () => {
  afterEach(() => {
    clearRateLimitMemoryShield();
    resetEnvCacheForTesting();
  });

  it('Test 1: blocks WebP decompression bombs & animated ANIM/ANMF chunks, strips EXIF/XMP/ICCP cleanly, rate-limits OG routes, and sends Gemini key via x-goog-api-key header', async () => {
    expect(MAX_WEBP_DIMENSION_PX).toBe(2560);
    expect(MAX_WEBP_TOTAL_PIXELS).toBe(6_553_600);

    // 1a. Tiny 30-byte WebP declaring 8000 x 8000 (64 MP > 6.55 MP) in VP8L + VP8X -> HARD REJECT
    const bombVp8lWebp = buildRiffWebpContainer([
      {
        fourCC: 'VP8X',
        payload: buildVp8xChunkPayload({ flags: 0x00, width: 8000, height: 8000 }),
      },
      {
        fourCC: 'VP8L',
        payload: buildVp8LosslessPayload(8000, 8000),
      },
    ]);
    expect(bombVp8lWebp.byteLength).toBeLessThan(64);
    expect(() => sanitizeWebpRiffBuffer(bombVp8lWebp)).toThrowError(
      WebpSanitizerError
    );

    // Forged small VP8X (100x100) masking an 8000x8000 VP8L bomb -> HARD REJECT
    const mismatchedBombWebp = buildRiffWebpContainer([
      {
        fourCC: 'VP8X',
        payload: buildVp8xChunkPayload({ flags: 0x00, width: 100, height: 100 }),
      },
      {
        fourCC: 'VP8L',
        payload: buildVp8LosslessPayload(8000, 8000),
      },
    ]);
    expect(() => sanitizeWebpRiffBuffer(mismatchedBombWebp)).toThrowError(
      WebpSanitizerError
    );

    // 1b. Animated WebP containing ANIM / ANMF or VP8X animation flag (0x02) -> HARD REJECT
    const animatedChunkWebp = buildRiffWebpContainer([
      {
        fourCC: 'VP8X',
        payload: buildVp8xChunkPayload({ flags: 0x00, width: 64, height: 64 }),
      },
      {
        fourCC: 'ANIM',
        payload: new Uint8Array([0xff, 0xff, 0xff, 0xff, 0x00, 0x00]),
      },
      {
        fourCC: 'ANMF',
        payload: new Uint8Array(16),
      },
      {
        fourCC: 'VP8L',
        payload: buildVp8LosslessPayload(64, 64),
      },
    ]);
    expect(() => sanitizeWebpRiffBuffer(animatedChunkWebp)).toThrowError(
      WebpSanitizerError
    );

    const animatedFlagOnlyWebp = buildRiffWebpContainer([
      {
        fourCC: 'VP8X',
        payload: buildVp8xChunkPayload({ flags: 0x02, width: 64, height: 64 }),
      },
      {
        fourCC: 'VP8L',
        payload: buildVp8LosslessPayload(64, 64),
      },
    ]);
    expect(() => sanitizeWebpRiffBuffer(animatedFlagOnlyWebp)).toThrowError(
      WebpSanitizerError
    );

    // 1c. Valid static WebP (1280x960) with EXIF, XMP, ICCP & unknown chunk + VP8X metadata flags (0x20 | 0x08 | 0x04)
    const dirtyStaticWebp = buildRiffWebpContainer([
      {
        fourCC: 'VP8X',
        payload: buildVp8xChunkPayload({
          flags: 0x10 | 0x20 | 0x08 | 0x04, // Alpha (0x10) + ICC (0x20) + EXIF (0x08) + XMP (0x04)
          width: 1280,
          height: 960,
        }),
      },
      {
        fourCC: 'ICCP',
        payload: new TextEncoder().encode('FAKE_ICC_PROFILE_DATA'),
      },
      {
        fourCC: 'ALPH',
        payload: new Uint8Array([0x00, 0xff]),
      },
      {
        fourCC: 'VP8L',
        payload: buildVp8LosslessPayload(1280, 960),
      },
      {
        fourCC: 'EXIF',
        payload: new TextEncoder().encode('Exif\0\0GPS:21.0045,105.8431_KTX_B7'),
      },
      {
        fourCC: 'XMP ',
        payload: new TextEncoder().encode('<x:xmpmeta>GPS:21.0045,105.8431</x:xmpmeta>'),
      },
      {
        fourCC: 'JUNK',
        payload: new TextEncoder().encode('UNKNOWN_CHUNK'),
      },
    ]);

    const cleanResult = sanitizeWebpRiffBuffer(dirtyStaticWebp);
    expect(cleanResult.hadMetadata).toBe(true);
    expect(cleanResult.width).toBe(1280);
    expect(cleanResult.height).toBe(960);

    const cleanBuf = Buffer.from(cleanResult.sanitized);
    expect(cleanBuf.includes(Buffer.from('EXIF', 'ascii'))).toBe(false);
    expect(cleanBuf.includes(Buffer.from('XMP ', 'ascii'))).toBe(false);
    expect(cleanBuf.includes(Buffer.from('ICCP', 'ascii'))).toBe(false);
    expect(cleanBuf.includes(Buffer.from('JUNK', 'ascii'))).toBe(false);
    expect(cleanBuf.includes(Buffer.from('21.0045', 'utf8'))).toBe(false);

    const outView = new DataView(
      cleanResult.sanitized.buffer,
      cleanResult.sanitized.byteOffset,
      cleanResult.sanitized.byteLength
    );
    expect(outView.getUint32(4, true)).toBe(cleanResult.sanitized.byteLength - 8);
    // VP8X flags at byte offset 20: ICC (0x20), EXIF (0x08), XMP (0x04) cleared; Alpha (0x10) preserved
    const cleanVp8xFlags = cleanResult.sanitized[20]!;
    expect(cleanVp8xFlags & (0x20 | 0x08 | 0x04)).toBe(0);
    expect(cleanVp8xFlags & 0x10).toBe(0x10);

    // 1d. Gemini Vision calls must pass API key in x-goog-api-key header (NEVER ?key=...) & scrub AI PII
    const { pglite, testDb } = await createSeededPglite();
    try {
      const capturedCalls: Array<{ url: string; apiKeyHeader: string | null }> = [];
      const mockGeminiFetch: typeof fetch = async (input, init) => {
        const url = typeof input === 'string' ? input : input.toString();
        const headers = new Headers(init?.headers);
        capturedCalls.push({
          url,
          apiKeyHeader: headers.get('x-goog-api-key'),
        });
        return new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  parts: [
                    {
                      text: JSON.stringify({
                        title: 'Bàn học gỗ sồi liên hệ 0987654321',
                        categorySlug: 'noi-that-phong-tro',
                        condition: 'LIKE_NEW',
                        suggestedPriceVnd: 150000,
                        description:
                          'Còn mới 95% xem tại https://spam.vn STK 19036812345678',
                        items: [],
                      }),
                    },
                  ],
                },
              },
            ],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      };

      const analyzeRes = await analyzeListingPhotoForUser({
        userId: DEMO_USERS.minhHust.id,
        imageBytes: cleanResult.sanitized,
        declaredMime: 'image/webp',
        database: testDb,
        apiKeyOverride: 'AIzaSyUnitTestGeminiHeaderKey123456',
        fetchImpl: mockGeminiFetch,
      });
      expect(analyzeRes.ok).toBe(true);
      if (analyzeRes.ok && analyzeRes.suggestion) {
        expect(analyzeRes.suggestion.title).not.toContain('0987654321');
        expect(analyzeRes.suggestion.description).not.toContain('https://spam.vn');
        expect(analyzeRes.suggestion.description).not.toContain('19036812345678');
      }

      await snapRoomPhotoToBundleItemsForUser({
        actorUserId: DEMO_USERS.minhHust.id,
        input: {
          imageBase64Webp: Buffer.from(cleanResult.sanitized).toString('base64'),
        },
        database: testDb,
        apiKeyOverride: 'AIzaSyUnitTestGeminiHeaderKey123456',
        fetchImpl: mockGeminiFetch,
      });

      expect(capturedCalls).toHaveLength(2);
      for (const call of capturedCalls) {
        expect(call.url).not.toContain('key=');
        expect(call.url).not.toContain('AIzaSyUnitTestGeminiHeaderKey123456');
        expect(call.apiKeyHeader).toBe('AIzaSyUnitTestGeminiHeaderKey123456');
      }

      const scrubbedDirect = sanitizePhotoAnalysisOutput({
        title: 'Giáo trình Giải tích 0912345678',
        categorySlug: 'giao-trinh-dai-hoc',
        condition: 'GOOD',
        description: 'Chuyển khoản STK 0011001234567 tại https://scam.example.com',
      });
      expect(scrubbedDirect?.title).toBe('Giáo trình Giải tích');
      expect(scrubbedDirect?.description).not.toContain('0011001234567');
      expect(scrubbedDirect?.description).not.toContain('scam.example.com');

      // OG Route Rate-Limit: exceeding 45 req/min/IP on /api/og/bundle-poster/[slug] returns 429 + Retry-After
      let hit429 = false;
      for (let i = 1; i <= 46; i += 1) {
        const ogResp = await getBundlePoster4x5(
          new NextRequest('http://localhost:3000/api/og/bundle-poster/non-existent-slug', {
            headers: {
              'x-vercel-forwarded-for': '203.113.188.77',
            },
          }),
          { params: Promise.resolve({ slug: 'non-existent-slug' }) }
        );
        if (ogResp.status === 429) {
          hit429 = true;
          expect(Number(ogResp.headers.get('retry-after'))).toBeGreaterThanOrEqual(1);
          break;
        }
      }
      expect(hit429).toBe(true);
    } finally {
      await pglite.close();
    }
  });

  it('Test 2: enforces AES-256-GCM context-bound AAD anti-column-swap, supports legacy v1 unbound reads, and rotates to v2 bound to AAD', () => {
    const phoneAad = buildUserPhoneAad('u1');
    const bankAad = buildUserBankAccountAad('u1');
    const pinAad = buildAppointmentHandoverPinAad('appt-1');

    expect(phoneAad).toBe('campass:users:u1:phone');
    expect(bankAad).toBe('campass:users:u1:bank_account');
    expect(pinAad).toBe('campass:appointments:appt-1:handover_pin');

    // 2a. Encrypt phone bound to campass:users:u1:phone -> decrypts ONLY under exact AAD
    const boundPhoneCipher = encryptSensitiveText('0987654321', {
      aad: phoneAad,
      keys: { v1Hex: TEST_KEY_V1 },
    });
    expect(boundPhoneCipher.startsWith('v1:')).toBe(true);

    expect(
      decryptSensitiveText(boundPhoneCipher, {
        aad: phoneAad,
        keys: { v1Hex: TEST_KEY_V1 },
      })
    ).toBe('0987654321');

    // Attacker copies phone_encrypted into bank_account_encrypted or omits AAD -> 100% GCM auth failure!
    expect(() =>
      decryptSensitiveText(boundPhoneCipher, {
        aad: bankAad,
        allowLegacyUnboundV1: true,
        keys: { v1Hex: TEST_KEY_V1 },
      })
    ).toThrow();

    expect(() =>
      decryptSensitiveText(boundPhoneCipher, {
        keys: { v1Hex: TEST_KEY_V1 },
      })
    ).toThrow();

    // 2b. Legacy v1 ciphertext without AAD remains readable when allowLegacyUnboundV1: true, then rotates to v2 with AAD
    const legacyUnboundV1 = encryptSensitiveText('0912345678', {
      preferredVersion: 'v1',
      keys: { v1Hex: TEST_KEY_V1 },
    });

    expect(
      decryptSensitiveText(legacyUnboundV1, {
        aad: phoneAad,
        allowLegacyUnboundV1: true,
        keys: { v1Hex: TEST_KEY_V1, v2Hex: TEST_KEY_V2 },
      })
    ).toBe('0912345678');

    // Without allowLegacyUnboundV1, strict AAD check rejects unbound ciphertext
    expect(() =>
      decryptSensitiveText(legacyUnboundV1, {
        aad: phoneAad,
        allowLegacyUnboundV1: false,
        keys: { v1Hex: TEST_KEY_V1, v2Hex: TEST_KEY_V2 },
      })
    ).toThrow();

    // Rotate legacy v1 -> v2 bound to phoneAad; also new writes auto-select v2 when ENCRYPTION_KEY_V2_HEX is configured
    const rotatedV2 = rotateEncryptedPayload(legacyUnboundV1, {
      aad: phoneAad,
      allowLegacyUnboundV1: true,
      keys: { v1Hex: TEST_KEY_V1, v2Hex: TEST_KEY_V2 },
    });
    expect(rotatedV2.startsWith('v2:')).toBe(true);

    const freshV2 = encryptSensitiveText('19036899887766', {
      aad: bankAad,
      keys: { v1Hex: TEST_KEY_V1, v2Hex: TEST_KEY_V2 },
    });
    expect(freshV2.startsWith('v2:')).toBe(true);

    expect(
      decryptSensitiveText(rotatedV2, {
        aad: phoneAad,
        keys: { v1Hex: TEST_KEY_V1, v2Hex: TEST_KEY_V2 },
      })
    ).toBe('0912345678');

    // v2 NEVER falls back to unbound even if allowLegacyUnboundV1: true is passed
    expect(() =>
      decryptSensitiveText(rotatedV2, {
        aad: bankAad,
        allowLegacyUnboundV1: true,
        keys: { v1Hex: TEST_KEY_V1, v2Hex: TEST_KEY_V2 },
      })
    ).toThrow();

    expect(() =>
      decryptSensitiveText(rotatedV2, {
        keys: { v1Hex: TEST_KEY_V1, v2Hex: TEST_KEY_V2 },
      })
    ).toThrow();
  });

  it('Test 3: executes PDPL 2025 complete 26-table account erasure (unlocking counterparty 0đ item, scrubbing chat/channels/media) and blocks onboarding resurrection', async () => {
    const { pglite, testDb } = await createSeededPglite();
    try {
      const targetUserId = crypto.randomUUID();
      const counterpartyId = DEMO_USERS.minhHust.id;
      const now = new Date('2026-12-16T10:00:00.000Z');

      const onboardRes = await completeOnboardingForUser(
        { id: targetUserId, email: 'pdpl.student@hust.edu.vn' },
        {
          username: 'sv_pdpl_2025',
          fullName: 'Nguyễn Minh Quân',
          dateOfBirth: '2003-08-20',
          persona: 'UNIVERSITY_STUDENT',
          hanoiDistrict: 'HAI_BA_TRUNG',
          primaryLandmarkId: 1,
          rawPhone: '0978112233',
          acceptTerms: true,
        },
        testDb,
        now
      );
      expect(onboardRes.ok).toBe(true);

      const bankRes = await updatePayoutBankForUser(
        targetUserId,
        {
          bankBin: '970422',
          accountNumber: '088899977766',
          accountHolderName: 'NGUYEN MINH QUAN',
        },
        testDb
      );
      expect(bankRes.ok).toBe(true);
      const bankBefore = await getMyPayoutBankSummaryForUser(targetUserId, testDb);
      expect(bankBefore.hasBankConfigured).toBe(true);

      // 1. Notification channels (Telegram chat_id + Web Push keys_jsonb) & edu_otps
      await testDb.insert(schema.notificationChannels).values([
        {
          userId: targetUserId,
          channelType: 'TELEGRAM',
          destination: '998877665',
          isActive: true,
        },
        {
          userId: targetUserId,
          channelType: 'WEB_PUSH',
          destination: 'https://fcm.googleapis.com/fcm/send/sub-123',
          keysJsonb: { p256dh: 'secret_p256dh', auth: 'secret_auth' },
          isActive: true,
        },
      ]);

      await testDb.insert(schema.eduOtps).values({
        userId: targetUserId,
        eduEmail: 'quan.nm@sis.hust.edu.vn',
        otpHash: 'a'.repeat(64),
        expiresAt: new Date(now.getTime() + 600_000),
      });

      // 2. Counterparty 0đ giveaway listing currently RESERVED by targetUserId via giveaway_claims
      const [counterpartyGiveaway] = await testDb
        .insert(schema.listings)
        .values({
          sellerId: counterpartyId,
          categoryId: 1,
          title: 'Tặng 0đ Giáo trình Đại số tuyến tính Bách Khoa',
          searchText: 'tang 0d giao trinh dai so tuyen tinh bach khoa',
          slug: `tang-0d-dai-so-${crypto.randomBytes(3).toString('hex')}`,
          description: 'Tặng lại cho khóa dưới.',
          priceVnd: 0,
          isGiveaway: true,
          isNegotiable: false,
          hanoiDistrict: 'HAI_BA_TRUNG',
          landmarkId: 1,
          status: 'RESERVED',
          favoritesCount: 1,
        })
        .returning();

      await testDb.insert(schema.giveawayClaims).values({
        listingId: counterpartyGiveaway!.id,
        claimerId: targetUserId,
        status: 'HOLDING',
        expiresAt: new Date(now.getTime() + 15 * 60 * 1000),
      });

      // 3. Favorites & Listing Wishlists
      await testDb.insert(schema.favorites).values({
        userId: targetUserId,
        listingId: counterpartyGiveaway!.id,
      });

      await testDb.insert(schema.listingWishlists).values({
        userId: targetUserId,
        keyword: 'giao trinh giai tich',
        district: 'HAI_BA_TRUNG',
      });

      // 4. Wanted request (with personal contact note) & Price offer on another active listing
      const [wantedRow] = await testDb
        .insert(schema.wantedRequests)
        .values({
          buyerId: targetUserId,
          title: 'Cần tìm bàn học gấp gọn gần KTX Bách Khoa',
          normalizedQuery: 'can tim ban hoc gap gon',
          categorySlug: 'noi-that-phong-tro',
          hanoiDistrict: 'HAI_BA_TRUNG',
          landmarkId: 1,
          maxBudgetVnd: 150_000,
          note: 'Gọi mình số 0978112233 phòng 304 ngõ Trại Cá nhé',
          status: 'OPEN',
          expiresAt: new Date(now.getTime() + 7 * 86_400_000),
        })
        .returning();

      const [paidCounterpartyListing] = await testDb
        .insert(schema.listings)
        .values({
          sellerId: counterpartyId,
          categoryId: 1,
          title: 'Quạt cây Senko 3 tốc độ chạy êm',
          searchText: 'quat cay senko 3 toc do',
          slug: `quat-senko-p06-${crypto.randomBytes(3).toString('hex')}`,
          description: 'Quạt còn rất mát.',
          priceVnd: 200_000,
          hanoiDistrict: 'HAI_BA_TRUNG',
          landmarkId: 1,
          status: 'ACTIVE',
        })
        .returning();

      const [offerRow] = await testDb
        .insert(schema.priceOffers)
        .values({
          listingId: paidCounterpartyListing!.id,
          buyerId: targetUserId,
          sellerId: counterpartyId,
          listPriceVnd: 200_000,
          discountPercent: 10,
          offeredPriceVnd: 180_000,
          status: 'PENDING',
        })
        .returning();

      // 5. Own listing + bundle + ATTACHED media_asset + chat message containing raw phone/address
      const assetId = crypto.randomUUID();
      await testDb.insert(schema.mediaAssets).values({
        id: assetId,
        ownerId: targetUserId,
        provider: 'oci_s3',
        storageKey: `users/${targetUserId}/${assetId}.webp`,
        publicUrl: `https://cdn.doantunanghy.dpdns.org/users/${targetUserId}/${assetId}.webp`,
        byteSize: 2048,
        mimeType: 'image/webp',
        width: 800,
        height: 600,
        exifStripped: true,
        status: 'ATTACHED',
        attachedEntityType: 'LISTING',
      });

      const [ownBundle] = await testDb
        .insert(schema.listingBundles)
        .values({
          sellerId: targetUserId,
          title: 'Combo ra trường Bách Khoa',
          slug: `combo-p06-${crypto.randomBytes(3).toString('hex')}`,
          description: 'Dọn phòng trọ.',
          hanoiDistrict: 'HAI_BA_TRUNG',
          landmarkId: 1,
          moveOutDeadline: new Date(now.getTime() + 5 * 86_400_000),
          status: 'ACTIVE',
        })
        .returning();

      const [ownListing] = await testDb
        .insert(schema.listings)
        .values({
          sellerId: targetUserId,
          bundleId: ownBundle!.id,
          categoryId: 1,
          title: 'Đèn bàn học chống cận Rạng Đông',
          searchText: 'den ban hoc chong can rang dong',
          slug: `den-ban-p06-${crypto.randomBytes(3).toString('hex')}`,
          description: 'Đèn còn sáng tốt.',
          priceVnd: 80_000,
          hanoiDistrict: 'HAI_BA_TRUNG',
          landmarkId: 1,
          status: 'ACTIVE',
        })
        .returning();

      await testDb.insert(schema.wantedPitches).values({
        wantedRequestId: wantedRow!.id,
        sellerId: counterpartyId,
        listingId: paidCounterpartyListing!.id,
        message: 'Mình có món này nhé',
        status: 'SENT',
      });

      const [conv] = await testDb
        .insert(schema.conversations)
        .values({
          listingId: paidCounterpartyListing!.id,
          buyerId: targetUserId,
          sellerId: counterpartyId,
          lastMessagePreview: 'Số mình 0978112233 phòng 304 Trại Cá',
          lastMessageSenderId: targetUserId,
        })
        .returning();

      const [sentMsg] = await testDb
        .insert(schema.messages)
        .values({
          conversationId: conv!.id,
          senderId: targetUserId,
          messageType: 'TEXT',
          content: 'Số mình 0978112233 phòng 304 ngõ Trại Cá nhé!',
        })
        .returning();

      // Execute full 26-table PDPL 2025 account erasure
      const eraseResult = await eraseAccountPiiInDatabase(targetUserId, testDb);
      expect(eraseResult.deletedImageCount).toBe(1);

      // Verify physical DELETEs on notification_channels, edu_otps, favorites, listing_wishlists
      const [remChannels, remOtps, remFavs, remWishlists, remPitches] =
        await Promise.all([
          testDb
            .select()
            .from(schema.notificationChannels)
            .where(eq(schema.notificationChannels.userId, targetUserId)),
          testDb
            .select()
            .from(schema.eduOtps)
            .where(eq(schema.eduOtps.userId, targetUserId)),
          testDb
            .select()
            .from(schema.favorites)
            .where(eq(schema.favorites.userId, targetUserId)),
          testDb
            .select()
            .from(schema.listingWishlists)
            .where(eq(schema.listingWishlists.userId, targetUserId)),
          testDb
            .select()
            .from(schema.wantedPitches)
            .where(eq(schema.wantedPitches.wantedRequestId, wantedRow!.id)),
        ]);

      expect(remChannels).toHaveLength(0);
      expect(remOtps).toHaveLength(0);
      expect(remFavs).toHaveLength(0);
      expect(remWishlists).toHaveLength(0);
      expect(remPitches).toHaveLength(0);

      // Verify wanted_requests CLOSED & note wiped; price_offers EXPIRED; own bundle CLOSED & own listing REMOVED
      const [wantedAfter] = await testDb
        .select()
        .from(schema.wantedRequests)
        .where(eq(schema.wantedRequests.id, wantedRow!.id));
      expect(wantedAfter?.status).toBe('CLOSED');
      expect(wantedAfter?.note).toBeNull();

      const [offerAfter] = await testDb
        .select()
        .from(schema.priceOffers)
        .where(eq(schema.priceOffers.id, offerRow!.id));
      expect(offerAfter?.status).toBe('EXPIRED');

      const [bundleAfter] = await testDb
        .select()
        .from(schema.listingBundles)
        .where(eq(schema.listingBundles.id, ownBundle!.id));
      expect(bundleAfter?.status).toBe('CLOSED');

      const [ownListingAfter] = await testDb
        .select()
        .from(schema.listings)
        .where(eq(schema.listings.id, ownListing!.id));
      expect(ownListingAfter?.status).toBe('REMOVED');

      // Counterparty 0đ giveaway listing automatically unlocked back to ACTIVE!
      const [giveawayAfter] = await testDb
        .select()
        .from(schema.listings)
        .where(eq(schema.listings.id, counterpartyGiveaway!.id));
      expect(giveawayAfter?.status).toBe('ACTIVE');
      expect(giveawayAfter?.favoritesCount).toBe(0);

      // Old chat message & conversation preview scrubbed of personal phone/address
      const [msgAfter] = await testDb
        .select()
        .from(schema.messages)
        .where(eq(schema.messages.id, sentMsg!.id));
      expect(msgAfter?.content).not.toContain('0978112233');
      expect(msgAfter?.content).not.toContain('Trại Cá');

      // media_assets transitioned to PENDING_DELETE + MEDIA_STORAGE_PURGE event enqueued in outbox_events
      const [assetAfter] = await testDb
        .select()
        .from(schema.mediaAssets)
        .where(eq(schema.mediaAssets.id, assetId));
      expect(assetAfter?.status).toBe('PENDING_DELETE');

      const purgeOutboxRows = await testDb
        .select()
        .from(schema.outboxEvents)
        .where(
          and(
            eq(schema.outboxEvents.topic, OUTBOX_TOPICS.MEDIA_STORAGE_PURGE),
            eq(schema.outboxEvents.aggregateId, assetId)
          )
        );
      expect(purgeOutboxRows).toHaveLength(1);

      // User row anonymized, phone/bank wiped, deletedAt !== null
      const [erasedUser] = await testDb
        .select()
        .from(schema.users)
        .where(eq(schema.users.id, targetUserId));
      expect(erasedUser?.deletedAt).not.toBeNull();
      expect(erasedUser?.phoneEncrypted).toBeNull();
      expect(erasedUser?.bankBin).toBeNull();
      expect(erasedUser?.bankAccountEncrypted).toBeNull();
      expect(erasedUser?.bankAccountHolderName).toBeNull();
      expect(erasedUser?.dateOfBirth).toBe('1970-01-01');
      const deletedAtSnapshot = erasedUser!.deletedAt!.toISOString();

      // Anti-Resurrection Guard: calling completeOnboardingForUser on deleted userId MUST fail FORBIDDEN & preserve deletedAt!
      const resurrectionAttempt = await completeOnboardingForUser(
        { id: targetUserId, email: 'resurrect@hust.edu.vn' },
        {
          username: 'sv_resurrect_hack',
          fullName: 'Kẻ Tấn Công Hồi Sinh',
          dateOfBirth: '2003-08-20',
          persona: 'UNIVERSITY_STUDENT',
          hanoiDistrict: 'CAU_GIAY',
          primaryLandmarkId: 1,
          rawPhone: '0911223344',
          acceptTerms: true,
        },
        testDb,
        new Date(now.getTime() + 60_000)
      );
      expect(resurrectionAttempt.ok).toBe(false);
      if (!resurrectionAttempt.ok) {
        expect(resurrectionAttempt.code).toBe('FORBIDDEN');
      }

      const [userAfterResurrectionAttempt] = await testDb
        .select()
        .from(schema.users)
        .where(eq(schema.users.id, targetUserId));
      expect(userAfterResurrectionAttempt?.deletedAt?.toISOString()).toBe(
        deletedAtSnapshot
      );
      expect(userAfterResurrectionAttempt?.phoneEncrypted).toBeNull();
      expect(userAfterResurrectionAttempt?.username).not.toBe('sv_resurrect_hack');

      // Cookie helper enforces secure: true in production
      expect(buildLocalSessionCookieOptions(true).secure).toBe(true);
      expect(buildLocalSessionCookieOptions(false).secure).toBe(false);
    } finally {
      await pglite.close();
    }
  });

  it('Test 4: enforces minimal /api/health response without x-health-secret (ignoring ?token=), scrubs API keys/Telegram tokens in Sentry, and preserves real legal support email', async () => {
    const prevSecret = process.env.HEALTHCHECK_SECRET;
    try {
      process.env.HEALTHCHECK_SECRET = 'top-secret-monitor-header-2026';
      resetEnvCacheForTesting();

      // 4a. Unauthenticated GET /api/health (even with ?token=... on URL!) leaks ZERO internal config
      const unauthHealthResp = await getHealth(
        new NextRequest(
          'http://localhost:3000/api/health?token=top-secret-monitor-header-2026&deep=1'
        )
      );
      expect(unauthHealthResp.status).toBe(200);
      const unauthJson = (await unauthHealthResp.json()) as Record<
        string,
        unknown
      >;
      expect(Object.keys(unauthJson).sort()).toEqual([
        'ok',
        'status',
        'timestamp',
      ]);
      const serializedPublicHealth = JSON.stringify(unauthJson);
      expect(serializedPublicHealth).not.toContain('emailSender');
      expect(serializedPublicHealth).not.toContain('mediaStorageProvider');
      expect(serializedPublicHealth).not.toContain('stagingHost');
      expect(serializedPublicHealth).not.toContain('clientIpSource');
      expect(serializedPublicHealth).not.toContain('0 thanh toán');

      // 4b. Sentry scrubber wipes Google API keys (key=AIza... & bare AIza...), Telegram bot tokens, and Authorization Bearer tokens
      const dirtyErrorLog = [
        'Upstream failed: https://generativelanguage.googleapis.com/v1beta/models/gemini:generateContent?key=AIzaSyDummySecretKey1234567890&alt=json',
        'Direct key leak AIzaSyAnotherGoogleSecretKey9876543210',
        'Telegram webhook error on https://api.telegram.org/bot123456789:AAHdUmMyTeLeGrAmToKeN1234567890/sendMessage',
        'Header Authorization: Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.secretPayload',
      ].join(' | ');

      const scrubbedLog = scrubPiiText(dirtyErrorLog);
      expect(scrubbedLog).not.toContain('AIzaSyDummySecretKey1234567890');
      expect(scrubbedLog).not.toContain('AIzaSyAnotherGoogleSecretKey9876543210');
      expect(scrubbedLog).not.toContain(
        'bot123456789:AAHdUmMyTeLeGrAmToKeN1234567890'
      );
      expect(scrubbedLog).not.toContain('AAHdUmMyTeLeGrAmToKeN1234567890');
      expect(scrubbedLog).not.toContain('secretPayload');

      // 4c. Legal support email NEVER rewrites .dpdns.org to unowned support@campass.vn
      expect(PUBLIC_SUPPORT_EMAIL).not.toBe('support@campass.vn');
      expect(resolvePublicSupportEmail()).not.toBe('support@campass.vn');
      expect(
        resolvePublicSupportEmail('support@doantunanghy.dpdns.org')
      ).toBe(DOMAIN_TOPOLOGY.supportEmail);
      expect(
        resolvePublicSupportEmail(
          undefined,
          'https://campass.doantunanghy.dpdns.org'
        )
      ).toBe('support@doantunanghy.dpdns.org');
    } finally {
      if (prevSecret === undefined) {
        delete process.env.HEALTHCHECK_SECRET;
      } else {
        process.env.HEALTHCHECK_SECRET = prevSecret;
      }
      resetEnvCacheForTesting();
    }
  });

  it('Test 5: verifies 100% of public schema tables after migrations 0001..0013 have relrowsecurity = true and match scripts/verify-supabase-postgrest-pentest.ts', async () => {
    const pglite = new PGlite({ extensions: { pg_trgm, unaccent } });
    try {
      await applyMigrationsToPglite(pglite);
      const testDb = drizzle(pglite, { schema }) as unknown as AppDatabase;

      const publicTables = extractQueryRows<{
        tablename: string;
        rls_enabled: boolean;
      }>(
        await testDb.execute(sql`
          SELECT
            c.relname AS tablename,
            c.relrowsecurity AS rls_enabled
          FROM pg_class c
          INNER JOIN pg_namespace n ON n.oid = c.relnamespace
          WHERE n.nspname = 'public'
            AND c.relkind = 'r'
          ORDER BY c.relname ASC
        `)
      );

      // 30 business tables + _campass_migrations = 31 protected public tables
      expect(publicTables.length).toBe(31);

      const tablesWithoutRls = publicTables.filter((t) => !t.rls_enabled);
      expect(tablesWithoutRls).toEqual([]);

      const dbTableNames = publicTables.map((t) => t.tablename).sort();
      const pentestRegistryNames = [...ALL_PROTECTED_PUBLIC_TABLES].sort();
      expect(pentestRegistryNames).toEqual(dbTableNames);

      const probes = buildPostgrestSecurityProbes();
      const probedTables = new Set(
        probes
          .map((p) => p.table)
          .filter((t): t is NonNullable<typeof t> => Boolean(t))
      );
      for (const tableName of dbTableNames) {
        expect(
          probedTables.has(
            tableName as (typeof ALL_PROTECTED_PUBLIC_TABLES)[number]
          )
        ).toBe(true);
      }
    } finally {
      await pglite.close();
    }
  });
});
