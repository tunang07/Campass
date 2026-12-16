'use client';

import React, { useMemo, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { CalendarPlus, TrainFront } from 'lucide-react';
import { createMeetupAppointmentAction } from '@/actions/appointment.actions';
import {
  buildVnQuickMeetupSlots,
  MeetupScheduleFields,
  toMeetupScheduledIsoOrNull,
} from '@/components/appointments/MeetupScheduleFields';
import { formatReferencePriceVnd } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input, Label } from '@/components/ui/input';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';

export interface SuggestedSpotOption {
  id: number;
  name: string;
  safeSpotHint: string;
  isMinorSafeSpot: boolean;
  distanceLabel?: string;
}

export function CreateAppointmentCard({
  listing,
  suggestedMidpoints,
  allLandmarks,
  minorProtectionActive,
}: {
  listing: {
    id: string;
    title: string;
    priceVnd: number;
    isGiveaway: boolean;
    defaultLandmarkId: number;
  };
  suggestedMidpoints: SuggestedSpotOption[];
  allLandmarks: SuggestedSpotOption[];
  minorProtectionActive: boolean;
}): React.JSX.Element {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  const quickSlots = useMemo(() => buildVnQuickMeetupSlots(), []);
  const defaultLocalValue =
    quickSlots.find((s) => s.label.startsWith('Sáng mai'))?.localValue ??
    quickSlots[0]?.localValue ??
    '';

  const availableLandmarks = useMemo(
    () =>
      minorProtectionActive
        ? allLandmarks.filter((l) => l.isMinorSafeSpot)
        : allLandmarks,
    [allLandmarks, minorProtectionActive]
  );

  const safeMidpoints = useMemo(
    () =>
      minorProtectionActive
        ? suggestedMidpoints.filter((l) => l.isMinorSafeSpot)
        : suggestedMidpoints,
    [suggestedMidpoints, minorProtectionActive]
  );

  const [landmarkId, setLandmarkId] = useState<number>(
    safeMidpoints[0]?.id ??
      availableLandmarks.find((l) => l.id === listing.defaultLandmarkId)?.id ??
      availableLandmarks[0]?.id ??
      listing.defaultLandmarkId
  );
  const [scheduledLocal, setScheduledLocal] = useState(defaultLocalValue);
  const [agreedPrice, setAgreedPrice] = useState(String(listing.priceVnd));
  const [locationNote, setLocationNote] = useState('');
  const [turnstileToken, setTurnstileToken] = useState<string>('');
  const [turnstileResetKey, setTurnstileResetKey] = useState(0);
  const turnstileRequired =
    (process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ?? '').trim().length > 0;

  const selectedSpot = availableLandmarks.find((l) => l.id === landmarkId);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const iso = toMeetupScheduledIsoOrNull(scheduledLocal);
    if (!iso) {
      toast.error('Vui lòng chọn ngày và giờ hẹn hợp lệ theo giờ Việt Nam.');
      return;
    }

    startTransition(async () => {
      const res = await createMeetupAppointmentAction({
        listingId: listing.id,
        meetupLandmarkId: landmarkId,
        meetupScheduledAtIso: iso,
        agreedReferencePriceVnd: listing.isGiveaway
          ? 0
          : Number(agreedPrice || '0'),
        meetupLocationNote: locationNote,
        stakeCamCoin: false,
        turnstileToken: turnstileToken || undefined,
      });

      if (!res.ok) {
        setTurnstileToken('');
        setTurnstileResetKey((k) => k + 1);
        toast.error(res.message);
        return;
      }

      toast.success(`Đã gửi lời mời hẹn #${res.data.appointmentCode}!`);
      router.push(`/appointments/${res.data.appointmentId}`);
      router.refresh();
    });
  };

  return (
    <Card className="border-emerald-300 bg-emerald-50/30">
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Badge variant="default">
            Đặt lịch hẹn xem đồ • Không cọc tiền trước
          </Badge>
          {minorProtectionActive ? (
            <Badge variant="warning">
              Bảo vệ 16–17 tuổi: 07:00 – 19:00 tại điểm hẹn công cộng an toàn
            </Badge>
          ) : null}
        </div>
        <CardTitle className="mt-1 text-lg">
          Đặt Lịch Hẹn Xem Trực Tiếp: {listing.title}
        </CardTitle>
        <CardDescription>
          Giá pass tham khảo hiện tại:{' '}
          <strong>
            {formatReferencePriceVnd(listing.priceVnd, listing.isGiveaway)}
          </strong>
        </CardDescription>
      </CardHeader>

      <CardContent>
        <form onSubmit={handleSubmit} className="space-y-4">
          {safeMidpoints.length > 0 ? (
            <div className="space-y-2 rounded-2xl border border-indigo-200 bg-indigo-50/60 p-3.5">
              <p className="flex items-center gap-1.5 text-xs font-bold text-indigo-950">
                <TrainFront className="h-4 w-4 text-indigo-600" />
                Gợi ý 3 điểm hẹn thuận tiện giữa hai bên (Ga Metro 2A/3 &amp; cổng trường):
              </p>
              <div className="grid gap-2 sm:grid-cols-3">
                {safeMidpoints.map((spot) => (
                  <button
                    key={spot.id}
                    type="button"
                    onClick={() => setLandmarkId(spot.id)}
                    className={`rounded-xl border p-2.5 text-left text-xs transition-all cursor-pointer ${
                      landmarkId === spot.id
                        ? 'border-indigo-600 bg-white font-bold text-indigo-900 shadow-xs'
                        : 'border-indigo-100 bg-white/70 text-slate-700 hover:bg-white'
                    }`}
                  >
                    <p className="line-clamp-1">{spot.name}</p>
                    {spot.distanceLabel ? (
                      <p className="mt-0.5 text-[10px] text-indigo-700">
                        {spot.distanceLabel}
                      </p>
                    ) : null}
                  </button>
                ))}
              </div>
            </div>
          ) : null}

          <div className="space-y-1.5">
            <Label htmlFor="appt-spot">Điểm hẹn công cộng an toàn</Label>
            <select
              id="appt-spot"
              value={landmarkId}
              onChange={(e) => setLandmarkId(Number(e.target.value))}
              className="flex min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm"
            >
              {availableLandmarks.map((lm) => (
                <option key={lm.id} value={lm.id}>
                  {lm.name}
                </option>
              ))}
            </select>
            {selectedSpot ? (
              <p className="text-[11px] text-emerald-800">
                Vị trí gợi ý: {selectedSpot.safeSpotHint}
              </p>
            ) : null}
          </div>

          <MeetupScheduleFields
            timeInputId="appt-time"
            noteInputId="appt-note"
            quickSlots={quickSlots}
            scheduledLocal={scheduledLocal}
            onScheduledLocalChange={setScheduledLocal}
            locationNote={locationNote}
            onLocationNoteChange={setLocationNote}
            locationNotePlaceholder="VD: Mình mặc áo khoác đồng phục đứng cạnh quầy vé..."
            involvesMinor1617={minorProtectionActive}
            onTurnstileTokenChange={setTurnstileToken}
            turnstileResetKey={turnstileResetKey}
            extraRow={
              !listing.isGiveaway ? (
                <div className="space-y-1.5">
                  <Label htmlFor="appt-price">Giá tham khảo dự kiến (VNĐ)</Label>
                  <Input
                    id="appt-price"
                    type="number"
                    min={0}
                    step={1000}
                    value={agreedPrice}
                    onChange={(e) => setAgreedPrice(e.target.value)}
                  />
                </div>
              ) : null
            }
          />

          <Button
            type="submit"
            size="lg"
            className="w-full"
            disabled={isPending || (turnstileRequired && !turnstileToken)}
          >
            <CalendarPlus className="h-5 w-5" />
            Gửi Lời Mời Đặt Lịch Hẹn Xem Đồ
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
