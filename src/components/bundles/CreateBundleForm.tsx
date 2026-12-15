'use client';

import React, { useMemo, useRef, useState, useTransition } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import {
  Camera,
  Check,
  Loader2,
  PackagePlus,
  Plus,
  PlusCircle,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  analyzeRoomPhotoForBundleAction,
  createQuickBundleWithItemsAction,
  createRoomClearingBundleAction,
} from '@/actions/bundle.actions';
import type { MarketPriceBand } from '@/actions/listing.actions';
import { PriceBandChips } from '@/components/listings/PriceBandChips';
import { TurnstileWidget } from '@/components/security/TurnstileWidget';
import {
  CAMPASS_CATEGORIES,
  type ValidCategorySlug,
} from '@/lib/constants/categories';
import {
  HANOI_DISTRICTS,
  HANOI_DISTRICT_LABELS,
  type HanoiDistrict,
} from '@/lib/constants/hanoi';
import { compressImageOnClient } from '@/lib/media/client-compress';
import { cn, formatReferencePriceVnd } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input, Label, Textarea } from '@/components/ui/input';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';

type DraftCondition = 'LIKE_NEW' | 'GOOD' | 'FAIR' | 'WELL_USED';

interface DraftBundleItem {
  localId: string;
  title: string;
  categorySlug: ValidCategorySlug;
  condition: DraftCondition;
  priceVnd: string;
  isGiveaway: boolean;
  shortDescription: string;
  confidence?: number;
  initialBand?: MarketPriceBand | null;
}

const CONDITION_OPTIONS: Array<{ value: DraftCondition; label: string }> = [
  { value: 'LIKE_NEW', label: 'Như mới 95–99%' },
  { value: 'GOOD', label: 'Còn tốt' },
  { value: 'FAIR', label: 'Khá ổn' },
  { value: 'WELL_USED', label: 'Dùng nhiều' },
];

function createEmptyDraftItem(index: number): DraftBundleItem {
  return {
    localId: `draft-${Date.now()}-${index}-${Math.random().toString(36).slice(2, 7)}`,
    title: '',
    categorySlug: 'noi-that-phong-tro',
    condition: 'GOOD',
    priceVnd: '120000',
    isGiveaway: false,
    shortDescription: '',
    initialBand: null,
  };
}

