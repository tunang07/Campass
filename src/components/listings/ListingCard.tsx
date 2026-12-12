'use client';

import React from 'react';
import Link from 'next/link';
import {
  BadgeCheck,
  BookOpen,
  Gift,
  MapPin,
  PackageOpen,
} from 'lucide-react';
import { getOptimizedImageKitUrl } from '@/lib/imagekit-url';
import { formatReferencePriceVnd, formatRelativeTimeVi } from '@/lib/utils';
import type { ListingCardDto } from '@/services/search.service';
import { FavoriteHeartButton } from '@/components/listings/FavoriteHeartButton';
import { CategoryIconGlyph } from '@/components/shared/CategoryIcon';
import { getCategoryVisual } from '@/lib/constants/clusters';

export function ListingCard({
  item,
  onOpenDetail,
}: {
  item: ListingCardDto;
  onOpenDetail?: (item: ListingCardDto) => void;
}): React.JSX.Element {
  const rawCoverImage = item.images[0]?.url;
  const coverImage = rawCoverImage
    ? getOptimizedImageKitUrl(rawCoverImage, 'card420')
    : undefined;
  const categoryVisual = getCategoryVisual(item.categorySlug, item.categoryName);
  const isReserved = item.status === 'RESERVED';
  const isPassed = item.status === 'PASSED';

  const handleCardClick = (e: React.MouseEvent<HTMLAnchorElement>) => {
    if (onOpenDetail) {
      e.preventDefault();
      onOpenDetail(item);
    }
  };

  return (
    <article className="surface-card surface-card-hover group relative flex flex-col overflow-hidden rounded-2xl">
      {/* Khung ảnh cố định tỷ lệ 4:3 — CLS = 0 */}
      <div className="relative aspect-[4/3] w-full overflow-hidden bg-[#EEF2F6]">
        <Link
          href={`/items/${item.slug}`}
          onClick={handleCardClick}
          className="block h-full w-full focus-visible:outline-none"
        >
          {coverImage ? (
            <img
              src={coverImage}
              alt={item.title}
              loading="lazy"
              decoding="async"
              className={`h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03] ${
                isReserved || isPassed ? 'opacity-70 grayscale-[20%]' : ''
              }`}
            />
          ) : (
            <div className="flex h-full w-full flex-col items-center justify-center gap-2 bg-gradient-to-br from-slate-50 via-[#F6F8FA] to-emerald-50/70 p-4 text-center">
              <span
                className={`flex h-12 w-12 items-center justify-center rounded-2xl ${categoryVisual.iconBg} ${categoryVisual.iconText}`}
              >
                {item.academicMeta?.courseCode ? (
                  <BookOpen className="h-6 w-6" strokeWidth={1.75} />
                ) : (
                  <CategoryIconGlyph
                    iconName={item.isGiveaway ? 'Gift' : 'BookOpen'}
                    className="h-6 w-6"
                  />
                )}
              </span>
              <span className="line-clamp-1 max-w-[85%] rounded-full bg-white/90 px-2.5 py-0.5 text-[11px] font-semibold text-slate-600 shadow-[0_1px_2px_rgba(15,23,42,0.05)]">
                {item.academicMeta?.courseCode
                  ? `Mã môn ${item.academicMeta.courseCode}`
                  : categoryVisual.shortName}
              </span>
            </div>
          )}

          {/* Lớp phủ mờ nhẹ nếu Đã có người hẹn hoặc Đã pass */}
          {isReserved || isPassed ? (
            <div className="absolute inset-0 flex items-center justify-center bg-slate-900/35 backdrop-blur-[1px]">
              <span className="rounded-full bg-white/95 px-3 py-1 text-[11px] font-bold text-slate-900 shadow-xs">
                {isPassed ? 'Đã có chủ mới' : 'Đã có người hẹn'}
              </span>
            </div>
          ) : null}
        </Link>

        {/* Tối đa 1 nhãn ngữ nghĩa góc trên trái */}
        <div className="pointer-events-none absolute left-2.5 top-2.5">
          {item.isGiveaway ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-[#FEF3C7] px-2.5 py-1 text-[11px] font-bold text-[#B45309] shadow-xs">
              <Gift className="h-3 w-3" />
              Tặng 0đ
            </span>
          ) : item.bundleId ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-[#EEF2FF]/95 px-2.5 py-1 text-[11px] font-bold text-[#4F46E5] shadow-xs backdrop-blur-xs">
              <PackageOpen className="h-3 w-3" />
              Trong Combo
            </span>
          ) : null}
        </div>

        {/* Góc trên phải: Nút Tim lưu tin */}
        <div className="absolute right-2 top-2 z-10">
          <FavoriteHeartButton listingId={item.id} listingTitle={item.title} />
        </div>
      </div>

      {/* Thân thẻ tối giản 3 dòng rõ ràng */}
      <Link
        href={`/items/${item.slug}`}
        onClick={handleCardClick}
        className="flex flex-1 flex-col justify-between gap-2 p-2.5 sm:p-3"
      >
        <div className="space-y-1">
          {/* Dòng 1: Giá pass tham khảo (tabular-nums) */}
          <div className="flex items-baseline gap-1.5">
            <span
              className={`text-[15px] font-bold tracking-tight tabular-nums sm:text-[16px] ${
                item.isGiveaway || item.priceVnd <= 0
                  ? 'text-[#059669]'
                  : 'text-[#0F172A]'
              }`}
            >
              {item.isGiveaway || item.priceVnd <= 0
                ? 'Tặng miễn phí 0đ'
                : formatReferencePriceVnd(item.priceVnd, false)}
            </span>
            {item.originalPriceVnd &&
            item.originalPriceVnd > item.priceVnd &&
            !item.isGiveaway ? (
              <span className="text-[11px] font-medium text-slate-400 line-through tabular-nums">
                {new Intl.NumberFormat('vi-VN').format(item.originalPriceVnd)}đ
              </span>
            ) : null}
          </div>

          {/* Dòng 2: Tiêu đề tối đa 2 dòng */}
          <h3 className="line-clamp-2 text-[14px] font-semibold leading-[1.35] text-slate-900 transition-colors group-hover:text-[#047857] sm:text-[15px]">
            {item.title}
          </h3>
        </div>

        {/* Dòng 3: Vị trí + Thời gian + Tích xanh .edu.vn */}
        <div className="flex items-center justify-between gap-1.5 pt-0.5 text-[11px] font-medium text-[#64748B] sm:text-[12px]">
          <span className="flex min-w-0 items-center gap-1 truncate">
            <MapPin className="h-3.5 w-3.5 shrink-0 text-[#059669]" />
            <span className="truncate">
              {item.landmarkShortName} • {formatRelativeTimeVi(item.createdAt)}
            </span>
          </span>
          {item.sellerIsEduVerified ? (
            <span
              title="Sinh viên đã xác thực .edu.vn"
              className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-[#EEF2FF] px-1.5 py-0.5 text-[11px] font-semibold text-[#4F46E5]"
            >
              <BadgeCheck className="h-3 w-3" />
              <span className="hidden sm:inline">.edu</span>
            </span>
          ) : null}
        </div>
      </Link>
    </article>
  );
}
