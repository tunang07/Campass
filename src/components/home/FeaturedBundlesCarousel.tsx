import React from 'react';
import Link from 'next/link';
import { ArrowRight, BadgeCheck, MapPin, PackageOpen } from 'lucide-react';
import { getOptimizedImageKitUrl } from '@/lib/imagekit-url';
import { cn, formatReferencePriceVnd } from '@/lib/utils';

export interface BundleShelfCardDto {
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
  previewImages: Array<{ title: string; url: string | null }>;
}

function formatDeadlineShortVi(deadlineIso: string): string {
  const dt = new Date(deadlineIso);
  if (Number.isNaN(dt.getTime())) return 'Sắp trả phòng';
  return `Trước ${new Intl.DateTimeFormat('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    timeZone: 'Asia/Ho_Chi_Minh',
  }).format(dt)}`;
}

export function FeaturedBundlesCarousel({
  bundles,
}: {
  bundles: BundleShelfCardDto[];
}): React.JSX.Element {
  if (bundles.length === 0) {
    return (
      <div className="flex flex-col items-start justify-between gap-3 rounded-xl border border-zinc-200 bg-white p-4 sm:flex-row sm:items-center">
        <div>
          <p className="text-sm font-semibold text-zinc-900">
            Chưa có combo dọn phòng tại khu vực này
          </p>
          <p className="mt-0.5 text-xs text-zinc-500">
            Gom nhiều món đồ phòng trọ vào một đường link duy nhất để chia sẻ nhanh.
          </p>
        </div>
        <Link
          href="/bundles/new"
          className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg bg-[#047857] px-3.5 text-xs font-medium text-white hover:bg-[#065F46]"
        >
          Tạo combo dọn phòng
        </Link>
      </div>
    );
  }

  return (
    <div className="no-scrollbar flex gap-3 overflow-x-auto pb-1 lg:grid lg:grid-cols-3 lg:overflow-visible">
      {bundles.slice(0, 3).map((bundle) => {
        const slots = Array.from({ length: 4 }).map(
          (_, idx) => bundle.previewImages[idx] ?? null
        );
        const passedCount = Math.max(
          0,
          bundle.totalItemsCount - bundle.remainingActiveCount
        );
        const progressPct =
          bundle.totalItemsCount > 0
            ? Math.round((passedCount / bundle.totalItemsCount) * 100)
            : 0;

        return (
          <Link
            key={bundle.id}
            href={`/bundles/${bundle.slug}`}
            className="surface-card surface-card-hover group flex w-[300px] shrink-0 flex-col justify-between gap-3 rounded-xl p-3.5 lg:w-auto"
          >
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2 text-[11px]">
                <span className="rounded-md border border-zinc-200/80 bg-zinc-100 px-2 py-0.5 font-medium text-zinc-700">
                  {formatDeadlineShortVi(bundle.moveOutDeadlineIso)}
                </span>
                <span className="font-semibold text-[#047857] tabular-nums">
                  Còn {bundle.remainingActiveCount}/{bundle.totalItemsCount} món
                </span>
              </div>

              <div className="flex gap-3">
                <div className="grid h-[76px] w-[76px] shrink-0 grid-cols-2 grid-rows-2 gap-1 overflow-hidden rounded-lg bg-[#F4F4F5] p-1">
                  {slots.map((slot, sIdx) =>
                    slot?.url ? (
                      <img
                        key={sIdx}
                        src={getOptimizedImageKitUrl(slot.url, 'thumb')}
                        alt={slot.title}
                        loading="lazy"
                        className="h-full w-full rounded-sm object-cover"
                      />
                    ) : (
                      <div
                        key={sIdx}
                        className={cn(
                          'flex items-center justify-center rounded-sm bg-white text-zinc-300'
                        )}
                      >
                        <PackageOpen className="h-3 w-3" />
                      </div>
                    )
                  )}
                </div>

                <div className="min-w-0 flex-1 space-y-1">
                  <h3 className="line-clamp-2 text-[13px] font-semibold leading-snug text-zinc-900 group-hover:text-[#047857]">
                    {bundle.title}
                  </h3>
                  <p className="flex items-center gap-1 truncate text-[11px] text-zinc-500">
                    <MapPin className="h-3 w-3 shrink-0 text-zinc-400" />
                    <span className="truncate">{bundle.landmarkShortName}</span>
                    {bundle.sellerIsEduVerified ? (
                      <BadgeCheck className="h-3.5 w-3.5 shrink-0 text-[#047857]" />
                    ) : null}
                  </p>
                  <p className="text-xs font-semibold text-zinc-900 tabular-nums">
                    Còn lại:{' '}
                    {formatReferencePriceVnd(bundle.remainingReferencePriceVnd)}
                  </p>
                </div>
              </div>
            </div>

            <div className="space-y-1.5 border-t border-zinc-100 pt-2">
              <div className="h-1 w-full overflow-hidden rounded-full bg-zinc-100">
                <div
                  className="h-full rounded-full bg-[#047857]"
                  style={{ width: `${Math.max(progressPct, 8)}%` }}
                />
              </div>
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-zinc-500">@{bundle.sellerUsername}</span>
                <span className="inline-flex items-center gap-0.5 font-medium text-[#047857] group-hover:underline">
                  Xem danh sách
                  <ArrowRight className="h-3 w-3" />
                </span>
              </div>
            </div>
          </Link>
        );
      })}
    </div>
  );
}
