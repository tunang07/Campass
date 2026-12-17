import React from 'react';
import Link from 'next/link';
import { ArrowRight, BellPlus, X } from 'lucide-react';
import type { CampusClusterConfig } from '@/lib/constants/locations';
import { cn } from '@/lib/utils';
import type { ListingCardDto } from '@/modules/search';
import { ListingCard } from '@/components/listings/ListingCard';
import {
  FeaturedBundlesCarousel,
  type BundleShelfCardDto,
} from '@/components/home/FeaturedBundlesCarousel';
import { MetroCampusRadar } from '@/components/home/MetroCampusRadar';

export type HomeQuickFilter = 'all' | 'free' | 'under100k' | 'edu';

const QUICK_FILTERS: Array<{
  id: Exclude<HomeQuickFilter, 'free'>;
  label: string;
}> = [
  { id: 'all', label: 'Mới đăng' },
  { id: 'under100k', label: 'Dưới 100k' },
  { id: 'edu', label: 'Đã xác thực .edu.vn' },
];

function buildHomeHref(clusterSlug: string, filter: HomeQuickFilter): string {
  const params = new URLSearchParams();
  if (clusterSlug !== 'all') params.set('cluster', clusterSlug);
  if (filter !== 'all') params.set('filter', filter);
  const qs = params.toString();
  return qs ? `/?${qs}` : '/';
}

