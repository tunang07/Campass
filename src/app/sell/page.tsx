import { and, asc, eq } from 'drizzle-orm';
import { redirect } from 'next/navigation';
import { SellListingForm } from '@/components/listings/SellListingForm';
import { ensureDatabaseReady } from '@/db/ensure-ready';
import { db } from '@/db';
import { categories, hanoiLandmarks, listingBundles } from '@/db/schema';
import {
  getAuthenticatedIdentity,
  getCurrentUserProfile,
} from '@/lib/auth/session';

export default async function SellPage(): Promise<React.JSX.Element> {
  const identity = await getAuthenticatedIdentity();
  if (!identity) {
    redirect('/login?next=/sell');
  }

  const profile = await getCurrentUserProfile();
  if (!profile) {
    redirect('/onboarding');
  }

  await ensureDatabaseReady();

  const [allCategories, allLandmarks, myBundles] = await Promise.all([
    db.select().from(categories).orderBy(asc(categories.sortOrder)),
    db.select().from(hanoiLandmarks).orderBy(asc(hanoiLandmarks.name)),
    db
      .select({ id: listingBundles.id, title: listingBundles.title })
      .from(listingBundles)
      .where(
        and(
          eq(listingBundles.sellerId, profile.id),
          eq(listingBundles.status, 'ACTIVE')
        )
      ),
  ]);

  return (
    <div className="mx-auto max-w-2xl px-4 py-6 sm:px-6">
      <SellListingForm
        sellerAgeTier={profile.ageTier}
        defaultDistrict={profile.hanoiDistrict}
        defaultLandmarkId={profile.primaryLandmarkId}
        categories={allCategories}
        landmarks={allLandmarks}
        bundles={myBundles}
      />
    </div>
  );
}
