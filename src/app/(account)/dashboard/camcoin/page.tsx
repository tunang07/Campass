import Link from 'next/link';
import { redirect } from 'next/navigation';
import { Coins, Lock, ShieldCheck, Zap } from 'lucide-react';
import { ensureDatabaseReady } from '@/db/ensure-ready';
import { db } from '@/db';
import {
  getAuthenticatedIdentity,
  getCurrentUserProfile,
} from '@/lib/auth/session';
import { getUserCamCoinStatement } from '@/services/camcoin.service';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';

const CAMCOIN_ACTION_LABELS: Record<string, string> = {
  WELCOME_GRANT: 'Thưởng chào mừng',
  EDU_VERIFIED_BONUS: 'Xác thực .edu.vn',
  GIVEAWAY_COMPLETED_BONUS: 'Tặng đồ 0đ thành công',
  APPOINTMENT_COMPLETED_BONUS: 'Hoàn tất lịch hẹn',
  STAKE_LOCK: 'Khóa cọc lịch hẹn',
  STAKE_REFUND: 'Hoàn trả cọc lịch hẹn',
  BOOST_LISTING_DEBIT: 'Đẩy tin 24 giờ',
};

export default async function DashboardCamCoinPage(): Promise<React.JSX.Element> {
  const identity = await getAuthenticatedIdentity();
  if (!identity) {
    redirect('/login?next=/dashboard/camcoin');
  }

  const profile = await getCurrentUserProfile();
  if (!profile) {
    redirect('/onboarding');
  }

  await ensureDatabaseReady();
  const statement = await getUserCamCoinStatement(profile.id, db);

  return (
    <div className="mx-auto max-w-4xl space-y-6 px-4 py-6 sm:px-6">
      <div className="flex flex-wrap items-center justify-end gap-2">
        <Button asChild variant="amber" size="sm">
          <Link href="/dashboard/listings">
            <Zap className="h-3.5 w-3.5" />
            Dùng 20 CamCoin đẩy tin 24 giờ
          </Link>
        </Button>
      </div>

      {/* Thẻ Số dư CamCoin */}
      <section className="rounded-3xl border border-amber-300 bg-gradient-to-br from-amber-500 via-amber-400 to-yellow-300 p-6 text-slate-950 shadow-sm">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div className="space-y-1">
            <Badge variant="neutral" className="border-slate-900/20 bg-slate-950/10 text-slate-950">
              Điểm thưởng cộng đồng (không quy đổi tiền mặt)
            </Badge>
            <h1 className="flex items-center gap-2 text-2xl font-extrabold sm:text-3xl">
              <Coins className="h-7 w-7" />
              Ví điểm uy tín CamCoin
            </h1>
            <p className="text-xs font-medium text-slate-900/80">
              Mọi lượt cộng và trừ điểm đều được ghi nhận minh bạch và không thể chỉnh sửa lại.
            </p>
          </div>

          <div className="grid grid-cols-2 gap-3 text-center sm:min-w-[260px]">
            <div className="rounded-2xl bg-white/90 p-3.5 shadow-xs">
              <p className="text-2xl font-extrabold text-emerald-700 tabular-nums">
                {statement.availableBalance}
              </p>
              <p className="text-xs font-semibold text-slate-700">Khả dụng</p>
            </div>
            <div className="rounded-2xl bg-white/90 p-3.5 shadow-xs">
              <p className="text-2xl font-extrabold text-amber-700 tabular-nums">
                {statement.stakedBalance}
              </p>
              <p className="text-xs font-semibold text-slate-700">Đang khóa cọc</p>
            </div>
          </div>
        </div>
      </section>

      {/* Quy tắc Thưởng & Sử dụng */}
      <div className="grid gap-3 sm:grid-cols-4">
        <Card>
          <CardContent className="p-4 text-xs">
            <p className="font-extrabold text-emerald-700">+150 CamCoin</p>
            <p className="mt-1 text-slate-600">Xác thực email sinh viên .edu.vn</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4 text-xs">
            <p className="font-extrabold text-emerald-700">+30 CamCoin</p>
            <p className="mt-1 text-slate-600">Tặng giáo trình / đồ 0đ cho khóa dưới</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4 text-xs">
            <p className="font-extrabold text-emerald-700">+15 CamCoin</p>
            <p className="mt-1 text-slate-600">
              Hoàn tất lịch hẹn đúng giờ (tối đa 1 lần/tuần giữa cùng hai người)
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4 text-xs">
            <p className="font-extrabold text-amber-700">-20 CamCoin</p>
            <p className="mt-1 text-slate-600">Đẩy tin ưu tiên lên đầu Quận 24h</p>
          </CardContent>
        </Card>
      </div>

      {/* Sao kê Sổ cái Bất biến */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Lock className="h-4 w-4 text-emerald-600" />
            Lịch sử cộng / trừ điểm CamCoin
          </CardTitle>
          <CardDescription>
            Khởi tạo mặc định: 100 CamCoin chào mừng thành viên mới.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-2.5">
          {statement.entries.length === 0 ? (
            <div className="flex items-center gap-2 rounded-xl bg-slate-50 p-4 text-xs text-slate-600">
              <ShieldCheck className="h-4 w-4 text-emerald-600" />
              <span>
                Chưa có giao dịch biến động sau số dư khởi tạo 100 CamCoin. Hãy xác thực{' '}
                <code>.edu.vn</code> hoặc hoàn tất lịch hẹn đầu tiên!
              </span>
            </div>
          ) : (
            statement.entries.map((entry) => (
              <div
                key={entry.id}
                className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 p-3.5 text-xs"
              >
                <div className="space-y-0.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge variant="neutral">
                      {CAMCOIN_ACTION_LABELS[entry.actionType] ?? entry.actionType}
                    </Badge>
                    <span className="text-xs text-slate-500 tabular-nums">
                      {new Date(entry.createdAt).toLocaleString('vi-VN')}
                    </span>
                  </div>
                  <p className="font-semibold text-slate-800">{entry.note}</p>
                </div>

                <div className="text-right tabular-nums">
                  <p
                    className={`text-sm font-extrabold ${
                      entry.deltaAvailable >= 0
                        ? 'text-emerald-700'
                        : 'text-rose-700'
                    }`}
                  >
                    {entry.deltaAvailable >= 0
                      ? `+${entry.deltaAvailable}`
                      : entry.deltaAvailable}{' '}
                    CC
                  </p>
                  <p className="text-xs text-slate-600">
                    Số dư sau: {entry.balanceAfter}
                  </p>
                </div>
              </div>
            ))
          )}
        </CardContent>
      </Card>
    </div>
  );
}
