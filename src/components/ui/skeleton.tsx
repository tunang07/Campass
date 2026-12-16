import * as React from 'react';
import { cn } from '@/lib/utils';

export function Skeleton({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>): React.JSX.Element {
  return (
    <div
      className={cn('animate-pulse rounded-lg bg-[#EFEDE7]', className)}
      {...props}
    />
  );
}

/**
 * Skeleton khớp hình học 1:1 với ListingCard (aspect-[4/3] + p-3.5 + 2-line title + price + 2-row footer)
 * nhằm loại bỏ hoàn toàn hiện tượng nhảy khung hình (CLS).
 */
export function ListingCardSkeleton(): React.JSX.Element {
  return (
    <div
      aria-hidden="true"
      className="flex flex-col overflow-hidden rounded-xl border border-[#E7E5E0] bg-white"
    >
      <Skeleton className="aspect-[4/3] w-full rounded-none rounded-t-xl" />
      <div className="flex flex-1 flex-col gap-2 p-3.5">
        <div className="min-h-[2.5rem] space-y-1.5">
          <Skeleton className="h-4 w-full rounded" />
          <Skeleton className="h-4 w-3/4 rounded" />
        </div>
        <Skeleton className="h-5 w-24 rounded-md" />
        <div className="mt-auto space-y-1.5 pt-1">
          <Skeleton className="h-3.5 w-28 rounded" />
          <div className="flex items-center justify-between gap-2">
            <Skeleton className="h-3 w-16 rounded" />
            <Skeleton className="h-4 w-16 rounded-full" />
          </div>
        </div>
      </div>
    </div>
  );
}

export function ListingGridSkeleton({
  count = 8,
}: {
  count?: number;
}): React.JSX.Element {
  return (
    <div className="grid grid-cols-2 gap-4 lg:grid-cols-3 xl:grid-cols-4">
      {Array.from({ length: count }).map((_, index) => (
        <ListingCardSkeleton key={index} />
      ))}
    </div>
  );
}
