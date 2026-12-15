import React from 'react';

export function HeaderAuthSkeleton(): React.JSX.Element {
  return (
    <div
      aria-hidden="true"
      className="hidden items-center gap-1.5 sm:inline-flex"
    >
      <span className="h-10 w-10 animate-pulse rounded-lg bg-slate-100" />
      <span className="h-10 w-20 animate-pulse rounded-lg bg-slate-100" />
    </div>
  );
}
