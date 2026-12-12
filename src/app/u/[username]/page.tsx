import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import {
  BadgeCheck,
  Calendar,
  CheckCircle2,
  Gift,
  MapPin,
  PackageOpen,
  ShieldCheck,
  Star,
} from 'lucide-react';
import { getTrustPassportByUsername } from '@/actions/review.actions';
import { MoveOutCountdown } from '@/components/bundles/MoveOutCountdown';
import { ListingCard } from '@/components/listings/ListingCard';
import { BorderBeam } from '@/components/magic/BorderBeam';
import { HANOI_DISTRICT_LABELS } from '@/lib/constants/hanoi';
import { getInitials } from '@/lib/utils';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ username: string }>;
}): Promise<Metadata> {
  const { username } = await params;
  const passport = await getTrustPassportByUsername(username);
  if (!passport) {
    return { title: 'Không tìm thấy Hộ Chiếu Uy Tín' };
  }

  return {
    title: `Hộ Chiếu Uy Tín @${passport.username} — Đúng hẹn ${passport.onTimeRatePercent}%`,
    description: `${passport.fullName} • Đã pass ${passport.completedPassesCount} món • Đánh giá ${passport.averageRating}/5.0 tại ${HANOI_DISTRICT_LABELS[passport.hanoiDistrict]}.`,
  };
}

