import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { PrivacyCenterPanel } from '@/components/auth/PrivacyCenterPanel';
import { requireAccountPageUser } from '@/lib/dal/page-guard';

export default async function DashboardPrivacyCenterPage(): Promise<React.JSX.Element> {
  const profile = await requireAccountPageUser('/dashboard/privacy');

  return (
    <div className="mx-auto max-w-3xl space-y-5 px-4 py-8">
      <Link
        href="/dashboard/profile"
        className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-slate-900"
      >
        <ArrowLeft className="h-3.5 w-3.5" />
        Quay lại Hồ sơ cá nhân
      </Link>

      <PrivacyCenterPanel username={profile.username} />
    </div>
  );
}
