import crypto from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import { unaccent } from '@electric-sql/pglite/contrib/unaccent';
import { eq, inArray } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import { describe, expect, it } from 'vitest';
import { POST as legacyImagekitAuthPost } from '@/app/api/upload/imagekit-auth/route';
import type { AppDatabase } from '@/db';
import { applyMigrationsToPglite } from '@/db/migrate-runner';
import * as schema from '@/db/schema';
import { DEMO_USERS, seedDatabase } from '@/db/seed';
import {
  createListingForUser,
  deleteMyListingForUser,
} from '@/modules/catalog';
import {
  updateUserAvatarForUser,
  updateUserProfileForUser,
} from '@/modules/identity';
import {
  cleanupOrphanedDraftImagesForUser,
  cleanupStaleStagedMediaAssets,
  markMediaAssetsPendingDeleteForUser,
  MAX_WEBP_UPLOAD_BYTES,
  sanitizeWebpRiffBuffer,
  stageUploadedWebpMediaForUser,
  WebpSanitizerError,
  type MediaStorageAdapter,
} from '@/modules/media';

function buildRiffWebp(
  chunks: Array<{ fourCC: string; payload: Uint8Array }>
): Uint8Array {
  let totalSize = 12;
  for (const chunk of chunks) {
    totalSize += 8 + chunk.payload.byteLength + (chunk.payload.byteLength & 1);
  }

  const out = new Uint8Array(totalSize);
  const view = new DataView(out.buffer, out.byteOffset, out.byteLength);

  out.set(Buffer.from('RIFF', 'ascii'), 0);
  view.setUint32(4, totalSize - 8, true);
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

function buildVp8xPayload(params: {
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

function buildWebpWithExifAndXmp(gpsPayload = 'GPS:21.0045,105.8431'): Uint8Array {
  const vp8x = buildVp8xPayload({
    flags: 0x10 | 0x08 | 0x04, // Alpha (0x10) + EXIF (0x08) + XMP (0x04)
    width: 1200,
    height: 900,
  });
  // Odd-length VP8 payload (11 bytes) to also verify 0x00 RIFF padding preservation
  const vp8 = new Uint8Array([
    0x30, 0x01, 0x00, 0x9d, 0x01, 0x2a, 0xb0, 0x04, 0x84, 0x03, 0x00,
  ]);
  const exif = new TextEncoder().encode(`Exif\0\0${gpsPayload}!`); // odd length
  const xmp = new TextEncoder().encode(
    `<x:xmpmeta><gps>${gpsPayload}</gps></x:xmpmeta>`
  );

  return buildRiffWebp([
    { fourCC: 'VP8X', payload: vp8x },
    { fourCC: 'VP8 ', payload: vp8 },
    { fourCC: 'EXIF', payload: exif },
    { fourCC: 'XMP ', payload: xmp },
  ]);
}

async function createSeededPglite() {
  const pglite = new PGlite({ extensions: { pg_trgm, unaccent } });
  await applyMigrationsToPglite(pglite);
  const testDb = drizzle(pglite, { schema }) as unknown as AppDatabase;
  await seedDatabase(testDb);
  return { pglite, testDb };
}

function createMemoryStorageAdapter(): {
  adapter: MediaStorageAdapter;
  uploadedByKey: Map<string, Uint8Array>;
  deletedKeys: string[];
} {
  const uploadedByKey = new Map<string, Uint8Array>();
  const deletedKeys: string[] = [];

  const adapter: MediaStorageAdapter = {
    async uploadWebp(input) {
      uploadedByKey.set(input.storageKey, new Uint8Array(input.buffer));
      return {
        provider: 'imagekit_stub',
        url: `https://ik.imagekit.io/campass/${input.storageKey}`,
        storageKey: input.storageKey,
      };
    },
    async deleteByStorageKeys(storageKeys) {
      deletedKeys.push(...storageKeys);
      for (const k of storageKeys) {
        uploadedByKey.delete(k);
      }
      return { deletedCount: storageKeys.length, mode: 'local_stub' };
    },
  };

  return { adapter, uploadedByKey, deletedKeys };
}

describe('Phase 1B — Zero-Trust Media Pipeline (WebP RIFF Sanitizer, Anti-IDOR & Indexed GC)', () => {
  it('1. strips EXIF/XMP chunks & VP8X metadata flags, rewrites RIFF size, and is idempotent', () => {
    const gpsString = 'GPS:21.0045,105.8431';
    const dirtyWebp = buildWebpWithExifAndXmp(gpsString);

    const first = sanitizeWebpRiffBuffer(dirtyWebp);
    expect(first.hadMetadata).toBe(true);
    expect(first.width).toBe(1200);
    expect(first.height).toBe(900);

    const sanitizedBuf = Buffer.from(first.sanitized);

    // Zero bytes remaining of GPS string, EXIF FourCC, or XMP FourCC
    expect(sanitizedBuf.includes(Buffer.from(gpsString, 'utf8'))).toBe(false);
    expect(sanitizedBuf.includes(Buffer.from('EXIF', 'ascii'))).toBe(false);
    expect(sanitizedBuf.includes(Buffer.from('XMP ', 'ascii'))).toBe(false);

    // Exact RIFF size header matches output.byteLength - 8
    const outView = new DataView(
      first.sanitized.buffer,
      first.sanitized.byteOffset,
      first.sanitized.byteLength
    );
    expect(sanitizedBuf.subarray(0, 4).toString('ascii')).toBe('RIFF');
    expect(outView.getUint32(4, true)).toBe(first.sanitized.byteLength - 8);
    expect(sanitizedBuf.subarray(8, 12).toString('ascii')).toBe('WEBP');

    // VP8X flags: bits 0x08 (EXIF) and 0x04 (XMP) are 0; Alpha bit (0x10) preserved
    expect(sanitizedBuf.subarray(12, 16).toString('ascii')).toBe('VP8X');
    const vp8xFlags = first.sanitized[20]!;
    expect(vp8xFlags & 0x08).toBe(0);
    expect(vp8xFlags & 0x04).toBe(0);
    expect(vp8xFlags & 0x10).toBe(0x10);

    // Idempotent on second sanitization pass
    const second = sanitizeWebpRiffBuffer(first.sanitized);
    expect(second.hadMetadata).toBe(false);
    expect(second.width).toBe(1200);
    expect(second.height).toBe(900);
    expect(Buffer.compare(Buffer.from(second.sanitized), sanitizedBuf)).toBe(0);
  });

  it('2. rejects oversized (>512KB), spoofed PNG/JPEG headers, truncated buffers, and trailing-junk WebPs', () => {
    const validClean = sanitizeWebpRiffBuffer(
      buildWebpWithExifAndXmp()
    ).sanitized;

    // 2a. Oversized (> 512 KB)
    const oversized = new Uint8Array(MAX_WEBP_UPLOAD_BYTES + 1);
    oversized.set(validClean, 0);
    expect(() => sanitizeWebpRiffBuffer(oversized)).toThrowError(
      WebpSanitizerError
    );
    try {
      sanitizeWebpRiffBuffer(oversized);
    } catch (err) {
      expect(err).toBeInstanceOf(WebpSanitizerError);
      expect((err as WebpSanitizerError).code).toBe('FILE_TOO_LARGE');
    }

    // 2b. Spoofed PNG & JPEG headers
    const fakePng = new Uint8Array([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
      0x49, 0x48, 0x44, 0x52,
    ]);
    const fakeJpeg = new Uint8Array([
      0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01,
      0x01, 0x00, 0x00, 0x01,
    ]);

    for (const bad of [fakePng, fakeJpeg]) {
      expect(() => sanitizeWebpRiffBuffer(bad)).toThrowError(
        WebpSanitizerError
      );
      try {
        sanitizeWebpRiffBuffer(bad);
      } catch (err) {
        expect((err as WebpSanitizerError).code).toBe('INVALID_WEBP');
      }
    }

    // 2c. Truncated WebP
    const truncated = validClean.subarray(0, validClean.byteLength - 4);
    expect(() => sanitizeWebpRiffBuffer(truncated)).toThrowError(
      WebpSanitizerError
    );

    // 2d. Appended trailing junk bytes after valid RIFF WebP
    const withTrailingJunk = new Uint8Array(validClean.byteLength + 16);
    withTrailingJunk.set(validClean, 0);
    withTrailingJunk.set(
      new TextEncoder().encode('APPENDED_JUNK!!!'),
      validClean.byteLength
    );
    expect(() => sanitizeWebpRiffBuffer(withTrailingJunk)).toThrowError(
      WebpSanitizerError
    );

    // 2e. WebP missing any image chunk (only EXIF chunk)
    const exifOnlyWebp = buildRiffWebp([
      { fourCC: 'EXIF', payload: new TextEncoder().encode('GPS:21.0,105.8') },
    ]);
    expect(() => sanitizeWebpRiffBuffer(exifOnlyWebp)).toThrowError(
      WebpSanitizerError
    );

    // 2f. Chunk size exceeding file bounds (declared RIFF size matches file length, inner chunk overflows)
    const overflowChunk = new Uint8Array(24);
    const ov = new DataView(overflowChunk.buffer);
    overflowChunk.set(Buffer.from('RIFF', 'ascii'), 0);
    ov.setUint32(4, 16, true);
    overflowChunk.set(Buffer.from('WEBP', 'ascii'), 8);
    overflowChunk.set(Buffer.from('VP8 ', 'ascii'), 12);
    ov.setUint32(16, 9999, true);
    expect(() => sanitizeWebpRiffBuffer(overflowChunk)).toThrowError(
      WebpSanitizerError
    );
  });

  it('3. enforces Anti-IDOR ownership on attach/avatar/cleanup and transitions STAGED -> ATTACHED -> PENDING_DELETE', async () => {
    const { pglite, testDb } = await createSeededPglite();
    try {
      const storage = createMemoryStorageAdapter();
      const userA = DEMO_USERS.minhHust;
      const userB = DEMO_USERS.linhFpt;

      // Legacy unconstrained browser signing endpoint is permanently locked (410 Gone)
      const legacyResp = await legacyImagekitAuthPost();
      expect(legacyResp.status).toBe(410);

      // User A uploads dirty WebP -> server sanitizes & stages in media_assets
      const stagedListingImg = await stageUploadedWebpMediaForUser({
        ownerId: userA.id,
        rawBytes: buildWebpWithExifAndXmp('GPS:21.0045,105.8431'),
        database: testDb,
        storageAdapter: storage.adapter,
      });

      expect(stagedListingImg.storageKey).toBe(
        `users/${userA.id}/${stagedListingImg.assetId}.webp`
      );
      expect(stagedListingImg.width).toBe(1200);
      expect(stagedListingImg.height).toBe(900);

      // Uploaded bytes in storage contain zero GPS/EXIF/XMP bytes
      const storedBytes = storage.uploadedByKey.get(
        stagedListingImg.storageKey
      )!;
      expect(storedBytes).toBeDefined();
      expect(
        Buffer.from(storedBytes).includes(Buffer.from('GPS:21.0045,105.8431'))
      ).toBe(false);

      const [stagedRow] = await testDb
        .select()
        .from(schema.mediaAssets)
        .where(eq(schema.mediaAssets.id, stagedListingImg.assetId));
      expect(stagedRow?.ownerId).toBe(userA.id);
      expect(stagedRow?.status).toBe('STAGED');
      expect(stagedRow?.exifStripped).toBe(true);
      expect(stagedRow?.mimeType).toBe('image/webp');

      const baseListingPayload = {
        title: 'Giáo trình Giải tích 2 HUST còn rất mới',
        description:
          'Sách mua mới ở nhà sách Bách Khoa, không viết bậy, giao tại cổng Parabol.',
        categoryId: 1,
        isGiveaway: false,
        isNegotiable: true,
        priceVnd: 45000,
        condition: 'LIKE_NEW' as const,
        hanoiDistrict: 'HAI_BA_TRUNG' as const,
        landmarkId: 1,
        meetupNote: 'Cổng Parabol',
        courseCode: 'MI1121',
        universityShortName: 'HUST',
        examTag: '' as const,
      };

      // IDOR 3a: User B tries to attach User A's assetId into a new listing -> FORBIDDEN
      const idorCreateByAssetId = await createListingForUser(
        { id: userB.id, dateOfBirth: userB.dateOfBirth },
        {
          ...baseListingPayload,
          images: [
            {
              assetId: stagedListingImg.assetId,
              fileId: stagedListingImg.assetId,
              url: stagedListingImg.url,
              width: 1200,
              height: 900,
            },
          ],
        },
        testDb
      );
      expect(idorCreateByAssetId.ok).toBe(false);
      if (!idorCreateByAssetId.ok) {
        expect(idorCreateByAssetId.code).toBe('FORBIDDEN');
      }

      // IDOR 3b: User B tries to attach User A's storageKey into a new listing -> FORBIDDEN
      const idorCreateByStorageKey = await createListingForUser(
        { id: userB.id, dateOfBirth: userB.dateOfBirth },
        {
          ...baseListingPayload,
          images: [
            {
              storageKey: stagedListingImg.storageKey,
              url: stagedListingImg.url,
              width: 1200,
              height: 900,
            },
          ],
        },
        testDb
      );
      expect(idorCreateByStorageKey.ok).toBe(false);
      if (!idorCreateByStorageKey.ok) {
        expect(idorCreateByStorageKey.code).toBe('FORBIDDEN');
      }

      // IDOR 3c: User B tries to attach User A's assetId/storageKey as avatar -> FORBIDDEN
      const idorAvatar = await updateUserAvatarForUser(
        userB.id,
        { assetId: stagedListingImg.assetId },
        testDb
      );
      expect(idorAvatar.ok).toBe(false);
      if (!idorAvatar.ok) {
        expect(idorAvatar.code).toBe('FORBIDDEN');
      }

      const idorProfileAvatar = await updateUserProfileForUser(
        userB.id,
        {
          fullName: userB.fullName,
          hanoiDistrict: userB.hanoiDistrict,
          avatarStorageKey: stagedListingImg.storageKey,
        },
        testDb
      );
      expect(idorProfileAvatar.ok).toBe(false);
      if (!idorProfileAvatar.ok) {
        expect(idorProfileAvatar.code).toBe('FORBIDDEN');
      }

      // IDOR 3d: User B tries to delete User A's draft via assetId OR storageKey -> FORBIDDEN
      const idorCleanupById = await cleanupOrphanedDraftImagesForUser(
        userB.id,
        [stagedListingImg.assetId],
        testDb,
        storage.adapter
      );
      expect(idorCleanupById.ok).toBe(false);
      if (!idorCleanupById.ok) {
        expect(idorCleanupById.code).toBe('FORBIDDEN');
      }

      const idorCleanupByKey = await cleanupOrphanedDraftImagesForUser(
        userB.id,
        [stagedListingImg.storageKey],
        testDb,
        storage.adapter
      );
      expect(idorCleanupByKey.ok).toBe(false);
      if (!idorCleanupByKey.ok) {
        expect(idorCleanupByKey.code).toBe('FORBIDDEN');
      }

      const idorMarkDelete = await markMediaAssetsPendingDeleteForUser(
        userB.id,
        [stagedListingImg.assetId],
        testDb
      );
      expect(idorMarkDelete.ok).toBe(false);
      if (!idorMarkDelete.ok) {
        expect(idorMarkDelete.code).toBe('FORBIDDEN');
      }
      expect(storage.deletedKeys).toHaveLength(0);

      // Legitimate flow: User A attaches their own STAGED asset -> transitions to ATTACHED
      const createdListing = await createListingForUser(
        { id: userA.id, dateOfBirth: userA.dateOfBirth },
        {
          ...baseListingPayload,
          images: [
            {
              assetId: stagedListingImg.assetId,
              storageKey: stagedListingImg.storageKey,
              fileId: stagedListingImg.assetId,
              url: stagedListingImg.url,
              width: 1200,
              height: 900,
            },
          ],
        },
        testDb
      );
      expect(createdListing.ok).toBe(true);
      if (!createdListing.ok) {
        throw new Error('Expected User A listing creation to succeed');
      }

      const [attachedRow] = await testDb
        .select()
        .from(schema.mediaAssets)
        .where(eq(schema.mediaAssets.id, stagedListingImg.assetId));
      expect(attachedRow?.status).toBe('ATTACHED');
      expect(attachedRow?.attachedEntityType).toBe('LISTING');
      expect(attachedRow?.attachedEntityId).toBe(createdListing.data.listingId);

      // User A deletes their listing -> media_assets transitions to PENDING_DELETE
      const deletedListing = await deleteMyListingForUser(
        userA.id,
        createdListing.data.listingId,
        testDb
      );
      expect(deletedListing.ok).toBe(true);
      if (deletedListing.ok) {
        expect(deletedListing.data.removedImages).toBe(1);
      }

      const [pendingDeleteRow] = await testDb
        .select()
        .from(schema.mediaAssets)
        .where(eq(schema.mediaAssets.id, stagedListingImg.assetId));
      expect(pendingDeleteRow?.status).toBe('PENDING_DELETE');
      expect(pendingDeleteRow?.deletedAt).not.toBeNull();

      // User A stages a draft and cancels it -> deletes storage & marks DELETED
      const stagedDraft = await stageUploadedWebpMediaForUser({
        ownerId: userA.id,
        rawBytes: buildWebpWithExifAndXmp(),
        database: testDb,
        storageAdapter: storage.adapter,
      });
      const draftCleanup = await cleanupOrphanedDraftImagesForUser(
        userA.id,
        [stagedDraft.assetId],
        testDb,
        storage.adapter
      );
      expect(draftCleanup.ok).toBe(true);
      if (draftCleanup.ok) {
        expect(draftCleanup.data.deletedCount).toBe(1);
      }
      expect(storage.deletedKeys).toContain(stagedDraft.storageKey);

      const [deletedDraftRow] = await testDb
        .select()
        .from(schema.mediaAssets)
        .where(eq(schema.mediaAssets.id, stagedDraft.assetId));
      expect(deletedDraftRow?.status).toBe('DELETED');

      // User A attaches own STAGED avatar -> ATTACHED with entityType USER_AVATAR
      const stagedAvatar = await stageUploadedWebpMediaForUser({
        ownerId: userA.id,
        rawBytes: buildWebpWithExifAndXmp(),
        database: testDb,
        storageAdapter: storage.adapter,
      });
      const avatarRes = await updateUserAvatarForUser(
        userA.id,
        { assetId: stagedAvatar.assetId },
        testDb
      );
      expect(avatarRes.ok).toBe(true);

      const [attachedAvatarRow] = await testDb
        .select()
        .from(schema.mediaAssets)
        .where(eq(schema.mediaAssets.id, stagedAvatar.assetId));
      expect(attachedAvatarRow?.status).toBe('ATTACHED');
      expect(attachedAvatarRow?.attachedEntityType).toBe('USER_AVATAR');
      expect(attachedAvatarRow?.attachedEntityId).toBe(userA.id);
    } finally {
      await pglite.close();
    }
  });

  it('4. cleans up at most LIMIT 50 stale STAGED records (>24h) without touching ATTACHED or recent STAGED records', async () => {
    const { pglite, testDb } = await createSeededPglite();
    try {
      const storage = createMemoryStorageAdapter();
      const now = new Date('2026-12-15T12:00:00.000Z');
      const ownerId = DEMO_USERS.minhHust.id;

      const staleStagedIds: string[] = [];
      const recentStagedIds: string[] = [];
      const oldAttachedIds: string[] = [];

      const seedRows: Array<typeof schema.mediaAssets.$inferInsert> = [];

      // 65 stale STAGED rows (25h to 89h old)
      for (let i = 0; i < 65; i += 1) {
        const id = crypto.randomUUID();
        staleStagedIds.push(id);
        seedRows.push({
          id,
          ownerId,
          provider: 'imagekit_stub',
          storageKey: `users/${ownerId}/${id}.webp`,
          publicUrl: `https://ik.imagekit.io/campass/users/${ownerId}/${id}.webp`,
          byteSize: 4096,
          mimeType: 'image/webp',
          width: 800,
          height: 600,
          exifStripped: true,
          status: 'STAGED',
          createdAt: new Date(now.getTime() - (25 + i) * 60 * 60 * 1000),
        });
      }

      // 5 recent STAGED rows (1h to 5h old)
      for (let i = 0; i < 5; i += 1) {
        const id = crypto.randomUUID();
        recentStagedIds.push(id);
        seedRows.push({
          id,
          ownerId,
          provider: 'imagekit_stub',
          storageKey: `users/${ownerId}/${id}.webp`,
          publicUrl: `https://ik.imagekit.io/campass/users/${ownerId}/${id}.webp`,
          byteSize: 4096,
          mimeType: 'image/webp',
          width: 800,
          height: 600,
          exifStripped: true,
          status: 'STAGED',
          createdAt: new Date(now.getTime() - (1 + i) * 60 * 60 * 1000),
        });
      }

      // 5 old ATTACHED rows (>48h old — MUST NEVER be touched!)
      for (let i = 0; i < 5; i += 1) {
        const id = crypto.randomUUID();
        oldAttachedIds.push(id);
        seedRows.push({
          id,
          ownerId,
          provider: 'imagekit_stub',
          storageKey: `users/${ownerId}/${id}.webp`,
          publicUrl: `https://ik.imagekit.io/campass/users/${ownerId}/${id}.webp`,
          byteSize: 4096,
          mimeType: 'image/webp',
          width: 800,
          height: 600,
          exifStripped: true,
          status: 'ATTACHED',
          attachedEntityType: 'LISTING',
          attachedEntityId: crypto.randomUUID(),
          createdAt: new Date(now.getTime() - (48 + i) * 60 * 60 * 1000),
        });
      }

      await testDb.insert(schema.mediaAssets).values(seedRows);

      // Run batch 1 (even requesting limit=200 must strictly clamp at LIMIT 50)
      const batch1 = await cleanupStaleStagedMediaAssets({
        database: testDb,
        now,
        limit: 200,
        storageAdapter: storage.adapter,
      });

      expect(batch1.processedCount).toBe(50);
      expect(batch1.deletedCount).toBe(50);
      expect(batch1.processedIds).toHaveLength(50);
      expect(storage.deletedKeys).toHaveLength(50);

      // All 5 ATTACHED rows remain untouched
      const attachedAfterBatch1 = await testDb
        .select({ id: schema.mediaAssets.id, status: schema.mediaAssets.status })
        .from(schema.mediaAssets)
        .where(inArray(schema.mediaAssets.id, oldAttachedIds));
      expect(attachedAfterBatch1).toHaveLength(5);
      expect(attachedAfterBatch1.every((r) => r.status === 'ATTACHED')).toBe(
        true
      );

      // All 5 recent STAGED rows remain untouched
      const recentAfterBatch1 = await testDb
        .select({ id: schema.mediaAssets.id, status: schema.mediaAssets.status })
        .from(schema.mediaAssets)
        .where(inArray(schema.mediaAssets.id, recentStagedIds));
      expect(recentAfterBatch1).toHaveLength(5);
      expect(recentAfterBatch1.every((r) => r.status === 'STAGED')).toBe(true);

      // Run batch 2 -> processes exact remaining 15 stale STAGED rows
      const batch2 = await cleanupStaleStagedMediaAssets({
        database: testDb,
        now,
        storageAdapter: storage.adapter,
      });

      expect(batch2.processedCount).toBe(15);
      expect(batch2.deletedCount).toBe(15);
      expect(storage.deletedKeys).toHaveLength(65);

      // Verify all 65 stale rows are now DELETED and 0 ATTACHED/recent rows were harmed
      const staleAfterBatch2 = await testDb
        .select({ status: schema.mediaAssets.status })
        .from(schema.mediaAssets)
        .where(inArray(schema.mediaAssets.id, staleStagedIds));
      expect(staleAfterBatch2.every((r) => r.status === 'DELETED')).toBe(true);

      const attachedAfterBatch2 = await testDb
        .select({ status: schema.mediaAssets.status })
        .from(schema.mediaAssets)
        .where(inArray(schema.mediaAssets.id, oldAttachedIds));
      expect(attachedAfterBatch2.every((r) => r.status === 'ATTACHED')).toBe(
        true
      );

      // Batch 3 -> nothing left to clean
      const batch3 = await cleanupStaleStagedMediaAssets({
        database: testDb,
        now,
        storageAdapter: storage.adapter,
      });
      expect(batch3.processedCount).toBe(0);
    } finally {
      await pglite.close();
    }
  });
});
