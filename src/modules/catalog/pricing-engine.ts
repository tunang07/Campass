import 'server-only';

import { metric } from '@vercel/functions';
import { eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db, extractQueryRows, type AppDatabase } from '@/db';
import { categories, listingConditionEnum } from '@/db/schema';
import {
  VALID_CATEGORY_SLUGS,
  type ValidCategorySlug,
} from '@/modules/catalog/categories';

export const MARKET_PRICE_MIN_SAMPLE_SIZE = 5;
export const MARKET_PRICE_ROUNDING_STEP_VND = 5_000;
export const REFERENCE_ESTIMATE_LABEL = 'Ước tính tham khảo';

export const LISTING_CONDITIONS = listingConditionEnum.enumValues;
export type ListingCondition = (typeof LISTING_CONDITIONS)[number];

export const estimateMarketPriceInputSchema = z.object({
  categorySlug: z.enum(VALID_CATEGORY_SLUGS),
  condition: z.enum(LISTING_CONDITIONS),
});

export type EstimateMarketPriceInput = z.input<
  typeof estimateMarketPriceInputSchema
>;

export type MarketPriceSource = 'MARKET_DATA' | 'REFERENCE_ESTIMATE';

export interface MarketPriceBand {
  source: MarketPriceSource;
  sourceLabel: string;
  sampleSize: number;
  categorySlug: ValidCategorySlug;
  condition: ListingCondition;
  fastSellVnd: number;
  balancedVnd: number;
  patientVnd: number;
}

interface PriceTriple {
  fastSellVnd: number;
  balancedVnd: number;
  patientVnd: number;
}

/**
 * Bảng khung giá tham khảo sinh viên Hà Nội (bội số 5.000đ) khi dữ liệu thị trường 90 ngày < 5 mẫu.
 */
const REFERENCE_PRICE_TABLE: Record<
  ValidCategorySlug,
  Record<ListingCondition, PriceTriple>
