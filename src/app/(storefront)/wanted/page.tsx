import React, { Suspense } from 'react';
import { ensureDatabaseReady } from '@/db/ensure-ready';
import { db } from '@/db';
import {
  HANOI_DISTRICTS,
  type HanoiDistrict,
} from '@/lib/constants/locations';
import { getOptionalUser } from '@/lib/dal/auth';
import {
  listOpenWantedRequests,
  listReceivedPitchesForBuyer,
  listViewerActiveListingsForPitch,
} from '@/modules/wanted';
import { WantedBoardClient } from '@/components/wanted/WantedBoardClient';
import { Skeleton } from '@/components/ui/skeleton';

type WantedSearchParams = Promise<{
  district?: string;
  uni?: string;
  category?: string;
  q?: string;
  cursor?: string;
}>;

function WantedBoardSkeleton(): React.JSX.Element {
  return (
    <div className="mx-auto max-w-6xl space-y-5 px-3.5 py-5 sm:px-6 sm:py-6">
      <Skeleton className="h-24 w-full rounded-xl" />
      <div className="grid gap-3 md:grid-cols-2">
        <Skeleton className="h-44 w-full rounded-xl" />
        <Skeleton className="h-44 w-full rounded-xl" />
      </div>
    </div>
  );
}

async function WantedBoardContent({
  searchParams,
}: {
  searchParams: WantedSearchParams;
}): Promise<React.JSX.Element> {
  const params = await searchParams;
  await ensureDatabaseReady();

  const viewer = await getOptionalUser();
  const validDistrict = HANOI_DISTRICTS.includes(params.district as HanoiDistrict)
    ? (params.district as HanoiDistrict)
    : undefined;

  const [listResult, viewerActiveListings] = await Promise.all([
    listOpenWantedRequests(
      {
        district: validDistrict,
        universityCode: params.uni || undefined,
        categorySlug: params.category || undefined,
        query: params.q || undefined,
        cursor: params.cursor,
        limit: 18,
        viewerUserId: viewer?.id,
      },
      db
    ),
    viewer
      ? listViewerActiveListingsForPitch(viewer.id, db)
      : Promise.resolve([]),
  ]);

  const ownOpenIds = viewer
    ? listResult.items
        .filter((it) => it.buyerId === viewer.id)
        .map((it) => it.id)
    : [];

  const receivedPitchesByRequestId =
    viewer && ownOpenIds.length > 0
      ? await listReceivedPitchesForBuyer(viewer.id, ownOpenIds, db)
      : {};

  return (
    <div className="mx-auto max-w-6xl px-3.5 py-5 sm:px-6 sm:py-6">
      <WantedBoardClient
        viewerId={viewer?.id ?? null}
        viewerDefaultDistrict={viewer?.hanoiDistrict ?? 'HAI_BA_TRUNG'}
        viewerActiveListings={viewerActiveListings}
        receivedPitchesByRequestId={receivedPitchesByRequestId}
        items={listResult.items}
        nextCursor={listResult.nextCursor}
        filters={{
          district: validDistrict,
          universityCode: params.uni || undefined,
          categorySlug: params.category || undefined,
          q: params.q || undefined,
        }}
      />
    </div>
  );
}

export default function WantedPage({
  searchParams,
}: {
  searchParams: WantedSearchParams;
}): React.JSX.Element {
  return (
    <Suspense fallback={<WantedBoardSkeleton />}>
      <WantedBoardContent searchParams={searchParams} />
    </Suspense>
  );
}
