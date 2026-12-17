'use client';

import { useRef, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import {
  createListingAction,
  updateMyListingAction,
} from '@/actions/listing.actions';
import type { SellExamTag } from '@/components/listings/sell/SellAcademicSection';
import type { SellConditionValue } from '@/components/listings/sell/SellPricingAndOfferSection';
import type { AcademicTerm, ListingImageItem } from '@/db/schema';
import { MINOR_MAX_LISTING_PRICE_VND } from '@/lib/age-guard';
import {
  normalizeCourseCode,
  type HanoiUniversityCode,
} from '@/lib/constants/academics';
import type { HanoiDistrict } from '@/lib/constants/locations';

function createClientIdempotencyKey(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `idem-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
}

export function useSellListingSubmit({
  mode = 'create',
  editingListingId,
  isMinor,
  onResetTurnstile,
}: {
  mode?: 'create' | 'edit';
  editingListingId?: string;
  isMinor: boolean;
  onResetTurnstile: () => void;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const draftIdempotencyKeyRef = useRef<string>(createClientIdempotencyKey());

  const submitListing = (params: {
    title: string;
    description: string;
    categoryId: number;
    isGiveaway: boolean;
    isNegotiable?: boolean;
    listingLane?: 'COMMUNITY_PASS' | 'NEW_DORM_ESSENTIALS';
    flashDropStartsAtLocal?: string;
    priceVnd: string;
    originalPriceVnd: string;
    autoAcceptFloorPriceVnd: string;
    condition: SellConditionValue;
    hanoiDistrict: HanoiDistrict;
    landmarkId: number | '';
    fallbackLandmarkId?: number;
    meetupNote: string;
    universityCode: '' | HanoiUniversityCode;
    courseCode: string;
    academicTerm: '' | AcademicTerm;
    examTag: SellExamTag;
    images: ListingImageItem[];
    bundleId: string;
    moderationVerdict?: string;
    moderationReason?: string;
  }) => {
    if (isPending) return;
    const numericPrice = params.isGiveaway ? 0 : Number(params.priceVnd || '0');
    const resolvedLandmarkId =
      typeof params.landmarkId === 'number'
        ? params.landmarkId
        : (params.fallbackLandmarkId ?? 0);

    if (isMinor && numericPrice > MINOR_MAX_LISTING_PRICE_VND) {
      toast.error(
        'Thành viên 16–17 tuổi chỉ được đăng tin có giá tham khảo tối đa 3.000.000đ.'
      );
      return;
    }
    if (!resolvedLandmarkId) {
      toast.error('Vui lòng chọn điểm hẹn công cộng an toàn hợp lệ.');
      return;
    }
    if (params.moderationVerdict === 'HARD_BLOCK') {
      toast.error(
        params.moderationReason ??
          'Nội dung có mặt hàng thuộc danh mục cấm trên CamPass.'
      );
      return;
    }

    startTransition(async () => {
      const effectiveNegotiable = params.isGiveaway
        ? false
        : (params.isNegotiable ?? true);
      const flashDropStartsAtIso =
        params.isGiveaway &&
        params.flashDropStartsAtLocal &&
        params.flashDropStartsAtLocal.trim().length > 0
          ? new Date(params.flashDropStartsAtLocal).toISOString()
          : null;

      const commonPayload = {
        title: params.title,
        description: params.description,
        categoryId: params.categoryId,
        isGiveaway: params.isGiveaway,
        isNegotiable: effectiveNegotiable,
        listingLane: params.isGiveaway
          ? ('COMMUNITY_PASS' as const)
          : (params.listingLane ?? ('COMMUNITY_PASS' as const)),
        flashDropStartsAtIso,
        priceVnd: numericPrice,
        originalPriceVnd: params.originalPriceVnd
          ? Number(params.originalPriceVnd)
          : null,
        autoAcceptFloorPriceVnd:
          !params.isGiveaway &&
          effectiveNegotiable &&
          numericPrice >= 20_000 &&
          params.autoAcceptFloorPriceVnd.trim().length > 0
            ? Number(params.autoAcceptFloorPriceVnd)
            : null,
        condition: params.condition,
        hanoiDistrict: params.hanoiDistrict,
        landmarkId: resolvedLandmarkId,
        preferredMetroStationId: null,
        meetupNote: params.meetupNote,
        universityCode: params.universityCode,
        courseCode: normalizeCourseCode(params.courseCode) ?? '',
        academicTerm: params.academicTerm,
        universityShortName: params.universityCode,
        examTag: params.examTag,
        images: params.images,
        bundleId: params.bundleId || null,
      };

      const res =
        mode === 'edit' && editingListingId
          ? await updateMyListingAction({
              ...commonPayload,
              listingId: editingListingId,
            })
          : await createListingAction({
              ...commonPayload,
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
      if (res.data.status === 'PENDING_REVIEW') {
        toast.info(
          'Tin đăng đã được ghi nhận vào hàng đợi rà soát an toàn của Ban điều hành.'
        );
        router.push('/dashboard/listings');
      } else {
        toast.success(
          mode === 'edit'
            ? 'Đã lưu thay đổi tin đăng thành công'
            : 'Đã đăng tin lên bảng tin sinh viên Hà Nội'
        );
        router.push(`/items/${res.data.slug}`);
      }
      router.refresh();
    });
  };

  return { isPending, submitListing };
}
