import React, { Suspense } from 'react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Archive, ArrowRight } from 'lucide-react';
import { BundleDetailInteractive } from '@/components/bundles/BundleDetailInteractive';
import { BundleDetailSkeleton } from '@/components/bundles/detail/BundleDetailSkeleton';
import { LegalNoticeBanner } from '@/components/layout/LegalNoticeBanner';
import { ListingCard } from '@/components/listings/ListingCard';
import { Skeleton } from '@/components/ui/skeleton';
import { getOptionalUser } from '@/lib/dal/auth';
import {
  getCachedBundleDetailBySlug,
  getCachedNearbyListingsForBundle,
  type CachedPublicBundleDetailDto,
} from '@/lib/dal/cached-storefront';
import { HANOI_DISTRICT_LABELS } from '@/lib/constants/hanoi';
import {
  buildBreadcrumbJsonLd,
  buildBundleJsonLd,
  serializeSafeJsonLd,
} from '@/lib/seo/json-ld';
import { getBundleDetailBySlug } from '@/modules/bundles';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const data = await getCachedBundleDetailBySlug(slug);
  if (!data || data.bundle.status !== 'ACTIVE') {
    return {
      title: 'Không tìm thấy Combo chuyển trọ',
      robots: { index: false, follow: false },
    };
  }

  const versionStamp = data.bundle.updatedAtMs;
  return {
    title: `${data.bundle.title} (${data.remainingActiveCount}/${data.totalItemsCount} món còn sẵn)`,
    description: `${data.bundle.bundleDiscountNote ?? data.bundle.description.slice(0, 120)}`,
    alternates: {
      canonical: `/bundles/${encodeURIComponent(data.bundle.slug)}`,
    },
    openGraph: {
      title: `${data.bundle.title} (${data.remainingActiveCount}/${data.totalItemsCount} món)`,
      description: `${data.bundle.bundleDiscountNote ?? data.bundle.description.slice(0, 120)}`,
      images: [
        {
          url: `/bundles/${encodeURIComponent(data.bundle.slug)}/opengraph-image?v=${versionStamp}`,
          width: 1200,
          height: 630,
        },
      ],
    },
  };
}

function BundlePageSkeleton(): React.JSX.Element {
  return (
    <div className="mx-auto max-w-5xl space-y-6 px-4 py-6 sm:px-6">
      <Skeleton className="h-44 w-full rounded-xl" />
      <div className="grid gap-3 sm:grid-cols-2">
        <Skeleton className="h-28 w-full rounded-xl" />
        <Skeleton className="h-28 w-full rounded-xl" />
      </div>
    </div>
  );
}

function buildInteractiveProps(detail: CachedPublicBundleDetailDto) {
  return {
    bundle: {
      id: detail.bundle.id,
      slug: detail.bundle.slug,
      title: detail.bundle.title,
      description: detail.bundle.description,
      moveOutDeadlineIso: detail.bundle.moveOutDeadlineIso,
      bundleDiscountNote: detail.bundle.bundleDiscountNote,
      updatedAtMs: detail.bundle.updatedAtMs,
    },
    seller: {
      username: detail.sellerUsername,
      fullName: detail.sellerFullName,
      avatarUrl: detail.sellerAvatarUrl,
      isEduVerified: detail.sellerIsEduVerified,
      trustScore: detail.sellerTrustScore,
      completedPasses: detail.sellerCompletedPasses,
    },
    location: {
      landmarkName: detail.landmarkName,
      landmarkShortName: detail.landmarkShortName,
      districtLabel: HANOI_DISTRICT_LABELS[detail.bundle.hanoiDistrict],
      safeSpotHint: detail.landmarkSafeHint,
    },
    initialItems: detail.items.map((it) => ({
      id: it.id,
      slug: it.slug,
      title: it.title,
      priceVnd: it.priceVnd,
      originalPriceVnd: it.originalPriceVnd,
      isGiveaway: it.isGiveaway,
      status: it.status,
      condition: it.condition,
      images: it.images,
    })),
  };
}

async function BundleOwnerAwareInteractive({
  detail,
}: {
  detail: CachedPublicBundleDetailDto;
}): Promise<React.JSX.Element> {
  const viewer = await getOptionalUser();
  const isOwner = viewer?.id === detail.bundle.sellerId;
  const props = buildInteractiveProps(detail);

  return <BundleDetailInteractive {...props} isOwner={isOwner} />;
}

