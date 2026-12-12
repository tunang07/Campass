'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  BadgeCheck,
  CalendarCheck,
  ChevronRight,
  Lock,
  MapPin,
  MessageSquare,
  ShieldCheck,
  TrainFront,
} from 'lucide-react';
import { formatReferencePriceVnd, getInitials } from '@/lib/utils';
import {
  MeetupProposalSheet,
  type SafeSpotChoice,
} from '@/components/appointments/MeetupProposalSheet';
import { ReportListingModal } from '@/components/listings/ReportListingModal';
import { FavoriteHeartButton } from '@/components/listings/FavoriteHeartButton';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';

const CONDITION_BADGES: Record<string, string> = {
  LIKE_NEW: 'Như mới 95%',
  GOOD: 'Còn tốt',
  FAIR: 'Khá ổn',
  WELL_USED: 'Đã dùng nhiều',
};

export function ItemActionColumn({
  item,
  seller,
  sellerSpot,
  metroMidpoints,
  isOwner,
  isLoggedIn,
  involvesMinor1617,
  districtLabel,
}: {
  item: {
    id: string;
    slug: string;
    title: string;
    categoryName: string;
    priceVnd: number;
    originalPriceVnd: number | null;
    isGiveaway: boolean;
    condition: string;
    status: string;
    requiresAdult18Plus: boolean;
    meetupNote: string | null;
    academicMeta: {
      courseCode?: string;
      universityShortName?: string;
      examTag?: string;
    } | null;
  };
  seller: {
    username: string;
    fullName: string;
    avatarUrl: string | null;
    isEduVerified: boolean;
    trustScore: number;
    completedPasses: number;
  };
  sellerSpot: SafeSpotChoice;
  metroMidpoints: SafeSpotChoice[];
  isOwner: boolean;
  isLoggedIn: boolean;
  involvesMinor1617: boolean;
  districtLabel: string;
}): React.JSX.Element {
  const [meetupOpen, setMeetupOpen] = useState(false);
  const [spotPreviewTab, setSpotPreviewTab] = useState<'campus' | 'metro'>('campus');

  const formattedPrice =
    item.isGiveaway || item.priceVnd <= 0
      ? 'Tặng miễn phí 0đ'
      : formatReferencePriceVnd(item.priceVnd, false);

  return (
    <>
      <div className="surface-card space-y-5 rounded-2xl p-5 lg:sticky lg:top-20">
        {/* Badges + Save Heart */}
        <div className="flex items-start justify-between gap-2">
          <div className="flex flex-wrap gap-1.5">
            <Badge variant="neutral">{item.categoryName}</Badge>
            <Badge variant="default">
              {CONDITION_BADGES[item.condition] ?? item.condition}
            </Badge>
            {item.status === 'RESERVED' ? (
              <Badge variant="warning">Đang có người hẹn</Badge>
            ) : item.status === 'PASSED' ? (
              <Badge variant="neutral">Đã có chủ mới</Badge>
            ) : null}
            {item.requiresAdult18Plus ? (
              <Badge variant="danger">Danh mục 18+</Badge>
            ) : null}
          </div>
          <FavoriteHeartButton listingId={item.id} listingTitle={item.title} />
        </div>

        {/* Title */}
        <h1 className="text-xl font-bold leading-[1.3] tracking-tight text-slate-900 sm:text-2xl">
          {item.title}
        </h1>

        {/* Giá pass tham khảo */}
        <div className="rounded-2xl border border-slate-200/80 bg-[#F6F8FA] p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            Giá pass tham khảo • 100% Phi lợi nhuận — 0đ trung gian
          </p>
          <div className="mt-1 flex items-baseline gap-2.5">
            <span
              className={`text-2xl font-bold tracking-tight tabular-nums sm:text-3xl ${
                item.isGiveaway || item.priceVnd <= 0
                  ? 'text-[#059669]'
                  : 'text-slate-900'
              }`}
            >
              {formattedPrice}
            </span>
            {item.originalPriceVnd &&
            item.originalPriceVnd > item.priceVnd &&
            !item.isGiveaway ? (
              <span className="text-sm font-medium text-slate-400 line-through tabular-nums">
                {new Intl.NumberFormat('vi-VN').format(item.originalPriceVnd)}đ
              </span>
            ) : null}
          </div>
        </div>

        {/* Academic metadata badges if present */}
        {item.academicMeta ? (
          <div className="flex flex-wrap gap-1.5">
            {item.academicMeta.courseCode ? (
              <Badge variant="edu">Mã môn: {item.academicMeta.courseCode}</Badge>
            ) : null}
            {item.academicMeta.universityShortName ? (
              <Badge variant="neutral">
                {item.academicMeta.universityShortName}
              </Badge>
            ) : null}
            {item.academicMeta.examTag ? (
              <Badge variant="metro">Ôn thi {item.academicMeta.examTag}</Badge>
            ) : null}
          </div>
        ) : null}

        {/* Thẻ Uy tín Người đăng (MISA AMIS gọn sạch) */}
        <Link
          href={`/u/${seller.username}`}
          className="group flex items-center justify-between gap-3 rounded-2xl border border-slate-200/80 bg-white p-3.5 transition-colors hover:border-slate-300 hover:bg-slate-50/70"
        >
          <div className="flex min-w-0 items-center gap-3">
            <Avatar className="h-11 w-11">
              {seller.avatarUrl ? (
                <AvatarImage src={seller.avatarUrl} alt={seller.fullName} />
              ) : null}
              <AvatarFallback>{getInitials(seller.fullName)}</AvatarFallback>
            </Avatar>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="truncate text-sm font-bold text-slate-900 group-hover:text-[#047857]">
                  {seller.fullName}
                </span>
                {seller.isEduVerified ? (
                  <Badge variant="edu">
                    <BadgeCheck className="h-3 w-3" />
                    Sinh viên .edu.vn
                  </Badge>
                ) : null}
              </div>
              <p className="mt-0.5 text-[11px] font-medium text-slate-500 tabular-nums">
                Uy tín {seller.trustScore} • Đã pass {seller.completedPasses} món • Hộ chiếu Uy tín
              </p>
            </div>
          </div>
          <ChevronRight className="h-4 w-4 shrink-0 text-slate-400 transition-transform group-hover:translate-x-0.5" />
        </Link>

        {/* Cam kết Bảo mật SĐT AES-256 */}
        <div className="flex items-start gap-2.5 rounded-2xl border border-emerald-200/80 bg-[#ECFDF5] p-3.5 text-xs text-[#065F46]">
          <Lock className="mt-0.5 h-4 w-4 shrink-0 text-[#059669]" />
          <p className="leading-relaxed">
            SĐT người đăng được mã hóa <strong>AES-256</strong> — tự động hiển thị cho cả 2 bên
            ngay khi chốt lịch hẹn xem đồ.
          </p>
        </div>

        {/* Minor 16–17 Protection Banner (chỉ hiện khi liên quan MINOR_16_17) */}
        {involvesMinor1617 ? (
          <div className="flex items-start gap-2.5 rounded-2xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-950">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
            <p className="leading-relaxed">
              <strong>Bảo vệ học sinh 16–17 tuổi:</strong> Khung giờ gặp mặt an toàn{' '}
              <strong>07:00 – 19:00</strong> tại điểm công cộng có bảo vệ &amp; khuyến khích đi
              cùng bạn bè hoặc người thân.
            </p>
          </div>
        ) : null}

        {/* Cụm 2 nút CTA chính */}
        {isOwner ? (
          <Button asChild variant="outline" size="lg" className="w-full">
            <Link href="/dashboard/listings">Quản lý tin đăng này</Link>
          </Button>
        ) : item.status === 'ACTIVE' ? (
          <div className="grid gap-2.5">
            <Button
              type="button"
              size="lg"
              className="w-full"
              onClick={() => setMeetupOpen(true)}
            >
              <CalendarCheck className="h-5 w-5" />
              Đặt lịch hẹn xem đồ
            </Button>
            <Button asChild variant="outline" size="lg" className="w-full">
              <Link href={`/messages?listingId=${item.id}`}>
                <MessageSquare className="h-4 w-4 text-[#059669]" />
                Nhắn tin hỏi thêm
              </Link>
            </Button>
            <Link
              href={`/appointments?newListing=${item.id}`}
              className="text-center text-[11px] font-medium text-slate-500 hover:text-[#047857] hover:underline"
            >
              Đặt lịch hẹn xem đồ trực tiếp trên trang riêng →
            </Link>
          </div>
        ) : (
          <div className="rounded-xl bg-[#EEF2F6] p-3.5 text-center text-xs font-semibold text-slate-600">
            Món đồ này hiện đã được giữ chỗ hoặc pass xong.
          </div>
        )}

        {/* Khối Gợi ý Điểm Hẹn An Toàn */}
        <div className="space-y-2.5 rounded-2xl border border-slate-200/80 bg-[#F6F8FA] p-3.5 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 font-bold text-slate-900">
              <ShieldCheck className="h-4 w-4 text-[#059669]" />
              Điểm hẹn an toàn
            </span>
            {metroMidpoints.length > 0 ? (
              <div className="inline-flex rounded-full bg-white p-0.5 text-[11px] font-semibold shadow-xs">
                <button
                  type="button"
                  onClick={() => setSpotPreviewTab('campus')}
                  className={`rounded-full px-2.5 py-0.5 cursor-pointer ${
                    spotPreviewTab === 'campus'
                      ? 'bg-[#ECFDF5] text-[#047857]'
                      : 'text-slate-500'
                  }`}
                >
                  Cổng trường / KTX
                </button>
                <button
                  type="button"
                  onClick={() => setSpotPreviewTab('metro')}
                  className={`rounded-full px-2.5 py-0.5 cursor-pointer ${
                    spotPreviewTab === 'metro'
                      ? 'bg-[#EEF2FF] text-[#4F46E5]'
                      : 'text-slate-500'
                  }`}
                >
                  Ga Metro trung điểm
                </button>
              </div>
            ) : (
              <Badge variant="default">Safe Spot có bảo vệ</Badge>
            )}
          </div>

          {spotPreviewTab === 'campus' ? (
            <div className="space-y-1">
              <p className="flex items-center gap-1.5 font-semibold text-slate-900">
                <MapPin className="h-3.5 w-3.5 shrink-0 text-[#059669]" />
                {sellerSpot.name} ({districtLabel})
              </p>
              <p className="leading-relaxed text-slate-600">
                {sellerSpot.safeSpotHint}
              </p>
              {item.meetupNote ? (
                <p className="pt-1 font-medium text-[#047857]">
                  Giờ rảnh người đăng: {item.meetupNote}
                </p>
              ) : null}
            </div>
          ) : (
            <div className="space-y-2">
              {metroMidpoints.map((spot) => (
                <div
                  key={spot.id}
                  className="rounded-xl border border-indigo-100 bg-white p-2.5"
                >
                  <p className="flex items-center justify-between gap-2 font-bold text-slate-900">
                    <span className="flex items-center gap-1.5">
                      <TrainFront className="h-3.5 w-3.5 text-[#4F46E5]" />
                      {spot.name}
                    </span>
                    {spot.distanceLabel ? (
                      <span className="text-[10px] font-semibold text-[#4F46E5]">
                        {spot.distanceLabel}
                      </span>
                    ) : null}
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-500">
                    {spot.safeSpotHint}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Footer row: Report */}
        {!isOwner ? (
          <div className="flex items-center justify-between border-t border-slate-100 pt-2">
            <span className="text-[11px] text-slate-500">
              Gặp trực tiếp tại điểm hẹn an toàn
            </span>
            <ReportListingModal listingId={item.id} />
          </div>
        ) : null}
      </div>

      {/* Mobile Sticky Bottom Bar (cố định đáy tầm với ngón cái) */}
      {!isOwner && item.status === 'ACTIVE' ? (
        <div className="bottom-safe fixed inset-x-0 bottom-0 z-40 border-t border-slate-200/80 bg-white/95 px-3.5 py-2.5 backdrop-blur-md lg:hidden">
          <div className="mx-auto flex max-w-xl items-center justify-between gap-2.5">
            <div className="min-w-0">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                Giá pass tham khảo
              </p>
              <p className="truncate text-base font-bold text-slate-900 tabular-nums">
                {formattedPrice}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <Button asChild variant="outline" size="sm" className="min-h-11 px-3.5">
                <Link href={`/messages?listingId=${item.id}`}>
                  <MessageSquare className="h-4 w-4 text-[#059669]" />
                  Nhắn tin
                </Link>
              </Button>
              <Button
                type="button"
                size="sm"
                className="min-h-11 px-4"
                onClick={() => setMeetupOpen(true)}
              >
                <CalendarCheck className="h-4 w-4" />
                Hẹn xem đồ
              </Button>
            </div>
          </div>
        </div>
      ) : null}

      {/* Vaul Bottom Sheet / Desktop Dialog Đặt lịch hẹn */}
      <MeetupProposalSheet
        open={meetupOpen}
        onOpenChange={setMeetupOpen}
        isLoggedIn={isLoggedIn}
        listing={{
          id: item.id,
          slug: item.slug,
          title: item.title,
          priceVnd: item.priceVnd,
          isGiveaway: item.isGiveaway,
        }}
        sellerSpot={sellerSpot}
        metroMidpoints={metroMidpoints}
        involvesMinor1617={involvesMinor1617}
      />
    </>
  );
}
