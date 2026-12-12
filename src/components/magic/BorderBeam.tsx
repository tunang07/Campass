import * as React from 'react';
import { cn } from '@/lib/utils';

export interface BorderBeamProps {
  className?: string;
  size?: number;
  duration?: number;
  borderWidth?: number;
  colorFrom?: string;
  colorTo?: string;
  delay?: number;
}

/**
 * Pure MagicUI BorderBeam — chỉ dùng tiết chế cho thẻ Combo Chuyển Trọ đang đếm ngược
 * và khung Huy hiệu Hộ Chiếu Uy Tín `.edu.vn`.
 */
export function BorderBeam({
  className,
  size = 180,
  duration = 11,
  borderWidth = 1.5,
  colorFrom = '#059669',
  colorTo = '#4F46E5',
  delay = 0,
}: BorderBeamProps): React.JSX.Element {
  return (
    <div
      aria-hidden="true"
      style={
        {
          '--beam-duration': `${duration}s`,
          padding: `${borderWidth}px`,
        } as React.CSSProperties
      }
      className={cn(
        'pointer-events-none absolute inset-0 rounded-[inherit] [mask-clip:padding-box,border-box] [mask-composite:intersect] [mask-image:linear-gradient(transparent,transparent),linear-gradient(#000,#000)]',
        className
      )}
    >
      <div
        className="animate-border-beam absolute aspect-square"
        style={
          {
            width: `${size}px`,
            offsetPath: 'rect(0 auto auto 0 round 16px)',
            background: `linear-gradient(to left, ${colorFrom}, ${colorTo}, transparent)`,
            animationDelay: `-${delay}s`,
          } as React.CSSProperties
        }
      />
    </div>
  );
}
