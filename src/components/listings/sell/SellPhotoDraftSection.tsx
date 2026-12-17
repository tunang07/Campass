'use client';

import React from 'react';
import { Loader2, Sparkles } from 'lucide-react';
import {
  ImageUploader,
  type CompressedPhotoCallbackPayload,
} from '@/components/upload/ImageUploader';
import type { ListingImageItem } from '@/db/schema';
import { Button } from '@/components/ui/button';

export function SellPhotoDraftSection({
  images,
  onImagesChange,
  turnstileResetKey,
  onTurnstileConsumed,
  firstCompressedBlob,
  onFirstCompressedBlob,
  isAnalyzingPhoto,
  aiStatusNote,
  onRunPhotoAnalysis,
}: {
  images: ListingImageItem[];
  onImagesChange: (next: ListingImageItem[]) => void;
  turnstileResetKey: number;
  onTurnstileConsumed: () => void;
  firstCompressedBlob: CompressedPhotoCallbackPayload | null;
  onFirstCompressedBlob: (payload: CompressedPhotoCallbackPayload | null) => void;
  isAnalyzingPhoto: boolean;
  aiStatusNote: string | null;
  onRunPhotoAnalysis: (payload: CompressedPhotoCallbackPayload) => void;
}): React.JSX.Element {
  return (
    <section className="surface-card space-y-3 rounded-xl p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#047857] text-xs font-bold text-white">
            1
          </span>
          <h2 className="text-sm font-semibold text-slate-900">
            Ảnh thực tế món đồ (tối đa 5 ảnh)
          </h2>
        </div>

        {firstCompressedBlob ? (
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={isAnalyzingPhoto}
            onClick={() => onRunPhotoAnalysis(firstCompressedBlob)}
          >
            {isAnalyzingPhoto ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Sparkles className="h-3.5 w-3.5 text-[#047857]" />
            )}
            Gợi ý thông tin từ ảnh
          </Button>
        ) : null}
      </div>

      <ImageUploader
        images={images}
        onChange={onImagesChange}
        turnstileResetKey={turnstileResetKey}
        onTurnstileConsumed={onTurnstileConsumed}
        onFirstCompressedBlob={onFirstCompressedBlob}
      />

      {aiStatusNote ? (
        <p className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600">
          {aiStatusNote}
        </p>
      ) : null}
    </section>
  );
}
