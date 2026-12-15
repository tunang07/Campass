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
  Send,
  ShieldCheck,
  WifiOff,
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
import { markConversationAsRead } from '@/lib/chat-read-state';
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
  optimistic?: boolean;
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
  'Món này còn không?',
  'Gặp ở cổng trường nhé?',
  'Hẹn xem đồ hôm nay được không?',
] as const;

const SEND_COOLDOWN_MS = 500;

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
  counterpartyFullName,
  counterpartyHandle,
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
  counterpartyFullName: string;
  counterpartyHandle: string;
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
  const [isSending, setIsSending] = useState(false);
  const [connectionIssue, setConnectionIssue] = useState(false);
  const [isPending, startTransition] = useTransition();
  const parentRef = useRef<HTMLDivElement | null>(null);
  const sendLockUntilRef = useRef<number>(0);
  const latestCursorRef = useRef<{ createdAt: string; id: string } | null>(
    null
  );

  useEffect(() => {
    for (let i = messagesList.length - 1; i >= 0; i -= 1) {
      const m = messagesList[i];
      if (m && !m.optimistic) {
        latestCursorRef.current = { createdAt: m.createdAt, id: m.id };
        return;
      }
    }
    latestCursorRef.current = null;
  }, [messagesList]);

  const rowVirtualizer = useVirtualizer({
    count: messagesList.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => 92,
    overscan: 8,
  });

  const appendUniqueMessages = useCallback((incoming: ChatMessageDto[]) => {
    if (incoming.length === 0) return;
    setMessagesList((prev) => {
      const seen = new Set(prev.filter((m) => !m.optimistic).map((m) => m.id));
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
    try {
      const cursor = latestCursorRef.current;
      const res = await syncConversationMessagesAction({
        conversationId,
        afterIso: cursor?.createdAt,
        afterId: cursor?.id,
      });
      if (res.ok) {
        setConnectionIssue(false);
        appendUniqueMessages(res.data);
      } else {
        setConnectionIssue(true);
      }
    } catch {
      setConnectionIssue(true);
    }
  }, [conversationId, appendUniqueMessages]);

  useEffect(() => {
    setMessagesList(initialMessages);
    setAppointment(initialAppointment);
    setConnectionIssue(false);
  }, [conversationId, initialMessages, initialAppointment]);

  // Ngay khi mở hội thoại hoặc có tin nhắn mới -> đánh dấu đã đọc để tắt chấm đỏ trên Header tức thì
  useEffect(() => {
    const latest = messagesList[messagesList.length - 1];
    const latestMs = latest ? Date.parse(latest.createdAt) : Date.now();
    markConversationAsRead(
      conversationId,
      Math.max(Date.now(), Number.isNaN(latestMs) ? 0 : latestMs)
    );
  }, [conversationId, messagesList]);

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
      .subscribe((status) => {
        if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          setConnectionIssue(true);
        } else if (status === 'SUBSCRIBED') {
          setConnectionIssue(false);
        }
      });

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [conversationId, supabaseRealtimeEnabled, appendUniqueMessages, router]);

  useEffect(() => {
    const handleResume = () => {
      if (document.visibilityState === 'visible') {
        setConnectionIssue(false);
        void syncMissedMessages();
      }
    };
    const handleOffline = () => setConnectionIssue(true);

    document.addEventListener('visibilitychange', handleResume);
    window.addEventListener('focus', handleResume);
    window.addEventListener('online', handleResume);
    window.addEventListener('offline', handleOffline);

    const pollTimer = window.setInterval(() => {
      if (document.visibilityState === 'visible' && !supabaseRealtimeEnabled) {
        void syncMissedMessages();
      }
    }, 5000);

    return () => {
      document.removeEventListener('visibilitychange', handleResume);
      window.removeEventListener('focus', handleResume);
      window.removeEventListener('online', handleResume);
      window.removeEventListener('offline', handleOffline);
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

  const sendTextMessage = async (textToSend: string) => {
    const text = textToSend.trim();
    if (!text) return;

    const now = Date.now();
    if (isSending || now < sendLockUntilRef.current) {
      return;
    }
    sendLockUntilRef.current = now + SEND_COOLDOWN_MS;
    setIsSending(true);

    // Optimistic UI: hiển thị ngay bong bóng tin nhắn ở trạng thái "Đang gửi..."
    const tempId = `opt-${now}-${Math.random().toString(36).slice(2, 7)}`;
    const optimisticMsg: ChatMessageDto = {
      id: tempId,
      senderId: currentUserId,
      messageType: 'TEXT',
      content: text,
      metadata: null,
      createdAt: new Date(now).toISOString(),
      optimistic: true,
    };

    setDraft('');
    setMessagesList((prev) => [...prev, optimisticMsg]);

    try {
      const res = await sendChatMessageAction({
        conversationId,
        content: text,
        messageType: 'TEXT',
      });

      if (!res.ok) {
        setMessagesList((prev) => prev.filter((m) => m.id !== tempId));
        setDraft((curr) => (curr.trim().length === 0 ? text : curr));
        toast.error(res.message);
        return;
      }

      setConnectionIssue(false);
      setMessagesList((prev) => {
        const alreadyInserted = prev.some(
          (m) => !m.optimistic && m.id === res.data.id
        );
        if (alreadyInserted) {
          return prev.filter((m) => m.id !== tempId);
        }
        return prev.map((m) =>
          m.id === tempId
            ? {
                id: res.data.id,
                senderId: currentUserId,
                messageType: res.data.messageType,
                content: res.data.content,
                metadata: res.data.metadata,
                createdAt: res.data.createdAt,
              }
            : m
        );
      });
      markConversationAsRead(conversationId, Date.now());
    } catch {
      setMessagesList((prev) => prev.filter((m) => m.id !== tempId));
      setDraft((curr) => (curr.trim().length === 0 ? text : curr));
      setConnectionIssue(true);
      toast.error('Mất kết nối tạm thời. Vui lòng thử gửi lại.');
    } finally {
      const remainingLock = Math.max(0, sendLockUntilRef.current - Date.now());
      if (remainingLock > 0) {
        window.setTimeout(() => setIsSending(false), remainingLock);
      } else {
        setIsSending(false);
      }
    }
  };

  const handleSend = (e: React.FormEvent) => {
    e.preventDefault();
    void sendTextMessage(draft);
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
          'Đã chốt lịch hẹn. Bấm "Xem SĐT liên hệ" khi cần gọi đối phương.'
        );
      } else if (res.data.awaitingCounterpartyConfirmation) {
        toast.info(
          'Bạn đã xác nhận. Chờ đối phương xác nhận chéo để hoàn tất.'
        );
      } else {
        toast.success('Hai bên đã xác nhận hoàn tất trao đổi.');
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
  const compactPrice =
    listing.isGiveaway || listing.priceVnd <= 0
      ? '0đ • Tặng'
      : formatReferencePriceVnd(listing.priceVnd, false);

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

  const showQuickReplies =
    messagesList.length < 3 && draft.trim().length === 0;

  return (
    <>
      <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden bg-white md:rounded-xl md:border md:border-slate-200">
        {/* 1. Header phòng chat gọn 52px trên mobile (khi ẩn Header toàn trang) — không có nút ↻ thủ công */}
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
                  <span>Đặt lịch hẹn</span>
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

        {/* Thanh trạng thái kết nối — chỉ hiển thị khi thực sự mất mạng hoặc lỗi đồng bộ */}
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

        {/* 2. Sticky Interactive Appointment Banner */}
        {appointment &&
        (appointment.status === 'PENDING_ACCEPT' ||
          appointment.status === 'CONFIRMED_RESERVED') ? (
          <div
            className={cn(
              'shrink-0 border-b px-3.5 py-2.5 text-xs',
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
                    className="font-mono text-[11px] font-semibold text-slate-700 hover:underline"
                  >
                    #{appointment.appointmentCode}
                  </Link>
                </div>
                <p className="flex items-center gap-1 font-medium text-slate-900">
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
                    <RevealPhonePanel
                      appointmentId={appointment.id}
                      status={appointment.status}
                      hasCounterpartyPhone={appointment.hasCounterpartyPhone}
                      compact
                    />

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
                        className="border border-emerald-300 bg-white font-semibold"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        {counterpartyConfirmedOneTap
                          ? 'Xác nhận chéo để hoàn tất'
                          : 'Xác nhận đã pass (2 phía)'}
                      </Button>
                    )}
                  </>
                )}
              </div>
            </div>
          </div>
        ) : null}

        {/* 3. Virtualized Chat Stream */}
        <div
          ref={parentRef}
          className="min-h-0 flex-1 overflow-y-auto bg-[#F8F9FA] px-3.5 py-4"
        >
          {messagesList.length === 0 ? (
            <div className="mx-auto max-w-sm space-y-3 py-8 text-center">
              <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-[#ECFDF5] text-[#047857]">
                <ShieldCheck className="h-6 w-6" />
              </span>
              <p className="text-sm font-semibold text-slate-900">
                Bắt đầu trao đổi trực tiếp và an toàn
              </p>
              <p className="text-xs leading-relaxed text-slate-600">
                Chọn một câu gợi ý bên dưới hoặc hỏi thêm về tình trạng món đồ trước khi hẹn gặp tại
                điểm công cộng.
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
                            <span className="inline-flex items-center gap-1.5 font-semibold text-[#047857]">
                              <CalendarCheck className="h-4 w-4" />
                              Thẻ lịch hẹn xem đồ
                            </span>
                            {msg.metadata?.appointmentCode ? (
                              <span className="font-mono text-[11px] font-semibold text-slate-500">
                                #{msg.metadata.appointmentCode}
                              </span>
                            ) : null}
                          </div>

                          <p className="leading-relaxed text-slate-800">
                            {msg.content}
                          </p>

                          {msg.metadata?.meetupScheduledAtIso ||
                          msg.metadata?.landmarkName ? (
                            <div className="space-y-1 rounded-lg bg-slate-50 p-2.5 text-[11px] text-slate-600">
                              {msg.metadata.landmarkName ? (
                                <p className="flex items-center gap-1 font-semibold text-slate-900">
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

                          <p className="text-[10px] text-slate-500 tabular-nums">
                            {new Date(msg.createdAt).toLocaleTimeString(
                              'vi-VN',
                              {
                                hour: '2-digit',
                                minute: '2-digit',
                                timeZone: 'Asia/Ho_Chi_Minh',
                              }
                            )}
                          </p>
                        </div>
                      ) : (
                        <div
                          className={cn(
                            'max-w-[84%] rounded-2xl px-3.5 py-2.5 text-sm transition-opacity',
                            isMine
                              ? 'rounded-br-md bg-[#047857] text-white'
                              : 'rounded-bl-md border border-slate-200 bg-white text-slate-900',
                            msg.optimistic && 'opacity-70'
                          )}
                        >
                          <p className="whitespace-pre-wrap break-words leading-relaxed">
                            {msg.content}
                          </p>
                          <p
                            className={cn(
                              'mt-1 text-[10px] tabular-nums',
                              isMine ? 'text-emerald-100' : 'text-slate-500'
                            )}
                          >
                            {msg.optimistic
                              ? 'Đang gửi...'
                              : new Date(msg.createdAt).toLocaleTimeString(
                                  'vi-VN',
                                  {
                                    hour: '2-digit',
                                    minute: '2-digit',
                                    timeZone: 'Asia/Ho_Chi_Minh',
                                  }
                                )}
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

        {/* 4. Quick-Reply Chips (tự ẩn khi người dùng gõ) + Composer */}
        <div className="shrink-0 border-t border-slate-200 bg-white px-3 pt-2.5 pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))]">
          {showQuickReplies ? (
            <div className="no-scrollbar fade-edge-right mb-2 flex items-center gap-2 overflow-x-auto pb-1 pr-6">
              {QUICK_REPLIES.map((chip) => (
                <button
                  key={chip}
                  type="button"
                  disabled={isSending}
                  onClick={() => void sendTextMessage(chip)}
                  className="inline-flex min-h-8 shrink-0 items-center whitespace-nowrap rounded-full border border-emerald-200 bg-[#ECFDF5]/80 px-3 text-xs font-medium text-[#047857] transition-colors hover:bg-[#ECFDF5] cursor-pointer"
                >
                  {chip}
                </button>
              ))}
            </div>
          ) : null}

          {linkInspection === 'suspicious' ? (
            <div className="mb-2 flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-950">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-700" />
              <span>
                Link rút gọn hoặc tên miền lạ có thể bị chặn để tránh lừa đảo đặt cọc. Bạn có thể
                gửi link Google Maps hoặc Shopee/Tiki trực tiếp.
              </span>
            </div>
          ) : linkInspection === 'safe_ref' ? (
            <div className="mb-2 flex items-center gap-2 rounded-xl bg-[#ECFDF5] px-3 py-1.5 text-xs font-medium text-[#047857]">
              <Link2 className="h-3.5 w-3.5 shrink-0" />
              <span>Link Google Maps / Shopee / Tiki an toàn.</span>
            </div>
          ) : null}

          <form onSubmit={handleSend} className="flex items-center gap-2">
            <Input
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder="Nhập tin nhắn hỏi tình trạng đồ hoặc giờ hẹn..."
              maxLength={1000}
              className="rounded-full bg-slate-50 focus-visible:bg-white"
            />
            <Button
              type="submit"
              disabled={isSending || draft.trim().length === 0}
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
