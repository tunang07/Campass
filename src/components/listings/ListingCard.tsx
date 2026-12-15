'use client';

import React from 'react';
import Link from 'next/link';
import { Clock, ShieldCheck } from 'lucide-react';
import { formatLandmarkCardShortName } from '@/lib/constants/locations';
import { getCategoryLabel } from '@/lib/constants/categories';
import { getOptimizedImageKitUrl } from '@/lib/imagekit-url';
import {
  cn,
  formatReferencePriceVnd,
  stripGiveawayTitlePrefix,
} from '@/lib/utils';
import type { ListingCardDto } from '@/services/search.service';
import { FavoriteHeartButton } from '@/components/listings/FavoriteHeartButton';
import { MannerTempBadge } from '@/components/shared/MannerTempBadge';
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
}: {
  item: ListingCardDto;
  isPreview?: boolean;
}): React.JSX.Element {
  const rawCoverImage = item.images[0]?.url;
  const coverImage = rawCoverImage
    ? isPreview
      ? rawCoverImage
      : getOptimizedImageKitUrl(rawCoverImage, 'card420')
    : undefined;

  const isReserved = item.status === 'RESERVED';
  const isPassed = item.status === 'PASSED';
  const isFree = item.isGiveaway || item.priceVnd <= 0;
  const displayTitle = isPreview
    ? item.title.trim()
      ? stripGiveawayTitlePrefix(item.title)
      : 'Tiêu đề món đồ sẽ hiển thị tại đây...'
    : stripGiveawayTitlePrefix(item.title);
  const postedLabel =
    item.postedRelativeLabel ?? formatDeterministicDateVi(item.createdAt);
  const shortLandmark = formatLandmarkCardShortName(item.landmarkShortName);
  const categoryShortName = getCategoryLabel(item.categorySlug, item.categoryName);

  const imageContent = (
    <>
      {coverImage ? (
        <img
          src={coverImage}
          alt={displayTitle}
          loading={isPreview ? undefined : 'lazy'}
          decoding="async"
          className={cn(
            'h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.02]',
            (isReserved || isPassed) && 'opacity-70 grayscale-[20%]'
          )}
        />
      ) : (
        <div className="flex h-full w-full flex-col items-center justify-center gap-1.5 bg-slate-100 p-4 text-center">
          <span className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-600">
            {item.academicMeta?.courseCode
              ? `Mã môn ${item.academicMeta.courseCode}`
              : 'Khung ảnh 1:1'}
          </span>
          <span className="line-clamp-1 max-w-[90%] text-[11px] text-slate-500">
            {categoryShortName}
          </span>
        </div>
      )}

      {isReserved || isPassed ? (
        <div className="absolute inset-0 flex items-center justify-center bg-slate-900/35">
          <span className="rounded-md bg-white/95 px-2.5 py-1 text-[11px] font-semibold text-slate-900">
            {isPassed ? 'Đã pass' : 'Đã hẹn'}
          </span>
        </div>
      ) : null}
    </>
  );

  const bodyContent = (
    <>
      <h3
        className={cn(
          'line-clamp-2 min-h-[40px] text-sm font-medium leading-5 text-slate-900 transition-colors',
          !isPreview && 'group-hover:text-[#047857]'
        )}
      >
        {displayTitle}
      </h3>

      <div className="space-y-1.5">
        <div className="flex min-h-[24px] flex-wrap items-baseline gap-x-1.5 gap-y-0.5 tabular-nums">
          {isFree ? (
            <span className="inline-flex items-center rounded-md bg-emerald-50 px-2 py-0.5 text-sm font-semibold text-emerald-700">
              0đ • Tặng
            </span>
          ) : (
            <span className="text-[15px] font-bold tracking-tight text-slate-900 sm:text-base">
              {formatReferencePriceVnd(item.priceVnd, false)}
            </span>
          )}

          {item.originalPriceVnd &&
          item.originalPriceVnd > item.priceVnd &&
          !isFree ? (
            <span className="text-xs text-slate-600 line-through tabular-nums">
              {new Intl.NumberFormat('vi-VN').format(item.originalPriceVnd)}đ
            </span>
          ) : null}
        </div>

        <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
          <div className="flex min-w-0 items-center gap-1">
            <span className="truncate">{shortLandmark}</span>
            {typeof item.distanceKm === 'number' ? (
              <span className="shrink-0 font-semibold text-[#047857] tabular-nums">
                • {item.distanceKm < 1 ? `${Math.round(item.distanceKm * 1000)}m` : `${item.distanceKm.toFixed(1)}km`}
              </span>
            ) : postedLabel ? (
              <span className="shrink-0">• {postedLabel}</span>
            ) : null}
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            {item.sellerMannerTempCelsius !== undefined ? (
              <MannerTempBadge celsius={item.sellerMannerTempCelsius} size="xs" />
            ) : null}
            {item.sellerIsEduVerified ? (
              <Tooltip>
                <TooltipTrigger asChild>
                  <span
                    aria-label="Người đăng đã xác thực email sinh viên .edu.vn"
                    className="inline-flex shrink-0 items-center text-[#047857]"
                  >
                    <ShieldCheck className="h-3.5 w-3.5" strokeWidth={2.1} />
                  </span>
                </TooltipTrigger>
                <TooltipContent side="top">
                  Người đăng đã xác thực email sinh viên .edu.vn
                </TooltipContent>
              </Tooltip>
            ) : null}
          </div>
        </div>
      </div>
    </>
  );

  return (
    <article className="surface-card surface-card-hover group relative flex flex-col overflow-hidden rounded-xl">
      {/* Khung ảnh vuông 1:1 cố định hình học */}
      <div className="relative aspect-square w-full overflow-hidden bg-slate-100">
        {isPreview ? (
          <div className="block h-full w-full">{imageContent}</div>
        ) : (
          <Link
            href={`/items/${item.slug}`}
            className="block h-full w-full focus-visible:outline-none"
          >
            {imageContent}
          </Link>
        )}

        {/* Chỉ hiển thị nhãn khung ưu tiên .edu.vn 15p đầu (KHÔNG lặp nhãn Tặng 0đ đè lên ảnh) */}
        {item.earlyAccessUnlockTimeVi ? (
          <div className="pointer-events-none absolute left-2 top-2">
            <span
              title="Ưu tiên sinh viên .edu.vn trong 15 phút đầu"
              className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-[#ECFDF5]/95 px-2 py-0.5 text-[10px] font-semibold text-[#047857] tabular-nums"
            >
              <Clock className="h-3 w-3" />
              Mở tự do lúc {item.earlyAccessUnlockTimeVi}
            </span>
          </div>
        ) : null}

        {/* Góc trên phải: Nút Tim lưu tin nền trắng đặc rõ ràng trên mọi ảnh */}
        {!isPreview ? (
          <div className="absolute right-2 top-2 z-10">
            <FavoriteHeartButton
              listingId={item.id}
              listingTitle={displayTitle}
            />
          </div>
        ) : null}
      </div>

      {/* Thân thẻ cố định chiều cao 3 tầng thông tin */}
      {isPreview ? (
        <div className="flex flex-1 flex-col justify-between gap-2 p-2.5 sm:p-3">
          {bodyContent}
        </div>
      ) : (
        <Link
          href={`/items/${item.slug}`}
          className="flex flex-1 flex-col justify-between gap-2 p-2.5 sm:p-3"
        >
          {bodyContent}
        </Link>
      )}
    </article>
  );
}
