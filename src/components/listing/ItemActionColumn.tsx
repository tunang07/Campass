'use client';

import React, { useEffect, useState, useTransition } from 'react';
import Link from 'next/link';
import { toast } from 'sonner';
import {
  BadgeCheck,
  CalendarCheck,
  ChevronRight,
  Clock,
  GraduationCap,
  Loader2,
  MapPin,
  MessageSquare,
  ShieldAlert,
  Sparkles,
  Tag,
  TrainFront,
} from 'lucide-react';
import {
  claimGiveawayFlashAction,
  submitPriceOfferAction,
} from '@/actions/listing.actions';
import type { EarlyAccessEvaluation } from '@/lib/early-access-guard';
import {
  formatReferencePriceVnd,
  formatUsernameHandle,
  getInitials,
  stripGiveawayTitlePrefix,
} from '@/lib/utils';
import {
  MeetupProposalSheet,
  type SafeSpotChoice,
} from '@/components/appointments/MeetupProposalSheet';
import { ReportListingModal } from '@/components/listings/ReportListingModal';
import { FavoriteHeartButton } from '@/components/listings/FavoriteHeartButton';
import { MannerTempBadge } from '@/components/shared/MannerTempBadge';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';

function formatCountdownMmSs(remainingMs: number): string {
  const totalSec = Math.max(0, Math.ceil(remainingMs / 1000));
  const hours = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  if (hours > 0) {
    return `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

const FLASH_EDU_EARLY_ACCESS_MS = 15 * 60 * 1000;

export function ItemActionColumn({
  item,
  seller,
  sellerSpot,
  metroMidpoints,
  isOwner,
  isLoggedIn,
  viewerIsEduVerified = false,
  initialGiveawayHold = null,
  involvesMinor1617,
  earlyAccess,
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
    flashDropStartsAtIso?: string | null;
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
    mannerTempCelsius?: number;
    completedPasses: number;
  };
  sellerSpot: SafeSpotChoice;
  metroMidpoints: SafeSpotChoice[];
  isOwner: boolean;
  isLoggedIn: boolean;
  viewerIsEduVerified?: boolean;
  initialGiveawayHold?: {
    claimId: string;
    listingId: string;
    expiresAtIso: string;
  } | null;
  involvesMinor1617: boolean;
  earlyAccess?: EarlyAccessEvaluation;
  districtLabel: string;
}): React.JSX.Element {
  const [meetupOpen, setMeetupOpen] = useState(false);
  const [agreedOfferPriceVnd, setAgreedOfferPriceVnd] = useState<number | null>(
    null
  );
  const [pendingOfferLabel, setPendingOfferLabel] = useState<string | null>(
    null
  );
  const [offerPendingDiscount, setOfferPendingDiscount] = useState<
    5 | 10 | 15 | null
  >(null);
  const [isSubmittingOffer, startOfferTransition] = useTransition();
  const [activeGiveawayHold, setActiveGiveawayHold] = useState(
    initialGiveawayHold
  );
  const [isClaimingGiveaway, startClaimGiveawayTransition] = useTransition();
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  const flashBaseOpenMs = item.flashDropStartsAtIso
    ? new Date(item.flashDropStartsAtIso).getTime()
    : null;
  const flashEffectiveOpenMs =
    flashBaseOpenMs !== null
      ? viewerIsEduVerified
        ? flashBaseOpenMs - FLASH_EDU_EARLY_ACCESS_MS
        : flashBaseOpenMs
      : null;
  const holdExpiresMs = activeGiveawayHold
    ? new Date(activeGiveawayHold.expiresAtIso).getTime()
    : null;

  const holdRemainingMs =
    holdExpiresMs !== null ? Math.max(0, holdExpiresMs - nowMs) : 0;
  const hasLiveGiveawayHold = Boolean(
    item.isGiveaway && activeGiveawayHold && holdRemainingMs > 0
  );
  const flashWaitRemainingMs =
    item.isGiveaway && flashEffectiveOpenMs !== null
      ? Math.max(0, flashEffectiveOpenMs - nowMs)
      : 0;
  const isWaitingForFlashOpen =
    item.isGiveaway && !hasLiveGiveawayHold && flashWaitRemainingMs > 0;

  useEffect(() => {
    if (
      !item.isGiveaway ||
      isOwner ||
      (!hasLiveGiveawayHold && !isWaitingForFlashOpen)
    ) {
      return;
    }
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(timer);
  }, [item.isGiveaway, isOwner, hasLiveGiveawayHold, isWaitingForFlashOpen]);

  const handleClaimFlashGiveaway = () => {
    if (!isLoggedIn) {
      toast.info('Vui lòng đăng nhập để nhận suất giữ 15 phút (0đ).');
      setMeetupOpen(true);
      return;
    }

    startClaimGiveawayTransition(async () => {
      const idempotencyKey =
        typeof crypto !== 'undefined' && 'randomUUID' in crypto
          ? `flash-${crypto.randomUUID()}`
          : `flash-${Date.now()}-${item.id.slice(0, 8)}`;

      const res = await claimGiveawayFlashAction({
        listingId: item.id,
        idempotencyKey,
      });

      if (!res.ok) {
        toast.error(res.message);
        return;
      }

      if (res.data.claimId && res.data.expiresAtIso) {
        setActiveGiveawayHold({
          claimId: res.data.claimId,
          listingId: item.id,
          expiresAtIso: res.data.expiresAtIso,
        });
        setNowMs(Date.now());
        toast.success(res.data.message);
      }
    });
  };

  const canShowOneTapOffers =
    !isOwner &&
    item.status === 'ACTIVE' &&
    !item.isGiveaway &&
    item.priceVnd >= 20_000;

  const computeOfferPreviewVnd = (discount: 5 | 10 | 15): number => {
    const raw = item.priceVnd * (1 - discount / 100);
    const rounded = Math.round(raw / 5_000) * 5_000;
    const maxStrictlyLower = Math.floor((item.priceVnd - 1) / 5_000) * 5_000;
    return Math.max(5_000, Math.min(maxStrictlyLower, rounded));
  };

  const handleOneTapOffer = (discountPercent: 5 | 10 | 15) => {
    if (!isLoggedIn) {
      toast.info('Vui lòng đăng nhập để gửi trả giá văn minh 1 chạm.');
      setMeetupOpen(true);
      return;
    }

    setOfferPendingDiscount(discountPercent);
    startOfferTransition(async () => {
      const idempotencyKey =
        typeof crypto !== 'undefined' && 'randomUUID' in crypto
          ? crypto.randomUUID()
          : `${Date.now()}-0000-4000-8000-000000000000`;

      const res = await submitPriceOfferAction({
        listingId: item.id,
        discountPercent,
        idempotencyKey,
      });

      setOfferPendingDiscount(null);

      if (!res.ok) {
        toast.error(res.message);
        return;
      }

      if (res.data.status === 'AUTO_ACCEPTED' && res.data.agreedPriceVnd) {
        setAgreedOfferPriceVnd(res.data.agreedPriceVnd);
        toast.success(
          `Chốt nhanh thành công ở mức ${formatReferencePriceVnd(res.data.agreedPriceVnd, false)}! Chọn giờ hẹn ngay.`
        );
        setMeetupOpen(true);
      } else {
        const label = `Đã gửi đề nghị ${formatReferencePriceVnd(res.data.offeredPriceVnd, false)} (-${discountPercent}%) — Chờ người bán phản hồi.`;
        setPendingOfferLabel(label);
        toast.success(label);
      }
    });
  };

  const formattedPrice =
    item.isGiveaway || item.priceVnd <= 0
      ? '0đ • Tặng'
      : formatReferencePriceVnd(item.priceVnd, false);
  const displayTitle = stripGiveawayTitlePrefix(item.title);

  return (
    <>
      <div className="space-y-5 rounded-xl border border-slate-200 bg-white p-5 lg:sticky lg:top-[calc(var(--header-height)+24px)]">
        {/* Hàng trạng thái + Lưu tin */}
        <div className="flex items-start justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {item.status === 'RESERVED' ? (
              <Badge variant="warning">Đang có lịch hẹn</Badge>
            ) : item.status === 'PASSED' ? (
              <Badge variant="neutral">Đã pass</Badge>
            ) : null}
            {item.academicMeta?.courseCode ? (
              <Badge variant="neutral">{item.academicMeta.courseCode}</Badge>
            ) : null}
            {item.requiresAdult18Plus ? (
              <Badge variant="danger">18+</Badge>
            ) : null}
          </div>
          <FavoriteHeartButton listingId={item.id} listingTitle={item.title} />
        </div>

        {/* Tiêu đề & Giá tham khảo */}
        <div className="space-y-2">
          <h1 className="text-xl font-bold leading-[1.3] tracking-tight text-slate-900">
            {displayTitle}
          </h1>

          <div className="flex flex-wrap items-baseline gap-2.5 tabular-nums">
            {item.isGiveaway || item.priceVnd <= 0 ? (
              <span className="inline-flex items-center rounded-md bg-emerald-50 px-2.5 py-1 text-lg font-semibold text-emerald-700">
                0đ • Tặng
              </span>
            ) : (
              <span className="text-2xl font-bold tracking-tight text-slate-900">
                {formattedPrice}
              </span>
            )}
            {item.originalPriceVnd &&
            item.originalPriceVnd > item.priceVnd &&
            !item.isGiveaway ? (
              <span className="text-sm text-slate-600 line-through tabular-nums">
                {new Intl.NumberFormat('vi-VN').format(item.originalPriceVnd)}đ
              </span>
            ) : null}
          </div>
          <p className="text-xs text-zinc-500">
            Giá tham khảo • Kiểm tra trực tiếp khi gặp mặt
          </p>
        </div>

        {/* Cụm 2 nút hành động chính */}
        {earlyAccess?.isWindowActive && !isOwner ? (
          <div
            className={`flex items-start gap-2 rounded-lg border px-3 py-2.5 text-xs ${
              earlyAccess.allowed
                ? 'border-emerald-200 bg-[#ECFDF5] text-[#065F46]'
                : 'border-amber-200 bg-amber-50 text-amber-950'
            }`}
          >
            <Clock className="mt-0.5 h-4 w-4 shrink-0" />
            <div className="space-y-1">
              <p className="font-semibold">
                {earlyAccess.allowed
                  ? `Ưu tiên sinh viên .edu.vn — Bạn được quyền nhận ngay (mở tự do lúc ${earlyAccess.unlockTimeVi})`
                  : `Ưu tiên 15 phút đầu cho sinh viên .edu.vn • Mở tự do lúc ${earlyAccess.unlockTimeVi}`}
              </p>
              {!earlyAccess.allowed && earlyAccess.reason ? (
                <p className="text-[11px] leading-relaxed">
                  {earlyAccess.reason}{' '}
                  {isLoggedIn ? (
                    <Link
                      href="/dashboard/verification"
                      className="font-semibold text-[#047857] underline"
                    >
                      Xác thực .edu.vn
                    </Link>
                  ) : null}
                </p>
              ) : null}
            </div>
          </div>
        ) : null}

        {isOwner ? (
          <Button asChild variant="outline" size="lg" className="w-full">
            <Link href="/dashboard/listings">Quản lý tin đăng này</Link>
          </Button>
        ) : hasLiveGiveawayHold ? (
          <div className="space-y-3 rounded-xl border border-emerald-200 bg-emerald-50/70 p-4">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-900">
                <Sparkles className="h-4 w-4 text-emerald-700" />
                Bạn đang giữ suất 0đ này
              </span>
              <span className="rounded-md bg-emerald-700 px-2 py-0.5 text-xs font-bold text-white tabular-nums">
                Còn {formatCountdownMmSs(holdRemainingMs)}
              </span>
            </div>
            <p className="text-xs leading-relaxed text-emerald-900/90">
              Hoàn tất chọn điểm hẹn Safe-Spot trong 15 phút để chốt lịch nhận đồ. Sau 15 phút nếu chưa hẹn, suất sẽ tự động nhả cho bạn khác.
            </p>
            <Button
              type="button"
              size="lg"
              className="w-full"
              onClick={() => setMeetupOpen(true)}
            >
              <CalendarCheck className="h-4 w-4" />
              Chọn điểm hẹn Safe-Spot ngay
            </Button>
          </div>
        ) : item.status === 'ACTIVE' ? (
          <div className="space-y-2.5">
            {item.isGiveaway ? (
              <div className="space-y-2.5">
                {item.flashDropStartsAtIso ? (
                  <div className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50/60 px-3 py-2 text-xs text-emerald-950">
                    <GraduationCap className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
                    <div className="space-y-0.5">
                      <p className="font-semibold">
                        Phiên Chợ 0đ Giờ Vàng • .edu.vn vào sớm 15 phút
                      </p>
                      <p className="text-[11px] text-emerald-800 tabular-nums">
                        {isWaitingForFlashOpen
                          ? `Mở suất sau ${formatCountdownMmSs(flashWaitRemainingMs)}`
                          : 'Đã mở suất giữ 15 phút (tối đa 2 món 0đ/ngày)'}
                      </p>
                    </div>
                  </div>
                ) : null}

                <Button
                  type="button"
                  size="lg"
                  className="w-full"
                  disabled={isClaimingGiveaway || isWaitingForFlashOpen}
                  onClick={handleClaimFlashGiveaway}
                >
                  {isClaimingGiveaway ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Sparkles className="h-4 w-4" />
                  )}
                  {isWaitingForFlashOpen
                    ? `Mở Phiên 0đ sau ${formatCountdownMmSs(flashWaitRemainingMs)}`
                    : 'Nhận suất giữ 15 phút (0đ)'}
                </Button>
              </div>
            ) : (
              <Button
                type="button"
                size="lg"
                className="w-full"
                disabled={Boolean(
                  earlyAccess?.isWindowActive && !earlyAccess.allowed
                )}
                onClick={() => setMeetupOpen(true)}
              >
                <CalendarCheck className="h-4 w-4" />
                {earlyAccess?.isWindowActive && !earlyAccess.allowed
                  ? `Mở đặt hẹn lúc ${earlyAccess.unlockTimeVi}`
                  : 'Đặt lịch hẹn xem đồ'}
              </Button>
            )}
            {earlyAccess?.isWindowActive && !earlyAccess.allowed ? (
              <Button
                type="button"
                variant="outline"
                size="lg"
                className="w-full"
                disabled
              >
                <MessageSquare className="h-4 w-4 text-zinc-400" />
                Mở nhắn tin lúc {earlyAccess.unlockTimeVi}
              </Button>
            ) : (
              <Button asChild variant="outline" size="lg" className="w-full">
                <Link href={`/messages?listingId=${item.id}`}>
                  <MessageSquare className="h-4 w-4 text-zinc-600" />
                  Nhắn tin hỏi người bán
                </Link>
              </Button>
            )}
            <p className="text-[11px] leading-relaxed text-zinc-500">
              Gặp mặt trực tiếp tại điểm hẹn công cộng • SĐT chỉ mở khi hai bên đã chốt lịch hẹn.
            </p>

            {canShowOneTapOffers ? (
              <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50/80 p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-800">
                    <Tag className="h-3.5 w-3.5 text-[#047857]" />
                    Trả giá văn minh (1 chạm)
                  </span>
                  <span className="text-[10px] text-slate-500">
                    Làm tròn 5.000đ
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-1.5">
                  {([5, 10, 15] as const).map((pct) => {
                    const previewPrice = computeOfferPreviewVnd(pct);
                    const loadingThis =
                      isSubmittingOffer && offerPendingDiscount === pct;
                    return (
                      <button
                        key={pct}
                        type="button"
                        disabled={isSubmittingOffer}
                        onClick={() => handleOneTapOffer(pct)}
                        className="flex flex-col items-center justify-center rounded-lg border border-slate-200 bg-white px-2 py-2 text-center transition-colors hover:border-[#047857] hover:bg-[#ECFDF5]/60 disabled:opacity-50 cursor-pointer"
                      >
                        <span className="inline-flex items-center gap-1 text-xs font-bold text-[#047857]">
                          {loadingThis ? (
                            <Loader2 className="h-3 w-3 animate-spin" />
                          ) : null}
                          -{pct}%
                        </span>
                        <span className="text-[11px] font-semibold text-slate-700 tabular-nums">
                          {formatReferencePriceVnd(previewPrice, false)}
                        </span>
                      </button>
                    );
                  })}
                </div>

                {agreedOfferPriceVnd ? (
                  <p className="rounded-lg bg-emerald-50 px-2.5 py-1.5 text-[11px] font-semibold text-[#047857] tabular-nums">
                    ✓ Đã tự chốt mức giá{' '}
                    {formatReferencePriceVnd(agreedOfferPriceVnd, false)} — bấm Đặt lịch hẹn để giữ
                    món!
                  </p>
                ) : pendingOfferLabel ? (
                  <p className="rounded-lg bg-white px-2.5 py-1.5 text-[11px] font-medium text-slate-600">
                    {pendingOfferLabel}
                  </p>
                ) : null}
              </div>
            ) : null}
          </div>
        ) : (
          <div className="rounded-lg bg-zinc-100 px-3.5 py-3 text-center text-xs font-medium text-zinc-600">
            Món đồ này hiện đã có người hẹn hoặc đã pass.
          </div>
        )}

        {/* Ghi chú quy định dưới 18 tuổi — chỉ hiện đúng đối tượng */}
        {involvesMinor1617 ? (
          <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs text-amber-900">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
            <p className="leading-relaxed">
              Gặp mặt tại điểm công cộng an toàn (quy định cho dưới 18 tuổi, khung giờ 07:00 – 19:00).
            </p>
          </div>
        ) : null}

        {/* Thẻ Người bán phẳng */}
        <div className="border-t border-zinc-100 pt-4">
          <Link
            href={`/u/${seller.username}`}
            className="group flex items-center justify-between gap-3 rounded-lg p-1.5 -mx-1.5 transition-colors hover:bg-zinc-50"
          >
            <div className="flex min-w-0 items-center gap-3">
              <Avatar className="h-10 w-10">
                {seller.avatarUrl ? (
                  <AvatarImage src={seller.avatarUrl} alt={seller.fullName} />
                ) : null}
                <AvatarFallback className="bg-zinc-100 text-xs font-semibold text-zinc-700">
                  {getInitials(seller.fullName)}
                </AvatarFallback>
              </Avatar>
              <div className="min-w-0">
                <p className="flex flex-wrap items-center gap-1.5 text-sm font-semibold text-zinc-900 group-hover:text-[#047857]">
                  <span className="truncate">{seller.fullName}</span>
                  {seller.isEduVerified ? (
                    <BadgeCheck
                      aria-label="Đã xác thực .edu.vn"
                      className="h-4 w-4 shrink-0 text-[#047857]"
                    />
                  ) : null}
                  <MannerTempBadge
                    celsius={seller.mannerTempCelsius ?? 36.5}
                    size="xs"
                  />
                </p>
                <p className="text-xs text-slate-500 tabular-nums">
                  {formatUsernameHandle(seller.username)} • Uy tín {seller.trustScore} • Đã pass{' '}
                  {seller.completedPasses} món
                </p>
              </div>
            </div>
            <ChevronRight className="h-4 w-4 shrink-0 text-zinc-400" />
          </Link>
        </div>

        {/* Điểm hẹn an toàn & Gợi ý Ga Metro trung điểm */}
        <div className="space-y-2.5 border-t border-zinc-100 pt-4 text-xs">
          <p className="font-semibold text-zinc-900">Điểm hẹn đề xuất</p>
          <div className="space-y-1 text-zinc-600">
            <p className="flex items-start gap-1.5 font-medium text-zinc-800">
              <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#047857]" />
              <span>
                {sellerSpot.name} ({districtLabel})
              </span>
            </p>
            <p className="pl-5 text-[11px] leading-relaxed text-zinc-500">
              {sellerSpot.safeSpotHint}
            </p>
            {item.meetupNote ? (
              <p className="pl-5 text-[11px] font-medium text-zinc-700">
                Ghi chú giờ gặp: {item.meetupNote}
              </p>
            ) : null}
          </div>

          {metroMidpoints.length > 0 ? (
            <div className="space-y-1.5 rounded-lg bg-zinc-50 p-2.5">
              <p className="flex items-center gap-1 text-[11px] font-semibold text-zinc-700">
                <TrainFront className="h-3.5 w-3.5 text-[#047857]" />
                Gợi ý ga Metro trung điểm
              </p>
              {metroMidpoints.slice(0, 2).map((spot) => (
                <div
                  key={spot.id}
                  className="flex items-center justify-between gap-2 text-[11px] text-zinc-600"
                >
                  <span className="truncate font-medium text-zinc-800">
                    {spot.shortName}
                  </span>
                  {spot.distanceLabel ? (
                    <span className="shrink-0 text-zinc-500">
                      {spot.distanceLabel}
                    </span>
                  ) : null}
                </div>
              ))}
            </div>
          ) : null}
        </div>

        {!isOwner ? (
          <div className="flex items-center justify-between border-t border-zinc-100 pt-3">
            <span className="text-[11px] text-zinc-500">
              Không chuyển khoản cọc trước
            </span>
            <ReportListingModal listingId={item.id} />
          </div>
        ) : null}
      </div>

      {/* Mobile Sticky Bottom Action Bar (tự động thay thế MobileBottomNav trên /items/[slug]) */}
      {!isOwner && (item.status === 'ACTIVE' || hasLiveGiveawayHold) ? (
        <div
          data-shell="item-mobile-action-bar"
          className="bottom-safe fixed inset-x-0 bottom-0 z-40 border-t border-zinc-200 bg-white px-3.5 py-2.5 lg:hidden"
        >
          <div className="mx-auto flex max-w-xl items-center justify-between gap-2.5">
            <div className="min-w-0">
              <p className="text-[10px] font-medium text-zinc-500">
                {hasLiveGiveawayHold
                  ? `Giữ suất còn ${formatCountdownMmSs(holdRemainingMs)}`
                  : 'Giá tham khảo'}
              </p>
              <p
                className={`truncate text-base font-bold tabular-nums ${
                  item.isGiveaway || item.priceVnd <= 0
                    ? 'text-[#047857]'
                    : 'text-zinc-900'
                }`}
              >
                {formattedPrice}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              {earlyAccess?.isWindowActive && !earlyAccess.allowed ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-11 px-3.5"
                  disabled
                >
                  <MessageSquare className="h-4 w-4 text-zinc-400" />
                  Mở {earlyAccess.unlockTimeVi}
                </Button>
              ) : (
                <Button
                  asChild
                  variant="outline"
                  size="sm"
                  className="h-11 px-3.5"
                >
                  <Link href={`/messages?listingId=${item.id}`}>
                    <MessageSquare className="h-4 w-4 text-zinc-700" />
                    Nhắn tin
                  </Link>
                </Button>
              )}
              {hasLiveGiveawayHold ? (
                <Button
                  type="button"
                  size="sm"
                  className="h-11 px-4"
                  onClick={() => setMeetupOpen(true)}
                >
                  <CalendarCheck className="h-4 w-4" />
                  Chọn Safe-Spot
                </Button>
              ) : item.isGiveaway ? (
                <Button
                  type="button"
                  size="sm"
                  className="h-11 px-4"
                  disabled={isClaimingGiveaway || isWaitingForFlashOpen}
                  onClick={handleClaimFlashGiveaway}
                >
                  {isClaimingGiveaway ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Sparkles className="h-4 w-4" />
                  )}
                  {isWaitingForFlashOpen
                    ? formatCountdownMmSs(flashWaitRemainingMs)
                    : 'Nhận suất 0đ'}
                </Button>
              ) : (
                <Button
                  type="button"
                  size="sm"
                  className="h-11 px-4"
                  disabled={Boolean(
                    earlyAccess?.isWindowActive && !earlyAccess.allowed
                  )}
                  onClick={() => setMeetupOpen(true)}
                >
                  <CalendarCheck className="h-4 w-4" />
                  {earlyAccess?.isWindowActive && !earlyAccess.allowed
                    ? `Mở ${earlyAccess.unlockTimeVi}`
                    : 'Hẹn xem đồ'}
                </Button>
              )}
            </div>
          </div>
        </div>
      ) : null}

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
        overridePriceVnd={agreedOfferPriceVnd}
      />
    </>
  );
}
