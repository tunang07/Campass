import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { z } from 'zod';
import {
  AlertTriangle,
  MapPin,
  MessageSquare,
} from 'lucide-react';
import { AppointmentActionPanel } from '@/components/appointments/AppointmentActionPanel';
import { MeetupVietQrPanel } from '@/components/appointments/MeetupVietQrPanel';
import { RevealPhonePanel } from '@/components/appointments/RevealPhonePanel';
import { LegalNoticeBanner } from '@/components/layout/LegalNoticeBanner';
import { AppointmentReviewBox } from '@/components/reviews/AppointmentReviewBox';
import { isDalAuthorizationError, requireUser } from '@/lib/dal/auth';
import { formatVnDateTime } from '@/lib/datetime-vn';
import {
  formatReferencePriceVnd,
  formatUsernameHandle,
  stripGiveawayTitlePrefix,
} from '@/lib/utils';
import { getAppointmentDetailForParticipant } from '@/modules/appointments';
import {
  getBuyerMeetupVietQrForUser,
  type MeetupVietQrDto,
} from '@/modules/payments';
import { hasUserReviewedAppointment } from '@/modules/trust';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

export default async function AppointmentDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<React.JSX.Element> {
  const { id } = await params;
  const parsedId = z.string().uuid().safeParse(id);
  if (!parsedId.success) {
    notFound();
  }

  let profile: Awaited<ReturnType<typeof requireUser>>;
  try {
    profile = await requireUser();
  } catch (error) {
    if (isDalAuthorizationError(error) && error.code === 'ONBOARDING_REQUIRED') {
      redirect('/onboarding');
    }
    redirect(`/login?next=/appointments/${id}`);
  }

  const detail = await getAppointmentDetailForParticipant(profile.id, id);
  if (!detail) {
    notFound();
  }

  const involvesMinor1617 = detail.involvesMinor1617;
  const alreadyReviewed = await hasUserReviewedAppointment(id, profile.id);

  const { appointment, listing, landmark, buyer, seller } = detail;

  let initialVietQr: MeetupVietQrDto | null = null;
  if (
    appointment.status === 'CONFIRMED_RESERVED' &&
    !listing.isGiveaway &&
    appointment.agreedReferencePriceVnd > 0
  ) {
    const qrRes = await getBuyerMeetupVietQrForUser({
      actorUserId: profile.id,
      appointmentId: appointment.id,
    });
    if (qrRes.ok) {
      initialVietQr = qrRes.data;
    }
  }

  return (
    <div className="mx-auto w-full max-w-3xl space-y-6 px-4 py-6 sm:px-6">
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
            <span className="font-mono text-sm font-extrabold text-zinc-900">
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
              {appointment.status === 'PENDING_ACCEPT'
                ? 'Chờ xác nhận'
                : appointment.status === 'CONFIRMED_RESERVED'
                  ? 'Đã chốt hẹn'
                  : appointment.status === 'COMPLETED_PASSED'
                    ? 'Đã pass xong'
                    : appointment.status === 'CANCELLED_EARLY'
                      ? 'Đã hủy sớm'
                      : appointment.status === 'NO_SHOW_FLAGGED'
                        ? 'Báo không đến'
                        : appointment.status === 'MET_NO_DEAL'
                          ? 'Đã xem, chưa chốt'
                          : 'Hết hạn'}
            </Badge>
          </div>
          <CardTitle className="mt-1">
            <Link
              href={`/items/${listing.slug}`}
              className="hover:text-[#047857] hover:underline"
            >
              {stripGiveawayTitlePrefix(listing.title)}
            </Link>
          </CardTitle>
          <p className="text-sm font-bold text-[#047857] tabular-nums">
            Giá pass tham khảo thống nhất:{' '}
            {formatReferencePriceVnd(
              appointment.agreedReferencePriceVnd,
              listing.isGiveaway
            )}
          </p>
        </CardHeader>

        <CardContent className="space-y-5">
          {/* Điểm hẹn & Thời gian */}
          <div className="space-y-1.5 rounded-xl border border-zinc-200 bg-zinc-50 p-4 text-xs">
            <p className="flex items-center gap-1.5 text-sm font-bold text-zinc-900">
              <MapPin className="h-4 w-4 text-[#047857]" />
              {landmark.name}
            </p>
            <p className="text-zinc-600">
              <strong>Hướng dẫn điểm đứng an toàn:</strong> {landmark.safeSpotHint}
            </p>
            <p className="font-semibold text-zinc-800 tabular-nums">
              Thời gian hẹn: {formatVnDateTime(appointment.meetupScheduledAt)}
            </p>
            {appointment.meetupLocationNote ? (
              <p className="text-[#065F46]">
                Ghi chú thêm: {appointment.meetupLocationNote}
              </p>
            ) : null}
          </div>

          {/* Hai bên tham gia */}
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-xl border border-slate-200 p-3.5 text-xs">
              <p className="text-slate-600">Người đăng tin</p>
              <Link
                href={`/u/${seller.username.toLowerCase()}`}
                className="mt-0.5 block text-sm font-semibold text-slate-900 hover:underline"
              >
                {seller.fullName} ({formatUsernameHandle(seller.username)})
              </Link>
            </div>
            <div className="rounded-xl border border-slate-200 p-3.5 text-xs">
              <p className="text-slate-600">Người hẹn xem</p>
              <Link
                href={`/u/${buyer.username.toLowerCase()}`}
                className="mt-0.5 block text-sm font-semibold text-slate-900 hover:underline"
              >
                {buyer.fullName} ({formatUsernameHandle(buyer.username)})
              </Link>
            </div>
          </div>

          {involvesMinor1617 ? (
            <div className="flex items-start gap-2.5 rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-xs text-amber-950">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
              <p className="leading-relaxed">
                <strong>Bảo vệ An toàn Học sinh 16–17 tuổi (Điều 21 BLDS 2015):</strong> Lịch hẹn
                này chỉ diễn ra trong khung giờ <strong>07:00 – 19:00</strong> tại điểm công cộng an
                toàn có bảo vệ/camera và bắt buộc xác nhận Mã PIN 6 số. Khuyến nghị bạn{' '}
                <strong>đi cùng bạn bè hoặc người thân</strong> khi đi xem và nhận đồ.
              </p>
            </div>
          ) : null}

          {/* Chốt chặn #4: Click-to-Reveal Phone (KHÔNG nhúng SĐT plaintext trong props khởi tạo!) */}
          <RevealPhonePanel
            appointmentId={appointment.id}
            status={appointment.status}
            hasCounterpartyPhone={detail.hasCounterpartyPhone}
          />

          {/* Thanh toán VietQR P2P trực tiếp tại điểm hẹn (Khóa T-2h chống gạ chuyển cọc sớm) */}
          <MeetupVietQrPanel
            appointmentId={appointment.id}
            viewerRole={detail.viewerRole}
            status={appointment.status}
            agreedReferencePriceVnd={appointment.agreedReferencePriceVnd}
            isGiveaway={listing.isGiveaway}
            initialVietQr={initialVietQr}
          />

          {/* Bảng nút chuyển trạng thái State Machine + Phân tầng xác nhận */}
          <AppointmentActionPanel
            appointmentId={appointment.id}
            status={appointment.status}
            viewerRole={detail.viewerRole}
            scheduledAtIso={appointment.meetupScheduledAt.toISOString()}
            stakedCamcoinEach={detail.stakedCamcoinEach}
            buyerHandoverPinToReadInPerson={detail.buyerHandoverPinToReadInPerson}
            buyerHandshakeQr={detail.buyerHandshakeQr ?? null}
            requiresPinForCompletion={detail.requiresPinForCompletion}
            involvesMinor1617={involvesMinor1617}
            buyerConfirmedAtIso={
              detail.buyerConfirmedPassedAt
                ? detail.buyerConfirmedPassedAt.toISOString()
                : null
            }
            sellerConfirmedAtIso={
              detail.sellerConfirmedPassedAt
                ? detail.sellerConfirmedPassedAt.toISOString()
                : null
            }
            buyerCheckedInAtIso={
              appointment.buyerCheckedInAt
                ? appointment.buyerCheckedInAt.toISOString()
                : null
            }
            sellerCheckedInAtIso={
              appointment.sellerCheckedInAt
                ? appointment.sellerCheckedInAt.toISOString()
                : null
            }
            rescheduleCount={appointment.rescheduleCount ?? 0}
            proposedRescheduleAtIso={
              appointment.proposedRescheduleAt
                ? appointment.proposedRescheduleAt.toISOString()
                : null
            }
            rescheduleProposedByViewer={
              appointment.rescheduleProposedBy === profile.id
            }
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
