'use client';

import React, { useCallback, useEffect, useState } from 'react';
import useEmblaCarousel from 'embla-carousel-react';
import {
  ArrowRight,
  BadgeCheck,
  ChevronLeft,
  ChevronRight,
  Heart,
  MapPin,
  PackageOpen,
} from 'lucide-react';
import { getOptimizedImageKitUrl } from '@/lib/imagekit-url';
import { cn, formatReferencePriceVnd } from '@/lib/utils';
import { MoveOutCountdown } from '@/components/bundles/MoveOutCountdown';
import {
  useCamPassStore,
  type InteractiveBundleDto,
} from '@/components/shared/CamPassInteractiveContext';

export function FeaturedBundlesCarousel({
  bundles,
  onOpenBundle,
  onCreateBundle,
}: {
  bundles: InteractiveBundleDto[];
  onOpenBundle: (bundleId: string) => void;
  onCreateBundle: () => void;
}): React.JSX.Element {
  const { savedBundleIds, toggleSaveBundle } = useCamPassStore();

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
            Chưa có Combo chuyển trọ nào trong cụm trường này
          </p>
          <p className="text-xs text-slate-600">
            Tạo trang Combo nhiều món kèm đồng hồ đếm ngược trong 60 giây để dán 1 link duy nhất
            lên nhóm Facebook trường.
          </p>
        </div>
        <button
          type="button"
          onClick={onCreateBundle}
          className="inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#F97316] to-[#EA580C] px-4 py-2 text-xs font-bold text-white shadow-xs hover:brightness-105 cursor-pointer"
        >
          <PackageOpen className="h-4 w-4" />
          Tạo Combo đầu tiên
        </button>
      </div>
    );
  }

  return (
    <div className="relative">
      <div className="overflow-hidden" ref={emblaRef}>
        <div className="flex gap-3">
          {bundles.map((bundle) => {
            const totalItemsCount = bundle.items.length;
            const remainingActiveItems = bundle.items.filter((i) => !i.isPassed);
            const remainingActiveCount = remainingActiveItems.length;
            const passedCount = Math.max(0, totalItemsCount - remainingActiveCount);
            const remainingReferencePriceVnd = remainingActiveItems.reduce(
              (acc, it) => acc + (it.isGiveaway ? 0 : it.priceVnd),
              0
            );
            const progressPct =
              totalItemsCount > 0
                ? Math.round((passedCount / totalItemsCount) * 100)
                : 0;
            const slots = Array.from({ length: 4 }).map(
              (_, idx) => bundle.items[idx] ?? null
            );
            const isSaved = savedBundleIds.includes(bundle.id);

            return (
              <div
                key={bundle.id}
                className="min-w-0 flex-[0_0_84%] sm:flex-[0_0_48%] xl:flex-[0_0_32.5%]"
              >
                <div className="surface-card surface-card-hover relative flex h-full flex-col justify-between gap-3 rounded-2xl p-3.5">
                  <div className="space-y-2.5">
                    {/* Top row: Orange Countdown + Remaining Counter + Save Heart */}
                    <div className="flex items-center justify-between gap-1.5">
                      <MoveOutCountdown
                        deadlineIso={bundle.moveOutDeadlineIso}
                        variant="compact"
                      />
                      <div className="flex items-center gap-1">
                        <span className="rounded-full bg-[#ECFDF5] px-2 py-0.5 text-[11px] font-bold text-[#047857] tabular-nums">
                          Còn {remainingActiveCount}/{totalItemsCount} món
                        </span>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleSaveBundle(bundle.id, bundle.title);
                          }}
                          aria-label={isSaved ? 'Bỏ lưu Combo' : 'Lưu Combo'}
                          aria-pressed={isSaved}
                          className={cn(
                            'inline-flex h-7 w-7 items-center justify-center rounded-full border transition-colors cursor-pointer',
                            isSaved
                              ? 'border-rose-200 bg-rose-50 text-rose-600'
                              : 'border-slate-200 bg-white text-slate-500 hover:text-rose-500'
                          )}
                        >
                          <Heart
                            className={cn(
                              'h-3.5 w-3.5',
                              isSaved && 'fill-rose-500 text-rose-500'
                            )}
                          />
                        </button>
                      </div>
                    </div>

                    {/* Clickable Body -> Opens BundleDetailDrawer */}
                    <button
                      type="button"
                      onClick={() => onOpenBundle(bundle.id)}
                      className="flex w-full gap-3 text-left cursor-pointer"
                    >
                      <div className="grid h-20 w-20 shrink-0 grid-cols-2 grid-rows-2 gap-1 overflow-hidden rounded-xl bg-[#EEF2F6] p-1">
                        {slots.map((slot, sIdx) =>
                          slot?.imageUrl ? (
                            <img
                              key={sIdx}
                              src={getOptimizedImageKitUrl(slot.imageUrl, 'thumb')}
                              alt={slot.title}
                              loading="lazy"
                              className={cn(
                                'h-full w-full rounded-md object-cover',
                                slot.isPassed && 'opacity-50 grayscale'
                              )}
                            />
                          ) : (
                            <div
                              key={sIdx}
                              className={cn(
                                'flex items-center justify-center rounded-md bg-white/90 px-0.5 text-center text-[9px] font-semibold',
                                slot?.isPassed
                                  ? 'text-slate-300 line-through'
                                  : 'text-slate-600'
                              )}
                            >
                              {slot ? (
                                <span className="line-clamp-1">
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
                          {formatReferencePriceVnd(remainingReferencePriceVnd)}
                        </p>
                      </div>
                    </button>
                  </div>

                  {/* Mini Progress Bar + Xem Combo -> */}
                  <div className="space-y-1.5 border-t border-slate-100 pt-2">
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-[#059669] to-[#10B981] transition-all duration-300"
                        style={{ width: `${Math.max(progressPct, 12)}%` }}
                      />
                    </div>
                    <div className="flex items-center justify-between text-[11px] font-semibold">
                      <span className="text-slate-500">@{bundle.sellerUsername}</span>
                      <button
                        type="button"
                        onClick={() => onOpenBundle(bundle.id)}
                        className="inline-flex items-center gap-0.5 font-bold text-[#059669] hover:underline cursor-pointer"
                      >
                        Xem Combo
                        <ArrowRight className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                </div>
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
