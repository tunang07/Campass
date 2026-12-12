import fs from 'node:fs';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import { unaccent } from '@electric-sql/pglite/contrib/unaccent';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import { describe, expect, it, vi } from 'vitest';
import type { AppDatabase } from '@/db';
import { applyMigrationsToPglite } from '@/db/migrate-runner';
import * as schema from '@/db/schema';
import {
  DEMO_USERS,
  SEED_IMAGE_BY_LISTING_SLUG,
  seedDatabase,
} from '@/db/seed';
import {
  DalAuthorizationError,
  getOptionalUser,
  isDalAuthorizationError,
  requireRole,
  requireUser,
} from '@/lib/dal/auth';
import {
  CLIENT_COMPRESS_MAX_DIMENSION_PX,
  computeConstrainedDimensions,
  createManagedObjectUrl,
  hasEmbeddedExifSegment,
} from '@/lib/media/client-compress';
import {
  detectImageMimeFromMagicBytes,
  validateUploadedImageBytes,
} from '@/lib/media/validate-upload';

describe('Phase 0 — Server-Only DAL Auth & Media Upload Privacy/Magic-Byte Guards', () => {
  it('enforces fresh DB role & ban verification in requireUser() and requireRole() while stripping phoneEncrypted', async () => {
    const pglite = new PGlite({ extensions: { pg_trgm, unaccent } });
    try {
      await applyMigrationsToPglite(pglite);
      const testDb = drizzle(pglite, { schema }) as unknown as AppDatabase;
      await seedDatabase(testDb);

      // 1. Unauthenticated caller -> 401 UNAUTHENTICATED
      await expect(
        requireUser({ database: testDb, overrideIdentity: null })
      ).rejects.toMatchObject({
        code: 'UNAUTHENTICATED',
        status: 401,
      });

      expect(
        await getOptionalUser({ database: testDb, overrideIdentity: null })
      ).toBeNull();

      // 2. Normal student USER -> requireUser succeeds without leaking phoneEncrypted, requireRole(['ADMIN']) throws 403
      const studentIdentity = {
        id: DEMO_USERS.minhHust.id,
        email: DEMO_USERS.minhHust.email,
        source: 'local_demo' as const,
      };
      const student = await requireUser({
        database: testDb,
        overrideIdentity: studentIdentity,
      });
      expect(student.username).toBe('minh_bk_k68');
      expect(student.hasPhoneOnFile).toBe(true);
      expect('phoneEncrypted' in student).toBe(false);

      await expect(
        requireRole(['ADMIN', 'MODERATOR'], {
          database: testDb,
          overrideIdentity: studentIdentity,
        })
      ).rejects.toSatisfy(
        (err: unknown) =>
          isDalAuthorizationError(err) &&
          err.code === 'FORBIDDEN' &&
          err.status === 403
      );

      // 3. ADMIN passes requireRole, then immediately gets blocked when banned mid-session in DB
      const adminIdentity = {
        id: DEMO_USERS.adminHanoi.id,
        email: DEMO_USERS.adminHanoi.email,
        source: 'local_demo' as const,
      };
      const adminUser = await requireRole(['ADMIN'], {
        database: testDb,
        overrideIdentity: adminIdentity,
      });
      expect(adminUser.role).toBe('ADMIN');

      await testDb
        .update(schema.users)
        .set({ isBanned: true })
        .where(eq(schema.users.id, DEMO_USERS.adminHanoi.id));

      await expect(
        requireRole(['ADMIN', 'MODERATOR'], {
          database: testDb,
          overrideIdentity: adminIdentity,
        })
      ).rejects.toThrowError(DalAuthorizationError);

      await expect(
        requireRole(['ADMIN', 'MODERATOR'], {
          database: testDb,
          overrideIdentity: adminIdentity,
        })
      ).rejects.toMatchObject({
        code: 'BANNED',
        status: 403,
      });
    } finally {
      await pglite.close();
    }
  });

  it('validates real image magic bytes (WebP, JPEG, PNG, HEIC) and blocks spoofed SVG/EXE/oversized payloads', () => {
    const validWebp = new Uint8Array([
      0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50,
      0x56, 0x50, 0x38, 0x20,
    ]);
    const validJpeg = new Uint8Array([
      0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01,
    ]);
    const validPng = new Uint8Array([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
    ]);
    const validHeic = new Uint8Array([
      0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x68, 0x65, 0x69, 0x63,
    ]);

    expect(detectImageMimeFromMagicBytes(validWebp)).toBe('image/webp');
    expect(detectImageMimeFromMagicBytes(validJpeg)).toBe('image/jpeg');
    expect(detectImageMimeFromMagicBytes(validPng)).toBe('image/png');
    expect(detectImageMimeFromMagicBytes(validHeic)).toBe('image/heic');

    expect(
      validateUploadedImageBytes(validWebp, { declaredMime: 'image/webp' })
    ).toEqual({
      ok: true,
      detectedMime: 'image/webp',
      byteLength: validWebp.byteLength,
    });

    // Reject MP4/MOV ISOBMFF containers (`ftypisom`, `ftypmp42`, `ftypqt  `) spoofed as HEIC
    const spoofedMp4Isom = new Uint8Array([
      0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d,
      0x00, 0x00, 0x02, 0x00,
    ]);
    const spoofedMovQt = new Uint8Array([
      0x00, 0x00, 0x00, 0x14, 0x66, 0x74, 0x79, 0x70, 0x71, 0x74, 0x20, 0x20,
      0x20, 0x05, 0x03, 0x00,
    ]);
    expect(detectImageMimeFromMagicBytes(spoofedMp4Isom)).toBeNull();
    expect(detectImageMimeFromMagicBytes(spoofedMovQt)).toBeNull();
    const mp4Res = validateUploadedImageBytes(spoofedMp4Isom, {
      declaredMime: 'image/heic',
    });
    expect(mp4Res.ok).toBe(false);
    if (!mp4Res.ok) {
      expect(mp4Res.code).toBe('INVALID_MAGIC_BYTES');
    }

    // Reject SVG XSS payload disguised as image/webp
    const svgXss = new TextEncoder().encode(
      '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"></svg>'
    );
    const svgRes = validateUploadedImageBytes(svgXss, {
      declaredMime: 'image/webp',
    });
    expect(svgRes.ok).toBe(false);
    if (!svgRes.ok) {
      expect(svgRes.code).toBe('INVALID_MAGIC_BYTES');
    }

    // Reject MIME mismatch (PNG bytes claiming to be WebP)
    const mismatchRes = validateUploadedImageBytes(validPng, {
      declaredMime: 'image/webp',
    });
    expect(mismatchRes.ok).toBe(false);
    if (!mismatchRes.ok) {
      expect(mismatchRes.code).toBe('MIME_MISMATCH');
    }

    // Reject oversized buffer (> 300KB)
    const oversizedWebp = new Uint8Array(310 * 1024);
    oversizedWebp.set(validWebp, 0);
    const sizeRes = validateUploadedImageBytes(oversizedWebp);
    expect(sizeRes.ok).toBe(false);
    if (!sizeRes.ok) {
      expect(sizeRes.code).toBe('FILE_TOO_LARGE');
    }
  });

  it('preserves portrait 3:4 & landscape 4:3 aspect ratios within 1280px, detects EXIF GPS segments, and revokes Object URLs safely', () => {
    // Portrait textbook photo (3000 x 4000 -> 960 x 1280)
    expect(computeConstrainedDimensions(3000, 4000)).toEqual({
      width: 960,
      height: CLIENT_COMPRESS_MAX_DIMENSION_PX,
    });

    // Landscape smartphone photo (4032 x 3024 -> 1280 x 960)
    expect(computeConstrainedDimensions(4032, 3024)).toEqual({
      width: CLIENT_COMPRESS_MAX_DIMENSION_PX,
      height: 960,
    });

    // JPEG with APP1 Exif header (FF D8 FF E1 len1 len2 'E' 'x' 'i' 'f' 00 00)
    const jpegWithExif = new Uint8Array([
      0xff, 0xd8, 0xff, 0xe1, 0x00, 0x16, 0x45, 0x78, 0x69, 0x66, 0x00, 0x00,
      0x49, 0x49, 0x2a, 0x00,
    ]);
    const cleanWebp = new Uint8Array([
      0x52, 0x49, 0x46, 0x46, 0x14, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50,
      0x56, 0x50, 0x38, 0x20, 0x08, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
    ]);
    expect(hasEmbeddedExifSegment(jpegWithExif)).toBe(true);
    expect(hasEmbeddedExifSegment(cleanWebp)).toBe(false);

    // Managed Object URL lifecycle (idempotent revoke prevents memory leaks)
    const revokeSpy = vi.spyOn(URL, 'revokeObjectURL');
    const managed = createManagedObjectUrl(
      new Blob([cleanWebp], { type: 'image/webp' })
    );
    expect(managed.url.startsWith('blob:')).toBe(true);
    managed.revoke();
    managed.revoke();
    expect(revokeSpy).toHaveBeenCalledTimes(1);
    revokeSpy.mockRestore();
  });

  it('verifies all 16 local demo images on disk (magic bytes, <200KB, zero EXIF) and upgrades stale DB rows via seed onConflictDoUpdate', async () => {
    const uniqueImageUrls = Array.from(
      new Set(
        Object.values(SEED_IMAGE_BY_LISTING_SLUG).map((item) => item.url)
      )
    );
    expect(uniqueImageUrls.length).toBeGreaterThanOrEqual(12);

    for (const relUrl of uniqueImageUrls) {
      const diskPath = path.resolve(
        process.cwd(),
        'public',
        relUrl.replace(/^\//, '')
      );
      expect(fs.existsSync(diskPath), `Missing demo image: ${diskPath}`).toBe(
        true
      );
      const rawBytes = new Uint8Array(fs.readFileSync(diskPath));
      const check = validateUploadedImageBytes(rawBytes, {
        declaredMime: 'image/jpeg',
        maxBytes: 200 * 1024,
      });
      expect(check.ok, `Invalid demo image bytes at ${relUrl}`).toBe(true);
      expect(hasEmbeddedExifSegment(rawBytes)).toBe(false);
    }

    const pglite = new PGlite({ extensions: { pg_trgm, unaccent } });
    try {
      await applyMigrationsToPglite(pglite);
      const testDb = drizzle(pglite, { schema }) as unknown as AppDatabase;
      await seedDatabase(testDb);

      // Simulate legacy local DB state where images were empty [] and searchText lacked campus alias
      await testDb
        .update(schema.listings)
        .set({ images: [], searchText: 'stale legacy text' })
        .where(
          eq(
            schema.listings.slug,
            'giai-tich-1-mi1111-dai-hoc-bach-khoa-ha-noi'
          )
        );

      // Re-run seedDatabase -> onConflictDoUpdate must backfill images & normalized searchText in-place
      await seedDatabase(testDb);

      const upgraded = await testDb
        .select()
        .from(schema.listings)
        .where(
          eq(
            schema.listings.slug,
            'giai-tich-1-mi1111-dai-hoc-bach-khoa-ha-noi'
          )
        );
      expect(upgraded[0]?.images).toHaveLength(1);
      expect(upgraded[0]?.images[0]?.url).toBe(
        '/images/demo/giai-tich-bach-khoa.jpg'
      );
      expect(upgraded[0]?.searchText).toContain('mi1111');
      expect(upgraded[0]?.searchText).toContain('bach khoa');
    } finally {
      await pglite.close();
    }
  });
});
