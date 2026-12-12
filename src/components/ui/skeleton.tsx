import * as React from 'react';
import { cn } from '@/lib/utils';

export function Skeleton({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>): React.JSX.Element {
  return (
    <div
      className={cn('animate-pulse rounded-lg bg-slate-200/75', className)}
      {...props}
    />
  );
}

/**
 * Skeleton khớp hình học 1:1 với ListingCard (aspect-square + min-h-[40px] title + price + meta)
 * nhằm loại bỏ hoàn toàn hiện tượng nhảy khung hình (CLS).
 */
export function ListingCardSkeleton(): React.JSX.Element {
  return (
    <div
      aria-hidden="true"
      className="flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-white"
    >
      <Skeleton className="aspect-square w-full rounded-none" />
      <div className="flex flex-1 flex-col justify-between gap-2 p-2.5 sm:p-3">
        <div className="min-h-[40px] space-y-1.5">
          <Skeleton className="h-4 w-full rounded" />
          <Skeleton className="h-4 w-3/4 rounded" />
        </div>
        <div className="space-y-1.5">
          <Skeleton className="h-6 w-24 rounded-md" />
          <div className="flex items-center justify-between gap-2">
            <Skeleton className="h-3.5 w-28 rounded" />
            <Skeleton className="h-3.5 w-3.5 rounded-full" />
          </div>
        </div>
      </div>
    </div>
  );
}

export function ListingGridSkeleton({
  count = 10,
}: {
  count?: number;
}): React.JSX.Element {
  return (
    <div className="grid grid-cols-2 gap-2.5 sm:gap-3.5 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
      {Array.from({ length: count }).map((_, index) => (
        <ListingCardSkeleton key={index} />
      ))}
    </div>
  );
}
