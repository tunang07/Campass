'use client';

import React, { useMemo } from 'react';
import { filterLandmarksForAgeTier, type AgeTier } from '@/lib/age-guard';
import {
  HANOI_DISTRICTS,
  HANOI_DISTRICT_LABELS,
  type HanoiDistrict,
} from '@/lib/constants/hanoi';
import { Label } from '@/components/ui/input';
import { cn } from '@/lib/utils';

export interface DistrictLandmarkOption {
  id: number;
  name: string;
  district: HanoiDistrict;
  isMinorSafeSpot: boolean;
  safeSpotHint?: string | null;
}

export interface DistrictLandmarkSelectProps {
  landmarks: readonly DistrictLandmarkOption[];
  ageTier?: AgeTier | null;
  district: HanoiDistrict;
  landmarkId: number | '';
  onDistrictChange: (nextDistrict: HanoiDistrict) => void;
  onLandmarkChange: (nextLandmarkId: number | '') => void;
  districtLabel?: string;
  landmarkLabel?: string;
  districtId?: string;
  landmarkSelectId?: string;
  landmarkPlaceholder?: string;
  allowEmptyLandmark?: boolean;
  landmarkRequired?: boolean;
  districtError?: string | null;
  landmarkError?: string | null;
  showSafeSpotHint?: boolean;
  disabled?: boolean;
  className?: string;
  selectClassName?: string;
}

/**
 * Bộ chọn Quận/Huyện → Trường / Điểm hẹn dùng chung cho toàn ứng dụng.
 * Luôn lọc qua `filterLandmarksForAgeTier` để bảo vệ học sinh 16–17 tuổi không bao giờ chọn điểm hẹn không an toàn.
 */
export function DistrictLandmarkSelect({
  landmarks,
  ageTier,
  district,
  landmarkId,
  onDistrictChange,
  onLandmarkChange,
  districtLabel = 'Quận / Huyện Hà Nội',
  landmarkLabel = 'Điểm hẹn công cộng an toàn',
  districtId = 'district-select',
  landmarkSelectId = 'landmark-select',
  landmarkPlaceholder = 'Chọn điểm hẹn quen thuộc',
  allowEmptyLandmark = false,
  landmarkRequired = false,
  districtError,
  landmarkError,
  showSafeSpotHint = true,
  disabled = false,
  className,
  selectClassName,
}: DistrictLandmarkSelectProps): React.JSX.Element {
  const safeLandmarks = useMemo(
    () => filterLandmarksForAgeTier(landmarks, ageTier),
    [landmarks, ageTier]
  );

  const districtLandmarks = useMemo(
    () => safeLandmarks.filter((lm) => lm.district === district),
    [safeLandmarks, district]
  );

  const validSelectedId: number | '' = useMemo(() => {
    if (typeof landmarkId !== 'number') {
      return '';
    }
    const stillValid = districtLandmarks.some((lm) => lm.id === landmarkId);
    return stillValid ? landmarkId : '';
  }, [districtLandmarks, landmarkId]);

  const activeSpot = useMemo(
    () => districtLandmarks.find((lm) => lm.id === validSelectedId) ?? null,
    [districtLandmarks, validSelectedId]
  );

  const handleDistrictChange = (nextDistrict: HanoiDistrict) => {
    onDistrictChange(nextDistrict);
    const nextSafeSpots = safeLandmarks.filter(
      (lm) => lm.district === nextDistrict
    );
    if (nextSafeSpots.length > 0 && !allowEmptyLandmark) {
      onLandmarkChange(nextSafeSpots[0]!.id);
    } else if (nextSafeSpots.length > 0 && typeof landmarkId === 'number') {
      onLandmarkChange(nextSafeSpots[0]!.id);
    } else {
      onLandmarkChange('');
    }
  };

  const baseSelectClasses = cn(
    'flex min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-[#047857] focus:outline-none disabled:cursor-not-allowed disabled:opacity-60',
    selectClassName
  );

  return (
    <div className={cn('grid gap-4 sm:grid-cols-2', className)}>
      <div className="space-y-1.5">
        <Label htmlFor={districtId}>{districtLabel}</Label>
        <select
          id={districtId}
          value={district}
          disabled={disabled}
          onChange={(e) => handleDistrictChange(e.target.value as HanoiDistrict)}
          className={baseSelectClasses}
        >
          {HANOI_DISTRICTS.map((dist) => (
            <option key={dist} value={dist}>
              {HANOI_DISTRICT_LABELS[dist]}
            </option>
          ))}
        </select>
        {districtError ? (
          <p className="text-xs text-rose-600">{districtError}</p>
        ) : null}
      </div>

      <div className="space-y-1.5">
        <Label htmlFor={landmarkSelectId}>{landmarkLabel}</Label>
        <select
          id={landmarkSelectId}
          value={validSelectedId}
          required={landmarkRequired}
          disabled={disabled || districtLandmarks.length === 0}
          onChange={(e) =>
            onLandmarkChange(e.target.value ? Number(e.target.value) : '')
          }
          className={baseSelectClasses}
        >
          {allowEmptyLandmark || districtLandmarks.length === 0 ? (
            <option value="">
              {districtLandmarks.length === 0
                ? ageTier === 'MINOR_16_17'
                  ? 'Quận này chưa có điểm hẹn an toàn 16–17 tuổi'
                  : 'Chưa có điểm hẹn trong quận này'
                : landmarkPlaceholder}
            </option>
          ) : null}
          {districtLandmarks.map((lm) => (
            <option key={lm.id} value={lm.id}>
              {lm.name}
            </option>
          ))}
        </select>
        {showSafeSpotHint && activeSpot?.safeSpotHint ? (
          <p className="text-[11px] leading-relaxed text-[#047857]">
            Gợi ý vị trí: {activeSpot.safeSpotHint}
          </p>
        ) : null}
        {landmarkError ? (
          <p className="text-xs text-rose-600">{landmarkError}</p>
        ) : null}
      </div>
    </div>
  );
}
