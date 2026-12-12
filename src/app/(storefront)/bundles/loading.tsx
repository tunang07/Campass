import React from 'react';
import { Skeleton } from '@/components/ui/skeleton';

export default function BundlesLoading(): React.JSX.Element {
  return (
    <div className="mx-auto max-w-6xl space-y-6 px-3.5 py-5 sm:px-6">
      <Skeleton className="h-28 w-full rounded-xl" />
      <div className="grid gap-4 md:grid-cols-2">
        <Skeleton className="h-52 w-full rounded-xl" />
        <Skeleton className="h-52 w-full rounded-xl" />
      </div>
    </div>
  );
}
