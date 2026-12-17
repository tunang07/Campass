import { notFound, redirect } from 'next/navigation';
import { SellListingForm } from '@/components/listings/SellListingForm';
import { isDalAuthorizationError, requireUser } from '@/lib/dal/auth';
import { listAllHanoiLandmarks } from '@/lib/dal/reference-data';
import { listActiveBundleOptionsForSeller } from '@/modules/bundles';
import {
  getEditableListingForSeller,
  listCategoriesFromDb,
} from '@/modules/catalog';

export default async function EditListingPage({
  params,
}: {
  params: Promise<{ listingId: string }>;
}): Promise<React.JSX.Element> {
  const { listingId } = await params;

  let profile: Awaited<ReturnType<typeof requireUser>>;
  try {
    profile = await requireUser();
  } catch (error) {
    if (isDalAuthorizationError(error) && error.code === 'ONBOARDING_REQUIRED') {
      redirect('/onboarding');
    }
    redirect(`/login?next=/sell/${encodeURIComponent(listingId)}/edit`);
  }

  const [editable, allCategories, allLandmarks, myBundles] = await Promise.all([
    getEditableListingForSeller(profile.id, listingId),
    listCategoriesFromDb(),
    listAllHanoiLandmarks(),
    listActiveBundleOptionsForSeller(profile.id),
  ]);

  if (!editable) {
    notFound();
  }

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-6">
      <SellListingForm
        mode="edit"
        initialListing={editable}
        sellerAgeTier={profile.ageTier}
        sellerIsEduVerified={profile.isEduVerified}
        defaultDistrict={editable.hanoiDistrict}
        defaultLandmarkId={editable.landmarkId}
        categories={allCategories}
        landmarks={allLandmarks}
        bundles={myBundles}
      />
    </div>
  );
}
