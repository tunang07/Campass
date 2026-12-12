import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowRight } from 'lucide-react';
import {
  getBundleDetailBySlug,
  getNearbyListingsForBundle,
} from '@/actions/bundle.actions';
import { BundleDetailInteractive } from '@/components/bundles/BundleDetailInteractive';
import { LegalNoticeBanner } from '@/components/layout/LegalNoticeBanner';
import { ListingCard } from '@/components/listings/ListingCard';
import { getCurrentUserProfile } from '@/lib/auth/session';
import { HANOI_DISTRICT_LABELS } from '@/lib/constants/hanoi';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const data = await getBundleDetailBySlug(slug);
  if (!data) {
    return { title: 'Không tìm thấy Combo chuyển trọ' };
  }

  return {
    title: `${data.bundle.title} (${data.remainingActiveCount}/${data.totalItemsCount} món còn sẵn)`,
    description: `${data.bundle.bundleDiscountNote ?? data.bundle.description.slice(0, 120)}`,
  };
}

export default async function BundleDetailPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<React.JSX.Element> {
  const { slug } = await params;
  const [detail, viewer] = await Promise.all([
    getBundleDetailBySlug(slug),
    getCurrentUserProfile(),
  ]);

  if (!detail) {
    notFound();
  }

  const nearbyListings = await getNearbyListingsForBundle({
    district: detail.bundle.hanoiDistrict,
    excludeBundleId: detail.bundle.id,
    limit: 4,
  });

  const isOwner = viewer?.id === detail.bundle.sellerId;

  return (
    <div className="mx-auto max-w-5xl space-y-8 px-4 py-6 sm:px-6">
      <BundleDetailInteractive
        bundle={{
          id: detail.bundle.id,
          slug: detail.bundle.slug,
          title: detail.bundle.title,
          description: detail.bundle.description,
          moveOutDeadlineIso: detail.bundle.moveOutDeadline.toISOString(),
          bundleDiscountNote: detail.bundle.bundleDiscountNote,
        }}
        seller={{
          username: detail.sellerUsername,
          fullName: detail.sellerFullName,
          avatarUrl: detail.sellerAvatarUrl,
          isEduVerified: detail.sellerIsEduVerified,
          trustScore: detail.sellerTrustScore,
          completedPasses: detail.sellerCompletedPasses,
        }}
        location={{
          landmarkName: detail.landmarkName,
          landmarkShortName: detail.landmarkShortName,
          districtLabel: HANOI_DISTRICT_LABELS[detail.bundle.hanoiDistrict],
          safeSpotHint: detail.landmarkSafeHint,
        }}
        initialItems={detail.items.map((it) => ({
          id: it.id,
          slug: it.slug,
          title: it.title,
          priceVnd: it.priceVnd,
          originalPriceVnd: it.originalPriceVnd,
          isGiveaway: it.isGiveaway,
          status: it.status,
          condition: it.condition,
          images: it.images,
        }))}
        isOwner={isOwner}
      />

      {/* 3. Khu vực Giữ chân (Network Loop Footer) */}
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
              href={`/?district=${detail.bundle.hanoiDistrict}`}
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
