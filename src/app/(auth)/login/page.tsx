import React, { Suspense } from 'react';
import { redirect } from 'next/navigation';
import { LoginForm } from '@/components/auth/LoginForm';
import { Skeleton } from '@/components/ui/skeleton';
import { getCurrentUserProfile } from '@/lib/auth/session';
import { getEnv, isLocalDemoAuthEnabled } from '@/lib/env';
import { sanitizeInternalRedirectPath } from '@/lib/utils';

function LoginPageSkeleton(): React.JSX.Element {
  return (
    <div className="px-4 py-8 sm:py-12">
      <div className="mx-auto max-w-4xl">
        <Skeleton className="h-[420px] w-full rounded-2xl" />
      </div>
    </div>
  );
}

async function LoginContent({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}): Promise<React.JSX.Element> {
  const [profile, params] = await Promise.all([
    getCurrentUserProfile(),
    searchParams,
  ]);
  const nextPath = sanitizeInternalRedirectPath(params.next, '/');

  if (profile) {
    redirect(nextPath);
  }

  const env = getEnv();
  const supabaseConfigured = !env.NEXT_PUBLIC_SUPABASE_URL.includes(
    'campass-demo.supabase.co'
  );

  return (
    <div className="px-4 py-8 sm:py-12">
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

export default function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}): React.JSX.Element {
  return (
    <Suspense fallback={<LoginPageSkeleton />}>
      <LoginContent searchParams={searchParams} />
    </Suspense>
  );
}
