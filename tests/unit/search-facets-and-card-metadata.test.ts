import { PGlite } from '@electric-sql/pglite';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import { unaccent } from '@electric-sql/pglite/contrib/unaccent';
import { drizzle } from 'drizzle-orm/pglite';
import { describe, expect, it } from 'vitest';
import type { AppDatabase } from '@/db';
import { applyMigrationsToPglite } from '@/db/migrate-runner';
import * as schema from '@/db/schema';
import { seedDatabase } from '@/db/seed';
import { QUICK_RADIUS_ANCHOR_SLUGS } from '@/lib/constants/academics';
import {
  CATEGORY_BY_SLUG,
  STOREFRONT_SUBNAV_CATEGORIES,
} from '@/lib/constants/categories';
import { getLandmarkDistrictBySlug } from '@/lib/constants/hanoi';
import { formatLandmarkCardShortName } from '@/lib/constants/locations';
import {
  getSearchFacetCounts,
  searchListings,
} from '@/services/search.service';

describe('Task 2 — Faceted District Counts, Category Hygiene & Card Location Labels', () => {
  it('computes accurate faceted district counts matching active filters (excluding district) and reclassifies Khay đựng tài liệu out of Giáo trình ĐH', async () => {
    const pglite = new PGlite({ extensions: { pg_trgm, unaccent } });
    try {
      await applyMigrationsToPglite(pglite);
      const testDb = drizzle(pglite, { schema }) as unknown as AppDatabase;
      await seedDatabase(testDb);

      // 1. Khay đựng tài liệu đã được tách khỏi Giáo trình ĐH sang Dụng cụ & Casio
      const textbooksRes = await searchListings(
        { categorySlug: 'giao-trinh-dai-hoc', limit: 50 },
        testDb
      );
      expect(
        textbooksRes.items.some(
          (it) => it.slug === 'combo-cg-4-tang-0d-khay-dung-tai-lieu-3-ngan'
        )
      ).toBe(false);

      const toolsRes = await searchListings(
        { categorySlug: 'dung-cu-hoc-tap-casio', limit: 50 },
        testDb
      );
      expect(
        toolsRes.items.some(
          (it) => it.slug === 'combo-cg-4-tang-0d-khay-dung-tai-lieu-3-ngan'
        )
      ).toBe(true);

      // 2. Faceted district counts khi lọc Giáo trình ĐH: tổng các quận khớp đúng số kết quả (không phải tổng toàn sàn 26 tin)
      const textbookFacets = await getSearchFacetCounts(
        { categorySlug: 'giao-trinh-dai-hoc' },
        testDb
      );
      const sumDistricts = Object.values(textbookFacets.districtCounts).reduce(
        (acc, n) => acc + n,
        0
      );
      expect(sumDistricts).toBe(textbookFacets.totalAllDistricts);
      expect(textbookFacets.totalMatched).toBe(textbooksRes.items.length);
      expect(textbookFacets.totalAllDistricts).toBe(textbooksRes.items.length);
      expect(textbookFacets.totalAllDistricts).toBeLessThan(10);

      // 3. Khi chọn thêm district = HAI_BA_TRUNG: districtCounts vẫn giữ nguyên (loại trừ chính district) nhưng totalMatched khớp đúng quận đã chọn
      const hbtTextbooks = await searchListings(
        {
          categorySlug: 'giao-trinh-dai-hoc',
          district: 'HAI_BA_TRUNG',
          limit: 50,
        },
        testDb
      );
      const hbtFacets = await getSearchFacetCounts(
        {
          categorySlug: 'giao-trinh-dai-hoc',
          district: 'HAI_BA_TRUNG',
        },
        testDb
      );
      expect(hbtFacets.districtCounts).toEqual(textbookFacets.districtCounts);
      expect(hbtFacets.totalMatched).toBe(hbtTextbooks.items.length);
      expect(hbtFacets.districtCounts['HAI_BA_TRUNG']).toBe(
        hbtTextbooks.items.length
      );

      // 4. Kết hợp thêm điều kiện price + condition + edu + query
      const filtered = await searchListings(
        {
          categorySlug: 'giao-trinh-dai-hoc',
          condition: 'LIKE_NEW',
          maxPriceVnd: 60_000,
          onlyEduVerified: true,
          limit: 50,
        },
        testDb
      );
      const filteredFacets = await getSearchFacetCounts(
        {
          categorySlug: 'giao-trinh-dai-hoc',
          condition: 'LIKE_NEW',
          maxPriceVnd: 60_000,
          onlyEduVerified: true,
        },
        testDb
      );
      const filteredSum = Object.values(filteredFacets.districtCounts).reduce(
        (acc, n) => acc + n,
        0
      );
      expect(filteredSum).toBe(filtered.items.length);
      expect(filteredFacets.totalMatched).toBe(filtered.items.length);

      // 5. Lọc theo bán kính quanh Bách Khoa (3km) -> totalMatched khớp chính xác kết quả trong bán kính
      const radiusRes = await searchListings(
        {
          categorySlug: 'giao-trinh-dai-hoc',
          originLandmarkId: 'dh-bach-khoa-hust',
          radiusKm: 3,
          sort: 'nearest',
          limit: 50,
        },
        testDb
      );
      const radiusFacets = await getSearchFacetCounts(
        {
          categorySlug: 'giao-trinh-dai-hoc',
          originLandmarkId: 'dh-bach-khoa-hust',
          radiusKm: 3,
        },
        testDb
      );
      expect(radiusFacets.totalMatched).toBe(radiusRes.items.length);
      expect(radiusFacets.totalAllDistricts).toBe(textbooksRes.items.length);
    } finally {
      await pglite.close();
    }
  });

  it('standardizes school short names, maps landmark slugs to Hanoi districts, and hides >50cc motorcycles from default student categories', () => {
    expect(formatLandmarkCardShortName('Bách Khoa')).toBe('ĐH Bách Khoa');
    expect(formatLandmarkCardShortName('Luật HLU')).toBe('ĐH Luật HN');
    expect(formatLandmarkCardShortName('FPT Hòa Lạc')).toBe('FPT Hòa Lạc');
    expect(formatLandmarkCardShortName('ĐHQG Xuân Thủy')).toBe('ĐHQG Xuân Thủy');

    for (const anchor of QUICK_RADIUS_ANCHOR_SLUGS) {
      expect(getLandmarkDistrictBySlug(anchor.slug)).toBe(anchor.district);
    }

    expect(
      CATEGORY_BY_SLUG['phuong-tien-dang-ky-18-plus']?.showInStorefrontNav
    ).toBe(false);
    expect(
      STOREFRONT_SUBNAV_CATEGORIES.some(
        (cat) => cat.slug === 'phuong-tien-dang-ky-18-plus'
      )
    ).toBe(false);
  });
});
