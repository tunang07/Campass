'use client';

import React from 'react';
import { BookOpen, CornerDownLeft, Plus, Search } from 'lucide-react';
import {
  getUniversityLabel,
  type HanoiUniversityCode,
} from '@/lib/constants/academics';
import { cn } from '@/lib/utils';

export interface CourseComboboxOptionItem {
  kind: 'catalog' | 'custom';
  code: string;
  name: string;
  universityCode?: HanoiUniversityCode;
  matchedAlias?: string | null;
  termHint?: string;
}

export function CourseCodeSuggestionList({
  listboxId,
  draft,
  universityCode,
  options,
  safeHighlightedIndex,
  onHighlight,
  onSelect,
}: {
  listboxId: string;
  draft: string;
  universityCode: HanoiUniversityCode;
  options: readonly CourseComboboxOptionItem[];
  safeHighlightedIndex: number;
  onHighlight: (index: number) => void;
  onSelect: (opt: CourseComboboxOptionItem) => void;
}): React.JSX.Element {
  return (
    <div
      id={listboxId}
      role="listbox"
      aria-label="Gợi ý mã học phần"
      className="absolute left-0 right-0 z-40 mt-1.5 overflow-hidden rounded-xl border border-[#E7E5E0] bg-white shadow-[0_12px_32px_rgba(28,25,23,0.12)]"
    >
      <div className="flex items-center justify-between border-b border-[#F0EEE9] bg-[#FAF9F6] px-3 py-1.5 text-[11px] font-medium text-[#57534E]">
        <span className="inline-flex items-center gap-1.5">
          {draft.trim() ? (
            <>
              <Search className="h-3 w-3 text-[#065F46]" />
              Gợi ý khớp cho &ldquo;{draft.trim()}&rdquo;
            </>
          ) : (
            <>
              <BookOpen className="h-3 w-3 text-[#065F46]" />
              Môn phổ biến tại {getUniversityLabel(universityCode)}
            </>
          )}
        </span>
        <span className="hidden items-center gap-1 text-[10px] text-[#78716C] sm:inline-flex">
          <CornerDownLeft className="h-3 w-3" />
          Enter hoặc , để chọn
        </span>
      </div>

      {options.length === 0 ? (
        <div className="px-3.5 py-4 text-center text-xs text-[#78716C]">
          Không tìm thấy tên môn phù hợp — bạn vẫn có thể nhập trực tiếp mã môn (VD: MI1111) rồi
          nhấn Enter.
        </div>
      ) : (
        <ul className="max-h-64 overflow-y-auto py-1">
          {options.map((opt, index) => {
            const isActive = index === safeHighlightedIndex;
            const isDifferentUni =
              opt.universityCode &&
              universityCode !== 'OTHER' &&
              opt.universityCode !== universityCode;

            return (
              <li
                key={`${opt.kind}-${opt.code}-${opt.universityCode ?? 'custom'}`}
                id={`${listboxId}-opt-${index}`}
                role="option"
                aria-selected={isActive}
                onMouseEnter={() => onHighlight(index)}
                onMouseDown={(e) => {
                  e.preventDefault();
                  onSelect(opt);
                }}
                className={cn(
                  'flex cursor-pointer items-center justify-between gap-2.5 px-3 py-2 text-left transition-colors',
                  isActive ? 'bg-[#F0FDF4]' : 'hover:bg-[#FAF9F6]'
                )}
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  {opt.kind === 'custom' ? (
                    <span className="inline-flex h-6 items-center gap-1 rounded-md border border-dashed border-[#065F46] bg-[#ECFDF5] px-2 font-mono text-xs font-semibold text-[#065F46]">
                      <Plus className="h-3 w-3" />
                      {opt.code}
                    </span>
                  ) : (
                    <span
                      className={cn(
                        'inline-flex shrink-0 items-center rounded-md px-2 py-0.5 font-mono text-xs font-semibold',
                        isActive
                          ? 'bg-[#065F46] text-white'
                          : 'bg-[#F5F4F0] text-[#1C1917]'
                      )}
                    >
                      {opt.code}
                    </span>
                  )}

                  <div className="min-w-0">
                    <p className="truncate text-xs font-semibold text-[#1C1917]">
                      {opt.name}
                    </p>
                    {opt.matchedAlias || opt.termHint ? (
                      <p className="truncate text-[11px] text-[#78716C]">
                        {opt.matchedAlias
                          ? `Khớp từ khóa "${opt.matchedAlias}"`
                          : null}
                        {opt.matchedAlias && opt.termHint ? ' • ' : null}
                        {opt.termHint ?? null}
                      </p>
                    ) : null}
                  </div>
                </div>

                {isDifferentUni && opt.universityCode ? (
                  <span className="shrink-0 rounded-md border border-[#E7E5E0] bg-[#FAF9F6] px-1.5 py-0.5 text-[10px] font-medium text-[#57534E]">
                    {opt.universityCode}
                  </span>
                ) : opt.kind === 'catalog' ? (
                  <span className="shrink-0 text-[11px] font-medium text-[#065F46] opacity-80">
                    + Chọn
                  </span>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
