import Link from 'next/link';
import { and, eq, isNull, sql } from 'drizzle-orm';
import { redirect } from 'next/navigation';
import {
  ArrowRight,
  BadgeCheck,
  Bookmark,
  CalendarCheck,
  Coins,
  GraduationCap,
  Heart,
  MapPin,
  PackageOpen,
  PlusCircle,
  Settings,
  User,
} from 'lucide-react';
import { ensureDatabaseReady } from '@/db/ensure-ready';
import { db } from '@/db';
import {
  favorites,
  listingBundles,
  listings,
  meetupAppointments,
} from '@/db/schema';
import { isDalAuthorizationError, requireUser } from '@/lib/dal/auth';
import { HANOI_DISTRICT_LABELS } from '@/lib/constants/locations';
import { formatUsernameHandle, getInitials } from '@/lib/utils';
import { getNotificationStatusForUser } from '@/modules/notifications';
import { TelegramNotificationCard } from '@/components/notifications/TelegramNotificationCard';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';

export default async function DashboardHubPage(): Promise<React.JSX.Element> {
  let profile: Awaited<ReturnType<typeof requireUser>>;
  try {
    profile = await requireUser();
  } catch (error) {
    if (isDalAuthorizationError(error) && error.code === 'ONBOARDING_REQUIRED') {
      redirect('/onboarding');
    }
    redirect('/login?next=/dashboard');
  }

  await ensureDatabaseReady();

  const [
    activeListingsRow,
    activeBundlesRow,
    activeApptsRow,
    savedCountRow,
    notificationStatus,
  ] = await Promise.all([
    db
      .select({ count: sql<number>`count(*)::int` })
      .from(listings)
      .where(
        and(
          eq(listings.sellerId, profile.id),
          eq(listings.status, 'ACTIVE'),
          isNull(listings.deletedAt)
        )
      ),
    db
      .select({ count: sql<number>`count(*)::int` })
      .from(listingBundles)
      .where(
        and(
          eq(listingBundles.sellerId, profile.id),
          eq(listingBundles.status, 'ACTIVE')
        )
      ),
    db
      .select({ count: sql<number>`count(*)::int` })
      .from(meetupAppointments)
      .where(
        sql`(${meetupAppointments.buyerId} = ${profile.id} OR ${meetupAppointments.sellerId} = ${profile.id}) AND ${meetupAppointments.status} IN ('PENDING_ACCEPT', 'CONFIRMED_RESERVED')`
      ),
    db
      .select({ count: sql<number>`count(*)::int` })
      .from(favorites)
      .where(eq(favorites.userId, profile.id)),
    getNotificationStatusForUser(profile.id, db),
  ]);

  const activeListingsCount = Number(activeListingsRow[0]?.count ?? 0);
  const activeBundlesCount = Number(activeBundlesRow[0]?.count ?? 0);
  const activeApptsCount = Number(activeApptsRow[0]?.count ?? 0);
  const savedCount = Number(savedCountRow[0]?.count ?? 0);

  return (
    <div className="mx-auto w-full max-w-4xl space-y-6 px-4 py-6 sm:px-6">
      {/* Thẻ tài khoản */}
      <section className="rounded-xl border border-zinc-200 bg-white p-5 sm:p-6">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div className="flex items-center gap-3.5">
            <Avatar className="h-14 w-14 border border-zinc-200">
              {profile.avatarUrl ? (
                <AvatarImage src={profile.avatarUrl} alt={profile.fullName} />
              ) : null}
              <AvatarFallback className="bg-zinc-100 font-semibold text-zinc-700">
                {getInitials(profile.fullName)}
              </AvatarFallback>
            </Avatar>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5">
                <h1 className="truncate text-lg font-bold text-zinc-900 sm:text-xl">
                  {profile.fullName}
                </h1>
                {profile.isEduVerified ? (
                  <Badge variant="edu">
                    <BadgeCheck className="h-3 w-3" />
                    Sinh viên .edu.vn
                  </Badge>
                ) : null}
              </div>
              <p className="mt-0.5 flex items-center gap-1 text-xs text-slate-600">
                <span>{formatUsernameHandle(profile.username)}</span>
                <span>•</span>
                <MapPin className="h-3 w-3 text-slate-400" />
                <span>{HANOI_DISTRICT_LABELS[profile.hanoiDistrict]}</span>
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <Button asChild variant="outline" size="sm">
              <Link href={`/u/${profile.username.toLowerCase()}`}>
                <User className="h-4 w-4 text-slate-600" />
                Hồ sơ công khai
              </Link>
            </Button>
            <Button asChild size="sm">
              <Link href="/sell">
                <PlusCircle className="h-4 w-4" />
                Đăng tin mới
              </Link>
            </Button>
          </div>
        </div>

        {!profile.isEduVerified ? (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-zinc-200 bg-[#F8F9FA] px-4 py-3 text-xs text-zinc-700">
            <div className="flex items-center gap-2.5">
              <GraduationCap className="h-4 w-4 shrink-0 text-[#047857]" />
              <span>
                <strong>Xác thực email sinh viên .edu.vn (tự nguyện):</strong> Tăng độ tin cậy khi
                hẹn gặp, không yêu cầu CCCD hay thẻ sinh viên.
              </span>
            </div>
            <Button asChild size="sm" variant="outline">
              <Link href="/dashboard/verification">Xác thực .edu.vn →</Link>
            </Button>
          </div>
        ) : null}
      </section>

      {/* Thẻ bật/tắt thông báo Telegram 1 chạm (Cứu iPhone) */}
      <TelegramNotificationCard initialStatus={notificationStatus} />

      {/* Danh mục quản lý cá nhân */}
      <div className="grid gap-3 sm:grid-cols-2">
        <Link
          href="/dashboard/listings"
          className="surface-card surface-card-hover flex items-center justify-between rounded-xl p-4"
        >
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-zinc-100 text-zinc-700">
              <PackageOpen className="h-5 w-5" />
            </span>
            <div>
              <p className="text-sm font-semibold text-slate-900">Tin đăng của tôi</p>
              <p className="text-xs text-zinc-500 tabular-nums">
                {activeListingsCount} tin đang hiển thị
              </p>
            </div>
          </div>
          <ArrowRight className="h-4 w-4 text-zinc-400" />
        </Link>

        <Link
          href="/appointments"
          className="surface-card surface-card-hover flex items-center justify-between rounded-xl p-4"
        >
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-zinc-100 text-zinc-700">
              <CalendarCheck className="h-5 w-5" />
            </span>
            <div>
              <p className="text-sm font-semibold text-zinc-900">Lịch hẹn xem đồ</p>
              <p className="text-xs text-zinc-500 tabular-nums">
                {activeApptsCount} lịch hẹn đang chờ / đã chốt
              </p>
            </div>
          </div>
          <ArrowRight className="h-4 w-4 text-zinc-400" />
        </Link>

        <Link
          href="/dashboard/saved"
          className="surface-card surface-card-hover flex items-center justify-between rounded-xl p-4"
        >
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-zinc-100 text-zinc-700">
              <Heart className="h-5 w-5" />
            </span>
            <div>
              <p className="text-sm font-semibold text-zinc-900">Tin đã lưu</p>
              <p className="text-xs text-zinc-500 tabular-nums">
                {savedCount} tin quan tâm
              </p>
            </div>
          </div>
          <ArrowRight className="h-4 w-4 text-zinc-400" />
        </Link>

        <Link
          href="/dashboard/bundles"
          className="surface-card surface-card-hover flex items-center justify-between rounded-xl p-4"
        >
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-zinc-100 text-zinc-700">
              <PackageOpen className="h-5 w-5" />
            </span>
            <div>
              <p className="text-sm font-semibold text-zinc-900">Combo dọn phòng</p>
              <p className="text-xs text-zinc-500 tabular-nums">
                {activeBundlesCount} combo đang mở
              </p>
            </div>
          </div>
          <ArrowRight className="h-4 w-4 text-zinc-400" />
        </Link>

        <Link
          href="/dashboard/wishlist"
          className="surface-card surface-card-hover flex items-center justify-between rounded-xl p-4"
        >
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-zinc-100 text-zinc-700">
              <Bookmark className="h-5 w-5" />
            </span>
            <div>
              <p className="text-sm font-semibold text-slate-900">
                Săn giáo trình
              </p>
              <p className="text-xs text-zinc-500">
                Theo dõi mã học phần và tài liệu cần tìm
              </p>
            </div>
          </div>
          <ArrowRight className="h-4 w-4 text-zinc-400" />
        </Link>

        <Link
          href="/dashboard/camcoin"
          className="surface-card surface-card-hover flex items-center justify-between rounded-xl p-4"
        >
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-amber-50 text-amber-700">
              <Coins className="h-5 w-5" />
            </span>
            <div>
              <p className="text-sm font-semibold text-slate-900">
                Ví CamCoin
              </p>
              <p className="text-xs text-zinc-500 tabular-nums">
                {profile.camcoinBalance} khả dụng • Đẩy tin 24h &amp; lịch sử điểm
              </p>
            </div>
          </div>
          <ArrowRight className="h-4 w-4 text-zinc-400" />
        </Link>

        <Link
          href="/dashboard/profile"
          className="surface-card surface-card-hover flex items-center justify-between rounded-xl p-4"
        >
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-zinc-100 text-zinc-700">
              <Settings className="h-5 w-5" />
            </span>
            <div>
              <p className="text-sm font-semibold text-slate-900">
                Hồ sơ &amp; Bảo mật
              </p>
              <p className="text-xs text-zinc-500">
                Cập nhật khu vực, thông tin liên hệ và quyền xóa tài khoản
              </p>
            </div>
          </div>
          <ArrowRight className="h-4 w-4 text-zinc-400" />
        </Link>
      </div>
    </div>
  );
}
