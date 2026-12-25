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
  searchParams: Promise<{ next?: string; error?: string }>;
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

  let devDemoSlot: React.ReactNode = null;
  if (process.env.NODE_ENV === 'development' && isLocalDemoAuthEnabled(env)) {
    const { LoginLocalDemoCard } = await import(
      '@/components/auth/LoginLocalDemoCard'
    );
    devDemoSlot = <LoginLocalDemoCard nextPath={nextPath} />;
  }

  return (
    <div className="px-4 py-8 sm:py-12">
      <div className="mx-auto max-w-4xl space-y-5">
        <LoginForm
          supabaseConfigured={supabaseConfigured}
          nextPath={nextPath}
          initialErrorCode={params.error}
          turnstileSiteKey={env.NEXT_PUBLIC_TURNSTILE_SITE_KEY}
        />
        {devDemoSlot}
      </div>
    </div>
  );
}

export default function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; error?: string }>;
}): React.JSX.Element {
  return (
    <Suspense fallback={<LoginPageSkeleton />}>
      <LoginContent searchParams={searchParams} />
    </Suspense>
  );
}
