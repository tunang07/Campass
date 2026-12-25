import { EduVerificationForm } from '@/components/auth/EduVerificationForm';
import { requireAccountPageUser } from '@/lib/dal/page-guard';
import { getEnv } from '@/lib/env';

export default async function DashboardVerificationPage(): Promise<React.JSX.Element> {
  const profile = await requireAccountPageUser('/dashboard/verification');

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
