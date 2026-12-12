import { redirect } from 'next/navigation';
import { EduVerificationForm } from '@/components/auth/EduVerificationForm';
import {
  getAuthenticatedIdentity,
  getCurrentUserProfile,
} from '@/lib/auth/session';
import { getEnv } from '@/lib/env';

export default async function DashboardVerificationPage(): Promise<React.JSX.Element> {
  const identity = await getAuthenticatedIdentity();
  if (!identity) {
    redirect('/login?next=/dashboard/verification');
  }

  const profile = await getCurrentUserProfile();
  if (!profile) {
    redirect('/onboarding');
  }

  const env = getEnv();

  return (
    <div className="mx-auto max-w-2xl px-4 py-8">
      <EduVerificationForm
        isEduVerified={profile.isEduVerified}
        currentEduEmail={profile.eduEmail}
        emailMode={env.EMAIL_MODE}
        enableEduOtpUi={env.ENABLE_EDU_OTP_UI}
      />
    </div>
  );
}
