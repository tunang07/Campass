'use client';

import React from 'react';
import { motion } from 'motion/react';
import { Heart } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useCamPassStore } from '@/components/shared/CamPassInteractiveContext';

export function FavoriteHeartButton({
  listingId,
  listingTitle,
  className,
}: {
  listingId: string;
  listingTitle: string;
  className?: string;
}): React.JSX.Element {
  const { savedListingIds, toggleSaveListing } = useCamPassStore();
  const saved = savedListingIds.includes(listingId);

  const handleToggle = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.preventDefault();
    e.stopPropagation();
    toggleSaveListing(listingId, listingTitle);
  };

  return (
    <motion.button
      type="button"
      onClick={handleToggle}
      whileTap={{ scale: 0.82 }}
      animate={saved ? { scale: [1, 1.24, 1] } : { scale: 1 }}
      transition={{ type: 'spring', stiffness: 450, damping: 20 }}
      aria-label={saved ? 'Bỏ lưu tin này' : 'Lưu tin để xem lại'}
      aria-pressed={saved}
      className={cn(
        'inline-flex h-9 w-9 items-center justify-center rounded-full border border-white/50 bg-white/85 text-slate-700 shadow-xs backdrop-blur-md transition-colors hover:bg-white cursor-pointer',
        saved && 'text-rose-600',
        className
      )}
    >
      <Heart
        className={cn(
          'h-4 w-4 transition-colors',
          saved ? 'fill-rose-500 text-rose-500' : 'text-slate-700'
        )}
        strokeWidth={2}
      />
    </motion.button>
  );
}
