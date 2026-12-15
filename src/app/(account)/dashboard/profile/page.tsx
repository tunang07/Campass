import { redirect } from 'next/navigation';
import { PayoutBankCard } from '@/components/auth/PayoutBankCard';
import { ProfileManager } from '@/components/auth/ProfileManager';
import { TelegramNotificationCard } from '@/components/notifications/TelegramNotificationCard';
import { ensureDatabaseReady } from '@/db/ensure-ready';
import { db } from '@/db';
import { hanoiLandmarks } from '@/db/schema';
import {
  getAuthenticatedIdentity,
  getCurrentUserProfile,
} from '@/lib/auth/session';
import { decryptSensitiveText, maskVietnamPhone } from '@/lib/crypto';
import { getNotificationStatusForUser } from '@/modules/notifications';
import {
  buildPayoutBankSummaryFromUserRow,
  VIETNAM_BANKS_SSOT,
} from '@/modules/payments';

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
  const [landmarks, notificationStatus] = await Promise.all([
    db
      .select({
        id: hanoiLandmarks.id,
        name: hanoiLandmarks.name,
        district: hanoiLandmarks.district,
      })
      .from(hanoiLandmarks),
    getNotificationStatusForUser(profile.id, db),
  ]);

  let maskedPhone: string | null = null;
  if (profile.phoneEncrypted) {
    try {
      const plain = decryptSensitiveText(profile.phoneEncrypted);
      maskedPhone = maskVietnamPhone(plain);
    } catch {
      maskedPhone = '***';
    }
  }

  const payoutBank = buildPayoutBankSummaryFromUserRow(profile);

  return (
    <div className="mx-auto max-w-3xl space-y-6 px-4 py-8">
      <TelegramNotificationCard initialStatus={notificationStatus} />
      <PayoutBankCard initialBank={payoutBank} banks={VIETNAM_BANKS_SSOT} />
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
