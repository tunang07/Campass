'use client';

import React from 'react';
import { Heart } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useSavedItems } from '@/components/shared/SavedItemsContext';

export function FavoriteHeartButton({
  listingId,
  listingTitle,
  className,
}: {
  listingId: string;
  listingTitle: string;
  className?: string;
}): React.JSX.Element {
  const { isSaved, toggleSave } = useSavedItems();
  const saved = isSaved(listingId);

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
        'relative inline-flex h-9 w-9 items-center justify-center rounded-full border border-slate-200/80 bg-white/95 text-slate-700 shadow-sm transition-colors hover:bg-white hover:text-slate-900 cursor-pointer before:absolute before:-inset-1.5 sm:before:inset-0',
        saved && 'text-rose-600 hover:text-rose-700',
        className
      )}
    >
      <Heart
        className={cn(
          'h-4 w-4 transition-colors',
          saved ? 'fill-rose-500 text-rose-500' : 'text-slate-700'
        )}
        strokeWidth={1.9}
      />
    </button>
  );
}
