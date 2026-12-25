'use client';

import React from 'react';
import { Heart } from 'lucide-react';
import { cn } from '@/lib/utils';
import {
  useIsListingSaved,
  useSavedItemsToggle,
} from '@/components/shared/SavedItemsContext';

export function FavoriteHeartButton({
  listingId,
  listingTitle,
  className,
}: {
  listingId: string;
  listingTitle: string;
  className?: string;
}): React.JSX.Element {
  const saved = useIsListingSaved(listingId);
  const toggleSave = useSavedItemsToggle();

  const handleToggle = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.preventDefault();
    e.stopPropagation();
    toggleSave(listingId, listingTitle);
  };

  return (
    <button
      type="button"
      onClick={handleToggle}
      aria-label={saved ? 'Bỏ lưu tin này' : 'Lưu tin để xem lại'}
      aria-pressed={saved}
      className={cn(
        'relative inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border border-[#E7E5E0]/90 bg-white/90 text-[#57534E] shadow-[0_1px_2px_rgba(28,25,23,0.08)] backdrop-blur-sm transition-colors hover:bg-white hover:text-[#1C1917] before:absolute before:-inset-1.5 sm:before:inset-0',
        saved && 'border-rose-200/90 bg-white text-rose-600 hover:text-rose-700',
        className
      )}
    >
      <Heart
        className={cn(
          'h-4 w-4 transition-colors',
          saved ? 'fill-rose-500 text-rose-500' : 'text-[#57534E]'
        )}
        strokeWidth={1.85}
      />
    </button>
  );
}
