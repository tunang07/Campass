'use client';

import * as React from 'react';
import { useInView, useMotionValue, useReducedMotion, useSpring } from 'motion/react';
import { cn } from '@/lib/utils';

/**
 * Pure MagicUI NumberTicker — dùng cho bộ đếm tin đăng hoạt động & số món tặng 0đ.
 * Bắt buộc gắn `tabular-nums` chống giật số ngang và tôn trọng `prefers-reduced-motion`.
 */
export function NumberTicker({
  value,
  direction = 'up',
  delay = 0,
  className,
}: {
  value: number;
  direction?: 'up' | 'down';
  delay?: number;
  className?: string;
}): React.JSX.Element {
  const ref = React.useRef<HTMLSpanElement | null>(null);
  const prefersReducedMotion = useReducedMotion();
  const motionValue = useMotionValue(direction === 'down' ? value : 0);
  const springValue = useSpring(motionValue, {
    damping: 45,
    stiffness: 180,
  });
  const isInView = useInView(ref, { once: true, margin: '0px' });

  React.useEffect(() => {
    if (!isInView) return;
    if (prefersReducedMotion) {
      motionValue.set(value);
      return;
    }
    const timer = window.setTimeout(() => {
      motionValue.set(direction === 'down' ? 0 : value);
    }, delay * 1000);
    return () => window.clearTimeout(timer);
  }, [isInView, delay, value, direction, motionValue, prefersReducedMotion]);

  React.useEffect(() => {
    return springValue.on('change', (latest) => {
      if (ref.current) {
        ref.current.textContent = Intl.NumberFormat('vi-VN').format(
          Math.round(latest)
        );
      }
    });
  }, [springValue]);

  return (
    <span ref={ref} className={cn('inline-block tabular-nums', className)}>
      {Intl.NumberFormat('vi-VN').format(value)}
    </span>
  );
}
