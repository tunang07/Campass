import Link from 'next/link';
import { redirect } from 'next/navigation';
import { ArrowRight, ShieldCheck } from 'lucide-react';
import { PayoutBankCard } from '@/components/auth/PayoutBankCard';
import { ProfileManager } from '@/components/auth/ProfileManager';
import { TelegramNotificationCard } from '@/components/notifications/TelegramNotificationCard';
import {
  getAuthenticatedIdentity,
  getCurrentUserProfile,
} from '@/lib/auth/session';
import { decryptUserPhone, maskVietnamPhone } from '@/lib/crypto';
import { listAllHanoiLandmarks } from '@/lib/dal/reference-data';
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

  const [allLandmarks, notificationStatus] = await Promise.all([
    listAllHanoiLandmarks(),
    getNotificationStatusForUser(profile.id),
  ]);
  const landmarks = allLandmarks.map((l) => ({
    id: l.id,
    name: l.name,
    district: l.district,
    isMinorSafeSpot: l.isMinorSafeSpot,
    safeSpotHint: l.safeSpotHint,
  }));

  let maskedPhone: string | null = null;
  if (profile.phoneEncrypted) {
    try {
      const plain = decryptUserPhone(profile.id, profile.phoneEncrypted);
      maskedPhone = maskVietnamPhone(plain);
    } catch {
      maskedPhone = '***';
    }
  }

  const payoutBank = buildPayoutBankSummaryFromUserRow(profile);

  return (
    <div className="mx-auto max-w-3xl space-y-6 px-4 py-8">
      <div className="flex flex-col justify-between gap-3 rounded-2xl border border-emerald-200/80 bg-[#ECFDF5]/60 p-4 sm:flex-row sm:items-center">
        <div className="flex items-start gap-2.5">
          <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-[#047857]" />
          <div>
            <p className="text-sm font-semibold text-slate-900">
              Trung tâm Quyền riêng tư &amp; Trích xuất dữ liệu (BVDLCN 2025)
            </p>
            <p className="text-xs text-slate-600">
              Tải tệp JSON toàn bộ dữ liệu cá nhân, thu hồi phiên trên thiết bị khác hoặc quản lý
              quyền riêng tư.
            </p>
          </div>
        </div>
        <Link
          href="/dashboard/privacy"
          className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-emerald-300 bg-white px-3.5 py-2 text-xs font-semibold text-[#047857] hover:bg-emerald-50"
        >
          <span>Mở Trung tâm</span>
          <ArrowRight className="h-3.5 w-3.5" />
        </Link>
      </div>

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
