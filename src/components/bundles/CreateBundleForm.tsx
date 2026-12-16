'use client';

import React, { useMemo, useState } from 'react';
import { toast } from 'sonner';
import { PackagePlus, ShieldAlert } from 'lucide-react';
import { BundleAiRoomScanner } from '@/components/bundles/create/BundleAiRoomScanner';
import {
  BundleDraftItemList,
  createEmptyDraftItem,
  type DraftBundleItem,
} from '@/components/bundles/create/BundleDraftItemList';
import {
  BundleExistingListingsSelector,
  BundleInsufficientListingsNotice,
  BundleModeSwitchTabs,
} from '@/components/bundles/create/BundleExistingListingsSelector';
import { useBundleRoomScan } from '@/components/bundles/create/useBundleRoomScan';
import { useCreateBundleSubmit } from '@/components/bundles/create/useCreateBundleSubmit';
import { DistrictLandmarkSelect } from '@/components/shared/DistrictLandmarkSelect';
import {
  filterCategoriesForAgeTier,
  filterLandmarksForAgeTier,
  type AgeTier,
} from '@/lib/age-guard';
import { CAMPASS_CATEGORIES } from '@/lib/constants/categories';
import type { HanoiDistrict } from '@/lib/constants/hanoi';
import { toVnDatetimeLocalInput } from '@/lib/datetime-vn';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Input, Label, Textarea } from '@/components/ui/input';

