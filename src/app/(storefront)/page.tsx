import React, { Suspense } from 'react';
import { unstable_rethrow } from 'next/navigation';
import {
  HomepageExperience,
  type HomeQuickFilter,
} from '@/components/home/HomepageExperience';
import { getCampusClusterBySlug } from '@/lib/constants/clusters';
import {
  getCachedStorefrontHomeFeed,
  type CachedStorefrontHomeDto,
} from '@/lib/dal/cached-storefront';

function parseQuickFilter(raw?: string, legacyFree?: string): HomeQuickFilter {
  if (legacyFree === '1' || raw === 'free') return 'free';
  if (raw === 'under100k') return 'under100k';
  if (raw === 'edu') return 'edu';
  return 'all';
}

const EMPTY_HOME_FEED: CachedStorefrontHomeDto = {
  listings: [],
  nearbyFallbackListings: [],
  bundles: [],
};

async function loadHomeFeedSafe(
  clusterSlug: string,
  filter: HomeQuickFilter
): Promise<CachedStorefrontHomeDto> {
  try {
    return await getCachedStorefrontHomeFeed(clusterSlug, filter, 25);
  } catch (err) {
    unstable_rethrow(err);
    return EMPTY_HOME_FEED;
  }
}

async function DefaultCachedHomeFeed(): Promise<React.JSX.Element> {
  const defaultCluster = getCampusClusterBySlug('all');
  const data = await loadHomeFeedSafe('all', 'all');

  return (
    <HomepageExperience
      activeCluster={defaultCluster}
      activeFilter="all"
      listings={data.listings}
      nearbyFallbackListings={data.nearbyFallbackListings}
      bundles={data.bundles}
    />
  );
}

async function FilteredHomeFeed({
  searchParams,
}: {
  searchParams: Promise<{
    cluster?: string;
    filter?: string;
    free?: string;
  }>;
}): Promise<React.JSX.Element> {
  const params = await searchParams;
  const activeCluster = getCampusClusterBySlug(params.cluster);
  const activeFilter = parseQuickFilter(params.filter, params.free);
  const data = await loadHomeFeedSafe(activeCluster.slug, activeFilter);

  return (
    <HomepageExperience
      activeCluster={activeCluster}
      activeFilter={activeFilter}
      listings={data.listings}
      nearbyFallbackListings={data.nearbyFallbackListings}
      bundles={data.bundles}
    />
  );
}

export default function HomePage({
  searchParams,
}: {
  searchParams: Promise<{
    cluster?: string;
    filter?: string;
    free?: string;
  }>;
}): React.JSX.Element {
  return (
    <Suspense fallback={<DefaultCachedHomeFeed />}>
      <FilteredHomeFeed searchParams={searchParams} />
    </Suspense>
  );
}