export default async function TrustPassportPage({
  params,
}: {
  params: Promise<{ username: string }>;
}): Promise<React.JSX.Element> {
  const { username } = await params;
  const passport = await getTrustPassportByUsername(username);

  if (!passport) {
    notFound();
  }

  const joinedLabel = new Date(passport.joinedAt).toLocaleDateString('vi-VN', {
    month: '2-digit',
    year: 'numeric',
  });

  return (
    <div className="mx-auto max-w-5xl space-y-6 px-4 py-6 sm:px-6">
      {/* Thẻ Hộ Chiếu Sinh Viên Hiện Đại (BorderBeam khi đã xác thực .edu.vn) */}
      <section className="relative overflow-hidden rounded-3xl border border-slate-200/80 bg-white p-6 shadow-[0_8px_30px_-8px_rgba(15,23,42,0.08)] sm:p-8">
        {passport.isEduVerified ? (
          <BorderBeam
            size={240}
            duration={12}
            colorFrom="#4F46E5"
            colorTo="#059669"
          />
        ) : null}

        <div className="relative z-10 flex flex-col justify-between gap-6 lg:flex-row lg:items-center">
          <div className="flex items-start gap-4">
            <Avatar className="h-16 w-16 ring-4 ring-[#ECFDF5] sm:h-20 sm:w-20">
              {passport.avatarUrl ? (
                <AvatarImage src={passport.avatarUrl} alt={passport.fullName} />
              ) : null}
              <AvatarFallback className="text-lg">
                {getInitials(passport.fullName)}
              </AvatarFallback>
            </Avatar>

            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="default">
                  <ShieldCheck className="h-3.5 w-3.5" />
                  Hộ chiếu Uy tín CamPass
                </Badge>
                {passport.isEduVerified ? (
                  <Badge variant="edu">
                    <BadgeCheck className="h-3.5 w-3.5" />
                    Sinh viên đã xác thực .edu.vn
                  </Badge>
                ) : null}
              </div>

              <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
                {passport.fullName}{' '}
                <span className="text-base font-medium text-slate-500">
                  @{passport.username}
                </span>
              </h1>

              <div className="flex flex-wrap items-center gap-3 text-xs font-medium text-slate-600">
                <span className="inline-flex items-center gap-1">
                  <MapPin className="h-3.5 w-3.5 text-[#059669]" />
                  {passport.landmarkShortName
                    ? `${passport.landmarkShortName} • `
                    : ''}
                  {HANOI_DISTRICT_LABELS[passport.hanoiDistrict]}
                </span>
                <span className="inline-flex items-center gap-1 text-slate-500">
                  <Calendar className="h-3.5 w-3.5" />
                  Tham gia {joinedLabel}
                </span>
              </div>
            </div>
          </div>

          {/* 3 Chỉ số thật gọn gàng (tabular-nums) */}
          <div className="grid grid-cols-3 gap-2.5 sm:min-w-[340px]">
            <div className="rounded-2xl border border-slate-200/80 bg-[#F6F8FA] p-3.5 text-center">
              <CheckCircle2 className="mx-auto h-5 w-5 text-[#059669]" />
              <p className="mt-1.5 text-xl font-bold text-slate-900 tabular-nums">
                {passport.completedPassesCount}
              </p>
              <p className="text-[11px] font-medium text-slate-500">
                Món đã pass
              </p>
            </div>
            <div className="rounded-2xl border border-amber-200/70 bg-[#FEF3C7]/45 p-3.5 text-center">
              <Gift className="mx-auto h-5 w-5 text-[#B45309]" />
              <p className="mt-1.5 text-xl font-bold text-slate-900 tabular-nums">
                {passport.giveawayItemsCount}
              </p>
              <p className="text-[11px] font-medium text-slate-500">
                Món tặng 0đ
              </p>
            </div>
            <div className="rounded-2xl border border-indigo-200/70 bg-[#EEF2FF]/50 p-3.5 text-center">
              <Star className="mx-auto h-5 w-5 fill-amber-400 text-amber-400" />
              <p className="mt-1.5 text-xl font-bold text-slate-900 tabular-nums">
                {passport.averageRating}/5
              </p>
              <p className="text-[11px] font-medium text-slate-500 tabular-nums">
                {passport.reviewsCount} đánh giá
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Tabs: Đang pass | Combo đang mở | Đánh giá từ người đã gặp mặt */}
      <Tabs defaultValue="listings" className="w-full">
        <TabsList className="w-full justify-start overflow-x-auto sm:w-fit">
          <TabsTrigger value="listings" className="tabular-nums">
            Đang pass ({passport.activeListingsCount})
          </TabsTrigger>
          <TabsTrigger value="bundles" className="tabular-nums">
            Combo đang mở ({passport.activeBundles.length})
          </TabsTrigger>
          <TabsTrigger value="reviews" className="tabular-nums">
            Đánh giá từ người đã gặp mặt ({passport.reviewsCount})
          </TabsTrigger>
        </TabsList>

        <TabsContent value="listings">
          {passport.activeListings.length === 0 ? (
            <div className="surface-card rounded-2xl p-8 text-center text-xs text-slate-500">
              Thành viên này hiện chưa có món đồ nào đang mở.
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3 lg:grid-cols-4">
              {passport.activeListings.map((item) => (
                <ListingCard key={item.id} item={item} />
              ))}
            </div>
          )}
        </TabsContent>

        <TabsContent value="bundles">
          {passport.activeBundles.length === 0 ? (
            <div className="surface-card rounded-2xl p-8 text-center text-xs text-slate-500">
              Chưa có Combo chuyển trọ nào đang mở.
            </div>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2">
              {passport.activeBundles.map((b) => (
                <Link
                  key={b.id}
                  href={`/bundles/${b.slug}`}
                  className="surface-card surface-card-hover flex flex-col gap-2.5 rounded-2xl p-4"
                >
                  <MoveOutCountdown
                    deadlineIso={b.moveOutDeadline.toISOString()}
                    variant="compact"
                  />
                  <p className="flex items-center gap-2 text-sm font-bold text-slate-900">
                    <PackageOpen className="h-4 w-4 shrink-0 text-[#EA580C]" />
                    {b.title}
                  </p>
                </Link>
              ))}
            </div>
          )}
        </TabsContent>

        <TabsContent value="reviews">
          <div className="surface-card space-y-3 rounded-2xl p-5">
            {passport.reviews.length === 0 ? (
              <p className="py-4 text-center text-xs leading-relaxed text-slate-500">
                Chưa có nhận xét nào. Trên CamPass, chỉ những lịch hẹn đã thực sự gặp mặt trực tiếp
                mới mở quyền viết đánh giá 2 chiều để chống đánh giá ảo.
              </p>
            ) : (
              passport.reviews.map((rev) => (
                <div
                  key={rev.id}
                  className="space-y-1.5 rounded-2xl border border-slate-200/80 bg-[#F6F8FA] p-4 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Link
                      href={`/u/${rev.reviewerUsername}`}
                      className="font-bold text-slate-900 hover:text-[#047857] hover:underline"
                    >
                      {rev.reviewerFullName} (@{rev.reviewerUsername})
                    </Link>
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-amber-500">
                        {'★'.repeat(rev.rating)}
                      </span>
                      {rev.isOnTime ? (
                        <Badge variant="default">Đúng giờ hẹn</Badge>
                      ) : null}
                    </div>
                  </div>
                  <p className="leading-relaxed text-slate-700">{rev.comment}</p>
                </div>
              ))
            )}
          </div>
        </TabsContent>
      </Tabs>
    </div>
  );
}
