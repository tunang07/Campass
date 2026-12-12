import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { and, eq, sql } from 'drizzle-orm';
import {
  AlertTriangle,
  ExternalLink,
  Lock,
  MapPin,
  MessageSquare,
  PhoneCall,
  ShieldCheck,
} from 'lucide-react';
import { AppointmentActionPanel } from '@/components/appointments/AppointmentActionPanel';
import { LegalNoticeBanner } from '@/components/layout/LegalNoticeBanner';
import { AppointmentReviewBox } from '@/components/reviews/AppointmentReviewBox';
import { ensureDatabaseReady } from '@/db/ensure-ready';
import { db, extractQueryRows } from '@/db';
import { reviews } from '@/db/schema';
import {
  getAuthenticatedIdentity,
  getCurrentUserProfile,
} from '@/lib/auth/session';
import { getEnv } from '@/lib/env';
import { formatReferencePriceVnd } from '@/lib/utils';
import { getAppointmentDetailForParticipant } from '@/services/appointment.service';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

export default async function AppointmentDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<React.JSX.Element> {
  const identity = await getAuthenticatedIdentity();
  const { id } = await params;

  if (!identity) {
    redirect(`/login?next=/appointments/${id}`);
  }

  const profile = await getCurrentUserProfile();
  if (!profile) {
    redirect('/onboarding');
  }

  await ensureDatabaseReady();
  const detail = await getAppointmentDetailForParticipant(profile.id, id, db);
  if (!detail) {
    notFound();
  }

  // Chỉ bật UI đặt cọc CamCoin & PIN 6 số khi ENABLE_CAMCOIN_ECONOMY=true (tắt mặc định ở Cold-Start MVP để giảm 60% ma sát)
  const env = getEnv();
  const ledgerCheck = extractQueryRows<{ table_name: string }>(
    await db.execute(sql`
      SELECT table_name
      FROM information_schema.tables
      WHERE table_schema = 'public'
        AND table_name = 'camcoin_ledger_entries'
    `)
  );
  const camcoinFeatureAvailable =
    env.ENABLE_CAMCOIN_ECONOMY && ledgerCheck.length > 0;

  const involvesMinor1617 = detail.involvesMinor1617;

  let alreadyReviewed = false;
  try {
    const existingRev = await db
      .select({ id: reviews.id })
      .from(reviews)
      .where(
        and(
          eq(reviews.appointmentId, id),
          eq(reviews.reviewerId, profile.id)
        )
      )
      .limit(1);
    alreadyReviewed = existingRev.length > 0;
  } catch {
    alreadyReviewed = false;
  }

  const { appointment, listing, landmark, buyer, seller } = detail;

  return (
    <div className="mx-auto max-w-3xl space-y-6 px-4 py-6 sm:px-6">
      <div className="flex items-center justify-between">
        <Button asChild variant="outline" size="sm">
          <Link href="/appointments">← Danh sách lịch hẹn</Link>
        </Button>
        <Button asChild variant="subtle" size="sm">
          <Link href={`/messages?listingId=${listing.id}`}>
            <MessageSquare className="h-4 w-4" />
            Mở phòng chat
          </Link>
        </Button>
      </div>

      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-mono text-sm font-extrabold text-slate-900">
              Mã lịch hẹn #{appointment.appointmentCode}
            </span>
            <Badge
              variant={
                appointment.status === 'CONFIRMED_RESERVED'
                  ? 'default'
                  : appointment.status === 'COMPLETED_PASSED'
                    ? 'edu'
                    : 'warning'
              }
            >
              {appointment.status}
            </Badge>
          </div>
          <CardTitle className="mt-1">
            <Link href={`/items/${listing.slug}`} className="hover:text-emerald-700 hover:underline">
              {listing.title}
            </Link>
          </CardTitle>
          <p className="text-sm font-bold text-emerald-700">
            Giá pass tham khảo thống nhất:{' '}
            {formatReferencePriceVnd(
              appointment.agreedReferencePriceVnd,
              listing.isGiveaway
            )}
          </p>
        </CardHeader>

        <CardContent className="space-y-5">
          {/* Điểm hẹn & Thời gian */}
          <div className="space-y-1.5 rounded-2xl border border-slate-200 bg-slate-50 p-4 text-xs">
            <p className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
              <MapPin className="h-4 w-4 text-emerald-600" />
              {landmark.name}
            </p>
            <p className="text-slate-600">
              <strong>Hướng dẫn điểm đứng an toàn:</strong> {landmark.safeSpotHint}
            </p>
            <p className="font-semibold text-slate-800">
              Thời gian hẹn:{' '}
              {new Date(appointment.meetupScheduledAt).toLocaleString('vi-VN', {
                dateStyle: 'full',
                timeStyle: 'short',
              })}
            </p>
            {appointment.meetupLocationNote ? (
              <p className="text-emerald-800">
                Ghi chú thêm: {appointment.meetupLocationNote}
              </p>
            ) : null}
          </div>

          {/* Hai bên tham gia & Cơ chế mở khóa SĐT giải mã AES-256-GCM */}
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-2xl border border-slate-200 p-3.5 text-xs">
              <p className="text-slate-500">Người đăng tin (Seller)</p>
              <Link
                href={`/u/${seller.username}`}
                className="mt-0.5 block text-sm font-bold text-slate-900 hover:underline"
              >
                {seller.fullName} (@{seller.username})
              </Link>
            </div>
            <div className="rounded-2xl border border-slate-200 p-3.5 text-xs">
              <p className="text-slate-500">Người hẹn xem (Buyer)</p>
              <Link
                href={`/u/${buyer.username}`}
                className="mt-0.5 block text-sm font-bold text-slate-900 hover:underline"
              >
                {buyer.fullName} (@{buyer.username})
              </Link>
            </div>
          </div>

          {involvesMinor1617 ? (
            <div className="flex items-start gap-2.5 rounded-2xl border border-amber-300 bg-amber-50 p-3.5 text-xs text-amber-950">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
              <p className="leading-relaxed">
                <strong>Bảo vệ An toàn Học sinh 16–17 tuổi (Điều 21 BLDS 2015):</strong> Lịch hẹn
                này chỉ diễn ra trong khung giờ <strong>07:00 – 19:00</strong> tại điểm công cộng an
                toàn có bảo vệ/camera. Khuyến nghị bạn <strong>đi cùng bạn bè hoặc người thân</strong>{' '}
                khi đi xem và nhận đồ.
              </p>
            </div>
          ) : null}

          {appointment.status === 'CONFIRMED_RESERVED' ? (
            <div className="space-y-3 rounded-2xl border border-emerald-300 bg-emerald-50 p-4 text-xs text-emerald-950">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <PhoneCall className="h-5 w-5 shrink-0 text-emerald-600" />
                  <div>
                    <p className="font-bold">
                      Số điện thoại đối phương (Đã mở khóa AES-256-GCM)
                    </p>
                    <p className="mt-0.5 font-mono text-base font-extrabold text-emerald-800">
                      {detail.counterpartyUnlockedPhone ??
                        'Đối phương chưa cập nhật SĐT — vui lòng liên hệ qua Chat'}
                    </p>
                  </div>
                </div>
                <ShieldCheck className="h-5 w-5 shrink-0 text-emerald-600" />
              </div>

              {detail.counterpartyUnlockedPhone ? (
                <div className="flex flex-wrap gap-2">
                  <Button asChild size="sm" variant="default">
                    <a href={`tel:${detail.counterpartyUnlockedPhone}`}>
                      <PhoneCall className="h-3.5 w-3.5" />
                      Gọi điện ngay
                    </a>
                  </Button>
                  <Button asChild size="sm" variant="outline" className="bg-white">
                    <a
                      href={`https://zalo.me/${detail.counterpartyUnlockedPhone}`}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      <ExternalLink className="h-3.5 w-3.5 text-sky-600" />
                      Mở Zalo liên hệ 1 chạm
                    </a>
                  </Button>
                </div>
              ) : null}
            </div>
          ) : (
            <div className="flex items-center gap-2 rounded-2xl border border-slate-200 bg-slate-50 p-3.5 text-xs text-slate-600">
              <Lock className="h-4 w-4 shrink-0 text-slate-500" />
              <span>
                Số điện thoại được mã hóa bảo mật và chỉ mở khóa khi lịch hẹn đang ở trạng thái{' '}
                <code>CONFIRMED_RESERVED</code>.
              </span>
            </div>
          )}

          {/* Bảng nút chuyển trạng thái State Machine */}
          <AppointmentActionPanel
            appointmentId={appointment.id}
            status={appointment.status}
            viewerRole={detail.viewerRole}
            scheduledAtIso={appointment.meetupScheduledAt.toISOString()}
            stakedCamcoinEach={detail.stakedCamcoinEach}
            buyerHandoverPinToReadInPerson={detail.buyerHandoverPinToReadInPerson}
            camcoinFeatureAvailable={camcoinFeatureAvailable}
          />

          {appointment.status === 'COMPLETED_PASSED' ||
          appointment.status === 'MET_NO_DEAL' ? (
            <AppointmentReviewBox
              appointmentId={appointment.id}
              alreadyReviewed={alreadyReviewed}
            />
          ) : null}
        </CardContent>
      </Card>

      <LegalNoticeBanner compact />
    </div>
  );
}
