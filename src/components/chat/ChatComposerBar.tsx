'use client';

import React, { useMemo } from 'react';
import { AlertTriangle, Link2, Send } from 'lucide-react';
import {
  QUICK_REPLIES,
  SAFE_REFERENCE_LINK_REGEX,
  SUSPICIOUS_LINK_PREVIEW_REGEX,
} from '@/components/chat/chat-types';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

export function ChatComposerBar({
  draft,
  onDraftChange,
  showQuickReplies,
  isSending,
  onSendMessage,
}: {
  draft: string;
  onDraftChange: (next: string) => void;
  showQuickReplies: boolean;
  isSending: boolean;
  onSendMessage: (text: string) => void;
}): React.JSX.Element {
  const linkInspection = useMemo(() => {
    if (SUSPICIOUS_LINK_PREVIEW_REGEX.test(draft)) {
      return 'suspicious' as const;
    }
    if (SAFE_REFERENCE_LINK_REGEX.test(draft)) {
      return 'safe_ref' as const;
    }
    return null;
  }, [draft]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSendMessage(draft);
  };

  return (
    <div className="shrink-0 border-t border-slate-200 bg-white px-3 pt-2.5 pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))]">
      {showQuickReplies ? (
        <div className="no-scrollbar fade-edge-right mb-2 flex items-center gap-2 overflow-x-auto pb-1 pr-6">
          {QUICK_REPLIES.map((chip) => (
            <button
              key={chip}
              type="button"
              disabled={isSending}
              onClick={() => onSendMessage(chip)}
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
            Link rút gọn hoặc tên miền lạ có thể bị chặn để tránh lừa đảo đặt cọc. Bạn có thể gửi
            link Google Maps hoặc Shopee/Tiki trực tiếp.
          </span>
        </div>
      ) : linkInspection === 'safe_ref' ? (
        <div className="mb-2 flex items-center gap-2 rounded-xl bg-[#ECFDF5] px-3 py-1.5 text-xs font-medium text-[#047857]">
          <Link2 className="h-3.5 w-3.5 shrink-0" />
          <span>Link Google Maps / Shopee / Tiki an toàn.</span>
        </div>
      ) : null}

      <form onSubmit={handleSubmit} className="flex items-center gap-2">
        <Input
          value={draft}
          onChange={(e) => onDraftChange(e.target.value)}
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
  );
}
