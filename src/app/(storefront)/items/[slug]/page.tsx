import React, { Suspense } from 'react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import { ListingGallery } from '@/components/listings/ListingGallery';
import { ItemActionColumn } from '@/components/listings/ItemActionColumn';
import { ListingViewTracker } from '@/components/listings/ListingViewTracker';
import { ListingCard } from '@/components/listings/ListingCard';
import type { SafeSpotChoice } from '@/components/appointments/MeetupProposalSheet';
import { Skeleton } from '@/components/ui/skeleton';
import { evaluateDynamicAgeTier } from '@/lib/age-guard';
import { formatVnDateTime } from '@/lib/datetime-vn';
import {
  buildBreadcrumbJsonLd,
  buildListingProductJsonLd,
  serializeSafeJsonLd,
} from '@/lib/seo/json-ld';
import { getOptionalUser, type AuthenticatedDalUser } from '@/lib/dal/auth';
import {
  getCachedListingDetailBySlug,
  getCachedListingRelatedItems,
  getCachedReferenceData,
  type CachedPublicListingDetailDto,
  type PublicLandmarkDto,
} from '@/lib/dal/cached-storefront';
import { evaluateGiveawayEarlyAccess } from '@/lib/early-access-guard';
import { getCategoryLabel } from '@/lib/constants/categories';
import {
  formatLandmarkCardShortName,
  HANOI_DISTRICT_LABELS,
} from '@/lib/constants/locations';
import {
  formatReferencePriceVnd,
  formatUsernameHandle,
  stripGiveawayTitlePrefix,
} from '@/lib/utils';
import {
  getActiveGiveawayHoldForUser,
  getActivePriceOfferForListingBuyer,
} from '@/modules/catalog';
import { recommendMidpointSafeSpots } from '@/modules/appointments';
import { getListingDetailBySlug, searchListings } from '@/modules/search';

const CONDITION_LABELS: Record<string, string> = {
  LIKE_NEW: 'Như mới (95%+)',
  GOOD: 'Còn tốt',
  FAIR: 'Khá ổn',
  WELL_USED: 'Đã dùng nhiều',
};

function ActionColumnSkeleton(): React.JSX.Element {
  return (
    <div className="space-y-4 rounded-xl border border-zinc-200 bg-white p-5">
      <Skeleton className="h-7 w-2/3" />
      <Skeleton className="h-8 w-1/3" />
      <Skeleton className="h-11 w-full" />
      <Skeleton className="h-11 w-full" />
      <Skeleton className="h-20 w-full" />
    </div>
  );
}

function ListingPageSkeleton(): React.JSX.Element {
  return (
    <div className="mx-auto max-w-6xl space-y-6 px-3.5 py-4 sm:px-6 lg:py-6">
      <Skeleton className="h-4 w-48" />
      <div className="grid items-start gap-6 lg:grid-cols-12">
        <div className="space-y-5 lg:col-span-7">
          <Skeleton className="aspect-[4/3] w-full rounded-xl" />
          <Skeleton className="h-40 w-full rounded-xl" />
          <Skeleton className="h-32 w-full rounded-xl" />
        </div>
        <div className="lg:col-span-5">
          <ActionColumnSkeleton />
        </div>
      </div>
    </div>
  );
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const item = await getCachedListingDetailBySlug(slug);
  if (!item) {
    return { title: 'Không tìm thấy tin đăng' };
  }

  const cleanTitle = stripGiveawayTitlePrefix(item.title);
  const priceText = formatReferencePriceVnd(item.priceVnd, item.isGiveaway);
  const districtText = HANOI_DISTRICT_LABELS[item.hanoiDistrict];
  const versionStamp = new Date(item.updatedAtIso).getTime();

  return {
    title: `${cleanTitle} — ${priceText} (${districtText})`,
    description: `${item.description.slice(0, 140)} • Điểm hẹn: ${item.landmarkName}.`,
    alternates: {
      canonical: `/items/${encodeURIComponent(item.slug)}`,
    },
    openGraph: {
      title: `${cleanTitle} • ${priceText}`,
      description: `Hẹn xem trực tiếp tại ${formatLandmarkCardShortName(item.landmarkShortName)} (${districtText}) — ${formatUsernameHandle(item.sellerUsername)}`,
      type: 'article',
      images: [
        {
          url: `/items/${encodeURIComponent(item.slug)}/opengraph-image?v=${versionStamp}`,
          width: 1200,
          height: 630,
        },
      ],
    },
  };
}

