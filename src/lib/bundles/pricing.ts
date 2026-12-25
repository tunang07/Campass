import type { HanoiDistrict } from '@/lib/constants/locations';

export type BundleAreaFilterKey =
  | 'all'
  | 'bach-kinh-xay'
  | 'cau-giay'
  | 'hoa-lac'
  | 'dong-da'
  | 'thanh-xuan'
  | 'ha-dong'
  | 'gia-lam';

const LEGACY_BUNDLE_AREA_ALIASES: Record<string, BundleAreaFilterKey> = {
  'fpt-hoa-lac': 'hoa-lac',
  'chua-lang': 'dong-da',
};

export interface BundleAreaFilterOption {
  key: BundleAreaFilterKey;
  label: string;
  district: HanoiDistrict | null;
  areaHint: string;
}

/**
 * Thanh lọc nhanh theo khu vực / cụm trường trên trang `/bundles`.
 */
export const BUNDLE_AREA_FILTER_OPTIONS: readonly BundleAreaFilterOption[] = [
  {
    key: 'all',
    label: 'Tất cả',
    district: null,
    areaHint: 'Toàn Hà Nội',
  },
  {
    key: 'bach-kinh-xay',
    label: 'Bách - Kinh - Xây',
    district: 'HAI_BA_TRUNG',
    areaHint: 'Hai Bà Trưng',
  },
  {
    key: 'cau-giay',
    label: 'Cầu Giấy',
    district: 'CAU_GIAY',
    areaHint: 'Xuân Thủy • ĐHQGHN',
  },
  {
    key: 'hoa-lac',
    label: 'FPT Hòa Lạc',
    district: 'THACH_THAT',
    areaHint: 'Tân Xá • Thạch Thất',
  },
  {
    key: 'dong-da',
    label: 'Chùa Láng – Đống Đa',
    district: 'DONG_DA',
    areaHint: 'FTU • DAV • HLU',
  },
  {
    key: 'thanh-xuan',
    label: 'Thanh Xuân',
    district: 'THANH_XUAN',
    areaHint: 'USSH • HUS • HANU',
  },
  {
    key: 'ha-dong',
    label: 'Hà Đông',
    district: 'HA_DONG',
    areaHint: 'PTIT • Kiến Trúc • Phenikaa',
  },
  {
    key: 'gia-lam',
    label: 'Gia Lâm',
    district: 'GIA_LAM',
    areaHint: 'VNUA • Học viện Nông nghiệp',
  },
] as const;

export function normalizeBundleAreaFilterKey(
  raw: string | null | undefined
): BundleAreaFilterKey {
  if (!raw) return 'all';
  const canonical = LEGACY_BUNDLE_AREA_ALIASES[raw] ?? raw;
  const found = BUNDLE_AREA_FILTER_OPTIONS.find((opt) => opt.key === canonical);
  return found ? found.key : 'all';
}

export function filterBundlesByArea<T extends { hanoiDistrict: HanoiDistrict }>(
  bundles: readonly T[],
  areaKey: BundleAreaFilterKey
): T[] {
  const option = BUNDLE_AREA_FILTER_OPTIONS.find((opt) => opt.key === areaKey);
  if (!option || !option.district) {
    return [...bundles];
  }
  return bundles.filter((b) => b.hanoiDistrict === option.district);
}

export interface BundlePricingSummary {
  retailTotalVnd: number;
  allInPriceVnd: number | null;
  savingsVnd: number;
  savingsShortLabel: string | null;
  hasAllInDeal: boolean;
}

/**
 * Chuyển chuỗi tiền tệ tiếng Việt (vd: "280.000đ", "55.000", "55k", "1,2tr") sang số nguyên VNĐ.
 */
function parseVietnameseMoneyToken(amountRaw: string, unitRaw: string): number {
  const unit = unitRaw.trim().toLowerCase();

  if (unit === 'k' || unit === 'nghìn' || unit === 'nghin') {
    const normalized = amountRaw.replace(/,/g, '.').replace(/\s+/g, '');
    const value = Number.parseFloat(normalized);
    return Number.isFinite(value) ? Math.round(value * 1_000) : 0;
  }

  if (unit === 'tr' || unit === 'triệu' || unit === 'trieu') {
    const normalized = amountRaw.replace(/,/g, '.').replace(/\s+/g, '');
    const value = Number.parseFloat(normalized);
    return Number.isFinite(value) ? Math.round(value * 1_000_000) : 0;
  }

  const digits = amountRaw.replace(/[.,\s]/g, '');
  const value = Number.parseInt(digits, 10);
  if (!Number.isFinite(value)) return 0;
  // Nếu ghi ngắn "giảm 50đ" thì không hợp lệ, còn >= 1000 là VNĐ chuẩn
  return value;
}

