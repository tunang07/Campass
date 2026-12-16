import React, { Suspense } from 'react';
import { redirect } from 'next/navigation';
import { OnboardingForm } from '@/components/auth/OnboardingForm';
import { Skeleton } from '@/components/ui/skeleton';
import { getAuthenticatedIdentity, getCurrentUserProfile } from '@/lib/auth/session';
import { getCachedReferenceData } from '@/lib/dal/cached-storefront';

function OnboardingSkeleton(): React.JSX.Element {
  return (
    <div className="px-4 py-8 sm:py-10">
      <div className="mx-auto max-w-2xl">
        <Skeleton className="h-[460px] w-full rounded-2xl" />
      </div>
    </div>
  );
}

async function OnboardingContent(): Promise<React.JSX.Element> {
  const identity = await getAuthenticatedIdentity();
  if (!identity) {
    redirect('/login?next=/onboarding');
  }

  const [existingProfile, referenceData] = await Promise.all([
    getCurrentUserProfile(),
    getCachedReferenceData(),
  ]);
  if (existingProfile) {
    redirect('/dashboard');
  }

  const landmarks = referenceData.landmarks.map((lm) => ({
    id: lm.id,
    slug: lm.slug,
    name: lm.name,
    district: lm.district,
    isMinorSafeSpot: lm.isMinorSafeSpot,
    safeSpotHint: lm.safeSpotHint,
  }));

  return (
    <div className="px-4 py-8 sm:py-10">
      <div className="mx-auto max-w-2xl">
        <OnboardingForm email={identity.email} landmarks={landmarks} />
      </div>
    </div>
  );
}

export default function OnboardingPage(): React.JSX.Element {
  return (
    <Suspense fallback={<OnboardingSkeleton />}>
      <OnboardingContent />
    </Suspense>
  );
}
