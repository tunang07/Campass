'use client';

import React from 'react';
import { AlertTriangle, Info, MapPin, ShieldAlert } from 'lucide-react';
import { CategorySquircleIcon } from '@/components/shared/CategoryIcon';
import { DistrictLandmarkSelect } from '@/components/shared/DistrictLandmarkSelect';
import type { AgeTier } from '@/lib/age-guard';
import { getCategoryLabel } from '@/lib/constants/categories';
import {
  formatLandmarkCardShortName,
  type HanoiDistrict,
} from '@/lib/constants/locations';
import { cn } from '@/lib/utils';
import { Input, Label, Textarea } from '@/components/ui/input';

export function SellTitleAndCategoryFields({
  title,
  onTitleChange,
  isAllCapsLongTitle,
  moderationPreview,
  allowedCategories,
  categoryId,
  onCategoryChange,
}: {
  title: string;
  onTitleChange: (val: string) => void;
  isAllCapsLongTitle: boolean;
  moderationPreview: { verdict: string; reason?: string } | null;
  allowedCategories: readonly {
    id: number;
    slug: string;
    name: string;
    iconName: string;
  }[];
  categoryId: number;
  onCategoryChange: (id: number) => void;
}): React.JSX.Element {
  return (
    <>
      <div className="space-y-1.5">
        <Label htmlFor="sell-title">Tiêu đề tin đăng</Label>
        <Input
          id="sell-title"
          required
          minLength={6}
          maxLength={120}
          value={title}
          onChange={(e) => onTitleChange(e.target.value)}
          placeholder="VD: Giáo trình Giải tích 1 MI1111 Bách Khoa mới 95% hoặc Quạt lửng Senko"
        />
        {isAllCapsLongTitle ? (
          <p className="flex items-start gap-1.5 text-xs text-amber-700">
            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>
              Tiêu đề đang viết hoa toàn bộ. Viết chữ thường tự nhiên sẽ giúp người xem dễ đọc hơn.
            </span>
          </p>
        ) : null}
      </div>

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

      <div className="space-y-2">
        <Label>Chọn danh mục</Label>
        <div className="grid grid-cols-2 gap-2.5">
          {allowedCategories.map((cat) => {
            const selected = categoryId === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => onCategoryChange(cat.id)}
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
                  {getCategoryLabel(cat.slug, cat.name)}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </>
  );
}

export function SellLocationAndNotesSection({
  landmarks,
  districtLandmarks,
  sellerAgeTier,
  hanoiDistrict,
  landmarkId,
  bundles,
  bundleId,
  description,
  meetupNote,
  onDistrictChange,
  onLandmarkChange,
  onBundleChange,
  onDescriptionChange,
  onMeetupNoteChange,
}: {
  landmarks: readonly {
    id: number;
    name: string;
    shortName: string;
    district: HanoiDistrict;
    isMinorSafeSpot: boolean;
  }[];
  districtLandmarks: readonly {
    id: number;
    shortName: string;
  }[];
  sellerAgeTier: AgeTier;
  hanoiDistrict: HanoiDistrict;
  landmarkId: number | '';
  bundles: readonly { id: string; title: string }[];
  bundleId: string;
  description: string;
  meetupNote: string;
  onDistrictChange: (d: HanoiDistrict) => void;
  onLandmarkChange: (id: number | '') => void;
  onBundleChange: (id: string) => void;
  onDescriptionChange: (val: string) => void;
  onMeetupNoteChange: (val: string) => void;
}): React.JSX.Element {
  return (
    <>
      <div className="space-y-3">
        <DistrictLandmarkSelect
          landmarks={landmarks}
          ageTier={sellerAgeTier}
          district={hanoiDistrict}
          landmarkId={landmarkId}
          onDistrictChange={onDistrictChange}
          onLandmarkChange={onLandmarkChange}
          districtId="sell-district"
          landmarkSelectId="sell-landmark"
          districtLabel="Khu vực Hà Nội"
          landmarkLabel="Điểm hẹn an toàn"
          landmarkRequired
          showSafeSpotHint={false}
        />

        {districtLandmarks.length > 1 ? (
          <div className="flex flex-wrap gap-1.5">
            {districtLandmarks.slice(0, 5).map((lm) => {
              const selected = landmarkId === lm.id;
              return (
                <button
                  key={lm.id}
                  type="button"
                  onClick={() => onLandmarkChange(lm.id)}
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
            onChange={(e) => onBundleChange(e.target.value)}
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
          onChange={(e) => onDescriptionChange(e.target.value)}
          placeholder="Ghi rõ năm xuất bản, tình trạng gáy sách hoặc phụ kiện đi kèm để người xem dễ hẹn gặp..."
        />
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="sell-note">Khung giờ rảnh hẹn gặp (tùy chọn)</Label>
        <Input
          id="sell-note"
          maxLength={240}
          value={meetupNote}
          onChange={(e) => onMeetupNoteChange(e.target.value)}
          placeholder="VD: Rảnh sau 11h45 trưa tại cổng Parabol hoặc sảnh KTX B7"
        />
      </div>
    </>
  );
}
