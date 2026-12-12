import Link from 'next/link';
import { redirect } from 'next/navigation';
import { ensureDatabaseReady } from '@/db/ensure-ready';
import { db } from '@/db';
import { MyBundlesManager } from '@/components/bundles/MyBundlesManager';
import { listMyBundles } from '@/lib/bundles/my-bundles';
import { isDalAuthorizationError, requireUser } from '@/lib/dal/auth';
import { Button } from '@/components/ui/button';

export default async function DashboardBundlesPage(): Promise<React.JSX.Element> {
  let profile: Awaited<ReturnType<typeof requireUser>>;
  try {
    profile = await requireUser();
  } catch (error) {
    if (isDalAuthorizationError(error) && error.code === 'ONBOARDING_REQUIRED') {
      redirect('/onboarding');
    }
    redirect('/login?next=/dashboard/bundles');
  }

  await ensureDatabaseReady();
  const bundles = await listMyBundles(profile.id, db);

  return (
    <div className="mx-auto w-full max-w-4xl space-y-5 px-4 py-6 sm:px-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-bold text-zinc-900">Combo dọn phòng của tôi</h1>
          <p className="text-xs text-zinc-500">
            Quản lý, đóng / mở lại và tải poster chia sẻ cho từng Combo.
          </p>
        </div>
        <Button asChild size="sm">
          <Link href="/bundles/new">+ Tạo mới</Link>
        </Button>
      </div>

      <MyBundlesManager bundles={bundles} />
    </div>
  );
}
