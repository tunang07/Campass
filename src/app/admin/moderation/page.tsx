import Link from 'next/link';
import { AdminListingsTable, AdminBundlesTable } from '@/components/admin/AdminListingsTable';
import { AdminModerationPanel } from '@/components/admin/AdminModerationPanel';
import { AdminPagination } from '@/components/admin/AdminPagination';
import { AdminForbiddenView } from '@/components/admin/shell/AdminForbiddenView';
import { ADMIN_LISTING_STATUS_FILTERS } from '@/lib/dal/admin-types';
import { HANOI_DISTRICTS, HANOI_DISTRICT_LABELS } from '@/lib/constants/hanoi';
import {
  firstParam,
  parseBundleStatusParam,
  parseDistrictParam,
  parseListingStatusParam,
  parsePageParam,
  parseSearchQueryParam,
  type RawSearchParams,
} from '@/lib/admin/query-params';
import { resolveAdminPageAccess } from '@/lib/admin/page-guard';
import {
  getAdminBundlesPage,
  getAdminListingsPage,
  getAdminModerationQueue,
} from '@/lib/dal/admin';
import { cn } from '@/lib/utils';

export const dynamic = 'force-dynamic';

const fieldClass =
  'h-9 rounded-md border border-zinc-200 bg-white px-2.5 text-[13px] text-zinc-900 outline-none focus:border-[#047857]';

export default async function AdminModerationPage({
  searchParams,
}: {
  searchParams: Promise<RawSearchParams>;
}): Promise<React.JSX.Element> {
  const access = await resolveAdminPageAccess('/admin/moderation');
  if (!access.ok) {
    return <AdminForbiddenView />;
  }
  const { staff } = access;

  const sp = await searchParams;
  const tab = firstParam(sp.tab) === 'manage' ? 'manage' : 'queue';

  const tabClass = (active: boolean) =>
    cn(
      'inline-flex h-9 items-center rounded-md px-3.5 text-[13px] font-medium transition-colors',
      active ? 'bg-zinc-900 text-white' : 'text-zinc-600 hover:bg-zinc-100'
    );

  return (
    <div className="mx-auto max-w-[1400px] space-y-3">
      <div className="flex flex-wrap items-center gap-1 rounded-lg border border-zinc-200 bg-white p-1">
        <Link href="/admin/moderation" className={tabClass(tab === 'queue')}>
          Hàng đợi kiểm duyệt
        </Link>
        <Link href="/admin/moderation?tab=manage" className={tabClass(tab === 'manage')}>
          Quản lý tin đăng &amp; Combo
        </Link>
      </div>

      {tab === 'queue' ? (
        <AdminModerationPanel
          entries={await getAdminModerationQueue()}
          viewerId={staff.id}
          viewerRole={staff.role}
        />
      ) : (
        <ManageTab sp={sp} />
      )}
    </div>
  );
}

