'use client';

import React, { useMemo, useState } from 'react';
import { Loader2, Send, Sparkles } from 'lucide-react';
import {
  SellAcademicSection,
  type SellExamTag,
} from '@/components/listings/sell/SellAcademicSection';
import {
  SellLocationAndNotesSection,
  SellTitleAndCategoryFields,
} from '@/components/listings/sell/SellListingDetailsSection';
import { SellLivePreviewCard } from '@/components/listings/sell/SellLivePreviewCard';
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
import { ImageUploader } from '@/components/upload/ImageUploader';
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

  const [images, setImages] = useState<ListingImageItem[]>([]);
  const [turnstileResetKey, setTurnstileResetKey] = useState(0);
  const [title, setTitle] = useState('');
  const [categoryId, setCategoryId] = useState<number>(
    allowedCategories[0]?.id ?? 1
  );
  const [isGiveaway, setIsGiveaway] = useState(false);
  const [priceVnd, setPriceVnd] = useState<string>('50000');
  const [originalPriceVnd, setOriginalPriceVnd] = useState<string>('');
  const [autoAcceptFloorPriceVnd, setAutoAcceptFloorPriceVnd] =
    useState<string>('');
  const [condition, setCondition] = useState<SellConditionValue>('LIKE_NEW');
  const [hanoiDistrict, setHanoiDistrict] =
    useState<HanoiDistrict>(defaultDistrict);

  const districtLandmarks = useMemo(
    () => safeLandmarks.filter((lm) => lm.district === hanoiDistrict),
    [safeLandmarks, hanoiDistrict]
  );

  const [landmarkId, setLandmarkId] = useState<number | ''>(() => {
    if (
      defaultLandmarkId !== null &&
      safeLandmarks.some((lm) => lm.id === defaultLandmarkId)
    ) {
      return defaultLandmarkId;
    }
    return districtLandmarks[0]?.id ?? safeLandmarks[0]?.id ?? '';
  });
  const [meetupNote, setMeetupNote] = useState('');
  const [description, setDescription] = useState('');
  const [courseCode, setCourseCode] = useState('');
  const [universityCode, setUniversityCode] = useState<
    '' | HanoiUniversityCode
  >('');
  const [academicTerm, setAcademicTerm] = useState<'' | AcademicTerm>('');
  const [examTag, setExamTag] = useState<SellExamTag>('');
  const [bundleId, setBundleId] = useState<string>('');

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
          Pass đồ cũ hoặc tặng 0đ cho khóa dưới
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
                  onClick={() => void runPhotoAnalysis(firstCompressedBlob)}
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
              onChange={setImages}
              turnstileResetKey={turnstileResetKey}
              onTurnstileConsumed={() => setTurnstileResetKey((k) => k + 1)}
              onFirstCompressedBlob={setFirstCompressedBlob}
            />

            {aiStatusNote ? (
              <p className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600">
                {aiStatusNote}
              </p>
            ) : null}
          </section>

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
              priceVnd={priceVnd}
              originalPriceVnd={originalPriceVnd}
              autoAcceptFloorPriceVnd={autoAcceptFloorPriceVnd}
              condition={condition}
              selectedCategorySlug={selectedCategory?.slug}
              onToggleGiveaway={() => setIsGiveaway((prev) => !prev)}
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
              Đăng tin lên cộng đồng Hà Nội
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
