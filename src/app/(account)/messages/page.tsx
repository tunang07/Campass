import Link from 'next/link';
import { Clock, MessageSquare, PackageOpen, ShieldAlert } from 'lucide-react';
import type { SafeSpotChoice } from '@/components/appointments/MeetupProposalSheet';
import {
  RealtimeChatRoom,
  type ChatActiveAppointmentDto,
  type ChatActivePriceOfferDto,
  type ChatMessageDto,
} from '@/components/chat/RealtimeChatRoom';
import { requireAccountPageUser } from '@/lib/dal/page-guard';
import { getEnv } from '@/lib/env';
import { getOptimizedImageKitUrl } from '@/lib/imagekit-url';
import {
  cn,
  formatReferencePriceVnd,
  formatUsernameHandle,
  stripGiveawayTitlePrefix,
} from '@/lib/utils';
import {
  ONE_TAP_HANDOVER_MAX_PRICE_VND,
  recommendMidpointSafeSpots,
} from '@/modules/appointments';
import {
  isSupabaseRealtimeSyncedWithDatabase,
  loadMessagesWorkspaceForUser,
} from '@/modules/messaging';
import { Button } from '@/components/ui/button';

function formatConversationTimeVi(date: Date): string {
  const nowMs = Date.now();
  const diffSec = Math.max(0, Math.floor((nowMs - date.getTime()) / 1000));
  if (diffSec < 60) return 'Vừa xong';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}p`;
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) {
    return new Intl.DateTimeFormat('vi-VN', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
      timeZone: 'Asia/Ho_Chi_Minh',
    }).format(date);
  }
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays < 7) return `${diffDays} ngày`;
  return new Intl.DateTimeFormat('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    timeZone: 'Asia/Ho_Chi_Minh',
  }).format(date);
}

export default async function MessagesPage({
  searchParams,
}: {
  searchParams: Promise<{
    listingId?: string;
    c?: string;
    conversationId?: string;
    draft?: string;
  }>;
}): Promise<React.JSX.Element> {
  const profile = await requireAccountPageUser('/messages');

  const params = await searchParams;

  const rawConvParam = params.c ?? params.conversationId;
  const workspace = await loadMessagesWorkspaceForUser({
    userId: profile.id,
    activeConversationId: rawConvParam,
    listingId: params.listingId,
  });

  const {
    activeConversationId,
    earlyAccessBlockedMessage,
    draftListingContext,
    myConvs,
    counterpartyRows,
    latestMessageByConvId,
    selectedConv,
    selectedCounterparty,
    loadedLatestMessages,
    activeAppointmentRow,
    allLandmarks,
    activePriceOffer: loadedActiveOffer,
  } = workspace;

  const hasExplicitSelection = Boolean(
    activeConversationId || params.c || params.conversationId || params.listingId
  );

  const counterpartyById = new Map(counterpartyRows.map((u) => [u.id, u]));

  let counterpartyFullName = 'Thành viên CamPass';
  let counterpartyHandle = '';
  let counterpartyIsEduVerified = false;
  let initialMessages: ChatMessageDto[] = [];
  let activeAppointment: ChatActiveAppointmentDto | null = null;
  let activePriceOffer: ChatActivePriceOfferDto | null = loadedActiveOffer;
  let sellerSpot: SafeSpotChoice | null = null;
  let metroMidpoints: SafeSpotChoice[] = [];
  let involvesMinor1617 = profile.ageTier === 'MINOR_16_17';

  if (selectedConv) {
    if (selectedCounterparty) {
      counterpartyFullName = selectedCounterparty.fullName;
      counterpartyHandle = formatUsernameHandle(selectedCounterparty.username);
      counterpartyIsEduVerified = Boolean(selectedCounterparty.isEduVerified);
      if (selectedCounterparty.isMinor1617) {
        involvesMinor1617 = true;
      }
    }

    const listingLm = allLandmarks.find(
      (lm) => lm.id === selectedConv.listingLandmarkId
    );
    if (listingLm) {
      sellerSpot = {
        id: listingLm.id,
        name: listingLm.name,
        shortName: listingLm.shortName,
        safeSpotHint: listingLm.safeSpotHint,
        isMinorSafeSpot: listingLm.isMinorSafeSpot,
      };
      if (
        profile.primaryLandmarkId &&
        profile.primaryLandmarkId !== listingLm.id
      ) {
        const buyerLm = allLandmarks.find(
          (lm) => lm.id === profile.primaryLandmarkId
        );
        if (buyerLm) {
          const recs = recommendMidpointSafeSpots({
            pointA: { lat: listingLm.lat, lng: listingLm.lng },
            pointB: { lat: buyerLm.lat, lng: buyerLm.lng },
            candidates: allLandmarks,
            requireMinorSafe: involvesMinor1617,
            limit: 3,
          });
          metroMidpoints = recs
            .filter(
              (r) =>
                r.strategy === 'METRO_CORRIDOR_MIDPOINT' &&
                r.landmark.id !== listingLm.id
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
    }

    if (activeAppointmentRow) {
      const effectivePrice = Math.max(
        activeAppointmentRow.agreedReferencePriceVnd,
        selectedConv.listingPrice
      );
      const requiresPinForCompletion =
        involvesMinor1617 ||
        effectivePrice > ONE_TAP_HANDOVER_MAX_PRICE_VND ||
        Number(activeAppointmentRow.stakedCamcoinEach ?? 0) > 0;

      activeAppointment = {
        id: activeAppointmentRow.id,
        appointmentCode: activeAppointmentRow.appointmentCode,
        status: activeAppointmentRow.status,
        meetupScheduledAtIso:
          activeAppointmentRow.meetupScheduledAt.toISOString(),
        agreedReferencePriceVnd: activeAppointmentRow.agreedReferencePriceVnd,
        landmarkName: activeAppointmentRow.landmarkName,
        safeSpotHint: activeAppointmentRow.safeSpotHint,
        viewerRole:
          activeAppointmentRow.buyerId === profile.id ? 'BUYER' : 'SELLER',
        hasCounterpartyPhone: Boolean(selectedCounterparty?.hasPhone),
        requiresPinForCompletion,
        buyerConfirmedAtIso: activeAppointmentRow.buyerConfirmedPassedAt
          ? activeAppointmentRow.buyerConfirmedPassedAt.toISOString()
          : null,
        sellerConfirmedAtIso: activeAppointmentRow.sellerConfirmedPassedAt
          ? activeAppointmentRow.sellerConfirmedPassedAt.toISOString()
          : null,
      };
    }

    initialMessages = loadedLatestMessages;
  } else if (draftListingContext) {
    counterpartyFullName = draftListingContext.sellerFullName;
    counterpartyHandle = formatUsernameHandle(draftListingContext.sellerUsername);
    counterpartyIsEduVerified = draftListingContext.sellerIsEduVerified;
    if (draftListingContext.sellerIsMinor1617) {
      involvesMinor1617 = true;
    }

    activePriceOffer = loadedActiveOffer;
    const listingLm = allLandmarks.find(
      (lm) => lm.id === draftListingContext.landmarkId
    );
    if (listingLm) {
      sellerSpot = {
        id: listingLm.id,
        name: listingLm.name,
        shortName: listingLm.shortName,
        safeSpotHint: listingLm.safeSpotHint,
        isMinorSafeSpot: listingLm.isMinorSafeSpot,
      };
      if (
        profile.primaryLandmarkId &&
        profile.primaryLandmarkId !== listingLm.id
      ) {
        const buyerLm = allLandmarks.find(
          (lm) => lm.id === profile.primaryLandmarkId
        );
        if (buyerLm) {
          const recs = recommendMidpointSafeSpots({
            pointA: { lat: listingLm.lat, lng: listingLm.lng },
            pointB: { lat: buyerLm.lat, lng: buyerLm.lng },
            candidates: allLandmarks,
            requireMinorSafe: involvesMinor1617,
            limit: 3,
          });
          metroMidpoints = recs
            .filter(
              (r) =>
                r.strategy === 'METRO_CORRIDOR_MIDPOINT' &&
                r.landmark.id !== listingLm.id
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
    }
  }

  const env = getEnv();
  const supabaseRealtimeEnabled = isSupabaseRealtimeSyncedWithDatabase({
    supabaseUrl: env.NEXT_PUBLIC_SUPABASE_URL,
    databaseUrl: env.DATABASE_URL,
  });

  const showChatOnMobile = Boolean(
    hasExplicitSelection &&
      (selectedConv || draftListingContext) &&
      !earlyAccessBlockedMessage
  );

  return (
    <div
      data-shell="messages-workspace"
      className={cn(
        'flex w-full flex-col overflow-hidden bg-white md:h-[calc(100dvh-var(--header-height))] md:bg-[#F8F9FA]',
        showChatOnMobile
          ? 'h-dvh'
          : 'h-[calc(100dvh-var(--header-height))]'
      )}
    >
      {earlyAccessBlockedMessage ? (
        <div className="mx-auto w-full max-w-6xl px-3.5 pt-3 sm:px-6">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-xs text-amber-950">
            <div className="flex items-start gap-2.5">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
              <div className="space-y-0.5">
                <p className="font-semibold">
                  Ưu tiên 15 phút đầu cho sinh viên .edu.vn
                </p>
                <p className="leading-relaxed">{earlyAccessBlockedMessage}</p>
              </div>
            </div>
            <Button asChild size="sm" variant="outline" className="bg-white">
              <Link href="/dashboard/verification">
                <Clock className="h-3.5 w-3.5" />
                Xác thực .edu.vn ngay
              </Link>
            </Button>
          </div>
        </div>
      ) : null}

      <div className="mx-auto flex min-h-0 w-full max-w-6xl flex-1 md:gap-4 md:px-6 md:py-4">
        {/* Cột trái: Danh sách hội thoại với đầy đủ 4 tín hiệu thực tế */}
        <aside
          className={cn(
            'min-h-0 flex-col border-slate-200 bg-white md:flex md:w-[320px] md:shrink-0 md:rounded-xl md:border lg:w-[340px]',
            showChatOnMobile ? 'hidden' : 'flex w-full flex-1'
          )}
        >
          <div className="flex shrink-0 items-center justify-between border-b border-slate-200 px-4 py-3">
            <h1 className="flex items-center gap-2 text-base font-semibold tracking-tight text-slate-900 tabular-nums">
              <MessageSquare className="h-4.5 w-4.5 text-[#047857]" />
              Tin nhắn ({myConvs.length})
            </h1>
            <Link
              href="/appointments"
              className="text-xs font-medium text-[#047857] hover:underline"
            >
              Lịch hẹn →
            </Link>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto p-2.5 pb-[calc(1rem+env(safe-area-inset-bottom,0px))]">
            {myConvs.length === 0 ? (
              <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-6 text-center">
                <p className="text-sm font-semibold text-slate-900">
                  Bạn chưa có cuộc trò chuyện nào
                </p>
                <p className="text-xs leading-relaxed text-slate-600">
                  Chọn một món đồ quanh trường để nhắn hỏi hiện trạng và hẹn gặp trực tiếp.
                </p>
                <Button asChild size="sm">
                  <Link href="/">Khám phá bảng tin Hà Nội</Link>
                </Button>
              </div>
            ) : (
              <div className="space-y-1.5">
                {myConvs.map((conv) => {
                  const active = conv.id === selectedConv?.id;
                  const thumb = conv.listingImages[0]?.url
                    ? getOptimizedImageKitUrl(conv.listingImages[0].url, 'thumb')
                    : null;
                  const cpId =
                    conv.buyerId === profile.id ? conv.sellerId : conv.buyerId;
                  const cpUser = counterpartyById.get(cpId);
                  const latestMsg = latestMessageByConvId.get(conv.id);
                  const timeLabel = formatConversationTimeVi(
                    latestMsg?.createdAt ?? conv.lastMessageAt
                  );
                  const cleanTitle = stripGiveawayTitlePrefix(conv.listingTitle);
                  const compactPrice =
                    conv.listingGiveaway || conv.listingPrice <= 0
                      ? '0đ • Tặng'
                      : formatReferencePriceVnd(conv.listingPrice, false);
                  const previewLine = latestMsg
                    ? `${latestMsg.senderId === profile.id ? 'Bạn: ' : ''}${latestMsg.content}`
                    : 'Chưa có tin nhắn';
                  const unreadCount = active
                    ? 0
                    : conv.buyerId === profile.id
                      ? conv.unreadCountBuyer
                      : conv.unreadCountSeller;

                  return (
                    <Link
                      key={conv.id}
                      href={`/messages?c=${conv.id}`}
                      className={cn(
                        'flex items-center gap-3 rounded-xl border p-2.5 transition-colors',
                        active
                          ? 'border-[#065F46] bg-[#ECFDF5]/70'
                          : unreadCount > 0
                            ? 'border-emerald-200 bg-[#ECFDF5]/35 hover:border-emerald-300'
                            : 'border-[#E7E5E0] bg-white hover:border-[#D6D3CD] hover:bg-[#FAF9F6]'
                      )}
                    >
                      <div className="h-11 w-11 shrink-0 overflow-hidden rounded-lg bg-[#F5F3EE]">
                        {thumb ? (
                          <img
                            src={thumb}
                            alt={cleanTitle}
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <div className="flex h-full w-full items-center justify-center text-[#78716C]">
                            <PackageOpen className="h-5 w-5" />
                          </div>
                        )}
                      </div>

                      <div className="min-w-0 flex-1 space-y-0.5">
                        {/* Hàng 1: Tên đối phương + Mốc thời gian tin nhắn cuối */}
                        <div className="flex items-baseline justify-between gap-2">
                          <p className="truncate text-sm font-semibold text-[#1C1917]">
                            {cpUser?.fullName ?? 'Thành viên CamPass'}
                          </p>
                          <span className="shrink-0 text-xs text-[#78716C] tabular-nums">
                            {timeLabel}
                          </span>
                        </div>

                        {/* Hàng 2: Tên món đồ + giá rút gọn */}
                        <p className="truncate text-xs font-medium text-[#065F46] tabular-nums">
                          {cleanTitle} • {compactPrice}
                        </p>

                        {/* Hàng 3: Preview 1 dòng tin nhắn gần nhất + Badge chưa đọc */}
                        <div className="flex items-center justify-between gap-2">
                          <p
                            className={cn(
                              'truncate text-xs',
                              unreadCount > 0
                                ? 'font-semibold text-[#1C1917]'
                                : 'text-[#57534E]'
                            )}
                          >
                            {previewLine}
                          </p>
                          {unreadCount > 0 ? (
                            <span
                              aria-label={`${unreadCount} tin nhắn chưa đọc`}
                              className="inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-[#065F46] px-1.5 text-[11px] font-bold text-white tabular-nums"
                            >
                              {unreadCount > 99 ? '99+' : unreadCount}
                            </span>
                          ) : null}
                        </div>
                      </div>
                    </Link>
                  );
                })}
              </div>
            )}
          </div>
        </aside>

        {/* Cột phải: Phòng chat Realtime */}
        <section
          className={cn(
            'min-h-0 flex-1 flex-col',
            showChatOnMobile ? 'flex' : 'hidden md:flex'
          )}
        >
          {selectedConv ? (
            <RealtimeChatRoom
              key={selectedConv.id}
              conversationId={selectedConv.id}
              currentUserId={profile.id}
              counterpartyFullName={counterpartyFullName}
              counterpartyHandle={counterpartyHandle}
              counterpartyIsEduVerified={counterpartyIsEduVerified}
              viewerIsBuyer={selectedConv.buyerId === profile.id}
              listing={{
                id: selectedConv.listingId,
                slug: selectedConv.listingSlug,
                title: stripGiveawayTitlePrefix(selectedConv.listingTitle),
                priceVnd: selectedConv.listingPrice,
                isGiveaway: selectedConv.listingGiveaway,
                status: selectedConv.listingStatus,
                coverImageUrl: selectedConv.listingImages[0]?.url ?? null,
              }}
              initialMessages={initialMessages}
              initialUnreadFromCounterparty={
                selectedConv.buyerId === profile.id
                  ? selectedConv.unreadCountBuyer
                  : selectedConv.unreadCountSeller
              }
              activeAppointment={activeAppointment}
              activePriceOffer={activePriceOffer}
              sellerSpot={sellerSpot}
              metroMidpoints={metroMidpoints}
              involvesMinor1617={involvesMinor1617}
              supabaseRealtimeEnabled={supabaseRealtimeEnabled}
              initialDraft={params.draft ?? ''}
            />
          ) : draftListingContext ? (
            <RealtimeChatRoom
              key={`draft:${draftListingContext.listingId}`}
              conversationId={null}
              currentUserId={profile.id}
              counterpartyFullName={counterpartyFullName}
              counterpartyHandle={counterpartyHandle}
              counterpartyIsEduVerified={counterpartyIsEduVerified}
              viewerIsBuyer
              listing={{
                id: draftListingContext.listingId,
                slug: draftListingContext.slug,
                title: stripGiveawayTitlePrefix(draftListingContext.title),
                priceVnd: draftListingContext.priceVnd,
                isGiveaway: draftListingContext.isGiveaway,
                status: draftListingContext.status,
                coverImageUrl: draftListingContext.coverImageUrl,
              }}
              initialMessages={[]}
              initialUnreadFromCounterparty={0}
              activeAppointment={null}
              activePriceOffer={activePriceOffer}
              sellerSpot={sellerSpot}
              metroMidpoints={metroMidpoints}
              involvesMinor1617={involvesMinor1617}
              supabaseRealtimeEnabled={false}
              initialDraft={params.draft ?? ''}
            />
          ) : (
            <div className="flex flex-1 flex-col items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-600">
              <MessageSquare className="h-8 w-8 text-slate-300" />
              <p>Chọn một cuộc trò chuyện để nhắn tin trực tiếp.</p>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
