import crypto from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { NextRequest } from 'next/server';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';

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

vi.mock('@/lib/dal/auth', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/dal/auth')>();
  return {
    ...actual,
    requireUser: vi.fn(actual.requireUser),
    requireRole: vi.fn(actual.requireRole),
    getOptionalUser: vi.fn(actual.getOptionalUser),
  };
});

import { startConversationForListingAction } from '@/actions/chat.actions';
import { GET as getConversationDeltaRoute } from '@/app/api/chat/conversations/[conversationId]/messages/route';
import { POST as uploadMediaPostRoute } from '@/app/api/media/upload/route';
import { GET as getOgBundleRoute } from '@/app/api/og/bundle/[slug]/route';
import { GET as getOgBundlePosterRoute } from '@/app/api/og/bundle-poster/[slug]/route';
import BundleOpenGraphImage from '@/app/(storefront)/bundles/[slug]/opengraph-image';
import { closeDatabaseConnections, db } from '@/db';
import { ensureDatabaseReady } from '@/db/ensure-ready';
import * as schema from '@/db/schema';
import { DEMO_USERS } from '@/db/seed';
import { setBundleStatusAsStaff } from '@/modules/moderation';
import { evaluateDynamicAgeTier } from '@/lib/age-guard';
import {
  requireRole,
  requireUser,
  type AuthenticatedDalUser,
} from '@/lib/dal/auth';
import { parseEnvFromSource, resetEnvCacheForTesting } from '@/lib/env';
import { clearRateLimitMemoryShield } from '@/lib/rate-limit';
import {
  MEDIA_UPLOAD_PASS_COOKIE_NAME,
  verifyCloudflareTurnstileToken,
} from '@/lib/turnstile';
import {
  getBundleDetailBySlug,
  listActiveBundles,
  queryPublicActiveBundles,
  toggleMyBundleStatusForSeller,
} from '@/modules/bundles';
import { sanitizeWebpRiffBuffer } from '@/modules/media';
import {
  getHeaderUnreadChatSnapshotForUser,
  isSupabaseRealtimeSyncedWithDatabase,
  markConversationReadForUser,
  resetChatPollMemoryRateLimitForTesting,
  resolveConversationOrDraftListingForBuyer,
  sendChatMessageForUser,
} from '@/modules/messaging';

function buildValidTestWebpBytes(): Uint8Array {
  const vp8 = new Uint8Array([
    0x30, 0x01, 0x00, 0x9d, 0x01, 0x2a, 0x40, 0x00, 0x40, 0x00, 0x00, 0x00,
  ]);
  const totalSize = 12 + 8 + vp8.byteLength;
  const out = new Uint8Array(totalSize);
  const view = new DataView(out.buffer);
  out.set(Buffer.from('RIFF', 'ascii'), 0);
  view.setUint32(4, totalSize - 8, true);
  out.set(Buffer.from('WEBP', 'ascii'), 8);
  out.set(Buffer.from('VP8 ', 'ascii'), 12);
  view.setUint32(16, vp8.byteLength, true);
  out.set(vp8, 20);
  return sanitizeWebpRiffBuffer(out).sanitized;
}

function toAuthenticatedDalUser(
  row: typeof schema.users.$inferSelect
): AuthenticatedDalUser {
  const tier = evaluateDynamicAgeTier(row.dateOfBirth);
  if (tier === 'UNDER_16') {
    throw new Error('Unexpected UNDER_16 test user');
  }
  const { phoneEncrypted, ...safeFields } = row;
  return {
    ...safeFields,
    ageTier: tier,
    hasPhoneOnFile: Boolean(phoneEncrypted && phoneEncrypted.trim().length > 0),
  };
}

function buildMultipartUploadRequest(params: {
  webpBytes: Uint8Array;
  turnstileToken?: string;
  cookieHeader?: string;
}): NextRequest {
  const form = new FormData();
  const ab = params.webpBytes.buffer.slice(
    params.webpBytes.byteOffset,
    params.webpBytes.byteOffset + params.webpBytes.byteLength
  ) as ArrayBuffer;
  form.append(
    'file',
    new Blob([ab], { type: 'image/webp' }),
    'campus-item.webp'
  );
  if (params.turnstileToken) {
    form.append('turnstileToken', params.turnstileToken);
  }

  const headers = new Headers();
  if (params.cookieHeader) {
    headers.set('cookie', params.cookieHeader);
  }

  const initReq = new Request('http://localhost:3000/api/media/upload', {
    method: 'POST',
    headers,
    body: form,
  });

  return new NextRequest(initReq);
}