async function ManageTab({
  sp,
}: {
  sp: RawSearchParams;
}): Promise<React.JSX.Element> {
  const q = parseSearchQueryParam(sp.q);
  const status = parseListingStatusParam(sp.status);
  const district = parseDistrictParam(sp.district);
  const page = parsePageParam(sp.page);
  const bundleQ = parseSearchQueryParam(sp.bq);
  const bundleStatus = parseBundleStatusParam(sp.bstatus);
  const bundlePage = parsePageParam(sp.bpage);

  const [listingPage, bundlePageData] = await Promise.all([
    getAdminListingsPage({ q, status, district, page }),
    getAdminBundlesPage({ q: bundleQ, status: bundleStatus, page: bundlePage }),
  ]);

  const listingQuery = {
    tab: 'manage',
    q,
    status: status === 'ALL' ? undefined : status,
    district: district === 'ALL' ? undefined : district,
    bq: bundleQ,
    bstatus: bundleStatus === 'ALL' ? undefined : bundleStatus,
    bpage: bundlePage > 1 ? String(bundlePage) : undefined,
  };
  const bundleQuery = {
    tab: 'manage',
    q,
    status: status === 'ALL' ? undefined : status,
    district: district === 'ALL' ? undefined : district,
    page: page > 1 ? String(page) : undefined,
    bq: bundleQ,
    bstatus: bundleStatus === 'ALL' ? undefined : bundleStatus,
  };

  return (
    <div className="space-y-4">
      <section className="rounded-lg border border-zinc-200 bg-white">
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-100 px-3.5 py-2.5">
          <h2 className="text-[13px] font-semibold">Tin đăng</h2>
          <form method="get" action="/admin/moderation" className="flex flex-wrap items-center gap-1.5">
            <input type="hidden" name="tab" value="manage" />
            {bundleQ ? <input type="hidden" name="bq" value={bundleQ} /> : null}
            {bundleStatus !== 'ALL' ? (
              <input type="hidden" name="bstatus" value={bundleStatus} />
            ) : null}
            <input
              type="search"
              name="q"
              defaultValue={q}
              placeholder="Tìm tiếng Việt không dấu hoặc @người bán…"
              className={cn(fieldClass, 'w-56')}
              aria-label="Tìm tin đăng"
            />
            <select name="status" defaultValue={status} className={fieldClass} aria-label="Lọc trạng thái">
              {ADMIN_LISTING_STATUS_FILTERS.map((s) => (
                <option key={s} value={s}>
                  {s === 'ALL' ? 'Mọi trạng thái' : s}
                </option>
              ))}
            </select>
            <select name="district" defaultValue={district} className={fieldClass} aria-label="Lọc quận">
              <option value="ALL">Mọi quận</option>
              {HANOI_DISTRICTS.map((d) => (
                <option key={d} value={d}>
                  {HANOI_DISTRICT_LABELS[d]}
                </option>
              ))}
            </select>
            <button
              type="submit"
              className="h-9 rounded-md bg-zinc-900 px-3 text-[13px] font-medium text-white hover:bg-zinc-800"
            >
              Lọc
            </button>
          </form>
        </header>
        <AdminListingsTable rows={listingPage.items} />
        <AdminPagination
          basePath="/admin/moderation"
          query={listingQuery}
          page={listingPage.page}
          totalPages={listingPage.totalPages}
          totalCount={listingPage.totalCount}
        />
      </section>

      <section className="rounded-lg border border-zinc-200 bg-white">
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-100 px-3.5 py-2.5">
          <h2 className="text-[13px] font-semibold">Combo dọn phòng</h2>
          <form method="get" action="/admin/moderation" className="flex flex-wrap items-center gap-1.5">
            <input type="hidden" name="tab" value="manage" />
            {q ? <input type="hidden" name="q" value={q} /> : null}
            {status !== 'ALL' ? <input type="hidden" name="status" value={status} /> : null}
            {district !== 'ALL' ? <input type="hidden" name="district" value={district} /> : null}
            <input
              type="search"
              name="bq"
              defaultValue={bundleQ}
              placeholder="Tìm tên Combo / @người bán…"
              className={cn(fieldClass, 'w-52')}
              aria-label="Tìm Combo"
            />
            <select name="bstatus" defaultValue={bundleStatus} className={fieldClass} aria-label="Lọc trạng thái Combo">
              <option value="ALL">Mọi trạng thái</option>
              <option value="ACTIVE">ACTIVE</option>
              <option value="CLOSED">CLOSED</option>
            </select>
            <button
              type="submit"
              className="h-9 rounded-md bg-zinc-900 px-3 text-[13px] font-medium text-white hover:bg-zinc-800"
            >
              Lọc
            </button>
          </form>
        </header>
        <AdminBundlesTable rows={bundlePageData.items} />
        <AdminPagination
          basePath="/admin/moderation"
          query={bundleQuery}
          pageParam="bpage"
          page={bundlePageData.page}
          totalPages={bundlePageData.totalPages}
          totalCount={bundlePageData.totalCount}
        />
      </section>
    </div>
  );
}
