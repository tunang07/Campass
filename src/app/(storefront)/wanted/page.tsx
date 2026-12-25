import React, { Suspense } from 'react';
import type { Metadata } from 'next';
import {
  HANOI_DISTRICTS,
  type HanoiDistrict,
} from '@/lib/constants/locations';

export const metadata: Metadata = {
  title: 'Bảng tin Cần tìm gấp quanh trường Hà Nội',
  description:
    'Đăng nhu cầu mua giáo trình, đồ dùng trọ hoặc chào món có sẵn trong 1 chạm tới sinh viên cùng khu vực Hà Nội.',
  alternates: { canonical: '/wanted' },
};
import { getOptionalUser } from '@/lib/dal/auth';
import { getCachedOpenWantedRequests } from '@/lib/dal/cached-storefront';
import {
  listReceivedPitchesForBuyer,
  listViewerActiveListingsForPitch,
  listViewerPitchedWantedRequestIds,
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
  const validDistrict = HANOI_DISTRICTS.includes(params.district as HanoiDistrict)
    ? (params.district as HanoiDistrict)
    : undefined;

  // Chạy song song: kệ công khai phục vụ trực tiếp từ RAM `'use cache'` + kiểm tra người xem
  const [viewer, listResult] = await Promise.all([
    getOptionalUser(),
    getCachedOpenWantedRequests(
      validDistrict ?? '',
      params.uni ?? '',
      params.category ?? '',
      params.q ?? '',
      params.cursor ?? '',
      18
    ),
  ]);

  const pageIds = listResult.items.map((it) => it.id);
  const ownOpenIds = viewer
    ? listResult.items
        .filter((it) => it.buyerId === viewer.id)
        .map((it) => it.id)
    : [];

  const [viewerActiveListings, receivedPitchesByRequestId, viewerPitchedIds] =
    viewer
      ? await Promise.all([
          listViewerActiveListingsForPitch(viewer.id),
          ownOpenIds.length > 0
            ? listReceivedPitchesForBuyer(viewer.id, ownOpenIds)
            : Promise.resolve({}),
          pageIds.length > 0
            ? listViewerPitchedWantedRequestIds(viewer.id, pageIds)
            : Promise.resolve([]),
        ])
      : [[], {}, []];

  const viewerPitchedSet = new Set(viewerPitchedIds);
  const hydratedItems =
    viewer && viewerPitchedSet.size > 0
      ? listResult.items.map((item) =>
          viewerPitchedSet.has(item.id)
            ? { ...item, viewerHasPitched: true }
            : item
        )
      : listResult.items;

  return (
    <div className="mx-auto max-w-6xl px-3.5 py-5 sm:px-6 sm:py-6">
      <WantedBoardClient
        viewerId={viewer?.id ?? null}
        viewerAgeTier={viewer?.ageTier ?? null}
        viewerDefaultDistrict={viewer?.hanoiDistrict ?? 'HAI_BA_TRUNG'}
        viewerActiveListings={viewerActiveListings}
        receivedPitchesByRequestId={receivedPitchesByRequestId}
        items={hydratedItems}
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
