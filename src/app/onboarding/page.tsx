import { redirect } from 'next/navigation';
import { OnboardingForm } from '@/components/auth/OnboardingForm';
import { ensureDatabaseReady } from '@/db/ensure-ready';
import { db } from '@/db';
import { hanoiLandmarks } from '@/db/schema';
import {
  getAuthenticatedIdentity,
  getCurrentUserProfile,
} from '@/lib/auth/session';

export default async function OnboardingPage(): Promise<React.JSX.Element> {
  const identity = await getAuthenticatedIdentity();
  if (!identity) {
    redirect('/login?next=/onboarding');
  }

  const existingProfile = await getCurrentUserProfile();
  if (existingProfile) {
    redirect('/dashboard');
  }

  await ensureDatabaseReady();
  const landmarks = await db
    .select({
      id: hanoiLandmarks.id,
      slug: hanoiLandmarks.slug,
      name: hanoiLandmarks.name,
      district: hanoiLandmarks.district,
    })
    .from(hanoiLandmarks);

  return (
    <div className="min-h-[calc(100dvh-5rem)] bg-gradient-to-b from-[#ECFDF5] via-[#F6F8FA] to-[#F6F8FA] px-4 py-6 sm:py-10">
      <div className="mx-auto max-w-2xl">
        <OnboardingForm email={identity.email} landmarks={landmarks} />
      </div>
    </div>
  );
}
