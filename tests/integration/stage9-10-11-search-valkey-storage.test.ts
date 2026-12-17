import crypto from 'node:crypto';
import net from 'node:net';
import type { AddressInfo } from 'node:net';
import { PGlite } from '@electric-sql/pglite';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import { unaccent } from '@electric-sql/pglite/contrib/unaccent';
import { drizzle } from 'drizzle-orm/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AppDatabase } from '@/db';
import { applyMigrationsToPglite } from '@/db/migrate-runner';
import * as schema from '@/db/schema';
import { DEMO_USERS, seedDatabase } from '@/db/seed';
import { createValkeyCacheHandler } from '@/lib/cache/valkey-cache-handler';
import { consumeValkeyFixedWindowRateLimit } from '@/lib/cache/valkey-resp';
import { evaluateBehavioralDailyAiQuota } from '@/modules/ai';
import { createListingForUser } from '@/modules/catalog';
import { createDualS3SmartRouterAdapter } from '@/modules/media';
import {
  clearSearchFacetCacheForTesting,
  getSearchFacetCounts,
  searchListings,
} from '@/modules/search';

function createInMemoryMockValkeyServer(): Promise<{
  url: string;
  close: () => Promise<void>;
}> {
  const kv = new Map<string, string>();

  function encodeBulk(val: string | null): string {
    return val === null
      ? '$-1\r\n'
      : `$${Buffer.byteLength(val, 'utf8')}\r\n${val}\r\n`;
  }

  const server = net.createServer((socket) => {
    let buf = '';
    socket.on('data', (chunk) => {
      buf += chunk.toString('utf8');
      while (buf.startsWith('*')) {
        const lines = buf.split('\r\n');
        const argc = Number(lines[0]!.slice(1));
        if (lines.length < 1 + argc * 2 + 1) return;
        const args: string[] = [];
        for (let i = 0; i < argc; i += 1) {
          args.push(lines[2 + i * 2]!);
        }
        const consumed = lines.slice(0, 1 + argc * 2).join('\r\n') + '\r\n';
        buf = buf.slice(consumed.length);

        const cmd = args[0]!.toUpperCase();
        if (cmd === 'GET') {
          socket.write(encodeBulk(kv.get(args[1]!) ?? null));
        } else if (cmd === 'SET') {
          kv.set(args[1]!, args[2]!);
          socket.write('+OK\r\n');
        } else if (cmd === 'MGET') {
          const items = args.slice(1).map((k) => encodeBulk(kv.get(k) ?? null));
          socket.write(`*${items.length}\r\n${items.join('')}`);
        } else if (cmd === 'INCR') {
          const next = Number(kv.get(args[1]!) ?? '0') + 1;
          kv.set(args[1]!, String(next));
          socket.write(`:${next}\r\n`);
        } else if (cmd === 'PEXPIRE') {
          socket.write(':1\r\n');
        } else if (cmd === 'DEL') {
          let del = 0;
          for (const k of args.slice(1)) {
            if (kv.delete(k)) del += 1;
          }
          socket.write(`:${del}\r\n`);
        } else {
          socket.write('+OK\r\n');
        }
      }
    });
  });

  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const port = (server.address() as AddressInfo).port;
      resolve({
        url: `redis://127.0.0.1:${port}`,
        close: () => new Promise<void>((r) => server.close(() => r())),
      });
    });
  });
}

