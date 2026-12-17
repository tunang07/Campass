import React, { Suspense } from 'react';
import Link from 'next/link';
import { connection } from 'next/server';
import {
  ArrowRight,
  MapPin,
  Megaphone,
  RotateCcw,
  SearchX,
} from 'lucide-react';
import { ListingCard } from '@/components/listings/ListingCard';
import {
  ActiveFilterChipsBar,
  FacetedSearchSidebar,
  MobileSearchFilterBar,
  RadiusQuickFilterBar,
  SearchSortAndCountControl,
} from '@/components/search/SearchFilterPanels';
import type { ListingLane } from '@/db/schema';
import { getQuickRadiusAnchorBySlug } from '@/lib/constants/academics';
import {
  CATEGORY_BY_SLUG,
  getCategoryLabel,
} from '@/lib/constants/categories';
import {
  getLandmarkBySlug,
  getLandmarkDistrictBySlug,
} from '@/lib/constants/hanoi';
import {
  HANOI_DISTRICTS,
  HANOI_DISTRICT_LABELS,
  type HanoiDistrict,
} from '@/lib/constants/locations';
import { getCachedReferenceData } from '@/lib/dal/cached-storefront';
import { getSearchFacetCounts, searchListings } from '@/modules/search';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { ListingCardSkeleton, Skeleton } from '@/components/ui/skeleton';

const VALID_CONDITIONS = new Set(['LIKE_NEW', 'GOOD', 'FAIR', 'WELL_USED']);
const VALID_SORTS = new Set(['newest', 'price_asc', 'price_desc', 'nearest']);
const VALID_LANES = new Set<ListingLane>([
  'COMMUNITY_PASS',
  'NEW_DORM_ESSENTIALS',
]);