> = {
  'giao-trinh-dai-hoc': {
    LIKE_NEW: { fastSellVnd: 35_000, balancedVnd: 50_000, patientVnd: 65_000 },
    GOOD: { fastSellVnd: 25_000, balancedVnd: 35_000, patientVnd: 50_000 },
    FAIR: { fastSellVnd: 20_000, balancedVnd: 25_000, patientVnd: 35_000 },
    WELL_USED: { fastSellVnd: 10_000, balancedVnd: 15_000, patientVnd: 25_000 },
  },
  'on-thi-thpt-ielts-hsa-tsa': {
    LIKE_NEW: { fastSellVnd: 60_000, balancedVnd: 85_000, patientVnd: 110_000 },
    GOOD: { fastSellVnd: 45_000, balancedVnd: 65_000, patientVnd: 85_000 },
    FAIR: { fastSellVnd: 30_000, balancedVnd: 45_000, patientVnd: 60_000 },
    WELL_USED: { fastSellVnd: 20_000, balancedVnd: 30_000, patientVnd: 40_000 },
  },
  'dung-cu-hoc-tap-casio': {
    LIKE_NEW: { fastSellVnd: 320_000, balancedVnd: 400_000, patientVnd: 480_000 },
    GOOD: { fastSellVnd: 240_000, balancedVnd: 310_000, patientVnd: 380_000 },
    FAIR: { fastSellVnd: 160_000, balancedVnd: 220_000, patientVnd: 280_000 },
    WELL_USED: { fastSellVnd: 90_000, balancedVnd: 130_000, patientVnd: 180_000 },
  },
  'noi-that-phong-tro': {
    LIKE_NEW: { fastSellVnd: 180_000, balancedVnd: 260_000, patientVnd: 360_000 },
    GOOD: { fastSellVnd: 120_000, balancedVnd: 180_000, patientVnd: 250_000 },
    FAIR: { fastSellVnd: 80_000, balancedVnd: 120_000, patientVnd: 170_000 },
    WELL_USED: { fastSellVnd: 45_000, balancedVnd: 70_000, patientVnd: 100_000 },
  },
  'dien-gia-dung-sinh-vien': {
    LIKE_NEW: { fastSellVnd: 200_000, balancedVnd: 280_000, patientVnd: 380_000 },
    GOOD: { fastSellVnd: 140_000, balancedVnd: 200_000, patientVnd: 280_000 },
    FAIR: { fastSellVnd: 90_000, balancedVnd: 135_000, patientVnd: 190_000 },
    WELL_USED: { fastSellVnd: 50_000, balancedVnd: 80_000, patientVnd: 120_000 },
  },
  'phu-kien-cong-nghe': {
    LIKE_NEW: { fastSellVnd: 180_000, balancedVnd: 260_000, patientVnd: 360_000 },
    GOOD: { fastSellVnd: 120_000, balancedVnd: 180_000, patientVnd: 260_000 },
    FAIR: { fastSellVnd: 75_000, balancedVnd: 115_000, patientVnd: 160_000 },
    WELL_USED: { fastSellVnd: 40_000, balancedVnd: 65_000, patientVnd: 95_000 },
  },
  'thiet-bi-gia-tri-cao-18-plus': {
    LIKE_NEW: {
      fastSellVnd: 4_500_000,
      balancedVnd: 6_000_000,
      patientVnd: 7_800_000,
    },
    GOOD: {
      fastSellVnd: 3_200_000,
      balancedVnd: 4_500_000,
      patientVnd: 5_800_000,
    },
    FAIR: {
      fastSellVnd: 2_200_000,
      balancedVnd: 3_100_000,
      patientVnd: 4_200_000,
    },
    WELL_USED: {
      fastSellVnd: 1_400_000,
      balancedVnd: 2_000_000,
      patientVnd: 2_800_000,
    },
  },
  'xe-dap-di-hoc': {
    LIKE_NEW: {
      fastSellVnd: 1_100_000,
      balancedVnd: 1_450_000,
      patientVnd: 1_850_000,
    },
    GOOD: {
      fastSellVnd: 750_000,
      balancedVnd: 1_050_000,
      patientVnd: 1_350_000,
    },
    FAIR: {
      fastSellVnd: 500_000,
      balancedVnd: 700_000,
      patientVnd: 950_000,
    },
    WELL_USED: {
      fastSellVnd: 300_000,
      balancedVnd: 450_000,
      patientVnd: 650_000,
    },
  },
  'thoi-trang-dong-phuc': {
    LIKE_NEW: { fastSellVnd: 80_000, balancedVnd: 120_000, patientVnd: 170_000 },
    GOOD: { fastSellVnd: 55_000, balancedVnd: 85_000, patientVnd: 120_000 },
    FAIR: { fastSellVnd: 35_000, balancedVnd: 55_000, patientVnd: 80_000 },
    WELL_USED: { fastSellVnd: 20_000, balancedVnd: 35_000, patientVnd: 50_000 },
  },
  'phuong-tien-dang-ky-18-plus': {
    LIKE_NEW: {
      fastSellVnd: 12_000_000,
      balancedVnd: 15_500_000,
      patientVnd: 19_000_000,
    },
    GOOD: {
      fastSellVnd: 8_500_000,
      balancedVnd: 11_500_000,
      patientVnd: 14_500_000,
    },
    FAIR: {
      fastSellVnd: 6_000_000,
      balancedVnd: 8_000_000,
      patientVnd: 10_500_000,
    },
    WELL_USED: {
      fastSellVnd: 4_000_000,
      balancedVnd: 5_500_000,
      patientVnd: 7_500_000,
    },
  },
};

export function roundToNearest5000Vnd(value: number): number {
  if (!Number.isFinite(value) || value <= 0) {
    return MARKET_PRICE_ROUNDING_STEP_VND;
  }
  return Math.max(
    MARKET_PRICE_ROUNDING_STEP_VND,
    Math.round(value / MARKET_PRICE_ROUNDING_STEP_VND) *
      MARKET_PRICE_ROUNDING_STEP_VND
  );
}

