import Link from 'next/link';
import { and, eq, isNull, sql } from 'drizzle-orm';
import { redirect } from 'next/navigation';
import {
  ArrowRight,
  BadgeCheck,
  Bookmark,
  CalendarCheck,
  GraduationCap,
  MapPin,
  PackageOpen,
  PlusCircle,
  Settings,
  ShieldCheck,
} from 'lucide-react';
import { BorderBeam } from '@/components/magic/BorderBeam';
import { ensureDatabaseReady } from '@/db/ensure-ready';
import { db } from '@/db';
import { listingBundles, listings, meetupAppointments } from '@/db/schema';
import {
  getAuthenticatedIdentity,
  getCurrentUserProfile,
} from '@/lib/auth/session';
import { HANOI_DISTRICT_LABELS } from '@/lib/constants/hanoi';
import { getInitials } from '@/lib/utils';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';

export default async function DashboardHubPage(): Promise<React.JSX.Element> {
  const identity = await getAuthenticatedIdentity();
  if (!identity) {
    redirect('/login?next=/dashboard');
  }

  const profile = await getCurrentUserProfile();
  if (!profile) {
    redirect('/onboarding');
  }

  await ensureDatabaseReady();

  const [activeListingsRow, activeBundlesRow, activeApptsRow] = await Promise.all([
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
  ]);

  const activeListingsCount = Number(activeListingsRow[0]?.count ?? 0);
  const activeBundlesCount = Number(activeBundlesRow[0]?.count ?? 0);
  const activeApptsCount = Number(activeApptsRow[0]?.count ?? 0);

  return (
    <div className="mx-auto max-w-4xl space-y-6 px-4 py-6 sm:px-6">
      {/* Thẻ Hộ chiếu Cá nhân */}
      <section className="relative overflow-hidden rounded-3xl border border-slate-200/80 bg-white p-5 shadow-xs sm:p-6">
        {profile.isEduVerified ? (
          <BorderBeam
            size={200}
            duration={12}
            colorFrom="#4F46E5"
            colorTo="#059669"
          />
        ) : null}

        <div className="relative z-10 flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div className="flex items-center gap-3.5">
            <Avatar className="h-14 w-14 ring-4 ring-[#ECFDF5]">
              {profile.avatarUrl ? (
                <AvatarImage src={profile.avatarUrl} alt={profile.fullName} />
              ) : null}
              <AvatarFallback>{getInitials(profile.fullName)}</AvatarFallback>
            </Avatar>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5">
                <h1 className="truncate text-lg font-bold text-slate-900 sm:text-xl">
                  {profile.fullName}
                </h1>
                {profile.isEduVerified ? (
                  <Badge variant="edu">
                    <BadgeCheck className="h-3 w-3" />
                    Sinh viên .edu.vn
                  </Badge>
                ) : null}
              </div>
              <p className="mt-0.5 flex items-center gap-1 text-xs text-slate-500">
                <span>@{profile.username}</span>
                <span>•</span>
                <MapPin className="h-3 w-3 text-[#059669]" />
                <span>{HANOI_DISTRICT_LABELS[profile.hanoiDistrict]}</span>
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <Button asChild variant="outline" size="sm">
              <Link href={`/u/${profile.username}`}>
                <ShieldCheck className="h-4 w-4 text-[#059669]" />
                Xem Hộ chiếu công khai
              </Link>
            </Button>
            <Button asChild size="sm">
              <Link href="/sell">
                <PlusCircle className="h-4 w-4" />
                Pass đồ mới
              </Link>
            </Button>
          </div>
        </div>

        {/* Huy hiệu .edu.vn tự nguyện (không ép buộc) */}
        {!profile.isEduVerified ? (
          <div className="relative z-10 mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-indigo-200/80 bg-[#EEF2FF]/70 px-4 py-3 text-xs text-indigo-950">
            <div className="flex items-center gap-2.5">
              <GraduationCap className="h-5 w-5 shrink-0 text-[#4F46E5]" />
              <span>
                <strong>Nhận Huy hiệu Sinh viên .edu.vn miễn phí (Tự nguyện):</strong> Tăng độ tin
                cậy khi hẹn gặp mà không cần chụp thẻ sinh viên hay CCCD.
              </span>
            </div>
            <Button asChild size="sm" variant="edu">
              <Link href="/dashboard/verification">Xác thực .edu.vn →</Link>
            </Button>
          </div>
        ) : null}
      </section>

      {/* Bento Menu Tiện ích */}
      <div className="grid gap-3 sm:grid-cols-2">
        <Link
          href="/dashboard/listings"
          className="surface-card surface-card-hover flex items-center justify-between rounded-2xl p-4"
        >
          <div className="flex items-center gap-3">
            <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#ECFDF5] text-[#059669]">
              <PackageOpen className="h-5 w-5" />
            </span>
            <div>
              <p className="text-sm font-bold text-slate-900">Tin đăng của tôi</p>
              <p className="text-xs text-slate-500 tabular-nums">
                {activeListingsCount} món đang mở
              </p>
            </div>
          </div>
          <ArrowRight className="h-4 w-4 text-slate-400" />
        </Link>

        <Link
          href="/appointments"
          className="surface-card surface-card-hover flex items-center justify-between rounded-2xl p-4"
        >
          <div className="flex items-center gap-3">
            <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-orange-50 text-[#EA580C]">
              <CalendarCheck className="h-5 w-5" />
            </span>
            <div>
              <p className="text-sm font-bold text-slate-900">Lịch hẹn xem đồ</p>
              <p className="text-xs text-slate-500 tabular-nums">
                {activeApptsCount} lịch hẹn đang chờ / đã chốt
              </p>
            </div>
          </div>
          <ArrowRight className="h-4 w-4 text-slate-400" />
        </Link>

        <Link
          href="/bundles/new"
          className="surface-card surface-card-hover flex items-center justify-between rounded-2xl p-4"
        >
          <div className="flex items-center gap-3">
            <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#FEF3C7] text-[#B45309]">
              <PackageOpen className="h-5 w-5" />
            </span>
            <div>
              <p className="text-sm font-bold text-slate-900">Combo Chuyển Trọ</p>
              <p className="text-xs text-slate-500 tabular-nums">
                {activeBundlesCount} Combo đang mở • Tạo link 60s
              </p>
            </div>
          </div>
          <ArrowRight className="h-4 w-4 text-slate-400" />
        </Link>

        <Link
          href="/dashboard/wishlist"
          className="surface-card surface-card-hover flex items-center justify-between rounded-2xl p-4"
        >
          <div className="flex items-center gap-3">
            <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#EEF2FF] text-[#4F46E5]">
              <Bookmark className="h-5 w-5" />
            </span>
            <div>
              <p className="text-sm font-bold text-slate-900">
                Wishlist Săn Giáo trình
              </p>
              <p className="text-xs text-slate-500">
                Theo dõi mã môn &amp; tài liệu cần tìm
              </p>
            </div>
          </div>
          <ArrowRight className="h-4 w-4 text-slate-400" />
        </Link>

        <Link
          href="/dashboard/profile"
          className="surface-card surface-card-hover flex items-center justify-between rounded-2xl p-4 sm:col-span-2"
        >
          <div className="flex items-center gap-3">
            <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-slate-100 text-slate-700">
              <Settings className="h-5 w-5" />
            </span>
            <div>
              <p className="text-sm font-bold text-slate-900">
                Cài đặt Hồ sơ, SĐT mã hóa AES-256 &amp; Bảo mật
              </p>
              <p className="text-xs text-slate-500">
                Cập nhật trường học, số điện thoại liên hệ và quyền xóa tài khoản (PDPL 2025)
              </p>
            </div>
          </div>
          <ArrowRight className="h-4 w-4 text-slate-400" />
        </Link>
      </div>
    </div>
  );
}
