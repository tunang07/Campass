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
import { requestBrowserCheckInCoords } from '@/components/appointments/checkin-geo';
import { ConfirmActionDialog } from '@/components/shared/ConfirmActionDialog';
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
  const [confirmCancelOpen, setConfirmCancelOpen] = useState(false);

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
      try {
        let checkInClientLat: number | undefined;
        let checkInClientLng: number | undefined;

        if (transition === 'CHECK_IN_AT_SPOT') {
          const coords = await requestBrowserCheckInCoords();
          if (coords) {
            checkInClientLat = coords.latitude;
            checkInClientLng = coords.longitude;
          } else if (stakedCamcoinEach > 0) {
            toast.error(
              'Lịch hẹn có cọc CamCoin yêu cầu bật quyền định vị GPS tại điểm hẹn để Check-in xác thực.'
            );
            return;
          }
        }

        const res = await transitionAppointmentAction({
          appointmentId,
          transition,
          handoverPinInput: overridePin,
          proposedScheduledAtIso: extra?.proposedScheduledAtIso,
          checkInClientLat,
          checkInClientLng,
        });

        if (!res.ok) {
          toast.error(res.message);
          return;
        }

        if (transition === 'CANCEL_EARLY') {
          setConfirmCancelOpen(false);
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
          toast.success(
            'Tuyệt vời! Cả hai bên đã xác nhận pass xong thành công.'
          );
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
      } catch {
        toast.error(
          'Mất kết nối tạm thời khi cập nhật lịch hẹn. Vui lòng thử lại.'
        );
      }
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
          <p className="text-xs text-[#065F46]">
            Chốt lịch hẹn để giữ món cho người mua.
          </p>
          <Button
            type="button"
            size="lg"
            className="w-full"
            disabled={isPending}
            onClick={() => runTransition('ACCEPT_RESERVE')}
          >
            <CheckCircle2 className="h-4 w-4" />
            Chốt lịch hẹn
          </Button>
        </div>
      ) : null}

      {status === 'CONFIRMED_RESERVED' ? (
        <div className="space-y-3 rounded-xl border border-zinc-200 bg-[#F8F9FA] p-4">
          {!mustUsePin && isWithinHandoverWindow ? (
            <>
              <div className="space-y-2 rounded-lg border border-zinc-200 bg-white p-3 text-xs">
                <p className="font-semibold text-zinc-900">
                  Xác nhận bàn giao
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
                    Đã xác nhận. Đang chờ{' '}
                    {viewerRole === 'SELLER' ? 'người mua' : 'người bán'} xác nhận.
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
                    ? 'Xác nhận hoàn tất'
                    : 'Xác nhận đã bàn giao'}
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
          onClick={() => setConfirmCancelOpen(true)}
          className="w-full text-[#57534E] hover:text-[#DC2626]"
        >
          <XCircle className="h-4 w-4" />
          Hủy lịch hẹn
        </Button>
      ) : null}

      <ConfirmActionDialog
        open={confirmCancelOpen}
        onOpenChange={setConfirmCancelOpen}
        title="Xác nhận hủy lịch hẹn này?"
        description={
          isCancelUnder1h
            ? 'Hủy sát giờ (dưới 1 tiếng trước giờ hẹn) sẽ bị trừ 1.5°C độ uy tín và cắt 100% CamCoin cọc (nếu có) để đền đối phương. Bạn có chắc muốn hủy?'
            : isCancelBetween1hAnd3h
              ? 'Hủy cận giờ (1–3 tiếng trước giờ hẹn) sẽ bị trừ 0.4°C độ uy tín và cắt 30% CamCoin cọc (nếu có) để đền đối phương. Bạn vẫn muốn tiếp tục?'
              : 'Hủy lịch sớm sẽ mở khóa lại món đồ cho người khác và hoàn 100% CamCoin cọc (nếu có), không ảnh hưởng điểm uy tín.'
        }
        confirmLabel="Xác nhận hủy hẹn"
        cancelLabel="Giữ lịch hẹn"
        variant="danger"
        pending={isPending}
        onConfirm={() => runTransition('CANCEL_EARLY')}
      />

      {status === 'COMPLETED_PASSED' && viewerRole === 'BUYER' ? (
        <div className="space-y-2 rounded-xl border border-emerald-200 bg-[#ECFDF5]/60 p-3.5">
          <p className="text-xs text-[#065F46]">
            Không còn nhu cầu sử dụng sau kỳ học?
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={isPending}
            onClick={() => {
              startTransition(async () => {
                try {
                  const res = await repassCompletedItemAction({ appointmentId });
                  if (!res.ok) {
                    toast.error(res.message);
                    return;
                  }
                  toast.success(
                    'Đã tạo bản nháp tin đăng lại. Hãy cập nhật ảnh mới trước khi đăng.'
                  );
                  router.push(`/sell/${res.data.listingId}/edit`);
                  router.refresh();
                } catch {
                  toast.error(
                    'Mất kết nối tạm thời khi tạo tin đăng lại. Vui lòng thử lại.'
                  );
                }
              });
            }}
            className="w-full border-emerald-300 bg-white font-semibold text-[#047857] hover:bg-emerald-50"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Đăng pass lại món này
          </Button>
        </div>
      ) : null}
    </div>
  );
}
