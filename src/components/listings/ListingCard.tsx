'use client';

import React from 'react';
import Link from 'next/link';
import { Clock, MapPin, ShieldCheck } from 'lucide-react';
import { formatLandmarkCardShortName } from '@/lib/constants/locations';
import { getCategoryLabel } from '@/lib/constants/categories';
import { buildResponsiveListingImageAttrs } from '@/lib/imagekit-url';
import {
  cn,
  formatReferencePriceVnd,
  stripGiveawayTitlePrefix,
} from '@/lib/utils';
import type { ListingCardDto } from '@/modules/search';
import { FavoriteHeartButton } from '@/components/listings/FavoriteHeartButton';
import { SafeImage } from '@/components/shared/SafeImage';
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip';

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
  isPreview = false,
  priority = false,
}: {
  item: ListingCardDto;
  isPreview?: boolean;
  priority?: boolean;
}): React.JSX.Element {
  const rawCoverImage = item.images[0]?.url;
  const coverImageAttrs = rawCoverImage
    ? isPreview
      ? { src: rawCoverImage }
      : buildResponsiveListingImageAttrs(rawCoverImage, 'card420')
    : null;

  const isReserved = item.status === 'RESERVED';
  const isPassed = item.status === 'PASSED';
  const isFree = item.isGiveaway || item.priceVnd <= 0;
  const isLikeNew = item.condition === 'LIKE_NEW';

  const displayTitle = isPreview
    ? item.title.trim()
      ? stripGiveawayTitlePrefix(item.title)
      : 'Tiêu đề món đồ sẽ hiển thị tại đây...'
    : stripGiveawayTitlePrefix(item.title);
  const postedLabel =
    item.postedRelativeLabel ?? formatDeterministicDateVi(item.createdAt);
  const shortLandmark = formatLandmarkCardShortName(item.landmarkShortName);
  const categoryShortName = getCategoryLabel(
    item.categorySlug,
    item.categoryName
  );

  // Tối đa 1 badge tinh tế tối giản ở góc trên trái khung ảnh
  const topLeftBadge: {
    label: string;
    isEarlyAccess?: boolean;
    title?: string;
  } | null = item.earlyAccessUnlockTimeVi
    ? {
        label: `Mở lúc ${item.earlyAccessUnlockTimeVi}`,
        isEarlyAccess: true,
        title: 'Ưu tiên sinh viên .edu.vn trong 15 phút đầu',
      }
    : isFree
      ? { label: 'Tặng 0đ' }
      : isLikeNew
        ? { label: 'Như mới' }
        : null;

  const imageContent = (
    <>
      {coverImageAttrs?.src ? (
        <SafeImage
          src={coverImageAttrs.src}
          srcSet={coverImageAttrs.srcSet}
          sizes={coverImageAttrs.sizes}
          alt={displayTitle}
          fallbackText={categoryShortName}
          loading={isPreview || priority ? 'eager' : 'lazy'}
          fetchPriority={priority ? 'high' : 'auto'}
          decoding={priority ? 'sync' : 'async'}
          className={cn(
            'h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]',
            (isReserved || isPassed) && 'opacity-70 grayscale-[20%]'
          )}
        />
      ) : (
        <div className="flex h-full w-full flex-col items-center justify-center gap-1.5 bg-[#F5F3EE] p-4 text-center">
          <span className="rounded-md border border-[#E7E5E0] bg-white px-2.5 py-1 text-[11px] font-medium text-[#57534E]">
            {item.academicMeta?.courseCode
              ? `Mã môn ${item.academicMeta.courseCode}`
              : 'Chưa có ảnh'}
          </span>
          <span className="line-clamp-1 max-w-[90%] text-[11px] text-[#78716C]">
            {categoryShortName}
          </span>
        </div>
      )}

      {isReserved || isPassed ? (
        <div className="absolute inset-0 flex items-center justify-center bg-[#1C1917]/35">
          <span className="rounded-full bg-white/95 px-2.5 py-1 text-[11px] font-semibold text-[#1C1917] shadow-xs">
            {isPassed ? 'Đã pass' : 'Đã hẹn'}
          </span>
        </div>
      ) : null}
    </>
  );

  const bodyContent = (
    <>
      {/* 1. Tiêu đề */}
      <h3
        className={cn(
          'line-clamp-2 min-h-[2.5rem] text-[14px] font-medium leading-snug text-[#1C1917] transition-colors',
          !isPreview && 'group-hover:text-[#065F46]'
        )}
      >
        {displayTitle}
      </h3>

      {/* 2. Giá tiền (Điểm nhấn chính) */}
      <div className="flex min-h-[24px] flex-wrap items-baseline gap-x-1.5 gap-y-0.5 tabular-nums">
        {isFree ? (
          <span className="inline-flex w-fit items-center rounded-md bg-[#ECFDF5] px-2 py-0.5 text-xs font-semibold text-[#065F46]">
            Tặng 0đ
          </span>
        ) : (
          <span className="text-[15px] font-bold tracking-tight text-[#1C1917]">
            {formatReferencePriceVnd(item.priceVnd, false)}
          </span>
        )}

        {item.originalPriceVnd &&
        item.originalPriceVnd > item.priceVnd &&
        !isFree ? (
          <span className="text-xs text-[#78716C] line-through tabular-nums">
            {new Intl.NumberFormat('vi-VN').format(item.originalPriceVnd)}đ
          </span>
        ) : null}
      </div>

      {/* 3. Chân thẻ tách 2 dòng rõ ràng */}
      <div className="mt-auto flex flex-col gap-1.5 border-t border-[#F0EEE9] pt-2">
        {/* Dòng 1: Địa điểm — ưu tiên hiển thị trọn vẹn tên trường */}
        <div className="flex min-w-0 items-center justify-between gap-1.5 text-xs text-[#57534E]">
          <span className="flex min-w-0 items-center gap-1 font-medium text-[#57534E]">
            <MapPin
              className="h-3.5 w-3.5 shrink-0 text-[#78716C]"
              strokeWidth={1.75}
            />
            <span className="truncate">{shortLandmark}</span>
          </span>
          {typeof item.distanceKm === 'number' ? (
            <span className="shrink-0 text-[11px] font-semibold text-[#065F46] tabular-nums">
              {item.distanceKm < 1
                ? `${Math.round(item.distanceKm * 1000)}m`
                : `${item.distanceKm.toFixed(1)}km`}
            </span>
          ) : null}
        </div>

        {/* Dòng 2: Thời gian bên trái & Uy tín SV .edu.vn bên phải */}
        <div className="flex min-h-[20px] items-center justify-between gap-2 text-[11px] text-[#78716C]">
          <span className="truncate tabular-nums">{postedLabel}</span>

          {item.sellerIsEduVerified ? (
            <Tooltip>
              <TooltipTrigger asChild>
                <span
                  aria-label="Người đăng đã xác thực email sinh viên .edu.vn"
                  className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[#ECFDF5] px-1.5 py-0.5 text-[10.5px] font-medium text-[#065F46]"
                >
                  <ShieldCheck className="h-3 w-3 shrink-0" strokeWidth={1.85} />
                  <span>SV .edu.vn</span>
                </span>
              </TooltipTrigger>
              <TooltipContent side="top">
                Sinh viên đã xác thực email trường .edu.vn
              </TooltipContent>
            </Tooltip>
          ) : null}
        </div>
      </div>
    </>
  );

  return (
    <article className="surface-card surface-card-hover group relative flex flex-col overflow-hidden rounded-xl">
      {/* Khung ảnh tỷ lệ 4:3 */}
      <div className="relative aspect-[4/3] w-full overflow-hidden rounded-t-xl bg-[#F5F3EE]">
        {isPreview ? (
          <div className="block h-full w-full">{imageContent}</div>
        ) : (
          <Link
            href={`/items/${item.slug}`}
            prefetch={false}
            className="block h-full w-full focus-visible:outline-none"
          >
            {imageContent}
          </Link>
        )}

        {/* Góc trên trái: 1 badge tối giản khi Tặng 0đ hoặc Như mới */}
        {topLeftBadge ? (
          <div className="pointer-events-none absolute left-2.5 top-2.5">
            <span
              title={topLeftBadge.title}
              className="inline-flex items-center gap-1 rounded-full bg-white/90 px-2 py-0.5 text-[11px] font-medium text-[#1C1917] shadow-[0_1px_2px_rgba(28,25,23,0.08)] backdrop-blur-sm tabular-nums"
            >
              {topLeftBadge.isEarlyAccess ? (
                <Clock className="h-3 w-3 text-[#065F46]" strokeWidth={1.85} />
              ) : null}
              {topLeftBadge.label}
            </span>
          </div>
        ) : null}

        {/* Góc trên phải: Nút Tim lưu tin hoạt động ngay cho cả khách (localStorage) */}
        {!isPreview ? (
          <div className="absolute right-2.5 top-2.5 z-10">
            <FavoriteHeartButton
              listingId={item.id}
              listingTitle={displayTitle}
            />
          </div>
        ) : null}
      </div>

      {/* Phần nội dung thẻ */}
      {isPreview ? (
        <div className="flex flex-1 flex-col gap-2 p-3.5">{bodyContent}</div>
      ) : (
        <Link
          href={`/items/${item.slug}`}
          prefetch={false}
          className="flex flex-1 flex-col gap-2 p-3.5"
        >
          {bodyContent}
        </Link>
      )}
    </article>
  );
}
