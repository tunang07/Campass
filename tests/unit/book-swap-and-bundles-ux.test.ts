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
  BUNDLE_AREA_FILTER_OPTIONS,
  computeBundlePricingSummary,
  filterBundlesByArea,
} from '@/lib/bundles/pricing';
import {
  CURATED_FEATURED_BOOK_SENIORS,
  resolveCourseInputToCode,
  searchHanoiCourses,
} from '@/lib/constants/academics';
import { findBookSwapMatches, listFeaturedBookSeniors } from '@/modules/books';
import { listActiveBundles } from '@/modules/bundles';

describe('Task 3 — Book Swap Autocomplete/Cold-Start & Room-Clearing Bundles UX', () => {
  it('supports course name, student slang, and course code search with university prioritization', () => {
    // 1. Gõ tên môn đầy đủ ("Giải tích 1") -> ưu tiên đúng mã theo trường đang chọn
    const hustByName = searchHanoiCourses({
      query: 'Giải tích 1',
      universityCode: 'HUST',
    });
    expect(hustByName[0]?.course.code).toBe('MI1111');

    const vnuByName = searchHanoiCourses({
      query: 'Giải tích 1',
      universityCode: 'VNU',
    });
    expect(vnuByName[0]?.course.code).toBe('MAT1041');

    // 2. Gõ tiếng lóng ("gt1", "ctdl", "ktvm", "prf") -> khớp chính xác
    expect(resolveCourseInputToCode('gt1', 'HUST')).toBe('MI1111');
    expect(resolveCourseInputToCode('gt1', 'FPTU')).toBe('MAE101');
    expect(resolveCourseInputToCode('ctdl', 'HUST')).toBe('IT3011');
    expect(resolveCourseInputToCode('ktvm', 'NEU')).toBe('KHMI1101');
    expect(resolveCourseInputToCode('prf', 'FPTU')).toBe('PRF192');

    // 3. Loại trừ các mã đã chọn thành tag chip
    const excluded = searchHanoiCourses({
      query: 'gt1',
      universityCode: 'HUST',
      excludeCodes: ['MI1111'],
    });
    expect(excluded.some((m) => m.course.code === 'MI1111')).toBe(false);

    // 4. Dữ liệu gợi ý đàn anh sẵn sách có đầy đủ thông tin cốt lõi
    expect(CURATED_FEATURED_BOOK_SENIORS.length).toBeGreaterThanOrEqual(12);
    for (const senior of CURATED_FEATURED_BOOK_SENIORS) {
      expect(senior.isEduVerified).toBe(true);
      expect(senior.highlightedCourseCodes.length).toBeGreaterThanOrEqual(3);
      expect(senior.safeSpotShortName.length).toBeGreaterThan(3);
    }
  });

  it('computes retail vs all-in bundle savings and filters bundles by Hanoi campus area', () => {
    // 1. Giá trọn bộ tường minh: Tổng mua lẻ 335.000đ -> Ôm trọn combo 280.000đ (Tiết kiệm 55k)
    const cauGiayDeal = computeBundlePricingSummary({
      remainingReferencePriceVnd: 335_000,
      bundleDiscountNote:
        'Ôm trọn combo 280.000đ (tiết kiệm 55.000đ) + tặng khay tài liệu 3 ngăn & 10 móc áo!',
      remainingActiveCount: 4,
    });
    expect(cauGiayDeal.hasAllInDeal).toBe(true);
    expect(cauGiayDeal.retailTotalVnd).toBe(335_000);
    expect(cauGiayDeal.allInPriceVnd).toBe(280_000);
    expect(cauGiayDeal.savingsVnd).toBe(55_000);
    expect(cauGiayDeal.savingsShortLabel).toBe('55k');

    // 2. Ghi chú giảm trực tiếp tiền mặt ("giảm ngay 50.000đ")
    const hoaLacDeal = computeBundlePricingSummary({
      remainingReferencePriceVnd: 555_000,
      bundleDiscountNote:
        'Ưu đãi sinh viên khóa dưới: lấy từ 3 món trở lên giảm ngay 50.000đ và tặng thêm ổ cắm điện 4 lỗ.',
      remainingActiveCount: 5,
    });
    expect(hoaLacDeal.hasAllInDeal).toBe(true);
    expect(hoaLacDeal.allInPriceVnd).toBe(505_000);
    expect(hoaLacDeal.savingsShortLabel).toBe('50k');

    // 3. Ghi chú giảm % ("giảm 15%")
    const pctDeal = computeBundlePricingSummary({
      remainingReferencePriceVnd: 400_000,
      bundleDiscountNote: 'Ôm hết giảm 15% cho sinh viên cùng trường',
      remainingActiveCount: 3,
    });
    expect(pctDeal.hasAllInDeal).toBe(true);
    expect(pctDeal.allInPriceVnd).toBe(340_000);
    expect(pctDeal.savingsShortLabel).toBe('60k');

    // 4. Không có ưu đãi giảm tiền hoặc chỉ còn 1 món -> không hiển thị giá trọn gói ảo
    const noDeal = computeBundlePricingSummary({
      remainingReferencePriceVnd: 200_000,
      bundleDiscountNote: 'Tặng kèm móc treo đồ',
      remainingActiveCount: 3,
    });
    expect(noDeal.hasAllInDeal).toBe(false);
    expect(noDeal.allInPriceVnd).toBeNull();

    // 5. Đủ 8 chip khu vực chuẩn đồng bộ SSOT Campus Clusters & lọc chính xác
    expect(BUNDLE_AREA_FILTER_OPTIONS.map((o) => o.label)).toEqual([
      'Tất cả',
      'Bách - Kinh - Xây',
      'Cầu Giấy',
      'FPT Hòa Lạc',
      'Chùa Láng – Đống Đa',
      'Thanh Xuân',
      'Hà Đông',
      'Gia Lâm',
    ]);

    const mockBundles = [
      { id: '1', hanoiDistrict: 'HAI_BA_TRUNG' as const },
      { id: '2', hanoiDistrict: 'CAU_GIAY' as const },
      { id: '3', hanoiDistrict: 'THACH_THAT' as const },
    ];
    expect(filterBundlesByArea(mockBundles, 'all')).toHaveLength(3);
    expect(filterBundlesByArea(mockBundles, 'bach-kinh-xay')).toHaveLength(1);
    expect(filterBundlesByArea(mockBundles, 'cau-giay')).toHaveLength(1);
    expect(filterBundlesByArea(mockBundles, 'hoa-lac')).toHaveLength(1);
    expect(filterBundlesByArea(mockBundles, 'dong-da')).toHaveLength(0);
    expect(filterBundlesByArea(mockBundles, 'ha-dong')).toHaveLength(0);
  });

  it('seeds authentic student author @linh_ulis_k66 on Cau Giay bundle and indexes HUST courses for book-swap', async () => {
    const pglite = new PGlite({ extensions: { pg_trgm, unaccent } });
    try {
      await applyMigrationsToPglite(pglite);
      const testDb = drizzle(pglite, { schema }) as unknown as AppDatabase;
      await seedDatabase(testDb);

      // 1. Không còn combo nào hiển thị tác giả @campass_admin
      const activeBundles = await listActiveBundles(testDb);
      expect(activeBundles.length).toBeGreaterThanOrEqual(3);
      expect(
        activeBundles.some((b) => b.sellerUsername === 'campass_admin')
      ).toBe(false);

      const cauGiayBundle = activeBundles.find(
        (b) => b.slug === 'combo-don-tro-ngo-175-xuan-thuy-cau-giay-4-mon'
      );
      expect(cauGiayBundle).toBeDefined();
      expect(cauGiayBundle?.sellerUsername).toBe('linh_ulis_k66');
      expect(cauGiayBundle?.sellerIsEduVerified).toBe(true);
      expect(cauGiayBundle?.remainingReferencePriceVnd).toBe(335_000);

      const pricing = computeBundlePricingSummary({
        remainingReferencePriceVnd: cauGiayBundle!.remainingReferencePriceVnd,
        bundleDiscountNote: cauGiayBundle!.bundleDiscountNote,
        remainingActiveCount: cauGiayBundle!.remainingActiveCount,
      });
      expect(pricing.hasAllInDeal).toBe(true);
      expect(pricing.allInPriceVnd).toBe(280_000);
      expect(pricing.savingsShortLabel).toBe('55k');

      // 2. listFeaturedBookSeniors & findBookSwapMatches trả về đàn anh thực @minh_bk_k68 với 3 mã môn HUST
      const seniors = await listFeaturedBookSeniors(testDb);
      const hustSenior = seniors.find(
        (s) => s.universityCode === 'HUST' && s.username === 'minh_bk_k68'
      );
      expect(hustSenior).toBeDefined();
      expect(hustSenior?.booksCount).toBe(3);
      expect(hustSenior?.highlightedCourseCodes).toEqual(
        expect.arrayContaining(['MI1111', 'IT3011', 'PH1110'])
      );

      const matches = await findBookSwapMatches(testDb, {
        universityCode: 'HUST',
        neededCourseCodes: ['MI1111', 'MI1141', 'PH1110', 'IT3011'],
      });
      expect(matches.sellerBundles.length).toBeGreaterThanOrEqual(1);
      expect(matches.sellerBundles[0]?.seller.username).toBe('minh_bk_k68');
      expect(matches.sellerBundles[0]?.matchedCoursesCount).toBe(3);
      expect(matches.sellerBundles[0]?.requestedCoursesCount).toBe(4);
    } finally {
      await pglite.close();
    }
  });
});
