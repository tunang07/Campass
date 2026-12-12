import React, { Suspense } from 'react';
import { asc } from 'drizzle-orm';
import { HomepageExperience } from '@/components/home/HomepageExperience';
import { ListingGridSkeleton } from '@/components/ui/skeleton';
import { ensureDatabaseReady } from '@/db/ensure-ready';
import { db } from '@/db';
import { categories } from '@/db/schema';
import { HANOI_CATEGORIES_SEED } from '@/lib/constants/hanoi';
import { searchListings, type ListingCardDto } from '@/services/search.service';

export default async function HomePage(): Promise<React.JSX.Element> {
  let categoryRows: Array<{ slug: string; name: string; iconName: string }> =
    HANOI_CATEGORIES_SEED.map((c) => ({
      slug: c.slug,
      name: c.name,
      iconName: c.iconName,
    }));
  let serverListings: ListingCardDto[] = [];

  try {
    await ensureDatabaseReady();
    const [dbCats, feedRes] = await Promise.all([
      db.select().from(categories).orderBy(asc(categories.sortOrder)),
      searchListings({ limit: 24 }),
    ]);
    if (dbCats.length > 0) {
      categoryRows = dbCats.map((c) => ({
        slug: c.slug,
        name: c.name,
        iconName: c.iconName,
      }));
    }
    serverListings = feedRes.items;
  } catch {
    // Fallback an toàn về mockData phía client nếu môi trường không có DB
  }

  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
          <ListingGridSkeleton count={8} />
        </div>
      }
    >
      <HomepageExperience
        categories={categoryRows}
        listings={serverListings}
      />
    </Suspense>
  );
}
