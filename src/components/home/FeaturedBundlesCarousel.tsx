import React from 'react';
import Link from 'next/link';
import { ArrowRight, MapPin, PackageOpen, ShieldCheck } from 'lucide-react';
import { formatLandmarkCardShortName } from '@/lib/constants/locations';
import { getOptimizedImageKitUrl } from '@/lib/imagekit-url';
import {
  cn,
  formatReferencePriceVnd,
  formatUsernameHandle,
} from '@/lib/utils';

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
      <div className="flex flex-col items-start justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:flex-row sm:items-center">
        <div>
          <p className="text-sm font-semibold text-slate-900">
            Chưa có combo dọn phòng tại khu vực này
          </p>
          <p className="mt-0.5 text-xs text-slate-600">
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
        const shortLandmark = formatLandmarkCardShortName(
          bundle.landmarkShortName
        );

        return (
          <Link
            key={bundle.id}
            href={`/bundles/${bundle.slug}`}
            className="surface-card surface-card-hover group flex w-[300px] shrink-0 flex-col justify-between gap-3 rounded-xl p-4 lg:w-auto"
          >
            <div className="space-y-3">
              {/* Pill trạng thái rõ ràng — không dùng thanh tiến độ gây hiểu nhầm ngược */}
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="inline-flex items-center rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-700 tabular-nums">
                  {formatDeadlineShortVi(bundle.moveOutDeadlineIso)}
                </span>
                <span className="inline-flex items-center rounded-md bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 tabular-nums">
                  Còn {bundle.remainingActiveCount}/{bundle.totalItemsCount} món
                </span>
              </div>

              <div className="flex gap-3">
                <div className="grid h-[76px] w-[76px] shrink-0 grid-cols-2 grid-rows-2 gap-1 overflow-hidden rounded-lg bg-slate-100 p-1">
                  {slots.map((slot, sIdx) =>
                    slot?.url ? (
                      <img
                        key={sIdx}
                        src={getOptimizedImageKitUrl(slot.url, 'thumb')}
                        alt={slot.title}
                        loading="lazy"
                        decoding="async"
                        className="h-full w-full rounded-sm object-cover"
                      />
                    ) : (
                      <div
                        key={sIdx}
                        className={cn(
                          'flex items-center justify-center rounded-sm bg-white text-slate-300'
                        )}
                      >
                        <PackageOpen className="h-3 w-3" />
                      </div>
                    )
                  )}
                </div>

                <div className="min-w-0 flex-1 space-y-1">
                  <h3 className="line-clamp-2 min-h-[36px] text-[13px] font-semibold leading-[1.38] text-slate-900 group-hover:text-[#047857]">
                    {bundle.title}
                  </h3>
                  <p className="flex items-center gap-1 truncate text-xs text-slate-500">
                    <MapPin className="h-3 w-3 shrink-0 text-slate-400" />
                    <span className="truncate">{shortLandmark}</span>
                    {bundle.sellerIsEduVerified ? (
                      <ShieldCheck
                        aria-label="Người đăng đã xác thực email sinh viên .edu.vn"
                        className="h-3.5 w-3.5 shrink-0 text-[#047857]"
                      />
                    ) : null}
                  </p>
                  <p className="text-xs font-semibold text-slate-900 tabular-nums">
                    Còn lại:{' '}
                    {formatReferencePriceVnd(bundle.remainingReferencePriceVnd)}
                    {passedCount > 0 ? (
                      <span className="ml-1.5 font-normal text-slate-500">
                        • Đã pass {passedCount}
                      </span>
                    ) : null}
                  </p>
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between border-t border-slate-100 pt-2.5 text-xs">
              <span className="truncate text-slate-600">
                {formatUsernameHandle(bundle.sellerUsername)}
              </span>
              <span className="inline-flex shrink-0 items-center gap-0.5 font-medium text-[#047857] group-hover:underline">
                Xem danh sách
                <ArrowRight className="h-3 w-3" />
              </span>
            </div>
          </Link>
        );
      })}
    </div>
  );
}
