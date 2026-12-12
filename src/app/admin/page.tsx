import Link from 'next/link';
import { Database, Mail } from 'lucide-react';
import { AdminEmailTestPanel } from '@/components/admin/AdminEmailTestPanel';
import { AdminMaintenanceButton } from '@/components/admin/AdminMaintenanceButton';
import { AdminForbiddenView } from '@/components/admin/shell/AdminForbiddenView';
import { HANOI_DISTRICT_LABELS } from '@/lib/constants/hanoi';
import { resolveAdminPageAccess } from '@/lib/admin/page-guard';
import { getAdminOverviewData, getAdminSystemHealth } from '@/lib/dal/admin';
import { formatReferencePriceVnd } from '@/lib/utils';

export const dynamic = 'force-dynamic';

function KpiCard({
  label,
  value,
  sub,
  tone = 'default',
}: {
  label: string;
  value: string;
  sub: string;
  tone?: 'default' | 'danger';
}): React.JSX.Element {
  return (
    <div className="rounded-lg border border-zinc-200 bg-white p-3.5">
      <p className="text-[11px] font-medium uppercase tracking-wide text-zinc-500">
        {label}
      </p>
      <p
        className={`mt-1 text-2xl font-semibold tabular-nums ${
          tone === 'danger' ? 'text-[#DC2626]' : 'text-zinc-900'
        }`}
      >
        {value}
      </p>
      <p className="mt-0.5 text-[12px] text-zinc-500 tabular-nums">{sub}</p>
    </div>
  );
}

