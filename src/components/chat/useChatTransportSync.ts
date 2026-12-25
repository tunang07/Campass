'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { markConversationAsRead } from '@/lib/chat-read-state';
import { markConversationReadAction } from '@/actions/chat.actions';
import { createSupabaseBrowserClient } from '@/lib/supabase/client';
import {
  sanitizeRealtimeMetadata,
  type ChatActiveAppointmentDto,
  type ChatActivePriceOfferDto,
  type ChatMessageDto,
} from '@/components/chat/chat-types';

function computeLatestCursor(
  messages: ChatMessageDto[]
): { createdAt: string; id: string } | null {
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const m = messages[i];
    if (m && !m.optimistic) {
      return { createdAt: m.createdAt, id: m.id };
    }
  }
  return null;
}

function computeInitialReadMarker(params: {
  conversationId: string | null;
  currentUserId: string;
  initialMessages: ChatMessageDto[];
  initialUnreadFromCounterparty: number;
}): string | null {
  if (params.initialUnreadFromCounterparty > 0) {
    return null;
  }
  let latestIncomingId: string | null = null;
  for (let i = params.initialMessages.length - 1; i >= 0; i -= 1) {
    const msg = params.initialMessages[i];
    if (msg && !msg.optimistic && msg.senderId !== params.currentUserId) {
      latestIncomingId = msg.id;
      break;
    }
  }
  return `${params.conversationId ?? 'draft'}:${latestIncomingId ?? '__none__'}`;
}

export interface UseChatTransportSyncParams {
  conversationId: string | null;
  currentUserId: string;
  messagesList: ChatMessageDto[];
  initialMessages: ChatMessageDto[];
  initialUnreadFromCounterparty: number;
  supabaseRealtimeEnabled: boolean;
  appendUniqueMessages: (incoming: ChatMessageDto[]) => void;
  onAppointmentSync: (next: ChatActiveAppointmentDto | null) => void;
  onPriceOfferSync: (next: ChatActivePriceOfferDto | null) => void;
}

/**
 * Tầng vận chuyển & đồng bộ cho phòng chat (tách khỏi các action gửi tin/trả giá):
 * - Supabase Realtime (khi bật) + fallback tự động sang Adaptive Delta Polling
 * - Tự động xác nhận đã đọc khi tab đang hiển thị
 */
export function useChatTransportSync({
  conversationId,
  currentUserId,
  messagesList,
  initialMessages,
  initialUnreadFromCounterparty,
  supabaseRealtimeEnabled,
  appendUniqueMessages,
  onAppointmentSync,
  onPriceOfferSync,
}: UseChatTransportSyncParams) {
  const router = useRouter();
  const [connectionIssue, setConnectionIssue] = useState(false);

  const messagesRef = useRef<ChatMessageDto[]>(messagesList);
  const syncInFlightRef = useRef(false);
  const lastBurstActivityAtRef = useRef(0);
  const lastUserInteractionAtRef = useRef(0);
  const realtimeHealthyRef = useRef(supabaseRealtimeEnabled);
  const readAckInFlightRef = useRef(false);
  const lastAckedReadMarkerRef = useRef<string | null>(
    computeInitialReadMarker({
      conversationId,
      currentUserId,
      initialMessages,
      initialUnreadFromCounterparty,
    })
  );
  const triggerPollScheduleRef = useRef<() => void>(() => undefined);

  useEffect(() => {
    messagesRef.current = messagesList;
  }, [messagesList]);

  const markBurstActivity = useCallback((nowMs: number = Date.now()) => {
    lastBurstActivityAtRef.current = nowMs;
    lastUserInteractionAtRef.current = nowMs;
  }, []);

  const syncMissedMessages = useCallback(async () => {
    if (!conversationId || syncInFlightRef.current) return;
    syncInFlightRef.current = true;
    try {
      const cursor = computeLatestCursor(messagesRef.current);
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
        onAppointmentSync(payload.activeAppointment ?? null);
        if ('activePriceOffer' in payload) {
          onPriceOfferSync(payload.activePriceOffer ?? null);
        }
      } else if (resp.status !== 429) {
        setConnectionIssue(true);
      }
    } catch {
      setConnectionIssue(true);
    } finally {
      syncInFlightRef.current = false;
    }
  }, [
    conversationId,
    appendUniqueMessages,
    onAppointmentSync,
    onPriceOfferSync,
  ]);

  const acknowledgeUnreadIfVisible = useCallback(() => {
    if (!conversationId) return;
    const currentMessages = messagesRef.current;
    const latest = currentMessages[currentMessages.length - 1];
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
    for (let i = currentMessages.length - 1; i >= 0; i -= 1) {
      const m = currentMessages[i];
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
  }, [conversationId, currentUserId, initialUnreadFromCounterparty]);

  useEffect(() => {
    acknowledgeUnreadIfVisible();
  }, [acknowledgeUnreadIfVisible, messagesList.length]);

  useEffect(() => {
    realtimeHealthyRef.current = supabaseRealtimeEnabled;
    if (!supabaseRealtimeEnabled || !conversationId) {
      triggerPollScheduleRef.current();
      return;
    }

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
        if (
          status === 'CHANNEL_ERROR' ||
          status === 'TIMED_OUT' ||
          status === 'CLOSED'
        ) {
          realtimeHealthyRef.current = false;
          setConnectionIssue(true);
          triggerPollScheduleRef.current();
        } else if (status === 'SUBSCRIBED') {
          realtimeHealthyRef.current = true;
          setConnectionIssue(false);
          void syncMissedMessages();
          triggerPollScheduleRef.current();
        }
      });

    return () => {
      realtimeHealthyRef.current = false;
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

    lastUserInteractionAtRef.current = Date.now();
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
        realtimeHealthyRef.current ||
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

    triggerPollScheduleRef.current = scheduleNextPoll;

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
      triggerPollScheduleRef.current = () => undefined;
      clearPollTimer();
      document.removeEventListener('visibilitychange', handleVisibilityOrResume);
      window.removeEventListener('focus', handleVisibilityOrResume);
      window.removeEventListener('online', handleVisibilityOrResume);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('pointerdown', markUserActive);
      window.removeEventListener('keydown', markUserActive);
      window.removeEventListener('touchstart', markUserActive);
    };
  }, [conversationId, syncMissedMessages, acknowledgeUnreadIfVisible]);

  return {
    connectionIssue,
    setConnectionIssue,
    syncMissedMessages,
    markBurstActivity,
  };
}
