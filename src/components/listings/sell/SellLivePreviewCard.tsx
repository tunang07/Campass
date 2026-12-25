'use client';

import React from 'react';
import { ListingCard } from '@/components/listings/ListingCard';
import type { ListingCardDto } from '@/modules/search';

export function SellLivePreviewCard({
  previewListingDto,
}: {
  previewListingDto: ListingCardDto;
}): React.JSX.Element {
  return (
    <div className="space-y-3">
      <p className="text-xs font-semibold text-slate-700">Xem trước</p>

      <div className="mx-auto w-full max-w-[280px]">
        <ListingCard item={previewListingDto} isPreview />
      </div>
    </div>
  );
}
