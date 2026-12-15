import React, { Suspense } from 'react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import {
  BadgeCheck,
  Calendar,
  MapPin,
  PackageOpen,
  Star,
} from 'lucide-react';
import { MoveOutCountdown } from '@/components/bundles/MoveOutCountdown';
import { ListingCard } from '@/components/listings/ListingCard';
import { MannerTempBadge } from '@/components/shared/MannerTempBadge';
import {
  formatLandmarkCardShortName,
  HANOI_DISTRICT_LABELS,
} from '@/lib/constants/locations';
import { getCachedProfileByUsername } from '@/lib/dal/cached-storefront';
import { formatUsernameHandle, getInitials } from '@/lib/utils';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ username: string }>;
}): Promise<Metadata> {
  const { username } = await params;
  const passport = await getCachedProfileByUsername(username);
  if (!passport) {
    return { title: 'Không tìm thấy hồ sơ người dùng' };
  }

  const versionStamp = `${passport.trustScore}-${passport.completedPassesCount}-${passport.reviewsCount}`;
  return {
    title: `${passport.fullName} (${formatUsernameHandle(passport.username)}) — Hồ sơ uy tín`,
    description: `Đã pass ${passport.completedPassesCount} món • Đánh giá ${passport.averageRating}/5.0 tại ${HANOI_DISTRICT_LABELS[passport.hanoiDistrict]}.`,
    openGraph: {
      title: `${passport.fullName} (${formatUsernameHandle(passport.username)})`,
      description: `Đã pass ${passport.completedPassesCount} món • Đánh giá ${passport.averageRating}/5.0`,
      images: [
        {
          url: `/u/${encodeURIComponent(passport.username)}/opengraph-image?v=${versionStamp}`,
          width: 1200,
          height: 630,
        },
      ],
    },
  };
}

function SellerProfileSkeleton(): React.JSX.Element {
  return (
    <div className="mx-auto max-w-5xl space-y-6 px-3.5 py-5 sm:px-6">
      <Skeleton className="h-40 w-full rounded-xl" />
      <Skeleton className="h-10 w-72 rounded-lg" />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Skeleton className="h-56 w-full rounded-xl" />
        <Skeleton className="h-56 w-full rounded-xl" />
        <Skeleton className="h-56 w-full rounded-xl" />
        <Skeleton className="h-56 w-full rounded-xl" />
      </div>
    </div>
  );
}

