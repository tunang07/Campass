import Link from 'next/link';
import { MyBundlesManager } from '@/components/bundles/MyBundlesManager';
import { listMyBundles } from '@/lib/bundles/my-bundles';
import { requireAccountPageUser } from '@/lib/dal/page-guard';
import { Button } from '@/components/ui/button';

export default async function DashboardBundlesPage(): Promise<React.JSX.Element> {
  const profile = await requireAccountPageUser('/dashboard/bundles');

  const bundles = await listMyBundles(profile.id);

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
