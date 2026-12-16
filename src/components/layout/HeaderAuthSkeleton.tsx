import React from 'react';

export function HeaderAuthSkeleton(): React.JSX.Element {
  return (
    <div
      aria-hidden="true"
      className="hidden items-center gap-1.5 sm:inline-flex"
    >
      <span className="h-10 w-10 animate-pulse rounded-lg bg-[#E7E5E0]/70" />
      <span className="h-10 w-20 animate-pulse rounded-lg bg-[#E7E5E0]/70" />
    </div>
  );
}
