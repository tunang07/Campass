'use client';

import React, { useMemo, useState } from 'react';
import { motion } from 'motion/react';
import { ArrowLeft, Check, MapPin, Search } from 'lucide-react';
import { TurnstileWidget } from '@/components/security/TurnstileWidget';
import {
  DistrictLandmarkSelect,
  type DistrictLandmarkOption,
} from '@/components/shared/DistrictLandmarkSelect';
import type { AgeTier } from '@/lib/age-guard';
import {
  LOCAL_HANOI_SCHOOLS,
  POPULAR_SCHOOL_CHIPS,
  type LocalSchoolOption,
} from '@/lib/constants/clusters';
import {
  HANOI_DISTRICT_LABELS,
  type HanoiDistrict,
} from '@/lib/constants/locations';
import { cn, stripVietnameseDiacritics } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input, Label } from '@/components/ui/input';

export function OnboardingCampusStep({
  landmarks,
  ageTier,
  selectedSchoolSlug,
  hanoiDistrict,
  primaryLandmarkId,
  rawPhone,
  acceptTerms,
  isPending,
  turnstileRequired,
  turnstileToken,
  turnstileResetKey,
  onBackStep,
  onPickSchool,
  onDistrictChange,
  onLandmarkChange,
  onRawPhoneChange,
  onAcceptTermsChange,
  onTurnstileTokenChange,
}: {
  landmarks: readonly (DistrictLandmarkOption & { slug?: string })[];
  ageTier: AgeTier | null;
  selectedSchoolSlug: string;
  hanoiDistrict: HanoiDistrict;
  primaryLandmarkId: number | '';
  rawPhone: string;
  acceptTerms: boolean;
  isPending: boolean;
  turnstileRequired: boolean;
  turnstileToken: string;
  turnstileResetKey: number;
  onBackStep: () => void;
  onPickSchool: (school: LocalSchoolOption) => void;
  onDistrictChange: (district: HanoiDistrict) => void;
  onLandmarkChange: (landmarkId: number | '') => void;
  onRawPhoneChange: (val: string) => void;
  onAcceptTermsChange: (checked: boolean) => void;
  onTurnstileTokenChange: (token: string) => void;
}): React.JSX.Element {
  const [schoolSearch, setSchoolSearch] = useState('');

  const filteredSchools = useMemo(() => {
    const q = stripVietnameseDiacritics(schoolSearch).toLowerCase().trim();
    if (!q) return LOCAL_HANOI_SCHOOLS;
    return LOCAL_HANOI_SCHOOLS.filter((s) => s.searchNormalized.includes(q));
  }, [schoolSearch]);

  const selectedSchool = useMemo(
    () =>
      LOCAL_HANOI_SCHOOLS.find((s) => s.slug === selectedSchoolSlug) ?? null,
    [selectedSchoolSlug]
  );

  return (
    <motion.div
      key="step-2"
      initial={{ opacity: 0, x: 12 }}
      animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0, x: 12 }}
      transition={{ duration: 0.18 }}
      className="space-y-5"
    >
      <div className="space-y-1">
        <button
          type="button"
          onClick={onBackStep}
          className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600 hover:text-slate-900 cursor-pointer"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Quay lại bước 1
        </button>
        <h1 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
          Bạn đang học tập hoặc sinh sống gần trường nào?
        </h1>
        <p className="text-xs leading-relaxed text-slate-600">
          Chọn một điểm quen thuộc để ưu tiên hiển thị tin đăng ngay gần cổng trường hoặc ký túc xá
          của bạn.
        </p>
      </div>

      <div className="space-y-2">
        <p className="text-xs font-semibold text-slate-600">Chọn nhanh</p>
        <div className="flex flex-wrap gap-2">
          {POPULAR_SCHOOL_CHIPS.map((school) => {
            const active = selectedSchoolSlug === school.slug;
            return (
              <button
                key={school.slug}
                type="button"
                onClick={() => onPickSchool(school)}
                className={cn(
                  'inline-flex min-h-10 items-center gap-1.5 rounded-full border px-3.5 text-xs font-semibold transition-all cursor-pointer',
                  active
                    ? 'border-[#059669] bg-[#059669] text-white shadow-xs'
                    : 'border-slate-200 bg-white text-slate-800 hover:border-[#059669] hover:bg-[#ECFDF5]'
                )}
              >
                {active ? <Check className="h-3.5 w-3.5" /> : null}
                {school.popularChipLabel ?? school.shortName}
              </button>
            );
          })}
        </div>
      </div>

      <div className="space-y-2">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <Input
            value={schoolSearch}
            onChange={(e) => setSchoolSearch(e.target.value)}
            placeholder="Gõ tên trường không dấu (VD: bach khoa, ngoai thuong, amsterdam)..."
            className="pl-10"
          />
        </div>

        <div className="max-h-44 space-y-1 overflow-y-auto rounded-2xl border border-slate-200/80 bg-[#F6F8FA] p-2">
          {filteredSchools.length === 0 ? (
            <p className="p-3 text-center text-xs text-slate-600">
              Không thấy trường khớp từ khóa — bạn có thể chọn trực tiếp Quận &amp; Điểm hẹn bên
              dưới.
            </p>
          ) : (
            filteredSchools.map((school) => {
              const active = selectedSchoolSlug === school.slug;
              return (
                <button
                  key={school.slug}
                  type="button"
                  onClick={() => onPickSchool(school)}
                  className={cn(
                    'flex min-h-11 w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-xs transition-colors cursor-pointer',
                    active
                      ? 'bg-[#ECFDF5] font-semibold text-[#047857]'
                      : 'bg-white text-slate-700 hover:bg-slate-50'
                  )}
                >
                  <span className="truncate">{school.name}</span>
                  <span className="shrink-0 text-xs text-slate-500">
                    {HANOI_DISTRICT_LABELS[school.district]}
                  </span>
                </button>
              );
            })
          )}
        </div>
      </div>

      <DistrictLandmarkSelect
        landmarks={landmarks}
        ageTier={ageTier}
        district={hanoiDistrict}
        landmarkId={primaryLandmarkId}
        onDistrictChange={onDistrictChange}
        onLandmarkChange={onLandmarkChange}
        districtId="ob-district"
        landmarkSelectId="ob-landmark"
        districtLabel="Quận / Huyện ưu tiên"
        landmarkLabel="Điểm hẹn an toàn mặc định"
        allowEmptyLandmark
        showSafeSpotHint={false}
      />

      <div className="space-y-1.5">
        <Label htmlFor="ob-phone">
          Số điện thoại liên hệ (tùy chọn • ẩn công khai)
        </Label>
        <Input
          id="ob-phone"
          type="tel"
          value={rawPhone}
          onChange={(e) => onRawPhoneChange(e.target.value)}
          placeholder="098xxxxxxx — chỉ hiển thị khi hai bên chốt lịch hẹn"
        />
      </div>

      <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-slate-200/80 bg-[#F6F8FA] p-3 text-xs text-slate-700">
        <input
          type="checkbox"
          checked={acceptTerms}
          onChange={(e) => onAcceptTermsChange(e.target.checked)}
          className="mt-0.5 h-4 w-4 rounded border-slate-300 accent-[#059669]"
        />
        <span>
          Tôi xác nhận mình từ đủ 16 tuổi trở lên và đồng ý với điều khoản sử dụng cộng đồng
          CamPass.
        </span>
      </label>

      <TurnstileWidget
        onTokenChange={onTurnstileTokenChange}
        resetKey={turnstileResetKey}
      />

      <div className="space-y-2.5 border-t border-slate-100 pt-3">
        <div className="flex items-center justify-between gap-2 rounded-xl bg-[#ECFDF5]/80 px-3.5 py-2 text-xs text-[#065F46]">
          <span className="flex min-w-0 items-center gap-1.5 font-semibold">
            <MapPin className="h-3.5 w-3.5 shrink-0 text-[#059669]" />
            <span className="truncate">
              {selectedSchool
                ? selectedSchool.shortName
                : HANOI_DISTRICT_LABELS[hanoiDistrict]}
            </span>
          </span>
          <span className="shrink-0 text-xs text-[#047857]">
            {HANOI_DISTRICT_LABELS[hanoiDistrict]}
          </span>
        </div>

        <Button
          type="submit"
          size="lg"
          className="w-full"
          disabled={
            isPending ||
            ageTier === 'UNDER_16' ||
            (turnstileRequired && !turnstileToken)
          }
        >
          Bắt đầu khám phá →
        </Button>

        <p className="text-center text-xs text-slate-500">
          Bạn có thể xác thực <code>.edu.vn</code> sau để nhận huy hiệu sinh viên
        </p>
      </div>
    </motion.div>
  );
}
