import React from 'react';
import { ListingCardSkeleton, Skeleton } from '@/components/ui/skeleton';

export default function SearchLoading(): React.JSX.Element {
  return (
    <div className="mx-auto max-w-7xl space-y-3.5 px-3.5 py-4 sm:px-6 sm:py-5">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1.5">
          <Skeleton className="h-6 w-64" />
          <Skeleton className="h-3.5 w-80 max-w-full" />
        </div>
        <div className="flex items-center gap-3">
          <Skeleton className="h-5 w-16" />
          <Skeleton className="hidden h-8 w-36 sm:block" />
        </div>
      </div>
      <Skeleton className="h-11 w-full rounded-xl" />
      <div className="flex items-start gap-6">
        <Skeleton className="hidden h-[540px] w-[244px] shrink-0 rounded-xl lg:block" />
        <div className="grid min-w-0 flex-1 grid-cols-2 gap-4 lg:grid-cols-3 xl:grid-cols-4">
          {Array.from({ length: 8 }).map((_, idx) => (
            <ListingCardSkeleton key={idx} />
          ))}
        </div>
      </div>
    </div>
  );
}
