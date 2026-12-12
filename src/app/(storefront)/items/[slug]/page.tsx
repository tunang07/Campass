import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { asc } from 'drizzle-orm';
import { ArrowLeft } from 'lucide-react';
import { ListingGallery } from '@/components/listing/ListingGallery';
import { ItemActionColumn } from '@/components/listing/ItemActionColumn';
import { ListingCard } from '@/components/listings/ListingCard';
import type { SafeSpotChoice } from '@/components/appointments/MeetupProposalSheet';
import { db } from '@/db';
import { hanoiLandmarks } from '@/db/schema';
import { evaluateDynamicAgeTier } from '@/lib/age-guard';
import { getOptionalUser } from '@/lib/dal/auth';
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
import { recommendMidpointSafeSpots } from '@/services/metro-midpoint.service';
import {
  getListingDetailBySlug,
  searchListings,
} from '@/services/search.service';

const CONDITION_LABELS: Record<string, string> = {
  LIKE_NEW: 'Như mới (95%+)',
  GOOD: 'Còn tốt',
  FAIR: 'Khá ổn',
  WELL_USED: 'Đã dùng nhiều',
};

function formatDateTimeVi(date: Date): string {
  return new Intl.DateTimeFormat('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Asia/Ho_Chi_Minh',
  }).format(date);
}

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

  const cleanTitle = stripGiveawayTitlePrefix(item.title);
  const priceText = formatReferencePriceVnd(item.priceVnd, item.isGiveaway);
  const districtText = HANOI_DISTRICT_LABELS[item.hanoiDistrict];

  return {
    title: `${cleanTitle} — ${priceText} (${districtText})`,
    description: `${item.description.slice(0, 140)} • Điểm hẹn: ${item.landmarkName}.`,
    openGraph: {
      title: `${cleanTitle} • ${priceText}`,
      description: `Hẹn xem trực tiếp tại ${formatLandmarkCardShortName(item.landmarkShortName)} (${districtText}) — ${formatUsernameHandle(item.sellerUsername)}`,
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
    getOptionalUser(),
    db.select().from(hanoiLandmarks).orderBy(asc(hanoiLandmarks.name)),
  ]);

  if (!item || item.status === 'REMOVED' || item.status === 'HIDDEN_REPORTED') {
    notFound();
  }

  const [sellerOtherRes, similarAreaRes] = await Promise.all([
    searchListings({ sellerId: item.sellerId, limit: 5 }),
    searchListings({ district: item.hanoiDistrict, limit: 6 }),
  ]);

  const sellerOtherItems = sellerOtherRes.items
    .filter((candidate) => candidate.id !== item.id)
    .slice(0, 4);

  const similarItems = similarAreaRes.items
    .filter((candidate) => candidate.id !== item.id)
    .slice(0, 4);

  const isOwner = viewer?.id === item.sellerId;
  const sellerAgeTier = evaluateDynamicAgeTier(item.sellerDateOfBirth);
  const involvesMinor1617 =
    viewer?.ageTier === 'MINOR_16_17' || sellerAgeTier === 'MINOR_16_17';
  const earlyAccess = evaluateGiveawayEarlyAccess({
    listing: {
      priceVnd: item.priceVnd,
      isGiveaway: item.isGiveaway,
      sellerId: item.sellerId,
      createdAt: item.createdAt,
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
    { label: 'Đăng lúc', value: formatDateTimeVi(item.createdAt) },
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

  return (
    <div className="mx-auto max-w-6xl space-y-8 px-3.5 py-4 pb-24 sm:px-6 lg:py-6 lg:pb-12">
      {/* Breadcrumb */}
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

      {/* Split Layout: Cột trái 7/12 (Gallery + Bảng thông số + Mô tả) | Cột phải 5/12 (Sticky Action) */}
      <div className="grid items-start gap-6 lg:grid-cols-12">
        <div className="space-y-5 lg:col-span-7">
          <ListingGallery
            images={item.images}
            title={stripGiveawayTitlePrefix(item.title)}
            categoryName={shortCategoryName}
            categorySlug={item.categorySlug}
            landmarkShortName={shortLandmarkName}
          />

          {/* Bảng thông số 2 cột phẳng */}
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

          {/* Mô tả của người bán */}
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
            earlyAccess={earlyAccess}
            districtLabel={HANOI_DISTRICT_LABELS[item.hanoiDistrict]}
          />
        </div>
      </div>

      {/* Tin đăng khác của người bán này */}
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

      {/* Đồ tương tự quanh khu vực */}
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
