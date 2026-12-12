'use client';

import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useTransition,
} from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useVirtualizer } from '@tanstack/react-virtual';
import { toast } from 'sonner';
import {
  AlertTriangle,
  ArrowLeft,
  CalendarCheck,
  CheckCircle2,
  Clock,
  KeyRound,
  Link2,
  MapPin,
  PackageOpen,
  RefreshCw,
  Send,
  ShieldCheck,
} from 'lucide-react';
import { transitionAppointmentAction } from '@/actions/appointment.actions';
import {
  sendChatMessageAction,
  syncConversationMessagesAction,
  type PublicChatMessageMetadata,
} from '@/actions/chat.actions';
import {
  MeetupProposalSheet,
  type SafeSpotChoice,
} from '@/components/appointments/MeetupProposalSheet';
import { RevealPhonePanel } from '@/components/appointments/RevealPhonePanel';
import { getOptimizedImageKitUrl } from '@/lib/imagekit-url';
import { createSupabaseBrowserClient } from '@/lib/supabase/client';
import { cn, formatReferencePriceVnd } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

export interface ChatMessageDto {
  id: string;
  senderId: string;
  messageType: string;
  content: string;
  metadata?: PublicChatMessageMetadata | null;
  createdAt: string;
}

/**
 * Chốt chặn #4: DTO lịch hẹn trong chat tuyệt đối CHỈ chứa appointmentId + metadata công khai,
 * KHÔNG BAO GIỜ chứa số điện thoại plaintext!
 */
export interface ChatActiveAppointmentDto {
  id: string;
  appointmentCode: string;
  status: string;
  meetupScheduledAtIso: string;
  agreedReferencePriceVnd: number;
  landmarkName: string;
  safeSpotHint: string;
  viewerRole: 'BUYER' | 'SELLER';
  hasCounterpartyPhone: boolean;
  requiresPinForCompletion: boolean;
  buyerConfirmedAtIso: string | null;
  sellerConfirmedAtIso: string | null;
}

const QUICK_REPLIES = [
  'Món này còn không bạn?',
  'Bạn có tiện gặp ở cổng trường không?',
  'Mình muốn hẹn xem trực tiếp hôm nay',
] as const;

const SUSPICIOUS_LINK_PREVIEW_REGEX =
  /https?:\/\/(?:bit\.ly|tinyurl\.com|t\.me|cutt\.ly|rb\.gy|is\.gd|\d{1,3}(?:\.\d{1,3}){3}|[a-z0-9-]+\.(?:xyz|top|click|loan|work))\b/i;

const SAFE_REFERENCE_LINK_REGEX =
  /https?:\/\/(?:maps\.app\.goo\.gl|maps\.google\.com|www\.google\.com\/maps|shopee\.vn|tiki\.vn)\b/i;

function sanitizeRealtimeMetadata(
  raw: unknown
): PublicChatMessageMetadata | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const out: PublicChatMessageMetadata = {};
  if (typeof obj.appointmentId === 'string') out.appointmentId = obj.appointmentId;
  if (typeof obj.appointmentCode === 'string')
    out.appointmentCode = obj.appointmentCode;
  if (typeof obj.landmarkName === 'string') out.landmarkName = obj.landmarkName;
  if (typeof obj.landmarkShortName === 'string')
    out.landmarkShortName = obj.landmarkShortName;
  if (typeof obj.meetupScheduledAtIso === 'string')
    out.meetupScheduledAtIso = obj.meetupScheduledAtIso;
  if (typeof obj.agreedReferencePriceVnd === 'number')
    out.agreedReferencePriceVnd = obj.agreedReferencePriceVnd;
  if (typeof obj.offeredPriceVnd === 'number')
    out.offeredPriceVnd = obj.offeredPriceVnd;
  if (typeof obj.stakeCamCoinRequested === 'boolean')
    out.stakeCamCoinRequested = obj.stakeCamCoinRequested;
  return Object.keys(out).length > 0 ? out : null;
}

