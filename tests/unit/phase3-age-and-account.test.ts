import { PGlite } from '@electric-sql/pglite';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import { unaccent } from '@electric-sql/pglite/contrib/unaccent';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import { describe, expect, it } from 'vitest';
import {
  completeOnboardingForIdentity,
  eraseAccountPiiInDatabase,
} from '@/modules/identity';
import { dispatchPendingOutboxBatch } from '@/modules/outbox';
import type { AppDatabase } from '@/db';
import { applyMigrationsToPglite } from '@/db/migrate-runner';
import * as schema from '@/db/schema';
import { seedDatabase } from '@/db/seed';
import {
  evaluateDynamicAgeTier,
  isMeetupTimeSafeForMinor,
} from '@/lib/age-guard';
import {
  buildUserPhoneAad,
  decryptSensitiveText,
} from '@/lib/crypto';
import {
  clearDeletedImageKitAuditForTesting,
  getDeletedImageKitFileIdsForTesting,
} from '@/modules/media';

describe('Phase 3 DoD — Dynamic Age Gate (Asia/Ho_Chi_Minh), v1: Phone Encryption & Right to Erasure', () => {
  it('evaluates dynamic age accurately across UTC vs Asia/Ho_Chi_Minh birthday boundary', () => {
    // 2026-12-12 18:30:00 UTC is ALREADY 2026-12-13 01:30:00 in Asia/Ho_Chi_Minh (+07:00)!
    const vietnamDec13Instant = new Date('2026-12-12T18:30:00.000Z');

    // Student born 2008-12-13 turns 18 at 00:00 Vietnam time on Dec 13 -> ADULT_18_PLUS!
    expect(evaluateDynamicAgeTier('2008-12-13', vietnamDec13Instant)).toBe(
      'ADULT_18_PLUS'
    );

    // Student born 2008-12-14 is still 17 -> MINOR_16_17
    expect(evaluateDynamicAgeTier('2008-12-14', vietnamDec13Instant)).toBe(
      'MINOR_16_17'
    );

    // Child born 2011-05-01 is 15 -> UNDER_16 (100% rejected)
    expect(evaluateDynamicAgeTier('2011-05-01', vietnamDec13Instant)).toBe(
      'UNDER_16'
    );
  });

  it('enforces 07:00 - 19:00 Vietnam meetup hours for 16-17 minors', () => {
    // 01:00 UTC = 08:00 Vietnam -> safe
    expect(isMeetupTimeSafeForMinor(new Date('2026-12-15T01:00:00.000Z'))).toBe(true);
    // 13:30 UTC = 20:30 Vietnam -> unsafe (> 19:00)
    expect(isMeetupTimeSafeForMinor(new Date('2026-12-15T13:30:00.000Z'))).toBe(false);
  });

  it('rejects UNDER_16 onboarding 100%, stores phone with v1: prefix, and erases PII + ImageKit files on deletion', async () => {
    const pglite = new PGlite({ extensions: { pg_trgm, unaccent } });
    try {
      await applyMigrationsToPglite(pglite);
      const testDb = drizzle(pglite, { schema }) as unknown as AppDatabase;
      await seedDatabase(testDb);

      const refNow = new Date('2026-12-12T08:00:00.000Z');

      // 1. UNDER_16 must be rejected 100%
      const under16Id = '44444444-4444-4444-8444-444444444444';
      const rejected = await completeOnboardingForIdentity(
        { id: under16Id, email: 'kid15@example.com' },
        {
          username: 'kid_15_hn',
          fullName: 'Em Học Sinh 15 Tuổi',
          dateOfBirth: '2011-09-01',
          persona: 'HIGH_SCHOOL_STUDENT',
          hanoiDistrict: 'CAU_GIAY',
          primaryLandmarkId: 1,
          rawPhone: '0981234567',
          acceptTerms: true,
        },
        testDb,
        refNow
      );
      expect(rejected.ok).toBe(false);
      if (!rejected.ok) {
        expect(rejected.code).toBe('AGE_RESTRICTED');
      }

      const dbUnder16 = await testDb
        .select()
        .from(schema.users)
        .where(eq(schema.users.id, under16Id));
      expect(dbUnder16).toHaveLength(0);

      // 2. 17-year-old student onboarded -> phone stored in DB with v1: prefix
      const validId = '55555555-5555-4555-8555-555555555555';
      const accepted = await completeOnboardingForIdentity(
        { id: validId, email: 'lan.cva@example.com' },
        {
          username: 'lan_cva_17',
          fullName: 'Phạm Ngọc Lan',
          dateOfBirth: '2009-03-20',
          persona: 'HIGH_SCHOOL_STUDENT',
          hanoiDistrict: 'TAY_HO',
          primaryLandmarkId: 1,
          rawPhone: '+84 976 543 210',
          acceptTerms: true,
        },
        testDb,
        refNow
      );
      expect(accepted.ok).toBe(true);

      const storedRows = await testDb
        .select()
        .from(schema.users)
        .where(eq(schema.users.id, validId));
      const storedUser = storedRows[0]!;
      expect(storedUser.phoneEncrypted).toBeTruthy();
      expect(storedUser.phoneEncrypted?.startsWith('v1:')).toBe(true);
      expect(storedUser.phoneEncrypted).not.toContain('976543210');
      expect(
        decryptSensitiveText(storedUser.phoneEncrypted!, {
          aad: buildUserPhoneAad(validId),
        })
      ).toBe('0976543210');

      // Insert a listing with an ImageKit fileId to verify cleanup upon permanent account deletion
      await testDb.insert(schema.listings).values({
        sellerId: validId,
        categoryId: 1,
        title: 'Sách Ôn thi Toán CVA',
        searchText: 'sach on thi toan cva',
        slug: 'sach-on-thi-toan-cva-test',
        description: 'Sách còn mới',
        priceVnd: 50000,
        hanoiDistrict: 'TAY_HO',
        landmarkId: 1,
        images: [
          {
            url: 'https://ik.imagekit.io/campass/book1.webp',
            fileId: 'ik_file_orphan_001',
            width: 800,
            height: 600,
          },
        ],
      });

      clearDeletedImageKitAuditForTesting();
      const eraseRes = await eraseAccountPiiInDatabase(validId, testDb);
      expect(eraseRes.deletedImageCount).toBe(1);
      await dispatchPendingOutboxBatch(testDb);
      expect(getDeletedImageKitFileIdsForTesting()).toContain('ik_file_orphan_001');

      const afterErase = (
        await testDb
          .select()
          .from(schema.users)
          .where(eq(schema.users.id, validId))
      )[0]!;
      expect(afterErase.phoneEncrypted).toBeNull();
      expect(afterErase.eduEmail).toBeNull();
      expect(afterErase.fullName).toBe('Thành viên đã xóa tài khoản');
      expect(afterErase.email).toContain('@anonymized.campass.local');
      expect(afterErase.deletedAt).not.toBeNull();
    } finally {
      await pglite.close();
    }
  });
});
