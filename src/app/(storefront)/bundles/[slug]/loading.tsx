import React from 'react';
import { Skeleton } from '@/components/ui/skeleton';

export default function BundleDetailLoading(): React.JSX.Element {
  return (
    <div className="mx-auto max-w-5xl space-y-5 px-3.5 py-5 sm:px-6">
      <Skeleton className="h-52 w-full rounded-xl" />
      <div className="space-y-3">
        <Skeleton className="h-9 w-56" />
        <Skeleton className="h-24 w-full rounded-xl" />
        <Skeleton className="h-24 w-full rounded-xl" />
        <Skeleton className="h-24 w-full rounded-xl" />
      </div>
    </div>
  );
}
