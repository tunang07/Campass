import Link from 'next/link';
import { and, asc, desc, eq, inArray, or } from 'drizzle-orm';
import { redirect } from 'next/navigation';
import { MessageSquare, PackageOpen } from 'lucide-react';
import { getOrCreateConversationForBuyer } from '@/actions/chat.actions';
import {
  RealtimeChatRoom,
  type ChatActiveAppointmentDto,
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
import {
  getAuthenticatedIdentity,
  getCurrentUserProfile,
} from '@/lib/auth/session';
import { decryptSensitiveText } from '@/lib/crypto';
import { getEnv } from '@/lib/env';
import { getOptimizedImageKitUrl } from '@/lib/imagekit-url';
import { formatReferencePriceVnd } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';

export default async function MessagesPage({
  searchParams,
}: {
  searchParams: Promise<{
    listingId?: string;
    c?: string;
    conversationId?: string;
  }>;
}): Promise<React.JSX.Element> {
  const identity = await getAuthenticatedIdentity();
  if (!identity) {
    redirect('/login?next=/messages');
  }

  const profile = await getCurrentUserProfile();
  if (!profile) {
    redirect('/onboarding');
  }

  await ensureDatabaseReady();
  const params = await searchParams;

  let activeConversationId = params.c ?? params.conversationId;
  if (!activeConversationId && params.listingId) {
    const opened = await getOrCreateConversationForBuyer(
      profile.id,
      params.listingId,
      db
    );
    if (opened.ok) {
      activeConversationId = opened.data.conversationId;
    }
  }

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

  const selectedConv =
    myConvs.find((c) => c.id === activeConversationId) ?? myConvs[0] ?? null;

  let counterpartyName = 'Thành viên CamPass';
  let initialMessages: Array<{
    id: string;
    senderId: string;
    messageType: string;
    content: string;
    createdAt: string;
  }> = [];
  let activeAppointment: ChatActiveAppointmentDto | null = null;

  if (selectedConv) {
    const counterpartyId =
      selectedConv.buyerId === profile.id
        ? selectedConv.sellerId
        : selectedConv.buyerId;

    const [cpRows, msgRows, apptRows] = await Promise.all([
      db
        .select({
          fullName: users.fullName,
          username: users.username,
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
          meetupScheduledAt: meetupAppointments.meetupScheduledAt,
          buyerId: meetupAppointments.buyerId,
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
    ]);

    const cp = cpRows[0];
    if (cp) {
      counterpartyName = `${cp.fullName} (@${cp.username})`;
    }

    const appt = apptRows[0];
    if (appt) {
      let unlockedPhone: string | null = null;
      if (appt.status === 'CONFIRMED_RESERVED' && cp?.phoneEncrypted) {
        try {
          unlockedPhone = decryptSensitiveText(cp.phoneEncrypted);
        } catch {
          unlockedPhone = null;
        }
      }

      activeAppointment = {
        id: appt.id,
        appointmentCode: appt.appointmentCode,
        status: appt.status,
        meetupScheduledAtIso: appt.meetupScheduledAt.toISOString(),
        landmarkName: appt.landmarkName,
        safeSpotHint: appt.safeSpotHint,
        viewerRole: appt.buyerId === profile.id ? 'BUYER' : 'SELLER',
        counterpartyUnlockedPhone: unlockedPhone,
      };
    }

    initialMessages = msgRows.map((m) => ({
      id: m.id,
      senderId: m.senderId,
      messageType: m.messageType,
      content: m.content,
      createdAt: m.createdAt.toISOString(),
    }));
  }

  const env = getEnv();
  const supabaseRealtimeEnabled = !env.NEXT_PUBLIC_SUPABASE_URL.includes(
    'campass-demo.supabase.co'
  );

  return (
    <div className="mx-auto max-w-6xl px-3.5 py-4 sm:px-6 lg:py-6">
      <div className="grid gap-4 md:grid-cols-12">
        {/* Danh sách hội thoại */}
        <div className="space-y-2.5 md:col-span-4">
          <div className="flex items-center justify-between">
            <h1 className="flex items-center gap-2 text-lg font-bold tracking-tight text-slate-900">
              <MessageSquare className="h-5 w-5 text-[#059669]" />
              Tin nhắn ({myConvs.length})
            </h1>
            <Link
              href="/appointments"
              className="text-xs font-semibold text-[#059669] hover:underline"
            >
              Lịch hẹn của tôi →
            </Link>
          </div>

          {myConvs.length === 0 ? (
            <div className="surface-card space-y-3 rounded-2xl p-6 text-center">
              <p className="text-sm font-bold text-slate-900">
                Bạn chưa có cuộc trò chuyện nào
              </p>
              <p className="text-xs leading-relaxed text-slate-600">
                Chọn một món đồ quanh trường để nhắn hỏi hiện trạng và hẹn gặp trực tiếp 0đ trung
                gian.
              </p>
              <Button asChild size="sm">
                <Link href="/">Khám phá bảng tin Hà Nội</Link>
              </Button>
            </div>
          ) : (
            <div className="space-y-2">
              {myConvs.map((conv) => {
                const active = conv.id === selectedConv?.id;
                const thumb = conv.listingImages[0]?.url
                  ? getOptimizedImageKitUrl(conv.listingImages[0].url, 'thumb')
                  : null;
                return (
                  <Link
                    key={conv.id}
                    href={`/messages?c=${conv.id}`}
                    className={`flex items-center gap-3 rounded-2xl border p-3 transition-all ${
                      active
                        ? 'border-[#059669] bg-[#ECFDF5]/70 shadow-xs'
                        : 'border-slate-200/80 bg-white hover:border-slate-300 hover:bg-slate-50'
                    }`}
                  >
                    <div className="h-12 w-12 shrink-0 overflow-hidden rounded-xl bg-[#EEF2F6]">
                      {thumb ? (
                        <img
                          src={thumb}
                          alt={conv.listingTitle}
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center text-slate-400">
                          <PackageOpen className="h-5 w-5" />
                        </div>
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="line-clamp-1 text-sm font-bold text-slate-900">
                        {conv.listingTitle}
                      </p>
                      <div className="mt-1 flex items-center justify-between gap-2 text-[11px]">
                        <span className="font-bold text-[#059669] tabular-nums">
                          {formatReferencePriceVnd(
                            conv.listingPrice,
                            conv.listingGiveaway
                          )}
                        </span>
                        <Badge variant="neutral" className="px-2 py-0 text-[10px]">
                          {conv.buyerId === profile.id ? 'Đi xem' : 'Người pass'}
                        </Badge>
                      </div>
                    </div>
                  </Link>
                );
              })}
            </div>
          )}
        </div>

        {/* Phòng chat Realtime Virtualized */}
        <div className="md:col-span-8">
          {selectedConv ? (
            <RealtimeChatRoom
              conversationId={selectedConv.id}
              currentUserId={profile.id}
              counterpartyName={counterpartyName}
              listing={{
                id: selectedConv.listingId,
                slug: selectedConv.listingSlug,
                title: selectedConv.listingTitle,
                priceVnd: selectedConv.listingPrice,
                isGiveaway: selectedConv.listingGiveaway,
                status: selectedConv.listingStatus,
                coverImageUrl: selectedConv.listingImages[0]?.url ?? null,
              }}
              initialMessages={initialMessages}
              activeAppointment={activeAppointment}
              supabaseRealtimeEnabled={supabaseRealtimeEnabled}
            />
          ) : (
            <div className="surface-card flex min-h-[360px] flex-col items-center justify-center gap-2 rounded-2xl p-10 text-center text-sm text-slate-500">
              <MessageSquare className="h-8 w-8 text-slate-300" />
              <p>Chọn một cuộc trò chuyện để nhắn tin Realtime.</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
