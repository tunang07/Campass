'use client';

import { useState } from 'react';
import { toast } from 'sonner';
import { analyzeRoomPhotoForBundleAction } from '@/actions/bundle.actions';
import {
  createEmptyDraftItem,
  type DraftBundleItem,
} from '@/components/bundles/create/BundleDraftItemList';
import { uploadCompressedMediaBatch } from '@/components/upload/upload-media-batch';
import { MINOR_16_17_MAX_PRICE_VND } from '@/lib/age-guard';
import type { ValidCategorySlug } from '@/lib/constants/categories';
import {
  HANOI_DISTRICT_LABELS,
  type HanoiDistrict,
} from '@/lib/constants/hanoi';

export function useBundleRoomScan({
  isMinor,
  hanoiDistrict,
  allowedCategories,
  currentTitle,
  currentDescription,
  draftItemsLength,
  onSetModeAiQuick,
  onApplyDraftItems,
  onApplyDefaultMeta,
}: {
  isMinor: boolean;
  hanoiDistrict: HanoiDistrict;
  allowedCategories: readonly { slug: ValidCategorySlug }[];
  currentTitle: string;
  currentDescription: string;
  draftItemsLength: number;
  onSetModeAiQuick: () => void;
  onApplyDraftItems: (items: DraftBundleItem[]) => void;
  onApplyDefaultMeta: (next: { title?: string; description?: string }) => void;
}) {
  const [turnstileToken, setTurnstileToken] = useState<string>('');
  const [turnstileResetKey, setTurnstileResetKey] = useState(0);
  const [aiUserNote, setAiUserNote] = useState('');
  const [isScanningRoom, setIsScanningRoom] = useState(false);
  const [aiScanPreviewUrl, setAiScanPreviewUrl] = useState<string | null>(null);
  const [aiStatusNotice, setAiStatusNotice] = useState<{
    tone: 'info' | 'success';
    text: string;
  } | null>(null);

  const resetTurnstile = () => {
    setTurnstileToken('');
    setTurnstileResetKey((k) => k + 1);
  };

  const handleScanRoomPhoto = async (file: File | undefined) => {
    if (!file) return;
    onSetModeAiQuick();
    setIsScanningRoom(true);
    setAiStatusNotice(null);

    try {
      const uploadResult = await uploadCompressedMediaBatch([file], {
        initialTurnstileToken: turnstileToken,
        callbacks: {
          onFileError: (msg) => toast.error(msg),
          onTurnstileConsumed: () => resetTurnstile(),
        },
      });

      if (uploadResult.errorMessage) {
        toast.error(uploadResult.errorMessage);
        return;
      }

      const uploaded = uploadResult.uploadedItems[0];
      if (!uploaded?.assetId) {
        toast.error('Không thể tải ảnh góc phòng lên máy chủ.');
        return;
      }

      setAiScanPreviewUrl(uploaded.url);

      const scanRes = await analyzeRoomPhotoForBundleAction({
        assetId: uploaded.assetId,
        userNote: aiUserNote,
      });

      if (!scanRes.ok) {
        toast.error(scanRes.message);
        return;
      }

      if (scanRes.data.degraded) {
        const noticeText =
          scanRes.data.message ?? 'AI đang bận, bạn điền nhanh thủ công nhé';
        setAiStatusNotice({ tone: 'info', text: noticeText });
        toast.info(noticeText);
        if (draftItemsLength < 2) {
          onApplyDraftItems([createEmptyDraftItem(1), createEmptyDraftItem(2)]);
        }
        return;
      }

      if (scanRes.data.items.length === 0) {
        const emptyMsg =
          'Chưa tách được món đồ rõ ràng từ ảnh này — bạn có thể điền nhanh các thẻ bên dưới.';
        setAiStatusNotice({ tone: 'info', text: emptyMsg });
        toast.info(emptyMsg);
        return;
      }

      const mappedDrafts: DraftBundleItem[] = scanRes.data.items.map(
        (item, idx) => {
          const safeCatSlug = allowedCategories.some(
            (c) => c.slug === item.categorySlug
          )
            ? item.categorySlug
            : 'noi-that-phong-tro';
          const safeBalancedPrice = isMinor
            ? Math.min(item.priceBand.balancedVnd, MINOR_16_17_MAX_PRICE_VND)
            : item.priceBand.balancedVnd;
          return {
            localId: `ai-${Date.now()}-${idx}`,
            title: item.title,
            categorySlug: safeCatSlug,
            condition: item.condition,
            priceVnd: String(safeBalancedPrice),
            isGiveaway: false,
            shortDescription: item.shortDescription,
            confidence: item.confidence,
            initialBand: item.priceBand,
          };
        }
      );

      onApplyDraftItems(mappedDrafts);
      onApplyDefaultMeta({
        title: !currentTitle.trim()
          ? `Dọn góc phòng ${HANOI_DISTRICT_LABELS[hanoiDistrict]} — Pass nhanh ${mappedDrafts.length} món`
          : undefined,
        description: !currentDescription.trim()
          ? `Pass nhanh ${mappedDrafts.length} món dọn phòng/bàn học, hẹn xem trực tiếp tại điểm hẹn an toàn. Lấy nhiều món có bớt thêm!`
          : undefined,
      });

      setAiStatusNotice({
        tone: 'success',
        text: `AI đã bóc tách ${mappedDrafts.length} món kèm khung giá tham khảo — bạn kiểm tra, chỉnh nhanh rồi bấm Xuất bản Combo nhé!`,
      });
      toast.success(`Đã bóc tách ${mappedDrafts.length} món đồ từ ảnh góc phòng`);
    } catch {
      const fallbackMsg = 'AI đang bận, bạn điền nhanh thủ công nhé';
      setAiStatusNotice({ tone: 'info', text: fallbackMsg });
      toast.info(fallbackMsg);
    } finally {
      setIsScanningRoom(false);
    }
  };

  return {
    turnstileResetKey,
    setTurnstileToken,
    resetTurnstile,
    aiUserNote,
    setAiUserNote,
    isScanningRoom,
    aiScanPreviewUrl,
    aiStatusNotice,
    handleScanRoomPhoto,
  };
}
