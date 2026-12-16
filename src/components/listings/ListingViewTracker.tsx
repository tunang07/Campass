'use client';

import { useEffect, useRef } from 'react';

interface ListingViewTrackerProps {
  listingId: string;
  sellerId: string;
  viewerId?: string | null;
}

export function ListingViewTracker({
  listingId,
  sellerId,
  viewerId,
}: ListingViewTrackerProps): null {
  const sentListingIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (typeof navigator !== 'undefined' && navigator.webdriver) {
      return;
    }
    if (viewerId && viewerId === sellerId) {
      return;
    }
    if (sentListingIdRef.current === listingId) {
      return;
    }
    sentListingIdRef.current = listingId;

    void fetch(`/api/listings/${encodeURIComponent(listingId)}/view`, {
      method: 'POST',
      keepalive: true,
      credentials: 'same-origin',
    }).catch(() => undefined);
  }, [listingId, sellerId, viewerId]);

  return null;
}
