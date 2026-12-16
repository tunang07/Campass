'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { toast } from 'sonner';
import {
  ArrowRight,
  BadgeCheck,
  Check,
  MapPin,
  PackageOpen,
  Share2,
  Sparkles,
} from 'lucide-react';
import { MoveOutCountdown } from '@/components/bundles/MoveOutCountdown';
import { Badge } from '@/components/ui/badge';
import { computeBundlePricingSummary } from '@/lib/bundles/pricing';
import {
  formatLandmarkCardShortName,
  HANOI_DISTRICT_LABELS,
  type HanoiDistrict,
} from '@/lib/constants/locations';
import { getOptimizedImageKitUrl } from '@/lib/imagekit-url';
import {
  cn,
  formatReferencePriceVnd,
  formatUsernameHandle,
} from '@/lib/utils';

export interface BundleCardData {
  id: string;
  slug: string;
  title: string;
  hanoiDistrict: HanoiDistrict;
  landmarkShortName: string;
  moveOutDeadlineIso: string;
  bundleDiscountNote: string | null;
  sellerUsername: string;
  sellerIsEduVerified: boolean;
  totalItemsCount: number;
  remainingActiveCount: number;
  remainingReferencePriceVnd: number;
  previewImages: Array<{ url: string; title: string }>;
}

async function copyUrlToClipboard(url: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(url);
      return true;
    } catch {
      // Fall through to legacy execCommand copy
    }
  }
  if (typeof document !== 'undefined') {
    try {
      const textarea = document.createElement('textarea');
      textarea.value = url;
      textarea.setAttribute('readonly', '');
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(textarea);
      return ok;
    } catch {
      return false;
    }
  }
  return false;
}

