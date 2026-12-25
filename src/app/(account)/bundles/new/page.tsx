import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { CreateBundleForm } from '@/components/bundles/CreateBundleForm';
import {
  filterLandmarksForAgeTier,
  MINOR_16_17_MAX_PRICE_VND,
} from '@/lib/age-guard';
import { requireAccountPageUser } from '@/lib/dal/page-guard';
import { listAllHanoiLandmarks } from '@/lib/dal/reference-data';
import { listSellerActiveListingsForBundle } from '@/modules/bundles';
import { Button } from '@/components/ui/button';

export default async function NewBundlePage(): Promise<React.JSX.Element> {
  const profile = await requireAccountPageUser('/bundles/new');

  const [rawActiveListings, landmarks] = await Promise.all([
    listSellerActiveListingsForBundle(profile.id),
    listAllHanoiLandmarks(),
  ]);

  const myActiveListings =
    profile.ageTier === 'MINOR_16_17'
      ? rawActiveListings.filter(
          (item) =>
            !item.requiresAdult18Plus &&
            (item.isGiveaway || item.priceVnd <= MINOR_16_17_MAX_PRICE_VND)
        )
      : rawActiveListings;

  const safeLandmarks = filterLandmarksForAgeTier(landmarks, profile.ageTier);
  const initialDefaultLmId =
    profile.primaryLandmarkId &&
    safeLandmarks.some((l) => l.id === profile.primaryLandmarkId)
      ? profile.primaryLandmarkId
      : (safeLandmarks[0]?.id ?? landmarks[0]?.id ?? 1);

  return (
    <div className="mx-auto max-w-3xl space-y-5 px-4 py-6 sm:px-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
          Tạo combo dọn phòng
        </h1>
        <Button asChild variant="outline" size="sm">
          <Link href="/bundles">
            <ArrowLeft className="h-4 w-4" />
            Quay lại
          </Link>
        </Button>
      </div>

      <CreateBundleForm
        defaultOpen
        sellerAgeTier={profile.ageTier}
        myActiveListings={myActiveListings}
        landmarks={landmarks.map((l) => ({
          id: l.id,
          name: l.name,
          district: l.district,
          isMinorSafeSpot: l.isMinorSafeSpot,
        }))}
        defaultDistrict={profile.hanoiDistrict}
        defaultLandmarkId={initialDefaultLmId}
      />
    </div>
  );
}
