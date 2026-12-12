import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { asc } from 'drizzle-orm';
import { ArrowLeft, ShieldCheck } from 'lucide-react';
import { LegalNoticeBanner } from '@/components/layout/LegalNoticeBanner';
import { ListingGallery } from '@/components/listing/ListingGallery';
import { ItemActionColumn } from '@/components/listing/ItemActionColumn';
import type { SafeSpotChoice } from '@/components/appointments/MeetupProposalSheet';
import { db } from '@/db';
import { hanoiLandmarks } from '@/db/schema';
import { evaluateDynamicAgeTier } from '@/lib/age-guard';
import { getCurrentUserProfile } from '@/lib/auth/session';
import { HANOI_DISTRICT_LABELS } from '@/lib/constants/hanoi';
import { formatReferencePriceVnd, formatRelativeTimeVi } from '@/lib/utils';
import { recommendMidpointSafeSpots } from '@/services/metro-midpoint.service';
import { getListingDetailBySlug } from '@/services/search.service';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const item = await getListingDetailBySlug(slug);
  if (!item) {
    return { title: 'Không tìm thấy tin đăng' };
  }

  const priceText = formatReferencePriceVnd(item.priceVnd, item.isGiveaway);
  const districtText = HANOI_DISTRICT_LABELS[item.hanoiDistrict];

  return {
    title: `${item.title} — ${priceText} (${districtText})`,
    description: `${item.description.slice(0, 140)} • Điểm hẹn an toàn: ${item.landmarkName}. Bảng tin cộng đồng CamPass Hà Nội.`,
    openGraph: {
      title: `${item.title} • ${priceText}`,
      description: `Hẹn xem trực tiếp tại ${item.landmarkShortName} (${districtText}) — Hộ Chiếu Uy Tín @${item.sellerUsername}`,
      type: 'article',
    },
  };
}

export default async function ListingDetailPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<React.JSX.Element> {
  const { slug } = await params;
  const [item, viewer, allLandmarks] = await Promise.all([
    getListingDetailBySlug(slug),
    getCurrentUserProfile(),
    db.select().from(hanoiLandmarks).orderBy(asc(hanoiLandmarks.name)),
  ]);

  if (!item || item.status === 'REMOVED' || item.status === 'HIDDEN_REPORTED') {
    notFound();
  }

  const isOwner = viewer?.id === item.sellerId;
  const sellerAgeTier = evaluateDynamicAgeTier(item.sellerDateOfBirth);
  const involvesMinor1617 =
    viewer?.ageTier === 'MINOR_16_17' || sellerAgeTier === 'MINOR_16_17';

  // Tính gợi ý ga Metro trung điểm chỉ khi cả 2 bên đều gần hành lang Metro 2A/3
  let metroMidpoints: SafeSpotChoice[] = [];
  if (viewer?.primaryLandmarkId) {
    const buyerLm = allLandmarks.find((l) => l.id === viewer.primaryLandmarkId);
    if (buyerLm && buyerLm.id !== item.landmarkId) {
      const recs = recommendMidpointSafeSpots({
        pointA: { lat: item.landmarkLat, lng: item.landmarkLng },
        pointB: { lat: buyerLm.lat, lng: buyerLm.lng },
        candidates: allLandmarks,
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
    <div className="mx-auto max-w-6xl space-y-5 px-4 py-5 pb-28 sm:px-6 lg:pb-10">
      {/* Breadcrumb */}
      <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
        <Link
          href="/"
          className="inline-flex min-h-9 items-center gap-1.5 font-semibold text-slate-600 hover:text-[#047857]"
        >
          <ArrowLeft className="h-4 w-4" />
          Quay lại bảng tin Hà Nội
        </Link>
        <span>Đăng {formatRelativeTimeVi(item.createdAt)}</span>
      </div>

      {/* Desktop Split Layout: 60% Gallery + Description | 40% Sticky Action Card */}
      <div className="grid items-start gap-6 lg:grid-cols-12">
        <div className="space-y-5 lg:col-span-7">
          <ListingGallery
            images={item.images}
            title={item.title}
            categoryName={item.categoryName}
            landmarkShortName={item.landmarkShortName}
          />

          {/* Mô tả chi tiết */}
          <section className="surface-card space-y-3 rounded-2xl p-5">
            <h2 className="text-base font-bold tracking-tight text-slate-900">
              Mô tả chi tiết hiện trạng
            </h2>
            <p className="whitespace-pre-line text-sm leading-relaxed text-slate-700">
              {item.description}
            </p>
            <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3 text-xs text-slate-500">
              <ShieldCheck className="h-4 w-4 text-[#059669]" />
              <span>
                Nguyên tắc CamPass: Không chuyển khoản cọc trước — tự kiểm tra món đồ khi gặp trực
                tiếp tại điểm hẹn an toàn.
              </span>
            </div>
          </section>

          <LegalNoticeBanner compact />
        </div>

        <div className="lg:col-span-5">
          <ItemActionColumn
            item={{
              id: item.id,
              slug: item.slug,
              title: item.title,
              categoryName: item.categoryName,
              priceVnd: item.priceVnd,
              originalPriceVnd: item.originalPriceVnd,
              isGiveaway: item.isGiveaway,
              condition: item.condition,
              status: item.status,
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
              completedPasses: item.sellerCompletedPasses,
            }}
            sellerSpot={sellerSpot}
            metroMidpoints={metroMidpoints}
            isOwner={isOwner}
            isLoggedIn={Boolean(viewer)}
            involvesMinor1617={involvesMinor1617}
            districtLabel={HANOI_DISTRICT_LABELS[item.hanoiDistrict]}
          />
        </div>
      </div>
    </div>
  );
}
