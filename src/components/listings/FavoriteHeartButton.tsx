'use client';

import React, { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import { Heart } from 'lucide-react';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';

const SAVED_KEY = 'campass:saved-listings:v1';

function readSavedSet(): Set<string> {
  if (typeof window === 'undefined') return new Set();
  try {
    const raw = window.localStorage.getItem(SAVED_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((x): x is string => typeof x === 'string'));
  } catch {
    return new Set();
  }
}

function writeSavedSet(set: Set<string>): void {
  try {
    window.localStorage.setItem(SAVED_KEY, JSON.stringify(Array.from(set).slice(0, 100)));
  } catch {
    // Ignore storage error
  }
}

export function FavoriteHeartButton({
  listingId,
  listingTitle,
  className,
}: {
  listingId: string;
  listingTitle: string;
  className?: string;
}): React.JSX.Element {
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    setSaved(readSavedSet().has(listingId));
  }, [listingId]);

  const handleToggle = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.preventDefault();
    e.stopPropagation();

    const nextSaved = !saved;
    setSaved(nextSaved);

    const set = readSavedSet();
    if (nextSaved) {
      set.add(listingId);
      toast.success(`Đã lưu "${listingTitle.slice(0, 38)}" vào danh sách quan tâm`);
    } else {
      set.delete(listingId);
    }
    writeSavedSet(set);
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
        className={cn('h-4 w-4 transition-colors', saved ? 'fill-rose-500 text-rose-500' : 'text-slate-700')}
        strokeWidth={2}
      />
    </motion.button>
  );
}
