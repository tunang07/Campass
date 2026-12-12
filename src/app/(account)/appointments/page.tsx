import Link from 'next/link';
import { asc, eq } from 'drizzle-orm';
import { redirect } from 'next/navigation';
import { CalendarCheck, ExternalLink, MapPin } from 'lucide-react';
import {
  CreateAppointmentCard,
  type SuggestedSpotOption,
} from '@/components/appointments/CreateAppointmentCard';
import { ensureDatabaseReady } from '@/db/ensure-ready';
import { db } from '@/db';
import { hanoiLandmarks, listings, users } from '@/db/schema';
import { evaluateDynamicAgeTier } from '@/lib/age-guard';
import {
  getAuthenticatedIdentity,
  getCurrentUserProfile,
} from '@/lib/auth/session';
import { formatReferencePriceVnd } from '@/lib/utils';
import { listAppointmentsForUser } from '@/services/appointment.service';
import { recommendMidpointSafeSpots } from '@/services/metro-midpoint.service';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';

export default async function AppointmentsPage({
  searchParams,
}: {
  searchParams: Promise<{ newListing?: string }>;
}): Promise<React.JSX.Element> {
  const identity = await getAuthenticatedIdentity();
  if (!identity) {
    redirect('/login?next=/appointments');
  }

  const profile = await getCurrentUserProfile();
  if (!profile) {
    redirect('/onboarding');
  }

  await ensureDatabaseReady();
  const params = await searchParams;

  const [myAppointments, allLandmarks] = await Promise.all([
    listAppointmentsForUser(profile.id, db),
    db.select().from(hanoiLandmarks).orderBy(asc(hanoiLandmarks.name)),
  ]);

  let targetListing: {
    id: string;
    title: string;
    priceVnd: number;
    isGiveaway: boolean;
    defaultLandmarkId: number;
    sellerDateOfBirth: string;
  } | null = null;

  let suggestedMidpoints: SuggestedSpotOption[] = [];

  if (params.newListing) {
    const rows = await db
      .select({
        id: listings.id,
        title: listings.title,
        priceVnd: listings.priceVnd,
        isGiveaway: listings.isGiveaway,
        landmarkId: listings.landmarkId,
        sellerId: listings.sellerId,
        sellerDob: users.dateOfBirth,
      })
      .from(listings)
      .innerJoin(users, eq(listings.sellerId, users.id))
      .where(eq(listings.id, params.newListing))
      .limit(1);

    const found = rows[0];
    if (found && found.sellerId !== profile.id) {
      targetListing = {
        id: found.id,
        title: found.title,
        priceVnd: found.priceVnd,
        isGiveaway: found.isGiveaway,
        defaultLandmarkId: found.landmarkId,
        sellerDateOfBirth: found.sellerDob,
      };

      const sellerLm = allLandmarks.find((l) => l.id === found.landmarkId);
      const buyerLm =
        allLandmarks.find((l) => l.id === profile.primaryLandmarkId) ?? sellerLm;

      if (buyerLm && sellerLm) {
        const recs = recommendMidpointSafeSpots({
          pointA: { lat: buyerLm.lat, lng: buyerLm.lng },
          pointB: { lat: sellerLm.lat, lng: sellerLm.lng },
          candidates: allLandmarks,
          requireMinorSafe:
            profile.ageTier === 'MINOR_16_17' ||
            evaluateDynamicAgeTier(found.sellerDob) === 'MINOR_16_17',
          limit: 3,
        });

        suggestedMidpoints = recs.map((r) => ({
          id: r.landmark.id,
          name: r.landmark.name,
          safeSpotHint: r.landmark.safeSpotHint,
          isMinorSafeSpot: r.landmark.isMinorSafeSpot,
          distanceLabel: `Cách trung điểm ${r.distanceFromMidpointKm} km`,
        }));
      }
    }
  }

  const minorProtectionActive =
    profile.ageTier === 'MINOR_16_17' ||
    (targetListing !== null &&
      evaluateDynamicAgeTier(targetListing.sellerDateOfBirth) === 'MINOR_16_17');

  return (
    <div className="mx-auto max-w-4xl space-y-6 px-4 py-6 sm:px-6">
      <div className="space-y-1">
        <h1 className="flex items-center gap-2 text-2xl font-extrabold text-slate-900">
          <CalendarCheck className="h-6 w-6 text-emerald-600" />
          Quản Lý Lịch Hẹn Xem Đồ Trực Tiếp
        </h1>
        <p className="text-xs text-slate-600">
          Số điện thoại liên hệ của đối phương chỉ mở xem sau khi hai bên đã chốt lịch hẹn.
        </p>
      </div>

      {targetListing ? (
        <CreateAppointmentCard
          listing={targetListing}
          suggestedMidpoints={suggestedMidpoints}
          allLandmarks={allLandmarks.map((l) => ({
            id: l.id,
            name: l.name,
            safeSpotHint: l.safeSpotHint,
            isMinorSafeSpot: l.isMinorSafeSpot,
          }))}
          minorProtectionActive={minorProtectionActive}
        />
      ) : null}

      <div className="space-y-3">
        <h2 className="text-base font-bold text-slate-900">
          Danh sách Lịch hẹn của bạn ({myAppointments.length})
        </h2>

        {myAppointments.length === 0 ? (
          <Card>
            <CardContent className="p-8 text-center text-sm text-slate-500">
              Bạn chưa có lịch hẹn nào. Hãy chọn món đồ cần xem ở{' '}
              <Link href="/search" className="font-bold text-emerald-700 underline">
                trang Tìm kiếm
              </Link>{' '}
              để đặt lịch hẹn xem đồ!
            </CardContent>
          </Card>
        ) : (
          myAppointments.map((appt) => (
            <Card key={appt.id} className="transition-colors hover:border-emerald-300">
              <CardContent className="flex flex-col justify-between gap-3 p-4 sm:flex-row sm:items-center">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs font-extrabold text-slate-900">
                      #{appt.appointmentCode}
                    </span>
                    <Badge
                      variant={
                        appt.status === 'CONFIRMED_RESERVED'
                          ? 'default'
                          : appt.status === 'COMPLETED_PASSED'
                            ? 'edu'
                            : appt.status === 'PENDING_ACCEPT'
                              ? 'warning'
                              : 'neutral'
                      }
                    >
                      {appt.status === 'PENDING_ACCEPT'
                        ? 'Chờ xác nhận'
                        : appt.status === 'CONFIRMED_RESERVED'
                          ? 'Đã chốt hẹn'
                          : appt.status === 'COMPLETED_PASSED'
                            ? 'Đã pass xong'
                            : appt.status === 'CANCELLED_EARLY'
                              ? 'Đã hủy sớm'
                              : appt.status === 'NO_SHOW_FLAGGED'
                                ? 'Báo không đến'
                                : appt.status === 'MET_NO_DEAL'
                                  ? 'Đã xem, chưa chốt'
                                  : 'Hết hạn'}
                    </Badge>
                    <Badge variant="neutral">
                      {appt.buyerId === profile.id ? 'Bạn đi xem đồ' : 'Khách hẹn xem'}
                    </Badge>
                  </div>
                  <p className="text-sm font-bold text-slate-900">
                    {appt.listingTitle}
                  </p>
                  <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600">
                    <span className="inline-flex items-center gap-1">
                      <MapPin className="h-3.5 w-3.5 text-emerald-600" />
                      {appt.landmarkName}
                    </span>
                    <span>
                      •{' '}
                      {new Date(appt.meetupScheduledAt).toLocaleString('vi-VN', {
                        dateStyle: 'short',
                        timeStyle: 'short',
                      })}
                    </span>
                    <span className="font-bold text-emerald-700">
                      • {formatReferencePriceVnd(appt.agreedReferencePriceVnd)}
                    </span>
                  </div>
                </div>

                <Link
                  href={`/appointments/${appt.id}`}
                  className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white hover:bg-slate-800"
                >
                  <span>Mở chi tiết &amp; Xác nhận</span>
                  <ExternalLink className="h-3.5 w-3.5" />
                </Link>
              </CardContent>
            </Card>
          ))
        )}
      </div>
    </div>
  );
}
