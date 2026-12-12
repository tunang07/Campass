import React from 'react';
import { listActiveBundles } from '@/actions/bundle.actions';
import {
  HomepageExperience,
  type HomeQuickFilter,
} from '@/components/home/HomepageExperience';
import type { BundleShelfCardDto } from '@/components/home/FeaturedBundlesCarousel';
import { ensureDatabaseReady } from '@/db/ensure-ready';
import { db } from '@/db';
import { getCampusClusterBySlug } from '@/lib/constants/clusters';
import {
  searchListings,
  type ListingCardDto,
} from '@/services/search.service';

function parseQuickFilter(raw?: string, legacyFree?: string): HomeQuickFilter {
  if (legacyFree === '1' || raw === 'free') return 'free';
  if (raw === 'under100k') return 'under100k';
  if (raw === 'edu') return 'edu';
  return 'all';
}

export default async function HomePage({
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

  let listings: ListingCardDto[] = [];
  let nearbyFallbackListings: ListingCardDto[] = [];
  let bundles: BundleShelfCardDto[] = [];

  try {
    await ensureDatabaseReady();

    const [feedRes, activeBundles] = await Promise.all([
      searchListings({
        district: activeCluster.district ?? undefined,
        onlyGiveaway: activeFilter === 'free',
        maxPriceVnd: activeFilter === 'under100k' ? 100_000 : undefined,
        onlyEduVerified: activeFilter === 'edu',
        limit: 25,
      }),
      listActiveBundles(db),
    ]);

    listings = feedRes.items;

    // Anti-Cold-Start: nếu cụm trường đang lọc có < 4 tin, tải thêm tin khu vực lân cận Hà Nội
    if (activeCluster.slug !== 'all' && listings.length < 4) {
      const broader = await searchListings({
        onlyGiveaway: activeFilter === 'free',
        maxPriceVnd: activeFilter === 'under100k' ? 100_000 : undefined,
        onlyEduVerified: activeFilter === 'edu',
        limit: 12,
      });
      const existingIds = new Set(listings.map((item) => item.id));
      nearbyFallbackListings = broader.items
        .filter((item) => !existingIds.has(item.id))
        .slice(0, 10);
    }

    const filteredBundles = activeCluster.district
      ? activeBundles.filter((b) => b.hanoiDistrict === activeCluster.district)
      : activeBundles;

    const shelfSource =
      filteredBundles.length > 0 ? filteredBundles : activeBundles;

    bundles = shelfSource.slice(0, 3).map((b) => ({
      id: b.id,
      slug: b.slug,
      title: b.title,
      landmarkShortName: b.landmarkShortName,
      moveOutDeadlineIso: b.moveOutDeadline.toISOString(),
      sellerUsername: b.sellerUsername,
      sellerIsEduVerified: b.sellerIsEduVerified,
      totalItemsCount: b.totalItemsCount,
      remainingActiveCount: b.remainingActiveCount,
      remainingReferencePriceVnd: b.remainingReferencePriceVnd,
      previewImages: b.previewImages,
    }));
  } catch {
    // Fallback trống an toàn nếu DB tạm chưa sẵn sàng
  }

  return (
    <HomepageExperience
      activeCluster={activeCluster}
      activeFilter={activeFilter}
      listings={listings}
      nearbyFallbackListings={nearbyFallbackListings}
      bundles={bundles}
    />
  );
}
