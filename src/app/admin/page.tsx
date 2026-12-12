import Link from 'next/link';
import { redirect } from 'next/navigation';
import {
  Activity,
  BarChart3,
  Database,
  MailCheck,
  ShieldAlert,
} from 'lucide-react';
import {
  getAdminDashboardData,
  getAdminEmailDiagnostics,
} from '@/actions/admin.actions';
import { AdminModerationPanel } from '@/components/admin/AdminModerationPanel';
import { db } from '@/db';
import {
  getAuthenticatedIdentity,
  getCurrentUserProfile,
} from '@/lib/auth/session';
import { HANOI_DISTRICT_LABELS } from '@/lib/constants/hanoi';
import { getEnv } from '@/lib/env';
import { formatReferencePriceVnd } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

export default async function AdminPage(): Promise<React.JSX.Element> {
  const identity = await getAuthenticatedIdentity();
  if (!identity) {
    redirect('/login?next=/admin');
  }

  const profile = await getCurrentUserProfile();
  if (!profile) {
    redirect('/onboarding');
  }

  if (profile.role !== 'ADMIN' && profile.role !== 'MODERATOR') {
    return (
      <div className="mx-auto max-w-xl px-4 py-16 text-center">
        <Card className="border-red-200 bg-red-50/40">
          <CardContent className="space-y-2 p-8">
            <ShieldAlert className="mx-auto h-8 w-8 text-[#DC2626]" />
            <h1 className="text-lg font-bold text-red-950">
              403 — Khu vực Dành riêng cho Ban Điều hành
            </h1>
            <p className="text-xs text-red-900">
              Chỉ tài khoản có vai trò <code>ADMIN</code> hoặc <code>MODERATOR</code> mới được phép
              truy cập bảng điều khiển kiểm duyệt.
            </p>
          </CardContent>
        </Card>
      </div>
    );
  }

  const [data, diag, env] = await Promise.all([
    getAdminDashboardData(db),
    getAdminEmailDiagnostics(db),
    Promise.resolve(getEnv()),
  ]);

  const brevoLimit = Math.max(1, diag.quota.brevoFreeLimit);
  const quotaPct = Math.min(
    100,
    Math.round((diag.quota.usedToday / brevoLimit) * 100)
  );
  const quotaBarColor =
    quotaPct >= 90
      ? 'bg-[#DC2626]'
      : quotaPct >= 70
        ? 'bg-[#D97706]'
        : 'bg-[#059669]';
  const quotaLevelLabel =
    quotaPct >= 90
      ? 'Nguy hiểm (>= 90%)'
      : quotaPct >= 70
        ? 'Cảnh báo (>= 70%)'
        : 'An toàn';

  const isSupabaseReal = !env.NEXT_PUBLIC_SUPABASE_URL.includes(
    'campass-demo.supabase.co'
  );

  return (
    <div className="mx-auto max-w-7xl space-y-6 px-4 py-6 sm:px-6">
      {/* Header Operations Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Operations Console &amp; Kiểm Duyệt CamPass
          </h1>
          <p className="text-xs text-slate-500">
            Vận hành bởi @{profile.username} ({profile.role})
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant={isSupabaseReal ? 'default' : 'warning'}>
            <Database className="h-3 w-3" />
            {isSupabaseReal ? 'Supabase Live' : 'Local PGlite Sandbox'}
          </Badge>
          <Badge variant="edu">EMAIL_MODE={env.EMAIL_MODE}</Badge>
          <Button asChild size="sm" variant="outline">
            <Link href="/admin/email-test">
              <MailCheck className="h-4 w-4 text-[#059669]" />
              Kiểm thử Email .edu.vn
            </Link>
          </Button>
        </div>
      </div>

      {/* Bảng Chẩn đoán Trạng thái Hệ thống & Quỹ Brevo Quota (3 ngưỡng cảnh báo) */}
      <section className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardContent className="space-y-3 p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="flex items-center gap-2 text-sm font-bold text-slate-900">
                <Activity className="h-4 w-4 text-[#059669]" />
                Quỹ hạn ngạch Email Brevo hôm nay
              </span>
              <div className="flex items-center gap-2">
                <Badge
                  variant={
                    quotaPct >= 90
                      ? 'danger'
                      : quotaPct >= 70
                        ? 'warning'
                        : 'default'
                  }
                >
                  {quotaLevelLabel}
                </Badge>
                <span className="font-mono text-sm font-bold text-slate-900 tabular-nums">
                  {diag.quota.usedToday} / {diag.quota.brevoFreeLimit}
                </span>
              </div>
            </div>
            <div className="h-2.5 w-full overflow-hidden rounded-full bg-[#EEF2F6]">
              <div
                className={`h-full rounded-full transition-all ${quotaBarColor}`}
                style={{ width: `${Math.max(quotaPct, 2)}%` }}
              />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
              <span>
                Dự phòng riêng cho OTP .edu.vn:{' '}
                <strong className="text-slate-800 tabular-nums">
                  {diag.quota.remainingForOtp} thư
                </strong>
              </span>
              <span>
                Resend Auto-Failover:{' '}
                <strong className="text-slate-800">
                  {diag.resendFailoverConfigured ? 'Sẵn sàng (429)' : 'Chưa gắn'}
                </strong>
              </span>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="space-y-2 p-5">
            <p className="text-xs font-bold uppercase tracking-wider text-slate-500">
              Nhật ký gửi thư gần nhất
            </p>
            {diag.recentLogs.length === 0 ? (
              <p className="text-xs text-slate-500">
                Chưa có email nào phát sinh trên instance hiện tại.
              </p>
            ) : (
              <div className="space-y-1.5">
                {diag.recentLogs.slice(0, 3).map((log, idx) => (
                  <div
                    key={`${log.timestamp}-${idx}`}
                    className="flex items-center justify-between gap-2 text-xs"
                  >
                    <span className="truncate font-medium text-slate-700">
                      {log.tag} • {log.recipientDomain}
                    </span>
                    <Badge
                      variant={log.status === 'DELIVERED' ? 'default' : 'warning'}
                      className="px-2 py-0 text-[10px]"
                    >
                      {log.status}
                    </Badge>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </section>

      {/* 2-Pane Linear Moderation Workbench */}
      <AdminModerationPanel
        flaggedListings={data.flaggedListings}
        openReports={data.openReports}
      />

      {/* Analytical SQL Views */}
      <div className="grid gap-5 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <BarChart3 className="h-5 w-5 text-[#059669]" />
              Thống kê theo Quận Hà Nội
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 text-slate-500">
                  <tr>
                    <th className="py-2 font-bold">Quận / Khu vực</th>
                    <th className="py-2 font-bold">Tổng tin</th>
                    <th className="py-2 font-bold">Tặng 0đ</th>
                    <th className="py-2 font-bold">Tỷ lệ Pass</th>
                    <th className="py-2 font-bold">Giá TB</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 tabular-nums">
                  {data.districtAnalytics.map((row) => (
                    <tr key={row.district}>
                      <td className="py-2.5 font-semibold text-slate-900">
                        {HANOI_DISTRICT_LABELS[row.district] ?? row.district}
                      </td>
                      <td className="py-2.5">{row.total_listings}</td>
                      <td className="py-2.5 text-[#B45309]">
                        {row.giveaway_listings}
                      </td>
                      <td className="py-2.5 font-bold text-[#059669]">
                        {row.pass_rate_percent}%
                      </td>
                      <td className="py-2.5">
                        {formatReferencePriceVnd(row.avg_reference_price_vnd)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <BarChart3 className="h-5 w-5 text-[#4F46E5]" />
              Điểm nóng Trường học &amp; Ga Metro
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 text-slate-500">
                  <tr>
                    <th className="py-2 font-bold">Trường / Ga Metro</th>
                    <th className="py-2 font-bold">Loại</th>
                    <th className="py-2 font-bold">Tin đăng</th>
                    <th className="py-2 font-bold">Lịch hẹn</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 tabular-nums">
                  {data.landmarkAnalytics.map((row) => (
                    <tr key={row.landmark_id}>
                      <td className="py-2.5 font-semibold text-slate-900">
                        {row.landmark_short_name}
                      </td>
                      <td className="py-2.5 text-slate-500">
                        {row.landmark_type}
                      </td>
                      <td className="py-2.5">{row.total_listings}</td>
                      <td className="py-2.5 font-bold text-[#4F46E5]">
                        {row.total_appointments}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
