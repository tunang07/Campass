'use client';

import * as React from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { cn } from '@/lib/utils';

/**
 * Pure MagicUI BlurFade — stagger cực nhẹ (index * 0.03, tối đa 0.2s) cho danh sách thẻ sản phẩm.
 */
export function BlurFade({
  children,
  className,
  delay = 0,
  yOffset = 8,
}: {
  children: React.ReactNode;
  className?: string;
  delay?: number;
  yOffset?: number;
}): React.JSX.Element {
  const prefersReducedMotion = useReducedMotion();
  const cappedDelay = Math.min(Math.max(delay, 0), 0.2);

  if (prefersReducedMotion) {
    return <div className={className}>{children}</div>;
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: yOffset, filter: 'blur(3px)' }}
      animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
      transition={{
        delay: cappedDelay,
        duration: 0.28,
        ease: [0.22, 1, 0.36, 1],
      }}
      className={cn(className)}
    >
      {children}
    </motion.div>
  );
}
