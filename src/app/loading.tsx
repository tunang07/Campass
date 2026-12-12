import React from 'react';
import { ListingGridSkeleton, Skeleton } from '@/components/ui/skeleton';

export default function HomeLoading(): React.JSX.Element {
  return (
    <div className="mx-auto max-w-7xl space-y-5 px-3.5 py-4 sm:px-6 lg:py-5">
      <Skeleton className="h-10 w-full rounded-2xl" />
      <div className="grid gap-5 lg:grid-cols-[240px_minmax(0,1fr)]">
        <div className="hidden space-y-2 lg:block">
          <Skeleton className="h-[460px] w-full rounded-2xl" />
        </div>
        <div className="space-y-5">
          <Skeleton className="h-56 w-full rounded-2xl" />
          <div className="flex gap-2">
            <Skeleton className="h-10 w-24 rounded-full" />
            <Skeleton className="h-10 w-36 rounded-full" />
            <Skeleton className="h-10 w-32 rounded-full" />
          </div>
          <ListingGridSkeleton count={8} />
        </div>
      </div>
    </div>
  );
}