export function HomepageExperience({
  activeCluster,
  activeFilter,
  listings,
  nearbyFallbackListings,
  bundles,
}: {
  activeCluster: CampusClusterConfig;
  activeFilter: HomeQuickFilter;
  listings: ListingCardDto[];
  nearbyFallbackListings: ListingCardDto[];
  bundles: BundleShelfCardDto[];
}): React.JSX.Element {
  const firstBatch = listings.slice(0, 10);
  const secondBatch = listings.slice(10);
  const showColdStartMitigation =
    activeCluster.slug !== 'all' && listings.length < 4;

  const searchMoreHref = (() => {
    const qs = new URLSearchParams();
    if (activeCluster.district) qs.set('district', activeCluster.district);
    if (activeFilter === 'free') qs.set('giveaway', '1');
    if (activeFilter === 'under100k') qs.set('maxPrice', '100000');
    if (activeFilter === 'edu') qs.set('edu', '1');
    return qs.toString() ? `/search?${qs.toString()}` : '/search';
  })();

  return (
    <div className="mx-auto max-w-7xl space-y-6 px-3.5 py-5 sm:px-6">
      <MetroCampusRadar
        activeClusterSlug={activeCluster.slug}
        activeFilter={activeFilter}
      />

      {/* Lưới sản phẩm chính hiển thị ngay Above-the-Fold — bộ lọc nhanh nằm gọn cùng hàng tiêu đề */}
      <section
        aria-label="Tin mới đăng"
        className="scroll-mt-[calc(var(--header-height)+16px)]"
      >
        <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
            <h1 className="text-base font-semibold tracking-tight text-slate-900 sm:text-lg">
              {activeCluster.slug === 'all'
                ? 'Tin mới đăng quanh các trường Hà Nội'
                : `Tin mới đăng tại ${activeCluster.shortLabel}`}
            </h1>
            <span className="text-xs text-slate-500 tabular-nums">
              {listings.length} tin đang mở
            </span>
            {activeCluster.slug !== 'all' ? (
              <Link
                href={buildHomeHref('all', activeFilter)}
                className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-600 hover:bg-slate-50 hover:text-slate-900"
              >
                <span>{activeCluster.shortLabel}</span>
                <X className="h-3 w-3 text-slate-400" />
              </Link>
            ) : null}
          </div>

          <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-0.5 lg:shrink-0">
            {QUICK_FILTERS.map((f) => {
              const active = f.id === activeFilter;
              return (
                <Link
                  key={f.id}
                  href={buildHomeHref(activeCluster.slug, f.id)}
                  className={cn(
                    'inline-flex h-8 shrink-0 items-center rounded-lg border px-3 text-xs font-medium transition-colors',
                    active
                      ? 'border-slate-900 bg-slate-900 text-white'
                      : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50'
                  )}
                >
                  {f.label}
                </Link>
              );
            })}

            {activeFilter === 'free' ? (
              <Link
                href={buildHomeHref(activeCluster.slug, 'all')}
                className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 text-xs font-semibold text-emerald-700"
              >
                <span>0đ • Tặng</span>
                <X className="h-3 w-3" />
              </Link>
            ) : null}

            <Link
              href={searchMoreHref}
              className="ml-1 inline-flex h-8 shrink-0 items-center gap-1 rounded-lg px-2 text-xs font-medium text-slate-600 transition-colors hover:text-[#047857]"
            >
              <span>Lọc nâng cao</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </div>

        {firstBatch.length > 0 ? (
          <div className="grid grid-cols-2 gap-2.5 sm:gap-3.5 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
            {firstBatch.map((item) => (
              <ListingCard key={item.id} item={item} />
            ))}
          </div>
        ) : (
          <div className="flex flex-col items-start justify-between gap-3 rounded-xl border border-slate-200 bg-white p-5 sm:flex-row sm:items-center">
            <div>
              <p className="text-sm font-semibold text-slate-900">
                Chưa có tin phù hợp tại {activeCluster.shortLabel}
              </p>
              <p className="mt-0.5 text-xs text-slate-600">
                Thử đổi bộ lọc hoặc tạo thông báo săn đồ để nhận tin ngay khi có người đăng.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Link
                href="/dashboard/wishlist"
                className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#047857] px-3.5 text-xs font-medium text-white hover:bg-[#065F46]"
              >
                <BellPlus className="h-3.5 w-3.5" />
                Tạo thông báo săn đồ
              </Link>
              <Link
                href="/"
                className="inline-flex h-9 items-center rounded-lg border border-slate-200 bg-white px-3.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                Xem toàn Hà Nội
              </Link>
            </div>
          </div>
        )}
      </section>

      {/* Kệ ngang Combo dọn phòng đang mở */}
      <section
        aria-label="Combo dọn phòng đang mở"
        className="scroll-mt-[calc(var(--header-height)+16px)] space-y-3.5 border-t border-slate-200 pt-6"
      >
        <div className="flex items-end justify-between gap-2">
          <div className="space-y-0.5">
            <h2 className="text-base font-semibold tracking-tight text-slate-900 sm:text-lg">
              Combo dọn phòng đang mở
            </h2>
            <p className="text-xs text-slate-600">
              Thanh lý trọn bộ phòng trọ, ký túc xá trước hạn trả phòng
            </p>
          </div>
          <Link
            href="/bundles"
            className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-[#047857] hover:underline"
          >
            Xem tất cả combo
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>

        <FeaturedBundlesCarousel bundles={bundles} />
      </section>

      {/* Phần lưới tin lẻ tiếp theo — tách ranh giới rõ ràng với khối Combo */}
      {secondBatch.length > 0 ? (
        <section
          aria-label="Tin lẻ mới đăng quanh trường"
          className="mt-10 scroll-mt-[calc(var(--header-height)+16px)] border-t border-slate-200 pt-6"
        >
          <div className="mb-3.5 flex items-baseline justify-between gap-2">
            <h2 className="text-base font-semibold tracking-tight text-slate-900 sm:text-lg">
              Tin lẻ mới đăng quanh trường
            </h2>
            <span className="text-xs text-slate-500 tabular-nums">
              {secondBatch.length} tin tiếp theo
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2.5 sm:gap-3.5 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
            {secondBatch.map((item) => (
              <ListingCard key={item.id} item={item} />
            ))}
          </div>

          <div className="mt-6 flex justify-center">
            <Link
              href={searchMoreHref}
              className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-5 text-xs font-semibold text-slate-800 transition-colors hover:border-slate-300 hover:bg-slate-50"
            >
              Xem thêm tất cả tin đăng
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </section>
      ) : null}

      {/* Cơ chế Anti-Cold-Start: gợi ý khu vực lân cận Hà Nội */}
      {showColdStartMitigation && nearbyFallbackListings.length > 0 ? (
        <section
          aria-label="Gợi ý khu vực lân cận"
          className="mt-10 space-y-3.5 border-t border-slate-200 pt-6"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold tracking-tight text-slate-900">
                Gợi ý thêm đồ gần khu vực lân cận Hà Nội
              </h2>
              <p className="text-xs text-slate-600">
                Khu vực {activeCluster.shortLabel} hiện có ít tin khớp bộ lọc này.
              </p>
            </div>
            <Link
              href={`/dashboard/wishlist?district=${activeCluster.district ?? ''}`}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-800 hover:border-slate-300 hover:bg-slate-50"
            >
              <BellPlus className="h-3.5 w-3.5 text-[#047857]" />
              Tạo thông báo săn đồ tại khu vực này
            </Link>
          </div>

          <div className="grid grid-cols-2 gap-2.5 sm:gap-3.5 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
            {nearbyFallbackListings.map((item) => (
              <ListingCard key={item.id} item={item} />
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}