describe('Stage 9, 10 & 11 Integration — Hybrid Vietnamese FTS + Lane Filter, Next.js 16.5 Valkey CacheHandler & Rate Limit, Behavioral AI Quota & Dual-S3 R2 Failover', () => {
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

  it('runs Hybrid Vietnamese FTS (search_tsv + pg_trgm) with listingLane filtering and 30s bounded LRU facet caching', async () => {
    clearSearchFacetCacheForTesting();

    const assetId = crypto.randomUUID();
    await testDb.insert(schema.mediaAssets).values({
      id: assetId,
      ownerId: DEMO_USERS.minhHust.id,
      provider: 'oci_s3',
      storageKey: `listings/${DEMO_USERS.minhHust.id}/${assetId}.webp`,
      publicUrl: `https://ik.imagekit.io/campass/listings/${DEMO_USERS.minhHust.id}/${assetId}.webp`,
      byteSize: 48_000,
      mimeType: 'image/webp',
      width: 800,
      height: 600,
      exifStripped: true,
      status: 'STAGED',
    });

    const newLaneRes = await createListingForUser(
      { id: DEMO_USERS.minhHust.id, dateOfBirth: '2003-04-12' },
      {
        title: 'Ổ cắm điện Lioa 6 lỗ dây 5m mới 100%',
        description: 'Tiện ích phòng trọ mới nguyên hộp cho tân sinh viên.',
        categoryId: 1,
        priceVnd: 95_000,
        isGiveaway: false,
        isNegotiable: false,
        listingLane: 'NEW_DORM_ESSENTIALS',
        condition: 'LIKE_NEW',
        hanoiDistrict: 'HAI_BA_TRUNG',
        landmarkId: 1,
        images: [
          {
            url: `https://ik.imagekit.io/campass/listings/${DEMO_USERS.minhHust.id}/${assetId}.webp`,
            fileId: assetId,
            assetId,
            storageKey: `listings/${DEMO_USERS.minhHust.id}/${assetId}.webp`,
            width: 800,
            height: 600,
          },
        ],
      },
      testDb
    );
    expect(newLaneRes.ok).toBe(true);

    const essentialsSearch = await searchListings(
      {
        query: 'Ổ cắm điện Lioa',
        listingLane: 'NEW_DORM_ESSENTIALS',
      },
      testDb
    );
    expect(essentialsSearch.items.length).toBeGreaterThanOrEqual(1);
    expect(essentialsSearch.items[0]?.listingLane).toBe('NEW_DORM_ESSENTIALS');

    const communitySearch = await searchListings(
      {
        query: 'Ổ cắm điện Lioa',
        listingLane: 'COMMUNITY_PASS',
      },
      testDb
    );
    expect(
      communitySearch.items.some((i) => i.title.includes('Lioa 6 lỗ'))
    ).toBe(false);

    const facet1 = await getSearchFacetCounts(
      { listingLane: 'NEW_DORM_ESSENTIALS' },
      testDb
    );
    const facet2 = await getSearchFacetCounts(
      { listingLane: 'NEW_DORM_ESSENTIALS' },
      testDb
    );
    expect(facet1.totalMatched).toBeGreaterThanOrEqual(1);
    expect(facet2).toBe(facet1); // Served directly from 30s LRU facet cache!
  });

  it('verifies Next.js 16.5 Valkey CacheHandler single-use ReadableStream contract + tag invalidation, Valkey INCR rate limit, Behavioral AI Quota (2/day vs 5/day), and Dual-S3 R2 -> OCI Failover', async () => {
    const mockValkey = await createInMemoryMockValkeyServer();
    try {
      // 1. Next.js 16.5 CacheHandler ReadableStream roundtrip + updateTags invalidation
      const handler = createValkeyCacheHandler({ valkeyUrl: mockValkey.url });
      const ts = Date.now();
      const sourceBytes = new TextEncoder().encode('campass-rsc-stream-v6');
      const singleUseStream = new ReadableStream<Uint8Array>({
        start(c) {
          c.enqueue(sourceBytes);
          c.close();
        },
      });

      await handler.set(
        'home-feed-key',
        Promise.resolve({
          value: singleUseStream,
          tags: ['storefront-home', 'listings'],
          stale: 60,
          timestamp: ts,
          expire: 3600,
          revalidate: 300,
        })
      );

      // Read twice to prove a brand-new ReadableStream is reconstructed on every get()
      const hit1 = await handler.get('home-feed-key');
      const hit2 = await handler.get('home-feed-key');
      expect(hit1).toBeDefined();
      expect(hit2).toBeDefined();
      const text1 = await new Response(hit1!.value).text();
      const text2 = await new Response(hit2!.value).text();
      expect(text1).toBe('campass-rsc-stream-v6');
      expect(text2).toBe('campass-rsc-stream-v6');

      // Invalidate tag -> cache miss immediately
      await handler.updateTags(['listings']);
      const afterInvalidate = await handler.get('home-feed-key');
      expect(afterInvalidate).toBeUndefined();

      // 2. Valkey atomic INCR rate limiter
      const rl1 = await consumeValkeyFixedWindowRateLimit({
        valkeyUrl: mockValkey.url,
        key: 'test-ip-bucket',
        limit: 2,
        windowSeconds: 60,
      });
      const rl2 = await consumeValkeyFixedWindowRateLimit({
        valkeyUrl: mockValkey.url,
        key: 'test-ip-bucket',
        limit: 2,
        windowSeconds: 60,
      });
      const rl3 = await consumeValkeyFixedWindowRateLimit({
        valkeyUrl: mockValkey.url,
        key: 'test-ip-bucket',
        limit: 2,
        windowSeconds: 60,
      });
      expect(rl1?.allowed).toBe(true);
      expect(rl2?.allowed).toBe(true);
      expect(rl3?.allowed).toBe(false);
    } finally {
      await mockValkey.close();
    }

    // 3. Behavioral AI Quota: 2/day new vs 5/day .edu.vn / trusted
    const now = new Date('2026-12-20T10:00:00.000Z');
    expect(
      evaluateBehavioralDailyAiQuota({
        isEduVerified: false,
        completedPassesCount: 0,
        trustScore: 100,
        noShowFlags: 0,
        createdAt: new Date(now.getTime() - 2 * 3600 * 1000),
        now,
      }).dailyLimit
    ).toBe(2);

    expect(
      evaluateBehavioralDailyAiQuota({
        isEduVerified: true,
        completedPassesCount: 0,
        trustScore: 125,
        noShowFlags: 0,
        createdAt: new Date(now.getTime() - 2 * 3600 * 1000),
        now,
      }).dailyLimit
    ).toBe(5);

    // 4. Dual-S3 Smart Router: fails over seamlessly from Cloudflare R2 503 to OCI S3 200
    const putCalls: string[] = [];
    const dualAdapter = createDualS3SmartRouterAdapter({
      r2Config: {
        endpoint: 'https://demo-acc.r2.cloudflarestorage.com',
        region: 'auto',
        bucket: 'campass-r2',
        accessKeyId: 'r2-key',
        secretAccessKey: 'r2-secret',
      },
      r2PublicCdnUrl: 'https://r2-media.doantunanghy.dpdns.org',
      ociConfig: {
        endpoint:
          'https://demo-ns.compat.objectstorage.ap-singapore-1.oraclecloud.com',
        region: 'ap-singapore-1',
        bucket: 'campass-oci',
        accessKeyId: 'oci-key',
        secretAccessKey: 'oci-secret',
      },
      ociPublicCdnUrl: 'https://media.doantunanghy.dpdns.org',
      preferPrimary: 'cf_r2',
      fetchImpl: async (input) => {
        const urlStr = String(input);
        putCalls.push(urlStr);
        if (urlStr.includes('r2.cloudflarestorage.com')) {
          return new Response('Service Unavailable', { status: 503 });
        }
        return new Response('', { status: 200 });
      },
    });

    const uploadOut = await dualAdapter.uploadWebp({
      buffer: new Uint8Array([1, 2, 3, 4]),
      storageKey: 'users/u1/a1.webp',
      assetId: 'a1',
      ownerId: 'u1',
    });
    expect(putCalls.length).toBe(2);
    expect(uploadOut.provider).toBe('oci_s3');
    expect(uploadOut.url).toBe(
      'https://media.doantunanghy.dpdns.org/users/u1/a1.webp'
    );
  });
});
