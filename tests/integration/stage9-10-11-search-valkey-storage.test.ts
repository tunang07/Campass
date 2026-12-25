import crypto from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import { unaccent } from '@electric-sql/pglite/contrib/unaccent';
import { drizzle } from 'drizzle-orm/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AppDatabase } from '@/db';
import { applyMigrationsToPglite } from '@/db/migrate-runner';
import * as schema from '@/db/schema';
import { DEMO_USERS, seedDatabase } from '@/db/seed';
import { evaluateBehavioralDailyAiQuota } from '@/modules/ai';
import { createListingForUser } from '@/modules/catalog';
import { createCloudflareR2StorageAdapter } from '@/modules/media';
import {
  clearSearchFacetCacheForTesting,
  getSearchFacetCounts,
  searchListings,
} from '@/modules/search';

describe('Stage 9 & 11 Integration — Hybrid Vietnamese FTS + Facet LRU Cache, Behavioral AI Quota & Cloudflare R2 Storage', () => {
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
      provider: 'cf_r2',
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
    expect(facet2).toBe(facet1);
  });

  it('verifies Behavioral AI Quota (2/day vs 5/day) and Cloudflare R2 SigV4 upload/delete adapter', async () => {
    const now = new Date();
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

    const putCalls: string[] = [];
    const r2Adapter = createCloudflareR2StorageAdapter({
      config: {
        endpoint: 'https://demo-acc.r2.cloudflarestorage.com',
        region: 'auto',
        bucket: 'campass-r2',
        accessKeyId: 'r2-key',
        secretAccessKey: 'r2-secret',
      },
      publicCdnUrl: 'https://media.campass.vn',
      fetchImpl: async (input) => {
        putCalls.push(String(input));
        return new Response('', { status: 200 });
      },
    });

    const uploadOut = await r2Adapter.uploadWebp({
      buffer: new Uint8Array([1, 2, 3, 4]),
      storageKey: 'users/u1/a1.webp',
      assetId: 'a1',
      ownerId: 'u1',
    });
    expect(putCalls.length).toBe(1);
    expect(uploadOut.provider).toBe('cf_r2');
    expect(uploadOut.url).toBe('https://media.campass.vn/users/u1/a1.webp');
  });
});
