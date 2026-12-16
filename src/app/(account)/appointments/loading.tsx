import React from 'react';
import { Skeleton } from '@/components/ui/skeleton';

export default function AppointmentsLoading(): React.JSX.Element {
  return (
    <div
      aria-busy="true"
      aria-label="Đang tải danh sách lịch hẹn"
      className="mx-auto max-w-4xl space-y-6 px-4 py-6 sm:px-6"
    >
      <div className="space-y-2">
        <Skeleton className="h-7 w-72 max-w-full" />
        <Skeleton className="h-4 w-96 max-w-full" />
      </div>

      <div className="space-y-3">
        <Skeleton className="h-5 w-48" />
        {Array.from({ length: 4 }).map((_, idx) => (
          <div
            key={idx}
            className="flex flex-col justify-between gap-3 rounded-xl border border-[#E7E5E0] bg-white p-4 sm:flex-row sm:items-center"
          >
            <div className="space-y-2">
              <div className="flex items-center gap-2">
                <Skeleton className="h-5 w-20 rounded-full" />
                <Skeleton className="h-5 w-24 rounded-full" />
              </div>
              <Skeleton className="h-5 w-64 max-w-full" />
              <Skeleton className="h-3.5 w-80 max-w-full" />
            </div>
            <Skeleton className="h-10 w-44 rounded-xl" />
          </div>
        ))}
      </div>
    </div>
  );
}
