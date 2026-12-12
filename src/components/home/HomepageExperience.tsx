import React from 'react';
import Link from 'next/link';
import { ArrowRight, BellPlus, MapPin } from 'lucide-react';
import {
  HANOI_CAMPUS_CLUSTERS,
  type CampusClusterConfig,
} from '@/lib/constants/clusters';
import { cn } from '@/lib/utils';
import type { ListingCardDto } from '@/services/search.service';
import { ListingCard } from '@/components/listings/ListingCard';
import {
  FeaturedBundlesCarousel,
  type BundleShelfCardDto,
} from '@/components/home/FeaturedBundlesCarousel';

export type HomeQuickFilter = 'all' | 'free' | 'under100k' | 'edu';

const QUICK_FILTERS: Array<{ id: HomeQuickFilter; label: string }> = [
  { id: 'all', label: 'Mới đăng' },
  { id: 'free', label: 'Góc tặng 0đ' },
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
    <div className="mx-auto max-w-7xl space-y-5 px-3.5 py-4 sm:px-6">
      {/* Product-First Bar: Cụm trường Hà Nội + Bộ lọc phẳng (Không Hero Banner) */}
      <section aria-label="Bộ lọc nhanh cụm trường" className="space-y-2.5">
        <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-0.5">
          {HANOI_CAMPUS_CLUSTERS.map((cluster) => {
            const active = cluster.slug === activeCluster.slug;
            return (
              <Link
                key={cluster.slug}
                href={buildHomeHref(cluster.slug, activeFilter)}
                className={cn(
                  'inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border px-3 text-xs font-medium transition-colors',
                  active
                    ? 'border-[#047857] bg-[#ECFDF5] font-semibold text-[#047857]'
                    : 'border-zinc-200 bg-white text-zinc-700 hover:border-zinc-300 hover:text-zinc-900'
                )}
              >
                {cluster.slug !== 'all' ? (
                  <MapPin className="h-3.5 w-3.5 shrink-0 opacity-70" />
                ) : null}
                <span>{cluster.shortLabel}</span>
              </Link>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto">
            {QUICK_FILTERS.map((f) => {
              const active = f.id === activeFilter;
              return (
                <Link
                  key={f.id}
                  href={buildHomeHref(activeCluster.slug, f.id)}
                  className={cn(
                    'inline-flex h-8 shrink-0 items-center rounded-md border px-2.5 text-xs font-medium transition-colors',
                    active
                      ? 'border-zinc-900 bg-zinc-900 text-white'
                      : 'border-zinc-200/80 bg-zinc-100/80 text-zinc-700 hover:bg-zinc-200/70'
                  )}
                >
                  {f.label}
                </Link>
              );
            })}
          </div>

          <Link
            href={searchMoreHref}
            className="hidden items-center gap-1 text-xs font-medium text-zinc-600 hover:text-[#047857] sm:inline-flex"
          >
            Lọc nâng cao
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      </section>

      {/* Lưới sản phẩm chính hiển thị ngay tầm mắt đầu tiên (Above-the-Fold) */}
      <section aria-label="Tin mới đăng">
        <div className="mb-3 flex items-baseline justify-between gap-2">
          <h1 className="text-[15px] font-semibold tracking-tight text-zinc-900 sm:text-base">
            {activeCluster.slug === 'all'
              ? 'Tin mới đăng quanh các trường Hà Nội'
              : `Tin đăng tại ${activeCluster.shortLabel}`}
          </h1>
          <span className="text-xs text-zinc-500 tabular-nums">
            {listings.length} tin đang mở
          </span>
        </div>

        {firstBatch.length > 0 ? (
          <div className="grid grid-cols-2 gap-2.5 sm:gap-3.5 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
            {firstBatch.map((item) => (
              <ListingCard key={item.id} item={item} />
            ))}
          </div>
        ) : (
          <div className="flex flex-col items-start justify-between gap-3 rounded-xl border border-zinc-200 bg-white p-5 sm:flex-row sm:items-center">
            <div>
              <p className="text-sm font-semibold text-zinc-900">
                Chưa có tin phù hợp tại {activeCluster.shortLabel}
              </p>
              <p className="mt-0.5 text-xs text-zinc-500">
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
                className="inline-flex h-9 items-center rounded-lg border border-zinc-200 bg-white px-3.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50"
              >
                Xem toàn Hà Nội
              </Link>
            </div>
          </div>
        )}
      </section>

      {/* Kệ ngang Combo Dọn Phòng Đang Mở đặt xen giữa luồng sản phẩm */}
      <section aria-label="Combo dọn phòng đang mở" className="space-y-3 pt-1">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-[15px] font-semibold tracking-tight text-zinc-900 sm:text-base">
              Combo dọn phòng đang mở
            </h2>
            <p className="text-xs text-zinc-500">
              Thanh lý trọn bộ phòng trọ, ký túc xá trước hạn trả phòng
            </p>
          </div>
          <Link
            href="/bundles"
            className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-[#047857] hover:underline"
          >
            Xem tất cả Combo
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>

        <FeaturedBundlesCarousel bundles={bundles} />
      </section>

      {/* Phần còn lại của lưới tin đăng (nếu > 10 tin) */}
      {secondBatch.length > 0 ? (
        <section aria-label="Thêm tin đăng mới">
          <div className="grid grid-cols-2 gap-2.5 sm:gap-3.5 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
            {secondBatch.map((item) => (
              <ListingCard key={item.id} item={item} />
            ))}
          </div>

          <div className="mt-5 flex justify-center">
            <Link
              href={searchMoreHref}
              className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-5 text-xs font-semibold text-zinc-800 transition-colors hover:border-zinc-300 hover:bg-zinc-50"
            >
              Xem thêm tất cả tin đăng
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </section>
      ) : null}

      {/* Cơ chế Anti-Cold-Start: Khi cụm trường đang lọc có < 4 tin, tự gợi ý khu vực lân cận Hà Nội */}
      {showColdStartMitigation && nearbyFallbackListings.length > 0 ? (
        <section
          aria-label="Gợi ý khu vực lân cận"
          className="space-y-3 border-t border-zinc-200 pt-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-[15px] font-semibold tracking-tight text-zinc-900">
                Gợi ý thêm đồ gần khu vực lân cận (Hà Nội)
              </h2>
              <p className="text-xs text-zinc-500">
                Cụm {activeCluster.shortLabel} hiện có ít tin khớp bộ lọc này.
              </p>
            </div>
            <Link
              href={`/dashboard/wishlist?district=${activeCluster.district ?? ''}`}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3 text-xs font-medium text-zinc-800 hover:border-zinc-300 hover:bg-zinc-50"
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
