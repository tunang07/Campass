import { notFound } from 'next/navigation';
import { z } from 'zod';
import { SellListingForm } from '@/components/listings/SellListingForm';
import { requireAccountPageUser } from '@/lib/dal/page-guard';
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
  const parsedId = z.string().uuid().safeParse(listingId);
  if (!parsedId.success) {
    notFound();
  }

  const profile = await requireAccountPageUser(
    `/sell/${encodeURIComponent(listingId)}/edit`
  );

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