export function getReferencePriceBand(
  categorySlug: ValidCategorySlug,
  condition: ListingCondition,
  sampleSize = 0
): MarketPriceBand {
  const ref = REFERENCE_PRICE_TABLE[categorySlug][condition];
  return {
    source: 'REFERENCE_ESTIMATE',
    sourceLabel: REFERENCE_ESTIMATE_LABEL,
    sampleSize,
    categorySlug,
    condition,
    fastSellVnd: ref.fastSellVnd,
    balancedVnd: ref.balancedVnd,
    patientVnd: ref.patientVnd,
  };
}

interface PercentileQueryRow {
  sample_size: number;
  fast_sell_vnd: number | null;
  balanced_vnd: number | null;
  patient_vnd: number | null;
}

/**
 * Động cơ định giá thanh khoản SQL thực chứng:
 * - Chạy 1 câu SQL `PERCENTILE_CONT(0.25 / 0.50 / 0.75)` trên `listings` trong 90 ngày gần nhất.
 * - Làm tròn cả 3 mốc về bội số 5.000đ và đảm bảo `fastSellVnd <= balancedVnd <= patientVnd`.
 * - Nếu `sample_size >= 5` -> `MARKET_DATA`; nếu `< 5` -> `REFERENCE_ESTIMATE`.
 */
export async function estimateMarketPriceBand(
  database: AppDatabase = db,
  params: EstimateMarketPriceInput
): Promise<MarketPriceBand> {
  const startedAt = performance.now();
  let sourceTag: MarketPriceSource = 'REFERENCE_ESTIMATE';

  try {
    const parsed = estimateMarketPriceInputSchema.parse(params);

    const catRows = await database
      .select({ id: categories.id })
      .from(categories)
      .where(eq(categories.slug, parsed.categorySlug))
      .limit(1);

    const categoryRow = catRows[0];
    if (!categoryRow) {
      return getReferencePriceBand(parsed.categorySlug, parsed.condition, 0);
    }

    const rawResult = await database.execute(sql`
      SELECT
        COUNT(*)::int AS sample_size,
        PERCENTILE_CONT(0.25) WITHIN GROUP (ORDER BY price_vnd)::int AS fast_sell_vnd,
        PERCENTILE_CONT(0.50) WITHIN GROUP (ORDER BY price_vnd)::int AS balanced_vnd,
        PERCENTILE_CONT(0.75) WITHIN GROUP (ORDER BY price_vnd)::int AS patient_vnd
      FROM listings
      WHERE category_id = ${categoryRow.id}
        AND condition = ${parsed.condition}::listing_condition
        AND status IN ('PASSED', 'ACTIVE')
        AND deleted_at IS NULL
        AND is_giveaway = false
        AND price_vnd > 0
        AND created_at >= NOW() - INTERVAL '90 days'
    `);

    const stats = extractQueryRows<PercentileQueryRow>(rawResult)[0];
    const sampleSize = Number(stats?.sample_size ?? 0);

    if (
      sampleSize >= MARKET_PRICE_MIN_SAMPLE_SIZE &&
      stats?.fast_sell_vnd !== null &&
      stats?.fast_sell_vnd !== undefined &&
      stats?.balanced_vnd !== null &&
      stats?.balanced_vnd !== undefined &&
      stats?.patient_vnd !== null &&
      stats?.patient_vnd !== undefined
    ) {
      const fastSellVnd = roundToNearest5000Vnd(Number(stats.fast_sell_vnd));
      const balancedVnd = Math.max(
        fastSellVnd,
        roundToNearest5000Vnd(Number(stats.balanced_vnd))
      );
      const patientVnd = Math.max(
        balancedVnd,
        roundToNearest5000Vnd(Number(stats.patient_vnd))
      );

      sourceTag = 'MARKET_DATA';
      return {
        source: 'MARKET_DATA',
        sourceLabel: `Dựa trên ${sampleSize} món tại HN`,
        sampleSize,
        categorySlug: parsed.categorySlug,
        condition: parsed.condition,
        fastSellVnd,
        balancedVnd,
        patientVnd,
      };
    }

    return getReferencePriceBand(
      parsed.categorySlug,
      parsed.condition,
      sampleSize
    );
  } finally {
    metric('campass.pricing_engine.estimated', 1, { source: sourceTag });
    metric(
      'campass.pricing_engine.duration_ms',
      performance.now() - startedAt,
      { source: sourceTag }
    );
  }
}