export function BundleCard({
  bundle,
}: {
  bundle: BundleCardData;
}): React.JSX.Element {
  const [copied, setCopied] = useState(false);

  const passedCount = Math.max(
    0,
    bundle.totalItemsCount - bundle.remainingActiveCount
  );
  const progressPercent =
    bundle.totalItemsCount > 0
      ? Math.round((passedCount / bundle.totalItemsCount) * 100)
      : 0;

  const pricing = computeBundlePricingSummary({
    remainingReferencePriceVnd: bundle.remainingReferencePriceVnd,
    bundleDiscountNote: bundle.bundleDiscountNote,
    remainingActiveCount: bundle.remainingActiveCount,
  });

  const slots = Array.from({ length: 4 }).map(
    (_, i) => bundle.previewImages[i] ?? null
  );

  const detailHref = `/bundles/${bundle.slug}`;

  const handleShareLink = async () => {
    const shareUrl =
      typeof window !== 'undefined'
        ? `${window.location.origin}${detailHref}`
        : detailHref;

    const ok = await copyUrlToClipboard(shareUrl);
    if (ok) {
      setCopied(true);
      toast.success(
        'Đã sao chép link combo — dán ngay vào nhóm Zalo/lớp!'
      );
      window.setTimeout(() => setCopied(false), 2400);
    } else {
      toast.info(
        'Không thể tự động sao chép — bạn hãy mở chi tiết combo để copy link.'
      );
    }
  };

  return (
    <article className="surface-card surface-card-hover group flex flex-col justify-between gap-4 rounded-xl p-4 sm:p-5">
      <div className="space-y-3.5">
        {/* Hàng trên: Đồng hồ đếm ngược tông ấm mộc mạc + Số món còn lại */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <MoveOutCountdown
            deadlineIso={bundle.moveOutDeadlineIso}
            variant="compact"
          />
          <Badge
            variant="default"
            className="border-[#A7F3D0] bg-[#ECFDF5] text-[#065F46] tabular-nums"
          >
            Còn {bundle.remainingActiveCount}/{bundle.totalItemsCount} món
          </Badge>
        </div>

        {/* Nội dung chính: Collage ảnh 2x2 + Tiêu đề + Giá mua lẻ / Ôm trọn + Địa điểm */}
        <div className="flex gap-3.5">
          <Link
            href={detailHref}
            aria-label={`Xem chi tiết ${bundle.title}`}
            className="grid h-24 w-24 shrink-0 grid-cols-2 grid-rows-2 gap-1 overflow-hidden rounded-lg border border-[#E7E5E0] bg-[#F5F4F0] p-1 transition-opacity group-hover:opacity-95"
          >
            {slots.map((slot, idx) =>
              slot?.url ? (
                <img
                  key={idx}
                  src={getOptimizedImageKitUrl(slot.url, 'thumb')}
                  alt={slot.title}
                  loading="lazy"
                  decoding="async"
                  className="h-full w-full rounded-sm object-cover"
                />
              ) : (
                <div
                  key={idx}
                  className="flex items-center justify-center rounded-sm bg-white px-1 text-center text-[#A8A29E]"
                >
                  <PackageOpen className="h-3.5 w-3.5" />
                </div>
              )
            )}
          </Link>

          <div className="min-w-0 flex-1 space-y-1.5">
            <h2 className="line-clamp-2 text-sm font-semibold leading-snug text-[#1C1917] sm:text-[15px]">
              <Link
                href={detailHref}
                className="transition-colors hover:text-[#065F46]"
              >
                {bundle.title}
              </Link>
            </h2>

            {/* Tách rõ Tổng mua lẻ & Ôm trọn combo (Tiết kiệm ...) */}
            {pricing.hasAllInDeal && pricing.allInPriceVnd !== null ? (
              <div className="space-y-0.5 tabular-nums">
                <p className="text-[11px] text-[#78716C]">
                  Tổng mua lẻ:{' '}
                  <span className="font-medium text-[#57534E] line-through">
                    {formatReferencePriceVnd(pricing.retailTotalVnd, false)}
                  </span>
                </p>
                <p className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs font-semibold text-[#065F46]">
                  <span>
                    Ôm trọn combo:{' '}
                    <strong className="font-bold">
                      {formatReferencePriceVnd(pricing.allInPriceVnd, false)}
                    </strong>
                  </span>
                  {pricing.savingsShortLabel ? (
                    <span className="inline-flex items-center rounded-md border border-[#A7F3D0] bg-[#ECFDF5] px-1.5 py-0.5 text-[10px] font-semibold text-[#065F46]">
                      Tiết kiệm {pricing.savingsShortLabel}
                    </span>
                  ) : null}
                </p>
              </div>
            ) : (
              <p className="text-xs font-semibold text-[#065F46] tabular-nums">
                Tổng mua lẻ:{' '}
                {formatReferencePriceVnd(pricing.retailTotalVnd)}
              </p>
            )}

            <p className="flex items-center gap-1 truncate text-xs text-[#57534E]">
              <MapPin className="h-3.5 w-3.5 shrink-0 text-[#78716C]" />
              <span className="truncate">
                {formatLandmarkCardShortName(bundle.landmarkShortName)} •{' '}
                {HANOI_DISTRICT_LABELS[bundle.hanoiDistrict]}
              </span>
            </p>
          </div>
        </div>

        {/* Ghi chú ưu đãi thêm từ chủ phòng */}
        {bundle.bundleDiscountNote ? (
          <div className="flex items-start gap-1.5 rounded-lg border border-[#E7E5E0] bg-[#FAF9F6] px-3 py-2 text-xs text-[#57534E]">
            <Sparkles className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#065F46]" />
            <span className="line-clamp-2 leading-relaxed">
              {bundle.bundleDiscountNote}
            </span>
          </div>
        ) : null}

        {/* Thanh tiến độ dọn phòng nhỏ gọn */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2 text-[11px] tabular-nums">
            <span
              className={cn(
                'font-medium',
                passedCount > 0 ? 'text-[#1C1917]' : 'text-[#57534E]'
              )}
            >
              Đã pass {passedCount}/{bundle.totalItemsCount} món
            </span>
            <span className="text-[#78716C]">{progressPercent}% dọn xong</span>
          </div>
          <div
            role="progressbar"
            aria-valuenow={progressPercent}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label={`Đã pass ${passedCount}/${bundle.totalItemsCount} món`}
            className="h-1.5 w-full overflow-hidden rounded-full bg-[#EFECE6]"
          >
            <div
              className="h-full rounded-full bg-[#065F46] transition-all duration-300"
              style={{
                width: `${passedCount > 0 ? Math.max(progressPercent, 8) : 0}%`,
              }}
            />
          </div>
        </div>
      </div>

      {/* Chân thẻ: Tác giả sinh viên + Nút Chia sẻ link + Link Xem chi tiết */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#F0EEE9] pt-3 text-xs">
        <Link
          href={`/u/${bundle.sellerUsername.toLowerCase()}`}
          className="inline-flex min-w-0 items-center gap-1 font-medium text-[#57534E] transition-colors hover:text-[#1C1917]"
        >
          <span className="truncate">
            {formatUsernameHandle(bundle.sellerUsername)}
          </span>
          {bundle.sellerIsEduVerified ? (
            <BadgeCheck
              aria-label="Sinh viên đã xác thực .edu.vn"
              className="h-3.5 w-3.5 shrink-0 text-[#065F46]"
            />
          ) : null}
        </Link>

        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={handleShareLink}
            className={cn(
              'inline-flex h-8 cursor-pointer items-center gap-1 rounded-lg border px-2.5 text-xs font-medium transition-colors',
              copied
                ? 'border-[#A7F3D0] bg-[#ECFDF5] text-[#065F46]'
                : 'border-[#D6D3CD] bg-white text-[#1C1917] hover:bg-[#F5F4F0]'
            )}
          >
            {copied ? (
              <>
                <Check className="h-3.5 w-3.5 text-[#065F46]" />
                <span>Đã sao chép</span>
              </>
            ) : (
              <>
                <Share2 className="h-3.5 w-3.5 text-[#57534E]" />
                <span>Chia sẻ link</span>
              </>
            )}
          </button>

          <Link
            href={detailHref}
            className="inline-flex h-8 items-center gap-1 rounded-lg px-1.5 font-semibold text-[#065F46] transition-colors hover:bg-[#ECFDF5]/70"
          >
            <span>Xem chi tiết</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      </div>
    </article>
  );
}
