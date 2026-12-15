'use client';

import React, { useMemo, useState, useTransition } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import {
  AlertTriangle,
  CalendarCheck,
  Clock,
  Lock,
  MapPin,
  ShieldCheck,
  TrainFront,
} from 'lucide-react';
import { createMeetupAppointmentAction } from '@/actions/appointment.actions';
import { cn, formatReferencePriceVnd } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input, Label } from '@/components/ui/input';
import { ResponsiveSheet } from '@/components/ui/responsive-sheet';

export interface SafeSpotChoice {
  id: number;
  name: string;
  shortName: string;
  safeSpotHint: string;
  isMinorSafeSpot: boolean;
  distanceLabel?: string;
}

function buildQuickTimeSlots(): Array<{ label: string; localValue: string }> {
  const toLocalInput = (d: Date): string =>
    new Date(d.getTime() - d.getTimezoneOffset() * 60000)
      .toISOString()
      .slice(0, 16);

  const now = new Date();
  const todayAfternoon = new Date(now);
  todayAfternoon.setHours(16, 30, 0, 0);

  const tomorrowMorning = new Date(now.getTime() + 24 * 3600 * 1000);
  tomorrowMorning.setHours(10, 0, 0, 0);

  const tomorrowAfternoon = new Date(now.getTime() + 24 * 3600 * 1000);
  tomorrowAfternoon.setHours(15, 30, 0, 0);

  const slots: Array<{ label: string; localValue: string }> = [];
  if (todayAfternoon.getTime() > now.getTime() + 45 * 60 * 1000) {
    slots.push({
      label: 'Chiều nay • 16:30',
      localValue: toLocalInput(todayAfternoon),
    });
  }
  slots.push({
    label: 'Sáng mai • 10:00',
    localValue: toLocalInput(tomorrowMorning),
  });
  slots.push({
    label: 'Chiều mai • 15:30',
    localValue: toLocalInput(tomorrowAfternoon),
  });
  return slots;
}

