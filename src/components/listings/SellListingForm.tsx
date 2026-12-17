'use client';

import React, { useMemo, useState } from 'react';
import { Send } from 'lucide-react';
import {
  SellAcademicSection,
  type SellExamTag,
} from '@/components/listings/sell/SellAcademicSection';
import {
  SellLocationAndNotesSection,
  SellTitleAndCategoryFields,
} from '@/components/listings/sell/SellListingDetailsSection';
import { SellLivePreviewCard } from '@/components/listings/sell/SellLivePreviewCard';
import { SellPhotoDraftSection } from '@/components/listings/sell/SellPhotoDraftSection';
import {
  SellPricingAndOfferSection,
  type SellConditionValue,
} from '@/components/listings/sell/SellPricingAndOfferSection';
import {
  buildSellPreviewListingDto,
  isLongAllCapsTitle,
  type SellListingFormProps,
} from '@/components/listings/sell/sell-preview-dto';
import { usePhotoAiDraft } from '@/components/listings/sell/usePhotoAiDraft';
import { useSellListingSubmit } from '@/components/listings/sell/useSellListingSubmit';
import type { AcademicTerm, ListingImageItem } from '@/db/schema';
import {
  filterCategoriesForAgeTier,
  filterLandmarksForAgeTier,
} from '@/lib/age-guard';
import type { HanoiUniversityCode } from '@/lib/constants/academics';
import type { HanoiDistrict } from '@/lib/constants/locations';
import { moderateListingContent } from '@/lib/moderation';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';

