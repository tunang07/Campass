import React, { Suspense } from 'react';
import Link from 'next/link';
import { connection } from 'next/server';
import { ArrowRight, BellPlus, MapPin, RotateCcw, SearchX } from 'lucide-react';
import { ListingCard } from '@/components/listings/ListingCard';
import {
  FacetedSearchSidebar,
  MobileSearchFilterBar,
  RadiusQuickFilterBar,
  SearchResultsHeaderBar,
} from '@/components/search/SearchFilterPanels';
import { getCategoryLabel } from '@/lib/constants/categories';
import {
  HANOI_DISTRICTS,
  HANOI_DISTRICT_LABELS,
  type HanoiDistrict,
} from '@/lib/constants/locations';
import {
  getCachedDistrictActiveCounts,
  getCachedReferenceData,
} from '@/lib/dal/cached-storefront';
import { searchListings } from '@/services/search.service';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';

const VALID_CONDITIONS = new Set(['LIKE_NEW', 'GOOD', 'FAIR', 'WELL_USED']);
const VALID_SORTS = new Set(['newest', 'price_asc', 'price_desc', 'nearest']);

type SearchPageParams = Promise<{
  q?: string;
  district?: string;
  origin?: string;
  radius?: string;
  category?: string;
  giveaway?: string;
  minPrice?: string;
  maxPrice?: string;
  condition?: string;
  exam?: string;
  edu?: string;
  sort?: string;
  cursor?: string;
}>;

function SearchPageSkeleton(): React.JSX.Element {
  return (
    <div className="mx-auto max-w-7xl space-y-5 px-3.5 py-5 sm:px-6 sm:py-6">
      <div className="space-y-1.5">
        <Skeleton className="h-7 w-64" />
        <Skeleton className="h-4 w-96 max-w-full" />
      </div>
      <Skeleton className="h-14 w-full" />
      <div className="flex items-start gap-6">
        <Skeleton className="hidden h-[560px] w-[240px] shrink-0 lg:block" />
        <div className="grid min-w-0 flex-1 grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4">
          <Skeleton className="h-60 w-full rounded-xl" />
          <Skeleton className="h-60 w-full rounded-xl" />
          <Skeleton className="h-60 w-full rounded-xl" />
          <Skeleton className="h-60 w-full rounded-xl" />
        </div>
      </div>
    </div>
  );
}