export function CreateBundleForm({
  sellerAgeTier = 'ADULT_18_PLUS',
  myActiveListings,
  landmarks,
  defaultDistrict,
  defaultLandmarkId,
  defaultOpen = false,
}: {
  sellerAgeTier?: AgeTier;
  myActiveListings: Array<{ id: string; title: string; priceVnd: number }>;
  landmarks: Array<{
    id: number;
    name: string;
    district: HanoiDistrict;
    isMinorSafeSpot?: boolean;
  }>;
  defaultDistrict: HanoiDistrict;
  defaultLandmarkId: number;
  defaultOpen?: boolean;
}): React.JSX.Element {
  const isMinor = sellerAgeTier === 'MINOR_16_17';

  const normalizedLandmarks = useMemo(
    () =>
      landmarks.map((lm) => ({
        ...lm,
        isMinorSafeSpot: lm.isMinorSafeSpot ?? true,
      })),
    [landmarks]
  );
  const allowedCategories = useMemo(
    () => filterCategoriesForAgeTier(CAMPASS_CATEGORIES, sellerAgeTier),
    [sellerAgeTier]
  );
  const safeLandmarks = useMemo(
    () => filterLandmarksForAgeTier(normalizedLandmarks, sellerAgeTier),
    [normalizedLandmarks, sellerAgeTier]
  );

  const [open, setOpen] = useState(defaultOpen);
  const [mode, setMode] = useState<'ai_quick' | 'existing'>(() =>
    myActiveListings.length >= 2 ? 'existing' : 'ai_quick'
  );
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [hanoiDistrict, setHanoiDistrict] =
    useState<HanoiDistrict>(defaultDistrict);
  const [landmarkId, setLandmarkId] = useState<number | ''>(() =>
    safeLandmarks.some((l) => l.id === defaultLandmarkId)
      ? defaultLandmarkId
      : (safeLandmarks[0]?.id ?? '')
  );
  const [discountNote, setDiscountNote] = useState(
    'Lấy từ 3 món trở lên giảm thêm 50.000đ, hỗ trợ mang ra cổng trọ!'
  );
  const [deadlineLocal, setDeadlineLocal] = useState(() =>
    toVnDatetimeLocalInput(new Date(Date.now() + 7 * 24 * 3600 * 1000))
  );
  const [selectedIds, setSelectedIds] = useState<string[]>(() =>
    myActiveListings
      .slice(0, Math.min(myActiveListings.length, 5))
      .map((i) => i.id)
  );
  const [draftItems, setDraftItems] = useState<DraftBundleItem[]>(() => [
    createEmptyDraftItem(1),
    createEmptyDraftItem(2),
  ]);

  const roomScan = useBundleRoomScan({
    isMinor,
    hanoiDistrict,
    allowedCategories,
    currentTitle: title,
    currentDescription: description,
    draftItemsLength: draftItems.length,
    onSetModeAiQuick: () => setMode('ai_quick'),
    onApplyDraftItems: setDraftItems,
    onApplyDefaultMeta: (next) => {
      if (next.title) setTitle(next.title);
      if (next.description) setDescription(next.description);
    },
  });

  const { isPending, submitBundle } = useCreateBundleSubmit({
    isMinor,
    myActiveListings,
    safeLandmarks,
    onResetTurnstile: roomScan.resetTurnstile,
  });

  if (!open) {
    return (
      <Button type="button" variant="urgency" onClick={() => setOpen(true)}>
        <PackagePlus className="h-4 w-4" />
        Tạo combo dọn phòng (2–15 món)
      </Button>
    );
  }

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
        {isMinor ? (
          <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-950">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
            <p className="leading-relaxed">
              <strong>Bảo vệ thành viên 16–17 tuổi:</strong> Combo hỗ trợ các danh mục học tập và đồ
              trọ phổ thông (không gồm danh mục 18+), hẹn gặp tại điểm công cộng an toàn có bảo vệ,
              với tổng giá trị tham chiếu toàn Combo tối đa <strong>3.000.000đ</strong>.
            </p>
          </div>
        ) : null}

        <BundleAiRoomScanner
          aiUserNote={roomScan.aiUserNote}
          onAiUserNoteChange={roomScan.setAiUserNote}
          isScanningRoom={roomScan.isScanningRoom}
          aiScanPreviewUrl={roomScan.aiScanPreviewUrl}
          aiStatusNotice={roomScan.aiStatusNotice}
          turnstileResetKey={roomScan.turnstileResetKey}
          onTurnstileTokenChange={roomScan.setTurnstileToken}
          onScanPhotoFile={(f) => void roomScan.handleScanRoomPhoto(f)}
        />

        <BundleModeSwitchTabs
          mode={mode}
          draftItemsCount={draftItems.length}
          existingListingsCount={myActiveListings.length}
          onSelectMode={setMode}
        />

        {mode === 'existing' && myActiveListings.length < 2 ? (
          <BundleInsufficientListingsNotice
            activeCount={myActiveListings.length}
            onSwitchToQuickMode={() => setMode('ai_quick')}
          />
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              submitBundle({
                mode,
                title,
                description,
                hanoiDistrict,
                landmarkId,
                deadlineLocal,
                discountNote,
                selectedIds,
                draftItems,
              });
            }}
            className="space-y-5"
          >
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

            <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
              <DistrictLandmarkSelect
                landmarks={normalizedLandmarks}
                ageTier={sellerAgeTier}
                district={hanoiDistrict}
                landmarkId={landmarkId}
                onDistrictChange={setHanoiDistrict}
                onLandmarkChange={setLandmarkId}
                districtId="bd-dist"
                landmarkSelectId="bd-lm"
                districtLabel="Quận / Cụm trường"
                landmarkLabel="Điểm hẹn gần trọ"
                landmarkRequired
                showSafeSpotHint={false}
              />
              <div className="space-y-1.5">
                <Label htmlFor="bd-deadline">
                  Hạn chót trả phòng (giờ Hà Nội)
                </Label>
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
              <BundleExistingListingsSelector
                myActiveListings={myActiveListings}
                selectedIds={selectedIds}
                onToggleItem={(id) =>
                  setSelectedIds((prev) =>
                    prev.includes(id)
                      ? prev.filter((x) => x !== id)
                      : [...prev, id]
                  )
                }
              />
            ) : (
              <BundleDraftItemList
                draftItems={draftItems}
                allowedCategories={allowedCategories}
                isMinor={isMinor}
                onAddDraftItem={() => {
                  if (draftItems.length >= 15) {
                    toast.info('Combo hỗ trợ tối đa 15 món đồ.');
                    return;
                  }
                  setDraftItems((prev) => [
                    ...prev,
                    createEmptyDraftItem(prev.length + 1),
                  ]);
                }}
                onUpdateDraftItem={(localId, patch) =>
                  setDraftItems((prev) =>
                    prev.map((it) =>
                      it.localId === localId ? { ...it, ...patch } : it
                    )
                  )
                }
                onRemoveDraftItem={(localId) =>
                  setDraftItems((prev) =>
                    prev.filter((it) => it.localId !== localId)
                  )
                }
              />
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
