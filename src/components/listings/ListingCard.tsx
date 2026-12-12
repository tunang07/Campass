'use client';

import React from 'react';
import Link from 'next/link';
import { BadgeCheck, Clock } from 'lucide-react';
import { getOptimizedImageKitUrl } from '@/lib/imagekit-url';
import { cn, formatReferencePriceVnd } from '@/lib/utils';
import type { ListingCardDto } from '@/services/search.service';
import { FavoriteHeartButton } from '@/components/listings/FavoriteHeartButton';

const BOOK_LIKE_CATEGORIES = new Set([
  'giao-trinh-dai-hoc',
  'on-thi-thpt-ielts-hsa-tsa',
]);

function formatDeterministicDateVi(input: Date | string): string {
  const date = typeof input === 'string' ? new Date(input) : input;
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    timeZone: 'Asia/Ho_Chi_Minh',
  }).format(date);
}

export function ListingCard({
  item,
}: {
  item: ListingCardDto;
}): React.JSX.Element {
  const rawCoverImage = item.images[0]?.url;
  const coverImage = rawCoverImage
    ? getOptimizedImageKitUrl(rawCoverImage, 'card420')
    : undefined;

  const isBookCategory = BOOK_LIKE_CATEGORIES.has(item.categorySlug);
  const isReserved = item.status === 'RESERVED';
  const isPassed = item.status === 'PASSED';
  const postedLabel =
    item.postedRelativeLabel ?? formatDeterministicDateVi(item.createdAt);

  return (
    <article className="surface-card surface-card-hover group relative flex flex-col overflow-hidden rounded-xl">
      {/* Khung ảnh vuông 1:1 — Smart Aspect Container (object-contain cho sách/giáo trình, object-cover cho đồ vật) */}
      <div className="relative aspect-square w-full overflow-hidden bg-[#F4F4F5]">
        <Link
          href={`/items/${item.slug}`}
          className="block h-full w-full focus-visible:outline-none"
        >
          {coverImage ? (
            isBookCategory ? (
              <div className="flex h-full w-full items-center justify-center bg-[#F4F4F5] p-2">
                <img
                  src={coverImage}
                  alt={item.title}
                  loading="lazy"
                  decoding="async"
                  className={cn(
                    'h-full w-full rounded-[4px] object-contain drop-shadow-sm transition-transform duration-200 group-hover:scale-[1.02]',
                    (isReserved || isPassed) && 'opacity-70 grayscale-[20%]'
                  )}
                />
              </div>
            ) : (
              <img
                src={coverImage}
                alt={item.title}
                loading="lazy"
                decoding="async"
                className={cn(
                  'h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.02]',
                  (isReserved || isPassed) && 'opacity-70 grayscale-[20%]'
                )}
              />
            )
          ) : (
            <div className="flex h-full w-full flex-col items-center justify-center gap-1.5 bg-[#F4F4F5] p-4 text-center">
              <span className="rounded-md border border-zinc-200 bg-white px-2.5 py-1 text-[11px] font-medium text-zinc-600">
                {item.academicMeta?.courseCode
                  ? `Mã môn ${item.academicMeta.courseCode}`
                  : 'Chưa có ảnh'}
              </span>
              <span className="line-clamp-1 max-w-[90%] text-[11px] text-zinc-400">
                {item.categoryName}
              </span>
            </div>
          )}

          {isReserved || isPassed ? (
            <div className="absolute inset-0 flex items-center justify-center bg-zinc-900/35">
              <span className="rounded-md bg-white/95 px-2.5 py-1 text-[11px] font-semibold text-zinc-900">
                {isPassed ? 'Đã pass' : 'Đã hẹn'}
              </span>
            </div>
          ) : null}
        </Link>

        {/* Tối đa 1 nhãn nhỏ góc trên trái (Hydration-safe static time label) */}
        <div className="pointer-events-none absolute left-2 top-2">
          {item.earlyAccessUnlockTimeVi ? (
            <span
              title="Ưu tiên sinh viên .edu.vn trong 15 phút đầu"
              className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-[#ECFDF5]/95 px-2 py-0.5 text-[10px] font-semibold text-[#047857] tabular-nums"
            >
              <Clock className="h-3 w-3" />
              Mở tự do lúc {item.earlyAccessUnlockTimeVi}
            </span>
          ) : item.isGiveaway ? (
            <span className="inline-flex items-center rounded-md border border-emerald-200 bg-[#ECFDF5]/95 px-2 py-0.5 text-[11px] font-semibold text-[#047857]">
              Tặng 0đ
            </span>
          ) : null}
        </div>

        {/* Góc trên phải: Nút Tim lưu tin lạc quan */}
        <div className="absolute right-2 top-2 z-10">
          <FavoriteHeartButton listingId={item.id} listingTitle={item.title} />
        </div>
      </div>

      {/* Thân thẻ đúng 3 tầng thông tin: Tiêu đề (<=2 dòng) -> Giá đậm -> Khu vực • Thời gian */}
      <Link
        href={`/items/${item.slug}`}
        className="flex flex-1 flex-col justify-between gap-1.5 p-2.5 sm:p-3"
      >
        <h3 className="line-clamp-2 text-[13px] font-medium leading-[1.35] text-zinc-900 transition-colors group-hover:text-[#047857] sm:text-[14px]">
          {item.title}
        </h3>

        <div className="space-y-1">
          <div className="flex items-baseline gap-1.5">
            <span
              className={cn(
                'text-[15px] font-bold tracking-tight tabular-nums sm:text-[16px]',
                item.isGiveaway || item.priceVnd <= 0
                  ? 'text-[#047857]'
                  : 'text-[#111827]'
              )}
            >
              {item.isGiveaway || item.priceVnd <= 0
                ? 'Tặng 0đ'
                : formatReferencePriceVnd(item.priceVnd, false)}
            </span>
            {item.originalPriceVnd &&
            item.originalPriceVnd > item.priceVnd &&
            !item.isGiveaway ? (
              <span className="text-[11px] text-zinc-400 line-through tabular-nums">
                {new Intl.NumberFormat('vi-VN').format(item.originalPriceVnd)}đ
              </span>
            ) : null}
          </div>

          <div className="flex items-center justify-between gap-1 text-[11px] text-zinc-500 sm:text-[12px]">
            <span className="truncate">
              {item.landmarkShortName}
              {postedLabel ? ` • ${postedLabel}` : ''}
            </span>
            {item.sellerIsEduVerified ? (
              <BadgeCheck
                aria-label="Đã xác thực .edu.vn"
                className="h-3.5 w-3.5 shrink-0 text-[#047857]"
              />
            ) : null}
          </div>
        </div>
      </Link>
    </article>
  );
}
