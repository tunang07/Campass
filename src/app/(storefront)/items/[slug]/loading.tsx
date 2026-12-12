import React from 'react';
import { Skeleton } from '@/components/ui/skeleton';

export default function ItemDetailLoading(): React.JSX.Element {
  return (
    <div className="mx-auto max-w-6xl space-y-5 px-3.5 py-5 sm:px-6">
      <Skeleton className="h-5 w-44" />
      <div className="grid gap-6 lg:grid-cols-12">
        <div className="space-y-4 lg:col-span-7">
          <Skeleton className="aspect-square w-full rounded-xl sm:aspect-[4/3]" />
          <Skeleton className="h-40 w-full rounded-xl" />
          <Skeleton className="h-32 w-full rounded-xl" />
        </div>
        <div className="lg:col-span-5">
          <Skeleton className="h-[480px] w-full rounded-xl" />
        </div>
      </div>
    </div>
  );
}
