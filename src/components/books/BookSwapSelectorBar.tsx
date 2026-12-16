'use client';

import React from 'react';
import { ArrowLeftRight, Loader2, Search, Sparkles } from 'lucide-react';
import {
  HANOI_UNIVERSITIES,
  type HanoiUniversityCode,
} from '@/lib/constants/academics';
import { cn } from '@/lib/utils';
import { CourseCodeCombobox } from '@/components/books/CourseCodeCombobox';
import {
  QUICK_PRESETS,
  type QuickPreset,
} from '@/components/books/book-swap-helpers';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/input';

export function BookSwapSelectorBar({
  universityCode,
  neededCodes,
  neededDraft,
  offeringCodes,
  offeringDraft,
  showOfferingBox,
  canSubmit,
  isPending,
  onUniversityChange,
  onNeededCodesChange,
  onNeededDraftChange,
  onOfferingCodesChange,
  onOfferingDraftChange,
  onShowOfferingBox,
  onApplyPreset,
  onSubmit,
}: {
  universityCode: HanoiUniversityCode;
  neededCodes: string[];
  neededDraft: string;
  offeringCodes: string[];
  offeringDraft: string;
  showOfferingBox: boolean;
  canSubmit: boolean;
  isPending: boolean;
  onUniversityChange: (uni: HanoiUniversityCode) => void;
  onNeededCodesChange: (codes: string[]) => void;
  onNeededDraftChange: (draft: string) => void;
  onOfferingCodesChange: (codes: string[]) => void;
  onOfferingDraftChange: (draft: string) => void;
  onShowOfferingBox: () => void;
  onApplyPreset: (preset: QuickPreset) => void;
  onSubmit: (e: React.FormEvent) => void;
}): React.JSX.Element {
  return (
    <form
      onSubmit={onSubmit}
      className="surface-card space-y-4 rounded-xl p-4 sm:p-5"
    >
      <div className="space-y-2">
        <p className="text-xs font-semibold text-[#57534E]">
          Chọn nhanh bộ môn phổ biến:
        </p>
        <div className="flex flex-wrap gap-1.5">
          {QUICK_PRESETS.map((preset) => {
            const isPresetActive =
              universityCode === preset.universityCode &&
              preset.courses.length === neededCodes.length &&
              preset.courses.every((c) => neededCodes.includes(c));

            return (
              <button
                key={preset.label}
                type="button"
                onClick={() => onApplyPreset(preset)}
                className={cn(
                  'inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition-colors',
                  isPresetActive
                    ? 'border-[#065F46] bg-[#ECFDF5] text-[#065F46]'
                    : 'border-[#E7E5E0] bg-[#FAF9F6] text-[#57534E] hover:border-[#065F46]/40 hover:bg-[#ECFDF5]/60 hover:text-[#065F46]'
                )}
              >
                <Sparkles className="h-3 w-3 shrink-0 text-[#065F46]" />
                <span>{preset.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-[minmax(0,220px)_minmax(0,1fr)]">
        <div className="space-y-1.5">
          <Label htmlFor="swap-uni" className="text-xs text-[#57534E]">
            Trường Đại học
          </Label>
          <select
            id="swap-uni"
            value={universityCode}
            onChange={(e) =>
              onUniversityChange(e.target.value as HanoiUniversityCode)
            }
            className="flex h-11 w-full rounded-xl border border-[#D6D3CD] bg-white px-3 text-sm font-medium text-[#1C1917] transition-colors hover:border-[#A8A29E] focus:border-[#065F46] focus:ring-2 focus:ring-[#065F46]/15 focus:outline-none"
          >
            {HANOI_UNIVERSITIES.map((u) => (
              <option key={u.code} value={u.code}>
                {u.shortName}
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <Label htmlFor="swap-need" className="text-xs text-[#57534E]">
              Môn học kỳ tới bạn cần
            </Label>
            <span className="text-[11px] font-medium text-[#78716C] tabular-nums">
              {neededCodes.length}/10 môn
            </span>
          </div>

          <CourseCodeCombobox
            id="swap-need"
            universityCode={universityCode}
            selectedCodes={neededCodes}
            onChangeSelectedCodes={onNeededCodesChange}
            draft={neededDraft}
            onDraftChange={onNeededDraftChange}
            maxCourses={10}
            placeholder="Gõ tên môn (Giải tích 1), tiếng lóng (gt1) hoặc mã môn (MI1111)..."
            chipTone="emerald"
            ariaLabel="Môn học kỳ tới bạn cần"
          />
        </div>
      </div>

      <div className="border-t border-[#F0EEE9] pt-3">
        {!showOfferingBox ? (
          <button
            type="button"
            onClick={onShowOfferingBox}
            className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-medium text-[#065F46] hover:underline"
          >
            <ArrowLeftRight className="h-3.5 w-3.5" />
            Bạn có sách kỳ cũ muốn đổi chéo 1-1? Chọn thêm môn đang có
          </button>
        ) : (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <Label htmlFor="swap-offer" className="text-xs text-[#57534E]">
                Môn kỳ cũ bạn đang có để đổi chéo 1-1 (tùy chọn)
              </Label>
              <span className="text-[11px] font-medium text-[#78716C] tabular-nums">
                {offeringCodes.length}/10 môn
              </span>
            </div>
            <CourseCodeCombobox
              id="swap-offer"
              universityCode={universityCode}
              selectedCodes={offeringCodes}
              onChangeSelectedCodes={onOfferingCodesChange}
              draft={offeringDraft}
              onDraftChange={onOfferingDraftChange}
              maxCourses={10}
              placeholder="VD: Giải tích 2, pro192, MI1121..."
              chipPrefix="Đổi:"
              chipTone="stone"
              ariaLabel="Môn kỳ cũ bạn đang có để đổi chéo 1-1"
            />
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
        <p className="text-[11px] text-[#78716C]">
          Gõ tên môn, tiếng lóng (gt1, dstt, ctdl...) hoặc mã môn đều khớp — ưu tiên gom từ 1 đàn
          anh tại Safe-Spot.
        </p>
        <Button
          type="submit"
          disabled={!canSubmit || isPending}
          className="bg-[#065F46] text-white shadow-[0_1px_2px_rgba(6,95,70,0.2)] hover:bg-[#047857]"
        >
          {isPending ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Search className="h-4 w-4" />
          )}
          Tìm đàn anh gom sách
        </Button>
      </div>
    </form>
  );
}
