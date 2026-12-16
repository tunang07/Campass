'use client';

import React from 'react';
import { ReportListingModal } from '@/components/listings/ReportListingModal';

export function ListingReportDialog({
  listingId,
}: {
  listingId: string;
}): React.JSX.Element {
  return (
    <div className="flex items-center justify-between border-t border-zinc-100 pt-3">
      <span className="text-[11px] text-zinc-500">
        Không chuyển khoản cọc trước
      </span>
      <ReportListingModal listingId={listingId} />
    </div>
  );
}
