'use client';

import React, { useMemo, useState, useTransition } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import {
  AlertTriangle,
  BadgeCheck,
  CalendarCheck,
  Clock,
  ExternalLink,
  Heart,
  Lock,
  MapPin,
  MessageSquare,
  ShieldCheck,
} from 'lucide-react';
import { createMeetupAppointmentAction } from '@/actions/appointment.actions';
import { useCamPassStore } from '@/components/shared/CamPassInteractiveContext';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input, Label } from '@/components/ui/input';
import { ResponsiveSheet } from '@/components/ui/responsive-sheet';
import { HANOI_DISTRICT_LABELS } from '@/lib/constants/hanoi';
import { getOptimizedImageKitUrl } from '@/lib/imagekit-url';
import {
  cn,
  formatReferencePriceVnd,
  formatRelativeTimeVi,
} from '@/lib/utils';

const CONDITION_LABELS: Record<string, string> = {
  LIKE_NEW: 'Như mới 95%',
  GOOD: 'Còn tốt',
  FAIR: 'Khá ổn',
  WELL_USED: 'Đã dùng nhiều',
};

function buildQuickSafeTimeSlots(): Array<{ label: string; localValue: string }> {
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

export function ItemDetailDrawer(): React.JSX.Element {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const {
    viewer,
    allListings,
    activeListingId,
    closeListingDetail,
    savedListingIds,
    toggleSaveListing,
    setLoginModalOpen,
    startOrOpenChat,
  } = useCamPassStore();

  const quickSlots = useMemo(() => buildQuickSafeTimeSlots(), []);
  const [scheduledLocal, setScheduledLocal] = useState<string>(
    quickSlots[0]?.localValue ?? ''
  );

  const item = useMemo(
    () =>
      allListings.find(
        (it) => it.id === activeListingId || it.slug === activeListingId
      ) ?? null,
    [allListings, activeListingId]
  );

  const isSaved = item ? savedListingIds.includes(item.id) : false;
  const isOwner = Boolean(viewer && item && viewer.id === item.sellerId);
  const isMinorViewer = viewer?.ageTier === 'MINOR_16_17';

  const coverUrl = item?.images[0]?.url
    ? getOptimizedImageKitUrl(item.images[0].url, 'card420')
    : null;

  const handleBookMeetup = (e: React.FormEvent) => {
    e.preventDefault();
    if (!item) return;

    if (!viewer) {
      setLoginModalOpen(true);
      toast.info('Đăng nhập để gửi lời mời đặt lịch hẹn xem đồ.');
      return;
    }

    const scheduledDate = new Date(scheduledLocal);
    if (Number.isNaN(scheduledDate.getTime())) {
      toast.error('Vui lòng chọn thời gian hẹn hợp lệ.');
      return;
    }

    startTransition(async () => {
      const res = await createMeetupAppointmentAction({
        listingId: item.id,
        meetupLandmarkId: item.landmarkId,
        meetupScheduledAtIso: scheduledDate.toISOString(),
        agreedReferencePriceVnd: item.isGiveaway ? 0 : item.priceVnd,
        stakeCamCoin: false,
      });

      if (!res.ok) {
        toast.error(res.message);
        return;
      }

      toast.success(
        `Đã gửi lời mời hẹn #${res.data.appointmentCode}! SĐT thật giải mã AES-256 sẽ mở ngay khi người đăng chấp nhận.`
      );
      closeListingDetail();
      router.push(`/appointments/${res.data.appointmentId}`);
      router.refresh();
    });
  };

  return (
    <ResponsiveSheet
      open={Boolean(item)}
      onOpenChange={(open) => {
        if (!open) closeListingDetail();
      }}
      title={item?.title ?? 'Chi tiết món đồ'}
      description={
        item
          ? `${item.categoryName} • Đăng ${formatRelativeTimeVi(item.createdAt)}`
          : undefined
      }
      desktopClassName="max-w-xl"
    >
      {item ? (
        <div className="space-y-4">
          {coverUrl ? (
            <div className="aspect-[16/10] w-full overflow-hidden rounded-2xl bg-[#EEF2F6]">
              <img
                src={coverUrl}
                alt={item.title}
                className="h-full w-full object-cover"
              />
            </div>
          ) : null}

          {/* Price + Badges */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200/80 bg-[#F6F8FA] p-4">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                Giá pass tham khảo • 0đ trung gian
              </p>
              <div className="mt-1 flex items-baseline gap-2">
                <span
                  className={cn(
                    'text-2xl font-bold tabular-nums',
                    item.isGiveaway || item.priceVnd <= 0
                      ? 'text-[#059669]'
                      : 'text-slate-900'
                  )}
                >
                  {item.isGiveaway || item.priceVnd <= 0
                    ? 'Tặng miễn phí 0đ'
                    : formatReferencePriceVnd(item.priceVnd, false)}
                </span>
                {item.originalPriceVnd &&
                item.originalPriceVnd > item.priceVnd &&
                !item.isGiveaway ? (
                  <span className="text-xs text-slate-400 line-through tabular-nums">
                    {new Intl.NumberFormat('vi-VN').format(item.originalPriceVnd)}đ
                  </span>
                ) : null}
              </div>
            </div>

            <div className="flex items-center gap-1.5">
              <Badge variant="default">
                {CONDITION_LABELS[item.condition] ?? item.condition}
              </Badge>
              {item.requiresAdult18Plus ? (
                <Badge variant="danger">18+</Badge>
              ) : null}
              <button
                type="button"
                onClick={() => toggleSaveListing(item.id, item.title)}
                aria-label={isSaved ? 'Bỏ lưu tin' : 'Lưu tin'}
                className={cn(
                  'inline-flex h-10 w-10 items-center justify-center rounded-full border bg-white transition-colors cursor-pointer',
                  isSaved
                    ? 'border-rose-200 bg-rose-50 text-rose-600'
                    : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                )}
              >
                <Heart className={cn('h-4 w-4', isSaved && 'fill-rose-500')} />
              </button>
            </div>
          </div>

          {/* Mô tả & Điểm hẹn an toàn */}
          <div className="space-y-2 text-sm text-slate-700">
            <p className="whitespace-pre-line leading-relaxed">
              {item.description}
            </p>
            <div className="rounded-xl border border-slate-200/80 bg-white p-3 text-xs">
              <p className="flex items-center gap-1.5 font-bold text-slate-900">
                <MapPin className="h-4 w-4 shrink-0 text-[#059669]" />
                {item.landmarkName} ({HANOI_DISTRICT_LABELS[item.hanoiDistrict]})
              </p>
              <p className="mt-1 text-slate-600">{item.landmarkSafeHint}</p>
              {item.meetupNote ? (
                <p className="mt-1 font-medium text-[#047857]">
                  Giờ rảnh người đăng: {item.meetupNote}
                </p>
              ) : null}
            </div>
          </div>

          {/* Người đăng */}
          <div className="flex items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-white p-3 text-xs">
            <Link
              href={`/u/${item.sellerUsername}`}
              onClick={closeListingDetail}
              className="group min-w-0"
            >
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="font-bold text-slate-900 group-hover:text-[#047857]">
                  {item.sellerFullName}
                </span>
                {item.sellerIsEduVerified ? (
                  <Badge variant="edu">
                    <BadgeCheck className="h-3 w-3" />
                    Sinh viên .edu.vn
                  </Badge>
                ) : null}
              </div>
              <p className="mt-0.5 text-slate-500">
                @{item.sellerUsername} • Uy tín {item.sellerTrustScore}
              </p>
            </Link>
            <Link
              href={`/items/${item.slug}`}
              onClick={closeListingDetail}
              className="inline-flex shrink-0 items-center gap-1 font-semibold text-[#059669] hover:underline"
            >
              Trang chi tiết
              <ExternalLink className="h-3.5 w-3.5" />
            </Link>
          </div>

          {isMinorViewer ? (
            <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-950">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
              <span>
                <strong>Bảo vệ học sinh 16–17 tuổi:</strong> Chỉ hẹn gặp ban ngày{' '}
                <strong>07:00 – 19:00</strong> tại điểm công cộng an toàn có bảo vệ.
              </span>
            </div>
          ) : null}

          {/* Hành động thực tế kết nối PostgreSQL */}
          {isOwner ? (
            <div className="grid gap-2 sm:grid-cols-2">
              <Button
                asChild
                variant="default"
                size="lg"
                onClick={closeListingDetail}
              >
                <Link href="/dashboard/listings">Quản lý tin đăng của bạn</Link>
              </Button>
              <Button
                asChild
                variant="outline"
                size="lg"
                onClick={closeListingDetail}
              >
                <Link href={`/items/${item.slug}`}>Mở trang tin đăng</Link>
              </Button>
            </div>
          ) : item.status !== 'ACTIVE' ? (
            <div className="rounded-2xl bg-[#EEF2F6] p-4 text-center text-xs font-semibold text-slate-600">
              Món đồ này hiện đã có người đặt hẹn giữ chỗ hoặc đã pass xong.
            </div>
          ) : (
            <form
              onSubmit={handleBookMeetup}
              className="space-y-3 rounded-2xl border border-emerald-200/80 bg-[#ECFDF5]/60 p-4"
            >
              <div className="flex items-center justify-between gap-2 text-xs text-[#065F46]">
                <span className="flex items-center gap-1.5 font-semibold">
                  <Lock className="h-3.5 w-3.5 shrink-0 text-[#059669]" />
                  SĐT mã hóa AES-256 đang ẩn chống spam
                </span>
                <span className="inline-flex items-center gap-1 text-[11px] font-medium">
                  <ShieldCheck className="h-3.5 w-3.5 text-[#059669]" />
                  Mở khi chủ tin chấp nhận
                </span>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="drawer-appt-time" className="text-xs">
                  Chọn nhanh giờ hẹn xem đồ {isMinorViewer ? '(07:00 – 19:00)' : ''}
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
                          ? 'border-[#059669] bg-[#059669] text-white'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      )}
                    >
                      <Clock className="h-3 w-3" />
                      {slot.label}
                    </button>
                  ))}
                </div>
                <Input
                  id="drawer-appt-time"
                  type="datetime-local"
                  required
                  value={scheduledLocal}
                  onChange={(e) => setScheduledLocal(e.target.value)}
                  className="bg-white text-xs"
                />
              </div>

              <div className="grid gap-2 sm:grid-cols-2">
                <Button
                  type="submit"
                  size="lg"
                  disabled={isPending}
                  className="w-full"
                >
                  <CalendarCheck className="h-4 w-4" />
                  {viewer ? 'Gửi lời mời đặt hẹn' : 'Đăng nhập để đặt hẹn'}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="lg"
                  disabled={isPending}
                  className="w-full bg-white"
                  onClick={() => {
                    closeListingDetail();
                    void startOrOpenChat(item, 'Món này còn không bạn?');
                  }}
                >
                  <MessageSquare className="h-4 w-4 text-[#059669]" />
                  Nhắn tin hỏi thêm
                </Button>
              </div>
            </form>
          )}
        </div>
      ) : null}
    </ResponsiveSheet>
  );
}
