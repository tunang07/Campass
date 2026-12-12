import React, { Suspense } from 'react';
import { and, asc, eq, isNull, sql } from 'drizzle-orm';
import { listActiveBundles } from '@/actions/bundle.actions';
import { HomepageExperience } from '@/components/home/HomepageExperience';
import { ListingGridSkeleton } from '@/components/ui/skeleton';
import { ensureDatabaseReady } from '@/db/ensure-ready';
import { db } from '@/db';
import { categories, listings } from '@/db/schema';
import { getCampusClusterBySlug } from '@/lib/constants/clusters';
import { searchListings } from '@/services/search.service';

export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<{
    cluster?: string;
    cat?: string;
    free?: string;
    under100k?: string;
    edu?: string;
    cond?: string;
    sort?: string;
    q?: string;
    cursor?: string;
  }>;
}): Promise<React.JSX.Element> {
  const params = await searchParams;
  await ensureDatabaseReady();

  const cluster = params.cluster
    ? getCampusClusterBySlug(params.cluster)
    : getCampusClusterBySlug('all');

  const sortParam =
    params.sort === 'price_asc' || params.sort === 'price_desc'
      ? params.sort
      : 'newest';

  const condParam =
    params.cond === 'LIKE_NEW' ||
    params.cond === 'GOOD' ||
    params.cond === 'FAIR' ||
    params.cond === 'WELL_USED'
      ? params.cond
      : undefined;

  const [
    allCategories,
    feedResult,
    activeBundles,
    giveawayRes,
    freshRes,
    scopeCountRows,
    giveawayCountRows,
  ] = await Promise.all([
    db.select().from(categories).orderBy(asc(categories.sortOrder)),
    searchListings({
      query: params.q || undefined,
      district: cluster.district ?? undefined,
      categorySlug: params.cat || undefined,
      onlyGiveaway: params.free === '1',
      maxPriceVnd: params.under100k === '1' ? 100000 : undefined,
      onlyEduVerified: params.edu === '1',
      condition: condParam,
      sort: sortParam,
      cursor: params.cursor || undefined,
      limit: 12,
    }),
    listActiveBundles(db),
    searchListings({ onlyGiveaway: true, limit: 4 }),
    searchListings({ limit: 4 }),
    db
      .select({ count: sql<number>`count(*)::int` })
      .from(listings)
      .where(
        cluster.district
          ? and(
              eq(listings.status, 'ACTIVE'),
              isNull(listings.deletedAt),
              eq(listings.hanoiDistrict, cluster.district)
            )
          : and(eq(listings.status, 'ACTIVE'), isNull(listings.deletedAt))
      ),
    db
      .select({ count: sql<number>`count(*)::int` })
      .from(listings)
      .where(
        and(
          eq(listings.status, 'ACTIVE'),
          eq(listings.isGiveaway, true),
          isNull(listings.deletedAt)
        )
      ),
  ]);

  const featuredBundles = activeBundles.slice(0, 6).map((b) => ({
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

  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
          <ListingGridSkeleton count={8} />
        </div>
      }
    >
      <HomepageExperience
        categories={allCategories.map((c) => ({
          slug: c.slug,
          name: c.name,
          iconName: c.iconName,
        }))}
        listings={feedResult.items}
        nextCursor={feedResult.nextCursor}
        bundles={featuredBundles}
        giveawaySpotlight={giveawayRes.items}
        freshSpotlight={freshRes.items}
        stats={{
          activeInScopeCount: Number(scopeCountRows[0]?.count ?? feedResult.items.length),
          giveawayTotalCount: Number(giveawayCountRows[0]?.count ?? giveawayRes.items.length),
        }}
      />
    </Suspense>
  );
}