export function SellListingForm({
  mode = 'create',
  initialListing,
  sellerAgeTier,
  sellerIsEduVerified = false,
  defaultDistrict,
  defaultLandmarkId,
  categories,
  landmarks,
  bundles = [],
}: SellListingFormProps): React.JSX.Element {
  const isMinor = sellerAgeTier === 'MINOR_16_17';
  const allowedCategories = useMemo(
    () => filterCategoriesForAgeTier(categories, sellerAgeTier),
    [categories, sellerAgeTier]
  );
  const safeLandmarks = useMemo(
    () => filterLandmarksForAgeTier(landmarks, sellerAgeTier),
    [landmarks, sellerAgeTier]
  );

  const [images, setImages] = useState<ListingImageItem[]>(
    initialListing?.images ?? []
  );
  const [turnstileResetKey, setTurnstileResetKey] = useState(0);
  const [title, setTitle] = useState(initialListing?.title ?? '');
  const [categoryId, setCategoryId] = useState<number>(
    initialListing?.categoryId ?? allowedCategories[0]?.id ?? 1
  );
  const [isGiveaway, setIsGiveaway] = useState(
    initialListing?.isGiveaway ?? false
  );
  const [isNegotiable, setIsNegotiable] = useState(
    initialListing?.isNegotiable ?? true
  );
  const [listingLane, setListingLane] = useState<
    'COMMUNITY_PASS' | 'NEW_DORM_ESSENTIALS'
  >(initialListing?.listingLane ?? 'COMMUNITY_PASS');
  const [flashDropStartsAtLocal, setFlashDropStartsAtLocal] = useState(() =>
    initialListing?.flashDropStartsAtIso
      ? initialListing.flashDropStartsAtIso.slice(0, 16)
      : ''
  );
  const [priceVnd, setPriceVnd] = useState<string>(
    initialListing ? String(initialListing.priceVnd) : '50000'
  );
  const [originalPriceVnd, setOriginalPriceVnd] = useState<string>(
    initialListing?.originalPriceVnd ? String(initialListing.originalPriceVnd) : ''
  );
  const [autoAcceptFloorPriceVnd, setAutoAcceptFloorPriceVnd] = useState<string>(
    initialListing?.autoAcceptFloorPriceVnd
      ? String(initialListing.autoAcceptFloorPriceVnd)
      : ''
  );
  const [condition, setCondition] = useState<SellConditionValue>(
    initialListing?.condition ?? 'LIKE_NEW'
  );
  const [hanoiDistrict, setHanoiDistrict] = useState<HanoiDistrict>(
    initialListing?.hanoiDistrict ?? defaultDistrict
  );

  const districtLandmarks = useMemo(
    () => safeLandmarks.filter((lm) => lm.district === hanoiDistrict),
    [safeLandmarks, hanoiDistrict]
  );
  const [landmarkId, setLandmarkId] = useState<number | ''>(() => {
    if (
      initialListing?.landmarkId &&
      safeLandmarks.some((lm) => lm.id === initialListing.landmarkId)
    ) {
      return initialListing.landmarkId;
    }
    if (
      defaultLandmarkId !== null &&
      safeLandmarks.some((lm) => lm.id === defaultLandmarkId)
    ) {
      return defaultLandmarkId;
    }
    return districtLandmarks[0]?.id ?? safeLandmarks[0]?.id ?? '';
  });
  const [meetupNote, setMeetupNote] = useState(initialListing?.meetupNote ?? '');
  const [description, setDescription] = useState(initialListing?.description ?? '');
  const [courseCode, setCourseCode] = useState(initialListing?.courseCode ?? '');
  const [universityCode, setUniversityCode] = useState<'' | HanoiUniversityCode>(
    (initialListing?.universityCode as '' | HanoiUniversityCode) ?? ''
  );
  const [academicTerm, setAcademicTerm] = useState<'' | AcademicTerm>(
    initialListing?.academicTerm ?? ''
  );
  const [examTag, setExamTag] = useState<SellExamTag>(
    initialListing?.examTag ?? ''
  );
  const [bundleId, setBundleId] = useState<string>(initialListing?.bundleId ?? '');

  const {
    firstCompressedBlob,
    setFirstCompressedBlob,
    isAnalyzingPhoto,
    aiStatusNote,
    runPhotoAnalysis,
  } = usePhotoAiDraft({
    isMinor,
    allowedCategories,
    onApplySuggestion: (s) => {
      if (!title.trim() && s.title) setTitle(s.title);
      if (!description.trim() && s.description) setDescription(s.description);
      if (!courseCode.trim() && s.courseCode) setCourseCode(s.courseCode);
      if (s.categoryId) setCategoryId(s.categoryId);
      setCondition(s.condition);
      if (typeof s.suggestedPriceVnd === 'number') {
        if (s.suggestedPriceVnd === 0) setIsGiveaway(true);
        else setPriceVnd(String(s.suggestedPriceVnd));
      }
    },
  });

  const { isPending, submitListing } = useSellListingSubmit({
    mode,
    editingListingId: initialListing?.id,
    isMinor,
    onResetTurnstile: () => setTurnstileResetKey((k) => k + 1),
  });

  const selectedCategory = allowedCategories.find((c) => c.id === categoryId);
  const selectedLandmark =
    safeLandmarks.find((l) => l.id === landmarkId) ??
    districtLandmarks[0] ??
    safeLandmarks[0];
  const isAllCapsLongTitle = useMemo(() => isLongAllCapsTitle(title), [title]);
  const moderationPreview = useMemo(() => {
    if (title.trim().length < 3 && description.trim().length < 3) return null;
    const res = moderateListingContent({ title, description, meetupNote });
    return res.verdict === 'ALLOW' ? null : res;
  }, [title, description, meetupNote]);

  const previewListingDto = useMemo(
    () =>
      buildSellPreviewListingDto({
        bundleId,
        title,
        description,
        priceVnd,
        originalPriceVnd,
        isGiveaway,
        condition,
        hanoiDistrict,
        courseCode,
        universityCode,
        academicTerm,
        examTag,
        meetupNote,
        images,
        selectedCategory,
        selectedLandmark,
        sellerIsEduVerified,
      }),
    [
      bundleId,
      title,
      description,
      priceVnd,
      originalPriceVnd,
      isGiveaway,
      condition,
      hanoiDistrict,
      courseCode,
      universityCode,
      academicTerm,
      examTag,
      meetupNote,
      images,
      selectedCategory,
      selectedLandmark,
      sellerIsEduVerified,
    ]
  );

  return (
    <div className="space-y-6">
      <div className="space-y-1.5">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="default">Đăng tin nhanh • Gặp trực tiếp tại trường</Badge>
          {isMinor ? (
            <Badge variant="warning">Bảo vệ 16–17 tuổi • Tối đa 3.000.000đ</Badge>
          ) : null}
        </div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          {mode === 'edit'
            ? 'Chỉnh sửa tin đăng (Giữ nguyên lượt lưu & phòng chat)'
            : 'Pass đồ cũ hoặc tặng 0đ cho khóa dưới'}
        </h1>
        <p className="text-xs leading-relaxed text-slate-600">
          Mọi mức giá là <strong>giá tham khảo</strong> — hai bên hẹn gặp trực tiếp tại điểm hẹn an
          toàn.
        </p>
      </div>

      <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-[minmax(0,1fr)_300px]">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            submitListing({
              title,
              description,
              categoryId,
              isGiveaway,
              isNegotiable,
              listingLane,
              flashDropStartsAtLocal,
              priceVnd,
              originalPriceVnd,
              autoAcceptFloorPriceVnd,
              condition,
              hanoiDistrict,
              landmarkId,
              fallbackLandmarkId: selectedLandmark?.id,
              meetupNote,
              universityCode,
              courseCode,
              academicTerm,
              examTag,
              images,
              bundleId,
              moderationVerdict: moderationPreview?.verdict,
              moderationReason: moderationPreview?.reason,
            });
          }}
          className="min-w-0 space-y-5"
        >
          <SellPhotoDraftSection
            images={images}
            onImagesChange={setImages}
            turnstileResetKey={turnstileResetKey}
            onTurnstileConsumed={() => setTurnstileResetKey((k) => k + 1)}
            firstCompressedBlob={firstCompressedBlob}
            onFirstCompressedBlob={setFirstCompressedBlob}
            isAnalyzingPhoto={isAnalyzingPhoto}
            aiStatusNote={aiStatusNote}
            onRunPhotoAnalysis={(blob) => void runPhotoAnalysis(blob)}
          />

          <section className="surface-card space-y-5 rounded-xl p-4 sm:p-5">
            <div className="flex items-center gap-2">
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#047857] text-xs font-bold text-white">
                2
              </span>
              <h2 className="text-sm font-semibold text-slate-900">
                Thông tin món đồ và điểm hẹn an toàn
              </h2>
            </div>

            <SellTitleAndCategoryFields
              title={title}
              onTitleChange={setTitle}
              isAllCapsLongTitle={isAllCapsLongTitle}
              moderationPreview={moderationPreview}
              allowedCategories={allowedCategories}
              categoryId={categoryId}
              onCategoryChange={setCategoryId}
            />

            <SellPricingAndOfferSection
              isMinor={isMinor}
              isGiveaway={isGiveaway}
              isNegotiable={isNegotiable}
              listingLane={listingLane}
              flashDropStartsAtLocal={flashDropStartsAtLocal}
              priceVnd={priceVnd}
              originalPriceVnd={originalPriceVnd}
              autoAcceptFloorPriceVnd={autoAcceptFloorPriceVnd}
              condition={condition}
              selectedCategorySlug={selectedCategory?.slug}
              onToggleGiveaway={() => setIsGiveaway((prev) => !prev)}
              onToggleNegotiable={() => setIsNegotiable((prev) => !prev)}
              onListingLaneChange={setListingLane}
              onFlashDropStartsAtChange={setFlashDropStartsAtLocal}
              onPriceChange={setPriceVnd}
              onOriginalPriceChange={setOriginalPriceVnd}
              onAutoAcceptFloorChange={setAutoAcceptFloorPriceVnd}
              onConditionChange={setCondition}
            />

            {selectedCategory?.isAcademic ? (
              <SellAcademicSection
                universityCode={universityCode}
                courseCode={courseCode}
                academicTerm={academicTerm}
                examTag={examTag}
                onUniversityCodeChange={setUniversityCode}
                onCourseCodeChange={setCourseCode}
                onAcademicTermChange={setAcademicTerm}
                onExamTagChange={setExamTag}
              />
            ) : null}

            <SellLocationAndNotesSection
              landmarks={landmarks}
              districtLandmarks={districtLandmarks}
              sellerAgeTier={sellerAgeTier}
              hanoiDistrict={hanoiDistrict}
              landmarkId={landmarkId}
              bundles={bundles}
              bundleId={bundleId}
              description={description}
              meetupNote={meetupNote}
              onDistrictChange={setHanoiDistrict}
              onLandmarkChange={setLandmarkId}
              onBundleChange={setBundleId}
              onDescriptionChange={setDescription}
              onMeetupNoteChange={setMeetupNote}
            />

            <div className="lg:hidden">
              <SellLivePreviewCard previewListingDto={previewListingDto} />
            </div>

            <Button
              type="submit"
              size="lg"
              className="w-full"
              disabled={isPending || moderationPreview?.verdict === 'HARD_BLOCK'}
            >
              <Send className="h-4 w-4" />
              {mode === 'edit'
                ? 'Lưu cập nhật tin đăng'
                : 'Đăng tin lên cộng đồng Hà Nội'}
            </Button>
          </section>
        </form>

        <aside className="hidden lg:sticky lg:top-[calc(var(--header-height)+24px)] lg:block">
          <SellLivePreviewCard previewListingDto={previewListingDto} />
        </aside>
      </div>
    </div>
  );
}
