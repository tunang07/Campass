'use client';

import React, { useRef } from 'react';
import { Camera, Loader2, Sparkles } from 'lucide-react';
import { TurnstileWidget } from '@/components/security/TurnstileWidget';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

export function BundleAiRoomScanner({
  aiUserNote,
  onAiUserNoteChange,
  isScanningRoom,
  aiScanPreviewUrl,
  aiStatusNotice,
  turnstileResetKey,
  onTurnstileTokenChange,
  onScanPhotoFile,
}: {
  aiUserNote: string;
  onAiUserNoteChange: (val: string) => void;
  isScanningRoom: boolean;
  aiScanPreviewUrl: string | null;
  aiStatusNotice: { tone: 'info' | 'success'; text: string } | null;
  turnstileResetKey: number;
  onTurnstileTokenChange: (token: string) => void;
  onScanPhotoFile: (file: File | undefined) => void;
}): React.JSX.Element {
  const aiPhotoInputRef = useRef<HTMLInputElement | null>(null);

  return (
    <div className="space-y-3 rounded-2xl border border-emerald-200 bg-[#ECFDF5]/70 p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-1.5 text-sm font-bold text-[#065F46]">
            <Sparkles className="h-4 w-4 text-[#047857]" />
            AI Snap-to-Bundle — 1 ảnh góc phòng thành cả Combo
          </div>
          <p className="text-xs leading-relaxed text-slate-600">
            Tải 1 ảnh bàn học/góc trọ (khuyến nghị chụp ngang <strong>4:3</strong>, tự động nén WebP
            &amp; xóa GPS) để AI nhận diện 1–8 món đồ và tự gợi ý giá từ dữ liệu thực tế Hà Nội.
          </p>
        </div>

        <Button
          type="button"
          size="sm"
          disabled={isScanningRoom}
          onClick={() => aiPhotoInputRef.current?.click()}
        >
          {isScanningRoom ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              Đang quét ảnh...
            </>
          ) : (
            <>
              <Camera className="h-4 w-4" />
              Quét ảnh góc phòng bằng AI
            </>
          )}
        </Button>
      </div>

      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <Input
          value={aiUserNote}
          onChange={(e) => onAiUserNoteChange(e.target.value)}
          maxLength={240}
          placeholder="Ghi chú tùy chọn cho AI (VD: chỉ pass sách giải tích, quạt Senko và đèn bàn)..."
          className="bg-white text-xs"
        />
      </div>

      {aiScanPreviewUrl ? (
        <div className="flex items-center gap-3 rounded-xl border border-emerald-200/70 bg-white p-2.5">
          <img
            src={aiScanPreviewUrl}
            alt="Ảnh góc phòng đã tải lên"
            className="aspect-[4/3] h-14 shrink-0 rounded-lg object-cover"
          />
          <p className="text-xs text-slate-600">
            Ảnh đã được xóa EXIF GPS &amp; kiểm chứng trên máy chủ. Bạn có thể chỉnh sửa từng thẻ
            món bên dưới trước khi xuất bản.
          </p>
        </div>
      ) : null}

      {aiStatusNotice ? (
        <p
          className={cn(
            'rounded-xl border px-3 py-2 text-xs font-medium',
            aiStatusNotice.tone === 'success'
              ? 'border-emerald-300 bg-white text-[#065F46]'
              : 'border-amber-200 bg-amber-50 text-amber-900'
          )}
        >
          {aiStatusNotice.text}
        </p>
      ) : null}

      <TurnstileWidget
        onTokenChange={onTurnstileTokenChange}
        resetKey={turnstileResetKey}
      />

      <input
        ref={aiPhotoInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          onScanPhotoFile(file);
        }}
        className="hidden"
      />
    </div>
  );
}