export function CreateBundleForm({
  myActiveListings,
  landmarks,
  defaultDistrict,
  defaultLandmarkId,
  defaultOpen = false,
}: {
  myActiveListings: Array<{ id: string; title: string; priceVnd: number }>;
  landmarks: Array<{ id: number; name: string; district: HanoiDistrict }>;
  defaultDistrict: HanoiDistrict;
  defaultLandmarkId: number;
  defaultOpen?: boolean;
}): React.JSX.Element {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [open, setOpen] = useState(defaultOpen);
  const [mode, setMode] = useState<'ai_quick' | 'existing'>(() =>
    myActiveListings.length >= 2 ? 'existing' : 'ai_quick'
  );

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [hanoiDistrict, setHanoiDistrict] =
    useState<HanoiDistrict>(defaultDistrict);
  const [landmarkId, setLandmarkId] = useState<number>(defaultLandmarkId);
  const [discountNote, setDiscountNote] = useState(
    'Lấy từ 3 món trở lên giảm thêm 50.000đ, hỗ trợ mang ra cổng trọ!'
  );

  const nextWeek = useMemo(() => new Date(Date.now() + 7 * 24 * 3600 * 1000), []);
  const [deadlineLocal, setDeadlineLocal] = useState(
    nextWeek.toISOString().slice(0, 16)
  );
  const [selectedIds, setSelectedIds] = useState<string[]>(() =>
    myActiveListings
      .slice(0, Math.min(myActiveListings.length, 5))
      .map((i) => i.id)
  );

  // AI Snap-to-Bundle & Quick Draft state
  const aiPhotoInputRef = useRef<HTMLInputElement | null>(null);
  const [turnstileToken, setTurnstileToken] = useState<string | undefined>(
    undefined
  );
  const [aiUserNote, setAiUserNote] = useState('');
  const [isScanningRoom, setIsScanningRoom] = useState(false);
  const [aiScanPreviewUrl, setAiScanPreviewUrl] = useState<string | null>(null);
  const [aiStatusNotice, setAiStatusNotice] = useState<{
    tone: 'info' | 'success';
    text: string;
  } | null>(null);
  const [draftItems, setDraftItems] = useState<DraftBundleItem[]>(() => [
    createEmptyDraftItem(1),
    createEmptyDraftItem(2),
  ]);

  const districtLandmarks = useMemo(
    () => landmarks.filter((l) => l.district === hanoiDistrict),
    [landmarks, hanoiDistrict]
  );

  const toggleExistingItem = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const updateDraftItem = (
    localId: string,
    patch: Partial<DraftBundleItem>
  ) => {
    setDraftItems((prev) =>
      prev.map((item) =>
        item.localId === localId ? { ...item, ...patch } : item
      )
    );
  };

  const removeDraftItem = (localId: string) => {
    setDraftItems((prev) => prev.filter((item) => item.localId !== localId));
  };

  const addDraftItem = () => {
    if (draftItems.length >= 15) {
      toast.info('Combo hỗ trợ tối đa 15 món đồ.');
      return;
    }
    setDraftItems((prev) => [...prev, createEmptyDraftItem(prev.length + 1)]);
  };

  const handleScanRoomPhoto = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > 15 * 1024 * 1024) {
      toast.error('Ảnh gốc vượt quá giới hạn 15MB.');
      return;
    }

    setMode('ai_quick');
    setIsScanningRoom(true);
    setAiStatusNotice(null);

    try {
      // 1. Nén WebP <= 250KB & xóa sạch EXIF GPS cục bộ
      const compressed = await compressImageOnClient(file);
      if (!compressed.exifStripped || compressed.mimeType !== 'image/webp') {
        toast.error(
          'Không thể chuyển ảnh sang chuẩn WebP sạch EXIF. Vui lòng chọn ảnh JPG/PNG/WebP.'
        );
        return;
      }

      // 2. Tải 1 ảnh qua /api/media/upload để nhận assetId đã kiểm chứng chủ sở hữu
      const formData = new FormData();
      formData.append('file', compressed.blob, 'room-corner.webp');
      if (turnstileToken) {
        formData.append('turnstileToken', turnstileToken);
      }

      const uploadResp = await fetch('/api/media/upload', {
        method: 'POST',
        body: formData,
      });

      const uploadJson = (await uploadResp.json()) as
        | {
            assetId: string;
            url: string;
            storageKey: string;
          }
        | { ok?: false; message?: string };

      if (!uploadResp.ok || !('assetId' in uploadJson)) {
        toast.error(
          'message' in uploadJson && typeof uploadJson.message === 'string'
            ? uploadJson.message
            : 'Không thể tải ảnh góc phòng lên máy chủ.'
        );
        return;
      }

      setAiScanPreviewUrl(uploadJson.url);

      // 3. Gọi analyzeRoomPhotoForBundleAction với assetId (Anti-SSRF)
      const scanRes = await analyzeRoomPhotoForBundleAction({
        assetId: uploadJson.assetId,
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
        if (draftItems.length < 2) {
          setDraftItems([createEmptyDraftItem(1), createEmptyDraftItem(2)]);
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
        (item, idx) => ({
          localId: `ai-${Date.now()}-${idx}`,
          title: item.title,
          categorySlug: item.categorySlug,
          condition: item.condition,
          priceVnd: String(item.priceBand.balancedVnd),
          isGiveaway: false,
          shortDescription: item.shortDescription,
          confidence: item.confidence,
          initialBand: item.priceBand,
        })
      );

      setDraftItems(mappedDrafts);
      if (!title.trim()) {
        setTitle(
          `Dọn góc phòng ${HANOI_DISTRICT_LABELS[hanoiDistrict]} — Pass nhanh ${mappedDrafts.length} món`
        );
      }
      if (!description.trim()) {
        setDescription(
          `Pass nhanh ${mappedDrafts.length} món dọn phòng/bàn học, hẹn xem trực tiếp tại điểm hẹn an toàn. Lấy nhiều món có bớt thêm!`
        );
      }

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
      if (aiPhotoInputRef.current) {
        aiPhotoInputRef.current.value = '';
      }
    }
  };

  if (!open) {
    return (
      <Button type="button" variant="urgency" onClick={() => setOpen(true)}>
        <PackagePlus className="h-4 w-4" />
        Tạo combo dọn phòng (2–15 món)
      </Button>
    );
  }

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();

    if (mode === 'existing') {
      startTransition(async () => {
        const res = await createRoomClearingBundleAction({
          title,
          description,
          hanoiDistrict,
          landmarkId,
          moveOutDeadlineIso: new Date(deadlineLocal).toISOString(),
          bundleDiscountNote: discountNote,
          listingIds: selectedIds,
        });

        if (!res.ok) {
          toast.error(res.message);
          return;
        }

        toast.success('Đã tạo link combo dọn phòng thành công');
        router.push(`/bundles/${res.data.slug}`);
        router.refresh();
      });
      return;
    }

    const preparedItems = draftItems
      .filter((item) => item.title.trim().length > 0)
      .map((item) => ({
        title: item.title.trim(),
        priceVnd: item.isGiveaway ? 0 : Math.max(0, Number(item.priceVnd || '0')),
        isGiveaway: item.isGiveaway,
        condition: item.condition,
        categorySlug: item.categorySlug,
        shortDescription: item.shortDescription.trim(),
      }));

    if (preparedItems.length < 2) {
      toast.error('Combo cần tối thiểu 2 món đồ có tên hợp lệ.');
      return;
    }

    startTransition(async () => {
      const res = await createQuickBundleWithItemsAction({
        title,
        description,
        hanoiDistrict,
        landmarkId,
        moveOutDeadlineIso: new Date(deadlineLocal).toISOString(),
        bundleDiscountNote: discountNote,
        items: preparedItems,
      });

      if (!res.ok) {
        toast.error(res.message);
        return;
      }

      toast.success(
        `Đã tạo Combo gồm ${res.data.itemCount} món đồ thành công!`
      );
      router.push(`/bundles/${res.data.slug}`);
      router.refresh();
    });
  };

  return (
    <Card className="overflow-hidden border-orange-200/80">
      <div
        aria-hidden="true"
        className="h-1.5 w-full bg-gradient-to-r from-[#F97316] to-[#059669]"
      />
      <CardHeader>
        <Badge variant="urgency" className="w-fit">
          Gom đồ nhanh trước hạn trả phòng
        </Badge>
        <CardTitle className="mt-1">Tạo combo dọn phòng và ra trường</CardTitle>
        <CardDescription>
          Chụp 1 ảnh góc phòng để AI tách tự động tối đa 8 món kèm gợi ý giá thanh khoản, hoặc gom
          từ các tin đã đăng vào 1 link duy nhất.
        </CardDescription>
      </CardHeader>

      <CardContent className="space-y-5">
        {/* Khối Quét ảnh góc phòng bằng AI */}
        <div className="space-y-3 rounded-2xl border border-emerald-200 bg-[#ECFDF5]/70 p-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1">
              <div className="flex items-center gap-1.5 text-sm font-bold text-[#065F46]">
                <Sparkles className="h-4 w-4 text-[#047857]" />
                AI Snap-to-Bundle — 1 ảnh góc phòng thành cả Combo
              </div>
              <p className="text-xs leading-relaxed text-slate-600">
                Tải 1 ảnh bàn học/góc trọ (tự động nén WebP &amp; xóa GPS) để AI nhận diện 1–8 món
                đồ và tự gợi ý giá từ dữ liệu thực tế Hà Nội.
              </p>
            </div>

            <Button
              type="button"
              size="sm"
              disabled={isScanningRoom}
              onClick={() => aiPhotoInputRef.current?.click()}
            >
              {isScanningRoom ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Đang quét ảnh...
                </>
              ) : (
                <>
                  <Camera className="h-4 w-4" />
                  Quét ảnh góc phòng bằng AI
                </>
              )}
            </Button>
          </div>

          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <Input
              value={aiUserNote}
              onChange={(e) => setAiUserNote(e.target.value)}
              maxLength={240}
              placeholder="Ghi chú tùy chọn cho AI (VD: chỉ pass sách giải tích, quạt Senko và đèn bàn)..."
              className="bg-white text-xs"
            />
          </div>

          {aiScanPreviewUrl ? (
            <div className="flex items-center gap-3 rounded-xl border border-emerald-200/70 bg-white p-2.5">
              <img
                src={aiScanPreviewUrl}
                alt="Ảnh góc phòng đã tải lên"
                className="h-14 w-14 shrink-0 rounded-lg object-cover"
              />
              <p className="text-xs text-slate-600">
                Ảnh đã được xóa EXIF GPS &amp; kiểm chứng trên máy chủ. Bạn có thể chỉnh sửa từng
                thẻ món bên dưới trước khi xuất bản.
              </p>
            </div>
          ) : null}

          {aiStatusNotice ? (
            <p
              className={cn(
                'rounded-xl border px-3 py-2 text-xs font-medium',
                aiStatusNotice.tone === 'success'
                  ? 'border-emerald-300 bg-white text-[#065F46]'
                  : 'border-amber-200 bg-amber-50 text-amber-900'
              )}
            >
              {aiStatusNotice.text}
            </p>
          ) : null}

          <TurnstileWidget onTokenChange={setTurnstileToken} />

          <input
            ref={aiPhotoInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif"
            onChange={(e) => void handleScanRoomPhoto(e.target.files?.[0])}
            className="hidden"
          />
        </div>

        {/* Bộ chuyển chế độ: Tạo nhanh từ AI / thủ công vs Gom tin đã đăng */}
        <div className="flex flex-wrap gap-2 border-b border-slate-100 pb-3">
          <button
            type="button"
            onClick={() => setMode('ai_quick')}
            className={cn(
              'inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3.5 text-xs font-semibold transition-colors cursor-pointer',
              mode === 'ai_quick'
                ? 'border-[#047857] bg-[#047857] text-white'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            )}
          >
            <Sparkles className="h-3.5 w-3.5" />
            Tạo nhanh từ ảnh AI / điền thẻ ({draftItems.length} món)
          </button>

          <button
            type="button"
            onClick={() => setMode('existing')}
            className={cn(
              'inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3.5 text-xs font-semibold transition-colors cursor-pointer',
              mode === 'existing'
                ? 'border-[#047857] bg-[#047857] text-white'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            )}
          >
            <PackagePlus className="h-3.5 w-3.5" />
            Gom từ tin đang mở ({myActiveListings.length})
          </button>
        </div>

        {mode === 'existing' && myActiveListings.length < 2 ? (
          <div className="space-y-3 rounded-2xl border border-amber-200 bg-amber-50/70 p-4 text-xs text-amber-950">
            <p className="text-sm font-bold">
              Bạn hiện có {myActiveListings.length}/2 tin đang mở để gom vào Combo.
            </p>
            <p className="leading-relaxed">
              Bạn có thể dùng ngay nút <strong>Quét ảnh góc phòng bằng AI</strong> ở trên để tạo
              Combo mới trong 60 giây, hoặc đăng thêm món lẻ trước.
            </p>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                size="sm"
                onClick={() => setMode('ai_quick')}
              >
                <Sparkles className="h-4 w-4" />
                Tạo Combo mới ngay tại đây
              </Button>
              <Button asChild size="sm" variant="outline">
                <Link href="/sell">
                  <PlusCircle className="h-4 w-4" />
                  Đăng thêm tin lẻ
                </Link>
              </Button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-5">
            <div className="space-y-1.5">
              <Label htmlFor="bd-title">Tiêu đề combo dọn phòng</Label>
              <Input
                id="bd-title"
                required
                minLength={6}
                maxLength={120}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="VD: Dọn phòng KTX B7 Bách Khoa trước khi về quê — Pass nhanh 6 món"
              />
            </div>

            <div className="grid gap-4 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label htmlFor="bd-dist">Quận / Cụm trường</Label>
                <select
                  id="bd-dist"
                  value={hanoiDistrict}
                  onChange={(e) => {
                    const nextDist = e.target.value as HanoiDistrict;
                    setHanoiDistrict(nextDist);
                    const first = landmarks.find((l) => l.district === nextDist);
                    if (first) setLandmarkId(first.id);
                  }}
                  className="flex min-h-11 w-full rounded-xl border border-slate-200/90 bg-white px-3 py-2 text-sm"
                >
                  {HANOI_DISTRICTS.map((d) => (
                    <option key={d} value={d}>
                      {HANOI_DISTRICT_LABELS[d]}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="bd-lm">Điểm hẹn gần trọ</Label>
                <select
                  id="bd-lm"
                  value={landmarkId}
                  onChange={(e) => setLandmarkId(Number(e.target.value))}
                  className="flex min-h-11 w-full rounded-xl border border-slate-200/90 bg-white px-3 py-2 text-sm"
                >
                  {(districtLandmarks.length > 0 ? districtLandmarks : landmarks).map(
                    (lm) => (
                      <option key={lm.id} value={lm.id}>
                        {lm.name}
                      </option>
                    )
                  )}
                </select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="bd-deadline">Hạn chót trả phòng</Label>
                <Input
                  id="bd-deadline"
                  type="datetime-local"
                  required
                  value={deadlineLocal}
                  onChange={(e) => setDeadlineLocal(e.target.value)}
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="bd-discount">
                Ưu đãi khi lấy nhiều món (Tùy chọn)
              </Label>
              <Input
                id="bd-discount"
                maxLength={140}
                value={discountNote}
                onChange={(e) => setDiscountNote(e.target.value)}
              />
            </div>

            {mode === 'existing' ? (
              <div className="space-y-2">
                <Label>
                  Chọn 2–15 món đưa vào Combo (Đã chọn:{' '}
                  <span className="text-[#059669] tabular-nums">
                    {selectedIds.length}
                  </span>
                  )
                </Label>
                <div className="grid gap-2 sm:grid-cols-2">
                  {myActiveListings.map((item) => {
                    const checked = selectedIds.includes(item.id);
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => toggleExistingItem(item.id)}
                        className={cn(
                          'flex min-h-12 items-center gap-2.5 rounded-xl border p-3 text-left text-xs transition-all cursor-pointer',
                          checked
                            ? 'border-[#059669] bg-[#ECFDF5]/80'
                            : 'border-slate-200 bg-white hover:bg-slate-50'
                        )}
                      >
                        <span
                          className={cn(
                            'flex h-5 w-5 shrink-0 items-center justify-center rounded-md border',
                            checked
                              ? 'border-[#059669] bg-[#059669] text-white'
                              : 'border-slate-300 bg-white'
                          )}
                        >
                          {checked ? <Check className="h-3.5 w-3.5" /> : null}
                        </span>
                        <span className="line-clamp-1 flex-1 font-semibold text-slate-900">
                          {item.title}
                        </span>
                        <span className="shrink-0 font-bold text-[#047857] tabular-nums">
                          {formatReferencePriceVnd(item.priceVnd)}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Label>
                    Danh sách thẻ món trong Combo ({draftItems.length}/15 món — tối thiểu 2 món)
                  </Label>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={addDraftItem}
                    disabled={draftItems.length >= 15}
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Thêm món
                  </Button>
                </div>

                <div className="space-y-3">
                  {draftItems.map((item, idx) => (
                    <div
                      key={item.localId}
                      className="space-y-3 rounded-2xl border border-slate-200 bg-slate-50/70 p-3.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="inline-flex h-6 min-w-8 items-center justify-center rounded-full bg-slate-900 px-2 text-xs font-bold text-white tabular-nums">
                            #{String(idx + 1).padStart(2, '0')}
                          </span>
                          {typeof item.confidence === 'number' ? (
                            <Badge variant="default" className="text-[10px]">
                              AI {Math.round(item.confidence * 100)}%
                            </Badge>
                          ) : null}
                        </div>

                        <button
                          type="button"
                          onClick={() => removeDraftItem(item.localId)}
                          disabled={draftItems.length <= 2}
                          className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-slate-500 hover:bg-red-50 hover:text-red-600 disabled:opacity-40 cursor-pointer"
                          aria-label={`Xóa món #${idx + 1}`}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          Xóa
                        </button>
                      </div>

                      <div className="grid gap-3 sm:grid-cols-2">
                        <div className="space-y-1">
                          <Label className="text-xs">Tên món đồ</Label>
                          <Input
                            required
                            minLength={3}
                            maxLength={80}
                            value={item.title}
                            onChange={(e) =>
                              updateDraftItem(item.localId, {
                                title: e.target.value,
                              })
                            }
                            placeholder="VD: Quạt lửng Senko 3 cánh"
                            className="bg-white"
                          />
                        </div>

                        <div className="space-y-1">
                          <Label className="text-xs">Danh mục</Label>
                          <select
                            value={item.categorySlug}
                            onChange={(e) =>
                              updateDraftItem(item.localId, {
                                categorySlug: e.target
                                  .value as ValidCategorySlug,
                                initialBand: null,
                              })
                            }
                            className="flex min-h-11 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
                          >
                            {CAMPASS_CATEGORIES.map((cat) => (
                              <option key={cat.slug} value={cat.slug}>
                                {cat.name}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>

                      <div className="grid gap-3 sm:grid-cols-3">
                        <div className="space-y-1">
                          <Label className="text-xs">Tình trạng</Label>
                          <select
                            value={item.condition}
                            onChange={(e) =>
                              updateDraftItem(item.localId, {
                                condition: e.target.value as DraftCondition,
                                initialBand: null,
                              })
                            }
                            className="flex min-h-11 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
                          >
                            {CONDITION_OPTIONS.map((opt) => (
                              <option key={opt.value} value={opt.value}>
                                {opt.label}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="space-y-1">
                          <Label className="text-xs">Giá tham khảo (VNĐ)</Label>
                          <Input
                            type="number"
                            min={0}
                            step={5000}
                            disabled={item.isGiveaway}
                            value={item.isGiveaway ? '0' : item.priceVnd}
                            onChange={(e) =>
                              updateDraftItem(item.localId, {
                                priceVnd: e.target.value,
                              })
                            }
                            className="bg-white font-bold tabular-nums"
                          />
                        </div>

                        <div className="flex items-end">
                          <button
                            type="button"
                            onClick={() =>
                              updateDraftItem(item.localId, {
                                isGiveaway: !item.isGiveaway,
                              })
                            }
                            className={cn(
                              'flex min-h-11 w-full items-center justify-center rounded-xl border text-xs font-semibold transition-colors cursor-pointer',
                              item.isGiveaway
                                ? 'border-emerald-400 bg-[#ECFDF5] text-[#047857]'
                                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                            )}
                          >
                            {item.isGiveaway
                              ? 'Đang tặng miễn phí 0đ'
                              : 'Đặt thành Tặng 0đ'}
                          </button>
                        </div>
                      </div>

                      {!item.isGiveaway ? (
                        <PriceBandChips
                          compact
                          categorySlug={item.categorySlug}
                          condition={item.condition}
                          selectedPriceVnd={Number(item.priceVnd || '0')}
                          initialBand={item.initialBand}
                          onSelectPrice={(val) =>
                            updateDraftItem(item.localId, {
                              priceVnd: String(val),
                            })
                          }
                        />
                      ) : null}

                      <div className="space-y-1">
                        <Label className="text-xs">
                          Mô tả ngắn (tùy chọn)
                        </Label>
                        <Input
                          maxLength={160}
                          value={item.shortDescription}
                          onChange={(e) =>
                            updateDraftItem(item.localId, {
                              shortDescription: e.target.value,
                            })
                          }
                          placeholder="VD: Dùng 1 học kỳ, còn hộp và chạy êm..."
                          className="bg-white text-xs"
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="space-y-1.5">
              <Label htmlFor="bd-desc">Lời nhắn cho các bạn qua xem đồ</Label>
              <Textarea
                id="bd-desc"
                required
                minLength={8}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Ghi rõ khung giờ có mặt ở trọ/KTX, lưu ý mang túi đựng hoặc hỗ trợ bê ra cổng trường..."
              />
            </div>

            <div className="flex flex-wrap gap-2">
              <Button
                type="submit"
                size="lg"
                disabled={
                  isPending ||
                  (mode === 'existing'
                    ? selectedIds.length < 2
                    : draftItems.length < 2)
                }
              >
                <PackagePlus className="h-4 w-4" />
                Xuất bản link combo dọn phòng
              </Button>
              {!defaultOpen ? (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setOpen(false)}
                >
                  Đóng
                </Button>
              ) : null}
            </div>
          </form>
        )}
      </CardContent>
    </Card>
  );
}