export function MeetupProposalSheet({
  open,
  onOpenChange,
  isLoggedIn,
  listing,
  sellerSpot,
  metroMidpoints,
  involvesMinor1617,
  overridePriceVnd = null,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  isLoggedIn: boolean;
  listing: {
    id: string;
    slug: string;
    title: string;
    priceVnd: number;
    isGiveaway: boolean;
  };
  sellerSpot: SafeSpotChoice;
  metroMidpoints: SafeSpotChoice[];
  involvesMinor1617: boolean;
  overridePriceVnd?: number | null;
}): React.JSX.Element {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  const quickSlots = useMemo(() => buildQuickTimeSlots(), []);
  const [spotTab, setSpotTab] = useState<'campus' | 'metro'>('campus');
  const [selectedLandmarkId, setSelectedLandmarkId] = useState<number>(
    sellerSpot.id
  );
  const [scheduledLocal, setScheduledLocal] = useState<string>(
    quickSlots[0]?.localValue ?? ''
  );
  const [locationNote, setLocationNote] = useState('');

  const allChoices = useMemo(
    () => [sellerSpot, ...metroMidpoints],
    [sellerSpot, metroMidpoints]
  );
  const currentSpot =
    allChoices.find((s) => s.id === selectedLandmarkId) ?? sellerSpot;

  const effectiveAgreedPriceVnd = listing.isGiveaway
    ? 0
    : (overridePriceVnd ?? listing.priceVnd);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    startTransition(async () => {
      const iso = new Date(scheduledLocal).toISOString();
      const promise = createMeetupAppointmentAction({
        listingId: listing.id,
        meetupLandmarkId: selectedLandmarkId,
        meetupScheduledAtIso: iso,
        agreedReferencePriceVnd: effectiveAgreedPriceVnd,
        meetupLocationNote: locationNote,
        stakeCamCoin: false,
      });

      const res = await promise;
      if (!res.ok) {
        toast.error(res.message);
        return;
      }

      toast.success(
        `Đã gửi lời mời hẹn #${res.data.appointmentCode}! Chờ người đăng xác nhận để mở khóa SĐT.`
      );
      onOpenChange(false);
      router.push(`/appointments/${res.data.appointmentId}`);
      router.refresh();
    });
  };

  return (
    <ResponsiveSheet
      open={open}
      onOpenChange={onOpenChange}
      title="Đặt lịch hẹn xem đồ trực tiếp"
      description="Gặp trực tiếp tại điểm hẹn công cộng an toàn, không đặt cọc tiền trước."
    >
      {!isLoggedIn ? (
        <div className="space-y-4 py-2">
          <div className="rounded-2xl border border-emerald-200 bg-[#ECFDF5] p-4 text-xs leading-relaxed text-[#065F46]">
            <p className="font-bold">Đăng nhập để đặt lịch hẹn và giữ quyền riêng tư SĐT</p>
            <p className="mt-1">
              CamPass giữ quyền xem công khai cho mọi người và chỉ cần đăng nhập khi bạn gửi lời
              mời hẹn xem đồ để mở khóa SĐT an toàn cho cả hai bên.
            </p>
          </div>
          <Button asChild size="lg" className="w-full">
            <Link href={`/login?next=/items/${listing.slug}`}>
              Đăng nhập &amp; Tiếp tục đặt lịch hẹn
            </Link>
          </Button>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-4">
          {/* Tóm tắt món đồ */}
          <div className="flex items-center justify-between gap-3 rounded-xl bg-[#F6F8FA] p-3">
            <p className="line-clamp-1 text-xs font-bold text-slate-900">
              {listing.title}
            </p>
            <span className="shrink-0 text-sm font-bold text-[#059669] tabular-nums">
              {formatReferencePriceVnd(
                effectiveAgreedPriceVnd,
                listing.isGiveaway
              )}
            </span>
          </div>

          {involvesMinor1617 ? (
            <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-950">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
              <span>
                <strong>Bảo vệ học sinh 16–17 tuổi:</strong> Chỉ hẹn trong khung{' '}
                <strong>07:00 – 19:00</strong> tại điểm công cộng có bảo vệ &amp; nên đi cùng bạn
                bè/người thân.
              </span>
            </div>
          ) : null}

          {/* Chọn điểm hẹn: Mặc định Cổng trường / Sảnh KTX người đăng, tab phụ Ga Metro nếu có */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <Label>Điểm hẹn an toàn</Label>
              {metroMidpoints.length > 0 ? (
                <div className="inline-flex rounded-full bg-[#EEF2F6] p-0.5 text-[11px] font-semibold">
                  <button
                    type="button"
                    onClick={() => {
                      setSpotTab('campus');
                      setSelectedLandmarkId(sellerSpot.id);
                    }}
                    className={cn(
                      'rounded-full px-2.5 py-1 transition-colors cursor-pointer',
                      spotTab === 'campus'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600'
                    )}
                  >
                    Cổng trường / KTX
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSpotTab('metro');
                      if (metroMidpoints[0]) {
                        setSelectedLandmarkId(metroMidpoints[0].id);
                      }
                    }}
                    className={cn(
                      'rounded-full px-2.5 py-1 transition-colors cursor-pointer',
                      spotTab === 'metro'
                        ? 'bg-white text-[#4F46E5] shadow-xs'
                        : 'text-slate-600'
                    )}
                  >
                    Ga Metro trung điểm
                  </button>
                </div>
              ) : null}
            </div>

            {spotTab === 'campus' ? (
              <div className="rounded-xl border border-emerald-200 bg-[#ECFDF5]/60 p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 text-xs font-bold text-slate-900">
                    <MapPin className="h-4 w-4 text-[#059669]" />
                    {sellerSpot.name}
                  </span>
                  <Badge variant="default">Safe Spot có bảo vệ</Badge>
                </div>
                <p className="mt-1 text-[11px] leading-relaxed text-slate-600">
                  {sellerSpot.safeSpotHint}
                </p>
              </div>
            ) : (
              <div className="grid gap-2">
                {metroMidpoints.map((spot) => {
                  const active = selectedLandmarkId === spot.id;
                  return (
                    <button
                      key={spot.id}
                      type="button"
                      onClick={() => setSelectedLandmarkId(spot.id)}
                      className={cn(
                        'flex items-start justify-between gap-2 rounded-xl border p-3 text-left text-xs transition-all cursor-pointer',
                        active
                          ? 'border-[#4F46E5] bg-[#EEF2FF]/70'
                          : 'border-slate-200 bg-white hover:bg-slate-50'
                      )}
                    >
                      <div className="space-y-0.5">
                        <p className="flex items-center gap-1.5 font-bold text-slate-900">
                          <TrainFront className="h-3.5 w-3.5 text-[#4F46E5]" />
                          {spot.name}
                        </p>
                        <p className="text-[11px] text-slate-600">
                          {spot.safeSpotHint}
                        </p>
                      </div>
                      {spot.distanceLabel ? (
                        <span className="shrink-0 rounded-full bg-white px-2 py-0.5 text-[10px] font-bold text-[#4F46E5]">
                          {spot.distanceLabel}
                        </span>
                      ) : null}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Chọn giờ hẹn nhanh 1 chạm */}
          <div className="space-y-2">
            <Label htmlFor="sheet-appt-time">
              Khung giờ gặp mặt {involvesMinor1617 ? '(07:00 – 19:00)' : ''}
            </Label>
            <div className="flex flex-wrap gap-1.5">
              {quickSlots.map((slot) => (
                <button
                  key={slot.localValue}
                  type="button"
                  onClick={() => setScheduledLocal(slot.localValue)}
                  className={cn(
                    'inline-flex min-h-9 items-center gap-1 rounded-full border px-3 text-xs font-semibold transition-colors cursor-pointer',
                    scheduledLocal === slot.localValue
                      ? 'border-[#059669] bg-[#ECFDF5] text-[#047857]'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  )}
                >
                  <Clock className="h-3 w-3" />
                  {slot.label}
                </button>
              ))}
            </div>
            <Input
              id="sheet-appt-time"
              type="datetime-local"
              required
              value={scheduledLocal}
              onChange={(e) => setScheduledLocal(e.target.value)}
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="sheet-appt-note">Ghi chú vị trí đứng đợi (Tùy chọn)</Label>
            <Input
              id="sheet-appt-note"
              maxLength={200}
              value={locationNote}
              onChange={(e) => setLocationNote(e.target.value)}
              placeholder={`VD: Mình chờ gần ${currentSpot.shortName}, mặc áo khoác xanh...`}
            />
          </div>

          <div className="flex items-center gap-2 rounded-xl bg-[#ECFDF5]/80 px-3 py-2.5 text-[11px] font-medium text-[#065F46]">
            <Lock className="h-3.5 w-3.5 shrink-0 text-[#059669]" />
            <span>
              SĐT cả 2 bên tự động mở khóa ngay khi người đăng chấp nhận lịch hẹn.
            </span>
          </div>

          <Button type="submit" size="lg" className="w-full" disabled={isPending}>
            <CalendarCheck className="h-4 w-4" />
            Gửi lời mời đặt lịch hẹn xem đồ
          </Button>

          <p className="flex items-center justify-center gap-1 text-[11px] text-slate-500">
            <ShieldCheck className="h-3.5 w-3.5 text-[#059669]" />
            Hai bên tự kiểm tra tình trạng đồ khi gặp trực tiếp tại điểm hẹn
          </p>
        </form>
      )}
    </ResponsiveSheet>
  );
}
