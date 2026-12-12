import Link from 'next/link';
import { and, asc, desc, eq, inArray, or } from 'drizzle-orm';
import { redirect } from 'next/navigation';
import { Clock, MessageSquare, PackageOpen, ShieldAlert } from 'lucide-react';
import {
  getOrCreateConversationForBuyer,
  type PublicChatMessageMetadata,
} from '@/actions/chat.actions';
import type { SafeSpotChoice } from '@/components/appointments/MeetupProposalSheet';
import {
  RealtimeChatRoom,
  type ChatActiveAppointmentDto,
  type ChatMessageDto,
} from '@/components/chat/RealtimeChatRoom';
import { ensureDatabaseReady } from '@/db/ensure-ready';
import { db } from '@/db';
import {
  conversations,
  hanoiLandmarks,
  listings,
  meetupAppointments,
  messages,
  users,
} from '@/db/schema';
import { evaluateDynamicAgeTier } from '@/lib/age-guard';
import { isDalAuthorizationError, requireUser } from '@/lib/dal/auth';
import { getEnv } from '@/lib/env';
import { getOptimizedImageKitUrl } from '@/lib/imagekit-url';
import {
  cn,
  formatReferencePriceVnd,
  formatUsernameHandle,
  stripGiveawayTitlePrefix,
} from '@/lib/utils';
import { ONE_TAP_HANDOVER_MAX_PRICE_VND } from '@/services/appointment.service';
import { recommendMidpointSafeSpots } from '@/services/metro-midpoint.service';
import { Button } from '@/components/ui/button';