export default async function AdminOverviewPage(): Promise<React.JSX.Element> {
  const access = await resolveAdminPageAccess('/admin');
  if (!access.ok) {
    return <AdminForbiddenView />;
  }
  const { staff } = access;

  const [data, health] = await Promise.all([
    getAdminOverviewData(),
    getAdminSystemHealth(),
  ]);
  const { kpis } = data;

  const brevoLimit = Math.max(1, health.quota.brevoFreeLimit);
  const quotaPct = Math.min(
    100,
    Math.round((health.quota.usedToday / brevoLimit) * 100)
  );
  const quotaBar =
    quotaPct >= 90 ? 'bg-[#DC2626]' : quotaPct >= 70 ? 'bg-[#D97706]' : 'bg-[#059669]';

  return (
    <div className="mx-auto max-w-[1400px] space-y-4">
      <section
        aria-label="Chỉ số vận hành"
        className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4"
      >
        <KpiCard
          label="Tin đang mở"
          value={String(kpis.activeListingsCount)}
          sub="Tin ACTIVE chưa gỡ"
        />
        <KpiCard
          label="Báo cáo chờ duyệt"
          value={String(kpis.openReportsCount)}
          sub={`${kpis.flaggedListingsCount} tin bị gắn cờ / ẩn`}
          tone={kpis.openReportsCount > 0 ? 'danger' : 'default'}
        />
        <KpiCard
          label="Lịch hẹn thành công / Bùng hẹn"
          value={`${kpis.completedAppointmentsCount} / ${kpis.noShowAppointmentsCount}`}
          sub="COMPLETED_PASSED / NO_SHOW_FLAGGED"
          tone={kpis.noShowAppointmentsCount > 0 ? 'danger' : 'default'}
        />
        <KpiCard
          label="Thành viên .edu.vn"
          value={String(kpis.eduVerifiedUsersCount)}
          sub={`trên ${kpis.totalUsersCount} thành viên`}
        />
      </section>

      <div className="grid gap-4 xl:grid-cols-2">
        <section className="rounded-lg border border-zinc-200 bg-white">
          <header className="flex items-center justify-between border-b border-zinc-100 px-3.5 py-2.5">
            <h2 className="text-[13px] font-semibold">Báo cáo khẩn mới nhất</h2>
            <Link
              href="/admin/moderation"
              className="text-[12px] font-medium text-[#047857] hover:underline"
            >
              Mở hàng đợi →
            </Link>
          </header>
          {data.urgentReports.length === 0 ? (
            <p className="px-3.5 py-6 text-center text-[13px] text-zinc-500">
              Không có báo cáo nào đang mở.
            </p>
          ) : (
            <ul className="divide-y divide-zinc-100">
              {data.urgentReports.map((report) => (
                <li key={report.id} className="flex items-start justify-between gap-3 px-3.5 py-2.5">
                  <div className="min-w-0">
                    <p className="truncate font-medium text-zinc-900">{report.listingTitle}</p>
                    <p className="text-[12px] text-zinc-500">
                      {report.reason} • báo bởi @{report.reporterUsername}
                    </p>
                  </div>
                  <span className="shrink-0 text-[11px] text-zinc-500 tabular-nums">
                    {new Date(report.createdAtIso).toLocaleString('vi-VN')}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="rounded-lg border border-zinc-200 bg-white">
          <header className="border-b border-zinc-100 px-3.5 py-2.5">
            <h2 className="text-[13px] font-semibold">
              Lịch hẹn NO_SHOW_FLAGGED cần rà soát
            </h2>
          </header>
          {data.noShowAppointments.length === 0 ? (
            <p className="px-3.5 py-6 text-center text-[13px] text-zinc-500">
              Chưa có lịch hẹn nào bị gắn cờ bùng hẹn.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[12px]">
                <thead className="border-b border-zinc-100 text-zinc-500">
                  <tr>
                    <th className="px-3.5 py-2 font-medium">Mã hẹn</th>
                    <th className="px-2 py-2 font-medium">Tin</th>
                    <th className="px-2 py-2 font-medium">Mua / Bán</th>
                    <th className="px-2 py-2 font-medium">Điểm hẹn</th>
                    <th className="px-2 py-2 font-medium">Báo bởi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100">
                  {data.noShowAppointments.map((appt) => (
                    <tr key={appt.id}>
                      <td className="px-3.5 py-2 font-mono">{appt.appointmentCode}</td>
                      <td className="max-w-[160px] truncate px-2 py-2">{appt.listingTitle}</td>
                      <td className="px-2 py-2">
                        @{appt.buyerUsername} / @{appt.sellerUsername}
                      </td>
                      <td className="px-2 py-2">{appt.landmarkShortName}</td>
                      <td className="px-2 py-2">
                        {appt.noShowReportedByUsername
                          ? `@${appt.noShowReportedByUsername}`
                          : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <section className="rounded-lg border border-zinc-200 bg-white">
          <header className="border-b border-zinc-100 px-3.5 py-2.5">
            <h2 className="text-[13px] font-semibold">Thống kê theo Quận Hà Nội</h2>
          </header>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[12px]">
              <thead className="border-b border-zinc-100 text-zinc-500">
                <tr>
                  <th className="px-3.5 py-2 font-medium">Quận</th>
                  <th className="px-2 py-2 text-right font-medium">Tổng tin</th>
                  <th className="px-2 py-2 text-right font-medium">Tặng 0đ</th>
                  <th className="px-2 py-2 text-right font-medium">Tỷ lệ pass</th>
                  <th className="px-3.5 py-2 text-right font-medium">Giá TB</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 tabular-nums">
                {data.districtAnalytics.map((row) => (
                  <tr key={row.district}>
                    <td className="px-3.5 py-2 font-medium">
                      {HANOI_DISTRICT_LABELS[row.district] ?? row.district}
                    </td>
                    <td className="px-2 py-2 text-right">{row.total_listings}</td>
                    <td className="px-2 py-2 text-right">{row.giveaway_listings}</td>
                    <td className="px-2 py-2 text-right">{row.pass_rate_percent}%</td>
                    <td className="px-3.5 py-2 text-right">
                      {formatReferencePriceVnd(Number(row.avg_reference_price_vnd))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="rounded-lg border border-zinc-200 bg-white">
          <header className="border-b border-zinc-100 px-3.5 py-2.5">
            <h2 className="text-[13px] font-semibold">Cụm trường &amp; Ga Metro nóng nhất</h2>
          </header>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[12px]">
              <thead className="border-b border-zinc-100 text-zinc-500">
                <tr>
                  <th className="px-3.5 py-2 font-medium">Điểm</th>
                  <th className="px-2 py-2 font-medium">Loại</th>
                  <th className="px-2 py-2 text-right font-medium">Tin</th>
                  <th className="px-3.5 py-2 text-right font-medium">Lịch hẹn</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 tabular-nums">
                {data.landmarkAnalytics.map((row) => (
                  <tr key={row.landmark_id}>
                    <td className="px-3.5 py-2 font-medium">{row.landmark_short_name}</td>
                    <td className="px-2 py-2 text-zinc-500">{row.landmark_type}</td>
                    <td className="px-2 py-2 text-right">{row.total_listings}</td>
                    <td className="px-3.5 py-2 text-right">{row.total_appointments}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      <section
        id="system-health"
        className="scroll-mt-16 rounded-lg border border-zinc-200 bg-white"
      >
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-100 px-3.5 py-2.5">
          <h2 className="text-[13px] font-semibold">
            Trạng thái hệ thống &amp; Kiểm thử email .edu.vn
          </h2>
          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            <span className="inline-flex items-center gap-1 rounded-md border border-zinc-200 bg-zinc-50 px-2 py-0.5 font-medium">
              <Database className="h-3 w-3" />
              {health.dbEngine === 'SUPABASE_POSTGRES'
                ? 'Supabase PostgreSQL'
                : 'Local PGlite'}
            </span>
            <span className="inline-flex items-center gap-1 rounded-md border border-zinc-200 bg-zinc-50 px-2 py-0.5 font-mono font-medium">
              <Mail className="h-3 w-3" />
              EMAIL_MODE={health.emailMode}
            </span>
            {staff.role === 'ADMIN' ? <AdminMaintenanceButton /> : null}
          </div>
        </header>

        <div className="grid gap-4 p-3.5 lg:grid-cols-2">
          <div className="space-y-3">
            <div>
              <div className="flex items-center justify-between text-[12px]">
                <span className="font-medium">Hạn ngạch email hôm nay</span>
                <span className="font-mono font-semibold tabular-nums">
                  {health.quota.usedToday} / {health.quota.brevoFreeLimit}
                </span>
              </div>
              <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-zinc-100">
                <div
                  className={`h-full rounded-full ${quotaBar}`}
                  style={{ width: `${Math.max(quotaPct, 2)}%` }}
                />
              </div>
              <p className="mt-1.5 text-[11px] text-zinc-500">
                Dự phòng OTP .edu.vn: <strong>{health.quota.remainingForOtp}</strong> thư •
                Resend failover:{' '}
                <strong>{health.resendFailoverConfigured ? 'Sẵn sàng' : 'Chưa gắn'}</strong> •
                Email Wishlist: <strong>{health.wishlistEmailsEnabled ? 'Bật' : 'Tắt'}</strong>
              </p>
              <p className="mt-0.5 text-[11px] text-zinc-500">
                Gửi từ <code className="font-mono">{health.senderEmail}</code> • Reply-To{' '}
                <code className="font-mono">{health.supportEmail}</code>
              </p>
            </div>

            <AdminEmailTestPanel canSend={staff.role === 'ADMIN'} />
          </div>

          <div>
            <p className="mb-1.5 text-[12px] font-medium">Nhật ký gửi thư gần nhất</p>
            {health.recentLogs.length === 0 ? (
              <p className="text-[12px] text-zinc-500">
                Chưa có email nào phát sinh trên instance hiện tại.
              </p>
            ) : (
              <div className="max-h-56 overflow-auto rounded-md border border-zinc-200">
                <table className="w-full text-left text-[11px]">
                  <thead className="bg-zinc-50 text-zinc-500">
                    <tr>
                      <th className="px-2 py-1.5 font-medium">Tag</th>
                      <th className="px-2 py-1.5 font-medium">Miền nhận</th>
                      <th className="px-2 py-1.5 font-medium">Trạng thái</th>
                      <th className="px-2 py-1.5 text-right font-medium">Thử / ms</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100">
                    {health.recentLogs.map((log, idx) => (
                      <tr key={`${log.timestamp}-${idx}`}>
                        <td className="px-2 py-1.5 font-medium">{log.tag}</td>
                        <td className="px-2 py-1.5">{log.recipientDomain}</td>
                        <td className="px-2 py-1.5">{log.status}</td>
                        <td className="px-2 py-1.5 text-right tabular-nums">
                          {log.attempts}x / {log.durationMs}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
