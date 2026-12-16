'use client';

import { useRef, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import {
  createQuickBundleWithItemsAction,
  createRoomClearingBundleAction,
} from '@/actions/bundle.actions';
import type { DraftBundleItem } from '@/components/bundles/create/BundleDraftItemList';
import { MINOR_16_17_MAX_PRICE_VND } from '@/lib/age-guard';
import type { HanoiDistrict } from '@/lib/constants/hanoi';
import { parseVnDatetimeLocalInput } from '@/lib/datetime-vn';

function createClientIdempotencyKey(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `idem-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
}

export function useCreateBundleSubmit({
  isMinor,
  myActiveListings,
  safeLandmarks,
  onResetTurnstile,
}: {
  isMinor: boolean;
  myActiveListings: readonly { id: string; title: string; priceVnd: number }[];
  safeLandmarks: readonly { id: number }[];
  onResetTurnstile: () => void;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const draftIdempotencyKeyRef = useRef<string>(createClientIdempotencyKey());

  const submitBundle = (params: {
    mode: 'ai_quick' | 'existing';
    title: string;
    description: string;
    hanoiDistrict: HanoiDistrict;
    landmarkId: number | '';
    deadlineLocal: string;
    discountNote: string;
    selectedIds: string[];
    draftItems: DraftBundleItem[];
  }) => {
    if (isPending) return;

    const resolvedLandmarkId =
      typeof params.landmarkId === 'number'
        ? params.landmarkId
        : (safeLandmarks[0]?.id ?? 0);
    if (!resolvedLandmarkId) {
      toast.error('Vui lòng chọn điểm hẹn công cộng an toàn hợp lệ.');
      return;
    }

    const parsedDeadline = parseVnDatetimeLocalInput(params.deadlineLocal);
    if (!parsedDeadline) {
      toast.error('Hạn chót trả phòng không hợp lệ theo giờ Hà Nội.');
      return;
    }
    const moveOutDeadlineIso = parsedDeadline.toISOString();

    if (params.mode === 'existing') {
      if (isMinor) {
        const total = myActiveListings
          .filter((it) => params.selectedIds.includes(it.id))
          .reduce((sum, it) => sum + Math.max(0, it.priceVnd), 0);
        if (total > MINOR_16_17_MAX_PRICE_VND) {
          toast.error(
            'Tài khoản 16–17 tuổi chỉ được tạo Combo có tổng giá trị tham chiếu tối đa 3.000.000đ.'
          );
          return;
        }
      }
      startTransition(async () => {
        const res = await createRoomClearingBundleAction({
          title: params.title,
          description: params.description,
          hanoiDistrict: params.hanoiDistrict,
          landmarkId: resolvedLandmarkId,
          moveOutDeadlineIso,
          bundleDiscountNote: params.discountNote,
          listingIds: params.selectedIds,
          idempotencyKey: draftIdempotencyKeyRef.current,
        });
        if (!res.ok) {
          if (res.code !== 'CONFLICT') {
            draftIdempotencyKeyRef.current = createClientIdempotencyKey();
          }
          onResetTurnstile();
          toast.error(res.message);
          return;
        }
        draftIdempotencyKeyRef.current = createClientIdempotencyKey();
        toast.success('Đã tạo link combo dọn phòng thành công');
        router.push(`/bundles/${res.data.slug}`);
        router.refresh();
      });
      return;
    }

    const preparedItems = params.draftItems
      .filter((item) => item.title.trim().length > 0)
      .map((item) => ({
        title: item.title.trim(),
        priceVnd: item.isGiveaway
          ? 0
          : Math.max(0, Number(item.priceVnd || '0')),
        isGiveaway: item.isGiveaway,
        condition: item.condition,
        categorySlug: item.categorySlug,
        shortDescription: item.shortDescription.trim(),
      }));

    if (preparedItems.length < 2) {
      toast.error('Combo cần tối thiểu 2 món đồ có tên hợp lệ.');
      return;
    }
    if (isMinor) {
      const total = preparedItems.reduce(
        (sum, it) => sum + (it.isGiveaway ? 0 : it.priceVnd),
        0
      );
      if (total > MINOR_16_17_MAX_PRICE_VND) {
        toast.error(
          'Tài khoản 16–17 tuổi chỉ được tạo Combo có tổng giá trị tham chiếu tối đa 3.000.000đ.'
        );
        return;
      }
    }

    startTransition(async () => {
      const res = await createQuickBundleWithItemsAction({
        title: params.title,
        description: params.description,
        hanoiDistrict: params.hanoiDistrict,
        landmarkId: resolvedLandmarkId,
        moveOutDeadlineIso,
        bundleDiscountNote: params.discountNote,
        items: preparedItems,
        idempotencyKey: draftIdempotencyKeyRef.current,
      });
      if (!res.ok) {
        if (res.code !== 'CONFLICT') {
          draftIdempotencyKeyRef.current = createClientIdempotencyKey();
        }
        toast.error(res.message);
        return;
      }
      draftIdempotencyKeyRef.current = createClientIdempotencyKey();
      toast.success(
        `Đã tạo Combo gồm ${res.data.itemCount} món đồ thành công!`
      );
      router.push(`/bundles/${res.data.slug}`);
      router.refresh();
    });
  };

  return { isPending, submitBundle };
}
