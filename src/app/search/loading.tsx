import React from 'react';
import { ListingGridSkeleton, Skeleton } from '@/components/ui/skeleton';

export default function SearchLoading(): React.JSX.Element {
  return (
    <div className="mx-auto max-w-7xl space-y-5 px-3.5 py-5 sm:px-6">
      <Skeleton className="h-12 w-72 rounded-xl" />
      <Skeleton className="h-28 w-full rounded-2xl" />
      <ListingGridSkeleton count={8} />
    </div>
  );
}
