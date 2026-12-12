import React from 'react';
import { ListingGridSkeleton, Skeleton } from '@/components/ui/skeleton';

export default function HomeLoading(): React.JSX.Element {
  return (
    <div className="mx-auto max-w-7xl space-y-8 px-3.5 py-5 sm:px-6">
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Skeleton className="h-7 w-72" />
          <div className="flex gap-1.5">
            {Array.from({ length: 3 }).map((_, idx) => (
              <Skeleton key={idx} className="h-8 w-24 shrink-0" />
            ))}
          </div>
        </div>
        <ListingGridSkeleton count={10} />
      </div>
    </div>
  );
}
