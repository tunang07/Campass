import Link from 'next/link';
import { asc, eq } from 'drizzle-orm';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { Calendar, CalendarCheck, ExternalLink, MapPin } from 'lucide-react';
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
import { Button } from '@/components/ui/button';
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
    db.select().from(hanoiLandmarks).orderBy(asc(hanoiLandmarks.name)).limit(100),
  ]);

  let targetListing: {
    id: string;
    title: string;
    priceVnd: number;
    isGiveaway: boolean;
    defaultLandmarkId: number;
  } | null = null;

  let sellerIsMinor1617 = false;
  let suggestedMidpoints: SuggestedSpotOption[] = [];

  const parsedNewListingId = z.string().uuid().safeParse(params.newListing);
  if (parsedNewListingId.success) {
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
      .where(eq(listings.id, parsedNewListingId.data))
      .limit(1);

    const found = rows[0];
    if (found && found.sellerId !== profile.id) {
      sellerIsMinor1617 =
        evaluateDynamicAgeTier(found.sellerDob) === 'MINOR_16_17';

      // Không bao giờ truyền sellerDateOfBirth xuống Client Component (chống lộ PII ngày sinh người bán)
      targetListing = {
        id: found.id,
        title: found.title,
        priceVnd: found.priceVnd,
        isGiveaway: found.isGiveaway,
        defaultLandmarkId: found.landmarkId,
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
            profile.ageTier === 'MINOR_16_17' || sellerIsMinor1617,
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
    profile.ageTier === 'MINOR_16_17' || sellerIsMinor1617;

  return (
    <div className="mx-auto max-w-4xl space-y-6 px-4 py-6 sm:px-6">
      <div className="space-y-1">
        <h1 className="flex items-center gap-2 text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
          <CalendarCheck className="h-6 w-6 text-[#047857]" />
          Quản lý lịch hẹn xem đồ trực tiếp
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
        <h2 className="text-base font-semibold text-slate-900 tabular-nums">
          Danh sách lịch hẹn của bạn ({myAppointments.length})
        </h2>

        {myAppointments.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-3.5 rounded-xl border border-slate-200 bg-white px-6 py-12 text-center">
            <span className="flex h-16 w-16 items-center justify-center rounded-full bg-slate-100 text-slate-500">
              <Calendar className="h-10 w-10" strokeWidth={1.6} />
            </span>
            <div className="max-w-sm space-y-1">
              <p className="text-base font-semibold text-slate-900">
                Bạn chưa có lịch hẹn xem đồ nào
              </p>
              <p className="text-xs leading-relaxed text-slate-600">
                Số điện thoại của hai bên chỉ hiển thị sau khi lịch hẹn được chốt.
              </p>
            </div>
            <Button asChild size="default" className="mt-1">
              <Link href="/search">Tìm đồ quanh trường</Link>
            </Button>
          </div>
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
                    <span className="font-semibold text-[#047857] tabular-nums">
                      • {formatReferencePriceVnd(appt.agreedReferencePriceVnd)}
                    </span>
                  </div>
                </div>

                <Link
                  href={`/appointments/${appt.id}`}
                  className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
                >
                  <span>Mở chi tiết và xác nhận</span>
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