function sanitizeMetadataForProps(
  raw: Record<string, unknown> | null | undefined
): PublicChatMessageMetadata | null {
  if (!raw || typeof raw !== 'object') return null;
  const out: PublicChatMessageMetadata = {};
  if (typeof raw.appointmentId === 'string') out.appointmentId = raw.appointmentId;
  if (typeof raw.appointmentCode === 'string')
    out.appointmentCode = raw.appointmentCode;
  if (typeof raw.landmarkName === 'string') out.landmarkName = raw.landmarkName;
  if (typeof raw.landmarkShortName === 'string')
    out.landmarkShortName = raw.landmarkShortName;
  if (typeof raw.meetupScheduledAtIso === 'string')
    out.meetupScheduledAtIso = raw.meetupScheduledAtIso;
  if (typeof raw.agreedReferencePriceVnd === 'number')
    out.agreedReferencePriceVnd = raw.agreedReferencePriceVnd;
  if (typeof raw.offeredPriceVnd === 'number')
    out.offeredPriceVnd = raw.offeredPriceVnd;
  if (typeof raw.stakeCamCoinRequested === 'boolean')
    out.stakeCamCoinRequested = raw.stakeCamCoinRequested;
  return Object.keys(out).length > 0 ? out : null;
}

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
  let profile: Awaited<ReturnType<typeof requireUser>>;
  try {
    profile = await requireUser();
  } catch (error) {
    if (isDalAuthorizationError(error) && error.code === 'ONBOARDING_REQUIRED') {
      redirect('/onboarding');
    }
    redirect('/login?next=/messages');
  }

  await ensureDatabaseReady();
  const params = await searchParams;

  let activeConversationId = params.c ?? params.conversationId;
  let earlyAccessBlockedMessage: string | null = null;

  if (!activeConversationId && params.listingId) {
    const opened = await getOrCreateConversationForBuyer(
      profile.id,
      params.listingId,
      db
    );
    if (opened.ok) {
      activeConversationId = opened.data.conversationId;
    } else if (opened.code === 'FORBIDDEN') {
      earlyAccessBlockedMessage = opened.message;
    }
  }

  const hasExplicitSelection = Boolean(
    activeConversationId || params.c || params.conversationId || params.listingId
  );

  const myConvs = await db
    .select({
      id: conversations.id,
      listingId: conversations.listingId,
      buyerId: conversations.buyerId,
      sellerId: conversations.sellerId,
      lastMessageAt: conversations.lastMessageAt,
      listingTitle: listings.title,
      listingSlug: listings.slug,
      listingPrice: listings.priceVnd,
      listingGiveaway: listings.isGiveaway,
      listingStatus: listings.status,
      listingLandmarkId: listings.landmarkId,
      listingImages: listings.images,
    })
    .from(conversations)
    .innerJoin(listings, eq(conversations.listingId, listings.id))
    .where(
      or(
        eq(conversations.buyerId, profile.id),
        eq(conversations.sellerId, profile.id)
      )
    )
    .orderBy(desc(conversations.lastMessageAt));

  // Tải tên đối phương và tin nhắn gần nhất cho toàn bộ danh sách hội thoại cột trái
  const convIds = myConvs.map((c) => c.id);
  const counterpartyIds = Array.from(
    new Set(
      myConvs.map((c) => (c.buyerId === profile.id ? c.sellerId : c.buyerId))
    )
  );

  const [counterpartyRows, allConvLatestMsgs] =
    convIds.length > 0
      ? await Promise.all([
          db
            .select({
              id: users.id,
              fullName: users.fullName,
              username: users.username,
            })
            .from(users)
            .where(inArray(users.id, counterpartyIds)),
          db
            .select({
              conversationId: messages.conversationId,
              senderId: messages.senderId,
              content: messages.content,
              createdAt: messages.createdAt,
            })
            .from(messages)
            .where(inArray(messages.conversationId, convIds))
            .orderBy(desc(messages.createdAt)),
        ])
      : [[], []];

  const counterpartyById = new Map(counterpartyRows.map((u) => [u.id, u]));
  const latestMessageByConvId = new Map<
    string,
    { senderId: string; content: string; createdAt: Date }
  >();
  for (const m of allConvLatestMsgs) {
    if (!latestMessageByConvId.has(m.conversationId)) {
      latestMessageByConvId.set(m.conversationId, {
        senderId: m.senderId,
        content: m.content,
        createdAt: m.createdAt,
      });
    }
  }

  const selectedConv =
    myConvs.find((c) => c.id === activeConversationId) ?? myConvs[0] ?? null;

  let counterpartyFullName = 'Thành viên CamPass';
  let counterpartyHandle = '';
  let initialMessages: ChatMessageDto[] = [];
  let activeAppointment: ChatActiveAppointmentDto | null = null;
  let sellerSpot: SafeSpotChoice | null = null;
  let metroMidpoints: SafeSpotChoice[] = [];
  let involvesMinor1617 = profile.ageTier === 'MINOR_16_17';

  if (selectedConv) {
    const counterpartyId =
      selectedConv.buyerId === profile.id
        ? selectedConv.sellerId
        : selectedConv.buyerId;

    const [cpRows, msgRows, apptRows, allLandmarks] = await Promise.all([
      db
        .select({
          fullName: users.fullName,
          username: users.username,
          dateOfBirth: users.dateOfBirth,
          // Chỉ kiểm tra có SĐT hay không — TUYỆT ĐỐI KHÔNG giải mã hay truyền plaintext xuống Client!
          phoneEncrypted: users.phoneEncrypted,
        })
        .from(users)
        .where(eq(users.id, counterpartyId))
        .limit(1),
      db
        .select()
        .from(messages)
        .where(eq(messages.conversationId, selectedConv.id))
        .orderBy(asc(messages.createdAt))
        .limit(150),
      db
        .select({
          id: meetupAppointments.id,
          appointmentCode: meetupAppointments.appointmentCode,
          status: meetupAppointments.status,
          agreedReferencePriceVnd: meetupAppointments.agreedReferencePriceVnd,
          meetupScheduledAt: meetupAppointments.meetupScheduledAt,
          buyerId: meetupAppointments.buyerId,
          stakedCamcoinEach: meetupAppointments.stakedCamcoinEach,
          buyerConfirmedPassedAt: meetupAppointments.buyerConfirmedPassedAt,
          sellerConfirmedPassedAt: meetupAppointments.sellerConfirmedPassedAt,
          landmarkName: hanoiLandmarks.name,
          safeSpotHint: hanoiLandmarks.safeSpotHint,
        })
        .from(meetupAppointments)
        .innerJoin(
          hanoiLandmarks,
          eq(meetupAppointments.meetupLandmarkId, hanoiLandmarks.id)
        )
        .where(
          and(
            eq(meetupAppointments.listingId, selectedConv.listingId),
            eq(meetupAppointments.buyerId, selectedConv.buyerId),
            inArray(meetupAppointments.status, [
              'PENDING_ACCEPT',
              'CONFIRMED_RESERVED',
            ])
          )
        )
        .orderBy(desc(meetupAppointments.createdAt))
        .limit(1),
      db.select().from(hanoiLandmarks).orderBy(asc(hanoiLandmarks.name)),
    ]);

    const cp = cpRows[0];
    if (cp) {
      counterpartyFullName = cp.fullName;
      counterpartyHandle = formatUsernameHandle(cp.username);
      if (evaluateDynamicAgeTier(cp.dateOfBirth) === 'MINOR_16_17') {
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

    const appt = apptRows[0];
    if (appt) {
      const effectivePrice = Math.max(
        appt.agreedReferencePriceVnd,
        selectedConv.listingPrice
      );
      const requiresPinForCompletion =
        involvesMinor1617 ||
        effectivePrice > ONE_TAP_HANDOVER_MAX_PRICE_VND ||
        Number(appt.stakedCamcoinEach ?? 0) > 0;

      activeAppointment = {
        id: appt.id,
        appointmentCode: appt.appointmentCode,
        status: appt.status,
        meetupScheduledAtIso: appt.meetupScheduledAt.toISOString(),
        agreedReferencePriceVnd: appt.agreedReferencePriceVnd,
        landmarkName: appt.landmarkName,
        safeSpotHint: appt.safeSpotHint,
        viewerRole: appt.buyerId === profile.id ? 'BUYER' : 'SELLER',
        hasCounterpartyPhone: Boolean(
          cp?.phoneEncrypted && cp.phoneEncrypted.trim().length > 0
        ),
        requiresPinForCompletion,
        buyerConfirmedAtIso: appt.buyerConfirmedPassedAt
          ? appt.buyerConfirmedPassedAt.toISOString()
          : null,
        sellerConfirmedAtIso: appt.sellerConfirmedPassedAt
          ? appt.sellerConfirmedPassedAt.toISOString()
          : null,
      };
    }

    initialMessages = msgRows.map((m) => ({
      id: m.id,
      senderId: m.senderId,
      messageType: m.messageType,
      content: m.content,
      metadata: sanitizeMetadataForProps(m.metadata),
      createdAt: m.createdAt.toISOString(),
    }));
  }

  const env = getEnv();
  const supabaseRealtimeEnabled = !env.NEXT_PUBLIC_SUPABASE_URL.includes(
    'campass-demo.supabase.co'
  );

  const showChatOnMobile = Boolean(
    hasExplicitSelection && selectedConv && !earlyAccessBlockedMessage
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

                  return (
                    <Link
                      key={conv.id}
                      href={`/messages?c=${conv.id}`}
                      className={cn(
                        'flex items-center gap-3 rounded-xl border p-2.5 transition-colors',
                        active
                          ? 'border-[#047857] bg-[#ECFDF5]/70'
                          : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50'
                      )}
                    >
                      <div className="h-11 w-11 shrink-0 overflow-hidden rounded-lg bg-slate-100">
                        {thumb ? (
                          <img
                            src={thumb}
                            alt={cleanTitle}
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <div className="flex h-full w-full items-center justify-center text-slate-400">
                            <PackageOpen className="h-5 w-5" />
                          </div>
                        )}
                      </div>

                      <div className="min-w-0 flex-1 space-y-0.5">
                        {/* Hàng 1: Tên đối phương + Mốc thời gian tin nhắn cuối */}
                        <div className="flex items-baseline justify-between gap-2">
                          <p className="truncate text-sm font-semibold text-slate-900">
                            {cpUser?.fullName ?? 'Thành viên CamPass'}
                          </p>
                          <span className="shrink-0 text-xs text-slate-500 tabular-nums">
                            {timeLabel}
                          </span>
                        </div>

                        {/* Hàng 2: Tên món đồ + giá rút gọn */}
                        <p className="truncate text-xs font-medium text-emerald-700 tabular-nums">
                          {cleanTitle} • {compactPrice}
                        </p>

                        {/* Hàng 3: Preview 1 dòng tin nhắn gần nhất */}
                        <p className="truncate text-xs text-slate-500">
                          {previewLine}
                        </p>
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
              conversationId={selectedConv.id}
              currentUserId={profile.id}
              counterpartyFullName={counterpartyFullName}
              counterpartyHandle={counterpartyHandle}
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
              activeAppointment={activeAppointment}
              sellerSpot={sellerSpot}
              metroMidpoints={metroMidpoints}
              involvesMinor1617={involvesMinor1617}
              supabaseRealtimeEnabled={supabaseRealtimeEnabled}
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
