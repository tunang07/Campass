import { and, asc, eq } from 'drizzle-orm';
import { redirect } from 'next/navigation';
import { SellListingForm } from '@/components/listings/SellListingForm';
import { ensureDatabaseReady } from '@/db/ensure-ready';
import { db } from '@/db';
import { categories, hanoiLandmarks, listingBundles } from '@/db/schema';
import { isDalAuthorizationError, requireUser } from '@/lib/dal/auth';

export default async function SellPage(): Promise<React.JSX.Element> {
  let profile: Awaited<ReturnType<typeof requireUser>>;
  try {
    profile = await requireUser();
  } catch (error) {
    if (isDalAuthorizationError(error) && error.code === 'ONBOARDING_REQUIRED') {
      redirect('/onboarding');
    }
    redirect('/login?next=/sell');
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
    <div className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-6">
      <SellListingForm
        sellerAgeTier={profile.ageTier}
        sellerIsEduVerified={profile.isEduVerified}
        defaultDistrict={profile.hanoiDistrict}
        defaultLandmarkId={profile.primaryLandmarkId}
        categories={allCategories}
        landmarks={allLandmarks}
        bundles={myBundles}
      />
    </div>
  );
}
