import React from 'react';
import { Skeleton } from '@/components/ui/skeleton';

export default function MessagesLoading(): React.JSX.Element {
  return (
    <div
      aria-busy="true"
      aria-label="Đang tải hộp thư tin nhắn"
      className="mx-auto grid h-[calc(100vh-8rem)] max-w-6xl gap-4 px-3 py-4 sm:px-6 lg:grid-cols-12"
    >
      <aside className="space-y-3 rounded-2xl border border-[#E7E5E0] bg-white p-3.5 lg:col-span-4">
        <Skeleton className="h-9 w-full rounded-lg" />
        <div className="space-y-2.5 pt-1">
          {Array.from({ length: 6 }).map((_, idx) => (
            <div key={idx} className="flex items-center gap-3 rounded-xl p-2">
              <Skeleton className="h-11 w-11 shrink-0 rounded-full" />
              <div className="min-w-0 flex-1 space-y-1.5">
                <Skeleton className="h-4 w-2/3" />
                <Skeleton className="h-3 w-full" />
              </div>
            </div>
          ))}
        </div>
      </aside>

      <section className="hidden flex-col justify-between rounded-2xl border border-[#E7E5E0] bg-white p-4 lg:col-span-8 lg:flex">
        <div className="flex items-center gap-3 border-b border-zinc-100 pb-3">
          <Skeleton className="h-10 w-10 rounded-xl" />
          <div className="space-y-1.5">
            <Skeleton className="h-4 w-48" />
            <Skeleton className="h-3 w-32" />
          </div>
        </div>

        <div className="space-y-3 py-6">
          <Skeleton className="h-12 w-3/5 rounded-2xl" />
          <Skeleton className="ml-auto h-12 w-1/2 rounded-2xl" />
          <Skeleton className="h-14 w-2/3 rounded-2xl" />
          <Skeleton className="ml-auto h-10 w-2/5 rounded-2xl" />
        </div>

        <div className="flex items-center gap-2 border-t border-zinc-100 pt-3">
          <Skeleton className="h-11 flex-1 rounded-xl" />
          <Skeleton className="h-11 w-24 rounded-xl" />
        </div>
      </section>
    </div>
  );
}