async function SearchResultsContent({
  searchParams,
}: {
  searchParams: SearchPageParams;
}): Promise<React.JSX.Element> {
  await connection();
  const params = await searchParams;

  const validDistrict = HANOI_DISTRICTS.includes(params.district as HanoiDistrict)
    ? (params.district as HanoiDistrict)
    : undefined;

  const validCondition = VALID_CONDITIONS.has(params.condition ?? '')
    ? (params.condition as 'LIKE_NEW' | 'GOOD' | 'FAIR' | 'WELL_USED')
    : undefined;

  const validSort = VALID_SORTS.has(params.sort ?? '')
    ? (params.sort as 'newest' | 'price_asc' | 'price_desc' | 'nearest')
    : 'newest';

  const minPriceNum = params.minPrice ? Number(params.minPrice) : undefined;
  const maxPriceNum = params.maxPrice ? Number(params.maxPrice) : undefined;
  const parsedRadiusKm = params.radius ? Number(params.radius) : undefined;
  const validOrigin = params.origin?.trim() || undefined;
  const validRadiusKm =
    validOrigin &&
    typeof parsedRadiusKm === 'number' &&
    Number.isFinite(parsedRadiusKm) &&
    parsedRadiusKm >= 0.5 &&
    parsedRadiusKm <= 25
      ? parsedRadiusKm
      : validOrigin
        ? 3
        : undefined;

  const [referenceData, districtCounts, result] = await Promise.all([
    getCachedReferenceData(),
    getCachedDistrictActiveCounts(),
    searchListings({
      query: params.q,
      district: validDistrict,
      originLandmarkId: validOrigin,
      radiusKm: validRadiusKm,
      categorySlug: params.category || undefined,
      onlyGiveaway: params.giveaway === '1',
      onlyEduVerified: params.edu === '1',
      condition: validCondition,
      minPriceVnd:
        typeof minPriceNum === 'number' && !Number.isNaN(minPriceNum)
          ? minPriceNum
          : undefined,
      maxPriceVnd:
        typeof maxPriceNum === 'number' && !Number.isNaN(maxPriceNum)
          ? maxPriceNum
          : undefined,
      examTag: params.exam || undefined,
      sort: validSort,
      cursor: params.cursor,
      limit: 16,
    }),
  ]);

  const categoryFacets = referenceData.categories.map((c) => ({
    slug: c.slug,
    name: getCategoryLabel(c.slug, c.name),
  }));

  const nextCursorParams = new URLSearchParams();
  if (params.q) nextCursorParams.set('q', params.q);
  if (validDistrict) nextCursorParams.set('district', validDistrict);
  if (validOrigin) nextCursorParams.set('origin', validOrigin);
  if (validRadiusKm !== undefined) {
    nextCursorParams.set('radius', String(validRadiusKm));
  }
  if (params.category) nextCursorParams.set('category', params.category);
  if (params.giveaway === '1') nextCursorParams.set('giveaway', '1');
  if (params.minPrice) nextCursorParams.set('minPrice', params.minPrice);
  if (params.maxPrice) nextCursorParams.set('maxPrice', params.maxPrice);
  if (validCondition) nextCursorParams.set('condition', validCondition);
  if (params.exam) nextCursorParams.set('exam', params.exam);
  if (params.edu === '1') nextCursorParams.set('edu', '1');
  if (validSort !== 'newest') nextCursorParams.set('sort', validSort);
  if (result.nextCursor) nextCursorParams.set('cursor', result.nextCursor);

  const scopeLabel = validDistrict
    ? HANOI_DISTRICT_LABELS[validDistrict]
    : 'toàn Hà Nội';

  return (
    <div className="mx-auto max-w-7xl space-y-5 px-3.5 py-5 sm:px-6 sm:py-6">
      <div className="scroll-mt-[calc(var(--header-height)+16px)] space-y-0.5">
        <h1 className="text-lg font-semibold tracking-tight text-slate-900 sm:text-xl">
          {params.q
            ? `Kết quả cho "${params.q}" tại ${scopeLabel}`
            : `Tìm đồ sinh viên tại ${scopeLabel}`}
        </h1>
        <p className="text-xs text-slate-600">
          Hỗ trợ tiếng lóng sinh viên Hà Nội &amp; mã học phần (VD: gt1 bk, ca nau mi, casio 580, prf192).
        </p>
      </div>

      <Suspense fallback={<Skeleton className="h-14 w-full" />}>
        <RadiusQuickFilterBar />
      </Suspense>

      <Suspense fallback={<Skeleton className="h-24 w-full lg:hidden" />}>
        <MobileSearchFilterBar
          categories={categoryFacets}
          resultCount={result.items.length}
        />
      </Suspense>

      <div className="flex items-start gap-6">
        <Suspense
          fallback={
            <Skeleton className="hidden h-[560px] w-[240px] shrink-0 lg:block" />
          }
        >
          <FacetedSearchSidebar
            categories={categoryFacets}
            districtCounts={districtCounts}
          />
        </Suspense>

        <div className="min-w-0 flex-1 space-y-4 pt-0.5">
          <Suspense fallback={<Skeleton className="h-9 w-full" />}>
            <SearchResultsHeaderBar
              resultCount={result.items.length}
              categories={categoryFacets}
            />
          </Suspense>

          {result.items.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-zinc-200 bg-white p-10 text-center">
              <span className="flex h-12 w-12 items-center justify-center rounded-lg bg-zinc-100 text-zinc-500">
                <SearchX className="h-6 w-6" />
              </span>
              <div className="max-w-md space-y-1">
                <p className="text-sm font-semibold text-zinc-900">
                  Không tìm thấy tin đăng phù hợp tại {scopeLabel}
                </p>
                <p className="text-xs leading-relaxed text-zinc-500">
                  Thử bỏ bớt điều kiện lọc, tìm rộng ra toàn Hà Nội hoặc tạo thông báo săn giáo trình.
                </p>
              </div>
              <div className="flex flex-wrap justify-center gap-2 pt-1">
                {validDistrict ? (
                  <Button asChild size="sm">
                    <Link
                      href={
                        params.q
                          ? `/search?q=${encodeURIComponent(params.q)}`
                          : '/search'
                      }
                    >
                      <MapPin className="h-3.5 w-3.5" />
                      Tìm toàn Hà Nội
                    </Link>
                  </Button>
                ) : null}
                <Button asChild variant="outline" size="sm">
                  <Link href="/dashboard/wishlist">
                    <BellPlus className="h-3.5 w-3.5" />
                    Tạo thông báo săn đồ
                  </Link>
                </Button>
                <Button asChild variant="ghost" size="sm">
                  <Link href="/search">
                    <RotateCcw className="h-3.5 w-3.5" />
                    Xóa bộ lọc
                  </Link>
                </Button>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-2.5 sm:gap-3.5 md:grid-cols-3 xl:grid-cols-4">
              {result.items.map((item) => (
                <ListingCard key={item.id} item={item} />
              ))}
            </div>
          )}

          {result.nextCursor ? (
            <div className="flex justify-center pt-2">
              <Button asChild variant="outline">
                <Link href={`/search?${nextCursorParams.toString()}`}>
                  Xem thêm kết quả
                  <ArrowRight className="h-4 w-4" />
                </Link>
              </Button>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}

export default function SearchPage({
  searchParams,
}: {
  searchParams: SearchPageParams;
}): React.JSX.Element {
  return (
    <Suspense fallback={<SearchPageSkeleton />}>
      <SearchResultsContent searchParams={searchParams} />
    </Suspense>
  );
}
