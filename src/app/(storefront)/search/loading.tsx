import React from 'react';
import { ListingCardSkeleton, Skeleton } from '@/components/ui/skeleton';

export default function SearchLoading(): React.JSX.Element {
  return (
    <div className="mx-auto max-w-7xl space-y-4 px-3.5 py-4 sm:px-6 sm:py-5">
      <Skeleton className="h-7 w-72" />
      <div className="flex items-start gap-6">
        <Skeleton className="hidden h-[560px] w-[240px] shrink-0 lg:block" />
        <div className="min-w-0 flex-1 space-y-4">
          <Skeleton className="h-9 w-full" />
          <div className="grid grid-cols-2 gap-2.5 sm:gap-3.5 md:grid-cols-3 xl:grid-cols-4">
            {Array.from({ length: 8 }).map((_, idx) => (
              <ListingCardSkeleton key={idx} />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
