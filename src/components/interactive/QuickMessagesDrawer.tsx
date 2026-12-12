'use client';

import React, { useState, useTransition } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  ExternalLink,
  Loader2,
  LogIn,
  MessageSquare,
  Send,
} from 'lucide-react';
import { useCamPassStore } from '@/components/shared/CamPassInteractiveContext';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ResponsiveSheet } from '@/components/ui/responsive-sheet';
import { cn, formatReferencePriceVnd } from '@/lib/utils';

const QUICK_CHIPS = [
  'Món này còn không bạn?',
  'Chiều nay gặp ở cổng trường được không?',
  'Mình chốt lịch xem trực tiếp nhé!',
] as const;

export function QuickMessagesDrawer(): React.JSX.Element {
  const [isPending, startTransition] = useTransition();
  const {
    viewer,
    messagesDrawerOpen,
    setMessagesDrawerOpen,
    setLoginModalOpen,
    chatThreads,
    chatLoading,
    activeChatThreadId,
    setActiveChatThreadId,
    sendQuickChatMessage,
  } = useCamPassStore();

  const [draft, setDraft] = useState('');

  const activeThread =
    chatThreads.find((t) => t.id === activeChatThreadId) ??
    chatThreads[0] ??
    null;

  const handleSendText = (textToSend: string) => {
    const clean = textToSend.trim();
    if (!activeThread || !clean) return;
    startTransition(async () => {
      await sendQuickChatMessage(activeThread.id, clean);
      setDraft('');
    });
  };

  const handleSend = (e: React.FormEvent) => {
    e.preventDefault();
    handleSendText(draft);
  };

  return (
    <ResponsiveSheet
      open={messagesDrawerOpen}
      onOpenChange={setMessagesDrawerOpen}
      title={
        viewer
          ? `Tin nhắn cộng đồng (${chatThreads.length})`
          : 'Tin nhắn cộng đồng CamPass'
      }
      description="Trao đổi trực tiếp tình trạng đồ & chốt giờ gặp tại điểm hẹn an toàn."
      desktopClassName="max-w-2xl"
    >
      {!viewer ? (
        <div className="space-y-4 rounded-2xl border border-dashed border-slate-200 bg-[#F6F8FA] p-7 text-center">
          <MessageSquare className="mx-auto h-9 w-9 text-[#059669]" />
          <div className="space-y-1">
            <p className="text-sm font-bold text-slate-900">
              Đăng nhập để xem &amp; gửi tin nhắn Realtime
            </p>
            <p className="text-xs leading-relaxed text-slate-500">
              Mọi tin nhắn được bảo vệ chống link lừa đảo đặt cọc và lưu trữ đồng bộ trên tài khoản
              của bạn.
            </p>
          </div>
          <Button
            type="button"
            size="sm"
            onClick={() => {
              setMessagesDrawerOpen(false);
              setLoginModalOpen(true);
            }}
          >
            <LogIn className="h-4 w-4" />
            Đăng nhập ngay
          </Button>
        </div>
      ) : chatLoading && chatThreads.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-2 py-12 text-xs text-slate-500">
          <Loader2 className="h-6 w-6 animate-spin text-[#059669]" />
          <span>Đang đồng bộ hộp thư tin nhắn...</span>
        </div>
      ) : chatThreads.length === 0 ? (
        <div className="space-y-3 rounded-2xl border border-dashed border-slate-200 bg-[#F6F8FA] p-8 text-center">
          <MessageSquare className="mx-auto h-9 w-9 text-slate-300" />
          <p className="text-sm font-bold text-slate-900">
            Bạn chưa có cuộc trò chuyện nào
          </p>
          <p className="text-xs text-slate-500">
            Bấm vào bất kỳ món đồ pass hoặc Combo nào rồi chọn &ldquo;Nhắn tin hỏi thêm&rdquo; để
            trao đổi trực tiếp với người đăng.
          </p>
          <Button
            asChild
            size="sm"
            variant="outline"
            onClick={() => setMessagesDrawerOpen(false)}
          >
            <Link href="/messages">
              Mở trang Hộp thư Realtime đầy đủ
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </Button>
        </div>
      ) : (
        <div className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-12">
            {/* Danh sách hội thoại thật từ PostgreSQL */}
            <div className="max-h-72 space-y-1.5 overflow-y-auto sm:col-span-5">
              {chatThreads.map((t) => {
                const selected = activeThread?.id === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setActiveChatThreadId(t.id)}
                    className={cn(
                      'w-full rounded-xl border p-2.5 text-left transition-colors cursor-pointer',
                      selected
                        ? 'border-[#059669] bg-[#ECFDF5]/70'
                        : 'border-slate-200/80 bg-white hover:bg-slate-50'
                    )}
                  >
                    <p className="truncate text-xs font-bold text-slate-900">
                      {t.counterpartyName}
                    </p>
                    <p className="line-clamp-1 text-[11px] text-slate-600">
                      {t.listingTitle}
                    </p>
                    <p className="mt-0.5 text-[11px] font-bold text-[#059669] tabular-nums">
                      {formatReferencePriceVnd(t.priceVnd, t.isGiveaway)}
                    </p>
                  </button>
                );
              })}
            </div>

            {/* Khung tin nhắn thật */}
            {activeThread ? (
              <div className="flex flex-col rounded-2xl border border-slate-200/80 bg-[#F6F8FA] sm:col-span-7">
                <div className="flex items-center justify-between gap-2 border-b border-slate-200/80 bg-white px-3 py-2.5">
                  <div className="min-w-0">
                    <p className="truncate text-xs font-bold text-slate-900">
                      {activeThread.counterpartyName}
                    </p>
                    <p className="truncate text-[11px] text-slate-500">
                      {activeThread.listingTitle}
                    </p>
                  </div>
                  <Link
                    href={`/messages?c=${activeThread.id}`}
                    onClick={() => setMessagesDrawerOpen(false)}
                    className="inline-flex shrink-0 items-center gap-1 text-[11px] font-bold text-[#059669] hover:underline"
                  >
                    Mở rộng
                    <ExternalLink className="h-3 w-3" />
                  </Link>
                </div>

                <div className="max-h-56 flex-1 space-y-2 overflow-y-auto p-3">
                  {activeThread.messages.length === 0 ? (
                    <p className="py-6 text-center text-xs text-slate-500">
                      Hãy chọn câu hỏi nhanh bên dưới để bắt đầu trao đổi!
                    </p>
                  ) : (
                    activeThread.messages.map((m) => {
                      const isMine = m.senderId === activeThread.viewerId;
                      return (
                        <div
                          key={m.id}
                          className={`flex ${isMine ? 'justify-end' : 'justify-start'}`}
                        >
                          <div
                            className={cn(
                              'max-w-[85%] rounded-2xl px-3 py-2 text-xs leading-relaxed',
                              isMine
                                ? 'bg-[#059669] text-white'
                                : 'border border-slate-200 bg-white text-slate-800'
                            )}
                          >
                            <p className="whitespace-pre-wrap break-words">
                              {m.content}
                            </p>
                            <p
                              className={cn(
                                'mt-1 text-[10px] tabular-nums',
                                isMine ? 'text-emerald-100' : 'text-slate-400'
                              )}
                            >
                              {new Date(m.createdAtIso).toLocaleTimeString(
                                'vi-VN',
                                {
                                  hour: '2-digit',
                                  minute: '2-digit',
                                }
                              )}
                            </p>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>

                <div className="space-y-2 border-t border-slate-200/80 bg-white p-2.5">
                  <div className="no-scrollbar flex gap-1.5 overflow-x-auto">
                    {QUICK_CHIPS.map((c) => (
                      <button
                        key={c}
                        type="button"
                        disabled={isPending}
                        onClick={() => handleSendText(c)}
                        className="shrink-0 rounded-full border border-emerald-200 bg-[#ECFDF5]/80 px-2.5 py-1 text-[11px] font-semibold text-[#047857] hover:bg-[#ECFDF5] cursor-pointer"
                      >
                        {c}
                      </button>
                    ))}
                  </div>
                  <form onSubmit={handleSend} className="flex gap-1.5">
                    <Input
                      value={draft}
                      onChange={(e) => setDraft(e.target.value)}
                      placeholder="Nhập tin nhắn..."
                      className="min-h-10 rounded-full text-xs"
                    />
                    <Button
                      type="submit"
                      size="sm"
                      disabled={isPending || !draft.trim()}
                      className="rounded-full"
                    >
                      <Send className="h-3.5 w-3.5" />
                    </Button>
                  </form>
                </div>
              </div>
            ) : null}
          </div>
        </div>
      )}
    </ResponsiveSheet>
  );
}
