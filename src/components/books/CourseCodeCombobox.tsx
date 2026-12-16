'use client';

import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { X } from 'lucide-react';
import {
  getCourseByCode,
  resolveCourseInputToCode,
  type HanoiUniversityCode,
} from '@/lib/constants/academics';
import { cn } from '@/lib/utils';
import { buildCourseComboboxOptions } from '@/components/books/course-combobox-options';
import {
  CourseCodeSuggestionList,
  type CourseComboboxOptionItem,
} from '@/components/books/CourseCodeSuggestionList';

export interface CourseCodeComboboxProps {
  id: string;
  universityCode: HanoiUniversityCode;
  selectedCodes: string[];
  onChangeSelectedCodes: (nextCodes: string[]) => void;
  draft: string;
  onDraftChange: (nextDraft: string) => void;
  maxCourses?: number;
  placeholder?: string;
  chipPrefix?: string;
  chipTone?: 'emerald' | 'stone';
  ariaLabel?: string;
}

export function CourseCodeCombobox({
  id,
  universityCode,
  selectedCodes,
  onChangeSelectedCodes,
  draft,
  onDraftChange,
  maxCourses = 10,
  placeholder = 'Gõ tên môn (Giải tích 1), tiếng lóng (gt1) hoặc mã môn (MI1111)...',
  chipPrefix,
  chipTone = 'emerald',
  ariaLabel = 'Chọn mã môn học phần',
}: CourseCodeComboboxProps): React.JSX.Element {
  const listboxId = useId();
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [isOpen, setIsOpen] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(0);

  const isAtLimit = selectedCodes.length >= maxCourses;

  const options = useMemo(
    () =>
      buildCourseComboboxOptions({
        draft,
        universityCode,
        selectedCodes,
      }),
    [draft, universityCode, selectedCodes]
  );

  const safeHighlightedIndex =
    options.length > 0 ? Math.min(highlightedIndex, options.length - 1) : -1;

  useEffect(() => {
    const handlePointerDownOutside = (event: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDownOutside);
    return () => {
      document.removeEventListener('mousedown', handlePointerDownOutside);
    };
  }, []);

  const appendCodes = (rawCodes: string[]) => {
    const next = [...selectedCodes];
    const seen = new Set(next);

    for (const raw of rawCodes) {
      if (next.length >= maxCourses) break;
      const resolved = resolveCourseInputToCode(raw, universityCode);
      if (resolved && !seen.has(resolved)) {
        seen.add(resolved);
        next.push(resolved);
      }
    }

    onChangeSelectedCodes(next);
    onDraftChange('');
    setHighlightedIndex(0);
    setIsOpen(false);
  };

  const selectOption = (opt: CourseComboboxOptionItem) => {
    if (isAtLimit) return;
    if (!selectedCodes.includes(opt.code)) {
      onChangeSelectedCodes([...selectedCodes, opt.code]);
    }
    onDraftChange('');
    setHighlightedIndex(0);
    setIsOpen(false);
    if (selectedCodes.length + 1 < maxCourses) {
      inputRef.current?.focus();
    }
  };

  const removeCode = (codeToRemove: string) => {
    onChangeSelectedCodes(selectedCodes.filter((c) => c !== codeToRemove));
    inputRef.current?.focus();
  };

  const commitDraftValue = (rawValue: string) => {
    if (isAtLimit) return;
    const trimmed = rawValue.trim();
    if (!trimmed) return;

    if (
      safeHighlightedIndex >= 0 &&
      options[safeHighlightedIndex] &&
      !trimmed.includes(',') &&
      !trimmed.includes(';')
    ) {
      selectOption(options[safeHighlightedIndex]!);
      return;
    }

    const parts = trimmed
      .split(/[,;\n]+/)
      .map((p) => p.trim())
      .filter(Boolean);
    if (parts.length > 0) appendCodes(parts);
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value;
    if (val.includes(',')) {
      const segments = val.split(',');
      const trailing = segments.pop() ?? '';
      const toCommit = segments.map((s) => s.trim()).filter(Boolean);
      if (toCommit.length > 0) appendCodes(toCommit);
      onDraftChange(trailing);
      setIsOpen(trailing.trim().length > 0);
      setHighlightedIndex(0);
      return;
    }
    onDraftChange(val);
    setIsOpen(true);
    setHighlightedIndex(0);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!isOpen) {
        setIsOpen(true);
        setHighlightedIndex(0);
      } else if (options.length > 0) {
        setHighlightedIndex((prev) => (prev + 1) % options.length);
      }
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (!isOpen) {
        setIsOpen(true);
        setHighlightedIndex(Math.max(0, options.length - 1));
      } else if (options.length > 0) {
        setHighlightedIndex(
          (prev) => (prev - 1 + options.length) % options.length
        );
      }
      return;
    }
    if (e.key === 'Escape') {
      if (isOpen) {
        e.preventDefault();
        setIsOpen(false);
      }
      return;
    }
    if (e.key === 'Enter' || e.key === ',') {
      if (draft.trim().length > 0) {
        e.preventDefault();
        commitDraftValue(draft);
      } else if (
        e.key === 'Enter' &&
        isOpen &&
        safeHighlightedIndex >= 0 &&
        options[safeHighlightedIndex]
      ) {
        e.preventDefault();
        selectOption(options[safeHighlightedIndex]!);
      }
      return;
    }
    if (
      e.key === 'Backspace' &&
      draft.length === 0 &&
      selectedCodes.length > 0
    ) {
      e.preventDefault();
      onChangeSelectedCodes(selectedCodes.slice(0, -1));
    }
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    const pasted = e.clipboardData.getData('text');
    if (pasted && /[,;\n]/.test(pasted)) {
      e.preventDefault();
      appendCodes(
        pasted
          .split(/[,;\n]+/)
          .map((p) => p.trim())
          .filter(Boolean)
      );
    }
  };

  const chipStyle =
    chipTone === 'emerald'
      ? 'border-[#A7F3D0] bg-[#ECFDF5] text-[#065F46]'
      : 'border-[#E7E5E0] bg-[#F5F4F0] text-[#1C1917]';
  const chipRemoveHover =
    chipTone === 'emerald'
      ? 'text-[#047857] hover:bg-[#D1FAE5] hover:text-[#064E3B]'
      : 'text-[#57534E] hover:bg-[#E7E5E0] hover:text-[#1C1917]';

  return (
    <div ref={containerRef} className="relative">
      <div
        onClick={() => {
          if (!isAtLimit) {
            inputRef.current?.focus();
            setIsOpen(true);
          }
        }}
        className={cn(
          'flex min-h-11 w-full cursor-text flex-wrap items-center gap-1.5 rounded-xl border bg-white px-2.5 py-1.5 transition-all',
          isOpen
            ? 'border-[#065F46] ring-2 ring-[#065F46]/15'
            : 'border-[#D6D3CD] hover:border-[#A8A29E]',
          isAtLimit && 'bg-[#FAF9F6]'
        )}
      >
        {selectedCodes.map((code) => {
          const matchedCourse = getCourseByCode(code, universityCode);
          return (
            <span
              key={code}
              title={
                matchedCourse
                  ? `${matchedCourse.code} — ${matchedCourse.name}`
                  : code
              }
              className={cn(
                'inline-flex max-w-full items-center gap-1 rounded-lg border px-2 py-0.5 text-xs font-medium',
                chipStyle
              )}
            >
              {chipPrefix ? (
                <span className="text-[11px] font-normal opacity-75">
                  {chipPrefix}
                </span>
              ) : null}
              <span className="font-mono font-semibold">{code}</span>
              {matchedCourse ? (
                <span className="hidden max-w-[140px] truncate text-[11px] font-normal opacity-80 sm:inline">
                  · {matchedCourse.name}
                </span>
              ) : null}
              <button
                type="button"
                aria-label={`Xóa môn ${code}`}
                onClick={(e) => {
                  e.stopPropagation();
                  removeCode(code);
                }}
                className={cn(
                  'ml-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-sm transition-colors cursor-pointer',
                  chipRemoveHover
                )}
              >
                <X className="h-3 w-3" />
              </button>
            </span>
          );
        })}

        <input
          ref={inputRef}
          id={id}
          type="text"
          role="combobox"
          aria-label={ariaLabel}
          aria-expanded={isOpen && !isAtLimit}
          aria-controls={listboxId}
          aria-autocomplete="list"
          aria-activedescendant={
            isOpen && safeHighlightedIndex >= 0
              ? `${listboxId}-opt-${safeHighlightedIndex}`
              : undefined
          }
          disabled={isAtLimit}
          value={draft}
          onFocus={() => {
            if (
              !isAtLimit &&
              (draft.trim().length > 0 || selectedCodes.length === 0)
            ) {
              setIsOpen(true);
            }
          }}
          onChange={handleInputChange}
          onKeyDown={handleKeyDown}
          onPaste={handlePaste}
          placeholder={
            isAtLimit
              ? `Đã đạt tối đa ${maxCourses}/${maxCourses} môn`
              : selectedCodes.length === 0
                ? placeholder
                : `Thêm môn khác (còn ${maxCourses - selectedCodes.length} môn)...`
          }
          autoComplete="off"
          className="min-w-[150px] flex-1 bg-transparent py-1 text-sm text-[#1C1917] placeholder:text-[#78716C] focus:outline-none disabled:cursor-not-allowed"
        />
      </div>

      {isOpen && !isAtLimit ? (
        <CourseCodeSuggestionList
          listboxId={listboxId}
          draft={draft}
          universityCode={universityCode}
          options={options}
          safeHighlightedIndex={safeHighlightedIndex}
          onHighlight={setHighlightedIndex}
          onSelect={selectOption}
        />
      ) : null}
    </div>
  );
}
