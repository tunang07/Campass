import React from 'react';
import { ListingGridSkeleton, Skeleton } from '@/components/ui/skeleton';

export default function HomeLoading(): React.JSX.Element {
  return (
    <div className="mx-auto max-w-7xl space-y-5 px-3.5 py-4 sm:px-6">
      <div className="space-y-2.5">
        <div className="flex gap-1.5 overflow-hidden">
          {Array.from({ length: 6 }).map((_, idx) => (
            <Skeleton key={idx} className="h-9 w-28 shrink-0" />
          ))}
        </div>
        <div className="flex gap-1.5">
          {Array.from({ length: 4 }).map((_, idx) => (
            <Skeleton key={idx} className="h-8 w-24 shrink-0" />
          ))}
        </div>
      </div>
      <ListingGridSkeleton count={10} />
    </div>
  );
}
