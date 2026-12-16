'use client';

import React, { useEffect, useState } from 'react';
import { Clock, Flame } from 'lucide-react';
import { cn } from '@/lib/utils';

interface RemainingParts {
  expired: boolean;
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
}

function computeParts(deadlineIso: string, nowMs: number): RemainingParts {
  const diffMs = new Date(deadlineIso).getTime() - nowMs;
  if (Number.isNaN(diffMs) || diffMs <= 0) {
    return { expired: true, days: 0, hours: 0, minutes: 0, seconds: 0 };
  }
  const days = Math.floor(diffMs / (24 * 3600 * 1000));
  const hours = Math.floor((diffMs % (24 * 3600 * 1000)) / (3600 * 1000));
  const minutes = Math.floor((diffMs % (3600 * 1000)) / (60 * 1000));
  const seconds = Math.floor((diffMs % (60 * 1000)) / 1000);
  return { expired: false, days, hours, minutes, seconds };
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function MoveOutCountdown({
  deadlineIso,
  variant = 'compact',
  className,
}: {
  deadlineIso: string;
  variant?: 'compact' | 'hero';
  className?: string;
}): React.JSX.Element {
  // Hydration-safe: only tick after mount to prevent SSR/CSR mismatch
  const [nowMs, setNowMs] = useState<number | null>(null);

  useEffect(() => {
    setNowMs(Date.now());
    const interval = window.setInterval(
      () => setNowMs(Date.now()),
      variant === 'hero' ? 1000 : 30000
    );
    return () => window.clearInterval(interval);
  }, [deadlineIso, variant]);

  const parts = nowMs !== null ? computeParts(deadlineIso, nowMs) : null;

  if (variant === 'hero') {
    if (parts?.expired) {
      return (
        <div
          className={cn(
            'inline-flex items-center gap-2 rounded-2xl border border-orange-200 bg-orange-50 px-4 py-2.5 text-xs font-bold text-[#EA580C]',
            className
          )}
        >
          <Clock className="h-4 w-4" />
          <span>Đã đến hạn trả phòng — Liên hệ chủ phòng để hỏi món còn lại</span>
        </div>
      );
    }

    const blocks = [
      { value: parts ? pad2(parts.days) : '--', label: 'Ngày' },
      { value: parts ? pad2(parts.hours) : '--', label: 'Giờ' },
      { value: parts ? pad2(parts.minutes) : '--', label: 'Phút' },
      { value: parts ? pad2(parts.seconds) : '--', label: 'Giây' },
    ];

    return (
      <div className={cn('space-y-2', className)}>
        <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[#EA580C]">
          <Flame className="h-3.5 w-3.5" />
          <span>Đếm ngược ngày trả phòng</span>
        </div>
        <div className="flex items-center gap-1.5 sm:gap-2">
          {blocks.map((block, index) => (
            <React.Fragment key={block.label}>
              <div className="flex min-w-[54px] flex-col items-center justify-center rounded-xl bg-gradient-to-br from-[#F97316] to-[#EA580C] px-2.5 py-2 text-white shadow-[0_4px_12px_rgba(234,88,12,0.22)] sm:min-w-[64px]">
                <span className="text-lg font-bold leading-none tabular-nums sm:text-xl">
                  {block.value}
                </span>
                <span className="mt-1 text-[10px] font-medium text-orange-100">
                  {block.label}
                </span>
              </div>
              {index < blocks.length - 1 ? (
                <span
                  aria-hidden="true"
                  className="text-base font-bold text-orange-400"
                >
                  :
                </span>
              ) : null}
            </React.Fragment>
          ))}
        </div>
      </div>
    );
  }

  // Compact variant for Bundle Cards & Profile — tông ấm mộc mạc
  return (
    <div
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border border-[#FDE68A] bg-[#FFFBEB] px-2.5 py-1 text-[11px] font-semibold text-[#B45309] tabular-nums',
        className
      )}
    >
      <Clock className="h-3 w-3 shrink-0 text-[#B45309]" />
      <span>
        {parts === null
          ? 'Đang đếm ngược trả phòng...'
          : parts.expired
            ? 'Đã tới hạn trả phòng'
            : `Còn ${pad2(parts.days)} ngày : ${pad2(parts.hours)} giờ`}
      </span>
    </div>
  );
}
