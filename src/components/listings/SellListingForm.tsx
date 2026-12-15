'use client';

import React, { useMemo, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import {
  AlertTriangle,
  Check,
  Gift,
  Info,
  Loader2,
  MapPin,
  Send,
  ShieldAlert,
  Sparkles,
} from 'lucide-react';
import { createListingAction } from '@/actions/listing.actions';
import {
  ImageUploader,
  type CompressedPhotoCallbackPayload,
} from '@/components/upload/ImageUploader';
import { ListingCard } from '@/components/listings/ListingCard';
import { PriceBandChips } from '@/components/listings/PriceBandChips';
import { CategorySquircleIcon } from '@/components/shared/CategoryIcon';
import type { AcademicTerm, ListingImageItem } from '@/db/schema';
import { MINOR_MAX_LISTING_PRICE_VND, type AgeTier } from '@/lib/age-guard';
import {
  ACADEMIC_TERM_OPTIONS,
  HANOI_UNIVERSITIES,
  normalizeCourseCode,
  type HanoiUniversityCode,
} from '@/lib/constants/academics';
import { getCategoryLabel } from '@/lib/constants/categories';
import {
  HANOI_DISTRICTS,
  HANOI_DISTRICT_LABELS,
  formatLandmarkCardShortName,
  formatLandmarkOptionLabel,
  type HanoiDistrict,
} from '@/lib/constants/locations';
import type { PhotoAnalysisSuggestion } from '@/lib/media/analyze-photo';
import { moderateListingContent } from '@/lib/moderation';
import { cn } from '@/lib/utils';
import type { ListingCardDto } from '@/services/search.service';
import { Button } from '@/components/ui/button';
import { Input, Label, Textarea } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';

const QUICK_PRICE_CHIPS = [
  { label: '20k', value: 20000 },
  { label: '50k', value: 50000 },
  { label: '100k', value: 100000 },
  { label: '150k', value: 150000 },
  { label: '250k', value: 250000 },
] as const;

const CONDITION_CHIPS: Array<{
  value: 'LIKE_NEW' | 'GOOD' | 'FAIR' | 'WELL_USED';
  label: string;
}> = [
  { value: 'LIKE_NEW', label: 'Như mới 95–99%' },
  { value: 'GOOD', label: 'Còn tốt' },
  { value: 'FAIR', label: 'Khá ổn' },
  { value: 'WELL_USED', label: 'Dùng nhiều' },
];

export function SellListingForm({
  sellerAgeTier,
  sellerIsEduVerified = false,
  defaultDistrict,
  defaultLandmarkId,
  categories,
  landmarks,
  bundles = [],
}: {
  sellerAgeTier: AgeTier;
  sellerIsEduVerified?: boolean;
  defaultDistrict: HanoiDistrict;
  defaultLandmarkId: number | null;
  categories: Array<{
    id: number;
    slug: string;
    name: string;
    iconName: string;
    isAcademic: boolean;
    requiresAdult18Plus: boolean;
  }>;
  landmarks: Array<{
    id: number;
    name: string;
    shortName: string;
    district: HanoiDistrict;
    landmarkType: string;
    isMinorSafeSpot: boolean;
  }>;
  bundles?: Array<{ id: string; title: string }>;
}): React.JSX.Element {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const isMinor = sellerAgeTier === 'MINOR_16_17';

  const allowedCategories = useMemo(
    () =>
      categories.filter((cat) => (isMinor ? !cat.requiresAdult18Plus : true)),
    [categories, isMinor]
  );

  const [images, setImages] = useState<ListingImageItem[]>([]);
  const [firstCompressedBlob, setFirstCompressedBlob] =
    useState<CompressedPhotoCallbackPayload | null>(null);
  const [isAnalyzingPhoto, setIsAnalyzingPhoto] = useState(false);
  const [aiStatusNote, setAiStatusNote] = useState<string | null>(null);

  const [title, setTitle] = useState('');
  const [categoryId, setCategoryId] = useState<number>(
    allowedCategories[0]?.id ?? 1
  );
  const [isGiveaway, setIsGiveaway] = useState(false);
  const [priceVnd, setPriceVnd] = useState<string>('50000');
  const [originalPriceVnd, setOriginalPriceVnd] = useState<string>('');
  const [autoAcceptFloorPriceVnd, setAutoAcceptFloorPriceVnd] =
    useState<string>('');
  const [condition, setCondition] = useState<
    'LIKE_NEW' | 'GOOD' | 'FAIR' | 'WELL_USED'
  >('LIKE_NEW');
  const [hanoiDistrict, setHanoiDistrict] =
    useState<HanoiDistrict>(defaultDistrict);

  const districtLandmarks = useMemo(
    () =>
      landmarks.filter(
        (lm) =>
          lm.district === hanoiDistrict &&
          (isMinor ? lm.isMinorSafeSpot : true)
      ),
    [landmarks, hanoiDistrict, isMinor]
  );

  const [landmarkId, setLandmarkId] = useState<number>(
    defaultLandmarkId ?? districtLandmarks[0]?.id ?? landmarks[0]?.id ?? 1
  );
  const [meetupNote, setMeetupNote] = useState('');
  const [description, setDescription] = useState('');
  const [courseCode, setCourseCode] = useState('');
  const [universityCode, setUniversityCode] = useState<
    '' | HanoiUniversityCode
  >('');
  const [academicTerm, setAcademicTerm] = useState<'' | AcademicTerm>('');
  const [examTag, setExamTag] = useState<
    '' | 'THPTQG' | 'HSA' | 'TSA' | 'IELTS' | 'TOEIC' | 'OTHER'
  >('');
  const [bundleId, setBundleId] = useState<string>('');

  const selectedCategory = allowedCategories.find((c) => c.id === categoryId);
  const selectedLandmark =
    landmarks.find((l) => l.id === landmarkId) ??
    districtLandmarks[0] ??
    landmarks[0];

  const isAllCapsLongTitle = useMemo(() => {
    const trimmed = title.trim();
    if (trimmed.length <= 20) return false;
    const lettersOnly = trimmed.replace(/[^A-Za-zÀ-ỹ]/g, '');
    return (
      lettersOnly.length > 10 &&
      lettersOnly === lettersOnly.toUpperCase() &&
      lettersOnly !== lettersOnly.toLowerCase()
    );
  }, [title]);

  const moderationPreview = useMemo(() => {
    if (title.trim().length < 3 && description.trim().length < 3) {
      return null;
    }
    const res = moderateListingContent({ title, description, meetupNote });
    return res.verdict === 'ALLOW' ? null : res;
  }, [title, description, meetupNote]);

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
        if (!title.trim()) setTitle(s.title);
        if (!description.trim() && s.description) setDescription(s.description);
        if (!courseCode.trim() && s.courseCode) setCourseCode(s.courseCode);
        const matchedCat = allowedCategories.find(
          (c) => c.slug === s.categorySlug
        );
        if (matchedCat) setCategoryId(matchedCat.id);
        setCondition(s.condition);
        if (
          typeof s.suggestedPriceVnd === 'number' &&
          s.suggestedPriceVnd >= 0 &&
          (!isMinor || s.suggestedPriceVnd <= MINOR_MAX_LISTING_PRICE_VND)
        ) {
          if (s.suggestedPriceVnd === 0) {
            setIsGiveaway(true);
          } else {
            setPriceVnd(String(s.suggestedPriceVnd));
          }
        }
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

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const numericPrice = isGiveaway ? 0 : Number(priceVnd || '0');

    if (isMinor && numericPrice > MINOR_MAX_LISTING_PRICE_VND) {
      toast.error(
        'Thành viên 16–17 tuổi chỉ được đăng tin có giá tham khảo tối đa 3.000.000đ.'
      );
      return;
    }

    if (moderationPreview?.verdict === 'HARD_BLOCK') {
      toast.error(
        moderationPreview.reason ??
          'Nội dung có mặt hàng thuộc danh mục cấm trên CamPass.'
      );
      return;
    }

    startTransition(async () => {
      const res = await createListingAction({
        title,
        description,
        categoryId,
        isGiveaway,
        isNegotiable: !isGiveaway,
        priceVnd: numericPrice,
        originalPriceVnd: originalPriceVnd ? Number(originalPriceVnd) : null,
        autoAcceptFloorPriceVnd:
          !isGiveaway &&
          numericPrice >= 20_000 &&
          autoAcceptFloorPriceVnd.trim().length > 0
            ? Number(autoAcceptFloorPriceVnd)
            : null,
        condition,
        hanoiDistrict,
        landmarkId,
        preferredMetroStationId: null,
        meetupNote,
        universityCode,
        courseCode: normalizeCourseCode(courseCode) ?? '',
        academicTerm,
        universityShortName: universityCode,
        examTag,
        images,
        bundleId: bundleId || null,
      });

      if (!res.ok) {
        toast.error(res.message);
        return;
      }

      if (res.data.status === 'PENDING_REVIEW') {
        toast.info(
          'Tin đăng đã được ghi nhận vào hàng đợi rà soát an toàn của Ban điều hành.'
        );
        router.push('/dashboard/listings');
      } else {
        toast.success('Đã đăng tin lên bảng tin sinh viên Hà Nội');
        router.push(`/items/${res.data.slug}`);
      }
      router.refresh();
    });
  };

  const previewNumericPrice = isGiveaway
    ? 0
    : Math.max(0, Number(priceVnd || '0'));
  const previewOrigPrice = originalPriceVnd ? Number(originalPriceVnd) : null;

  const previewListingDto = useMemo<ListingCardDto>(
    () => ({
      id: 'preview-listing',
      slug: 'preview',
      sellerId: 'preview-seller',
      bundleId: bundleId || null,
      title,
      description,
      priceVnd: previewNumericPrice,
      originalPriceVnd: previewOrigPrice,
      isGiveaway: isGiveaway || previewNumericPrice === 0,
      isNegotiable: !isGiveaway,
      condition,
      status: 'ACTIVE',
      hanoiDistrict,
      academicMeta:
        courseCode || universityCode || academicTerm || examTag
          ? {
              courseCode: normalizeCourseCode(courseCode) ?? undefined,
              universityCode: universityCode || undefined,
              universityShortName: universityCode || undefined,
              academicTerm: academicTerm || undefined,
              examTag: examTag || undefined,
            }
          : null,
      meetupNote: meetupNote || null,
      images,
      isBoosted: false,
      boostedUntil: null,
      createdAt: new Date(),
      postedRelativeLabel: 'Vừa đăng',
      categoryName: selectedCategory
        ? getCategoryLabel(selectedCategory.slug, selectedCategory.name)
        : 'Chưa chọn danh mục',
      categorySlug: selectedCategory?.slug ?? 'other',
      requiresAdult18Plus: selectedCategory?.requiresAdult18Plus ?? false,
      landmarkId: selectedLandmark?.id ?? 0,
      landmarkName: selectedLandmark?.name ?? HANOI_DISTRICT_LABELS[hanoiDistrict],
      landmarkShortName:
        selectedLandmark?.shortName ?? HANOI_DISTRICT_LABELS[hanoiDistrict],
      landmarkSafeHint: '',
      landmarkIsMinorSafe: selectedLandmark?.isMinorSafeSpot ?? true,
      sellerUsername: 'ban',
      sellerFullName: 'Bạn',
      sellerIsEduVerified,
      sellerTrustScore: 100,
    }),
    [
      bundleId,
      title,
      description,
      previewNumericPrice,
      previewOrigPrice,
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

  const livePreviewCard = (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-semibold text-slate-700">
          Xem trước thẻ tin (1:1)
        </p>
        <Badge variant="neutral" className="text-[10px]">
          Cập nhật trực tiếp
        </Badge>
      </div>

      {/* Tái sử dụng đúng component ListingCard của Trang chủ */}
      <div className="mx-auto w-full max-w-[280px]">
        <ListingCard item={previewListingDto} isPreview />
      </div>

      <div className="rounded-xl border border-slate-200 bg-white p-3.5 text-xs leading-relaxed text-slate-600">
        <p className="font-semibold text-slate-900">
          Lưu ý khi đăng tin
        </p>
        <ul className="mt-1.5 space-y-1 text-[11px]">
          <li>• Ảnh tự động nén nhẹ và xóa vị trí chụp trước khi đăng.</li>
          <li>• Tin tặng 0đ ưu tiên sinh viên .edu.vn trong 15 phút đầu.</li>
          <li>• Tin từ 150.000đ trở xuống (18+) cho phép xác nhận hoàn tất từ hai phía.</li>
        </ul>
      </div>
    </div>
  );

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="space-y-1.5">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="default">Đăng tin nhanh • Gặp trực tiếp tại trường</Badge>
          {isMinor ? (
            <Badge variant="warning">
              Bảo vệ 16–17 tuổi • Tối đa 3.000.000đ
            </Badge>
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
        <form onSubmit={handleSubmit} className="min-w-0 space-y-5">
          {/* Bước 1: Tải ảnh */}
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
              onFirstCompressedBlob={(payload) => {
                setFirstCompressedBlob(payload);
              }}
            />

            {aiStatusNote ? (
              <p className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600">
                {aiStatusNote}
              </p>
            ) : null}
          </section>

          {/* Bước 2: Thông tin món đồ */}
          <section className="surface-card space-y-5 rounded-xl p-4 sm:p-5">
            <div className="flex items-center gap-2">
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#047857] text-xs font-bold text-white">
                2
              </span>
              <h2 className="text-sm font-semibold text-slate-900">
                Thông tin món đồ và điểm hẹn an toàn
              </h2>
            </div>

            {/* Tiêu đề */}
            <div className="space-y-1.5">
              <Label htmlFor="sell-title">Tiêu đề tin đăng</Label>
              <Input
                id="sell-title"
                required
                minLength={6}
                maxLength={120}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="VD: Giáo trình Giải tích 1 MI1111 Bách Khoa mới 95% hoặc Quạt lửng Senko"
              />
              {isAllCapsLongTitle ? (
                <p className="flex items-start gap-1.5 text-xs text-amber-700">
                  <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span>
                    Tiêu đề đang viết hoa toàn bộ. Viết chữ thường tự nhiên sẽ giúp người xem dễ đọc
                    hơn.
                  </span>
                </p>
              ) : null}
            </div>

            {/* Cảnh báo kiểm duyệt chỉ hiển thị inline khi có vi phạm thực sự */}
            {moderationPreview ? (
              <div
                role="alert"
                className={cn(
                  'flex items-start gap-2.5 rounded-xl border p-3.5 text-xs',
                  moderationPreview.verdict === 'HARD_BLOCK'
                    ? 'border-red-200 bg-red-50 text-red-900'
                    : 'border-amber-200 bg-amber-50 text-amber-950'
                )}
              >
                {moderationPreview.verdict === 'HARD_BLOCK' ? (
                  <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-[#DC2626]" />
                ) : (
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                )}
                <div className="space-y-0.5">
                  <p className="font-semibold">
                    {moderationPreview.verdict === 'HARD_BLOCK'
                      ? 'Không thể đăng mặt hàng này trên CamPass'
                      : 'Tin đăng cần Ban điều hành kiểm tra nhanh trước khi hiển thị'}
                  </p>
                  <p className="leading-relaxed">{moderationPreview.reason}</p>
                </div>
              </div>
            ) : null}

            {/* Lưới chọn danh mục cân đối 2 cột (5x2 cho 18+, 4x2 cho 16–17) — không có ô mồ côi */}
            <div className="space-y-2">
              <Label>Chọn danh mục</Label>
              <div className="grid grid-cols-2 gap-2.5">
                {allowedCategories.map((cat) => {
                  const selected = categoryId === cat.id;
                  const shortLabel = getCategoryLabel(cat.slug, cat.name);
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => setCategoryId(cat.id)}
                      className={cn(
                        'flex min-h-13 items-center gap-2.5 rounded-xl border p-2.5 text-left transition-all cursor-pointer',
                        selected
                          ? 'border-[#047857] bg-[#ECFDF5] ring-2 ring-[#047857]/15'
                          : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50'
                      )}
                    >
                      <CategorySquircleIcon
                        slug={cat.slug}
                        iconName={cat.iconName}
                        size="sm"
                      />
                      <span className="line-clamp-2 text-xs font-semibold leading-tight text-slate-800">
                        {shortLabel}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Toggle Tặng miễn phí 0đ */}
            <button
              type="button"
              role="switch"
              aria-checked={isGiveaway}
              onClick={() => setIsGiveaway((prev) => !prev)}
              className={cn(
                'flex w-full items-center justify-between gap-3 rounded-xl border p-4 text-left transition-all cursor-pointer',
                isGiveaway
                  ? 'border-emerald-400 bg-[#ECFDF5]'
                  : 'border-slate-200 bg-slate-50 hover:border-emerald-300'
              )}
            >
              <div className="flex items-center gap-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#ECFDF5] text-[#047857]">
                  <Gift className="h-5 w-5" />
                </span>
                <div>
                  <p className="text-sm font-semibold text-slate-900">
                    Tặng miễn phí 0đ cho khóa dưới
                  </p>
                  <p className="text-xs text-slate-600">
                    Đặt giá 0đ và ưu tiên sinh viên .edu.vn trong 15 phút đầu
                  </p>
                </div>
              </div>
              <span
                className={cn(
                  'relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors',
                  isGiveaway ? 'bg-[#047857]' : 'bg-slate-300'
                )}
              >
                <span
                  className={cn(
                    'inline-block h-5 w-5 transform rounded-full bg-white transition-transform',
                    isGiveaway ? 'translate-x-6' : 'translate-x-1'
                  )}
                />
              </span>
            </button>

            {/* Giá tham khảo + Chip gợi ý nhanh */}
            {!isGiveaway ? (
              <div className="space-y-3">
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="sell-price">
                      Giá tham khảo (VNĐ){' '}
                      {isMinor ? '(tối đa 3.000.000đ)' : ''}
                    </Label>
                    <Input
                      id="sell-price"
                      type="number"
                      min={0}
                      max={isMinor ? MINOR_MAX_LISTING_PRICE_VND : 50000000}
                      step={1000}
                      required
                      value={priceVnd}
                      onChange={(e) => setPriceVnd(e.target.value)}
                      className="font-bold tabular-nums"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="sell-orig-price">
                      Giá mua mới ban đầu (tùy chọn)
                    </Label>
                    <Input
                      id="sell-orig-price"
                      type="number"
                      min={0}
                      step={1000}
                      value={originalPriceVnd}
                      onChange={(e) => setOriginalPriceVnd(e.target.value)}
                      placeholder="VD: 150000"
                      className="tabular-nums"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-xs font-medium text-slate-600">
                    Chọn nhanh:
                  </span>
                  {QUICK_PRICE_CHIPS.map((chip) => {
                    const active = Number(priceVnd) === chip.value;
                    return (
                      <button
                        key={chip.value}
                        type="button"
                        onClick={() => setPriceVnd(String(chip.value))}
                        className={cn(
                          'min-h-9 rounded-full border px-3 text-xs font-semibold transition-colors tabular-nums cursor-pointer',
                          active
                            ? 'border-[#047857] bg-[#ECFDF5] text-[#047857]'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                        )}
                      >
                        {chip.label}
                      </button>
                    );
                  })}
                </div>

                <PriceBandChips
                  categorySlug={selectedCategory?.slug}
                  condition={condition}
                  selectedPriceVnd={Number(priceVnd || '0')}
                  maxPriceVnd={isMinor ? MINOR_MAX_LISTING_PRICE_VND : undefined}
                  onSelectPrice={(val) => setPriceVnd(String(val))}
                />

                {Number(priceVnd || '0') >= 20_000 ? (
                  <div className="space-y-1.5 rounded-xl border border-slate-200 bg-slate-50/70 p-3">
                    <Label htmlFor="sell-secret-floor" className="text-xs">
                      Giá sàn tự chốt bí mật (tùy chọn — ẩn hoàn toàn với người mua)
                    </Label>
                    <Input
                      id="sell-secret-floor"
                      type="number"
                      min={Math.ceil(Number(priceVnd || '0') * 0.5)}
                      max={Math.max(0, Number(priceVnd || '0') - 1000)}
                      step={5000}
                      value={autoAcceptFloorPriceVnd}
                      onChange={(e) => setAutoAcceptFloorPriceVnd(e.target.value)}
                      placeholder={`VD: ${Math.max(
                        Math.ceil(Number(priceVnd || '0') * 0.5),
                        Math.round((Number(priceVnd || '0') * 0.9) / 5000) * 5000
                      )}`}
                      className="bg-white tabular-nums"
                    />
                    <p className="text-[11px] text-slate-500">
                      Khi người mua bấm trả giá 1 chạm (-5% / -10% / -15%) đạt từ mức này trở lên,
                      hệ thống tự chốt hẹn ngay (50% đến &lt; 100% giá niêm yết).
                    </p>
                  </div>
                ) : null}
              </div>
            ) : null}

            {/* Tình trạng món đồ */}
            <div className="space-y-2">
              <Label>Tình trạng thực tế</Label>
              <div className="flex flex-wrap gap-2">
                {CONDITION_CHIPS.map((opt) => {
                  const active = condition === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setCondition(opt.value)}
                      className={cn(
                        'inline-flex min-h-10 items-center gap-1.5 rounded-full border px-3.5 text-xs font-semibold transition-colors cursor-pointer',
                        active
                          ? 'border-[#047857] bg-[#ECFDF5] text-[#047857]'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      )}
                    >
                      {active ? <Check className="h-3.5 w-3.5" /> : null}
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Thông tin học thuật cho Đổi Giáo Trình theo mã môn & kỳ học */}
            {selectedCategory?.isAcademic ? (
              <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
                <div className="flex flex-wrap items-center justify-between gap-1">
                  <p className="text-xs font-semibold text-slate-900">
                    Ngữ cảnh học thuật (tùy chọn — giúp khóa dưới gom sách theo mã môn)
                  </p>
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1">
                    <Label htmlFor="sell-uni" className="text-xs">
                      Trường Đại học
                    </Label>
                    <select
                      id="sell-uni"
                      value={universityCode}
                      onChange={(e) =>
                        setUniversityCode(
                          e.target.value as '' | HanoiUniversityCode
                        )
                      }
                      className="flex min-h-11 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900"
                    >
                      <option value="">Chọn trường ĐH (tùy chọn)</option>
                      {HANOI_UNIVERSITIES.map((uni) => (
                        <option key={uni.code} value={uni.code}>
                          {uni.shortName}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="sell-course" className="text-xs">
                      Mã môn học (tự chuẩn hóa in hoa)
                    </Label>
                    <Input
                      id="sell-course"
                      maxLength={32}
                      value={courseCode}
                      onChange={(e) => setCourseCode(e.target.value.toUpperCase())}
                      onBlur={(e) =>
                        setCourseCode(normalizeCourseCode(e.target.value) ?? '')
                      }
                      placeholder="VD: MI1111, PRF192, INT2204"
                      className="bg-white font-mono uppercase"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="sell-term" className="text-xs">
                      Kỳ học
                    </Label>
                    <select
                      id="sell-term"
                      value={academicTerm}
                      onChange={(e) =>
                        setAcademicTerm(e.target.value as '' | AcademicTerm)
                      }
                      className="flex min-h-11 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900"
                    >
                      <option value="">Không chọn</option>
                      {ACADEMIC_TERM_OPTIONS.map((term) => (
                        <option key={term.value} value={term.value}>
                          {term.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="sell-exam" className="text-xs">
                      Kỳ thi liên quan
                    </Label>
                    <select
                      id="sell-exam"
                      value={examTag}
                      onChange={(e) =>
                        setExamTag(
                          e.target.value as
                            | ''
                            | 'THPTQG'
                            | 'HSA'
                            | 'TSA'
                            | 'IELTS'
                            | 'TOEIC'
                            | 'OTHER'
                        )
                      }
                      className="flex min-h-11 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900"
                    >
                      <option value="">Không chọn</option>
                      <option value="THPTQG">Kỳ thi THPTQG</option>
                      <option value="HSA">Đánh giá năng lực HSA</option>
                      <option value="TSA">Đánh giá tư duy TSA</option>
                      <option value="IELTS">Luyện thi IELTS</option>
                      <option value="TOEIC">Luyện thi TOEIC</option>
                    </select>
                  </div>
                </div>
              </div>
            ) : null}

            {/* Khu vực & Điểm hẹn ưu tiên */}
            <div className="space-y-3">
              <div className="grid gap-4 sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
                <div className="min-w-0 space-y-1.5">
                  <Label htmlFor="sell-district">Khu vực Hà Nội</Label>
                  <select
                    id="sell-district"
                    value={hanoiDistrict}
                    onChange={(e) => {
                      const nextDist = e.target.value as HanoiDistrict;
                      setHanoiDistrict(nextDist);
                      const firstLm = landmarks.find(
                        (l) => l.district === nextDist
                      );
                      if (firstLm) setLandmarkId(firstLm.id);
                    }}
                    className="flex min-h-11 w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-900"
                  >
                    {HANOI_DISTRICTS.map((dist) => (
                      <option key={dist} value={dist}>
                        {HANOI_DISTRICT_LABELS[dist]}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="min-w-0 space-y-1.5">
                  <Label htmlFor="sell-landmark">Điểm hẹn an toàn</Label>
                  <select
                    id="sell-landmark"
                    value={landmarkId}
                    onChange={(e) => setLandmarkId(Number(e.target.value))}
                    className="flex min-h-11 w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-900"
                  >
                    {(districtLandmarks.length > 0
                      ? districtLandmarks
                      : landmarks
                    ).map((lm) => (
                      <option key={lm.id} value={lm.id}>
                        {formatLandmarkOptionLabel(lm.name, lm.shortName)}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {districtLandmarks.length > 1 ? (
                <div className="flex flex-wrap gap-1.5">
                  {districtLandmarks.slice(0, 5).map((lm) => {
                    const selected = landmarkId === lm.id;
                    return (
                      <button
                        key={lm.id}
                        type="button"
                        onClick={() => setLandmarkId(lm.id)}
                        className={cn(
                          'inline-flex min-h-9 items-center gap-1 rounded-full border px-3 text-xs font-medium transition-colors cursor-pointer',
                          selected
                            ? 'border-[#047857] bg-[#ECFDF5] font-semibold text-[#047857]'
                            : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                        )}
                      >
                        <MapPin className="h-3 w-3 shrink-0 text-[#047857]" />
                        {formatLandmarkCardShortName(lm.shortName)}
                      </button>
                    );
                  })}
                </div>
              ) : null}
            </div>

            {bundles.length > 0 ? (
              <div className="space-y-1.5">
                <Label htmlFor="sell-bundle">
                  Gắn vào combo dọn phòng của bạn (tùy chọn)
                </Label>
                <select
                  id="sell-bundle"
                  value={bundleId}
                  onChange={(e) => setBundleId(e.target.value)}
                  className="flex min-h-11 w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900"
                >
                  <option value="">Đăng lẻ (không thuộc combo)</option>
                  {bundles.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.title}
                    </option>
                  ))}
                </select>
              </div>
            ) : null}

            <div className="space-y-1.5">
              <Label htmlFor="sell-desc">Mô tả chi tiết tình trạng</Label>
              <Textarea
                id="sell-desc"
                required
                minLength={10}
                maxLength={2500}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Ghi rõ năm xuất bản, tình trạng gáy sách hoặc phụ kiện đi kèm để người xem dễ hẹn gặp..."
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="sell-note">Khung giờ rảnh hẹn gặp (tùy chọn)</Label>
              <Input
                id="sell-note"
                maxLength={240}
                value={meetupNote}
                onChange={(e) => setMeetupNote(e.target.value)}
                placeholder="VD: Rảnh sau 11h45 trưa tại cổng Parabol hoặc sảnh KTX B7"
              />
            </div>

            {/* Live Preview trên Mobile ngay trên nút đăng */}
            <div className="lg:hidden">{livePreviewCard}</div>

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

        {/* Cột phải (Desktop): Sticky Live Preview 300px dùng đúng ListingCard thật */}
        <aside className="hidden lg:sticky lg:top-[calc(var(--header-height)+24px)] lg:block">
          {livePreviewCard}
        </aside>
      </div>
    </div>
  );
}