function extractCookiePairFromSetCookie(
  setCookieHeader: string | null,
  cookieName: string
): string | null {
  if (!setCookieHeader) return null;
  const match = new RegExp(`${cookieName}=([^;]+)`).exec(setCookieHeader);
  if (!match?.[1]) return null;
  return `${cookieName}=${match[1]}`;
}

describe('Prompt 02 Integration Suite — Turnstile Lifecycle & Upload Pass, $0 Chat Delta Sync, and Bundle Shelf / CLOSED Isolation', () => {
  const originalEnv = {
    NODE_ENV: process.env.NODE_ENV,
    NEXT_PHASE: process.env.NEXT_PHASE,
    DATABASE_URL: process.env.DATABASE_URL,
    DIRECT_URL: process.env.DIRECT_URL,
    TURNSTILE_SECRET_KEY: process.env.TURNSTILE_SECRET_KEY,
    NEXT_PUBLIC_TURNSTILE_SITE_KEY: process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY,
    ALLOW_LOCAL_DEMO_AUTH: process.env.ALLOW_LOCAL_DEMO_AUTH,
    MEDIA_STORAGE_PROVIDER: process.env.MEDIA_STORAGE_PROVIDER,
    IMAGEKIT_PRIVATE_KEY: process.env.IMAGEKIT_PRIVATE_KEY,
  };
  const originalFetch = globalThis.fetch;

  let userMinh: AuthenticatedDalUser;
  let userLinh: AuthenticatedDalUser;
  let userNam: AuthenticatedDalUser;
  let userAdmin: AuthenticatedDalUser;

  beforeAll(async () => {
    process.env.DATABASE_URL = 'pglite://memory';
    process.env.DIRECT_URL = 'pglite://memory';
    process.env.MEDIA_STORAGE_PROVIDER = 'imagekit';
    process.env.IMAGEKIT_PRIVATE_KEY = 'private_local_dev_key';
    process.env.TURNSTILE_SECRET_KEY = '';
    resetEnvCacheForTesting();
    await closeDatabaseConnections();
    await ensureDatabaseReady();

    const seededUsers = await db.select().from(schema.users);
    const byId = new Map(seededUsers.map((u) => [u.id, u]));
    userMinh = toAuthenticatedDalUser(byId.get(DEMO_USERS.minhHust.id)!);
    userLinh = toAuthenticatedDalUser(byId.get(DEMO_USERS.linhFpt.id)!);
    userNam = toAuthenticatedDalUser(byId.get(DEMO_USERS.namMinor17.id)!);
    userAdmin = toAuthenticatedDalUser(byId.get(DEMO_USERS.adminHanoi.id)!);
  });

  beforeEach(() => {
    activeRequestHeaders = new Headers();
    clearRateLimitMemoryShield();
    resetChatPollMemoryRateLimitForTesting();
    vi.unstubAllEnvs();
    vi.stubEnv('NODE_ENV', 'test');
    delete process.env.NEXT_PHASE;
    process.env.DATABASE_URL = 'pglite://memory';
    process.env.DIRECT_URL = 'pglite://memory';
    process.env.TURNSTILE_SECRET_KEY = '';
    process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY = '';
    process.env.ALLOW_LOCAL_DEMO_AUTH = 'false';
    resetEnvCacheForTesting();
    globalThis.fetch = originalFetch;
    vi.clearAllMocks();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.unstubAllEnvs();
    vi.stubEnv('NODE_ENV', 'test');
    delete process.env.NEXT_PHASE;
    process.env.DATABASE_URL = 'pglite://memory';
    process.env.DIRECT_URL = 'pglite://memory';
    process.env.TURNSTILE_SECRET_KEY = '';
    process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY = '';
    process.env.ALLOW_LOCAL_DEMO_AUTH = 'false';
    resetEnvCacheForTesting();
  });

  afterAll(async () => {
    globalThis.fetch = originalFetch;
    vi.unstubAllEnvs();
    for (const [k, v] of Object.entries(originalEnv)) {
      if (k === 'NODE_ENV') continue;
      if (v === undefined) {
        delete process.env[k];
      } else {
        process.env[k] = v;
      }
    }
    resetEnvCacheForTesting();
    await closeDatabaseConnections();
  });

  it('Test 1: enforces single-use Turnstile on image #1, issues 10m Signed Media Upload Pass for images #2/#3, blocks cross-user cookie theft with 403, and fails closed in production without secret', async () => {
    process.env.TURNSTILE_SECRET_KEY = 'cf-turnstile-secret-live-test';
    resetEnvCacheForTesting();

    const consumedTokens = new Set<string>();
    let siteverifyCallCount = 0;

    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url =
        typeof input === 'string'
          ? input
          : input instanceof URL
            ? input.toString()
            : input.url;

      if (url === 'https://challenges.cloudflare.com/turnstile/v0/siteverify') {
        siteverifyCallCount += 1;
        const bodyParams = new URLSearchParams(String(init?.body ?? ''));
        const token = bodyParams.get('response') ?? '';
        if (token === 'valid-once-token-A' && !consumedTokens.has(token)) {
          consumedTokens.add(token);
          return new Response(JSON.stringify({ success: true }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          });
        }
        return new Response(
          JSON.stringify({
            success: false,
            'error-codes': ['timeout-or-duplicate'],
          }),
          {
            status: 200,
            headers: { 'content-type': 'application/json' },
          }
        );
      }

      return originalFetch(input, init);
    }) as typeof fetch;

    const webpBytes = buildValidTestWebpBytes();
    vi.mocked(requireUser).mockResolvedValue(userMinh);

    // Ảnh #1 của userA (Minh): kiểm chứng Turnstile 1 lần -> cấp cookie `campass_media_upload_pass`
    const res1 = await uploadMediaPostRoute(
      buildMultipartUploadRequest({
        webpBytes,
        turnstileToken: 'valid-once-token-A',
      })
    );
    expect(res1.status).toBe(201);
    const json1 = (await res1.json()) as {
      assetId: string;
      turnstileConsumed: boolean;
    };
    expect(json1.assetId).toBeTruthy();
    expect(json1.turnstileConsumed).toBe(true);
    expect(siteverifyCallCount).toBe(1);

    const setCookieHeader = res1.headers.get('set-cookie');
    expect(setCookieHeader).toContain(`${MEDIA_UPLOAD_PASS_COOKIE_NAME}=`);
    expect(setCookieHeader).toContain('HttpOnly');
    expect(setCookieHeader).toContain('Path=/api/media/upload');
    expect(setCookieHeader).toContain('Max-Age=600');

    const uploadPassCookiePair = extractCookiePairFromSetCookie(
      setCookieHeader,
      MEDIA_UPLOAD_PASS_COOKIE_NAME
    );
    expect(uploadPassCookiePair).toBeTruthy();

    // Ảnh #2 & #3 của cùng userA đi kèm cookie pass -> thành công 201 mà KHÔNG gọi lại Cloudflare trên token đã chết
    const res2 = await uploadMediaPostRoute(
      buildMultipartUploadRequest({
        webpBytes,
        turnstileToken: 'valid-once-token-A', // ngay cả khi client lỡ đính kèm token cũ
        cookieHeader: uploadPassCookiePair!,
      })
    );
    expect(res2.status).toBe(201);
    const json2 = (await res2.json()) as {
      assetId: string;
      turnstileConsumed: boolean;
    };
    expect(json2.turnstileConsumed).toBe(false);
    expect(siteverifyCallCount).toBe(1);

    const res3 = await uploadMediaPostRoute(
      buildMultipartUploadRequest({
        webpBytes,
        cookieHeader: uploadPassCookiePair!,
      })
    );
    expect(res3.status).toBe(201);
    expect(siteverifyCallCount).toBe(1);

    // UserB (Linh) đánh cắp cookie pass của UserA (Minh) -> bị chặn 403 FORBIDDEN ngay lập tức!
    vi.mocked(requireUser).mockResolvedValue(userLinh);
    const stolenRes = await uploadMediaPostRoute(
      buildMultipartUploadRequest({
        webpBytes,
        turnstileToken: 'valid-once-token-A',
        cookieHeader: uploadPassCookiePair!,
      })
    );
    expect(stolenRes.status).toBe(403);
    const stolenJson = (await stolenRes.json()) as {
      ok: boolean;
      code: string;
    };
    expect(stolenJson.ok).toBe(false);
    expect(stolenJson.code).toBe('FORBIDDEN');

    // Kiểm chứng Fail-Closed khi giả lập Production runtime thiếu TURNSTILE_SECRET_KEY (ngoài build/demo)
    vi.stubEnv('NODE_ENV', 'production');
    delete process.env.NEXT_PHASE;
    process.env.DATABASE_URL =
      'postgresql://campass:secret@127.0.0.1:5432/campass';
    process.env.ALLOW_LOCAL_DEMO_AUTH = 'false';
    process.env.TURNSTILE_SECRET_KEY = '';
    process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY = '';
    resetEnvCacheForTesting();

    expect(() =>
      parseEnvFromSource({
        NODE_ENV: 'production',
        DATABASE_URL: 'postgresql://campass:secret@127.0.0.1:5432/campass',
        NEXT_PUBLIC_SUPABASE_URL: 'https://proj123456.supabase.co',
        NEXT_PUBLIC_SUPABASE_ANON_KEY: 'anon-key-long-enough-for-validation',
        ENCRYPTION_KEY_V1_HEX:
          '4a8f19c2e7b305d68129fa4c73e0b1d85f92a6c4e107b3d9284f6a1c0e5b7d39',
        EMAIL_MODE: 'console',
        TURNSTILE_SECRET_KEY: '',
        NEXT_PUBLIC_TURNSTILE_SITE_KEY: '',
      })
    ).toThrow(/TURNSTILE_SECRET_KEY/);

    const prodFailClosed = await verifyCloudflareTurnstileToken({
      token: 'any-client-token',
    });
    expect(prodFailClosed.success).toBe(false);
    expect(prodFailClosed.errorCodes).toContain('missing-secret-in-production');

    // Pha `next build` vẫn tương thích không bị chặn khi chưa nạp runtime secrets
    expect(() =>
      parseEnvFromSource({
        NODE_ENV: 'production',
        NEXT_PHASE: 'phase-production-build',
        DATABASE_URL: 'postgresql://campass:secret@127.0.0.1:5432/campass',
        NEXT_PUBLIC_SUPABASE_URL: 'https://proj123456.supabase.co',
        NEXT_PUBLIC_SUPABASE_ANON_KEY: 'anon-key-long-enough-for-validation',
        ENCRYPTION_KEY_V1_HEX:
          '4a8f19c2e7b305d68129fa4c73e0b1d85f92a6c4e107b3d9284f6a1c0e5b7d39',
        EMAIL_MODE: 'console',
      })
    ).not.toThrow();
  });

  it('Test 2: detects Oracle ARM Split-Brain accurately and serves Delta Chat Sync after (afterCreatedAt, afterId) with 0 rate_limits DB writes and anti-IDOR 403/404', async () => {
    // 1. Split-Brain detection
    expect(
      isSupabaseRealtimeSyncedWithDatabase({
        supabaseUrl: 'https://hustcampassref.supabase.co',
        databaseUrl: 'postgresql://campass:pw@oracle-postgres:5432/campass',
      })
    ).toBe(false);

    expect(
      isSupabaseRealtimeSyncedWithDatabase({
        supabaseUrl: 'https://hustcampassref.supabase.co',
        databaseUrl: 'pglite://./.local-pgdata',
      })
    ).toBe(false);

    expect(
      isSupabaseRealtimeSyncedWithDatabase({
        supabaseUrl: 'https://hustcampassref.supabase.co',
        databaseUrl:
          'postgresql://postgres:pw@db.otherprojectref.supabase.co:5432/postgres',
      })
    ).toBe(false);

    expect(
      isSupabaseRealtimeSyncedWithDatabase({
        supabaseUrl: 'https://hustcampassref.supabase.co',
        databaseUrl:
          'postgresql://postgres:pw@db.hustcampassref.supabase.co:5432/postgres',
      })
    ).toBe(true);

    expect(
      isSupabaseRealtimeSyncedWithDatabase({
        supabaseUrl: 'https://hustcampassref.supabase.co',
        databaseUrl:
          'postgresql://postgres.hustcampassref:pw@aws-0-ap-southeast-1.pooler.supabase.com:6543/postgres',
      })
    ).toBe(true);

    // 2. Tạo hội thoại & 3 tin nhắn để kiểm chứng Delta Sync + Anti-IDOR + 0 ghi bảng rate_limits
    const [sellerListing] = await db
      .select()
      .from(schema.listings)
      .where(
        and(
          eq(schema.listings.sellerId, userMinh.id),
          eq(schema.listings.status, 'ACTIVE'),
          eq(schema.listings.isGiveaway, false)
        )
      )
      .limit(1);
    expect(sellerListing).toBeTruthy();

    const [createdConv] = await db
      .insert(schema.conversations)
      .values({
        listingId: sellerListing!.id,
        buyerId: userLinh.id,
        sellerId: userMinh.id,
      })
      .onConflictDoUpdate({
        target: [schema.conversations.listingId, schema.conversations.buyerId],
        set: { lastMessageAt: new Date() },
      })
      .returning();
    const convId = createdConv!.id;

    const t1 = new Date('2026-12-16T08:00:00.000Z');
    const t2 = new Date('2026-12-16T08:00:01.000Z');
    const t3 = new Date('2026-12-16T08:00:02.000Z');

    const m1 = await sendChatMessageForUser(
      userLinh.id,
      { conversationId: convId, content: 'Tin nhắn mốc #1', messageType: 'TEXT' },
      db,
      t1
    );
    const m2 = await sendChatMessageForUser(
      userMinh.id,
      { conversationId: convId, content: 'Tin nhắn mới #2', messageType: 'TEXT' },
      db,
      t2
    );
    const m3 = await sendChatMessageForUser(
      userLinh.id,
      { conversationId: convId, content: 'Tin nhắn mới #3', messageType: 'TEXT' },
      db,
      t3
    );
    expect(m1.ok && m2.ok && m3.ok).toBe(true);
    if (!m1.ok || !m2.ok || !m3.ok) return;

    const rateLimitsBefore = await db.select().from(schema.rateLimits);

    vi.mocked(requireUser).mockResolvedValue(userLinh);
    const deltaUrl = new URL(
      `http://localhost:3000/api/chat/conversations/${convId}/messages`
    );
    deltaUrl.searchParams.set('afterCreatedAt', m1.data.createdAt);
    deltaUrl.searchParams.set('afterId', m1.data.id);

    const deltaResp = await getConversationDeltaRoute(
      new NextRequest(deltaUrl),
      { params: Promise.resolve({ conversationId: convId }) }
    );
    expect(deltaResp.status).toBe(200);
    expect(deltaResp.headers.get('cache-control')).toContain('no-store');

    const deltaJson = (await deltaResp.json()) as {
      ok: boolean;
      messages: Array<{ id: string; content: string }>;
    };
    expect(deltaJson.ok).toBe(true);
    expect(deltaJson.messages.map((m) => m.id)).toEqual([
      m2.data.id,
      m3.data.id,
    ]);

    // 0 ghi xuống bảng PostgreSQL `rate_limits` khi poll đọc
    const rateLimitsAfter = await db.select().from(schema.rateLimits);
    expect(rateLimitsAfter.length).toBe(rateLimitsBefore.length);

    // Chống IDOR: người dùng ngoài hội thoại (userNam) bị chặn 403 FORBIDDEN
    vi.mocked(requireUser).mockResolvedValue(userNam);
    const idorResp = await getConversationDeltaRoute(
      new NextRequest(
        `http://localhost:3000/api/chat/conversations/${convId}/messages`
      ),
      { params: Promise.resolve({ conversationId: convId }) }
    );
    expect(idorResp.status).toBe(403);

    // Hội thoại không tồn tại trả về 404 NOT_FOUND
    const missingResp = await getConversationDeltaRoute(
      new NextRequest(
        `http://localhost:3000/api/chat/conversations/${crypto.randomUUID()}/messages`
      ),
      { params: Promise.resolve({ conversationId: crypto.randomUUID() }) }
    );
    expect(missingResp.status).toBe(404);
  });

  it('Test 3: performs zero DB writes on GET /messages?listingId=... lookup until startConversationForListingAction, and resets unread_count_* + Header count to 0 on markConversationReadForUser', async () => {
    const [freshListing] = await db
      .insert(schema.listings)
      .values({
        sellerId: userMinh.id,
        categoryId: 1,
        landmarkId: 1,
        slug: `giao-trinh-zero-write-${Date.now()}`,
        title: 'Giáo trình Giải tích 2 HUST mới 98%',
        description: 'Sách sạch đẹp không gạch xóa, hẹn cổng Parabol Bách Khoa.',
        priceVnd: 45_000,
        isGiveaway: false,
        condition: 'LIKE_NEW',
        status: 'ACTIVE',
        hanoiDistrict: 'HAI_BA_TRUNG',
        searchText: 'giao trinh giai tich 2 hust moi 98',
        images: [],
      })
      .returning();

    const listingId = freshListing!.id;

    // 1. Luồng đọc cho GET /messages?listingId=... không tạo bất kỳ bản ghi nào trong `conversations`
    const readLookup = await resolveConversationOrDraftListingForBuyer(
      userLinh.id,
      listingId,
      db
    );
    expect(readLookup.ok).toBe(true);
    if (!readLookup.ok) return;
    expect(readLookup.data.kind).toBe('draft_listing');

    const convsAfterRead = await db
      .select()
      .from(schema.conversations)
      .where(
        and(
          eq(schema.conversations.listingId, listingId),
          eq(schema.conversations.buyerId, userLinh.id)
        )
      );
    expect(convsAfterRead.length).toBe(0);

    // 2. Chỉ khi gọi Server Action `startConversationForListingAction` (POST) mới khởi tạo hội thoại
    vi.mocked(requireUser).mockResolvedValue(userLinh);
    const started = await startConversationForListingAction({
      listingId,
      initialMessage: 'Mình muốn hỏi mua cuốn Giải tích 2 này ạ!',
    });
    expect(started.ok).toBe(true);
    if (!started.ok) return;

    const conversationId = started.data.conversationId;

    // Đưa các hội thoại cũ của userLinh về đã đọc để cô lập bộ đếm Header
    const existingLinhConvs = await db
      .select({ id: schema.conversations.id })
      .from(schema.conversations)
      .where(eq(schema.conversations.buyerId, userLinh.id));
    for (const c of existingLinhConvs) {
      await markConversationReadForUser(userLinh.id, c.id, db);
    }

    // 3. Đối phương (userMinh - seller) gửi 3 tin nhắn -> `unread_count_buyer` = 3
    for (let i = 1; i <= 3; i += 1) {
      const sent = await sendChatMessageForUser(
        userMinh.id,
        {
          conversationId,
          content: `Phản hồi từ người bán #${i}`,
          messageType: 'TEXT',
        },
        db
      );
      expect(sent.ok).toBe(true);
    }

    const [convBeforeRead] = await db
      .select()
      .from(schema.conversations)
      .where(eq(schema.conversations.id, conversationId));
    expect(convBeforeRead?.unreadCountBuyer).toBe(3);

    const headerBefore = await getHeaderUnreadChatSnapshotForUser(
      userLinh.id,
      db
    );
    expect(headerBefore.unreadConversationsCount).toBe(1);
    expect(headerBefore.unreadMessagesCount).toBe(3);

    // 4. Gọi `markConversationReadForUser` -> `unread_count_buyer` về 0 & Header trả về 0
    const marked = await markConversationReadForUser(
      userLinh.id,
      conversationId,
      db
    );
    expect(marked.ok).toBe(true);

    const [convAfterRead] = await db
      .select()
      .from(schema.conversations)
      .where(eq(schema.conversations.id, conversationId));
    expect(convAfterRead?.unreadCountBuyer).toBe(0);

    const headerAfter = await getHeaderUnreadChatSnapshotForUser(
      userLinh.id,
      db
    );
    expect(headerAfter.unreadConversationsCount).toBe(0);
    expect(headerAfter.unreadMessagesCount).toBe(0);
    expect(headerAfter.candidates).toEqual([]);
  });

  it('Test 4: aggregates 25 ACTIVE bundles x 8 ACTIVE items (200 items > old 120 cap) with exact counts, prices, and 4 preview items on both newest and oldest bundles', async () => {
    const createdBundleIds: string[] = [];
    const expectedPriceByBundleId = new Map<string, number>();
    const baseTimeMs = Date.now() - 100_000;

    for (let bIdx = 0; bIdx < 25; bIdx += 1) {
      const itemPrice = (bIdx + 1) * 10_000;
      const bundleCreatedAt = new Date(baseTimeMs + bIdx * 1_000);
      const [bundle] = await db
        .insert(schema.listingBundles)
        .values({
          sellerId: userLinh.id,
          slug: `combo-test4-scale-${bIdx}-${Date.now()}`,
          title: `Combo Dọn Phòng Quy Mô Lớn #${bIdx + 1}`,
          description:
            'Combo kiểm thử chống cắt cụt .limit(120) trên kệ Combo công khai.',
          hanoiDistrict: 'CAU_GIAY',
          landmarkId: 1,
          moveOutDeadline: new Date(Date.now() + 7 * 86_400_000),
          status: 'ACTIVE',
          createdAt: bundleCreatedAt,
          updatedAt: bundleCreatedAt,
        })
        .returning();

      const bundleId = bundle!.id;
      createdBundleIds.push(bundleId);
      expectedPriceByBundleId.set(bundleId, itemPrice * 8);

      const itemsToInsert: Array<typeof schema.listings.$inferInsert> = [];
      for (let iIdx = 0; iIdx < 8; iIdx += 1) {
        itemsToInsert.push({
          sellerId: userLinh.id,
          bundleId,
          categoryId: 1,
          landmarkId: 1,
          slug: `combo-b${bIdx}-item${iIdx}-${Date.now()}-${iIdx}`,
          title: `Món đồ #${iIdx + 1} thuộc Combo #${bIdx + 1}`,
          description: 'Món đồ còn dùng rất tốt, hẹn xem trực tiếp tại cổng trường.',
          priceVnd: itemPrice,
          isGiveaway: false,
          condition: 'GOOD',
          status: 'ACTIVE',
          hanoiDistrict: 'CAU_GIAY',
          searchText: `mon do ${iIdx + 1} combo ${bIdx + 1}`,
          images: [
            {
              url: `https://ik.imagekit.io/campass/test-b${bIdx}-i${iIdx}.webp`,
              fileId: `fid-${bIdx}-${iIdx}`,
              width: 800,
              height: 800,
            },
          ],
          createdAt: new Date(bundleCreatedAt.getTime() + iIdx * 10),
        });
      }
      await db.insert(schema.listings).values(itemsToInsert);
    }

    const shelf = await queryPublicActiveBundles(50, db);
    const activeList = await listActiveBundles(db);
    const shelfById = new Map(shelf.map((b) => [b.id, b]));

    const oldestBundleId = createdBundleIds[0]!;
    const newestBundleId = createdBundleIds[createdBundleIds.length - 1]!;

    expect(shelfById.has(oldestBundleId)).toBe(true);
    expect(shelfById.has(newestBundleId)).toBe(true);

    for (const bundleId of createdBundleIds) {
      const summary = shelfById.get(bundleId);
      expect(summary).toBeDefined();
      expect(summary!.totalItemsCount).toBe(8);
      expect(summary!.remainingActiveCount).toBe(8);
      expect(summary!.remainingReferencePriceVnd).toBe(
        expectedPriceByBundleId.get(bundleId)
      );
      expect(summary!.previewImages.length).toBe(4);
      expect(summary!.previewItems.length).toBe(4);
    }

    const newestFromList = activeList.find((b) => b.id === newestBundleId);
    const oldestFromList = activeList.find((b) => b.id === oldestBundleId);
    expect(newestFromList?.totalItemsCount).toBe(8);
    expect(oldestFromList?.totalItemsCount).toBe(8);
  });

  it('Test 5: isolates CLOSED bundles from public shelf, public detail, and all 3 OG/Poster routes (404), while recording transactional admin_audit_logs', async () => {
    const [sellerBundle, staffBundle] = await db
      .insert(schema.listingBundles)
      .values([
        {
          sellerId: userMinh.id,
          slug: `combo-seller-close-${Date.now()}`,
          title: 'Combo Chính Chủ Tự Đóng',
          description: 'Combo để kiểm chứng đóng từ phía người bán.',
          hanoiDistrict: 'HAI_BA_TRUNG',
          landmarkId: 1,
          moveOutDeadline: new Date(Date.now() + 5 * 86_400_000),
          status: 'ACTIVE',
        },
        {
          sellerId: userLinh.id,
          slug: `combo-staff-close-${Date.now()}`,
          title: 'Combo Ban Điều Hành Khóa Kiểm Duyệt',
          description: 'Combo để kiểm chứng setBundleStatusAsStaff & audit log.',
          hanoiDistrict: 'CAU_GIAY',
          landmarkId: 1,
          moveOutDeadline: new Date(Date.now() + 5 * 86_400_000),
          status: 'ACTIVE',
        },
      ])
      .returning();

    // 1. Đóng Combo #1 qua luồng Seller
    const sellerCloseRes = await toggleMyBundleStatusForSeller(
      userMinh.id,
      { bundleId: sellerBundle!.id, nextStatus: 'CLOSED' },
      db
    );
    expect(sellerCloseRes.ok).toBe(true);

    // 2. Đóng Combo #2 qua luồng Staff (`setBundleStatusAsStaff`)
    vi.mocked(requireRole).mockResolvedValue(
      userAdmin as AuthenticatedDalUser & { role: 'ADMIN' }
    );
    const staffCloseRes = await setBundleStatusAsStaff(
      { bundleId: staffBundle!.id, nextStatus: 'CLOSED' },
      { database: db, clientIp: '203.113.152.10' }
    );
    expect(staffCloseRes.ok).toBe(true);

    // 3. Cả 2 Combo `CLOSED` biến mất hoàn toàn khỏi kệ công khai và `getBundleDetailBySlug` chế độ công khai
    const publicShelf = await queryPublicActiveBundles(50, db);
    const publicSlugs = new Set(publicShelf.map((b) => b.slug));
    expect(publicSlugs.has(sellerBundle!.slug)).toBe(false);
    expect(publicSlugs.has(staffBundle!.slug)).toBe(false);

    const publicSellerDetail = await getBundleDetailBySlug(
      sellerBundle!.slug,
      db
    );
    const publicStaffDetail = await getBundleDetailBySlug(
      staffBundle!.slug,
      db
    );
    expect(publicSellerDetail).toBeNull();
    expect(publicStaffDetail).toBeNull();

    // Riêng nhánh xác thực nội bộ (`includeClosed: true`) vẫn đọc được cho chính chủ / Staff
    const ownerPrivateDetail = await getBundleDetailBySlug(
      sellerBundle!.slug,
      db,
      { includeClosed: true }
    );
    expect(ownerPrivateDetail?.bundle.status).toBe('CLOSED');

    // 4. Cả 3 route OG / Poster QR đều trả về HTTP 404 ngay lập tức cho Combo `CLOSED`
    const ogImageRes = await BundleOpenGraphImage({
      params: Promise.resolve({ slug: staffBundle!.slug }),
    });
    expect(ogImageRes.status).toBe(404);

    const ogBundleRes = await getOgBundleRoute(
      new NextRequest(
        `http://localhost:3000/api/og/bundle/${staffBundle!.slug}`
      ),
      { params: Promise.resolve({ slug: staffBundle!.slug }) }
    );
    expect(ogBundleRes.status).toBe(404);

    const ogPosterRes = await getOgBundlePosterRoute(
      new NextRequest(
        `http://localhost:3000/api/og/bundle-poster/${staffBundle!.slug}`
      ),
      { params: Promise.resolve({ slug: staffBundle!.slug }) }
    );
    expect(ogPosterRes.status).toBe(404);

    // 5. `admin_audit_logs` ghi nhận đầy đủ trong cùng transaction
    const auditRows = await db
      .select()
      .from(schema.adminAuditLogs)
      .where(
        and(
          eq(schema.adminAuditLogs.action, 'BUNDLE_SET_STATUS'),
          eq(schema.adminAuditLogs.targetId, staffBundle!.id)
        )
      );
    expect(auditRows.length).toBe(1);
    expect(auditRows[0]?.actorId).toBe(userAdmin.id);
    expect(auditRows[0]?.targetType).toBe('BUNDLE');
    expect(auditRows[0]?.diffJsonb).toMatchObject({
      actorRole: 'ADMIN',
      previousStatus: 'ACTIVE',
      nextStatus: 'CLOSED',
      slug: staffBundle!.slug,
    });
  });
});
