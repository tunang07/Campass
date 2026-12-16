'use client';

import { useState } from 'react';
import { toast } from 'sonner';
import type { CompressedPhotoCallbackPayload } from '@/components/upload/ImageUploader';
import { MINOR_MAX_LISTING_PRICE_VND } from '@/lib/age-guard';
import type { PhotoAnalysisSuggestion } from '@/lib/media/analyze-photo';

export function usePhotoAiDraft({
  isMinor,
  allowedCategories,
  onApplySuggestion,
}: {
  isMinor: boolean;
  allowedCategories: readonly { id: number; slug: string }[];
  onApplySuggestion: (suggestion: {
    title?: string;
    description?: string;
    courseCode?: string;
    categoryId?: number;
    condition: 'LIKE_NEW' | 'GOOD' | 'FAIR' | 'WELL_USED';
    suggestedPriceVnd?: number;
  }) => void;
}) {
  const [firstCompressedBlob, setFirstCompressedBlob] =
    useState<CompressedPhotoCallbackPayload | null>(null);
  const [isAnalyzingPhoto, setIsAnalyzingPhoto] = useState(false);
  const [aiStatusNote, setAiStatusNote] = useState<string | null>(null);

  const runPhotoAnalysis = async (payload: CompressedPhotoCallbackPayload) => {
    setIsAnalyzingPhoto(true);
    setAiStatusNote(null);
    try {
      const formData = new FormData();
      formData.append('image', payload.blob, 'listing.webp');

      const resp = await fetch('/api/listings/analyze-photo', {
        method: 'POST',
        body: formData,
      });

      const data = (await resp.json()) as
        | {
            ok: true;
            mode: 'ai_vision' | 'manual_fallback';
            aiAvailable: boolean;
            suggestion: PhotoAnalysisSuggestion | null;
            message?: string;
          }
        | { ok: false; message: string };

      if (!resp.ok || !data.ok) {
        const errMsg =
          'message' in data && typeof data.message === 'string'
            ? data.message
            : 'Bạn có thể chọn nhanh danh mục và mức giá ở bên dưới.';
        setAiStatusNote(errMsg);
        return;
      }

      if (data.mode === 'ai_vision' && data.suggestion) {
        const s = data.suggestion;
        const matchedCat = allowedCategories.find(
          (c) => c.slug === s.categorySlug
        );
        const safeSuggestedPrice =
          typeof s.suggestedPriceVnd === 'number' &&
          s.suggestedPriceVnd >= 0 &&
          (!isMinor || s.suggestedPriceVnd <= MINOR_MAX_LISTING_PRICE_VND)
            ? s.suggestedPriceVnd
            : undefined;

        onApplySuggestion({
          title: s.title,
          description: s.description,
          courseCode: s.courseCode ?? undefined,
          categoryId: matchedCat?.id,
          condition: s.condition,
          suggestedPriceVnd: safeSuggestedPrice,
        });

        setAiStatusNote(
          data.message ??
            'Đã điền gợi ý từ ảnh — bạn hãy kiểm tra lại trước khi đăng.'
        );
        toast.success('Đã điền gợi ý thông tin từ ảnh');
      } else {
        setAiStatusNote(
          data.message ??
            'Bạn hãy chọn nhanh danh mục và mức giá ở các ô bên dưới.'
        );
      }
    } catch {
      setAiStatusNote(
        'Bạn có thể nhập trực tiếp tiêu đề và chọn nhanh danh mục bên dưới.'
      );
    } finally {
      setIsAnalyzingPhoto(false);
    }
  };

  return {
    firstCompressedBlob,
    setFirstCompressedBlob,
    isAnalyzingPhoto,
    aiStatusNote,
    runPhotoAnalysis,
  };
}
