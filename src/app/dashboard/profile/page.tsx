import { redirect } from 'next/navigation';
import { ProfileManager } from '@/components/auth/ProfileManager';
import { ensureDatabaseReady } from '@/db/ensure-ready';
import { db } from '@/db';
import { hanoiLandmarks } from '@/db/schema';
import {
  getAuthenticatedIdentity,
  getCurrentUserProfile,
} from '@/lib/auth/session';
import { decryptSensitiveText, maskVietnamPhone } from '@/lib/crypto';

export default async function DashboardProfilePage(): Promise<React.JSX.Element> {
  const identity = await getAuthenticatedIdentity();
  if (!identity) {
    redirect('/login?next=/dashboard/profile');
  }

  const profile = await getCurrentUserProfile();
  if (!profile) {
    redirect('/onboarding');
  }

  await ensureDatabaseReady();
  const landmarks = await db
    .select({
      id: hanoiLandmarks.id,
      name: hanoiLandmarks.name,
      district: hanoiLandmarks.district,
    })
    .from(hanoiLandmarks);

  let maskedPhone: string | null = null;
  if (profile.phoneEncrypted) {
    try {
      const plain = decryptSensitiveText(profile.phoneEncrypted);
      maskedPhone = maskVietnamPhone(plain);
    } catch {
      maskedPhone = '***';
    }
  }

  return (
    <div className="mx-auto max-w-3xl px-4 py-8">
      <ProfileManager
        profile={{
          id: profile.id,
          username: profile.username,
          email: profile.email,
          eduEmail: profile.eduEmail,
          fullName: profile.fullName,
          dateOfBirth: profile.dateOfBirth,
          hanoiDistrict: profile.hanoiDistrict,
          primaryLandmarkId: profile.primaryLandmarkId,
          isEduVerified: profile.isEduVerified,
          trustScore: profile.trustScore,
          ageTier: profile.ageTier,
          hasEncryptedPhoneV1: Boolean(profile.phoneEncrypted?.startsWith('v1:')),
        }}
        maskedPhone={maskedPhone}
        landmarks={landmarks}
      />
    </div>
  );
}
