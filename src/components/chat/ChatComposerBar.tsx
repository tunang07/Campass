'use client';

import React, { useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import {
  AlertTriangle,
  ImagePlus,
  Link2,
  Loader2,
  Send,
  X,
} from 'lucide-react';
import { cleanupOrphanedDraftImagesAction } from '@/actions/media.actions';
import {
  QUICK_REPLIES,
  SAFE_REFERENCE_LINK_REGEX,
  SUSPICIOUS_LINK_PREVIEW_REGEX,
} from '@/components/chat/chat-types';
import { uploadCompressedMediaBatch } from '@/components/upload/upload-media-batch';
import type { ListingImageItem } from '@/db/schema';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

const MAX_CHAT_ATTACHMENTS = 3;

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
  onSendMessage: (text: string, attachments?: ListingImageItem[]) => void;
}): React.JSX.Element {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [stagedAttachments, setStagedAttachments] = useState<ListingImageItem[]>(
    []
  );
  const [isUploadingImage, setIsUploadingImage] = useState(false);

  const linkInspection = useMemo(() => {
    if (SUSPICIOUS_LINK_PREVIEW_REGEX.test(draft)) {
      return 'suspicious' as const;
    }
    if (SAFE_REFERENCE_LINK_REGEX.test(draft)) {
      return 'safe_ref' as const;
    }
    return null;
  }, [draft]);

  const handleSelectFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (files.length === 0) return;

    const remaining = MAX_CHAT_ATTACHMENTS - stagedAttachments.length;
    if (remaining <= 0) {
      toast.error(`Mỗi tin nhắn đính kèm tối đa ${MAX_CHAT_ATTACHMENTS} ảnh.`);
      return;
    }

    setIsUploadingImage(true);
    try {
      const res = await uploadCompressedMediaBatch(files.slice(0, remaining), {
        callbacks: {
          onFileError: (msg) => toast.error(msg),
        },
      });
      if (res.errorMessage) {
        toast.error(res.errorMessage);
      }
      if (res.uploadedItems.length > 0) {
        setStagedAttachments((prev) =>
          [...prev, ...res.uploadedItems].slice(0, MAX_CHAT_ATTACHMENTS)
        );
      }
    } catch (err) {
      toast.error(
        err instanceof Error
          ? err.message
          : 'Không thể nén & tải ảnh lên lúc này.'
      );
    } finally {
      setIsUploadingImage(false);
    }
  };

  const handleRemoveAttachment = (index: number) => {
    const target = stagedAttachments[index];
    setStagedAttachments((prev) => prev.filter((_, idx) => idx !== index));
    if (target) {
      const ref = target.assetId ?? target.storageKey ?? target.fileId;
      if (ref) {
        void cleanupOrphanedDraftImagesAction([ref]);
      }
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (draft.trim().length === 0 && stagedAttachments.length === 0) {
      return;
    }
    const attachmentsToSend = [...stagedAttachments];
    setStagedAttachments([]);
    onSendMessage(draft, attachmentsToSend);
  };

  return (
    <div className="shrink-0 border-t border-slate-200 bg-white px-3 pt-2.5 pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))]">
      {showQuickReplies && stagedAttachments.length === 0 ? (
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

      {stagedAttachments.length > 0 ? (
        <div className="mb-2 flex items-center gap-2 overflow-x-auto pb-1">
          {stagedAttachments.map((att, idx) => (
            <div
              key={att.assetId ?? att.fileId}
              className="relative h-16 w-16 shrink-0 overflow-hidden rounded-xl border border-emerald-200 bg-slate-100"
            >
              <img
                src={att.url}
                alt="Ảnh đính kèm đã tách EXIF"
                className="h-full w-full object-cover"
              />
              <button
                type="button"
                aria-label="Gỡ ảnh đính kèm"
                onClick={() => handleRemoveAttachment(idx)}
                className="absolute top-1 right-1 inline-flex h-5 w-5 items-center justify-center rounded-full bg-slate-900/75 text-white hover:bg-slate-900 cursor-pointer"
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          ))}
          <span className="text-[11px] font-medium text-emerald-700">
            WebP đã xóa GPS EXIF ({stagedAttachments.length}/{MAX_CHAT_ATTACHMENTS})
          </span>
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
        <input
          ref={fileInputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          multiple
          className="hidden"
          onChange={(e) => void handleSelectFiles(e)}
        />
        <Button
          type="button"
          variant="outline"
          size="sm"
          aria-label="Gửi ảnh thực tế món đồ"
          disabled={
            isSending ||
            isUploadingImage ||
            stagedAttachments.length >= MAX_CHAT_ATTACHMENTS
          }
          onClick={() => fileInputRef.current?.click()}
          className="h-9 w-9 shrink-0 rounded-full p-0"
        >
          {isUploadingImage ? (
            <Loader2 className="h-4 w-4 animate-spin text-[#047857]" />
          ) : (
            <ImagePlus className="h-4 w-4 text-slate-700" />
          )}
        </Button>

        <Input
          value={draft}
          onChange={(e) => onDraftChange(e.target.value)}
          placeholder="Nhập tin nhắn hoặc gửi ảnh thực tế món đồ..."
          maxLength={1000}
          className="rounded-full bg-slate-50 focus-visible:bg-white"
        />
        <Button
          type="submit"
          disabled={
            isSending ||
            isUploadingImage ||
            (draft.trim().length === 0 && stagedAttachments.length === 0)
          }
          className="shrink-0 rounded-full px-4"
        >
          <Send className="h-4 w-4" />
          <span className="hidden sm:inline">Gửi</span>
        </Button>
      </form>
    </div>
  );
}
