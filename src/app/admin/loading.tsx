import React from 'react';
import { Skeleton } from '@/components/ui/skeleton';

export default function AdminLoading(): React.JSX.Element {
  return (
    <div
      aria-busy="true"
      aria-label="Đang tải bảng điều hành quản trị"
      className="mx-auto max-w-[1400px] space-y-4"
    >
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 4 }).map((_, idx) => (
          <div
            key={idx}
            className="space-y-2 rounded-lg border border-zinc-200 bg-white p-3.5"
          >
            <Skeleton className="h-3 w-28" />
            <Skeleton className="h-7 w-16" />
            <Skeleton className="h-3 w-36" />
          </div>
        ))}
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <div className="space-y-3 rounded-lg border border-zinc-200 bg-white p-4">
          <Skeleton className="h-4 w-44" />
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
        </div>
        <div className="space-y-3 rounded-lg border border-zinc-200 bg-white p-4">
          <Skeleton className="h-4 w-52" />
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
        </div>
      </div>

      <div className="space-y-3 rounded-lg border border-zinc-200 bg-white p-4">
        <Skeleton className="h-4 w-56" />
        <Skeleton className="h-36 w-full" />
      </div>
    </div>
  );
}
