'use client';

import React, { useEffect, useMemo, useState, useTransition } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import {
  AlertTriangle,
  ExternalLink,
  Gift,
  LogIn,
  PackagePlus,
  Plus,
  Send,
  ShieldAlert,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { createQuickBundleWithItemsAction } from '@/actions/bundle.actions';
import { createListingAction } from '@/actions/listing.actions';
import { ImageUploader } from '@/components/upload/ImageUploader';
import { useCamPassStore } from '@/components/shared/CamPassInteractiveContext';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input, Label, Textarea } from '@/components/ui/input';
import { ResponsiveSheet } from '@/components/ui/responsive-sheet';
import type { ListingImageItem } from '@/db/schema';
import { MINOR_MAX_LISTING_PRICE_VND } from '@/lib/age-guard';
import {
  HANOI_DISTRICTS,
  HANOI_DISTRICT_LABELS,
  type HanoiDistrict,
} from '@/lib/constants/hanoi';
import { moderateListingContent } from '@/lib/moderation';
import { cn } from '@/lib/utils';

const QUICK_PRICES = [20000, 50000, 100000, 200000] as const;

interface DraftComboRow {
  id: string;
  title: string;
  priceVnd: string;
  isGiveaway: boolean;
}

export function QuickPostModal(): React.JSX.Element {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const {
    viewer,
    categories,
    landmarks,
    postModalOpen,
    postModalTab,
    setPostModalOpen,
    setLoginModalOpen,
    resetFilters,
  } = useCamPassStore();

  const [activeTab, setActiveTab] = useState<'single' | 'bundle'>(postModalTab);
  const isMinor = viewer?.ageTier === 'MINOR_16_17';

  useEffect(() => {
    setActiveTab(postModalTab);
  }, [postModalTab, postModalOpen]);

  const allowedCategories = useMemo(
    () =>
      categories.filter((cat) => (isMinor ? !cat.requiresAdult18Plus : true)),
    [categories, isMinor]
  );

  // Tab 1: Single Listing state (backed 100% by PostgreSQL)
  const [title, setTitle] = useState('');
  const [categoryId, setCategoryId] = useState<number>(
    allowedCategories[0]?.id ?? 1
  );
  const [isGiveaway, setIsGiveaway] = useState(false);
  const [priceVnd, setPriceVnd] = useState('50000');
  const [condition, setCondition] = useState<
    'LIKE_NEW' | 'GOOD' | 'FAIR' | 'WELL_USED'
  >('LIKE_NEW');
  const [hanoiDistrict, setHanoiDistrict] = useState<HanoiDistrict>(
    viewer?.hanoiDistrict ?? 'HAI_BA_TRUNG'
  );
  const [courseCode, setCourseCode] = useState('');
  const [description, setDescription] = useState('');
  const [meetupNote, setMeetupNote] = useState('');
  const [images, setImages] = useState<ListingImageItem[]>([]);

  const singleDistrictLandmarks = useMemo(
    () =>
      landmarks.filter(
        (lm) =>
          lm.district === hanoiDistrict &&
          (isMinor ? lm.isMinorSafeSpot : true)
      ),
    [landmarks, hanoiDistrict, isMinor]
  );

  const [landmarkId, setLandmarkId] = useState<number>(
    viewer?.primaryLandmarkId ??
      singleDistrictLandmarks[0]?.id ??
      landmarks[0]?.id ??
      1
  );

  // Sync defaults when viewer changes
  useEffect(() => {
    if (viewer) {
      setHanoiDistrict(viewer.hanoiDistrict);
      const matchingLm = landmarks.find(
        (l) =>
          l.id === viewer.primaryLandmarkId &&
          (isMinor ? l.isMinorSafeSpot : true)
      );
      if (matchingLm) {
        setLandmarkId(matchingLm.id);
      } else {
        const fallbackLm = landmarks.find(
          (l) =>
            l.district === viewer.hanoiDistrict &&
            (isMinor ? l.isMinorSafeSpot : true)
        );
        if (fallbackLm) setLandmarkId(fallbackLm.id);
      }
    }
  }, [viewer, landmarks, isMinor]);

  // Tab 2: Bundle Combo state (backed 100% by PostgreSQL atomic transaction)
  const [comboTitle, setComboTitle] = useState('');
  const [comboDistrict, setComboDistrict] = useState<HanoiDistrict>(
    viewer?.hanoiDistrict ?? 'HAI_BA_TRUNG'
  );
  const comboDistrictLandmarks = useMemo(
    () =>
      landmarks.filter(
        (lm) =>
          lm.district === comboDistrict &&
          (isMinor ? lm.isMinorSafeSpot : true)
      ),
    [landmarks, comboDistrict, isMinor]
  );
  const [comboLandmarkId, setComboLandmarkId] = useState<number>(
    viewer?.primaryLandmarkId ??
      comboDistrictLandmarks[0]?.id ??
      landmarks[0]?.id ??
      1
  );
  const [comboDays, setComboDays] = useState(3);
  const [comboDiscount, setComboDiscount] = useState(
    'Lấy từ 2 món trở lên giảm ngay 30.000đ, hỗ trợ mang ra cổng!'
  );
  const [comboDesc, setComboDesc] = useState('');
  const [comboItems, setComboItems] = useState<DraftComboRow[]>([
    {
      id: 'r1',
      title: 'Quạt cây Senko 3 tốc độ',
      priceVnd: '120000',
      isGiveaway: false,
    },
    {
      id: 'r2',
      title: 'Bàn học gấp gọn gỗ 60x40cm',
      priceVnd: '70000',
      isGiveaway: false,
    },
    {
      id: 'r3',
      title: 'Ấm đun siêu tốc 1.8L',
      priceVnd: '60000',
      isGiveaway: false,
    },
  ]);

  const singleModerationPreview = useMemo(() => {
    if (title.trim().length < 3 && description.trim().length < 3) return null;
    const res = moderateListingContent({ title, description, meetupNote });
    return res.verdict === 'ALLOW' ? null : res;
  }, [title, description, meetupNote]);

  const handleSubmitSingle = (e: React.FormEvent) => {
    e.preventDefault();
    if (!viewer) {
      setPostModalOpen(false);
      setLoginModalOpen(true);
      return;
    }

    if (title.trim().length < 6) {
      toast.error('Vui lòng nhập tiêu đề món đồ tối thiểu 6 ký tự.');
      return;
    }

    const numericPrice = isGiveaway ? 0 : Number(priceVnd || '0');
    if (isMinor && numericPrice > MINOR_MAX_LISTING_PRICE_VND) {
      toast.error(
        'Thành viên 16–17 tuổi chỉ được đăng tin có Giá pass tham khảo tối đa 3.000.000đ.'
      );
      return;
    }

    if (singleModerationPreview?.verdict === 'HARD_BLOCK') {
      toast.error(
        singleModerationPreview.reason ??
          'Nội dung chứa mặt hàng thuộc danh mục cấm.'
      );
      return;
    }

    const activeLm =
      landmarks.find((l) => l.id === landmarkId) ?? singleDistrictLandmarks[0];
    const effectiveDesc =
      description.trim().length >= 10
        ? description.trim()
        : `${description.trim()} Món đồ giữ kỹ, hẹn xem trực tiếp tại ${activeLm?.shortName ?? 'điểm hẹn an toàn'}. 0đ trung gian.`.trim();

    startTransition(async () => {
      const res = await createListingAction({
        title: title.trim(),
        description: effectiveDesc,
        categoryId,
        isGiveaway,
        isNegotiable: !isGiveaway,
        priceVnd: numericPrice,
        originalPriceVnd: null,
        condition,
        hanoiDistrict,
        landmarkId,
        preferredMetroStationId: null,
        meetupNote: meetupNote.trim(),
        courseCode: courseCode.trim(),
        universityShortName: activeLm?.shortName ?? '',
        examTag: '',
        images,
        bundleId: null,
      });

      if (!res.ok) {
        toast.error(res.message);
        return;
      }

      resetFilters();
      setTitle('');
      setCourseCode('');
      setDescription('');
      setMeetupNote('');
      setImages([]);
      setIsGiveaway(false);
      setPriceVnd('50000');
      setPostModalOpen(false);

      if (res.data.status === 'PENDING_REVIEW') {
        toast.info(
          'Tin đăng đã chuyển vào hàng đợi rà soát an toàn của Ban điều hành.'
        );
        router.push('/dashboard/listings');
      } else {
        toast.success('Đã đăng tin lên bảng tin sinh viên Hà Nội!');
        router.push(`/items/${res.data.slug}`);
      }
      router.refresh();
    });
  };

  const handleAddComboRow = () => {
    if (comboItems.length >= 15) {
      toast.info('Mỗi Combo tối đa 15 món đồ.');
      return;
    }
    setComboItems((prev) => [
      ...prev,
      { id: `r-${Date.now()}`, title: '', priceVnd: '50000', isGiveaway: false },
    ]);
  };

  const handleRemoveComboRow = (id: string) => {
    if (comboItems.length <= 2) {
      toast.info('Combo cần ít nhất 2 món đồ.');
      return;
    }
    setComboItems((prev) => prev.filter((r) => r.id !== id));
  };

  const handleSubmitBundle = (e: React.FormEvent) => {
    e.preventDefault();
    if (!viewer) {
      setPostModalOpen(false);
      setLoginModalOpen(true);
      return;
    }

    const validItems = comboItems
      .filter((r) => r.title.trim().length >= 3)
      .map((r) => {
        const numeric = r.isGiveaway ? 0 : Number(r.priceVnd || '0');
        return {
          title: r.title.trim(),
          priceVnd: Math.max(0, numeric),
          isGiveaway: r.isGiveaway || numeric <= 0,
          condition: 'GOOD' as const,
        };
      });

    if (comboTitle.trim().length < 6) {
      toast.error(
        'Vui lòng nhập tiêu đề Combo tối thiểu 6 ký tự (VD: Dọn phòng KTX B7 Bách Khoa).'
      );
      return;
    }
    if (validItems.length < 2) {
      toast.error('Vui lòng điền ít nhất 2 món đồ hợp lệ trong Combo.');
      return;
    }

    if (
      isMinor &&
      validItems.some((it) => it.priceVnd > MINOR_MAX_LISTING_PRICE_VND)
    ) {
      toast.error(
        'Thành viên 16–17 tuổi chỉ được đăng các món có giá tham khảo tối đa 3.000.000đ.'
      );
      return;
    }

    const targetLm =
      landmarks.find((l) => l.id === comboLandmarkId) ??
      comboDistrictLandmarks[0];
    const deadlineIso = new Date(
      Date.now() + Math.max(1, comboDays) * 24 * 3600 * 1000
    ).toISOString();
    const effectiveComboDesc =
      comboDesc.trim().length >= 10
        ? comboDesc.trim()
        : `Thanh lý nhanh ${validItems.length} món đồ trọ giữ kỹ trước ngày trả phòng gần ${targetLm?.shortName ?? 'cổng trường'}.`;

    startTransition(async () => {
      const res = await createQuickBundleWithItemsAction({
        title: comboTitle.trim(),
        description: effectiveComboDesc,
        hanoiDistrict: comboDistrict,
        landmarkId: comboLandmarkId,
        moveOutDeadlineIso: deadlineIso,
        bundleDiscountNote: comboDiscount.trim(),
        items: validItems,
      });

      if (!res.ok) {
        toast.error(res.message);
        return;
      }

      setComboTitle('');
      setComboDesc('');
      setPostModalOpen(false);
      toast.success(
        `Đã xuất bản Combo ${res.data.itemCount} món lên hệ thống! Sẵn sàng copy link chia sẻ Facebook/Zalo.`
      );
      router.push(`/bundles/${res.data.slug}`);
      router.refresh();
    });
  };

  return (
    <ResponsiveSheet
      open={postModalOpen}
      onOpenChange={setPostModalOpen}
      title="Pass đồ nhanh hoặc Tạo Combo chuyển trọ"
      description="100% Phi lợi nhuận — 0đ phí trung gian. Tin đăng & Combo được lưu trực tiếp trên hệ thống kèm đường dẫn chia sẻ thật."
      desktopClassName="max-w-2xl"
    >
      {!viewer ? (
        <div className="space-y-4 py-3">
          <div className="rounded-2xl border border-emerald-200 bg-[#ECFDF5] p-4 text-xs leading-relaxed text-[#065F46]">
            <p className="text-sm font-bold">
              Đăng nhập để xuất bản tin pass &amp; link Combo thật
            </p>
            <p className="mt-1">
              Mọi tin đăng và Combo chuyển trọ đều gắn với Hộ Chiếu Uy Tín và bảo vệ độ tuổi 16+
              để người mua có thể nhắn tin, đặt lịch hẹn và xem ảnh thẻ OpenGraph khi bạn dán link
              lên Facebook / Zalo.
            </p>
          </div>
          <Button
            type="button"
            size="lg"
            className="w-full"
            onClick={() => {
              setPostModalOpen(false);
              setLoginModalOpen(true);
            }}
          >
            <LogIn className="h-4 w-4" />
            Đăng nhập nhanh để đăng tin
          </Button>
        </div>
      ) : (
        <div className="space-y-4">
          {isMinor ? (
            <div className="flex items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-950">
              <span>
                <strong>Chế độ Bảo vệ 16–17 tuổi:</strong> Tối đa 3.000.000đ/món • Điểm hẹn công
                cộng có bảo vệ
              </span>
              <Badge variant="warning">16–17</Badge>
            </div>
          ) : null}

          {/* 2 Tab Switcher: Đăng 1 món lẻ / Tạo Combo nhiều món */}
          <div
            role="tablist"
            aria-label="Chọn hình thức đăng tin"
            className="grid grid-cols-2 gap-1.5 rounded-2xl bg-[#EEF2F6] p-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'single'}
              onClick={() => setActiveTab('single')}
              className={cn(
                'inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl px-3 text-xs font-bold transition-all cursor-pointer',
                activeTab === 'single'
                  ? 'bg-white text-[#047857] shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              )}
            >
              <Sparkles className="h-4 w-4" />
              Đăng lẻ (&lt; 45s)
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'bundle'}
              onClick={() => setActiveTab('bundle')}
              className={cn(
                'inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl px-3 text-xs font-bold transition-all cursor-pointer',
                activeTab === 'bundle'
                  ? 'bg-white text-[#EA580C] shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              )}
            >
              <PackagePlus className="h-4 w-4" />
              Tạo Combo nhiều món
            </button>
          </div>

          {activeTab === 'single' ? (
            <form onSubmit={handleSubmitSingle} className="space-y-3.5">
              <ImageUploader images={images} onChange={setImages} />

              <div className="space-y-1.5">
                <Label htmlFor="qm-title">Tên món đồ / Giáo trình</Label>
                <Input
                  id="qm-title"
                  required
                  minLength={6}
                  maxLength={120}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="VD: Giáo trình Giải tích 2 MI1121 Bách Khoa kèm đề ôn thi"
                />
              </div>

              {singleModerationPreview ? (
                <div
                  role="alert"
                  className={cn(
                    'flex items-start gap-2 rounded-xl border p-3 text-xs',
                    singleModerationPreview.verdict === 'HARD_BLOCK'
                      ? 'border-red-200 bg-red-50 text-red-900'
                      : 'border-amber-200 bg-amber-50 text-amber-950'
                  )}
                >
                  {singleModerationPreview.verdict === 'HARD_BLOCK' ? (
                    <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-[#DC2626]" />
                  ) : (
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                  )}
                  <span>{singleModerationPreview.reason}</span>
                </div>
              ) : null}

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="qm-cat">Danh mục</Label>
                  <select
                    id="qm-cat"
                    value={categoryId}
                    onChange={(e) => setCategoryId(Number(e.target.value))}
                    className="flex min-h-11 w-full rounded-xl border border-slate-200/90 bg-white px-3 text-sm"
                  >
                    {allowedCategories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="qm-cond">Tình trạng</Label>
                  <select
                    id="qm-cond"
                    value={condition}
                    onChange={(e) =>
                      setCondition(
                        e.target.value as
                          | 'LIKE_NEW'
                          | 'GOOD'
                          | 'FAIR'
                          | 'WELL_USED'
                      )
                    }
                    className="flex min-h-11 w-full rounded-xl border border-slate-200/90 bg-white px-3 text-sm"
                  >
                    <option value="LIKE_NEW">Như mới 95–99%</option>
                    <option value="GOOD">Còn tốt</option>
                    <option value="FAIR">Khá ổn</option>
                    <option value="WELL_USED">Đã dùng nhiều</option>
                  </select>
                </div>
              </div>

              {/* Toggle Tặng 0đ */}
              <button
                type="button"
                role="switch"
                aria-checked={isGiveaway}
                onClick={() => setIsGiveaway((v) => !v)}
                className={cn(
                  'flex w-full items-center justify-between rounded-xl border px-3.5 py-2.5 text-left text-xs transition-colors cursor-pointer',
                  isGiveaway
                    ? 'border-amber-400 bg-[#FEF3C7]/80 text-[#B45309]'
                    : 'border-slate-200 bg-[#F6F8FA] text-slate-700'
                )}
              >
                <span className="flex items-center gap-2 font-bold">
                  <Gift className="h-4 w-4 text-[#B45309]" />
                  Tặng miễn phí 0đ cho khóa dưới
                </span>
                <span className="rounded-full bg-white px-2.5 py-0.5 text-[11px] font-bold">
                  {isGiveaway ? 'Đang bật 0đ' : 'Tắt'}
                </span>
              </button>

              {!isGiveaway ? (
                <div className="space-y-2">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <Label htmlFor="qm-price">Giá pass tham khảo (VNĐ)</Label>
                      <Input
                        id="qm-price"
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
                      <Label htmlFor="qm-code">Mã môn học (Tùy chọn)</Label>
                      <Input
                        id="qm-code"
                        value={courseCode}
                        onChange={(e) =>
                          setCourseCode(e.target.value.toUpperCase())
                        }
                        placeholder="VD: MI1111, IT3011..."
                      />
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {QUICK_PRICES.map((p) => (
                      <button
                        key={p}
                        type="button"
                        onClick={() => setPriceVnd(String(p))}
                        className={cn(
                          'min-h-8 rounded-full border px-3 text-xs font-bold tabular-nums cursor-pointer',
                          Number(priceVnd) === p
                            ? 'border-[#059669] bg-[#ECFDF5] text-[#047857]'
                            : 'border-slate-200 bg-white text-slate-600'
                        )}
                      >
                        {p / 1000}k
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="qm-district">Quận / Cụm trường Hà Nội</Label>
                  <select
                    id="qm-district"
                    value={hanoiDistrict}
                    onChange={(e) => {
                      const nextDist = e.target.value as HanoiDistrict;
                      setHanoiDistrict(nextDist);
                      const firstLm = landmarks.find(
                        (l) =>
                          l.district === nextDist &&
                          (isMinor ? l.isMinorSafeSpot : true)
                      );
                      if (firstLm) setLandmarkId(firstLm.id);
                    }}
                    className="flex min-h-11 w-full rounded-xl border border-slate-200/90 bg-white px-3 text-sm"
                  >
                    {HANOI_DISTRICTS.map((d) => (
                      <option key={d} value={d}>
                        {HANOI_DISTRICT_LABELS[d]}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="qm-spot">Điểm hẹn an toàn</Label>
                  <select
                    id="qm-spot"
                    value={landmarkId}
                    onChange={(e) => setLandmarkId(Number(e.target.value))}
                    className="flex min-h-11 w-full rounded-xl border border-slate-200/90 bg-white px-3 text-sm"
                  >
                    {(singleDistrictLandmarks.length > 0
                      ? singleDistrictLandmarks
                      : landmarks
                    ).map((lm) => (
                      <option key={lm.id} value={lm.id}>
                        {lm.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="qm-desc">Mô tả hiện trạng &amp; giờ rảnh</Label>
                <Textarea
                  id="qm-desc"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Ghi ngắn gọn tình trạng món đồ & khung giờ bạn tiện gặp tại cổng trường..."
                  className="min-h-20"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <Link
                  href="/sell"
                  onClick={() => setPostModalOpen(false)}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500 hover:text-[#047857] hover:underline"
                >
                  Mở trang đăng tin chi tiết
                  <ExternalLink className="h-3 w-3" />
                </Link>
                <Button
                  type="submit"
                  size="lg"
                  disabled={
                    isPending || singleModerationPreview?.verdict === 'HARD_BLOCK'
                  }
                  className="w-full sm:w-auto"
                >
                  <Send className="h-4 w-4" />
                  Đăng tin lên bảng tin ngay
                </Button>
              </div>
            </form>
          ) : (
            <form onSubmit={handleSubmitBundle} className="space-y-3.5">
              <div className="space-y-1.5">
                <Label htmlFor="cb-title">Tiêu đề Combo Chuyển Trọ</Label>
                <Input
                  id="cb-title"
                  required
                  minLength={6}
                  maxLength={120}
                  value={comboTitle}
                  onChange={(e) => setComboTitle(e.target.value)}
                  placeholder="VD: Dọn phòng KTX B7 Bách Khoa cuối tuần — Pass nhanh 4 món"
                />
              </div>

              <div className="grid gap-3 sm:grid-cols-3">
                <div className="space-y-1.5">
                  <Label htmlFor="cb-district">Quận / Cụm trường</Label>
                  <select
                    id="cb-district"
                    value={comboDistrict}
                    onChange={(e) => {
                      const nextDist = e.target.value as HanoiDistrict;
                      setComboDistrict(nextDist);
                      const firstLm = landmarks.find(
                        (l) =>
                          l.district === nextDist &&
                          (isMinor ? l.isMinorSafeSpot : true)
                      );
                      if (firstLm) setComboLandmarkId(firstLm.id);
                    }}
                    className="flex min-h-11 w-full rounded-xl border border-slate-200/90 bg-white px-2.5 text-xs font-semibold"
                  >
                    {HANOI_DISTRICTS.map((d) => (
                      <option key={d} value={d}>
                        {HANOI_DISTRICT_LABELS[d]}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="cb-spot">Điểm hẹn gần trọ</Label>
                  <select
                    id="cb-spot"
                    value={comboLandmarkId}
                    onChange={(e) => setComboLandmarkId(Number(e.target.value))}
                    className="flex min-h-11 w-full rounded-xl border border-slate-200/90 bg-white px-2.5 text-xs font-semibold"
                  >
                    {(comboDistrictLandmarks.length > 0
                      ? comboDistrictLandmarks
                      : landmarks
                    ).map((lm) => (
                      <option key={lm.id} value={lm.id}>
                        {lm.shortName}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="cb-days">Còn mấy ngày trả phòng?</Label>
                  <select
                    id="cb-days"
                    value={comboDays}
                    onChange={(e) => setComboDays(Number(e.target.value))}
                    className="flex min-h-11 w-full rounded-xl border border-slate-200/90 bg-white px-2.5 text-xs font-semibold tabular-nums"
                  >
                    <option value={1}>Gấp — Còn 1 ngày</option>
                    <option value={2}>Còn 2 ngày</option>
                    <option value={3}>Còn 3 ngày</option>
                    <option value={5}>Còn 5 ngày</option>
                    <option value={7}>Còn 7 ngày</option>
                  </select>
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <Label>
                    Danh sách món trong Combo ({comboItems.length} món)
                  </Label>
                  <button
                    type="button"
                    onClick={handleAddComboRow}
                    className="inline-flex items-center gap-1 rounded-full bg-[#ECFDF5] px-2.5 py-1 text-[11px] font-bold text-[#047857] hover:bg-emerald-100 cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Thêm món
                  </button>
                </div>
                <div className="max-h-48 space-y-2 overflow-y-auto pr-1">
                  {comboItems.map((row, idx) => (
                    <div key={row.id} className="flex items-center gap-2">
                      <Input
                        value={row.title}
                        onChange={(e) =>
                          setComboItems((prev) =>
                            prev.map((r) =>
                              r.id === row.id
                                ? { ...r, title: e.target.value }
                                : r
                            )
                          )
                        }
                        placeholder={`Món #${idx + 1} (VD: Quạt, Bàn, Giá sách...)`}
                        className="min-h-10 flex-1 text-xs"
                      />
                      <Input
                        type="number"
                        min={0}
                        max={isMinor ? MINOR_MAX_LISTING_PRICE_VND : 50000000}
                        step={1000}
                        value={row.priceVnd}
                        onChange={(e) =>
                          setComboItems((prev) =>
                            prev.map((r) =>
                              r.id === row.id
                                ? {
                                    ...r,
                                    priceVnd: e.target.value,
                                    isGiveaway: Number(e.target.value) === 0,
                                  }
                                : r
                            )
                          )
                        }
                        placeholder="Giá đ"
                        className="min-h-10 w-24 text-xs font-bold tabular-nums"
                      />
                      <button
                        type="button"
                        onClick={() => handleRemoveComboRow(row.id)}
                        aria-label={`Xóa món ${idx + 1}`}
                        className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-slate-200 text-slate-500 hover:bg-rose-50 hover:text-rose-600 cursor-pointer"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="cb-discount">Ưu đãi khi lấy nhiều món</Label>
                <Input
                  id="cb-discount"
                  maxLength={140}
                  value={comboDiscount}
                  onChange={(e) => setComboDiscount(e.target.value)}
                  className="text-xs"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <Link
                  href="/bundles/new"
                  onClick={() => setPostModalOpen(false)}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500 hover:text-[#EA580C] hover:underline"
                >
                  Gom từ các món đã đăng sẵn →
                </Link>
                <Button
                  type="submit"
                  size="lg"
                  variant="urgency"
                  disabled={isPending}
                  className="w-full sm:w-auto"
                >
                  <PackagePlus className="h-4 w-4" />
                  Xuất bản Combo &amp; Mở link thật
                </Button>
              </div>
            </form>
          )}
        </div>
      )}
    </ResponsiveSheet>
  );
}
