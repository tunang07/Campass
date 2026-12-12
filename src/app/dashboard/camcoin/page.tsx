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
    <div className="mx-auto max-w-4xl space-y-6 px-4 py-8">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button asChild variant="outline" size="sm">
          <Link href="/dashboard/profile">← Hồ sơ</Link>
        </Button>
        <Button asChild variant="amber" size="sm">
          <Link href="/dashboard/listings">
            <Zap className="h-3.5 w-3.5" />
            Dùng 20 CamCoin Đẩy tin 24h
          </Link>
        </Button>
      </div>

      {/* Thẻ Số dư CamCoin */}
      <section className="rounded-3xl border border-amber-300 bg-gradient-to-br from-amber-500 via-amber-400 to-yellow-300 p-6 text-slate-950 shadow-sm">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div className="space-y-1">
            <Badge variant="neutral" className="border-slate-900/20 bg-slate-950/10 text-slate-950">
              Điểm Uy Tín Cộng Đồng Phi Tiền Tệ (Không Nạp / Rút VNĐ)
            </Badge>
            <h1 className="flex items-center gap-2 text-2xl font-extrabold sm:text-3xl">
              <Coins className="h-7 w-7" />
              Sổ Cái Bất Biến CamCoin
            </h1>
            <p className="text-xs font-medium text-slate-900/80">
              Mọi bút toán đều ghi trong PostgreSQL Transaction (SELECT ... FOR UPDATE) và khóa bằng
              Trigger chống sửa/xóa 100%.
            </p>
          </div>

          <div className="grid grid-cols-2 gap-3 text-center sm:min-w-[260px]">
            <div className="rounded-2xl bg-white/90 p-3.5 shadow-xs">
              <p className="text-2xl font-extrabold text-emerald-700">
                {statement.availableBalance}
              </p>
              <p className="text-[11px] font-bold text-slate-700">Khả dụng</p>
            </div>
            <div className="rounded-2xl bg-white/90 p-3.5 shadow-xs">
              <p className="text-2xl font-extrabold text-amber-700">
                {statement.stakedBalance}
              </p>
              <p className="text-[11px] font-bold text-slate-700">Đang khóa cọc</p>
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
              Hoàn tất lịch hẹn đúng giờ (Anti-Sybil 1 lần/tuần/cặp)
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
            Lịch Sử Bút Toán Sổ Cái (Append-Only Ledger)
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
                    <Badge variant="neutral">{entry.actionType}</Badge>
                    <span className="text-[11px] text-slate-400">
                      {new Date(entry.createdAt).toLocaleString('vi-VN')}
                    </span>
                  </div>
                  <p className="font-semibold text-slate-800">{entry.note}</p>
                </div>

                <div className="text-right">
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
                  <p className="text-[11px] text-slate-500">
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
