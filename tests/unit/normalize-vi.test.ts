import { PGlite } from '@electric-sql/pglite';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import { unaccent } from '@electric-sql/pglite/contrib/unaccent';
import { drizzle } from 'drizzle-orm/pglite';
import { describe, expect, it } from 'vitest';
import type { AppDatabase } from '@/db';
import { applyMigrationsToPglite } from '@/db/migrate-runner';
import * as schema from '@/db/schema';
import { seedDatabase } from '@/db/seed';
import {
  buildNormalizedListingSearchText,
  escapeSqlLikeToken,
  normalizeVietnameseSearch,
  tokenizeVietnameseSearchQuery,
} from '@/lib/search/normalize-vi';
import { searchListings } from '@/services/search.service';

describe('Phase 0 — Vietnamese Accent-Insensitive Search & Hanoi Campus Alias Normalization', () => {
  it('strips Vietnamese accents (including đ/Đ), punctuation, and expands Hanoi university aliases', () => {
    expect(normalizeVietnameseSearch('Giải tích 1 BK')).toBe(
      'giai tich 1 bach khoa'
    );
    expect(normalizeVietnameseSearch('Đèn học Rạng Đông — ĐHQGHN!')).toBe(
      'den hoc rang dong quoc gia'
    );
    expect(normalizeVietnameseSearch('Quạt cây KTQD / NEU')).toBe(
      'quat cay kinh te quoc dan kinh te quoc dan'
    );
    expect(normalizeVietnameseSearch('Bàn gấp gỗ XD')).toBe(
      'ban gap go xay dung'
    );
    expect(normalizeVietnameseSearch('Sách IELTS QGHN')).toBe(
      'sach ielts quoc gia'
    );
    expect(normalizeVietnameseSearch('  Casio   FX-580VN X  ')).toBe(
      'casio fx 580vn x'
    );
  });

  it('preserves single-digit/character academic volume tokens and escapes SQL LIKE wildcards', () => {
    expect(tokenizeVietnameseSearchQuery('giai tich 1 bk')).toEqual([
      'giai',
      'tich',
      '1',
      'bach',
      'khoa',
    ]);
    expect(tokenizeVietnameseSearchQuery('Lập trình C IT3011')).toEqual([
      'lap',
      'trinh',
      'c',
      'it3011',
    ]);
    expect(escapeSqlLikeToken('100%_off\\deal')).toBe('100\\%\\_off\\\\deal');
  });

  it('builds comprehensive normalized search text combining title, courseCode, school, district, category, and snippet', () => {
    const searchNormalized = buildNormalizedListingSearchText({
      title: 'Combo Giáo trình Giải tích 1 (MI1111)',
      courseCode: 'MI1111',
      schoolName: 'BKHN',
      landmarkName: 'Đại học Bách khoa Hà Nội (HUST)',
      districtLabel: 'Quận Hai Bà Trưng',
      categoryName: 'Giáo trình & Tài liệu Đại học',
      description: 'Sách chính hãng NXB Bách Khoa mới 95%, tặng đề thi giữa kỳ.',
    });

    expect(searchNormalized).toContain('giai');
    expect(searchNormalized).toContain('tich');
    expect(searchNormalized).toContain('1');
    expect(searchNormalized).toContain('mi1111');
    expect(searchNormalized).toContain('bach');
    expect(searchNormalized).toContain('khoa');
    expect(searchNormalized).toContain('bkhn');
    expect(searchNormalized).toContain('hust');
    expect(searchNormalized).toContain('hai');
    expect(searchNormalized).toContain('trung');
  });

  it('executes order-independent AND token ILIKE search accurately on PGlite for student shorthand queries', async () => {
    const pglite = new PGlite({ extensions: { pg_trgm, unaccent } });
    try {
      await applyMigrationsToPglite(pglite);
      const testDb = drizzle(pglite, { schema }) as unknown as AppDatabase;
      await seedDatabase(testDb);

      // 1. "giai tich 1 bk" & reversed word order "bk giai tich 1"
      const gt1 = await searchListings({ query: 'giai tich 1 bk' }, testDb);
      expect(gt1.items.length).toBeGreaterThanOrEqual(1);
      expect(gt1.items[0]?.slug).toBe(
        'giai-tich-1-mi1111-dai-hoc-bach-khoa-ha-noi'
      );

      const gt1Reversed = await searchListings(
        { query: 'bk giai tich 1' },
        testDb
      );
      expect(gt1Reversed.items.map((i) => i.slug)).toContain(
        'giai-tich-1-mi1111-dai-hoc-bach-khoa-ha-noi'
      );

      // 2. "casio 580" matches "FX-580VN X"
      const casio = await searchListings({ query: 'casio 580' }, testDb);
      expect(casio.items.map((i) => i.slug)).toContain(
        'may-tinh-casio-fx-580vn-x-on-thi-thptqg-hsa-cau-giay'
      );

      // 3. "quat senko ktqd" matches Senko fan at NEU
      const fanNeu = await searchListings({ query: 'quat senko ktqd' }, testDb);
      expect(fanNeu.items.map((i) => i.slug)).toContain(
        'quat-cay-senko-3-toc-do-em-mat-ktx-neu'
      );

      // 4. "ban gap xd" matches folding desk at HUCE (Xây Dựng)
      const deskXd = await searchListings({ query: 'ban gap xd' }, testDb);
      expect(deskXd.items.map((i) => i.slug)).toContain(
        'ban-hoc-gap-gon-chan-thep-60x40-xay-dung'
      );

      // 5. "ielts qghn" matches IELTS books at VNU (ĐHQGHN)
      const ieltsVnu = await searchListings({ query: 'ielts qghn' }, testDb);
      expect(ieltsVnu.items.map((i) => i.slug)).toContain(
        'sach-cambridge-ielts-academic-va-giao-trinh-kinh-te-vi-mo-neu'
      );
    } finally {
      await pglite.close();
    }
  });
});