function buildSpecRows(
  item: Pick<
    CachedPublicListingDetailDto,
    | 'condition'
    | 'categorySlug'
    | 'categoryName'
    | 'landmarkShortName'
    | 'hanoiDistrict'
    | 'createdAtIso'
    | 'academicMeta'
  >
): Array<{ label: string; value: string }> {
  const shortCategoryName = getCategoryLabel(
    item.categorySlug,
    item.categoryName
  );
  const shortLandmarkName = formatLandmarkCardShortName(item.landmarkShortName);

  const specRows: Array<{ label: string; value: string }> = [
    {
      label: 'Tình trạng',
      value: CONDITION_LABELS[item.condition] ?? item.condition,
    },
    { label: 'Danh mục', value: shortCategoryName },
    {
      label: 'Khu vực',
      value: `${shortLandmarkName}, ${HANOI_DISTRICT_LABELS[item.hanoiDistrict]}`,
    },
    { label: 'Đăng lúc', value: formatVnDateTime(item.createdAtIso) },
  ];

  if (item.academicMeta?.courseCode) {
    specRows.splice(2, 0, {
      label: 'Mã học phần',
      value: item.academicMeta.courseCode,
    });
  }
  if (item.academicMeta?.universityShortName) {
    specRows.splice(3, 0, {
      label: 'Trường áp dụng',
      value: item.academicMeta.universityShortName,
    });
  }
  if (item.academicMeta?.examTag) {
    specRows.push({
      label: 'Kỳ thi',
      value: item.academicMeta.examTag,
    });
  }

  return specRows;
}

function ListingViewerActionColumn({
  item,
  landmarks,
  viewer,
  activeGiveawayHold,
  activePriceOffer,
  statusOverride,
}: {
  item: CachedPublicListingDetailDto;
  landmarks: PublicLandmarkDto[];
  viewer: AuthenticatedDalUser | null;
  activeGiveawayHold: Awaited<ReturnType<typeof getActiveGiveawayHoldForUser>>;
  activePriceOffer: Awaited<ReturnType<typeof getActivePriceOfferForListingBuyer>>;
  statusOverride?: string;
}): React.JSX.Element {
  const isOwner = viewer?.id === item.sellerId;

  const involvesMinor1617 =
    viewer?.ageTier === 'MINOR_16_17' || item.sellerIsMinor1617;

  const earlyAccess = evaluateGiveawayEarlyAccess({
    listing: {
      priceVnd: item.priceVnd,
      isGiveaway: item.isGiveaway,
      sellerId: item.sellerId,
      createdAt: new Date(item.createdAtIso),
    },
    viewer: viewer
      ? {
          id: viewer.id,
          isEduVerified: viewer.isEduVerified,
          trustScore: viewer.trustScore,
          completedPassesCount: viewer.completedPassesCount,
          noShowFlags: viewer.noShowFlags,
        }
      : null,
  });

  let metroMidpoints: SafeSpotChoice[] = [];
  if (viewer?.primaryLandmarkId) {
    const buyerLm = landmarks.find((l) => l.id === viewer.primaryLandmarkId);
    if (buyerLm && buyerLm.id !== item.landmarkId) {
      const recs = recommendMidpointSafeSpots({
        pointA: { lat: item.landmarkLat, lng: item.landmarkLng },
        pointB: { lat: buyerLm.lat, lng: buyerLm.lng },
        candidates: landmarks,
        requireMinorSafe: involvesMinor1617,
        limit: 3,
      });
      metroMidpoints = recs
        .filter(
          (r) =>
            r.strategy === 'METRO_CORRIDOR_MIDPOINT' &&
            r.landmark.id !== item.landmarkId
        )
        .map((r) => ({
          id: r.landmark.id,
          name: r.landmark.name,
          shortName: r.landmark.shortName,
          safeSpotHint: r.landmark.safeSpotHint,
          isMinorSafeSpot: r.landmark.isMinorSafeSpot,
          distanceLabel: `Cách trung điểm ${r.distanceFromMidpointKm} km`,
        }));
    }
  }

  const sellerSpot: SafeSpotChoice = {
    id: item.landmarkId,
    name: item.landmarkName,
    shortName: item.landmarkShortName,
    safeSpotHint: item.landmarkSafeHint,
    isMinorSafeSpot: item.landmarkIsMinorSafe,
  };

  return (
    <>
      {(statusOverride ?? item.status) === 'ACTIVE' ? (
        <ListingViewTracker
          listingId={item.id}
          sellerId={item.sellerId}
          viewerId={viewer?.id ?? null}
        />
      ) : null}
      <ItemActionColumn
        item={{
          id: item.id,
          slug: item.slug,
          title: item.title,
          categoryName: item.categoryName,
          priceVnd: item.priceVnd,
          originalPriceVnd: item.originalPriceVnd,
          isGiveaway: item.isGiveaway,
          flashDropStartsAtIso: item.flashDropStartsAtIso,
          condition: item.condition,
          status: statusOverride ?? item.status,
          requiresAdult18Plus: item.requiresAdult18Plus,
          meetupNote: item.meetupNote,
          academicMeta: item.academicMeta,
        }}
        seller={{
          username: item.sellerUsername,
          fullName: item.sellerFullName,
          avatarUrl: item.sellerAvatarUrl,
          isEduVerified: item.sellerIsEduVerified,
          trustScore: item.sellerTrustScore,
          mannerTempCelsius: item.sellerMannerTempCelsius,
          completedPasses: item.sellerCompletedPasses,
        }}
        sellerSpot={sellerSpot}
        metroMidpoints={metroMidpoints}
        isOwner={isOwner}
        isLoggedIn={Boolean(viewer)}
        viewerIsEduVerified={Boolean(viewer?.isEduVerified)}
        initialGiveawayHold={activeGiveawayHold}
        initialActiveOffer={activePriceOffer}
        involvesMinor1617={involvesMinor1617}
        earlyAccess={earlyAccess}
        districtLabel={HANOI_DISTRICT_LABELS[item.hanoiDistrict]}
      />
    </>
  );
}

