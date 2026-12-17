'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  CalendarCheck,
  GraduationCap,
  PackageOpen,
  ShieldAlert,
  WifiOff,
} from 'lucide-react';
import {
  MeetupProposalSheet,
  type SafeSpotChoice,
} from '@/components/appointments/MeetupProposalSheet';
import { ChatAppointmentBar } from '@/components/chat/ChatAppointmentBar';
import { ChatComposerBar } from '@/components/chat/ChatComposerBar';
import { ChatPriceOfferBanner } from '@/components/chat/ChatPriceOfferBanner';
import { ChatVirtualMessageList } from '@/components/chat/ChatVirtualMessageList';
import { useChatRoomSync } from '@/components/chat/useChatRoomSync';
import type {
  ChatActiveAppointmentDto,
  ChatActivePriceOfferDto,
  ChatMessageDto,
} from '@/components/chat/chat-types';
import { getOptimizedImageKitUrl } from '@/lib/imagekit-url';
import { formatReferencePriceVnd } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';

export type {
  ChatMessageDto,
  ChatActiveAppointmentDto,
  ChatActivePriceOfferDto,
};

export function RealtimeChatRoom({
  conversationId,
  currentUserId,
  counterpartyFullName,
  counterpartyHandle,
  counterpartyIsEduVerified = false,
  viewerIsBuyer,
  listing,
  initialMessages,
  initialUnreadFromCounterparty = 0,
  activeAppointment: initialAppointment,
  activePriceOffer: initialPriceOffer = null,
  sellerSpot,
  metroMidpoints,
  involvesMinor1617,
  supabaseRealtimeEnabled,
  initialDraft = '',
}: {
  conversationId: string | null;
  currentUserId: string;
  counterpartyFullName: string;
  counterpartyHandle: string;
  counterpartyIsEduVerified?: boolean;
  viewerIsBuyer: boolean;
  listing: {
    id: string;
    slug: string;
    title: string;
    priceVnd: number;
    isGiveaway: boolean;
    status: string;
    coverImageUrl: string | null;
  };
  initialMessages: ChatMessageDto[];
  initialUnreadFromCounterparty?: number;
  activeAppointment: ChatActiveAppointmentDto | null;
  activePriceOffer?: ChatActivePriceOfferDto | null;
  sellerSpot: SafeSpotChoice | null;
  metroMidpoints: SafeSpotChoice[];
  involvesMinor1617: boolean;
  supabaseRealtimeEnabled: boolean;
  initialDraft?: string;
}): React.JSX.Element {
  const [meetupSheetOpen, setMeetupSheetOpen] = useState(false);

  const {
    messagesList,
    appointment,
    priceOffer,
    respondingOfferDecision,
    draft,
    setDraft,
    isSending,
    connectionIssue,
    isPending,
    confirmingNoShowApptId,
    setConfirmingNoShowApptId,
    syncMissedMessages,
    handleStartDraftConversation,
    sendTextMessage,
    handleAppointmentTransition,
    handleRespondPriceOffer,
  } = useChatRoomSync({
    conversationId,
    currentUserId,
    listingId: listing.id,
    initialMessages,
    initialUnreadFromCounterparty,
    initialAppointment,
    initialPriceOffer,
    supabaseRealtimeEnabled,
    initialDraft,
  });

  const livePriceOffer =
    priceOffer && new Date(priceOffer.expiresAt).getTime() > Date.now()
      ? priceOffer
      : null;
  const agreedOfferPriceForMeetup =
    livePriceOffer &&
    (livePriceOffer.status === 'ACCEPTED' ||
      livePriceOffer.status === 'AUTO_ACCEPTED')
      ? livePriceOffer.offeredPriceVnd
      : null;

  const coverUrl = listing.coverImageUrl
    ? getOptimizedImageKitUrl(listing.coverImageUrl, 'thumb')
    : null;
  const compactPrice =
    listing.isGiveaway || listing.priceVnd <= 0
      ? '0đ • Tặng'
      : formatReferencePriceVnd(listing.priceVnd, false);

  const showQuickReplies =
    messagesList.length < 3 && draft.trim().length === 0;

  return (
    <>
      <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden bg-white md:rounded-xl md:border md:border-slate-200">
        <div className="flex h-[52px] shrink-0 items-center justify-between gap-2 border-b border-slate-200 bg-white px-3 md:h-auto md:px-4 md:py-2.5">
          <div className="flex min-w-0 items-center gap-2.5">
            <Link
              href="/messages"
              aria-label="Quay lại danh sách tin nhắn"
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-700 hover:bg-slate-100 md:hidden"
            >
              <ArrowLeft className="h-4.5 w-4.5" />
            </Link>

            <Link
              href={`/items/${listing.slug}`}
              className="hidden h-10 w-10 shrink-0 overflow-hidden rounded-lg bg-slate-100 md:block"
            >
              {coverUrl ? (
                <img
                  src={coverUrl}
                  alt={listing.title}
                  className="h-full w-full object-cover"
                />
              ) : (
                <div className="flex h-full w-full items-center justify-center text-slate-400">
                  <PackageOpen className="h-5 w-5" />
                </div>
              )}
            </Link>

            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <p className="truncate text-sm font-semibold text-slate-900">
                  {counterpartyFullName}
                </p>
                {counterpartyHandle ? (
                  <span className="hidden truncate text-xs text-slate-500 sm:inline">
                    {counterpartyHandle}
                  </span>
                ) : null}
                {counterpartyIsEduVerified ? (
                  <Badge variant="edu" className="shrink-0">
                    <GraduationCap className="h-3 w-3" />
                    <span>.edu.vn</span>
                  </Badge>
                ) : (
                  <Badge variant="neutral" className="shrink-0">
                    Tài khoản chưa xác thực
                  </Badge>
                )}
                <Badge
                  variant={
                    listing.status === 'RESERVED'
                      ? 'warning'
                      : listing.status === 'PASSED'
                        ? 'neutral'
                        : 'default'
                  }
                  className="hidden sm:inline-flex"
                >
                  {listing.status === 'RESERVED'
                    ? 'Đã giữ chỗ'
                    : listing.status === 'PASSED'
                      ? 'Đã pass'
                      : 'Đang mở'}
                </Badge>
              </div>
              <Link
                href={`/items/${listing.slug}`}
                className="flex items-center gap-1.5 truncate text-xs text-slate-600 hover:text-[#047857]"
              >
                <span className="truncate font-medium">{listing.title}</span>
                <span className="shrink-0 font-semibold text-[#047857] tabular-nums">
                  • {compactPrice}
                </span>
              </Link>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            {!appointment && listing.status === 'ACTIVE' && viewerIsBuyer ? (
              sellerSpot ? (
                <Button
                  type="button"
                  size="sm"
                  onClick={() => setMeetupSheetOpen(true)}
                >
                  <CalendarCheck className="h-4 w-4" />
                  <span>
                    {agreedOfferPriceForMeetup !== null
                      ? `Đặt hẹn ${formatReferencePriceVnd(agreedOfferPriceForMeetup, false)}`
                      : 'Đặt lịch hẹn'}
                  </span>
                </Button>
              ) : (
                <Button asChild size="sm">
                  <Link href={`/appointments?newListing=${listing.id}`}>
                    <CalendarCheck className="h-4 w-4" />
                    <span>Đặt lịch hẹn</span>
                  </Link>
                </Button>
              )
            ) : null}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2 border-b border-amber-200/80 bg-amber-50/90 px-3.5 py-2 text-[11px] font-medium text-amber-950">
          <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-amber-700" />
          <span>
            <strong>Nguyên tắc an toàn CamPass:</strong> Tuyệt đối không chuyển khoản đặt cọc trước — Chỉ thanh toán khi trực tiếp kiểm tra món đồ tại điểm hẹn công cộng.
          </span>
        </div>

        {connectionIssue ? (
          <div className="flex shrink-0 items-center justify-between gap-2 border-b border-amber-200 bg-amber-50 px-3.5 py-2 text-xs text-amber-900">
            <span className="inline-flex items-center gap-1.5 font-medium">
              <WifiOff className="h-3.5 w-3.5 shrink-0" />
              Đang kết nối lại...
            </span>
            <button
              type="button"
              onClick={() => void syncMissedMessages()}
              className="font-semibold text-[#047857] hover:underline cursor-pointer"
            >
              Thử lại
            </button>
          </div>
        ) : null}

        {appointment &&
        (appointment.status === 'PENDING_ACCEPT' ||
          appointment.status === 'CONFIRMED_RESERVED') ? (
          <ChatAppointmentBar
            appointment={appointment}
            isPending={isPending}
            confirmingNoShowApptId={confirmingNoShowApptId}
            onToggleConfirmNoShow={setConfirmingNoShowApptId}
            onTransition={handleAppointmentTransition}
            onSuggestReschedule={() =>
              setDraft('Mình xin đổi sang khung giờ khác được không bạn?')
            }
          />
        ) : null}

        {!appointment && listing.status === 'ACTIVE' && livePriceOffer ? (
          <ChatPriceOfferBanner
            livePriceOffer={livePriceOffer}
            listingPriceVnd={listing.priceVnd}
            viewerIsBuyer={viewerIsBuyer}
            hasSellerSpot={Boolean(sellerSpot)}
            respondingOfferDecision={respondingOfferDecision}
            isPending={isPending}
            onRespond={(decision) => void handleRespondPriceOffer(decision)}
            onOpenMeetupSheet={() => setMeetupSheetOpen(true)}
          />
        ) : null}

        <ChatVirtualMessageList
          messages={messagesList}
          currentUserId={currentUserId}
          conversationId={conversationId}
          appointment={appointment}
          isSending={isSending}
          isPending={isPending}
          draft={draft}
          onStartDraftConversation={(text) =>
            void handleStartDraftConversation(text)
          }
          onAcceptAppointment={(apptId) =>
            handleAppointmentTransition(apptId, 'ACCEPT_RESERVE')
          }
        />

        <ChatComposerBar
          draft={draft}
          onDraftChange={setDraft}
          showQuickReplies={showQuickReplies}
          isSending={isSending}
          onSendMessage={(text, attachments) =>
            void sendTextMessage(text, attachments)
          }
        />
      </div>

      {sellerSpot ? (
        <MeetupProposalSheet
          open={meetupSheetOpen}
          onOpenChange={setMeetupSheetOpen}
          isLoggedIn
          listing={{
            id: listing.id,
            slug: listing.slug,
            title: listing.title,
            priceVnd: listing.priceVnd,
            isGiveaway: listing.isGiveaway,
          }}
          sellerSpot={sellerSpot}
          metroMidpoints={metroMidpoints}
          involvesMinor1617={involvesMinor1617}
          overridePriceVnd={agreedOfferPriceForMeetup}
        />
      ) : null}
    </>
  );
}
