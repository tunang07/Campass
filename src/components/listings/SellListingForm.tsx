'use client';

import React, { useMemo, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import {
  AlertTriangle,
  Check,
  Gift,
  MapPin,
  Send,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { createListingAction } from '@/actions/listing.actions';
import { ImageUploader } from '@/components/upload/ImageUploader';
import { CategorySquircleIcon } from '@/components/shared/CategoryIcon';
import type { ListingImageItem } from '@/db/schema';
import { MINOR_MAX_LISTING_PRICE_VND, type AgeTier } from '@/lib/age-guard';
import { getCategoryVisual } from '@/lib/constants/clusters';
import {
  HANOI_DISTRICTS,
  HANOI_DISTRICT_LABELS,
  type HanoiDistrict,
} from '@/lib/constants/hanoi';
import { moderateListingContent } from '@/lib/moderation';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input, Label, Textarea } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';

const QUICK_PRICE_CHIPS = [
  { label: '20k', value: 20000 },
  { label: '50k', value: 50000 },
  { label: '100k', value: 100000 },
  { label: '200k', value: 200000 },
  { label: '350k', value: 350000 },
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
  defaultDistrict,
  defaultLandmarkId,
  categories,
  landmarks,
  bundles = [],
}: {
  sellerAgeTier: AgeTier;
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

  // Live Smart Moderation Inline Feedback (không chặn oan AirPods / Tripod / tinh dầu bưởi)
  const moderationPreview = useMemo(() => {
    if (title.trim().length < 3 && description.trim().length < 3) {
      return null;
    }
    const res = moderateListingContent({ title, description, meetupNote });
    return res.verdict === 'ALLOW' ? null : res;
  }, [title, description, meetupNote]);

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

  return (
    <div className="space-y-5">
      {/* Header gọn gàng */}
      <div className="space-y-1.5">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="default">Đăng tin siêu tốc &lt; 45 giây • 0đ trung gian</Badge>
          {isMinor ? (
            <Badge variant="warning">
              Bảo vệ 16–17 tuổi • Tối đa 3.000.000đ
            </Badge>
          ) : null}
        </div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          Pass đồ cũ hoặc Tặng 0đ cho khóa dưới
        </h1>
        <p className="text-xs leading-relaxed text-slate-600">
          Mọi mức giá là <strong>Giá pass tham khảo</strong> — hai bên hẹn gặp trực tiếp tại điểm
          hẹn an toàn.
        </p>
      </div>

      <form onSubmit={handleSubmit} className="space-y-5">
        {/* Bước 1: Ảnh thông minh */}
        <section className="surface-card space-y-3 rounded-2xl p-4 sm:p-5">
          <div className="flex items-center gap-2">
            <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#059669] text-xs font-bold text-white">
              1
            </span>
            <h2 className="text-sm font-bold text-slate-900">
              Ảnh thực tế món đồ (Tối đa 5 ảnh)
            </h2>
          </div>
          <ImageUploader images={images} onChange={setImages} />
        </section>

        {/* Bước 2: Thông tin 1 chạm (Chip-First Input) */}
        <section className="surface-card space-y-5 rounded-2xl p-4 sm:p-5">
          <div className="flex items-center gap-2">
            <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#059669] text-xs font-bold text-white">
              2
            </span>
            <h2 className="text-sm font-bold text-slate-900">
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
                'flex items-start gap-2.5 rounded-2xl border p-3.5 text-xs',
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
                        ? 'border-[#059669] bg-[#ECFDF5] shadow-xs ring-2 ring-[#059669]/15'
                        : 'border-slate-200/80 bg-white hover:border-slate-300 hover:bg-slate-50'
                    )}
                  >
                    <CategorySquircleIcon
                      slug={cat.slug}
                      iconName={cat.iconName}
                      size="sm"
                    />
                    <span className="line-clamp-2 text-xs font-semibold leading-tight text-slate-800">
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
              'flex w-full items-center justify-between gap-3 rounded-2xl border p-4 text-left transition-all cursor-pointer',
              isGiveaway
                ? 'border-amber-400 bg-[#FEF3C7]/80 shadow-xs'
                : 'border-slate-200/80 bg-[#F6F8FA] hover:border-amber-300'
            )}
          >
            <div className="flex items-center gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#FEF3C7] text-[#B45309]">
                <Gift className="h-5 w-5" />
              </span>
              <div>
                <p className="text-sm font-bold text-slate-900">
                  🎁 Tặng miễn phí 0đ cho khóa dưới
                </p>
                <p className="text-xs text-slate-600">
                  Tự khóa giá về 0đ và gắn nhãn Tặng 0đ nổi bật trên trang chủ
                </p>
              </div>
            </div>
            <span
              className={cn(
                'relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors',
                isGiveaway ? 'bg-[#059669]' : 'bg-slate-300'
              )}
            >
              <span
                className={cn(
                  'inline-block h-5 w-5 transform rounded-full bg-white shadow-xs transition-transform',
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
                <span className="text-[11px] font-semibold text-slate-500">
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
                          ? 'border-[#059669] bg-[#ECFDF5] text-[#047857]'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      )}
                    >
                      {chip.label}
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null}

          {/* Tình trạng món đồ (1-tap chips) */}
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
                        ? 'border-[#059669] bg-[#ECFDF5] text-[#047857]'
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

          {/* Thẻ Học thuật (chỉ hiện với danh mục sách/giáo trình) */}
          {selectedCategory?.isAcademic ? (
            <div className="grid gap-3 rounded-2xl border border-indigo-200/80 bg-[#EEF2FF]/50 p-4 sm:grid-cols-3">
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
                  className="flex min-h-11 w-full rounded-xl border border-slate-200/90 bg-white px-3 py-2 text-sm"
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

          {/* Khu vực & Điểm hẹn ưu tiên (Chip-First 1 chạm) */}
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
                  className="flex min-h-11 w-full rounded-xl border border-slate-200/90 bg-white px-3.5 py-2.5 text-sm"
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
                  className="flex min-h-11 w-full rounded-xl border border-slate-200/90 bg-white px-3.5 py-2.5 text-sm"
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
                          ? 'border-[#059669] bg-[#ECFDF5] text-[#047857]'
                          : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                      )}
                    >
                      <MapPin className="h-3 w-3 text-[#059669]" />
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
                className="flex min-h-11 w-full rounded-xl border border-slate-200/90 bg-white px-3.5 py-2.5 text-sm"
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
            <ShieldCheck className="h-4 w-4 shrink-0 text-[#059669]" />
            <span>
              Bộ lọc thông minh bảo vệ cộng đồng học đường (hỗ trợ chuẩn các từ hợp pháp như
              AirPods, Tripod, tinh dầu bưởi).
            </span>
          </div>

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
    </div>
  );
}
