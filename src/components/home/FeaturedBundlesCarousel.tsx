'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import useEmblaCarousel from 'embla-carousel-react';
import {
  ArrowRight,
  BadgeCheck,
  ChevronLeft,
  ChevronRight,
  MapPin,
  PackageOpen,
} from 'lucide-react';
import { getOptimizedImageKitUrl } from '@/lib/imagekit-url';
import { formatReferencePriceVnd } from '@/lib/utils';
import { MoveOutCountdown } from '@/components/bundles/MoveOutCountdown';

export interface FeaturedBundleCardDto {
  id: string;
  slug: string;
  title: string;
  landmarkShortName: string;
  moveOutDeadlineIso: string;
  sellerUsername: string;
  sellerIsEduVerified: boolean;
  totalItemsCount: number;
  remainingActiveCount: number;
  remainingReferencePriceVnd: number;
  previewImages: Array<{ url: string; title: string }>;
}

export function FeaturedBundlesCarousel({
  bundles,
}: {
  bundles: FeaturedBundleCardDto[];
}): React.JSX.Element {
  const [emblaRef, emblaApi] = useEmblaCarousel({
    align: 'start',
    containScroll: 'trimSnaps',
    dragFree: true,
  });

  const [canPrev, setCanPrev] = useState(false);
  const [canNext, setCanNext] = useState(false);

  const onSelect = useCallback(() => {
    if (!emblaApi) return;
    setCanPrev(emblaApi.canScrollPrev());
    setCanNext(emblaApi.canScrollNext());
  }, [emblaApi]);

  useEffect(() => {
    if (!emblaApi) return;
    onSelect();
    emblaApi.on('select', onSelect);
    emblaApi.on('reInit', onSelect);
    return () => {
      emblaApi.off('select', onSelect);
      emblaApi.off('reInit', onSelect);
    };
  }, [emblaApi, onSelect]);

  if (bundles.length === 0) {
    return (
      <div className="flex flex-col items-start justify-between gap-3 rounded-2xl border border-dashed border-orange-200 bg-white/80 p-4 sm:flex-row sm:items-center">
        <div className="space-y-1">
          <p className="text-sm font-bold text-slate-900">
            Sắp trả phòng trọ / chuyển KTX?
          </p>
          <p className="text-xs text-slate-600">
            Tạo trang Combo 3–15 món kèm đồng hồ đếm ngược trong 60 giây để dán 1 link duy nhất lên
            nhóm Facebook trường.
          </p>
        </div>
        <Link
          href="/bundles/new"
          className="inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#F97316] to-[#EA580C] px-4 py-2 text-xs font-bold text-white shadow-xs hover:brightness-105"
        >
          <PackageOpen className="h-4 w-4" />
          Tạo Combo đầu tiên
        </Link>
      </div>
    );
  }

  return (
    <div className="relative">
      <div className="overflow-hidden" ref={emblaRef}>
        <div className="flex gap-3">
          {bundles.map((bundle) => {
            const passedCount = Math.max(
              0,
              bundle.totalItemsCount - bundle.remainingActiveCount
            );
            const progressPct =
              bundle.totalItemsCount > 0
                ? Math.round((passedCount / bundle.totalItemsCount) * 100)
                : 0;
            const slots = Array.from({ length: 4 }).map(
              (_, idx) => bundle.previewImages[idx] ?? null
            );

            return (
              <div
                key={bundle.id}
                className="min-w-0 flex-[0_0_84%] sm:flex-[0_0_48%] xl:flex-[0_0_32.5%]"
              >
                <Link
                  href={`/bundles/${bundle.slug}`}
                  className="surface-card surface-card-hover flex h-full flex-col justify-between gap-3 rounded-2xl p-3.5"
                >
                  <div className="space-y-2.5">
                    {/* Top row: Orange Countdown + Remaining Counter */}
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <MoveOutCountdown
                        deadlineIso={bundle.moveOutDeadlineIso}
                        variant="compact"
                      />
                      <span className="rounded-full bg-[#ECFDF5] px-2 py-0.5 text-[11px] font-bold text-[#047857] tabular-nums">
                        Còn {bundle.remainingActiveCount}/{bundle.totalItemsCount} món
                      </span>
                    </div>

                    {/* 2x2 Mini Collage + Title */}
                    <div className="flex gap-3">
                      <div className="grid h-20 w-20 shrink-0 grid-cols-2 grid-rows-2 gap-1 overflow-hidden rounded-xl bg-[#EEF2F6] p-1">
                        {slots.map((slot, sIdx) =>
                          slot?.url ? (
                            <img
                              key={sIdx}
                              src={getOptimizedImageKitUrl(slot.url, 'thumb')}
                              alt={slot.title}
                              loading="lazy"
                              className="h-full w-full rounded-md object-cover"
                            />
                          ) : (
                            <div
                              key={sIdx}
                              className="flex items-center justify-center rounded-md bg-white/90 text-[10px] font-bold text-slate-400"
                            >
                              {slot ? (
                                <span className="line-clamp-1 px-0.5 text-[9px] text-slate-600">
                                  {slot.title.split(' ')[0]}
                                </span>
                              ) : (
                                <PackageOpen className="h-3 w-3 text-slate-300" />
                              )}
                            </div>
                          )
                        )}
                      </div>

                      <div className="min-w-0 flex-1 space-y-1">
                        <h3 className="line-clamp-2 text-[14px] font-bold leading-snug text-slate-900">
                          {bundle.title}
                        </h3>
                        <p className="flex items-center gap-1 truncate text-[11px] font-medium text-slate-500">
                          <MapPin className="h-3 w-3 shrink-0 text-[#059669]" />
                          <span className="truncate">{bundle.landmarkShortName}</span>
                          {bundle.sellerIsEduVerified ? (
                            <BadgeCheck className="h-3.5 w-3.5 shrink-0 text-[#4F46E5]" />
                          ) : null}
                        </p>
                        <p className="text-[12px] font-bold text-[#047857] tabular-nums">
                          Tổng còn:{' '}
                          {formatReferencePriceVnd(bundle.remainingReferencePriceVnd)}
                        </p>
                      </div>
                    </div>
                  </div>

                  {/* Mini Progress Bar + Xem Combo */}
                  <div className="space-y-1.5 border-t border-slate-100 pt-2">
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-[#059669] to-[#10B981]"
                        style={{ width: `${Math.max(progressPct, 12)}%` }}
                      />
                    </div>
                    <div className="flex items-center justify-between text-[11px] font-semibold">
                      <span className="text-slate-500">@{bundle.sellerUsername}</span>
                      <span className="inline-flex items-center gap-0.5 font-bold text-[#059669]">
                        Xem Combo
                        <ArrowRight className="h-3 w-3" />
                      </span>
                    </div>
                  </div>
                </Link>
              </div>
            );
          })}
        </div>
      </div>

      {/* Desktop prev/next controls */}
      {canPrev ? (
        <button
          type="button"
          onClick={() => emblaApi?.scrollPrev()}
          aria-label="Combo trước"
          className="absolute -left-3 top-1/2 hidden h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-700 shadow-md hover:bg-slate-50 lg:flex cursor-pointer"
        >
          <ChevronLeft className="h-4 w-4" />
        </button>
      ) : null}
      {canNext ? (
        <button
          type="button"
          onClick={() => emblaApi?.scrollNext()}
          aria-label="Combo tiếp theo"
          className="absolute -right-3 top-1/2 hidden h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-700 shadow-md hover:bg-slate-50 lg:flex cursor-pointer"
        >
          <ChevronRight className="h-4 w-4" />
        </button>
      ) : null}
    </div>
  );
}
