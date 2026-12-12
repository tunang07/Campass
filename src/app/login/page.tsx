import { redirect } from 'next/navigation';
import { LoginForm } from '@/components/auth/LoginForm';
import { getCurrentUserProfile } from '@/lib/auth/session';
import { getEnv, isLocalDemoAuthEnabled } from '@/lib/env';
import { sanitizeInternalRedirectPath } from '@/lib/utils';

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}): Promise<React.JSX.Element> {
  const profile = await getCurrentUserProfile();
  const params = await searchParams;
  const nextPath = sanitizeInternalRedirectPath(params.next, '/');

  if (profile) {
    redirect(nextPath);
  }

  const env = getEnv();
  const supabaseConfigured = !env.NEXT_PUBLIC_SUPABASE_URL.includes(
    'campass-demo.supabase.co'
  );

  return (
    <div className="min-h-[calc(100dvh-6rem)] bg-gradient-to-br from-[#ECFDF5]/60 via-[#F6F8FA] to-[#EEF2FF]/60 px-4 py-6 sm:py-12">
      <div className="mx-auto max-w-4xl">
        <LoginForm
          allowLocalDemo={isLocalDemoAuthEnabled(env)}
          supabaseConfigured={supabaseConfigured}
          nextPath={nextPath}
        />
      </div>
    </div>
  );
}
