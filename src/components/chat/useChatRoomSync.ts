'use client';

import { useCallback, useEffect, useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { transitionAppointmentAction } from '@/actions/appointment.actions';
import {
  markConversationReadAction,
  sendChatMessageAction,
  startConversationForListingAction,
} from '@/actions/chat.actions';
import { respondPriceOfferAction } from '@/actions/listing.actions';
import { markConversationAsRead } from '@/lib/chat-read-state';
import { createSupabaseBrowserClient } from '@/lib/supabase/client';
import { formatReferencePriceVnd } from '@/lib/utils';
import {
  SEND_COOLDOWN_MS,
  createMessageIdempotencyKey,
  sanitizeRealtimeMetadata,
  type ChatActiveAppointmentDto,
  type ChatActivePriceOfferDto,
  type ChatMessageDto,
} from '@/components/chat/chat-types';

export interface UseChatRoomSyncParams {
  conversationId: string | null;
  currentUserId: string;
  listingId: string;
  initialMessages: ChatMessageDto[];
  initialUnreadFromCounterparty: number;
  initialAppointment: ChatActiveAppointmentDto | null;
  initialPriceOffer: ChatActivePriceOfferDto | null;
  supabaseRealtimeEnabled: boolean;
  initialDraft: string;
}

/**
 * Custom hook quản lý đồng bộ tin nhắn Chat Engine (Prompt 02, 04, 05):
 * - Adaptive Delta Polling (2s burst / 4s thường / 12s idle / pause khi tab hidden)
 * - Fallback Supabase Realtime khi được bật
 * - Optimistic UI + idempotencyKey chống trùng tin khi retry
 * - Debounced / deduped markConversationReadAction
 * - Xác nhận 2 lớp FLAG_NO_SHOW & phản hồi trả giá 1 chạm
 */
export function useChatRoomSync({
  conversationId,
  currentUserId,
  listingId,
  initialMessages,
  initialUnreadFromCounterparty,
  initialAppointment,
  initialPriceOffer,
  supabaseRealtimeEnabled,
  initialDraft,
}: UseChatRoomSyncParams) {
  const router = useRouter();
  const [messagesList, setMessagesList] =
    useState<ChatMessageDto[]>(initialMessages);
  const [appointment, setAppointment] =
    useState<ChatActiveAppointmentDto | null>(initialAppointment);
  const [priceOffer, setPriceOffer] =
    useState<ChatActivePriceOfferDto | null>(initialPriceOffer);
  const [respondingOfferDecision, setRespondingOfferDecision] = useState<
    'ACCEPT' | 'REJECT' | null
  >(null);
  const [draft, setDraft] = useState(initialDraft);
  const [isSending, setIsSending] = useState(false);
  const [connectionIssue, setConnectionIssue] = useState(false);
  const [isPending, startTransition] = useTransition();
  const [confirmingNoShowApptId, setConfirmingNoShowApptId] = useState<
    string | null
  >(null);

  const sendLockUntilRef = useRef<number>(0);
  const latestCursorRef = useRef<{ createdAt: string; id: string } | null>(null);
  const syncInFlightRef = useRef<boolean>(false);
  const lastBurstActivityAtRef = useRef<number>(0);
  const lastUserInteractionAtRef = useRef<number>(Date.now());
  const lastAckedReadMarkerRef = useRef<string | null>(null);
  const readAckInFlightRef = useRef<boolean>(false);
  const retryMessageIdemKeyByTextRef = useRef<Map<string, string>>(new Map());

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
    if (!conversationId || syncInFlightRef.current) return;
    syncInFlightRef.current = true;
    try {
      const cursor = latestCursorRef.current;
      const query = new URLSearchParams();
      if (cursor?.createdAt) query.set('afterCreatedAt', cursor.createdAt);
      if (cursor?.id) query.set('afterId', cursor.id);
      const qs = query.toString();
      const endpoint = `/api/chat/conversations/${encodeURIComponent(
        conversationId
      )}/messages${qs ? `?${qs}` : ''}`;

      const resp = await fetch(endpoint, {
        method: 'GET',
        cache: 'no-store',
        credentials: 'same-origin',
      });

      const payload = (await resp.json()) as
        | {
            ok: true;
            messages: ChatMessageDto[];
            activeAppointment: ChatActiveAppointmentDto | null;
            activePriceOffer?: ChatActivePriceOfferDto | null;
          }
        | { ok: false; code?: string; message?: string };

      if (resp.ok && payload.ok) {
        setConnectionIssue(false);
        if (payload.messages.length > 0) {
          lastBurstActivityAtRef.current = Date.now();
          appendUniqueMessages(payload.messages);
        }
        setAppointment(payload.activeAppointment ?? null);
        if ('activePriceOffer' in payload) {
          setPriceOffer(payload.activePriceOffer ?? null);
        }
      } else if (resp.status !== 429) {
        setConnectionIssue(true);
      }
    } catch {
      setConnectionIssue(true);
    } finally {
      syncInFlightRef.current = false;
    }
  }, [conversationId, appendUniqueMessages]);

  useEffect(() => {
    setMessagesList(initialMessages);
    setAppointment(initialAppointment);
    setPriceOffer(initialPriceOffer);
    setConnectionIssue(false);

    let latestInitialCounterpartyMsgId: string | null = null;
    for (let i = initialMessages.length - 1; i >= 0; i -= 1) {
      const msg = initialMessages[i];
      if (msg && !msg.optimistic && msg.senderId !== currentUserId) {
        latestInitialCounterpartyMsgId = msg.id;
        break;
      }
    }
    lastAckedReadMarkerRef.current =
      initialUnreadFromCounterparty > 0
        ? null
        : `${conversationId ?? 'draft'}:${latestInitialCounterpartyMsgId ?? '__none__'}`;
  }, [
    conversationId,
    currentUserId,
    initialMessages,
    initialAppointment,
    initialPriceOffer,
    initialUnreadFromCounterparty,
  ]);

  const acknowledgeUnreadIfVisible = useCallback(() => {
    if (!conversationId) return;
    const latest = messagesList[messagesList.length - 1];
    const latestMs = latest ? Date.parse(latest.createdAt) : Date.now();
    markConversationAsRead(
      conversationId,
      Math.max(Date.now(), Number.isNaN(latestMs) ? 0 : latestMs)
    );

    if (
      typeof document !== 'undefined' &&
      document.visibilityState !== 'visible'
    ) {
      return;
    }

    let latestIncomingId: string | null = null;
    for (let i = messagesList.length - 1; i >= 0; i -= 1) {
      const m = messagesList[i];
      if (m && !m.optimistic && m.senderId !== currentUserId) {
        latestIncomingId = m.id;
        break;
      }
    }

    const watermarkSuffix =
      latestIncomingId ??
      (initialUnreadFromCounterparty > 0 ? '__unread__' : '__none__');
    if (watermarkSuffix === '__none__') return;

    const marker = `${conversationId}:${watermarkSuffix}`;
    if (
      lastAckedReadMarkerRef.current === marker ||
      readAckInFlightRef.current
    ) {
      return;
    }

    lastAckedReadMarkerRef.current = marker;
    readAckInFlightRef.current = true;
    void markConversationReadAction({ conversationId }).finally(() => {
      readAckInFlightRef.current = false;
    });
  }, [
    conversationId,
    currentUserId,
    initialUnreadFromCounterparty,
    messagesList,
  ]);

  useEffect(() => {
    acknowledgeUnreadIfVisible();
  }, [acknowledgeUnreadIfVisible]);

  useEffect(() => {
    if (initialDraft) {
      setDraft(initialDraft);
    }
  }, [initialDraft]);

  useEffect(() => {
    if (!supabaseRealtimeEnabled || !conversationId) return;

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
            if (
              row.message_type === 'MEETUP_PROPOSAL' ||
              row.message_type === 'PRICE_OFFER'
            ) {
              void syncMissedMessages();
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
  }, [
    conversationId,
    supabaseRealtimeEnabled,
    appendUniqueMessages,
    syncMissedMessages,
    router,
  ]);

  useEffect(() => {
    if (!conversationId) return;

    let timerId: number | null = null;
    let disposed = false;

    const clearPollTimer = () => {
      if (timerId !== null) {
        window.clearTimeout(timerId);
        timerId = null;
      }
    };

    const getAdaptivePollIntervalMs = (): number => {
      const now = Date.now();
      if (now - lastBurstActivityAtRef.current <= 30_000) return 2_000;
      if (now - lastUserInteractionAtRef.current > 120_000) return 12_000;
      return 4_000;
    };

    const scheduleNextPoll = () => {
      clearPollTimer();
      if (
        disposed ||
        supabaseRealtimeEnabled ||
        document.visibilityState === 'hidden'
      ) {
        return;
      }
      timerId = window.setTimeout(async () => {
        if (!disposed && document.visibilityState === 'visible') {
          await syncMissedMessages();
        }
        scheduleNextPoll();
      }, getAdaptivePollIntervalMs());
    };

    const markUserActive = () => {
      const wasIdle = Date.now() - lastUserInteractionAtRef.current > 120_000;
      lastUserInteractionAtRef.current = Date.now();
      if (wasIdle && document.visibilityState === 'visible') {
        scheduleNextPoll();
      }
    };

    const handleVisibilityOrResume = () => {
      if (document.visibilityState === 'hidden') {
        clearPollTimer();
        return;
      }
      lastUserInteractionAtRef.current = Date.now();
      setConnectionIssue(false);
      acknowledgeUnreadIfVisible();
      void syncMissedMessages().finally(() => {
        scheduleNextPoll();
      });
    };

    const handleOffline = () => {
      setConnectionIssue(true);
      clearPollTimer();
    };

    document.addEventListener('visibilitychange', handleVisibilityOrResume);
    window.addEventListener('focus', handleVisibilityOrResume);
    window.addEventListener('online', handleVisibilityOrResume);
    window.addEventListener('offline', handleOffline);
    window.addEventListener('pointerdown', markUserActive, { passive: true });
    window.addEventListener('keydown', markUserActive, { passive: true });
    window.addEventListener('touchstart', markUserActive, { passive: true });

    scheduleNextPoll();

    return () => {
      disposed = true;
      clearPollTimer();
      document.removeEventListener('visibilitychange', handleVisibilityOrResume);
      window.removeEventListener('focus', handleVisibilityOrResume);
      window.removeEventListener('online', handleVisibilityOrResume);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('pointerdown', markUserActive);
      window.removeEventListener('keydown', markUserActive);
      window.removeEventListener('touchstart', markUserActive);
    };
  }, [
    conversationId,
    supabaseRealtimeEnabled,
    syncMissedMessages,
    acknowledgeUnreadIfVisible,
  ]);

  const handleStartDraftConversation = async (optionalInitialText?: string) => {
    const now = Date.now();
    if (isSending || now < sendLockUntilRef.current) return;
    sendLockUntilRef.current = now + SEND_COOLDOWN_MS;
    setIsSending(true);
    try {
      const cleanText = optionalInitialText?.trim() || undefined;
      const res = await startConversationForListingAction({
        listingId,
        initialMessage: cleanText,
      });
      if (!res.ok) {
        toast.error(res.message);
        return;
      }
      setDraft('');
      router.replace(`/messages?c=${res.data.conversationId}`);
      router.refresh();
    } catch {
      toast.error(
        'Không thể khởi tạo cuộc trò chuyện lúc này. Vui lòng thử lại.'
      );
    } finally {
      setIsSending(false);
    }
  };

  const sendTextMessage = async (textToSend: string) => {
    const text = textToSend.trim();
    if (!text) return;

    if (!conversationId) {
      await handleStartDraftConversation(text);
      return;
    }

    const now = Date.now();
    if (isSending || now < sendLockUntilRef.current) return;
    sendLockUntilRef.current = now + SEND_COOLDOWN_MS;
    lastBurstActivityAtRef.current = now;
    lastUserInteractionAtRef.current = now;
    setIsSending(true);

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

    const messageIdempotencyKey =
      retryMessageIdemKeyByTextRef.current.get(text) ??
      createMessageIdempotencyKey();
    retryMessageIdemKeyByTextRef.current.set(text, messageIdempotencyKey);

    try {
      const res = await sendChatMessageAction({
        conversationId,
        content: text,
        messageType: 'TEXT',
        idempotencyKey: messageIdempotencyKey,
      });

      if (!res.ok) {
        if (res.code !== 'CONFLICT') {
          retryMessageIdemKeyByTextRef.current.delete(text);
        }
        setMessagesList((prev) => prev.filter((m) => m.id !== tempId));
        setDraft((curr) => (curr.trim().length === 0 ? text : curr));
        toast.error(res.message);
        return;
      }

      retryMessageIdemKeyByTextRef.current.delete(text);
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
      lastBurstActivityAtRef.current = Date.now();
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

  const handleAppointmentTransition = (
    appointmentId: string,
    transition: 'ACCEPT_RESERVE' | 'COMPLETE_PASSED' | 'FLAG_NO_SHOW'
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
      } else if (transition === 'FLAG_NO_SHOW') {
        setConfirmingNoShowApptId(null);
        toast.success(
          'Đã ghi nhận đối phương bùng hẹn, xử lý cọc và mở khóa lại tin đăng.'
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

  const handleRespondPriceOffer = async (decision: 'ACCEPT' | 'REJECT') => {
    if (!priceOffer || respondingOfferDecision !== null) return;
    setRespondingOfferDecision(decision);
    try {
      const res = await respondPriceOfferAction({
        offerId: priceOffer.id,
        decision,
      });
      if (!res.ok) {
        toast.error(res.message);
        void syncMissedMessages();
        return;
      }
      if (decision === 'ACCEPT') {
        setPriceOffer((prev) =>
          prev ? { ...prev, status: 'ACCEPTED' } : prev
        );
        toast.success(
          `Đã chấp nhận mức trả giá ${formatReferencePriceVnd(priceOffer.offeredPriceVnd, false)}.`
        );
      } else {
        setPriceOffer(null);
        toast.info('Đã từ chối đề nghị trả giá.');
      }
      void syncMissedMessages();
      router.refresh();
    } catch {
      toast.error(
        'Không thể phản hồi đề nghị trả giá lúc này. Vui lòng thử lại.'
      );
    } finally {
      setRespondingOfferDecision(null);
    }
  };

  return {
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
  };
}