async function SellerProfileContent({
  params,
}: {
  params: Promise<{ username: string }>;
}): Promise<React.JSX.Element> {
  const { username } = await params;
  const passport = await getCachedProfileByUsername(username);

  if (!passport) {
    notFound();
  }

  const joinedLabel = new Intl.DateTimeFormat('vi-VN', {
    month: '2-digit',
    year: 'numeric',
    timeZone: 'Asia/Ho_Chi_Minh',
  }).format(new Date(passport.joinedAtIso));

  const trustPercent = Math.min(
    100,
    Math.max(0, Math.round((passport.trustScore / 150) * 100))
  );

  return (
    <div className="mx-auto max-w-5xl space-y-6 px-3.5 py-5 sm:px-6">
      {/* Hồ sơ uy tín chuẩn Carousell / Karrot */}
      <section className="rounded-xl border border-zinc-200 bg-white p-5 sm:p-6">
        <div className="flex flex-col justify-between gap-6 lg:flex-row lg:items-center">
          <div className="flex items-start gap-4">
            <Avatar className="h-16 w-16 border border-zinc-200 sm:h-18 sm:w-18">
              {passport.avatarUrl ? (
                <AvatarImage src={passport.avatarUrl} alt={passport.fullName} />
              ) : null}
              <AvatarFallback className="bg-zinc-100 text-base font-semibold text-zinc-700">
                {getInitials(passport.fullName)}
              </AvatarFallback>
            </Avatar>

            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-xl font-bold tracking-tight text-zinc-900 sm:text-2xl">
                  {passport.fullName}
                </h1>
                <MannerTempBadge
                  celsius={passport.mannerTempCelsius}
                  size="md"
                />
                {passport.isEduVerified ? (
                  <Badge variant="edu">
                    <BadgeCheck className="h-3.5 w-3.5" />
                    Sinh viên .edu.vn
                  </Badge>
                ) : null}
              </div>

              <p className="text-xs text-slate-500">
                {formatUsernameHandle(passport.username)}
              </p>

              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-0.5 text-xs text-slate-600">
                <span className="inline-flex items-center gap-1">
                  <MapPin className="h-3.5 w-3.5 text-slate-400" />
                  {passport.landmarkShortName
                    ? `${formatLandmarkCardShortName(passport.landmarkShortName)} • `
                    : ''}
                  {HANOI_DISTRICT_LABELS[passport.hanoiDistrict]}
                </span>
                <span className="inline-flex items-center gap-1 text-zinc-500">
                  <Calendar className="h-3.5 w-3.5 text-zinc-400" />
                  Tham gia {joinedLabel}
                </span>
              </div>
            </div>
          </div>

          <div className="space-y-3 lg:min-w-[320px]">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-zinc-600">
                  Nhiệt độ &amp; Tin cậy
                </span>
                <span className="font-semibold text-[#047857] tabular-nums">
                  {passport.mannerTempCelsius.toFixed(1)}°C •{' '}
                  {passport.trustScore} điểm • Đúng hẹn{' '}
                  {passport.onTimeRatePercent}%
                </span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-zinc-100">
                <div
                  className="h-full rounded-full bg-[#047857]"
                  style={{ width: `${trustPercent}%` }}
                />
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div className="rounded-lg border border-zinc-200/80 bg-[#F8F9FA] px-3 py-2 text-center">
                <p className="text-base font-bold text-zinc-900 tabular-nums">
                  {passport.completedPassesCount}
                </p>
                <p className="text-[11px] text-zinc-500">Đã pass</p>
              </div>
              <div className="rounded-lg border border-zinc-200/80 bg-[#F8F9FA] px-3 py-2 text-center">
                <p className="text-base font-bold text-zinc-900 tabular-nums">
                  {passport.giveawayItemsCount}
                </p>
                <p className="text-[11px] text-zinc-500">Tặng 0đ</p>
              </div>
              <div className="rounded-lg border border-zinc-200/80 bg-[#F8F9FA] px-3 py-2 text-center">
                <p className="inline-flex items-center justify-center gap-1 text-base font-bold text-zinc-900 tabular-nums">
                  <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />
                  {passport.averageRating}
                </p>
                <p className="text-[11px] text-zinc-500 tabular-nums">
                  {passport.reviewsCount} nhận xét
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      <Tabs defaultValue="listings" className="w-full">
        <TabsList className="w-full justify-start overflow-x-auto sm:w-fit">
          <TabsTrigger value="listings" className="tabular-nums">
            Đang đăng ({passport.activeListingsCount})
          </TabsTrigger>
          <TabsTrigger value="bundles" className="tabular-nums">
            Combo dọn phòng ({passport.activeBundles.length})
          </TabsTrigger>
          <TabsTrigger value="reviews" className="tabular-nums">
            Nhận xét ({passport.reviewsCount})
          </TabsTrigger>
        </TabsList>

        <TabsContent value="listings">
          {passport.activeListings.length === 0 ? (
            <div className="rounded-xl border border-zinc-200 bg-white p-8 text-center text-xs text-zinc-500">
              Thành viên này hiện chưa có tin đăng nào đang mở.
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-2.5 sm:gap-3.5 md:grid-cols-3 lg:grid-cols-4">
              {passport.activeListings.map((item) => (
                <ListingCard key={item.id} item={item} />
              ))}
            </div>
          )}
        </TabsContent>

        <TabsContent value="bundles">
          {passport.activeBundles.length === 0 ? (
            <div className="rounded-xl border border-zinc-200 bg-white p-8 text-center text-xs text-zinc-500">
              Hiện chưa có combo dọn phòng nào đang mở.
            </div>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2">
              {passport.activeBundles.map((b) => (
                <Link
                  key={b.id}
                  href={`/bundles/${b.slug}`}
                  className="surface-card surface-card-hover flex flex-col gap-2.5 rounded-xl p-4"
                >
                  <MoveOutCountdown
                    deadlineIso={b.moveOutDeadlineIso}
                    variant="compact"
                  />
                  <p className="flex items-center gap-2 text-sm font-semibold text-zinc-900">
                    <PackageOpen className="h-4 w-4 shrink-0 text-[#047857]" />
                    {b.title}
                  </p>
                </Link>
              ))}
            </div>
          )}
        </TabsContent>

        <TabsContent value="reviews">
          <div className="space-y-3 rounded-xl border border-zinc-200 bg-white p-5">
            {passport.reviews.length === 0 ? (
              <p className="py-4 text-center text-xs leading-relaxed text-zinc-500">
                Chưa có nhận xét nào. Chỉ các cuộc hẹn đã gặp mặt thực tế mới có thể gửi nhận xét.
              </p>
            ) : (
              passport.reviews.map((rev) => (
                <div
                  key={rev.id}
                  className="space-y-1.5 rounded-lg border border-zinc-200/80 bg-[#F8F9FA] p-4 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Link
                      href={`/u/${rev.reviewerUsername.toLowerCase()}`}
                      className="font-semibold text-slate-900 hover:text-[#047857] hover:underline"
                    >
                      {rev.reviewerFullName} (
                      {formatUsernameHandle(rev.reviewerUsername)})
                    </Link>
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-amber-500">
                        {'★'.repeat(rev.rating)}
                      </span>
                      {rev.isOnTime ? (
                        <Badge variant="default">Đúng hẹn</Badge>
                      ) : null}
                    </div>
                  </div>
                  <p className="leading-relaxed text-zinc-700">{rev.comment}</p>
                </div>
              ))
            )}
          </div>
        </TabsContent>
      </Tabs>
    </div>
  );
}

export default function SellerProfilePage({
  params,
}: {
  params: Promise<{ username: string }>;
}): React.JSX.Element {
  return (
    <Suspense fallback={<SellerProfileSkeleton />}>
      <SellerProfileContent params={params} />
    </Suspense>
  );
}
