'use client';

import React, { useEffect, useId, useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';
import { cn } from '@/lib/utils';

export function CustomRadioDot({
  checked,
}: {
  checked: boolean;
}): React.JSX.Element {
  return (
    <span
      aria-hidden="true"
      className={cn(
        'flex h-4 w-4 shrink-0 items-center justify-center rounded-full border transition-colors',
        checked
          ? 'border-[#065F46] bg-[#065F46]'
          : 'border-[#D6D3CD] bg-white group-hover:border-[#A8A29E]'
      )}
    >
      {checked ? <span className="h-1.5 w-1.5 rounded-full bg-white" /> : null}
    </span>
  );
}

export function CustomCheckboxBox({
  checked,
}: {
  checked: boolean;
}): React.JSX.Element {
  return (
    <span
      aria-hidden="true"
      className={cn(
        'flex h-4 w-4 shrink-0 items-center justify-center rounded-[5px] border transition-colors',
        checked
          ? 'border-[#065F46] bg-[#065F46] text-white'
          : 'border-[#D6D3CD] bg-white text-transparent group-hover:border-[#A8A29E]'
      )}
    >
      <Check className="h-3 w-3" strokeWidth={2.5} />
    </span>
  );
}

export function FilterAccordionSection({
  title,
  defaultOpen = false,
  hasActiveValue = false,
  activeBadge,
  children,
}: {
  title: string;
  defaultOpen?: boolean;
  hasActiveValue?: boolean;
  activeBadge?: string;
  children: React.ReactNode;
}): React.JSX.Element {
  const [open, setOpen] = useState(defaultOpen || hasActiveValue);
  const contentId = useId();

  useEffect(() => {
    if (hasActiveValue) {
      setOpen(true);
    }
  }, [hasActiveValue]);

  return (
    <div className="border-t border-[#E7E5E0] pt-2.5">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={contentId}
        onClick={() => setOpen((prev) => !prev)}
        className="flex w-full cursor-pointer items-center justify-between gap-2 py-0.5 text-left transition-colors hover:text-[#065F46]"
      >
        <span className="flex min-w-0 items-center gap-1.5">
          <span className="text-xs font-semibold text-[#1C1917]">{title}</span>
          {hasActiveValue && !open ? (
            <span className="truncate rounded-full bg-[#ECFDF5] px-1.5 py-0.5 text-[10px] font-medium text-[#065F46]">
              {activeBadge ?? 'Đang lọc'}
            </span>
          ) : null}
        </span>
        <ChevronDown
          className={cn(
            'h-3.5 w-3.5 shrink-0 text-[#78716C] transition-transform duration-200',
            open && 'rotate-180 text-[#1C1917]'
          )}
          strokeWidth={1.85}
        />
      </button>

      {open ? (
        <div id={contentId} className="pt-1.5">
          {children}
        </div>
      ) : null}
    </div>
  );
}
