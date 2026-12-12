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
        'inline-flex h-8 w-8 items-center justify-center rounded-full border border-black/10 bg-white/90 text-zinc-600 transition-colors hover:bg-white hover:text-zinc-900 cursor-pointer',
        saved && 'text-rose-600 hover:text-rose-700',
        className
      )}
    >
      <Heart
        className={cn(
          'h-4 w-4 transition-colors',
          saved ? 'fill-rose-500 text-rose-500' : 'text-zinc-700'
        )}
        strokeWidth={1.85}
      />
    </button>
  );
}
