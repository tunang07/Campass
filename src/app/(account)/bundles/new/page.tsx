import Link from 'next/link';
import { redirect } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import { CreateBundleForm } from '@/components/bundles/CreateBundleForm';
import {
  filterLandmarksForAgeTier,
  MINOR_16_17_MAX_PRICE_VND,
} from '@/lib/age-guard';
import {
  getAuthenticatedIdentity,
  getCurrentUserProfile,
} from '@/lib/auth/session';
import { listAllHanoiLandmarks } from '@/lib/dal/reference-data';
import { listSellerActiveListingsForBundle } from '@/modules/bundles';
import { Button } from '@/components/ui/button';

export default async function NewBundlePage(): Promise<React.JSX.Element> {
  const identity = await getAuthenticatedIdentity();
  if (!identity) {
    redirect('/login?next=/bundles/new');
  }

  const profile = await getCurrentUserProfile();
  if (!profile) {
    redirect('/onboarding');
  }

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
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
            Tạo Combo Chuyển Trọ 60 giây
          </h1>
          <p className="text-xs text-slate-500">
            Gom 3–15 món vào 1 link chia sẻ nhóm Facebook/Zalo trường
          </p>
        </div>
        <Button asChild variant="outline" size="sm">
          <Link href="/bundles">
            <ArrowLeft className="h-4 w-4" />
            Quay lại Combo Chuyển Trọ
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
