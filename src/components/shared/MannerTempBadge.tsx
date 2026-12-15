'use client';

import React from 'react';
import { Flame, Thermometer, TriangleAlert } from 'lucide-react';
import { cn } from '@/lib/utils';

export function MannerTempBadge({
  celsius,
  size = 'sm',
  className,
}: {
  celsius: number | string | null | undefined;
  size?: 'xs' | 'sm' | 'md';
  className?: string;
}): React.JSX.Element {
  const numeric =
    typeof celsius === 'number'
      ? celsius
      : celsius !== null && celsius !== undefined
        ? Number(celsius)
        : 36.5;
  const safeValue = Number.isFinite(numeric) ? numeric : 36.5;
  const formatted = `${safeValue.toFixed(1)}°C`;

  const tier: 'low' | 'normal' | 'warm' =
    safeValue < 34.0 ? 'low' : safeValue >= 38.0 ? 'warm' : 'normal';

  const toneClass =
    tier === 'low'
      ? 'border-red-200 bg-red-50 text-red-700'
      : tier === 'warm'
        ? 'border-orange-200 bg-orange-50 text-orange-700'
        : 'border-emerald-200/80 bg-[#ECFDF5] text-[#047857]';

  const sizeClass =
    size === 'xs'
      ? 'px-1.5 py-0.5 text-[10px] gap-0.5'
      : size === 'md'
        ? 'px-2.5 py-1 text-xs gap-1.5'
        : 'px-2 py-0.5 text-[11px] gap-1';

  const iconClass =
    size === 'xs'
      ? 'h-2.5 w-2.5'
      : size === 'md'
        ? 'h-3.5 w-3.5'
        : 'h-3 w-3';

  return (
    <span
      title={
        tier === 'low'
          ? 'Nhiệt độ uy tín thấp (< 34.0°C) — hạn chế nhận đồ tặng 0đ'
          : tier === 'warm'
            ? 'Thành viên giao dịch tích cực, đúng hẹn (>= 38.0°C)'
            : 'Nhiệt độ uy tín cộng đồng CamPass (mốc chuẩn 36.5°C)'
      }
      className={cn(
        'inline-flex shrink-0 items-center rounded-full border font-bold tabular-nums',
        toneClass,
        sizeClass,
        className
      )}
    >
      {tier === 'low' ? (
        <TriangleAlert className={iconClass} />
      ) : tier === 'warm' ? (
        <Flame className={iconClass} />
      ) : (
        <Thermometer className={iconClass} />
      )}
      <span>{formatted}</span>
    </span>
  );
}