/**
 * Fallback động dành riêng cho chủ tin / Admin xem trước tin ở trạng thái
 * `PENDING_REVIEW` hoặc `PAUSED_EXPIRED` (không nằm trong public cache).
 */
async function PrivateOwnerListingFallback({
  slug,
  landmarks,
  viewer,
}: {
  slug: string;
  landmarks: PublicLandmarkDto[];
  viewer: AuthenticatedDalUser | null;
}): Promise<React.JSX.Element> {
  const rawItem = await getListingDetailBySlug(slug);

  if (
    !rawItem ||
    rawItem.status === 'REMOVED' ||
    rawItem.status === 'HIDDEN_REPORTED'
  ) {
    notFound();
  }

  const isOwner = viewer?.id === rawItem.sellerId;
  const isStaff = viewer?.role === 'ADMIN' || viewer?.role === 'MODERATOR';
  if (
    (rawItem.status === 'PENDING_REVIEW' ||
      rawItem.status === 'PAUSED_EXPIRED') &&
    !isOwner &&
    !isStaff
  ) {
    notFound();
  }

  const publicLikeDto: CachedPublicListingDetailDto = {
    id: rawItem.id,
    slug: rawItem.slug,
    sellerId: rawItem.sellerId,
    bundleId: rawItem.bundleId,
    title: rawItem.title,
    description: rawItem.description,
    priceVnd: rawItem.priceVnd,
    originalPriceVnd: rawItem.originalPriceVnd,
    isGiveaway: rawItem.isGiveaway,
    flashDropStartsAtIso: rawItem.flashDropStartsAt
      ? rawItem.flashDropStartsAt.toISOString()
      : null,
    isNegotiable: rawItem.isNegotiable,
    listingLane: 'COMMUNITY_PASS',
    passGeneration: 1,
    condition: rawItem.condition,
    status: 'ACTIVE',
    hanoiDistrict: rawItem.hanoiDistrict,
    academicMeta: rawItem.academicMeta,
    meetupNote: rawItem.meetupNote,
    images: rawItem.images,
    viewsCount: rawItem.viewsCount,
    favoritesCount: rawItem.favoritesCount,
    createdAtIso: rawItem.createdAt.toISOString(),
    updatedAtIso: rawItem.updatedAt.toISOString(),
    categoryId: rawItem.categoryId,
    categoryName: rawItem.categoryName,
    categorySlug: rawItem.categorySlug,
    requiresAdult18Plus: rawItem.requiresAdult18Plus,
    landmarkId: rawItem.landmarkId,
    landmarkName: rawItem.landmarkName,
    landmarkShortName: rawItem.landmarkShortName,
    landmarkSafeHint: rawItem.landmarkSafeHint,
    landmarkIsMinorSafe: rawItem.landmarkIsMinorSafe,
    landmarkLat: rawItem.landmarkLat,
    landmarkLng: rawItem.landmarkLng,
    sellerUsername: rawItem.sellerUsername,
    sellerFullName: rawItem.sellerFullName,
    sellerAvatarUrl: rawItem.sellerAvatarUrl,
    sellerIsEduVerified: rawItem.sellerIsEduVerified,
    sellerTrustScore: rawItem.sellerTrustScore,
    sellerMannerTempCelsius: rawItem.sellerMannerTempCelsius,
    sellerCompletedPasses: rawItem.sellerCompletedPasses,
    sellerIsMinor1617:
      evaluateDynamicAgeTier(rawItem.sellerDateOfBirth) === 'MINOR_16_17',
  };

  const [sellerOtherRes, similarAreaRes, activeGiveawayHold, activePriceOffer] =
    await Promise.all([
      searchListings({ sellerId: rawItem.sellerId, limit: 5 }),
      searchListings({ district: rawItem.hanoiDistrict, limit: 6 }),
      viewer && !isOwner && rawItem.isGiveaway
        ? getActiveGiveawayHoldForUser(undefined, rawItem.id, viewer.id)
        : Promise.resolve(null),
      viewer && !isOwner && !rawItem.isGiveaway
        ? getActivePriceOfferForListingBuyer(undefined, {
            listingId: rawItem.id,
            buyerId: viewer.id,
          })
        : Promise.resolve(null),
    ]);

  const sellerOtherItems = sellerOtherRes.items
    .filter((candidate) => candidate.id !== rawItem.id)
    .slice(0, 4);
  const similarItems = similarAreaRes.items
    .filter((candidate) => candidate.id !== rawItem.id)
    .slice(0, 4);

  const shortCategoryName = getCategoryLabel(
    publicLikeDto.categorySlug,
    publicLikeDto.categoryName
  );
  const shortLandmarkName = formatLandmarkCardShortName(
    publicLikeDto.landmarkShortName
  );
  const specRows = buildSpecRows(publicLikeDto);

  return (
    <div className="mx-auto max-w-6xl space-y-8 px-3.5 py-4 pb-24 sm:px-6 lg:py-6 lg:pb-12">
      <nav
        aria-label="Breadcrumb"
        className="flex flex-wrap items-center gap-2 text-xs text-zinc-500"
      >
        <Link
          href="/"
          className="inline-flex items-center gap-1 font-medium text-zinc-600 hover:text-zinc-900"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Trang chủ
        </Link>
        <span>/</span>
        <Link
          href={`/search?category=${publicLikeDto.categorySlug}`}
          className="hover:text-slate-900 hover:underline"
        >
          {shortCategoryName}
        </Link>
      </nav>

      <div className="grid items-start gap-6 lg:grid-cols-12">
        <div className="space-y-5 lg:col-span-7">
          <ListingGallery
            images={publicLikeDto.images}
            title={stripGiveawayTitlePrefix(publicLikeDto.title)}
            categoryName={shortCategoryName}
            categorySlug={publicLikeDto.categorySlug}
            landmarkShortName={shortLandmarkName}
          />
          <section className="rounded-xl border border-zinc-200 bg-white p-5">
            <h2 className="mb-3 text-sm font-semibold text-zinc-900">
              Thông tin chi tiết
            </h2>
            <dl className="grid grid-cols-1 gap-x-6 gap-y-2.5 text-xs sm:grid-cols-2">
              {specRows.map((row) => (
                <div
                  key={row.label}
                  className="flex justify-between gap-3 border-b border-zinc-100 pb-2 sm:flex-col sm:gap-0.5"
                >
                  <dt className="text-zinc-500">{row.label}</dt>
                  <dd className="font-medium text-zinc-900">{row.value}</dd>
                </div>
              ))}
            </dl>
          </section>
          <section className="space-y-2.5 rounded-xl border border-zinc-200 bg-white p-5">
            <h2 className="text-sm font-semibold text-zinc-900">
              Mô tả từ người đăng
            </h2>
            <p className="whitespace-pre-line text-sm leading-relaxed text-zinc-700">
              {publicLikeDto.description}
            </p>
          </section>
        </div>
        <div className="lg:col-span-5">
          <ListingViewerActionColumn
            item={publicLikeDto}
            landmarks={landmarks}
            viewer={viewer}
            activeGiveawayHold={activeGiveawayHold}
            activePriceOffer={activePriceOffer}
            statusOverride={rawItem.status}
          />
        </div>
      </div>

      {sellerOtherItems.length > 0 ? (
        <section className="space-y-3 border-t border-zinc-200 pt-6">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-semibold tracking-tight text-zinc-900">
              Tin đăng khác của {publicLikeDto.sellerFullName}
            </h2>
            <Link
              href={`/u/${publicLikeDto.sellerUsername.toLowerCase()}`}
              className="text-xs font-medium text-[#047857] hover:underline"
            >
              Xem trang cá nhân →
            </Link>
          </div>
          <div className="grid grid-cols-2 gap-2.5 sm:gap-3.5 md:grid-cols-4">
            {sellerOtherItems.map((other) => (
              <ListingCard key={other.id} item={other} />
            ))}
          </div>
        </section>
      ) : null}

      {similarItems.length > 0 ? (
        <section className="space-y-3 border-t border-zinc-200 pt-6">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-semibold tracking-tight text-zinc-900">
              Tin tương tự tại {HANOI_DISTRICT_LABELS[publicLikeDto.hanoiDistrict]}
            </h2>
            <Link
              href={`/search?district=${publicLikeDto.hanoiDistrict}`}
              className="text-xs font-medium text-[#047857] hover:underline"
            >
              Xem thêm →
            </Link>
          </div>
          <div className="grid grid-cols-2 gap-2.5 sm:gap-3.5 md:grid-cols-4">
            {similarItems.map((sim) => (
              <ListingCard key={sim.id} item={sim} />
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}

async function ListingDetailContent({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<React.JSX.Element> {
  const { slug } = await params;
  const [item, referenceData, viewer] = await Promise.all([
    getCachedListingDetailBySlug(slug),
    getCachedReferenceData(),
    getOptionalUser(),
  ]);

  if (!item) {
    return (
      <Suspense fallback={<ListingPageSkeleton />}>
        <PrivateOwnerListingFallback
          slug={slug}
          landmarks={referenceData.landmarks}
          viewer={viewer}
        />
      </Suspense>
    );
  }

  const isOwner = viewer?.id === item.sellerId;
  // Song song hóa hoàn toàn truy vấn tin liên quan (`'use cache'`) và ngữ cảnh người xem (0 waterfall)
  const [
    { sellerOtherItems, similarItems },
    activeGiveawayHold,
    activePriceOffer,
  ] = await Promise.all([
    getCachedListingRelatedItems(
      item.slug,
      item.id,
      item.sellerId,
      item.hanoiDistrict
    ),
    viewer && !isOwner && item.isGiveaway
      ? getActiveGiveawayHoldForUser(undefined, item.id, viewer.id)
      : Promise.resolve(null),
    viewer && !isOwner && !item.isGiveaway
      ? getActivePriceOfferForListingBuyer(undefined, {
          listingId: item.id,
          buyerId: viewer.id,
        })
      : Promise.resolve(null),
  ]);

  const shortCategoryName = getCategoryLabel(
    item.categorySlug,
    item.categoryName
  );
  const shortLandmarkName = formatLandmarkCardShortName(item.landmarkShortName);
  const specRows = buildSpecRows(item);
  const jsonLd = buildListingProductJsonLd({
    id: item.id,
    slug: item.slug,
    title: stripGiveawayTitlePrefix(item.title),
    description: item.description,
    images: item.images.map((img) => img.url),
    priceVnd: item.priceVnd,
    isGiveaway: item.isGiveaway,
    status: item.status,
    condition: item.condition,
    categoryName: shortCategoryName,
    sellerName: item.sellerFullName,
    landmarkName: item.landmarkName,
  });
  const breadcrumbJsonLd = buildBreadcrumbJsonLd([
    { name: 'Trang chủ CamPass', path: '/' },
    { name: shortCategoryName, path: `/search?category=${encodeURIComponent(item.categorySlug)}` },
    { name: stripGiveawayTitlePrefix(item.title), path: `/items/${encodeURIComponent(item.slug)}` },
  ]);

  return (
    <div className="mx-auto max-w-6xl space-y-8 px-3.5 py-4 pb-24 sm:px-6 lg:py-6 lg:pb-12">
      <script type="application/ld+json">{serializeSafeJsonLd(jsonLd)}</script>
      <script type="application/ld+json">
        {serializeSafeJsonLd(breadcrumbJsonLd)}
      </script>
      {/* Breadcrumb + Anonymous Pass-Chain / Lane Provenance */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <nav
          aria-label="Breadcrumb"
          className="flex flex-wrap items-center gap-2 text-xs text-zinc-500"
        >
          <Link
            href="/"
            className="inline-flex items-center gap-1 font-medium text-zinc-600 hover:text-zinc-900"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Trang chủ
          </Link>
          <span>/</span>
          <Link
            href={`/search?category=${item.categorySlug}`}
            className="hover:text-slate-900 hover:underline"
          >
            {shortCategoryName}
          </Link>
        </nav>

        <div className="flex flex-wrap items-center gap-1.5">
          {item.passGeneration >= 2 ? (
            <span className="inline-flex items-center rounded-full border border-emerald-200 bg-[#ECFDF5] px-2.5 py-0.5 text-[11px] font-semibold text-[#047857]">
              ♻️ Đời chủ thứ {item.passGeneration} trên CamPass
            </span>
          ) : null}
          {item.listingLane === 'NEW_DORM_ESSENTIALS' ? (
            <span className="inline-flex items-center rounded-full border border-sky-200 bg-sky-50 px-2.5 py-0.5 text-[11px] font-semibold text-sky-800">
              🆕 Tiện Ích Trọ Mới
            </span>
          ) : null}
        </div>
      </div>

      {/* Split Layout: Cột trái 7/12 (Cached Public Shell) | Cột phải 5/12 (Suspense Viewer State) */}
      <div className="grid items-start gap-6 lg:grid-cols-12">
        <div className="space-y-5 lg:col-span-7">
          <ListingGallery
            images={item.images}
            title={stripGiveawayTitlePrefix(item.title)}
            categoryName={shortCategoryName}
            categorySlug={item.categorySlug}
            landmarkShortName={shortLandmarkName}
          />

          <section className="rounded-xl border border-zinc-200 bg-white p-5">
            <h2 className="mb-3 text-sm font-semibold text-zinc-900">
              Thông tin chi tiết
            </h2>
            <dl className="grid grid-cols-1 gap-x-6 gap-y-2.5 text-xs sm:grid-cols-2">
              {specRows.map((row) => (
                <div
                  key={row.label}
                  className="flex justify-between gap-3 border-b border-zinc-100 pb-2 sm:flex-col sm:gap-0.5"
                >
                  <dt className="text-zinc-500">{row.label}</dt>
                  <dd className="font-medium text-zinc-900">{row.value}</dd>
                </div>
              ))}
            </dl>
          </section>

          <section className="space-y-2.5 rounded-xl border border-zinc-200 bg-white p-5">
            <h2 className="text-sm font-semibold text-zinc-900">
              Mô tả từ người đăng
            </h2>
            <p className="whitespace-pre-line text-sm leading-relaxed text-zinc-700">
              {item.description}
            </p>
          </section>
        </div>

        <div className="lg:col-span-5">
          <ListingViewerActionColumn
            item={item}
            landmarks={referenceData.landmarks}
            viewer={viewer}
            activeGiveawayHold={activeGiveawayHold}
            activePriceOffer={activePriceOffer}
          />
        </div>
      </div>

      {sellerOtherItems.length > 0 ? (
        <section className="space-y-3 border-t border-zinc-200 pt-6">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-semibold tracking-tight text-zinc-900">
              Tin đăng khác của {item.sellerFullName}
            </h2>
            <Link
              href={`/u/${item.sellerUsername.toLowerCase()}`}
              className="text-xs font-medium text-[#047857] hover:underline"
            >
              Xem trang cá nhân →
            </Link>
          </div>
          <div className="grid grid-cols-2 gap-2.5 sm:gap-3.5 md:grid-cols-4">
            {sellerOtherItems.map((other) => (
              <ListingCard key={other.id} item={other} />
            ))}
          </div>
        </section>
      ) : null}

      {similarItems.length > 0 ? (
        <section className="space-y-3 border-t border-zinc-200 pt-6">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-semibold tracking-tight text-zinc-900">
              Tin tương tự tại {HANOI_DISTRICT_LABELS[item.hanoiDistrict]}
            </h2>
            <Link
              href={`/search?district=${item.hanoiDistrict}`}
              className="text-xs font-medium text-[#047857] hover:underline"
            >
              Xem thêm →
            </Link>
          </div>
          <div className="grid grid-cols-2 gap-2.5 sm:gap-3.5 md:grid-cols-4">
            {similarItems.map((sim) => (
              <ListingCard key={sim.id} item={sim} />
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}

export default function ListingDetailPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}): React.JSX.Element {
  return (
    <Suspense fallback={<ListingPageSkeleton />}>
      <ListingDetailContent params={params} />
    </Suspense>
  );
}
