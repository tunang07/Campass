import React from 'react';
import { Skeleton } from '@/components/ui/skeleton';

export default function BundlesLoading(): React.JSX.Element {
  return (
    <div className="mx-auto max-w-6xl space-y-5 px-3.5 py-5 sm:px-6 sm:py-6">
      <Skeleton className="h-28 w-full rounded-xl" />
      <div className="flex gap-2 overflow-hidden">
        <Skeleton className="h-9 w-20 rounded-full" />
        <Skeleton className="h-9 w-36 rounded-full" />
        <Skeleton className="h-9 w-24 rounded-full" />
        <Skeleton className="h-9 w-28 rounded-full" />
        <Skeleton className="h-9 w-24 rounded-full" />
        <Skeleton className="h-9 w-24 rounded-full" />
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <Skeleton className="h-64 w-full rounded-xl" />
        <Skeleton className="h-64 w-full rounded-xl" />
      </div>
    </div>
  );
}
