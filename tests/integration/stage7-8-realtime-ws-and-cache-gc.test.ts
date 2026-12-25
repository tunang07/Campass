import crypto from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import { unaccent } from '@electric-sql/pglite/contrib/unaccent';
import { eq, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AppDatabase } from '@/db';
import { extractQueryRows } from '@/db';
import { applyMigrationsToPglite } from '@/db/migrate-runner';
import * as schema from '@/db/schema';
import { DEMO_USERS, seedDatabase } from '@/db/seed';

describe('Stage 8 Integration — 60d/30d Media Lifecycle GC', () => {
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

  it('stages 60-day expired CHAT_MESSAGE media & 30-day PASSED listing media for storage purge while keeping fresh chat media ATTACHED', async () => {
    const now = new Date();
    const oldChatAssetId = crypto.randomUUID();
    const freshChatAssetId = crypto.randomUUID();
    const oldPassedListingId = crypto.randomUUID();
    const oldPassedListingAssetId = crypto.randomUUID();

    await testDb.insert(schema.listings).values({
      id: oldPassedListingId,
      sellerId: DEMO_USERS.minhHust.id,
      categoryId: 1,
      title: 'Bàn học đã pass từ tháng trước',
      searchText: 'ban hoc da pass tu thang truoc',
      slug: `passed-35d-${crypto.randomBytes(3).toString('hex')}`,
      description: 'Đã bàn giao xong hơn 30 ngày.',
      priceVnd: 150_000,
      isGiveaway: false,
      condition: 'GOOD',
      hanoiDistrict: 'HAI_BA_TRUNG',
      landmarkId: 1,
      status: 'PASSED',
      images: [],
      createdAt: new Date(now.getTime() - 40 * 24 * 3600 * 1000),
      updatedAt: new Date(now.getTime() - 35 * 24 * 3600 * 1000),
    });

    await testDb.insert(schema.mediaAssets).values([
      {
        id: oldChatAssetId,
        ownerId: DEMO_USERS.minhHust.id,
        provider: 'cf_r2',
        storageKey: `chat/${oldChatAssetId}.webp`,
        byteSize: 55_000,
        mimeType: 'image/webp',
        exifStripped: true,
        status: 'ATTACHED',
        attachedEntityType: 'CHAT_MESSAGE',
        attachedEntityId: crypto.randomUUID(),
        createdAt: new Date(now.getTime() - 62 * 24 * 3600 * 1000),
      },
      {
        id: freshChatAssetId,
        ownerId: DEMO_USERS.minhHust.id,
        provider: 'cf_r2',
        storageKey: `chat/${freshChatAssetId}.webp`,
        byteSize: 55_000,
        mimeType: 'image/webp',
        exifStripped: true,
        status: 'ATTACHED',
        attachedEntityType: 'CHAT_MESSAGE',
        attachedEntityId: crypto.randomUUID(),
        createdAt: new Date(now.getTime() - 10 * 24 * 3600 * 1000),
      },
      {
        id: oldPassedListingAssetId,
        ownerId: DEMO_USERS.minhHust.id,
        provider: 'cf_r2',
        storageKey: `listings/${oldPassedListingAssetId}.webp`,
        byteSize: 70_000,
        mimeType: 'image/webp',
        exifStripped: true,
        status: 'ATTACHED',
        attachedEntityType: 'LISTING',
        attachedEntityId: oldPassedListingId,
        createdAt: new Date(now.getTime() - 40 * 24 * 3600 * 1000),
      },
    ]);

    const gcRaw = await testDb.execute(
      sql`SELECT public.campass_stage_expired_media_gc(${now.toISOString()}::timestamptz) AS res`
    );
    const gcRows = extractQueryRows<{
      res:
        | string
        | {
            staged_expired_chat_media: number;
            staged_closed_listing_media: number;
          };
    }>(gcRaw);
    const parsedGc =
      typeof gcRows[0]!.res === 'string'
        ? (JSON.parse(gcRows[0]!.res) as {
            staged_expired_chat_media: number;
            staged_closed_listing_media: number;
          })
        : gcRows[0]!.res;

    expect(parsedGc.staged_expired_chat_media).toBeGreaterThanOrEqual(1);
    expect(parsedGc.staged_closed_listing_media).toBeGreaterThanOrEqual(1);

    const [oldChatRow] = await testDb
      .select()
      .from(schema.mediaAssets)
      .where(eq(schema.mediaAssets.id, oldChatAssetId));
    const [freshChatRow] = await testDb
      .select()
      .from(schema.mediaAssets)
      .where(eq(schema.mediaAssets.id, freshChatAssetId));
    const [oldListingAssetRow] = await testDb
      .select()
      .from(schema.mediaAssets)
      .where(eq(schema.mediaAssets.id, oldPassedListingAssetId));

    expect(oldChatRow?.status).toBe('PENDING_DELETE');
    expect(freshChatRow?.status).toBe('ATTACHED');
    expect(oldListingAssetRow?.status).toBe('PENDING_DELETE');
  });
});
