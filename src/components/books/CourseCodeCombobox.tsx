'use client';

import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { BookOpen, CornerDownLeft, Plus, Search, X } from 'lucide-react';
import {
  getCourseByCode,
  getUniversityLabel,
  normalizeCourseCode,
  resolveCourseInputToCode,
  searchHanoiCourses,
  type HanoiCourseMatchResult,
  type HanoiUniversityCode,
} from '@/lib/constants/academics';
import { cn } from '@/lib/utils';

interface ComboboxOptionItem {
  kind: 'catalog' | 'custom';
  code: string;
  name: string;
  universityCode?: HanoiUniversityCode;
  matchedAlias?: string | null;
  termHint?: string;
}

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

  const catalogMatches: HanoiCourseMatchResult[] = useMemo(
    () =>
      searchHanoiCourses({
        query: draft,
        universityCode,
        excludeCodes: selectedCodes,
        limit: 7,
      }),
    [draft, universityCode, selectedCodes]
  );

  const options: ComboboxOptionItem[] = useMemo(() => {
    const items: ComboboxOptionItem[] = catalogMatches.map((m) => ({
      kind: 'catalog',
      code: m.course.code,
      name: m.course.name,
      universityCode: m.course.universityCode,
      matchedAlias: m.matchedAlias,
      termHint: m.course.termHint,
    }));

    const trimmed = draft.trim();
    if (trimmed) {
      const normalizedCustom = normalizeCourseCode(trimmed);
      const alreadySelected = normalizedCustom
        ? selectedCodes.includes(normalizedCustom)
        : false;
      const alreadyInCatalog = normalizedCustom
        ? items.some((it) => it.code === normalizedCustom)
        : false;

      if (
        normalizedCustom &&
        !alreadySelected &&
        !alreadyInCatalog &&
        /[0-9]/.test(normalizedCustom)
      ) {
        items.push({
          kind: 'custom',
          code: normalizedCustom,
          name: `Thêm mã môn tự nhập "${normalizedCustom}"`,
        });
      } else if (
        normalizedCustom &&
        !alreadySelected &&
        !alreadyInCatalog &&
        items.length === 0
      ) {
        items.push({
          kind: 'custom',
          code: normalizedCustom,
          name: `Thêm mã môn "${normalizedCustom}"`,
        });
      }
    }

    return items;
  }, [catalogMatches, draft, selectedCodes]);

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

  const selectOption = (opt: ComboboxOptionItem) => {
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
    if (parts.length > 0) {
      appendCodes(parts);
    }
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value;
    // Nếu người dùng gõ dấu phẩy (kể cả trên bàn phím di động không phát keydown chuẩn)
    if (val.includes(',')) {
      const segments = val.split(',');
      const trailing = segments.pop() ?? '';
      const toCommit = segments.map((s) => s.trim()).filter(Boolean);
      if (toCommit.length > 0) {
        appendCodes(toCommit);
      }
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

    if (e.key === 'Backspace' && draft.length === 0 && selectedCodes.length > 0) {
      e.preventDefault();
      onChangeSelectedCodes(selectedCodes.slice(0, -1));
    }
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    const pasted = e.clipboardData.getData('text');
    if (pasted && /[,;\n]/.test(pasted)) {
      e.preventDefault();
      const parts = pasted
        .split(/[,;\n]+/)
        .map((p) => p.trim())
        .filter(Boolean);
      appendCodes(parts);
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
            if (!isAtLimit && (draft.trim().length > 0 || selectedCodes.length === 0)) {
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

      {/* Dropdown gợi ý môn học thông minh */}
      {isOpen && !isAtLimit ? (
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
              Không tìm thấy tên môn phù hợp — bạn vẫn có thể nhập trực tiếp mã môn (VD: MI1111) rồi nhấn Enter.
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
                    onMouseEnter={() => setHighlightedIndex(index)}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      selectOption(opt);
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
      ) : null}
    </div>
  );
}
