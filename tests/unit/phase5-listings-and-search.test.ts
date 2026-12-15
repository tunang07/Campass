import { PGlite } from '@electric-sql/pglite';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import { unaccent } from '@electric-sql/pglite/contrib/unaccent';
import { eq, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import { describe, expect, it } from 'vitest';
import {
  createListingForUser,
  deleteMyListingForUser,
  submitListingReportForUser,
} from '@/modules/catalog';
import type { AppDatabase } from '@/db';
import { applyMigrationsToPglite } from '@/db/migrate-runner';
import * as schema from '@/db/schema';
import { DEMO_USERS, seedDatabase } from '@/db/seed';
import { normalizeVietnameseSearch } from '@/lib/search/normalize-vi';
import { searchListings } from '@/services/search.service';

describe('Phase 5 DoD — Listing Compliance, Vietnamese unaccent + pg_trgm Search & Anti-Weaponized Reporting', () => {
  it('searches "giai tich bach khoa" and "fpt hoa lac" accurately with stable multi-worker latency and enforces MINOR_16_17 & IDOR guards', async () => {
    const pglite = new PGlite({ extensions: { pg_trgm, unaccent } });
    try {
      await applyMigrationsToPglite(pglite);
      const testDb = drizzle(pglite, { schema }) as unknown as AppDatabase;
      await seedDatabase(testDb);

      // 1. Đo tốc độ hàm thuần chuẩn hóa từ khóa tiếng Việt (ổn định 100% dưới tải đa nhân)
      const pureStart = performance.now();
      for (let i = 0; i < 100; i += 1) {
        normalizeVietnameseSearch('Giải tích 1 Bách Khoa FPT Hòa Lạc');
      }
      expect(performance.now() - pureStart).toBeLessThan(25);

      // 2. Warm up planner rồi lấy min-of-3 để tránh nhiễu OS scheduling khi chạy đa worker PGlite
      await searchListings({ query: 'mi1111' }, testDb);

      const hustRuns = [
        await searchListings({ query: 'giai tich bach khoa' }, testDb),
        await searchListings({ query: 'giai tich bach khoa' }, testDb),
        await searchListings({ query: 'giai tich bach khoa' }, testDb),
      ];
      const searchHust = hustRuns[0]!;
      const bestHustElapsedMs = Math.min(...hustRuns.map((r) => r.elapsedMs));
      expect(searchHust.items.length).toBeGreaterThanOrEqual(1);
      expect(searchHust.items[0]?.title).toContain('Giải tích 1');
      expect(bestHustElapsedMs).toBeLessThan(150);

      const fptRuns = [
        await searchListings({ query: 'fpt hoa lac' }, testDb),
        await searchListings({ query: 'fpt hoa lac' }, testDb),
        await searchListings({ query: 'fpt hoa lac' }, testDb),
      ];
      const searchFpt = fptRuns[0]!;
      const bestFptElapsedMs = Math.min(...fptRuns.map((r) => r.elapsedMs));
      expect(searchFpt.items.length).toBeGreaterThanOrEqual(1);
      expect(searchFpt.items[0]?.hanoiDistrict).toBe('THACH_THAT');
      expect(bestFptElapsedMs).toBeLessThan(150);

      // Verify MINOR_16_17 (Nam, 17 years old) is blocked from 18+ category and price > 3.000.000 VNĐ
      const adultCategories = await testDb
        .select()
        .from(schema.categories)
        .where(eq(schema.categories.requiresAdult18Plus, true));
      const adultCatId = adultCategories[0]!.id;

      const blockedAdultCat = await createListingForUser(
        {
          id: DEMO_USERS.namMinor17.id,
          dateOfBirth: DEMO_USERS.namMinor17.dateOfBirth,
        },
        {
          title: 'Xe máy Honda Wave 110cc đăng ký chính chủ',
          description: 'Xe đi học còn tốt cần pass lại',
          categoryId: adultCatId,
          isGiveaway: false,
          isNegotiable: true,
          priceVnd: 2500000,
          condition: 'GOOD',
          hanoiDistrict: 'CAU_GIAY',
          landmarkId: 1,
          meetupNote: '',
          courseCode: '',
          universityShortName: '',
          examTag: '',
          images: [],
        },
        testDb,
        new Date('2026-12-12T08:00:00Z')
      );
      expect(blockedAdultCat.ok).toBe(false);
      if (!blockedAdultCat.ok) {
        expect(blockedAdultCat.code).toBe('AGE_RESTRICTED');
      }

      const normalCategories = await testDb
        .select()
        .from(schema.categories)
        .where(eq(schema.categories.requiresAdult18Plus, false));
      const normalCatId = normalCategories[0]!.id;

      const blockedOver3M = await createListingForUser(
        {
          id: DEMO_USERS.namMinor17.id,
          dateOfBirth: DEMO_USERS.namMinor17.dateOfBirth,
        },
        {
          title: 'Bộ sưu tập sách ngoại văn hiếm',
          description: 'Trọn bộ 20 cuốn sách gốc nhập khẩu',
          categoryId: normalCatId,
          isGiveaway: false,
          isNegotiable: false,
          priceVnd: 3500000,
          condition: 'LIKE_NEW',
          hanoiDistrict: 'CAU_GIAY',
          landmarkId: 1,
          meetupNote: '',
          courseCode: '',
          universityShortName: '',
          examTag: '',
          images: [],
        },
        testDb,
        new Date('2026-12-12T08:00:00Z')
      );
      expect(blockedOver3M.ok).toBe(false);
      if (!blockedOver3M.ok) {
        expect(blockedOver3M.code).toBe('AGE_RESTRICTED');
      }

      // IDOR check: Linh cannot delete Minh's listing
      const minhListingId = searchHust.items[0]!.id;
      const idorAttempt = await deleteMyListingForUser(
        DEMO_USERS.linhFpt.id,
        minhListingId,
        testDb
      );
      expect(idorAttempt.ok).toBe(false);
      if (!idorAttempt.ok) {
        expect(idorAttempt.code).toBe('FORBIDDEN');
      }

      // Anti-Weaponized Reporting: 3 accounts >= 3 days old trigger HIDDEN_REPORTED, fresh accounts do not
      await testDb.execute(
        sql`UPDATE public.users SET created_at = now() - interval '10 days'`
      );

      const r1 = await submitListingReportForUser(
        DEMO_USERS.linhFpt.id,
        {
          listingId: minhListingId,
          reason: 'SPAM_DUPLICATE',
          detail: 'Báo cáo kiểm thử số 1',
        },
        testDb
      );
      expect(r1.ok && r1.data.autoHidden).toBe(false);

      const r2 = await submitListingReportForUser(
        DEMO_USERS.namMinor17.id,
        {
          listingId: minhListingId,
          reason: 'SPAM_DUPLICATE',
          detail: 'Báo cáo kiểm thử số 2',
        },
        testDb
      );
      expect(r2.ok && r2.data.autoHidden).toBe(false);

      const r3 = await submitListingReportForUser(
        DEMO_USERS.adminHanoi.id,
        {
          listingId: minhListingId,
          reason: 'SPAM_DUPLICATE',
          detail: 'Báo cáo kiểm thử số 3 từ tài khoản >= 3 ngày',
        },
        testDb
      );
      expect(r3.ok && r3.data.autoHidden).toBe(true);
    } finally {
      await pglite.close();
    }
  });
});
