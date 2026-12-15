import React, { Suspense } from 'react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowRight } from 'lucide-react';
import { BundleDetailInteractive } from '@/components/bundles/BundleDetailInteractive';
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

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const data = await getCachedBundleDetailBySlug(slug);
  if (!data) {
    return { title: 'Không tìm thấy Combo chuyển trọ' };
  }

  const versionStamp = data.bundle.updatedAtMs;
  return {
    title: `${data.bundle.title} (${data.remainingActiveCount}/${data.totalItemsCount} món còn sẵn)`,
    description: `${data.bundle.bundleDiscountNote ?? data.bundle.description.slice(0, 120)}`,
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
    notFound();
  }

  const nearbyListings = await getCachedNearbyListingsForBundle(
    detail.bundle.slug,
    detail.bundle.hanoiDistrict,
    detail.bundle.id,
    4
  );

  const staticInteractiveProps = buildInteractiveProps(detail);

  return (
    <div className="mx-auto max-w-5xl space-y-8 px-4 py-6 sm:px-6">
      <Suspense
        fallback={
          <BundleDetailInteractive {...staticInteractiveProps} isOwner={false} />
        }
      >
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
