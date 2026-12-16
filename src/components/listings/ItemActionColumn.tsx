'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { CalendarCheck, MessageSquare } from 'lucide-react';
import {
  MeetupProposalSheet,
  type SafeSpotChoice,
} from '@/components/appointments/MeetupProposalSheet';
import { FavoriteHeartButton } from '@/components/listings/FavoriteHeartButton';
import {
  EarlyAccessWindowBanner,
  FlashGiveawayClaimBox,
  FlashGiveawayHoldBox,
} from '@/components/listings/detail/FlashGiveawayBox';
import { ListingReportDialog } from '@/components/listings/detail/ListingReportDialog';
import { MobileListingStickyCta } from '@/components/listings/detail/MobileListingStickyCta';
import { PriceOfferSelectorCard } from '@/components/listings/detail/PriceOfferSelectorCard';
import { SellerTrustAndMetroCard } from '@/components/listings/detail/SellerTrustAndMetroCard';
import {
  useItemActionState,
  type ActiveOfferSeed,
  type GiveawayHoldSeed,
} from '@/components/listings/detail/useItemActionState';
import type { EarlyAccessEvaluation } from '@/lib/early-access-guard';
import {
  formatReferencePriceVnd,
  stripGiveawayTitlePrefix,
} from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';

export function ItemActionColumn({
  item,
  seller,
  sellerSpot,
  metroMidpoints,
  isOwner,
  isLoggedIn,
  viewerIsEduVerified = false,
  initialGiveawayHold = null,
  initialActiveOffer = null,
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
  initialGiveawayHold?: GiveawayHoldSeed | null;
  initialActiveOffer?: ActiveOfferSeed | null;
  involvesMinor1617: boolean;
  earlyAccess?: EarlyAccessEvaluation;
  districtLabel: string;
}): React.JSX.Element {
  const [meetupOpen, setMeetupOpen] = useState(false);

  const actionState = useItemActionState({
    itemId: item.id,
    itemSlug: item.slug,
    isGiveaway: item.isGiveaway,
    flashDropStartsAtIso: item.flashDropStartsAtIso,
    isOwner,
    isLoggedIn,
    viewerIsEduVerified,
    initialGiveawayHold,
    initialActiveOffer,
    onAutoAcceptOpenMeetup: () => setMeetupOpen(true),
  });

  const canShowOneTapOffers =
    !isOwner &&
    item.status === 'ACTIVE' &&
    !item.isGiveaway &&
    item.priceVnd >= 20_000;

  const formattedPrice =
    item.isGiveaway || item.priceVnd <= 0
      ? '0đ • Tặng'
      : formatReferencePriceVnd(item.priceVnd, false);

  return (
    <>
      <div className="space-y-5 rounded-xl border border-slate-200 bg-white p-5 lg:sticky lg:top-[calc(var(--header-height)+24px)]">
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

        <div className="space-y-2">
          <h1 className="text-xl font-bold leading-[1.3] tracking-tight text-slate-900">
            {stripGiveawayTitlePrefix(item.title)}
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

        {earlyAccess?.isWindowActive && !isOwner ? (
          <EarlyAccessWindowBanner
            earlyAccess={earlyAccess}
            isLoggedIn={isLoggedIn}
          />
        ) : null}

        {isOwner ? (
          <Button asChild variant="outline" size="lg" className="w-full">
            <Link href="/dashboard/listings">Quản lý tin đăng này</Link>
          </Button>
        ) : actionState.hasLiveGiveawayHold ? (
          <FlashGiveawayHoldBox
            holdRemainingMs={actionState.holdRemainingMs}
            onOpenMeetup={() => setMeetupOpen(true)}
          />
        ) : item.status === 'ACTIVE' ? (
          <div className="space-y-2.5">
            {item.isGiveaway ? (
              <FlashGiveawayClaimBox
                flashDropStartsAtIso={item.flashDropStartsAtIso}
                isWaitingForFlashOpen={actionState.isWaitingForFlashOpen}
                flashWaitRemainingMs={actionState.flashWaitRemainingMs}
                isClaimingGiveaway={actionState.isClaimingGiveaway}
                onClaim={actionState.handleClaimFlashGiveaway}
              />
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
                  : actionState.agreedOfferPriceVnd !== null
                    ? `Đặt lịch hẹn giá ${formatReferencePriceVnd(actionState.agreedOfferPriceVnd, false)}`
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
              <PriceOfferSelectorCard
                priceVnd={item.priceVnd}
                isSubmittingOffer={actionState.isSubmittingOffer}
                offerPendingDiscount={actionState.offerPendingDiscount}
                agreedOfferPriceVnd={actionState.agreedOfferPriceVnd}
                pendingOfferLabel={actionState.pendingOfferLabel}
                onSelectDiscount={actionState.handleOneTapOffer}
              />
            ) : null}
          </div>
        ) : (
          <div className="rounded-lg bg-zinc-100 px-3.5 py-3 text-center text-xs font-medium text-zinc-600">
            Món đồ này hiện đã có người hẹn hoặc đã pass.
          </div>
        )}

        <SellerTrustAndMetroCard
          seller={seller}
          sellerSpot={sellerSpot}
          metroMidpoints={metroMidpoints}
          districtLabel={districtLabel}
          meetupNote={item.meetupNote}
          involvesMinor1617={involvesMinor1617}
        />

        {!isOwner ? <ListingReportDialog listingId={item.id} /> : null}
      </div>

      {!isOwner &&
      (item.status === 'ACTIVE' || actionState.hasLiveGiveawayHold) ? (
        <MobileListingStickyCta
          listingId={item.id}
          isGiveaway={item.isGiveaway}
          priceVnd={item.priceVnd}
          formattedPrice={formattedPrice}
          hasLiveGiveawayHold={actionState.hasLiveGiveawayHold}
          holdRemainingMs={actionState.holdRemainingMs}
          isWaitingForFlashOpen={actionState.isWaitingForFlashOpen}
          flashWaitRemainingMs={actionState.flashWaitRemainingMs}
          isClaimingGiveaway={actionState.isClaimingGiveaway}
          earlyAccess={earlyAccess}
          onOpenMeetup={() => setMeetupOpen(true)}
          onClaimGiveaway={actionState.handleClaimFlashGiveaway}
        />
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
        overridePriceVnd={actionState.agreedOfferPriceVnd}
      />
    </>
  );
}
