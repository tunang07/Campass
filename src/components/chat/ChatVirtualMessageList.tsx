'use client';

import React, { useEffect, useRef } from 'react';
import Link from 'next/link';
import { useVirtualizer } from '@tanstack/react-virtual';
import {
  CalendarCheck,
  CheckCircle2,
  MapPin,
  Send,
  ShieldCheck,
} from 'lucide-react';
import { RevealPhonePanel } from '@/components/appointments/RevealPhonePanel';
import type {
  ChatActiveAppointmentDto,
  ChatMessageDto,
} from '@/components/chat/chat-types';
import { formatVnDateTime, formatVnTime } from '@/lib/datetime-vn';
import { isSafeClientDisplayMediaUrl } from '@/lib/media/safe-media-url';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';

export function ChatVirtualMessageList({
  messages,
  currentUserId,
  conversationId,
  appointment,
  isSending,
  isPending,
  draft,
  onStartDraftConversation,
  onAcceptAppointment,
}: {
  messages: ChatMessageDto[];
  currentUserId: string;
  conversationId: string | null;
  appointment: ChatActiveAppointmentDto | null;
  isSending: boolean;
  isPending: boolean;
  draft: string;
  onStartDraftConversation: (initialText?: string) => void;
  onAcceptAppointment: (appointmentId: string) => void;
}): React.JSX.Element {
  const parentRef = useRef<HTMLDivElement | null>(null);
  const isNearBottomRef = useRef(true);
  const lastConversationIdRef = useRef<string | null>(conversationId);

  const rowVirtualizer = useVirtualizer({
    count: messages.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => 92,
    overscan: 8,
  });

  const handleScroll = () => {
    const el = parentRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    isNearBottomRef.current = distanceFromBottom <= 140;
  };

  useEffect(() => {
    if (lastConversationIdRef.current !== conversationId) {
      lastConversationIdRef.current = conversationId;
      isNearBottomRef.current = true;
    }
    if (messages.length === 0) return;
    const latest = messages[messages.length - 1];
    const shouldScroll =
      isNearBottomRef.current || latest?.senderId === currentUserId;
    if (shouldScroll) {
      rowVirtualizer.scrollToIndex(messages.length - 1, { align: 'end' });
    }
  }, [messages, conversationId, currentUserId, rowVirtualizer]);

  return (
    <div
      ref={parentRef}
      onScroll={handleScroll}
      className="min-h-0 flex-1 overflow-y-auto bg-[#FAF9F6] px-3.5 py-4"
    >
      {messages.length === 0 ? (
        <div className="mx-auto max-w-sm space-y-3 py-8 text-center">
          <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-[#ECFDF5] text-[#047857]">
            <ShieldCheck className="h-6 w-6" />
          </span>
          <p className="text-sm font-semibold text-slate-900">
            Bắt đầu cuộc trò chuyện
          </p>
          <p className="text-xs text-slate-600">
            Nhắn hỏi về tình trạng món đồ hoặc đặt lịch hẹn xem trực tiếp.
          </p>
          {!conversationId ? (
            <div className="pt-1">
              <Button
                type="button"
                size="sm"
                disabled={isSending || isPending}
                onClick={() => onStartDraftConversation(draft)}
              >
                <Send className="h-3.5 w-3.5" />
                Bắt đầu trò chuyện
              </Button>
            </div>
          ) : null}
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
            const msg = messages[virtualRow.index]!;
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
                              {formatVnDateTime(
                                msg.metadata.meetupScheduledAtIso
                              )}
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
                            onClick={() => onAcceptAppointment(cardApptId)}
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
                        {formatVnTime(msg.createdAt)}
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
                      {(() => {
                        const safeAttachments = (
                          msg.metadata?.attachments ?? []
                        ).filter((att) => isSafeClientDisplayMediaUrl(att.url));
                        if (safeAttachments.length === 0) return null;
                        return (
                          <div
                            className={cn(
                              'mb-2 grid gap-1.5',
                              safeAttachments.length > 1
                                ? 'grid-cols-2'
                                : 'grid-cols-1'
                            )}
                          >
                            {safeAttachments.map((att) => (
                              <a
                                key={att.assetId}
                                href={att.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="block overflow-hidden rounded-xl border border-black/10 bg-slate-100"
                              >
                                <img
                                  src={att.url}
                                  alt="Ảnh hiện trạng món đồ"
                                  loading="lazy"
                                  className="max-h-52 w-full object-cover"
                                />
                              </a>
                            ))}
                          </div>
                        );
                      })()}
                      {msg.content &&
                      !(
                        msg.metadata?.attachments &&
                        msg.metadata.attachments.length > 0 &&
                        msg.content === '[Ảnh hiện trạng thực tế]'
                      ) ? (
                        <p className="whitespace-pre-wrap break-words leading-relaxed">
                          {msg.content}
                        </p>
                      ) : null}
                      <p
                        className={cn(
                          'mt-1 text-[10px] tabular-nums',
                          isMine ? 'text-emerald-100' : 'text-slate-500'
                        )}
                      >
                        {msg.optimistic
                          ? 'Đang gửi...'
                          : formatVnTime(msg.createdAt)}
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
  );
}
