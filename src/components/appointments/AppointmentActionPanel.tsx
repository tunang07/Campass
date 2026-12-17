'use client';

import React, { useEffect, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { CheckCircle2, Clock, RefreshCw, XCircle } from 'lucide-react';
import {
  transitionAppointmentAction,
  type BuyerHandshakeQrDto,
} from '@/actions/appointment.actions';
import { repassCompletedItemAction } from '@/actions/listing.actions';
import { AppointmentDisciplinedControls } from '@/components/appointments/AppointmentDisciplinedControls';
import { HandshakeQrPanel } from '@/components/appointments/HandshakeQrPanel';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';

const HANDOVER_WINDOW_LEAD_MS = 2 * 60 * 60 * 1000;
const FREE_CANCEL_LEAD_MS = 3 * 60 * 60 * 1000;
const ONE_HOUR_LEAD_MS = 60 * 60 * 1000;
const CHECK_IN_EARLY_LEAD_MS = 15 * 60 * 1000;
const NO_SHOW_GRACE_MS = 20 * 60 * 1000;

export function AppointmentActionPanel({
  appointmentId,
  status,
  viewerRole,
  scheduledAtIso,
  stakedCamcoinEach,
  buyerHandshakeQr = null,
  requiresPinForCompletion = false,
  involvesMinor1617 = false,
  buyerConfirmedAtIso = null,
  sellerConfirmedAtIso = null,
  buyerCheckedInAtIso = null,
  sellerCheckedInAtIso = null,
  rescheduleCount = 0,
  proposedRescheduleAtIso = null,
  rescheduleProposedByViewer = false,
}: {
  appointmentId: string;
  status: string;
  viewerRole: 'BUYER' | 'SELLER';
  scheduledAtIso: string;
  stakedCamcoinEach: number;
  buyerHandoverPinToReadInPerson?: string | null;
  buyerHandshakeQr?: BuyerHandshakeQrDto | null;
  camcoinFeatureAvailable?: boolean;
  requiresPinForCompletion?: boolean;
  involvesMinor1617?: boolean;
  buyerConfirmedAtIso?: string | null;
  sellerConfirmedAtIso?: string | null;
  buyerCheckedInAtIso?: string | null;
  sellerCheckedInAtIso?: string | null;
  rescheduleCount?: number;
  proposedRescheduleAtIso?: string | null;
  rescheduleProposedByViewer?: boolean;
}): React.JSX.Element {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [viewerCheckedInIso, setViewerCheckedInIso] = useState<string | null>(
    viewerRole === 'BUYER' ? buyerCheckedInAtIso : sellerCheckedInAtIso
  );
  const [buyerConfirmed, setBuyerConfirmed] = useState<string | null>(
    buyerConfirmedAtIso
  );
  const [sellerConfirmed, setSellerConfirmed] = useState<string | null>(
    sellerConfirmedAtIso
  );

  useEffect(() => {
    if (status !== 'CONFIRMED_RESERVED') {
      return;
    }
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 15_000);
    return () => window.clearInterval(timer);
  }, [status]);

  const runTransition = (
    transition:
      | 'ACCEPT_RESERVE'
      | 'CANCEL_EARLY'
      | 'COMPLETE_PASSED'
      | 'MET_NO_DEAL'
      | 'FLAG_NO_SHOW'
      | 'CHECK_IN_AT_SPOT'
      | 'PROPOSE_RESCHEDULE'
      | 'ACCEPT_RESCHEDULE'
      | 'DECLINE_RESCHEDULE',
    overridePin?: string,
    extra?: { proposedScheduledAtIso?: string }
  ) => {
    startTransition(async () => {
      const res = await transitionAppointmentAction({
        appointmentId,
        transition,
        handoverPinInput: overridePin,
        proposedScheduledAtIso: extra?.proposedScheduledAtIso,
      });

      if (!res.ok) {
        toast.error(res.message);
        return;
      }

      if (transition === 'COMPLETE_PASSED') {
        if (res.data.buyerConfirmedAt !== undefined) {
          setBuyerConfirmed(res.data.buyerConfirmedAt);
        }
        if (res.data.sellerConfirmedAt !== undefined) {
          setSellerConfirmed(res.data.sellerConfirmedAt);
        }
        if (res.data.awaitingCounterpartyConfirmation) {
          toast.info(
            'Bạn đã xác nhận bàn giao! Đang chờ đối phương bấm xác nhận chéo để hoàn tất.'
          );
          router.refresh();
          return;
        }
        toast.success('Tuyệt vời! Cả hai bên đã xác nhận pass xong thành công.');
      } else if (transition === 'ACCEPT_RESERVE') {
        toast.success(
          'Đã chốt lịch hẹn! Bấm "Xem SĐT liên hệ" khi cần gọi đối phương.'
        );
      } else if (transition === 'CHECK_IN_AT_SPOT') {
        setViewerCheckedInIso(
          res.data.checkedInAtIso ?? new Date().toISOString()
        );
        toast.success('Đã ghi nhận Check-in có mặt tại điểm hẹn!');
      } else if (transition === 'PROPOSE_RESCHEDULE') {
        toast.success('Đã gửi đề xuất dời giờ hẹn cho đối phương.');
      } else if (transition === 'ACCEPT_RESCHEDULE') {
        toast.success('Đã cập nhật sang khung giờ hẹn mới (0 phạt).');
      } else if (transition === 'FLAG_NO_SHOW') {
        toast.success(
          'Đã ghi nhận đối phương bùng hẹn, mở khóa lại tin đăng và xử lý cọc theo quy định.'
        );
      } else {
        toast.success('Đã cập nhật trạng thái lịch hẹn.');
      }
      router.refresh();
    });
  };

  const scheduledMs = new Date(scheduledAtIso).getTime();
  const timeRemainingMs = scheduledMs - nowMs;
  const isWithinHandoverWindow = nowMs >= scheduledMs - HANDOVER_WINDOW_LEAD_MS;
  const canCheckIn =
    status === 'CONFIRMED_RESERVED' &&
    !Number.isNaN(scheduledMs) &&
    nowMs >= scheduledMs - CHECK_IN_EARLY_LEAD_MS;
  const counterpartyCheckedInIso =
    viewerRole === 'BUYER' ? sellerCheckedInAtIso : buyerCheckedInAtIso;
  const canFlagNoShow =
    status === 'CONFIRMED_RESERVED' &&
    !Number.isNaN(scheduledMs) &&
    nowMs >= scheduledMs + NO_SHOW_GRACE_MS &&
    Boolean(viewerCheckedInIso) &&
    !counterpartyCheckedInIso;
  const isCancelUnder1h =
    status === 'CONFIRMED_RESERVED' &&
    timeRemainingMs > 0 &&
    timeRemainingMs < ONE_HOUR_LEAD_MS;
  const isCancelBetween1hAnd3h =
    status === 'CONFIRMED_RESERVED' &&
    timeRemainingMs >= ONE_HOUR_LEAD_MS &&
    timeRemainingMs < FREE_CANCEL_LEAD_MS;
  const canCancelEarly =
    status === 'PENDING_ACCEPT' ||
    (status === 'CONFIRMED_RESERVED' && timeRemainingMs > 0);

  const mustUsePin = requiresPinForCompletion || stakedCamcoinEach > 0;
  const iAlreadyConfirmed =
    viewerRole === 'BUYER' ? Boolean(buyerConfirmed) : Boolean(sellerConfirmed);
  const counterpartyConfirmed =
    viewerRole === 'BUYER' ? Boolean(sellerConfirmed) : Boolean(buyerConfirmed);

  return (
    <div className="space-y-4">
      <HandshakeQrPanel
        appointmentId={appointmentId}
        viewerRole={viewerRole}
        status={status}
        initialHandshakeQr={buyerHandshakeQr}
        scheduledAtIso={scheduledAtIso}
        mustUsePin={mustUsePin}
        involvesMinor1617={involvesMinor1617}
      />

      {status === 'PENDING_ACCEPT' && viewerRole === 'SELLER' ? (
        <div className="space-y-3 rounded-xl border border-emerald-200 bg-[#ECFDF5]/70 p-4">
          <p className="text-xs leading-relaxed text-[#065F46]">
            Khi bạn chốt lịch hẹn, món đồ sẽ tự động tạm giữ chỗ và bật tính năng{' '}
            <strong>Xem SĐT liên hệ</strong> bảo mật cho cả hai bên.
          </p>
          <Button
            type="button"
            size="lg"
            className="w-full"
            disabled={isPending}
            onClick={() => runTransition('ACCEPT_RESERVE')}
          >
            <CheckCircle2 className="h-4 w-4" />
            Chốt lịch hẹn &amp; Giữ món
          </Button>
        </div>
      ) : null}

      {status === 'CONFIRMED_RESERVED' ? (
        <div className="space-y-3 rounded-xl border border-zinc-200 bg-[#F8F9FA] p-4">
          {!mustUsePin && isWithinHandoverWindow ? (
            <>
              <div className="space-y-2 rounded-lg border border-zinc-200 bg-white p-3 text-xs">
                <p className="font-semibold text-zinc-900">
                  Xác nhận 1 chạm chéo từ cả 2 phía (Tin &le; 150.000đ)
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant={sellerConfirmed ? 'default' : 'neutral'}>
                    {sellerConfirmed ? '✓ Người bán đã xác nhận' : 'Người bán: Chờ xác nhận'}
                  </Badge>
                  <Badge variant={buyerConfirmed ? 'default' : 'neutral'}>
                    {buyerConfirmed ? '✓ Người mua đã xác nhận' : 'Người mua: Chờ xác nhận'}
                  </Badge>
                </div>
              </div>

              {iAlreadyConfirmed && !counterpartyConfirmed ? (
                <div className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs font-medium text-amber-950">
                  <Clock className="h-4 w-4 shrink-0 text-amber-700" />
                  <span>
                    Bạn đã xác nhận bàn giao. Đang chờ{' '}
                    {viewerRole === 'SELLER' ? 'người mua' : 'người bán'} bấm xác nhận chéo!
                  </span>
                </div>
              ) : (
                <Button
                  type="button"
                  size="lg"
                  className="w-full"
                  disabled={isPending}
                  onClick={() => runTransition('COMPLETE_PASSED', '')}
                >
                  <CheckCircle2 className="h-5 w-5" />
                  {counterpartyConfirmed
                    ? 'Xác nhận chéo & Hoàn tất ngay (1 chạm)'
                    : 'Xác nhận đã pass xong (1 chạm)'}
                </Button>
              )}
            </>
          ) : null}

          <AppointmentDisciplinedControls
            isPending={isPending}
            canCheckIn={canCheckIn}
            viewerCheckedInIso={viewerCheckedInIso}
            counterpartyCheckedInIso={counterpartyCheckedInIso}
            isWithinNoShowGrace={nowMs < scheduledMs + NO_SHOW_GRACE_MS}
            proposedRescheduleAtIso={proposedRescheduleAtIso}
            rescheduleProposedByViewer={rescheduleProposedByViewer}
            rescheduleCount={rescheduleCount}
            timeRemainingMs={timeRemainingMs}
            canFlagNoShow={canFlagNoShow}
            stakedCamcoinEach={stakedCamcoinEach}
            onRunTransition={runTransition}
          />
        </div>
      ) : null}

      {canCancelEarly ? (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={isPending}
          onClick={() => runTransition('CANCEL_EARLY')}
          className="w-full text-zinc-600 hover:text-[#DC2626]"
        >
          <XCircle className="h-4 w-4" />
          {isCancelUnder1h
            ? 'Hủy sát giờ (< 1 tiếng — phạt -1.5°C & cắt 100% cọc đền đối phương)'
            : isCancelBetween1hAnd3h
              ? 'Hủy cận giờ (1–3 tiếng — phạt -0.4°C & cắt 30% cọc đền đối phương)'
              : 'Hủy lịch hẹn sớm (Trước >= 3 tiếng — 0 phạt, hoàn 100% cọc)'}
        </Button>
      ) : null}

      {status === 'COMPLETED_PASSED' && viewerRole === 'BUYER' ? (
        <div className="space-y-2 rounded-xl border border-emerald-200 bg-[#ECFDF5]/60 p-3.5">
          <p className="text-xs leading-relaxed text-[#065F46]">
            <strong>♻️ Chuỗi Tuần Hoàn CamPass:</strong> Học xong học kỳ hoặc chuyển trọ? Bấm 1 chạm
            để đăng Pass Tiếp món đồ này (tự động kế thừa mã học phần/thông số, ẩn danh tuyệt đối
            100% chủ cũ).
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={isPending}
            onClick={() => {
              startTransition(async () => {
                const res = await repassCompletedItemAction({ appointmentId });
                if (!res.ok) {
                  toast.error(res.message);
                  return;
                }
                toast.success(
                  `Đã tạo tin Pass Tiếp (Đời chủ thứ ${res.data.passGeneration})! Hãy cập nhật ảnh thực tế của bạn.`
                );
                router.push(`/sell/${res.data.listingId}/edit`);
                router.refresh();
              });
            }}
            className="w-full border-emerald-300 bg-white font-semibold text-[#047857] hover:bg-emerald-50"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            1-Chạm Pass Tiếp Món Đồ Này
          </Button>
        </div>
      ) : null}
    </div>
  );
}
