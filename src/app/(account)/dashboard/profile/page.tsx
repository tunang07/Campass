import Link from 'next/link';
import { ArrowRight, ShieldCheck } from 'lucide-react';
import { ChangePasswordCard } from '@/components/auth/ChangePasswordCard';
import { PayoutBankCard } from '@/components/auth/PayoutBankCard';
import { ProfileManager } from '@/components/auth/ProfileManager';
import { TelegramNotificationCard } from '@/components/notifications/TelegramNotificationCard';
import { requireAccountPageUser } from '@/lib/dal/page-guard';
import { listAllHanoiLandmarks } from '@/lib/dal/reference-data';
import {
  getOwnMaskedPhoneSummaryForUser,
  hasNativePasswordAccountForUser,
} from '@/modules/identity';
import { getNotificationStatusForUser } from '@/modules/notifications';
import {
  getOwnPayoutBankSummaryForUser,
  VIETNAM_BANKS_SSOT,
} from '@/modules/payments';

export default async function DashboardProfilePage(): Promise<React.JSX.Element> {
  const profile = await requireAccountPageUser('/dashboard/profile');

  const [
    allLandmarks,
    notificationStatus,
    phoneSummary,
    payoutBank,
    hasNativePassword,
  ] = await Promise.all([
    listAllHanoiLandmarks(),
    getNotificationStatusForUser(profile.id),
    getOwnMaskedPhoneSummaryForUser(profile.id),
    getOwnPayoutBankSummaryForUser(profile.id),
    hasNativePasswordAccountForUser(profile.id),
  ]);
  const landmarks = allLandmarks.map((l) => ({
    id: l.id,
    name: l.name,
    district: l.district,
    isMinorSafeSpot: l.isMinorSafeSpot,
    safeSpotHint: l.safeSpotHint,
  }));

  const { maskedPhone, hasPhoneOnFile } = phoneSummary;

  return (
    <div className="mx-auto max-w-3xl space-y-6 px-4 py-8">
      <div className="flex flex-col justify-between gap-3 rounded-2xl border border-emerald-200/80 bg-[#ECFDF5]/60 p-4 sm:flex-row sm:items-center">
        <div className="flex items-start gap-2.5">
          <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-[#047857]" />
          <div>
            <p className="text-sm font-semibold text-slate-900">
              Quyền riêng tư &amp; Dữ liệu cá nhân
            </p>
            <p className="text-xs text-slate-600">
              Tải bản sao dữ liệu, đăng xuất thiết bị khác hoặc xóa tài khoản.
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
      {hasNativePassword ? <ChangePasswordCard /> : null}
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
          hasPhoneOnFile,
        }}
        maskedPhone={maskedPhone}
        landmarks={landmarks}
      />
    </div>
  );
}
