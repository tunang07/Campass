import React from 'react';
import { Skeleton } from '@/components/ui/skeleton';

export default function AccountLoading(): React.JSX.Element {
  return (
    <div
      aria-busy="true"
      aria-label="Đang tải khu vực tài khoản"
      className="mx-auto w-full max-w-5xl space-y-6 px-4 py-6 sm:px-6"
    >
      <div className="space-y-2">
        <Skeleton className="h-7 w-56" />
        <Skeleton className="h-4 w-80 max-w-full" />
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        <Skeleton className="h-24 w-full rounded-xl" />
        <Skeleton className="h-24 w-full rounded-xl" />
        <Skeleton className="h-24 w-full rounded-xl" />
      </div>
      <div className="space-y-3 rounded-xl border border-[#E7E5E0] bg-white p-5">
        <Skeleton className="h-5 w-44" />
        <Skeleton className="h-16 w-full rounded-xl" />
        <Skeleton className="h-16 w-full rounded-xl" />
        <Skeleton className="h-16 w-full rounded-xl" />
      </div>
    </div>
  );
}
