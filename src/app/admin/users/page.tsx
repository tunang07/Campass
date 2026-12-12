import Link from 'next/link';
import {
  AdminLedgerTable,
  AdminSafeSpotsTable,
  AdminUsersTable,
} from '@/components/admin/AdminUsersTable';
import { AdminPagination } from '@/components/admin/AdminPagination';
import { AdminForbiddenView } from '@/components/admin/shell/AdminForbiddenView';
import { HANOI_DISTRICTS, HANOI_DISTRICT_LABELS } from '@/lib/constants/hanoi';
import {
  firstParam,
  parseBannedFilterParam,
  parseDistrictParam,
  parseEduFilterParam,
  parsePageParam,
  parseRoleFilterParam,
  parseSearchQueryParam,
  type RawSearchParams,
} from '@/lib/admin/query-params';
import { resolveAdminPageAccess } from '@/lib/admin/page-guard';
import {
  getAdminCamcoinLedgerAudit,
  getAdminSafeSpots,
  getAdminUsersDirectory,
} from '@/lib/dal/admin';
import type { AdminStaffRole } from '@/lib/dal/admin-types';
import { cn } from '@/lib/utils';

export const dynamic = 'force-dynamic';

const fieldClass =
  'h-9 rounded-md border border-zinc-200 bg-white px-2.5 text-[13px] text-zinc-900 outline-none focus:border-[#047857]';

export default async function AdminUsersPage({
  searchParams,
}: {
  searchParams: Promise<RawSearchParams>;
}): Promise<React.JSX.Element> {
  const access = await resolveAdminPageAccess('/admin/users');
  if (!access.ok) {
    return <AdminForbiddenView />;
  }
  const { staff } = access;

  const sp = await searchParams;
  const tab = firstParam(sp.tab) === 'ledger' ? 'ledger' : 'members';

  const tabClass = (active: boolean) =>
    cn(
      'inline-flex h-9 items-center rounded-md px-3.5 text-[13px] font-medium transition-colors',
      active ? 'bg-zinc-900 text-white' : 'text-zinc-600 hover:bg-zinc-100'
    );

  return (
    <div className="mx-auto max-w-[1400px] space-y-3">
      <div className="flex flex-wrap items-center gap-1 rounded-lg border border-zinc-200 bg-white p-1">
        <Link href="/admin/users" className={tabClass(tab === 'members')}>
          Thành viên &amp; Phân quyền
        </Link>
        <Link href="/admin/users?tab=ledger" className={tabClass(tab === 'ledger')}>
          Sổ cái CamCoin &amp; Điểm hẹn an toàn
        </Link>
      </div>

      {tab === 'members' ? (
        <MembersTab sp={sp} viewerId={staff.id} viewerRole={staff.role} />
      ) : (
        <LedgerTab sp={sp} viewerRole={staff.role} />
      )}
    </div>
  );
}

async function MembersTab({
  sp,
  viewerId,
  viewerRole,
}: {
  sp: RawSearchParams;
  viewerId: string;
  viewerRole: AdminStaffRole;
}): Promise<React.JSX.Element> {
  const q = parseSearchQueryParam(sp.q);
  const edu = parseEduFilterParam(sp.edu);
  const banned = parseBannedFilterParam(sp.banned);
  const role = parseRoleFilterParam(sp.role);
  const page = parsePageParam(sp.page);

  const directory = await getAdminUsersDirectory({ q, edu, banned, role, page });

  return (
    <section className="rounded-lg border border-zinc-200 bg-white">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-100 px-3.5 py-2.5">
        <h2 className="text-[13px] font-semibold">
          Thành viên <span className="font-normal text-zinc-500">({directory.totalCount})</span>
        </h2>
        <form method="get" action="/admin/users" className="flex flex-wrap items-center gap-1.5">
          <input
            type="search"
            name="q"
            defaultValue={q}
            placeholder="Tìm username / email / họ tên…"
            className={cn(fieldClass, 'w-56')}
            aria-label="Tìm thành viên"
          />
          <select name="edu" defaultValue={edu} className={fieldClass} aria-label="Lọc .edu.vn">
            <option value="all">Mọi .edu.vn</option>
            <option value="verified">Đã xác thực .edu.vn</option>
            <option value="unverified">Chưa xác thực</option>
          </select>
          <select name="banned" defaultValue={banned} className={fieldClass} aria-label="Lọc khóa">
            <option value="all">Mọi trạng thái</option>
            <option value="active">Đang hoạt động</option>
            <option value="banned">Đã khóa</option>
          </select>
          <select name="role" defaultValue={role} className={fieldClass} aria-label="Lọc vai trò">
            <option value="all">Mọi vai trò</option>
            <option value="USER">USER</option>
            <option value="MODERATOR">MODERATOR</option>
            <option value="ADMIN">ADMIN</option>
          </select>
          <button
            type="submit"
            className="h-9 rounded-md bg-zinc-900 px-3 text-[13px] font-medium text-white hover:bg-zinc-800"
          >
            Lọc
          </button>
        </form>
      </header>

      <AdminUsersTable
        rows={directory.items}
        viewerId={viewerId}
        viewerRole={viewerRole}
      />
      <AdminPagination
        basePath="/admin/users"
        query={{
          q,
          edu: edu === 'all' ? undefined : edu,
          banned: banned === 'all' ? undefined : banned,
          role: role === 'all' ? undefined : role,
        }}
        page={directory.page}
        totalPages={directory.totalPages}
        totalCount={directory.totalCount}
      />
    </section>
  );
}

async function LedgerTab({
  sp,
  viewerRole,
}: {
  sp: RawSearchParams;
  viewerRole: AdminStaffRole;
}): Promise<React.JSX.Element> {
  const spotQ = parseSearchQueryParam(sp.sq);
  const spotDistrict = parseDistrictParam(sp.sd);

  const [ledger, spots] = await Promise.all([
    getAdminCamcoinLedgerAudit(50),
    getAdminSafeSpots({ q: spotQ, district: spotDistrict }),
  ]);

  return (
    <div className="space-y-4">
      <section className="rounded-lg border border-zinc-200 bg-white">
        <header className="border-b border-zinc-100 px-3.5 py-2.5">
          <h2 className="text-[13px] font-semibold">
            50 bút toán CamCoin mới nhất{' '}
            <span className="font-normal text-zinc-500">
              (sổ cái bất biến — chỉ đọc, không thể sửa / xóa)
            </span>
          </h2>
        </header>
        <AdminLedgerTable rows={ledger} />
      </section>

      <section className="rounded-lg border border-zinc-200 bg-white">
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-100 px-3.5 py-2.5">
          <h2 className="text-[13px] font-semibold">
            Điểm hẹn công cộng an toàn Hà Nội{' '}
            {viewerRole === 'MODERATOR' ? (
              <span className="font-normal text-zinc-500">(chỉ ADMIN được bật / tắt)</span>
            ) : null}
          </h2>
          <form method="get" action="/admin/users" className="flex flex-wrap items-center gap-1.5">
            <input type="hidden" name="tab" value="ledger" />
            <input
              type="search"
              name="sq"
              defaultValue={spotQ}
              placeholder="Tìm điểm hẹn…"
              className={cn(fieldClass, 'w-44')}
              aria-label="Tìm điểm hẹn"
            />
            <select name="sd" defaultValue={spotDistrict} className={fieldClass} aria-label="Lọc quận">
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
        <AdminSafeSpotsTable rows={spots} canEdit={viewerRole === 'ADMIN'} />
      </section>
    </div>
  );
}