type SearchPageParams = Promise<{
  q?: string;
  district?: string;
  landmark?: string;
  origin?: string;
  radius?: string;
  category?: string;
  giveaway?: string;
  lane?: string;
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
    <div className="mx-auto max-w-7xl space-y-3.5 px-3.5 py-4 sm:px-6 sm:py-5">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1.5">
          <Skeleton className="h-6 w-64" />
          <Skeleton className="h-3.5 w-80 max-w-full" />
        </div>
        <div className="flex items-center gap-3">
          <Skeleton className="h-5 w-16" />
          <Skeleton className="hidden h-8 w-36 sm:block" />
        </div>
      </div>
      <Skeleton className="h-11 w-full rounded-xl" />
      <div className="flex items-start gap-6">
        <Skeleton className="hidden h-[540px] w-[244px] shrink-0 rounded-xl lg:block" />
        <div className="grid min-w-0 flex-1 grid-cols-2 gap-4 lg:grid-cols-3 xl:grid-cols-4">
          {Array.from({ length: 8 }).map((_, idx) => (
            <ListingCardSkeleton key={idx} />
          ))}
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
  const validLane = VALID_LANES.has(params.lane as ListingLane)
    ? (params.lane as ListingLane)
    : undefined;

  const validLandmark = (params.landmark ?? params.origin)?.trim() || undefined;
  const parsedRadiusKm = params.radius ? Number(params.radius) : undefined;
  const validRadiusKm =
    validLandmark &&
    typeof parsedRadiusKm === 'number' &&
    Number.isFinite(parsedRadiusKm) &&
    parsedRadiusKm >= 0.5 &&
    parsedRadiusKm <= 25
      ? parsedRadiusKm
      : validLandmark
        ? 3
        : undefined;

  // Single Source of Truth vị trí: nếu đang lọc quanh landmark + radius thì không khóa cứng theo quận để bán kính mở rộng mượt
  const effectiveDistrict = validLandmark ? undefined : validDistrict;

  const requestedSort = VALID_SORTS.has(params.sort ?? '')
    ? (params.sort as 'newest' | 'price_asc' | 'price_desc' | 'nearest')
    : 'newest';
  const validSort =
    requestedSort === 'nearest' && !validLandmark ? 'newest' : requestedSort;

  const minPriceNum = params.minPrice ? Number(params.minPrice) : undefined;
  const maxPriceNum = params.maxPrice ? Number(params.maxPrice) : undefined;

  const sharedFilter = {
    query: params.q,
    district: effectiveDistrict,
    originLandmarkId: validLandmark,
    radiusKm: validRadiusKm,
    categorySlug: params.category || undefined,
    onlyGiveaway: params.giveaway === '1',
    onlyEduVerified: params.edu === '1',
    listingLane: validLane,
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
  };

  const [referenceData, facets, result] = await Promise.all([
    getCachedReferenceData(),
    getSearchFacetCounts(sharedFilter),
    searchListings({
      ...sharedFilter,
      sort: validSort,
      cursor: params.cursor,
      limit: 16,
    }),
  ]);

  // Ẩn danh mục Xe máy > 50cc (18+) khỏi danh sách mặc định để giữ đúng tệp đồ sinh viên an toàn
  const categoryFacets = referenceData.categories
    .filter((c) => {
      const def = CATEGORY_BY_SLUG[c.slug];
      return def ? def.showInStorefrontNav : c.slug !== 'phuong-tien-dang-ky-18-plus';
    })
    .map((c) => ({
      slug: c.slug,
      name: getCategoryLabel(c.slug, c.name),
    }));

  const nextCursorParams = new URLSearchParams();
  if (params.q) nextCursorParams.set('q', params.q);
  if (effectiveDistrict) nextCursorParams.set('district', effectiveDistrict);
  if (validLandmark) nextCursorParams.set('landmark', validLandmark);
  if (validRadiusKm !== undefined) {
    nextCursorParams.set('radius', String(validRadiusKm));
  }
  if (params.category) nextCursorParams.set('category', params.category);
  if (params.giveaway === '1') nextCursorParams.set('giveaway', '1');
  if (validLane) nextCursorParams.set('lane', validLane);
  if (params.minPrice) nextCursorParams.set('minPrice', params.minPrice);
  if (params.maxPrice) nextCursorParams.set('maxPrice', params.maxPrice);
  if (validCondition) nextCursorParams.set('condition', validCondition);
  if (params.exam) nextCursorParams.set('exam', params.exam);
  if (params.edu === '1') nextCursorParams.set('edu', '1');
  if (validSort !== 'newest') nextCursorParams.set('sort', validSort);
  if (result.nextCursor) nextCursorParams.set('cursor', result.nextCursor);

  const landmarkLabel = validLandmark
    ? (getQuickRadiusAnchorBySlug(validLandmark)?.label ??
      getLandmarkBySlug(validLandmark)?.shortName ??
      validLandmark)
    : null;
  const landmarkDistrict = getLandmarkDistrictBySlug(validLandmark);
  const activeDistrictForWanted = effectiveDistrict ?? landmarkDistrict ?? undefined;

  const scopeLabel = landmarkLabel
    ? `quanh ${landmarkLabel} (≤ ${validRadiusKm ?? 3}km)`
    : effectiveDistrict
      ? `tại ${HANOI_DISTRICT_LABELS[effectiveDistrict]}`
      : 'toàn Hà Nội';

  const activeCategoryName = params.category
    ? getCategoryLabel(
        params.category,
        referenceData.categories.find((c) => c.slug === params.category)?.name
      )
    : null;

  const pageHeading = params.q
    ? `Kết quả cho "${params.q}" ${scopeLabel}`
    : activeCategoryName
      ? `${activeCategoryName} ${scopeLabel}`
      : params.giveaway === '1'
        ? `Góc tặng 0đ ${scopeLabel}`
        : `Tìm đồ sinh viên ${scopeLabel}`;

  const wantedParams = new URLSearchParams();
  if (activeDistrictForWanted) {
    wantedParams.set('district', activeDistrictForWanted);
  }
  if (params.category) wantedParams.set('category', params.category);
  if (params.q) wantedParams.set('q', params.q);
  const wantedHref = wantedParams.toString()
    ? `/wanted?${wantedParams.toString()}`
    : '/wanted';

  const showWantedSuggestionCard = result.items.length < 8;

  const buildLaneTabHref = (targetLane?: ListingLane) => {
    const qs = new URLSearchParams();
    if (params.q) qs.set('q', params.q);
    if (effectiveDistrict) qs.set('district', effectiveDistrict);
    if (validLandmark) qs.set('landmark', validLandmark);
    if (validRadiusKm !== undefined) qs.set('radius', String(validRadiusKm));
    if (params.category) qs.set('category', params.category);
    if (params.giveaway === '1') qs.set('giveaway', '1');
    if (targetLane) qs.set('lane', targetLane);
    if (params.minPrice) qs.set('minPrice', params.minPrice);
    if (params.maxPrice) qs.set('maxPrice', params.maxPrice);
    if (validCondition) qs.set('condition', validCondition);
    if (params.exam) qs.set('exam', params.exam);
    if (params.edu === '1') qs.set('edu', '1');
    if (validSort !== 'newest') qs.set('sort', validSort);
    const str = qs.toString();
    return str ? `/search?${str}` : '/search';
  };

  return (
    <div className="mx-auto max-w-7xl space-y-3.5 px-3.5 py-4 sm:px-6 sm:py-5">
      {/* Thanh chuyển 2 làn sản phẩm (Q1) + Trạng thái mở rộng Đa Thành phố (Q18) */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200/90 bg-white px-3 py-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <Link
            href={buildLaneTabHref(undefined)}
            className={cn(
              'inline-flex h-7 items-center rounded-lg px-2.5 text-xs font-semibold transition-colors',
              !validLane
                ? 'bg-slate-900 text-white'
                : 'text-slate-700 hover:bg-slate-100'
            )}
          >
            Tất cả tin
          </Link>
          <Link
            href={buildLaneTabHref('COMMUNITY_PASS')}
            className={cn(
              'inline-flex h-7 items-center rounded-lg px-2.5 text-xs font-semibold transition-colors',
              validLane === 'COMMUNITY_PASS'
                ? 'bg-[#047857] text-white'
                : 'text-[#047857] hover:bg-[#ECFDF5]'
            )}
          >
            ♻️ Chợ Pass Cộng Đồng
          </Link>
          <Link
            href={buildLaneTabHref('NEW_DORM_ESSENTIALS')}
            className={cn(
              'inline-flex h-7 items-center rounded-lg px-2.5 text-xs font-semibold transition-colors',
              validLane === 'NEW_DORM_ESSENTIALS'
                ? 'bg-sky-700 text-white'
                : 'text-sky-800 hover:bg-sky-50'
            )}
          >
            🆕 Tiện Ích Trọ Mới
          </Link>
        </div>

        <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-500">
          <MapPin className="h-3 w-3 text-[#047857]" />
          <span>
            <strong className="text-slate-800">Hà Nội (Đang mở)</strong> • Sắp mở: Làng ĐH Thủ Đức
            (TP.HCM) &amp; Đà Nẵng
          </span>
        </span>
      </div>

      {/* Dòng 1: Tiêu đề + gợi ý ngắn bên trái, Số kết quả + Sắp xếp cùng hàng bên phải */}
      <div className="scroll-mt-[calc(var(--header-height)+16px)] flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-xl font-semibold tracking-tight text-[#1C1917]">
            {pageHeading}
          </h1>
          <p className="mt-0.5 text-xs text-[#78716C]">
            Hỗ trợ tiếng lóng sinh viên Hà Nội &amp; mã học phần (VD: gt1 bk, ca nau mi, casio 580, prf192).
          </p>
        </div>

        <Suspense
          fallback={
            <div className="flex shrink-0 items-center gap-3">
              <Skeleton className="h-5 w-16" />
              <Skeleton className="hidden h-8 w-36 sm:block" />
            </div>
          }
        >
          <SearchSortAndCountControl resultCount={facets.totalMatched} />
        </Suspense>
      </div>

      {/* Dòng 2: Thanh Quanh điểm mốc thanh mảnh */}
      <Suspense fallback={<Skeleton className="h-11 w-full rounded-xl" />}>
        <RadiusQuickFilterBar />
      </Suspense>

      {/* Mobile filter bar + drawer */}
      <Suspense fallback={<Skeleton className="h-20 w-full lg:hidden" />}>
        <MobileSearchFilterBar
          categories={categoryFacets}
          resultCount={facets.totalMatched}
        />
      </Suspense>

      <div className="flex items-start gap-6">
        <Suspense
          fallback={
            <Skeleton className="hidden h-[540px] w-[244px] shrink-0 rounded-xl lg:block" />
          }
        >
          <FacetedSearchSidebar
            categories={categoryFacets}
            districtCounts={facets.districtCounts}
            totalAllDistricts={facets.totalAllDistricts}
          />
        </Suspense>

        <div className="min-w-0 flex-1 space-y-4">
          <Suspense fallback={null}>
            <ActiveFilterChipsBar categories={categoryFacets} />
          </Suspense>

          {result.items.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-[#E7E5E0] bg-white px-6 py-9 text-center">
              <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#F5F3EE] text-[#78716C]">
                <SearchX className="h-5 w-5" strokeWidth={1.75} />
              </span>
              <div className="max-w-md space-y-1">
                <p className="text-sm font-semibold text-[#1C1917]">
                  Không tìm thấy tin đăng phù hợp {scopeLabel}
                </p>
                <p className="text-xs leading-relaxed text-[#78716C]">
                  Thử bỏ bớt điều kiện lọc, mở rộng sang toàn Hà Nội hoặc đăng tin Cần tìm ngay bên dưới.
                </p>
              </div>
              <div className="flex flex-wrap justify-center gap-2 pt-1">
                {effectiveDistrict || validLandmark ? (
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
                <Button
                  asChild
                  variant="outline"
                  size="sm"
                  className="border-[#E7E5E0] text-[#1C1917] hover:bg-[#FAF9F6]"
                >
                  <Link href="/search">
                    <RotateCcw className="h-3.5 w-3.5" />
                    Xóa bộ lọc
                  </Link>
                </Button>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-4 lg:grid-cols-3 xl:grid-cols-4">
              {result.items.map((item) => (
                <ListingCard key={item.id} item={item} />
              ))}
            </div>
          )}

          {result.nextCursor ? (
            <div className="flex justify-center pt-1">
              <Button
                asChild
                variant="outline"
                className="border-[#E7E5E0] bg-white text-[#1C1917] hover:border-[#D6D3CD] hover:bg-[#FAF9F6]"
              >
                <Link href={`/search?${nextCursorParams.toString()}`}>
                  Xem thêm kết quả
                  <ArrowRight className="h-4 w-4" />
                </Link>
              </Button>
            </div>
          ) : null}

          {/* Thẻ gợi ý Cần tìm nền giấy ấm khi ít kết quả (< 8 tin) hoặc 0 kết quả */}
          {showWantedSuggestionCard ? (
            <div className="flex flex-col items-start justify-between gap-4 rounded-2xl border border-dashed border-[#D6D3CD] bg-[#F5F4F0] px-5 py-4 sm:flex-row sm:items-center">
              <div className="flex items-start gap-3">
                <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#E7E5E0] bg-white text-[#065F46]">
                  <Megaphone className="h-4 w-4" strokeWidth={1.8} />
                </span>
                <div className="space-y-0.5">
                  <p className="text-sm font-semibold text-[#1C1917]">
                    Chưa tìm thấy món bạn cần quanh đây?
                  </p>
                  <p className="text-xs leading-relaxed text-[#57534E]">
                    Đăng tin Cần tìm để đàn anh cùng trường nhắn bạn
                  </p>
                </div>
              </div>
              <Link
                href={wantedHref}
                className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border border-[#065F46] bg-white px-4 text-xs font-semibold text-[#065F46] transition-colors hover:bg-[#ECFDF5]"
              >
                <Megaphone className="h-3.5 w-3.5" strokeWidth={1.85} />
                Đăng tin Cần tìm
              </Link>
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