async function BundleDetailContent({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<React.JSX.Element> {
  const { slug } = await params;
  const detail = await getCachedBundleDetailBySlug(slug);

  if (!detail) {
    // Nhánh đọc xác thực riêng (0 lưu public cache): chỉ cho chính chủ hoặc MODERATOR/ADMIN xem lại Combo đã đóng
    const viewer = await getOptionalUser();
    if (!viewer) {
      notFound();
    }

    const privateDetail = await getBundleDetailBySlug(slug, undefined, {
      includeClosed: true,
    });
    if (!privateDetail) {
      notFound();
    }

    const isOwner = privateDetail.bundle.sellerId === viewer.id;
    const isStaff = viewer.role === 'ADMIN' || viewer.role === 'MODERATOR';
    if (!isOwner && !isStaff) {
      notFound();
    }

    const privateDto: CachedPublicBundleDetailDto = {
      bundle: {
        id: privateDetail.bundle.id,
        slug: privateDetail.bundle.slug,
        sellerId: privateDetail.bundle.sellerId,
        title: privateDetail.bundle.title,
        description: privateDetail.bundle.description,
        hanoiDistrict: privateDetail.bundle.hanoiDistrict,
        landmarkId: privateDetail.bundle.landmarkId,
        moveOutDeadlineIso: privateDetail.bundle.moveOutDeadline.toISOString(),
        bundleDiscountNote: privateDetail.bundle.bundleDiscountNote,
        status: privateDetail.bundle.status,
        updatedAtMs: privateDetail.bundle.updatedAt.getTime(),
      },
      sellerUsername: privateDetail.sellerUsername,
      sellerFullName: privateDetail.sellerFullName,
      sellerAvatarUrl: privateDetail.sellerAvatarUrl,
      sellerIsEduVerified: privateDetail.sellerIsEduVerified,
      sellerTrustScore: privateDetail.sellerTrustScore,
      sellerCompletedPasses: privateDetail.sellerCompletedPasses,
      landmarkName: privateDetail.landmarkName,
      landmarkShortName: privateDetail.landmarkShortName,
      landmarkSafeHint: privateDetail.landmarkSafeHint,
      items: privateDetail.items.map((it) => ({
        id: it.id,
        slug: it.slug,
        title: it.title,
        priceVnd: it.priceVnd,
        originalPriceVnd: it.originalPriceVnd,
        isGiveaway: it.isGiveaway,
        status: it.status,
        condition: it.condition,
        images: it.images,
        isCrossedOut: it.isCrossedOut,
      })),
      totalItemsCount: privateDetail.totalItemsCount,
      remainingActiveCount: privateDetail.remainingActiveCount,
      remainingReferencePriceVnd: privateDetail.remainingReferencePriceVnd,
    };

    const privateInteractiveProps = buildInteractiveProps(privateDto);

    return (
      <div className="mx-auto max-w-5xl space-y-6 px-4 py-6 sm:px-6">
        <div
          role="status"
          className="flex items-center gap-2.5 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs font-semibold text-amber-950"
        >
          <Archive className="h-4 w-4 shrink-0 text-amber-700" />
          <span>
            Combo này đã đóng — Đang ẩn khỏi bảng tin công khai và ảnh chia sẻ OpenGraph. Chỉ bạn
            hoặc Ban điều hành mới nhìn thấy trang này.
          </span>
        </div>

        <BundleDetailInteractive
          {...privateInteractiveProps}
          isOwner={isOwner}
        />

        <LegalNoticeBanner compact />
      </div>
    );
  }

  const nearbyListings = await getCachedNearbyListingsForBundle(
    detail.bundle.slug,
    detail.bundle.hanoiDistrict,
    detail.bundle.id,
    4
  );

  const bundleJsonLd = buildBundleJsonLd({
    id: detail.bundle.id,
    slug: detail.bundle.slug,
    title: detail.bundle.title,
    description: detail.bundle.description,
    coverImageUrl:
      detail.items.find((item) => item.images[0]?.url)?.images[0]?.url ?? null,
    takeAllPriceVnd: detail.remainingReferencePriceVnd,
    status: detail.bundle.status,
    sellerName: detail.sellerFullName,
    items: detail.items.map((item) => ({
      id: item.id,
      title: item.title,
      priceVnd: item.priceVnd,
      isGiveaway: item.isGiveaway,
      isSold: item.status !== 'ACTIVE',
      imageUrl: item.images[0]?.url ?? null,
    })),
  });

  const breadcrumbJsonLd = buildBreadcrumbJsonLd([
    { name: 'Trang chủ CamPass', path: '/' },
    { name: 'Combo Chuyển Trọ', path: '/bundles' },
    {
      name: detail.bundle.title,
      path: `/bundles/${encodeURIComponent(detail.bundle.slug)}`,
    },
  ]);

  return (
    <div className="mx-auto max-w-5xl space-y-8 px-4 py-6 sm:px-6">
      <script type="application/ld+json">
        {serializeSafeJsonLd(bundleJsonLd)}
      </script>
      <script type="application/ld+json">
        {serializeSafeJsonLd(breadcrumbJsonLd)}
      </script>
      <Suspense fallback={<BundleDetailSkeleton />}>
        <BundleOwnerAwareInteractive detail={detail} />
      </Suspense>

      {nearbyListings.length > 0 ? (
        <section className="space-y-4 border-t border-slate-200/80 pt-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-lg font-bold tracking-tight text-slate-900">
                Các món đồ khác đang pass gần {detail.landmarkShortName}
              </h2>
              <p className="text-xs text-slate-500">
                Khám phá thêm giáo trình &amp; đồ trọ phi lợi nhuận quanh khu vực{' '}
                {HANOI_DISTRICT_LABELS[detail.bundle.hanoiDistrict]}
              </p>
            </div>
            <Link
              href={`/search?district=${detail.bundle.hanoiDistrict}`}
              className="inline-flex items-center gap-1 text-xs font-bold text-[#059669] hover:underline"
            >
              Xem thêm quanh đây
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
          <div className="grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-4">
            {nearbyListings.map((item) => (
              <ListingCard key={item.id} item={item} />
            ))}
          </div>
        </section>
      ) : null}

      <LegalNoticeBanner compact />
    </div>
  );
}

export default function BundleDetailPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}): React.JSX.Element {
  return (
    <Suspense fallback={<BundlePageSkeleton />}>
      <BundleDetailContent params={params} />
    </Suspense>
  );
}
