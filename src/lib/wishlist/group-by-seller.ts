import type { HanoiDistrict } from '@/lib/constants/hanoi';
import type { ListingCardDto } from '@/services/search.service';

export interface SellerSavedGroup {
  sellerId: string;
  sellerUsername: string;
  sellerFullName: string;
  sellerIsEduVerified: boolean;
  sellerTrustScore: number;
  primaryLandmarkShortName: string;
  hanoiDistrict: HanoiDistrict;
  items: ListingCardDto[];
  totalItemsCount: number;
  activeItemsCount: number;
  totalReferencePriceVnd: number;
  hasMultipleActiveItems: boolean;
  primaryActiveListingId: string | null;
  bundleInquiryDraft: string;
}

/**
 * Gom danh sách tin đã lưu theo từng người bán (Wishlist gom theo người bán):
 * - Giúp sinh viên phát hiện nhanh nhiều món cùng 1 người pass để hẹn xem 1 lượt tại cùng cổng trường/KTX.
 * - Sắp xếp ưu tiên người bán có nhiều món đang mở (ACTIVE) nhất, rồi tổng số món lưu nhiều nhất.
 */
export function groupSavedListingsBySeller(
  items: ListingCardDto[]
): SellerSavedGroup[] {
  if (items.length === 0) {
    return [];
  }

  const map = new Map<string, ListingCardDto[]>();
  for (const item of items) {
    const existing = map.get(item.sellerId);
    if (existing) {
      existing.push(item);
    } else {
      map.set(item.sellerId, [item]);
    }
  }

  const groups: SellerSavedGroup[] = [];
  for (const [sellerId, sellerItems] of map.entries()) {
    const head = sellerItems[0]!;
    const activeItems = sellerItems.filter((it) => it.status === 'ACTIVE');
    const totalReferencePriceVnd = activeItems.reduce(
      (sum, it) => sum + (it.isGiveaway ? 0 : Math.max(0, it.priceVnd)),
      0
    );

    const listedTitles = activeItems
      .slice(0, 4)
      .map((it) => `"${it.title.slice(0, 45)}"`)
      .join(', ');
    const moreSuffix =
      activeItems.length > 4 ? ` và ${activeItems.length - 4} món khác` : '';

    const bundleInquiryDraft =
      activeItems.length > 1
        ? `Chào ${head.sellerFullName}, mình đang quan tâm mua gom ${activeItems.length} món của bạn (${listedTitles}${moreSuffix}). Mình hẹn xem chung 1 lượt tại ${head.landmarkShortName} được không?`
        : activeItems.length === 1
          ? `Chào ${head.sellerFullName}, món "${activeItems[0]!.title.slice(0, 60)}" còn không bạn?`
          : '';

    groups.push({
      sellerId,
      sellerUsername: head.sellerUsername,
      sellerFullName: head.sellerFullName,
      sellerIsEduVerified: head.sellerIsEduVerified,
      sellerTrustScore: head.sellerTrustScore,
      primaryLandmarkShortName: head.landmarkShortName,
      hanoiDistrict: head.hanoiDistrict,
      items: sellerItems,
      totalItemsCount: sellerItems.length,
      activeItemsCount: activeItems.length,
      totalReferencePriceVnd,
      hasMultipleActiveItems: activeItems.length >= 2,
      primaryActiveListingId: activeItems[0]?.id ?? null,
      bundleInquiryDraft,
    });
  }

  groups.sort((a, b) => {
    if (b.activeItemsCount !== a.activeItemsCount) {
      return b.activeItemsCount - a.activeItemsCount;
    }
    if (b.totalItemsCount !== a.totalItemsCount) {
      return b.totalItemsCount - a.totalItemsCount;
    }
    return 0;
  });

  return groups;
}
