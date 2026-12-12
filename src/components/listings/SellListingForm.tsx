'use client';

import React, { useMemo, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import {
  AlertTriangle,
  BadgeCheck,
  Check,
  Clock,
  Gift,
  Loader2,
  MapPin,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { createListingAction } from '@/actions/listing.actions';
import {
  ImageUploader,
  type CompressedPhotoCallbackPayload,
} from '@/components/upload/ImageUploader';
import { CategorySquircleIcon } from '@/components/shared/CategoryIcon';
import type { ListingImageItem } from '@/db/schema';
import { MINOR_MAX_LISTING_PRICE_VND, type AgeTier } from '@/lib/age-guard';
import { getCategoryVisual } from '@/lib/constants/clusters';
import {
  HANOI_DISTRICTS,
  HANOI_DISTRICT_LABELS,
  type HanoiDistrict,
} from '@/lib/constants/hanoi';
import type { PhotoAnalysisSuggestion } from '@/lib/media/analyze-photo';
import { moderateListingContent } from '@/lib/moderation';
import { cn, formatReferencePriceVnd } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input, Label, Textarea } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';

const BOOK_LIKE_CATEGORIES = new Set([
  'giao-trinh-dai-hoc',
  'on-thi-thpt-ielts-hsa-tsa',
]);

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
  const [universityShortName, setUniversityShortName] = useState('');
  const [examTag, setExamTag] = useState<
    '' | 'THPTQG' | 'HSA' | 'TSA' | 'IELTS' | 'TOEIC' | 'OTHER'
  >('');
  const [bundleId, setBundleId] = useState<string>('');

  const selectedCategory = allowedCategories.find((c) => c.id === categoryId);
  const selectedLandmark =
    landmarks.find((l) => l.id === landmarkId) ??
    districtLandmarks[0] ??
    landmarks[0];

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
            : 'Bạn vẫn có thể nhập nhanh bằng các chip 1 chạm bên dưới.';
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
          data.message ?? 'Đã điền nhanh từ ảnh — hãy kiểm tra lại trước khi đăng!'
        );
        toast.success('Đã gợi ý nhanh thông tin món đồ từ ảnh!');
      } else {
        // Graceful Degradation khi không có Vision API key
        setAiStatusNote(
          data.message ??
            'Gợi ý AI chưa bật — chọn nhanh danh mục & mức giá 1 chạm ngay bên dưới.'
        );
      }
    } catch {
      setAiStatusNote(
        'Form đăng tin thủ công vẫn hoạt động tức thì với nén WebP < 300KB & Live Preview.'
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
        'Thành viên 16–17 tuổi chỉ được đăng tin có Giá pass tham khảo tối đa 3.000.000đ.'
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
        condition,
        hanoiDistrict,
        landmarkId,
        preferredMetroStationId: null,
        meetupNote,
        courseCode,
        universityShortName,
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
        toast.success('Đã đăng tin lên bảng tin sinh viên Hà Nội!');
        router.push(`/items/${res.data.slug}`);
      }
      router.refresh();
    });
  };

  const previewCoverUrl = images[0]?.url ?? null;
  const previewNumericPrice = isGiveaway ? 0 : Math.max(0, Number(priceVnd || '0'));
  const previewOrigPrice = originalPriceVnd ? Number(originalPriceVnd) : null;
  const previewIsBook = selectedCategory
    ? BOOK_LIKE_CATEGORIES.has(selectedCategory.slug)
    : false;

  const livePreviewCard = (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between">
        <p className="text-xs font-bold uppercase tracking-wide text-zinc-500">
          Xem trước thẻ tin 1:1 (Live)
        </p>
        <Badge variant="neutral" className="text-[10px]">
          Cập nhật tức thì
        </Badge>
      </div>

      <article className="surface-card mx-auto flex max-w-[280px] flex-col overflow-hidden rounded-xl lg:max-w-none">
        <div className="relative aspect-square w-full overflow-hidden bg-[#F4F4F5]">
          {previewCoverUrl ? (
            previewIsBook ? (
              <div className="flex h-full w-full items-center justify-center bg-[#F4F4F5] p-2.5">
                <img
                  src={previewCoverUrl}
                  alt={title || 'Ảnh xem trước'}
                  className="h-full w-full rounded-[4px] object-contain drop-shadow-sm"
                />
              </div>
            ) : (
              <img
                src={previewCoverUrl}
                alt={title || 'Ảnh xem trước'}
                className="h-full w-full object-cover"
              />
            )
          ) : (
            <div className="flex h-full w-full flex-col items-center justify-center gap-1.5 p-4 text-center">
              <span className="rounded-md border border-zinc-200 bg-white px-2.5 py-1 text-[11px] font-medium text-zinc-600">
                {courseCode ? `Mã môn ${courseCode}` : 'Khung ảnh 1:1'}
              </span>
              <span className="text-[11px] text-zinc-400">
                {selectedCategory?.name ?? 'Chưa có ảnh'}
              </span>
            </div>
          )}

          <div className="pointer-events-none absolute left-2 top-2">
            {isGiveaway || previewNumericPrice === 0 ? (
              <span className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-[#ECFDF5]/95 px-2 py-0.5 text-[10px] font-semibold text-[#047857]">
                <Clock className="h-3 w-3" />
                Ưu tiên .edu.vn 15p đầu
              </span>
            ) : null}
          </div>
        </div>

        <div className="flex flex-1 flex-col justify-between gap-2 p-3">
          <h3 className="line-clamp-2 text-[14px] font-medium leading-[1.35] text-zinc-900">
            {title.trim() || 'Tiêu đề món đồ sẽ hiển thị tại đây...'}
          </h3>

          <div className="space-y-1">
            <div className="flex items-baseline gap-1.5">
              <span
                className={cn(
                  'text-[16px] font-bold tracking-tight tabular-nums',
                  isGiveaway || previewNumericPrice <= 0
                    ? 'text-[#047857]'
                    : 'text-[#111827]'
                )}
              >
                {isGiveaway || previewNumericPrice <= 0
                  ? 'Tặng 0đ'
                  : formatReferencePriceVnd(previewNumericPrice, false)}
              </span>
              {previewOrigPrice &&
              previewOrigPrice > previewNumericPrice &&
              !isGiveaway ? (
                <span className="text-[11px] text-zinc-400 line-through tabular-nums">
                  {new Intl.NumberFormat('vi-VN').format(previewOrigPrice)}đ
                </span>
              ) : null}
            </div>

            <div className="flex items-center justify-between gap-1 text-[12px] text-zinc-500">
              <span className="truncate">
                {selectedLandmark?.shortName ??
                  HANOI_DISTRICT_LABELS[hanoiDistrict]}{' '}
                • Vừa đăng
              </span>
              {sellerIsEduVerified ? (
                <BadgeCheck
                  aria-label="Đã xác thực .edu.vn"
                  className="h-3.5 w-3.5 shrink-0 text-[#047857]"
                />
              ) : null}
            </div>
          </div>
        </div>
      </article>

      <div className="rounded-xl border border-zinc-200 bg-white p-3.5 text-[11px] leading-relaxed text-zinc-600">
        <p className="font-semibold text-zinc-900">
          Quy chuẩn tin đăng sinh viên Hà Nội
        </p>
        <ul className="mt-1.5 space-y-1">
          <li>• Ảnh tự động nén nhẹ và xóa thông tin vị trí trước khi tải lên.</li>
          <li>• Tin tặng 0đ ưu tiên sinh viên đã xác thực .edu.vn trong 15 phút đầu.</li>
          <li>• Tin &le; 150.000đ (18+) cho phép xác nhận hoàn tất từ cả hai phía.</li>
        </ul>
      </div>
    </div>
  );

  return (
    <div className="space-y-5">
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
        <h1 className="text-2xl font-bold tracking-tight text-zinc-900">
          Pass đồ cũ hoặc Tặng 0đ cho khóa dưới
        </h1>
        <p className="text-xs leading-relaxed text-zinc-600">
          Mọi mức giá là <strong>Giá pass tham khảo</strong> — hai bên hẹn gặp trực tiếp tại điểm
          hẹn an toàn.
        </p>
      </div>

      <div className="grid items-start gap-6 lg:grid-cols-12">
        <form onSubmit={handleSubmit} className="space-y-5 lg:col-span-7">
          {/* Bước 1: Ảnh thông minh (WebP < 300KB + Xóa EXIF GPS + Gợi ý AI tùy chọn) */}
          <section className="surface-card space-y-3 rounded-xl p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#047857] text-xs font-bold text-white">
                  1
                </span>
                <h2 className="text-sm font-bold text-zinc-900">
                  Ảnh thực tế món đồ (Tối đa 5 ảnh)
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
                  Gợi ý nhanh từ ảnh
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
              <p className="rounded-lg border border-zinc-200 bg-[#F8F9FA] px-3 py-2 text-[11px] text-zinc-600">
                {aiStatusNote}
              </p>
            ) : null}
          </section>

          {/* Bước 2: Thông tin 1 chạm */}
          <section className="surface-card space-y-5 rounded-xl p-4 sm:p-5">
            <div className="flex items-center gap-2">
              <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#047857] text-xs font-bold text-white">
                2
              </span>
              <h2 className="text-sm font-bold text-zinc-900">
                Thông tin món đồ &amp; Điểm hẹn an toàn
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
            </div>

            {/* Smart Moderation Inline Feedback */}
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
                  <p className="font-bold">
                    {moderationPreview.verdict === 'HARD_BLOCK'
                      ? 'Không thể đăng mặt hàng này trên CamPass'
                      : 'Tin đăng có từ khóa cần Ban điều hành rà soát nhanh'}
                  </p>
                  <p className="leading-relaxed">{moderationPreview.reason}</p>
                </div>
              </div>
            ) : null}

            {/* Danh mục chọn bằng lưới Squircle Icon */}
            <div className="space-y-2">
              <Label>Chọn danh mục (1 chạm)</Label>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {allowedCategories.map((cat) => {
                  const selected = categoryId === cat.id;
                  const vis = getCategoryVisual(cat.slug, cat.name);
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => setCategoryId(cat.id)}
                      className={cn(
                        'flex min-h-14 items-center gap-2.5 rounded-xl border p-2.5 text-left transition-all cursor-pointer',
                        selected
                          ? 'border-[#047857] bg-[#ECFDF5] ring-2 ring-[#047857]/15'
                          : 'border-zinc-200 bg-white hover:border-zinc-300 hover:bg-zinc-50'
                      )}
                    >
                      <CategorySquircleIcon
                        slug={cat.slug}
                        iconName={cat.iconName}
                        size="sm"
                      />
                      <span className="line-clamp-2 text-xs font-semibold leading-tight text-zinc-800">
                        {vis.shortName}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Toggle lớn Tặng miễn phí 0đ */}
            <button
              type="button"
              role="switch"
              aria-checked={isGiveaway}
              onClick={() => setIsGiveaway((prev) => !prev)}
              className={cn(
                'flex w-full items-center justify-between gap-3 rounded-xl border p-4 text-left transition-all cursor-pointer',
                isGiveaway
                  ? 'border-emerald-400 bg-[#ECFDF5]'
                  : 'border-zinc-200 bg-[#F8F9FA] hover:border-emerald-300'
              )}
            >
              <div className="flex items-center gap-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#ECFDF5] text-[#047857]">
                  <Gift className="h-5 w-5" />
                </span>
                <div>
                  <p className="text-sm font-bold text-zinc-900">
                    Tặng miễn phí 0đ cho khóa dưới
                  </p>
                  <p className="text-xs text-zinc-600">
                    Khóa giá 0đ &amp; kích hoạt 15 phút ưu tiên sinh viên .edu.vn chống gom đồ
                  </p>
                </div>
              </div>
              <span
                className={cn(
                  'relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors',
                  isGiveaway ? 'bg-[#047857]' : 'bg-zinc-300'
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

            {/* Giá pass tham khảo + Chip gợi ý nhanh */}
            {!isGiveaway ? (
              <div className="space-y-3">
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="sell-price">
                      Giá pass tham khảo (VNĐ){' '}
                      {isMinor ? '(Tối đa 3.000.000đ)' : ''}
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
                      Giá mua mới ban đầu (Tùy chọn)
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
                  <span className="text-[11px] font-semibold text-zinc-500">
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
                          'min-h-9 rounded-full border px-3 text-xs font-bold transition-colors tabular-nums cursor-pointer',
                          active
                            ? 'border-[#047857] bg-[#ECFDF5] text-[#047857]'
                            : 'border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50'
                        )}
                      >
                        {chip.label}
                      </button>
                    );
                  })}
                </div>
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
                          : 'border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50'
                      )}
                    >
                      {active ? <Check className="h-3.5 w-3.5" /> : null}
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Thẻ Học thuật */}
            {selectedCategory?.isAcademic ? (
              <div className="grid gap-3 rounded-xl border border-zinc-200 bg-[#F8F9FA] p-4 sm:grid-cols-3">
                <div className="space-y-1">
                  <Label htmlFor="sell-course" className="text-xs">
                    Mã học phần (VD: MI1111)
                  </Label>
                  <Input
                    id="sell-course"
                    value={courseCode}
                    onChange={(e) => setCourseCode(e.target.value.toUpperCase())}
                    placeholder="MI1111"
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="sell-uni" className="text-xs">
                    Trường sử dụng
                  </Label>
                  <Input
                    id="sell-uni"
                    value={universityShortName}
                    onChange={(e) => setUniversityShortName(e.target.value)}
                    placeholder="BKHN / NEU / ĐHQG"
                  />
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
                    className="flex min-h-11 w-full rounded-xl border border-zinc-200 bg-white px-3 py-2 text-sm"
                  >
                    <option value="">-- Không chọn --</option>
                    <option value="THPTQG">Kỳ thi THPTQG</option>
                    <option value="HSA">Đánh giá năng lực HSA</option>
                    <option value="TSA">Đánh giá tư duy TSA</option>
                    <option value="IELTS">Luyện thi IELTS</option>
                    <option value="TOEIC">Luyện thi TOEIC</option>
                  </select>
                </div>
              </div>
            ) : null}

            {/* Khu vực & Điểm hẹn ưu tiên */}
            <div className="space-y-3">
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="sell-district">Quận / Cụm trường Hà Nội</Label>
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
                    className="flex min-h-11 w-full rounded-xl border border-zinc-200 bg-white px-3.5 py-2.5 text-sm"
                  >
                    {HANOI_DISTRICTS.map((dist) => (
                      <option key={dist} value={dist}>
                        {HANOI_DISTRICT_LABELS[dist]}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="sell-landmark">Điểm hẹn an toàn</Label>
                  <select
                    id="sell-landmark"
                    value={landmarkId}
                    onChange={(e) => setLandmarkId(Number(e.target.value))}
                    className="flex min-h-11 w-full rounded-xl border border-zinc-200 bg-white px-3.5 py-2.5 text-sm"
                  >
                    {(districtLandmarks.length > 0
                      ? districtLandmarks
                      : landmarks
                    ).map((lm) => (
                      <option key={lm.id} value={lm.id}>
                        {lm.name}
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
                          'inline-flex min-h-9 items-center gap-1 rounded-full border px-3 text-xs font-semibold transition-colors cursor-pointer',
                          selected
                            ? 'border-[#047857] bg-[#ECFDF5] text-[#047857]'
                            : 'border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-50'
                        )}
                      >
                        <MapPin className="h-3 w-3 text-[#047857]" />
                        {lm.shortName}
                      </button>
                    );
                  })}
                </div>
              ) : null}
            </div>

            {bundles.length > 0 ? (
              <div className="space-y-1.5">
                <Label htmlFor="sell-bundle">
                  Gắn vào Combo Chuyển Trọ của bạn (Tùy chọn)
                </Label>
                <select
                  id="sell-bundle"
                  value={bundleId}
                  onChange={(e) => setBundleId(e.target.value)}
                  className="flex min-h-11 w-full rounded-xl border border-zinc-200 bg-white px-3.5 py-2.5 text-sm"
                >
                  <option value="">-- Đăng lẻ (Không thuộc Combo) --</option>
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
                placeholder="Ghi rõ năm xuất bản, tình trạng gáy sách hoặc phụ kiện đi kèm để bạn mua dễ hẹn gặp..."
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="sell-note">Khung giờ rảnh hẹn gặp (Tùy chọn)</Label>
              <Input
                id="sell-note"
                maxLength={240}
                value={meetupNote}
                onChange={(e) => setMeetupNote(e.target.value)}
                placeholder="VD: Rảnh sau 11h45 trưa tại cổng Parabol hoặc sảnh KTX B7"
              />
            </div>

            <div className="flex items-center gap-2 rounded-xl bg-[#ECFDF5]/80 p-3 text-xs text-[#065F46]">
              <ShieldCheck className="h-4 w-4 shrink-0 text-[#047857]" />
              <span>
                Bộ lọc thông minh bảo vệ cộng đồng học đường (hỗ trợ chuẩn các từ hợp pháp như
                AirPods, Tripod, tinh dầu bưởi).
              </span>
            </div>

            {/* Live Preview cho Mobile ngay trên nút đăng */}
            <div className="lg:hidden">{livePreviewCard}</div>

            <Button
              type="submit"
              size="lg"
              className="w-full"
              disabled={isPending || moderationPreview?.verdict === 'HARD_BLOCK'}
            >
              <Send className="h-4 w-4" />
              Đăng lên Bảng Tin Cộng Đồng Hà Nội
            </Button>
          </section>
        </form>

        {/* Cột phải (Desktop): Sticky Live Preview Thẻ 1:1 */}
        <aside className="hidden lg:sticky lg:top-[84px] lg:col-span-5 lg:block">
          {livePreviewCard}
        </aside>
      </div>
    </div>
  );
}
