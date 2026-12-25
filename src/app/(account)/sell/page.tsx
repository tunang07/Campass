import { SellListingForm } from '@/components/listings/SellListingForm';
import { requireAccountPageUser } from '@/lib/dal/page-guard';
import { listAllHanoiLandmarks } from '@/lib/dal/reference-data';
import { listActiveBundleOptionsForSeller } from '@/modules/bundles';
import { listCategoriesFromDb } from '@/modules/catalog';

export default async function SellPage(): Promise<React.JSX.Element> {
  const profile = await requireAccountPageUser('/sell');

  const [allCategories, allLandmarks, myBundles] = await Promise.all([
    listCategoriesFromDb(),
    listAllHanoiLandmarks(),
    listActiveBundleOptionsForSeller(profile.id),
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
