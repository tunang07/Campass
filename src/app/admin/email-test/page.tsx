import Link from 'next/link';
import { redirect } from 'next/navigation';
import { ArrowLeft, Mail, ShieldCheck } from 'lucide-react';
import { getAdminEmailDiagnostics } from '@/actions/admin.actions';
import { AdminEmailTestPanel } from '@/components/admin/AdminEmailTestPanel';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  getAuthenticatedIdentity,
  getCurrentUserProfile,
} from '@/lib/auth/session';

export default async function AdminEmailTestPage(): Promise<React.JSX.Element> {
  const identity = await getAuthenticatedIdentity();
  if (!identity) {
    redirect('/login?next=/admin/email-test');
  }

  const profile = await getCurrentUserProfile();
  if (!profile) {
    redirect('/onboarding');
  }

  if (profile.role !== 'ADMIN' && profile.role !== 'MODERATOR') {
    redirect('/');
  }

  const diag = await getAdminEmailDiagnostics();

  return (
    <div className="mx-auto max-w-4xl space-y-6 px-4 py-8 sm:px-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="space-y-1">
          <Badge variant="edu">
            <ShieldCheck className="h-3 w-3" />
            Admin Email Deliverability &amp; Quota Console
          </Badge>
          <h1 className="text-2xl font-extrabold text-slate-900">
            Kiểm Thử Giao Thư .edu.vn &amp; Hạn Ngạch Bền Vững PostgreSQL
          </h1>
        </div>
        <Button asChild variant="outline" size="sm">
          <Link href="/admin">
            <ArrowLeft className="h-4 w-4" />
            Quay lại /admin
          </Link>
        </Button>
      </div>

      <div className="grid gap-3 sm:grid-cols-4">
        <Card>
          <CardContent className="p-4">
            <p className="text-[11px] font-semibold text-slate-500">Chế độ hiện tại</p>
            <p className="mt-1 font-mono text-sm font-extrabold text-emerald-700">
              {diag.emailMode}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-[11px] font-semibold text-slate-500">Đã dùng hôm nay (DB)</p>
            <p className="mt-1 font-mono text-sm font-extrabold text-slate-900">
              {diag.quota.usedToday} / {diag.quota.brevoFreeLimit}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-[11px] font-semibold text-slate-500">Dự phòng OTP .edu.vn</p>
            <p className="mt-1 font-mono text-sm font-extrabold text-sky-700">
              {diag.quota.remainingForOtp} thư
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-[11px] font-semibold text-slate-500">Resend Failover</p>
            <p className="mt-1 text-sm font-extrabold text-slate-900">
              {diag.resendFailoverConfigured ? 'Sẵn sàng (Auto-429)' : 'Chưa gắn API key'}
            </p>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Mail className="h-5 w-5 text-emerald-600" />
            Bắn Thư Kiểm Chứng SPF / DKIM / DMARC
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <p className="text-xs leading-relaxed text-slate-600">
            Địa chỉ gửi đi: <code>{diag.senderEmail}</code> • Reply-To:{' '}
            <code>{diag.supportEmail}</code> • Email Wishlist:{' '}
            <strong>{diag.wishlistEmailsEnabled ? 'Đang bật' : 'Đã tắt bảo toàn quota OTP'}</strong>.
          </p>
          <AdminEmailTestPanel />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">
            Nhật Ký Giao Vận Gần Đây (Instance hiện tại — Quota thật đọc từ PostgreSQL)
          </CardTitle>
        </CardHeader>
        <CardContent>
          {diag.recentLogs.length === 0 ? (
            <p className="text-xs text-slate-500">
              Chưa có nhật ký gửi thư nào trên phiên bản runtime hiện tại.
            </p>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-slate-200">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-100 text-slate-800">
                  <tr>
                    <th className="px-3 py-2">Thời gian</th>
                    <th className="px-3 py-2">Tag</th>
                    <th className="px-3 py-2">Tên miền nhận</th>
                    <th className="px-3 py-2">Trạng thái</th>
                    <th className="px-3 py-2">Lần thử / ms</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 bg-white">
                  {diag.recentLogs.map((log, i) => (
                    <tr key={`${log.timestamp}-${i}`}>
                      <td className="px-3 py-2 font-mono text-[11px]">{log.timestamp}</td>
                      <td className="px-3 py-2 font-semibold">{log.tag}</td>
                      <td className="px-3 py-2">{log.recipientDomain}</td>
                      <td className="px-3 py-2">
                        <Badge
                          variant={
                            log.status === 'DELIVERED'
                              ? 'default'
                              : log.status === 'SKIPPED_QUOTA'
                                ? 'warning'
                                : 'neutral'
                          }
                        >
                          {log.status}
                        </Badge>
                      </td>
                      <td className="px-3 py-2 font-mono">
                        {log.attempts}x / {log.durationMs}ms
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