export function formatShortSavingsVnd(savingsVnd: number): string {
  if (savingsVnd >= 1_000 && savingsVnd % 1_000 === 0) {
    return `${savingsVnd / 1_000}k`;
  }
  return `${new Intl.NumberFormat('vi-VN').format(savingsVnd)}đ`;
}

const ALL_IN_PRICE_REGEX =
  /(?:ôm\s*trọn(?:\s*combo|\s*bộ)?|trọn\s*(?:combo|bộ|gói)|lấy\s*hết|cả\s*(?:combo|bộ))[^0-9]{0,18}(\d+(?:[.,]\d+)*)\s*(k|nghìn|nghin|tr|triệu|trieu|vnđ|vnd|đ|d)(?![a-zA-ZÀ-ỹ0-9])/i;

const DISCOUNT_AMOUNT_REGEX =
  /(?:giảm(?:\s*ngay|\s*thêm)?|bớt(?:\s*ngay)?|tiết\s*kiệm(?:\s*ngay)?|ưu\s*đãi\s*giảm)[^0-9]{0,14}(\d+(?:[.,]\d+)*)\s*(k|nghìn|nghin|tr|triệu|trieu|vnđ|vnd|đ|d)(?![a-zA-ZÀ-ỹ0-9])/i;

const DISCOUNT_PERCENT_REGEX =
  /(?:giảm(?:\s*ngay|\s*thêm)?|ưu\s*đãi)[^0-9]{0,12}(\d{1,2})\s*%/i;

/**
 * Tách rõ "Tổng mua lẻ" và "Ôm trọn combo (Tiết kiệm ...)" từ tổng giá các món còn lại
 * cùng ghi chú ưu đãi trọn gói của người bán (`bundleDiscountNote`).
 */
export function computeBundlePricingSummary(params: {
  remainingReferencePriceVnd: number;
  bundleDiscountNote: string | null | undefined;
  remainingActiveCount: number;
}): BundlePricingSummary {
  const retailTotalVnd = Math.max(
    0,
    Math.round(params.remainingReferencePriceVnd)
  );
  const note = (params.bundleDiscountNote ?? '').trim();

  if (!note || retailTotalVnd <= 0 || params.remainingActiveCount < 2) {
    return {
      retailTotalVnd,
      allInPriceVnd: null,
      savingsVnd: 0,
      savingsShortLabel: null,
      hasAllInDeal: false,
    };
  }

  // 1. Ưu tiên giá ôm trọn tường minh (VD: "Ôm trọn combo 280.000đ")
  const allInMatch = ALL_IN_PRICE_REGEX.exec(note);
  if (allInMatch?.[1] && allInMatch[2]) {
    const parsedAllIn = parseVietnameseMoneyToken(allInMatch[1], allInMatch[2]);
    if (parsedAllIn > 0 && parsedAllIn < retailTotalVnd) {
      const savingsVnd = retailTotalVnd - parsedAllIn;
      return {
        retailTotalVnd,
        allInPriceVnd: parsedAllIn,
        savingsVnd,
        savingsShortLabel: formatShortSavingsVnd(savingsVnd),
        hasAllInDeal: true,
      };
    }
  }

  // 2. Số tiền giảm trực tiếp (VD: "giảm ngay 50.000đ", "tiết kiệm 55k")
  const discountMatch = DISCOUNT_AMOUNT_REGEX.exec(note);
  if (discountMatch?.[1] && discountMatch[2]) {
    const parsedDiscount = parseVietnameseMoneyToken(
      discountMatch[1],
      discountMatch[2]
    );
    if (parsedDiscount >= 5_000 && parsedDiscount < retailTotalVnd) {
      const allInPriceVnd = retailTotalVnd - parsedDiscount;
      return {
        retailTotalVnd,
        allInPriceVnd,
        savingsVnd: parsedDiscount,
        savingsShortLabel: formatShortSavingsVnd(parsedDiscount),
        hasAllInDeal: true,
      };
    }
  }

  // 3. Phần trăm giảm trọn bộ (VD: "giảm 15%")
  const pctMatch = DISCOUNT_PERCENT_REGEX.exec(note);
  if (pctMatch?.[1]) {
    const pct = Number.parseInt(pctMatch[1], 10);
    if (pct >= 5 && pct <= 60) {
      const rawSavings = Math.round(((retailTotalVnd * pct) / 100) / 1_000) * 1_000;
      if (rawSavings >= 5_000 && rawSavings < retailTotalVnd) {
        return {
          retailTotalVnd,
          allInPriceVnd: retailTotalVnd - rawSavings,
          savingsVnd: rawSavings,
          savingsShortLabel: formatShortSavingsVnd(rawSavings),
          hasAllInDeal: true,
        };
      }
    }
  }

  return {
    retailTotalVnd,
    allInPriceVnd: null,
    savingsVnd: 0,
    savingsShortLabel: null,
    hasAllInDeal: false,
  };
}