export function RealtimeChatRoom({
  conversationId,
  currentUserId,
  counterpartyName,
  viewerIsBuyer,
  listing,
  initialMessages,
  activeAppointment: initialAppointment,
  sellerSpot,
  metroMidpoints,
  involvesMinor1617,
  supabaseRealtimeEnabled,
  initialDraft = '',
}: {
  conversationId: string;
  currentUserId: string;
  counterpartyName: string;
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
  activeAppointment: ChatActiveAppointmentDto | null;
  sellerSpot: SafeSpotChoice | null;
  metroMidpoints: SafeSpotChoice[];
  involvesMinor1617: boolean;
  supabaseRealtimeEnabled: boolean;
  initialDraft?: string;
}): React.JSX.Element {
  const router = useRouter();
  const [messagesList, setMessagesList] =
    useState<ChatMessageDto[]>(initialMessages);
  const [appointment, setAppointment] =
    useState<ChatActiveAppointmentDto | null>(initialAppointment);
  const [draft, setDraft] = useState(initialDraft);
  const [meetupSheetOpen, setMeetupSheetOpen] = useState(false);
  const [isPending, startTransition] = useTransition();
  const parentRef = useRef<HTMLDivElement | null>(null);

  const rowVirtualizer = useVirtualizer({
    count: messagesList.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => 96,
    overscan: 8,
  });

  const appendUniqueMessages = useCallback((incoming: ChatMessageDto[]) => {
    if (incoming.length === 0) return;
    setMessagesList((prev) => {
      const seen = new Set(prev.map((m) => m.id));
      const merged = [...prev];
      for (const msg of incoming) {
        if (!seen.has(msg.id)) {
          seen.add(msg.id);
          merged.push(msg);
        }
      }
      return merged;
    });
  }, []);

  const syncMissedMessages = useCallback(async () => {
    const res = await syncConversationMessagesAction({
      conversationId,
    });
    if (res.ok) {
      appendUniqueMessages(res.data);
    }
  }, [conversationId, appendUniqueMessages]);

  useEffect(() => {
    setMessagesList(initialMessages);
    setAppointment(initialAppointment);
  }, [conversationId, initialMessages, initialAppointment]);

  useEffect(() => {
    if (initialDraft) {
      setDraft(initialDraft);
    }
  }, [initialDraft]);

  useEffect(() => {
    if (messagesList.length > 0) {
      rowVirtualizer.scrollToIndex(messagesList.length - 1, { align: 'end' });
    }
  }, [messagesList.length, rowVirtualizer]);

  useEffect(() => {
    if (!supabaseRealtimeEnabled) return;

    const supabase = createSupabaseBrowserClient();
    const channel = supabase
      .channel(`room:${conversationId}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'messages',
          filter: `conversation_id=eq.${conversationId}`,
        },
        (payload) => {
          const row = payload.new as {
            id?: string;
            sender_id?: string;
            message_type?: string;
            content?: string;
            metadata?: unknown;
            created_at?: string;
          };
          if (row.id && row.sender_id && row.content) {
            appendUniqueMessages([
              {
                id: row.id,
                senderId: row.sender_id,
                messageType: row.message_type ?? 'TEXT',
                content: row.content,
                metadata: sanitizeRealtimeMetadata(row.metadata),
                createdAt: row.created_at ?? new Date().toISOString(),
              },
            ]);
            if (row.message_type === 'MEETUP_PROPOSAL') {
              router.refresh();
            }
          }
        }
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [conversationId, supabaseRealtimeEnabled, appendUniqueMessages, router]);

  useEffect(() => {
    const handleResume = () => {
      if (document.visibilityState === 'visible') {
        void syncMissedMessages();
      }
    };

    document.addEventListener('visibilitychange', handleResume);
    window.addEventListener('focus', handleResume);
    window.addEventListener('online', handleResume);

    const pollTimer = window.setInterval(() => {
      if (document.visibilityState === 'visible' && !supabaseRealtimeEnabled) {
        void syncMissedMessages();
      }
    }, 5000);

    return () => {
      document.removeEventListener('visibilitychange', handleResume);
      window.removeEventListener('focus', handleResume);
      window.removeEventListener('online', handleResume);
      window.clearInterval(pollTimer);
    };
  }, [syncMissedMessages, supabaseRealtimeEnabled]);

  const linkInspection = useMemo(() => {
    if (SUSPICIOUS_LINK_PREVIEW_REGEX.test(draft)) {
      return 'suspicious' as const;
    }
    if (SAFE_REFERENCE_LINK_REGEX.test(draft)) {
      return 'safe_ref' as const;
    }
    return null;
  }, [draft]);

  const sendTextMessage = (textToSend: string) => {
    const text = textToSend.trim();
    if (!text) return;

    startTransition(async () => {
      const res = await sendChatMessageAction({
        conversationId,
        content: text,
        messageType: 'TEXT',
      });

      if (!res.ok) {
        toast.error(res.message);
        return;
      }

      setDraft('');
      appendUniqueMessages([
        {
          id: res.data.id,
          senderId: currentUserId,
          messageType: res.data.messageType,
          content: res.data.content,
          metadata: res.data.metadata,
          createdAt: res.data.createdAt,
        },
      ]);
    });
  };

  const handleSend = (e: React.FormEvent) => {
    e.preventDefault();
    sendTextMessage(draft);
  };

  const handleAppointmentTransition = (
    appointmentId: string,
    transition: 'ACCEPT_RESERVE' | 'COMPLETE_PASSED'
  ) => {
    startTransition(async () => {
      const res = await transitionAppointmentAction({
        appointmentId,
        transition,
      });
      if (!res.ok) {
        toast.error(res.message);
        return;
      }

      if (transition === 'ACCEPT_RESERVE') {
        toast.success(
          'Đã chốt lịch hẹn! Bấm "Xem SĐT liên hệ" khi cần gọi đối phương.'
        );
      } else if (res.data.awaitingCounterpartyConfirmation) {
        toast.info(
          'Bạn đã xác nhận! Chờ đối phương bấm xác nhận chéo để hoàn tất.'
        );
      } else {
        toast.success('Tuyệt vời! Hai bên đã xác nhận pass xong thành công.');
      }

      setAppointment((prev) =>
        prev && prev.id === appointmentId
          ? {
              ...prev,
              status: res.data.newStatus,
              buyerConfirmedAtIso:
                res.data.buyerConfirmedAt !== undefined
                  ? res.data.buyerConfirmedAt
                  : prev.buyerConfirmedAtIso,
              sellerConfirmedAtIso:
                res.data.sellerConfirmedAt !== undefined
                  ? res.data.sellerConfirmedAt
                  : prev.sellerConfirmedAtIso,
            }
          : prev
      );
      router.refresh();
    });
  };

  const coverUrl = listing.coverImageUrl
    ? getOptimizedImageKitUrl(listing.coverImageUrl, 'thumb')
    : null;

  const iConfirmedOneTap =
    appointment !== null &&
    (appointment.viewerRole === 'BUYER'
      ? Boolean(appointment.buyerConfirmedAtIso)
      : Boolean(appointment.sellerConfirmedAtIso));

  const counterpartyConfirmedOneTap =
    appointment !== null &&
    (appointment.viewerRole === 'BUYER'
      ? Boolean(appointment.sellerConfirmedAtIso)
      : Boolean(appointment.buyerConfirmedAtIso));

  return (
    <>
      <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden bg-white lg:rounded-xl lg:border lg:border-zinc-200">
        {/* 1. Sticky Product Context Bar (với nút Back rõ ràng trên < lg) */}
        <div className="flex shrink-0 items-center justify-between gap-2.5 border-b border-zinc-200 bg-white px-3 py-2.5 sm:px-4">
          <div className="flex min-w-0 items-center gap-2.5">
            <Link
              href="/messages"
              aria-label="Quay lại danh sách tin nhắn"
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-zinc-200 bg-zinc-50 text-zinc-700 hover:bg-zinc-100 lg:hidden"
            >
              <ArrowLeft className="h-4 w-4" />
            </Link>

            <Link
              href={`/items/${listing.slug}`}
              className="h-11 w-11 shrink-0 overflow-hidden rounded-lg bg-[#F4F4F5]"
            >
              {coverUrl ? (
                <img
                  src={coverUrl}
                  alt={listing.title}
                  className="h-full w-full object-cover"
                />
              ) : (
                <div className="flex h-full w-full items-center justify-center text-zinc-400">
                  <PackageOpen className="h-5 w-5" />
                </div>
              )}
            </Link>

            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5">
                <p className="truncate text-sm font-bold text-zinc-900">
                  {counterpartyName}
                </p>
                <Badge
                  variant={
                    listing.status === 'RESERVED'
                      ? 'warning'
                      : listing.status === 'PASSED'
                        ? 'neutral'
                        : 'default'
                  }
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
                className="mt-0.5 flex items-center gap-1.5 truncate text-xs text-zinc-600 hover:text-[#047857]"
              >
                <span className="truncate font-medium">{listing.title}</span>
                <span className="shrink-0 font-bold text-[#047857] tabular-nums">
                  • {formatReferencePriceVnd(listing.priceVnd, listing.isGiveaway)}
                </span>
              </Link>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-9 w-9"
              onClick={() => void syncMissedMessages()}
              aria-label="Đồng bộ tin nhắn mới"
            >
              <RefreshCw className="h-4 w-4" />
            </Button>
            {!appointment && listing.status === 'ACTIVE' && viewerIsBuyer ? (
              sellerSpot ? (
                <Button
                  type="button"
                  size="sm"
                  onClick={() => setMeetupSheetOpen(true)}
                >
                  <CalendarCheck className="h-4 w-4" />
                  <span className="hidden sm:inline">Đặt lịch hẹn</span>
                </Button>
              ) : (
                <Button asChild size="sm">
                  <Link href={`/appointments?newListing=${listing.id}`}>
                    <CalendarCheck className="h-4 w-4" />
                    <span className="hidden sm:inline">Đặt lịch hẹn</span>
                  </Link>
                </Button>
              )
            ) : null}
          </div>
        </div>

        {/* 2. Sticky Interactive Appointment Banner (Click-to-Reveal Phone + 2-sided confirmation) */}
        {appointment &&
        (appointment.status === 'PENDING_ACCEPT' ||
          appointment.status === 'CONFIRMED_RESERVED') ? (
          <div
            className={cn(
              'shrink-0 border-b px-3.5 py-3 text-xs',
              appointment.status === 'CONFIRMED_RESERVED'
                ? 'border-emerald-200 bg-[#ECFDF5]/90'
                : 'border-amber-200 bg-amber-50/70'
            )}
          >
            <div className="flex flex-col justify-between gap-2.5 sm:flex-row sm:items-center">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <Badge
                    variant={
                      appointment.status === 'CONFIRMED_RESERVED'
                        ? 'default'
                        : 'warning'
                    }
                  >
                    {appointment.status === 'CONFIRMED_RESERVED'
                      ? 'Đã chốt lịch hẹn'
                      : 'Đề xuất lịch hẹn xem đồ'}
                  </Badge>
                  <Link
                    href={`/appointments/${appointment.id}`}
                    className="font-mono text-[11px] font-bold text-zinc-700 hover:underline"
                  >
                    #{appointment.appointmentCode}
                  </Link>
                </div>
                <p className="flex items-center gap-1 font-semibold text-zinc-900">
                  <MapPin className="h-3.5 w-3.5 shrink-0 text-[#047857]" />
                  <span>
                    {appointment.landmarkName} •{' '}
                    {new Date(appointment.meetupScheduledAtIso).toLocaleString(
                      'vi-VN',
                      {
                        dateStyle: 'short',
                        timeStyle: 'short',
                        timeZone: 'Asia/Ho_Chi_Minh',
                      }
                    )}
                  </span>
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {appointment.status === 'PENDING_ACCEPT' ? (
                  appointment.viewerRole === 'SELLER' ? (
                    <>
                      <Button
                        type="button"
                        size="sm"
                        disabled={isPending}
                        onClick={() =>
                          handleAppointmentTransition(
                            appointment.id,
                            'ACCEPT_RESERVE'
                          )
                        }
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Chốt hẹn
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() =>
                          setDraft(
                            'Mình xin đổi sang khung giờ khác được không bạn?'
                          )
                        }
                      >
                        Đổi giờ khác
                      </Button>
                    </>
                  ) : (
                    <Button asChild variant="outline" size="sm">
                      <Link href={`/appointments/${appointment.id}`}>
                        Xem chi tiết lịch hẹn
                      </Link>
                    </Button>
                  )
                ) : (
                  <>
                    {/* Chốt chặn #4: Click-to-Reveal Phone Server Action */}
                    <RevealPhonePanel
                      appointmentId={appointment.id}
                      status={appointment.status}
                      hasCounterpartyPhone={appointment.hasCounterpartyPhone}
                      compact
                    />

                    {/* Chốt chặn #3: Phân tầng xác nhận hoàn tất */}
                    {appointment.requiresPinForCompletion ? (
                      <Button
                        asChild
                        size="sm"
                        variant="outline"
                        className="bg-white"
                      >
                        <Link href={`/appointments/${appointment.id}`}>
                          <KeyRound className="h-3.5 w-3.5 text-amber-700" />
                          Xác nhận PIN
                        </Link>
                      </Button>
                    ) : iConfirmedOneTap && !counterpartyConfirmedOneTap ? (
                      <span className="inline-flex items-center gap-1 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[11px] font-semibold text-amber-900">
                        <Clock className="h-3.5 w-3.5" />
                        Chờ đối phương xác nhận
                      </span>
                    ) : (
                      <Button
                        type="button"
                        size="sm"
                        variant="subtle"
                        disabled={isPending}
                        onClick={() =>
                          handleAppointmentTransition(
                            appointment.id,
                            'COMPLETE_PASSED'
                          )
                        }
                        className="border border-emerald-300 bg-white font-bold"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        {counterpartyConfirmedOneTap
                          ? 'Xác nhận chéo & Hoàn tất'
                          : 'Xác nhận đã pass (2 phía)'}
                      </Button>
                    )}
                  </>
                )}
              </div>
            </div>
          </div>
        ) : null}

        {/* 3. Virtualized Chat Stream (min-h-0 flex-1 cho bàn phím ảo di động) */}
        <div
          ref={parentRef}
          className="min-h-0 flex-1 overflow-y-auto bg-[#F8F9FA] px-3.5 py-4"
        >
          {messagesList.length === 0 ? (
            <div className="mx-auto max-w-sm space-y-3 py-8 text-center">
              <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-[#ECFDF5] text-[#047857]">
                <ShieldCheck className="h-6 w-6" />
              </span>
              <p className="text-sm font-bold text-zinc-900">
                Bắt đầu trao đổi trực tiếp &amp; an toàn
              </p>
              <p className="text-xs leading-relaxed text-zinc-500">
                Chọn 1 câu mở lời nhanh bên dưới hoặc hỏi thêm về hiện trạng món đồ trước khi chốt
                lịch hẹn tại điểm công cộng.
              </p>
            </div>
          ) : (
            <div
              style={{
                height: `${rowVirtualizer.getTotalSize()}px`,
                width: '100%',
                position: 'relative',
              }}
            >
              {rowVirtualizer.getVirtualItems().map((virtualRow) => {
                const msg = messagesList[virtualRow.index]!;
                const isMine = msg.senderId === currentUserId;
                const isMeetupCard = msg.messageType === 'MEETUP_PROPOSAL';
                const cardApptId = msg.metadata?.appointmentId;
                const matchesActiveAppt =
                  Boolean(cardApptId) && appointment?.id === cardApptId;

                return (
                  <div
                    key={msg.id}
                    data-index={virtualRow.index}
                    ref={rowVirtualizer.measureElement}
                    style={{
                      position: 'absolute',
                      top: 0,
                      left: 0,
                      width: '100%',
                      transform: `translateY(${virtualRow.start}px)`,
                    }}
                    className="pb-2.5"
                  >
                    <div
                      className={`flex ${isMine ? 'justify-end' : 'justify-start'}`}
                    >
                      {isMeetupCard && cardApptId ? (
                        <div className="w-full max-w-[340px] space-y-2.5 rounded-xl border border-emerald-200 bg-white p-3.5 text-xs shadow-2xs">
                          <div className="flex items-center justify-between gap-2">
                            <span className="inline-flex items-center gap-1.5 font-bold text-[#047857]">
                              <CalendarCheck className="h-4 w-4" />
                              Thẻ Lịch Hẹn Xem Đồ
                            </span>
                            {msg.metadata?.appointmentCode ? (
                              <span className="font-mono text-[11px] font-bold text-zinc-500">
                                #{msg.metadata.appointmentCode}
                              </span>
                            ) : null}
                          </div>

                          <p className="leading-relaxed text-zinc-800">
                            {msg.content}
                          </p>

                          {msg.metadata?.meetupScheduledAtIso ||
                          msg.metadata?.landmarkName ? (
                            <div className="space-y-1 rounded-lg bg-zinc-50 p-2.5 text-[11px] text-zinc-600">
                              {msg.metadata.landmarkName ? (
                                <p className="flex items-center gap-1 font-semibold text-zinc-900">
                                  <MapPin className="h-3 w-3 text-[#047857]" />
                                  {msg.metadata.landmarkName}
                                </p>
                              ) : null}
                              {msg.metadata.meetupScheduledAtIso ? (
                                <p>
                                  Giờ hẹn:{' '}
                                  {new Date(
                                    msg.metadata.meetupScheduledAtIso
                                  ).toLocaleString('vi-VN', {
                                    dateStyle: 'short',
                                    timeStyle: 'short',
                                    timeZone: 'Asia/Ho_Chi_Minh',
                                  })}
                                </p>
                              ) : null}
                            </div>
                          ) : null}

                          <div className="flex flex-wrap items-center gap-1.5 pt-1">
                            {matchesActiveAppt &&
                            appointment?.status === 'PENDING_ACCEPT' &&
                            appointment.viewerRole === 'SELLER' ? (
                              <Button
                                type="button"
                                size="sm"
                                disabled={isPending}
                                onClick={() =>
                                  handleAppointmentTransition(
                                    cardApptId,
                                    'ACCEPT_RESERVE'
                                  )
                                }
                              >
                                <CheckCircle2 className="h-3.5 w-3.5" />
                                Chốt hẹn
                              </Button>
                            ) : null}

                            {matchesActiveAppt &&
                            appointment?.status === 'CONFIRMED_RESERVED' ? (
                              <RevealPhonePanel
                                appointmentId={cardApptId}
                                status={appointment.status}
                                hasCounterpartyPhone={
                                  appointment.hasCounterpartyPhone
                                }
                                compact
                              />
                            ) : null}

                            <Button asChild size="sm" variant="outline">
                              <Link href={`/appointments/${cardApptId}`}>
                                Chi tiết lịch hẹn
                              </Link>
                            </Button>
                          </div>

                          <p className="text-[10px] text-zinc-400 tabular-nums">
                            {new Date(msg.createdAt).toLocaleTimeString('vi-VN', {
                              hour: '2-digit',
                              minute: '2-digit',
                              timeZone: 'Asia/Ho_Chi_Minh',
                            })}
                          </p>
                        </div>
                      ) : (
                        <div
                          className={cn(
                            'max-w-[84%] rounded-2xl px-3.5 py-2.5 text-sm',
                            isMine
                              ? 'rounded-br-md bg-[#047857] text-white'
                              : 'rounded-bl-md border border-zinc-200 bg-white text-zinc-900'
                          )}
                        >
                          <p className="whitespace-pre-wrap break-words leading-relaxed">
                            {msg.content}
                          </p>
                          <p
                            className={cn(
                              'mt-1 text-[10px] tabular-nums',
                              isMine ? 'text-emerald-100' : 'text-zinc-400'
                            )}
                          >
                            {new Date(msg.createdAt).toLocaleTimeString('vi-VN', {
                              hour: '2-digit',
                              minute: '2-digit',
                              timeZone: 'Asia/Ho_Chi_Minh',
                            })}
                          </p>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* 4. Quick-Reply Chips + Composer (safe-area-inset-bottom cho bàn phím ảo iOS/Android) */}
        <div className="shrink-0 border-t border-zinc-200 bg-white px-3 pt-2.5 pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))]">
          {messagesList.length < 3 ? (
            <div className="no-scrollbar mb-2 flex items-center gap-1.5 overflow-x-auto pb-1">
              {QUICK_REPLIES.map((chip) => (
                <button
                  key={chip}
                  type="button"
                  disabled={isPending}
                  onClick={() => sendTextMessage(chip)}
                  className="inline-flex min-h-8 shrink-0 items-center rounded-full border border-emerald-200 bg-[#ECFDF5]/70 px-3 text-xs font-semibold text-[#047857] transition-colors hover:bg-[#ECFDF5] cursor-pointer"
                >
                  {chip}
                </button>
              ))}
            </div>
          ) : null}

          {linkInspection === 'suspicious' ? (
            <div className="mb-2 flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] font-medium text-amber-950">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-700" />
              <span>
                Link rút gọn hoặc tên miền lạ có thể bị chặn để chống lừa đảo đặt cọc. Bạn có thể
                gửi link Google Maps hoặc Shopee/Tiki trực tiếp!
              </span>
            </div>
          ) : linkInspection === 'safe_ref' ? (
            <div className="mb-2 flex items-center gap-2 rounded-xl bg-[#ECFDF5] px-3 py-1.5 text-[11px] font-medium text-[#047857]">
              <Link2 className="h-3.5 w-3.5 shrink-0" />
              <span>Link Google Maps / Shopee / Tiki an toàn — được phép chia sẻ.</span>
            </div>
          ) : null}

          <form onSubmit={handleSend} className="flex items-center gap-2">
            <Input
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder="Nhập tin nhắn hỏi tình trạng đồ hoặc giờ hẹn..."
              maxLength={1000}
              className="rounded-full bg-[#F8F9FA] focus-visible:bg-white"
            />
            <Button
              type="submit"
              disabled={isPending || draft.trim().length === 0}
              className="shrink-0 rounded-full px-4"
            >
              <Send className="h-4 w-4" />
              <span className="hidden sm:inline">Gửi</span>
            </Button>
          </form>
        </div>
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
        />
      ) : null}
    </>
  );
}
