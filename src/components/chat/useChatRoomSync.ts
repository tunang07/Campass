'use client';

import { useCallback, useEffect, useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { transitionAppointmentAction } from '@/actions/appointment.actions';
import {
  sendChatMessageAction,
  startConversationForListingAction,
} from '@/actions/chat.actions';
import { respondPriceOfferAction } from '@/actions/listing.actions';
import type { ListingImageItem } from '@/db/schema';
import { markConversationAsRead } from '@/lib/chat-read-state';
import { formatReferencePriceVnd } from '@/lib/utils';
import {
  SEND_COOLDOWN_MS,
  createMessageIdempotencyKey,
  type ChatActiveAppointmentDto,
  type ChatActivePriceOfferDto,
  type ChatMessageDto,
} from '@/components/chat/chat-types';
import { useChatTransportSync } from '@/components/chat/useChatTransportSync';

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
 * Hook quản lý trạng thái và thao tác phòng chat (nhắn tin, trả giá, chuyển trạng thái lịch hẹn).
 * Việc reset khi đổi cuộc trò chuyện được xử lý tự nhiên qua React `key` trên `<RealtimeChatRoom />`;
 * tầng vận chuyển (Realtime + Adaptive Delta Polling) tách gọn sang `useChatTransportSync`.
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
  const [isPending, startTransition] = useTransition();
  const [confirmingNoShowApptId, setConfirmingNoShowApptId] = useState<
    string | null
  >(null);

  const sendLockUntilRef = useRef<number>(0);
  const sendingRef = useRef<boolean>(false);
  const cooldownTimerRef = useRef<number | null>(null);
  const isMountedRef = useRef<boolean>(true);
  const retryMessageIdemKeyByTextRef = useRef<Map<string, string>>(new Map());

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      if (cooldownTimerRef.current !== null) {
        window.clearTimeout(cooldownTimerRef.current);
        cooldownTimerRef.current = null;
      }
    };
  }, []);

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

  const {
    connectionIssue,
    setConnectionIssue,
    syncMissedMessages,
    markBurstActivity,
  } = useChatTransportSync({
    conversationId,
    currentUserId,
    messagesList,
    initialMessages,
    initialUnreadFromCounterparty,
    supabaseRealtimeEnabled,
    appendUniqueMessages,
    onAppointmentSync: setAppointment,
    onPriceOfferSync: setPriceOffer,
  });

  const releaseSendLock = useCallback(() => {
    const remainingLock = Math.max(0, sendLockUntilRef.current - Date.now());
    const finish = () => {
      sendingRef.current = false;
      if (isMountedRef.current) {
        setIsSending(false);
      }
    };
    if (remainingLock > 0) {
      if (cooldownTimerRef.current !== null) {
        window.clearTimeout(cooldownTimerRef.current);
      }
      cooldownTimerRef.current = window.setTimeout(() => {
        cooldownTimerRef.current = null;
        finish();
      }, remainingLock);
    } else {
      finish();
    }
  }, []);

  const handleStartDraftConversation = async (
    optionalInitialText?: string
  ): Promise<boolean> => {
    const now = Date.now();
    if (sendingRef.current || now < sendLockUntilRef.current) return false;
    sendingRef.current = true;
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
        return false;
      }
      setDraft('');
      router.replace(`/messages?c=${res.data.conversationId}`);
      router.refresh();
      return true;
    } catch {
      toast.error(
        'Không thể khởi tạo cuộc trò chuyện lúc này. Vui lòng thử lại.'
      );
      return false;
    } finally {
      releaseSendLock();
    }
  };

  const sendTextMessage = async (
    textToSend: string,
    attachments: ListingImageItem[] = []
  ): Promise<boolean> => {
    const text = textToSend.trim();
    const hasAttachments = attachments.length > 0;
    if (!text && !hasAttachments) return false;

    const now = Date.now();
    if (sendingRef.current || now < sendLockUntilRef.current) return false;

    if (!conversationId && !hasAttachments) {
      return handleStartDraftConversation(text);
    }

    sendingRef.current = true;
    sendLockUntilRef.current = now + SEND_COOLDOWN_MS;
    markBurstActivity(now);
    setIsSending(true);

    let targetConversationId = conversationId;
    if (!targetConversationId) {
      try {
        const started = await startConversationForListingAction({
          listingId,
          initialMessage:
            text || 'Mình gửi ảnh hỏi thêm thông tin món đồ nhé!',
        });
        if (!started.ok) {
          toast.error(started.message);
          releaseSendLock();
          return false;
        }
        targetConversationId = started.data.conversationId;
      } catch {
        toast.error('Không thể khởi tạo cuộc trò chuyện lúc này.');
        releaseSendLock();
        return false;
      }
    }

    const displayContent = text || '[Ảnh hiện trạng thực tế]';
    const optimisticAttachments = hasAttachments
      ? attachments.map((att) => ({
          assetId: att.assetId ?? att.fileId,
          url: att.url,
          storageKey: att.storageKey ?? att.fileId,
          width: att.width ?? null,
          height: att.height ?? null,
        }))
      : undefined;

    const tempId = `opt-${now}-${Math.random().toString(36).slice(2, 7)}`;
    const optimisticMsg: ChatMessageDto = {
      id: tempId,
      senderId: currentUserId,
      messageType: hasAttachments ? 'IMAGE' : 'TEXT',
      content: displayContent,
      metadata: optimisticAttachments
        ? { attachments: optimisticAttachments }
        : null,
      createdAt: new Date(now).toISOString(),
      optimistic: true,
    };

    setDraft('');
    setMessagesList((prev) => [...prev, optimisticMsg]);

    const cacheKey = hasAttachments
      ? `${text}::img:${attachments.map((a) => a.assetId ?? a.fileId).join(',')}`
      : text;
    const messageIdempotencyKey =
      retryMessageIdemKeyByTextRef.current.get(cacheKey) ??
      createMessageIdempotencyKey();
    retryMessageIdemKeyByTextRef.current.set(cacheKey, messageIdempotencyKey);

    try {
      const res = await sendChatMessageAction({
        conversationId: targetConversationId,
        content: text,
        messageType: hasAttachments ? 'IMAGE' : 'TEXT',
        attachments: hasAttachments
          ? attachments.map((att) => ({
              assetId: att.assetId,
              fileId: att.fileId,
              storageKey: att.storageKey,
              url: att.url,
              width: att.width,
              height: att.height,
            }))
          : undefined,
        idempotencyKey: messageIdempotencyKey,
      });

      if (!res.ok) {
        if (res.code !== 'CONFLICT') {
          retryMessageIdemKeyByTextRef.current.delete(cacheKey);
        }
        setMessagesList((prev) => prev.filter((m) => m.id !== tempId));
        if (text) {
          setDraft((curr) => (curr.trim().length === 0 ? text : curr));
        }
        toast.error(res.message);
        return false;
      }

      retryMessageIdemKeyByTextRef.current.delete(cacheKey);
      setConnectionIssue(false);
      if (!conversationId && targetConversationId) {
        router.replace(`/messages?c=${targetConversationId}`);
        router.refresh();
        return true;
      }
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
      markConversationAsRead(targetConversationId, Date.now());
      markBurstActivity();
      return true;
    } catch {
      setMessagesList((prev) => prev.filter((m) => m.id !== tempId));
      if (text) {
        setDraft((curr) => (curr.trim().length === 0 ? text : curr));
      }
      setConnectionIssue(true);
      toast.error('Mất kết nối tạm thời. Vui lòng thử gửi lại.');
      return false;
    } finally {
      releaseSendLock();
    }
  };

  const handleAppointmentTransition = (
    appointmentId: string,
    transition: 'ACCEPT_RESERVE' | 'COMPLETE_PASSED' | 'FLAG_NO_SHOW'
  ) => {
    startTransition(async () => {
      try {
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
      } catch {
        toast.error(
          'Mất kết nối tạm thời khi cập nhật lịch hẹn. Vui lòng thử lại.'
        );
      }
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
