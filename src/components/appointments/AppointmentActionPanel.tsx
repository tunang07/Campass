'use client';

import React, { useEffect, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Handshake,
  XCircle,
} from 'lucide-react';
import {
  transitionAppointmentAction,
  type BuyerHandshakeQrDto,
} from '@/actions/appointment.actions';
import { HandshakeQrPanel } from '@/components/appointments/HandshakeQrPanel';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';

const HANDOVER_WINDOW_LEAD_MS = 2 * 60 * 60 * 1000;
const FREE_CANCEL_LEAD_MS = 3 * 60 * 60 * 1000;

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
}): React.JSX.Element {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [confirmingNoShow, setConfirmingNoShow] = useState(false);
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
      | 'FLAG_NO_SHOW',
    overridePin?: string
  ) => {
    startTransition(async () => {
      const res = await transitionAppointmentAction({
        appointmentId,
        transition,
        handoverPinInput: overridePin,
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
      } else if (transition === 'FLAG_NO_SHOW') {
        setConfirmingNoShow(false);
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
  const canFlagNoShow =
    status === 'CONFIRMED_RESERVED' && !Number.isNaN(scheduledMs) && nowMs >= scheduledMs;
  const isLateCancelUnder2h =
    status === 'CONFIRMED_RESERVED' &&
    timeRemainingMs > 0 &&
    timeRemainingMs < HANDOVER_WINDOW_LEAD_MS;
  const canCancelEarly =
    status === 'PENDING_ACCEPT' ||
    (status === 'CONFIRMED_RESERVED' &&
      (timeRemainingMs >= FREE_CANCEL_LEAD_MS || isLateCancelUnder2h));

  const mustUsePin = requiresPinForCompletion || stakedCamcoinEach > 0;
  const iAlreadyConfirmed =
    viewerRole === 'BUYER' ? Boolean(buyerConfirmed) : Boolean(sellerConfirmed);
  const counterpartyConfirmed =
    viewerRole === 'BUYER' ? Boolean(sellerConfirmed) : Boolean(buyerConfirmed);

  return (
    <div className="space-y-4">
      {/* Khu vực xác nhận bàn giao hợp nhất duy nhất (mở trong khung T - 2h) */}
      <HandshakeQrPanel
        appointmentId={appointmentId}
        viewerRole={viewerRole}
        status={status}
        initialHandshakeQr={buyerHandshakeQr}
        scheduledAtIso={scheduledAtIso}
        mustUsePin={mustUsePin}
        involvesMinor1617={involvesMinor1617}
      />

      {/* Bước 2: Người đăng chấp nhận lịch hẹn */}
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

      {/* Bước 3: Thao tác bổ trợ trên lịch hẹn CONFIRMED_RESERVED */}
      {status === 'CONFIRMED_RESERVED' ? (
        <div className="space-y-3 rounded-xl border border-zinc-200 bg-[#F8F9FA] p-4">
          {/* Tin <= 150.000đ & cả 2 bên >= 18 tuổi & không đặt cọc: Xác nhận 1 chạm chéo trong khung T - 2h */}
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
                <p className="text-[11px] text-zinc-500">
                  Cả hai bên cùng bấm xác nhận để hoàn tất và cộng điểm uy tín (hoặc người bán quét
                  QR / nhập mã 6 số ở trên để chốt tức thì).
                </p>
              </div>

              {iAlreadyConfirmed && !counterpartyConfirmed ? (
                <div className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs font-medium text-amber-950">
                  <Clock className="h-4 w-4 shrink-0 text-amber-700" />
                  <span>
                    Bạn đã xác nhận bàn giao. Đang chờ{' '}
                    {viewerRole === 'SELLER' ? 'người mua' : 'người bán'} bấm xác nhận chéo để hoàn
                    tất!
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

          <Button
            type="button"
            variant="outline"
            size="sm"
            className="w-full bg-white"
            disabled={isPending}
            onClick={() => runTransition('MET_NO_DEAL')}
          >
            <Handshake className="h-4 w-4 text-sky-600" />
            Đã gặp kiểm tra nhưng chưa chốt (Mở lại tin miễn phí)
          </Button>

          {canFlagNoShow ? (
            confirmingNoShow ? (
              <div className="space-y-2.5 rounded-lg border border-red-300 bg-red-50 p-3 text-xs text-red-950">
                <p className="flex items-center gap-1.5 font-bold text-red-900">
                  <AlertTriangle className="h-4 w-4 shrink-0 text-red-600" />
                  Xác nhận báo đối phương không đến điểm hẹn?
                </p>
                <p className="leading-relaxed text-red-900/90">
                  Hành động này sẽ trừ <strong>-2.5°C</strong> nhiệt độ uy tín của đối phương
                  {stakedCamcoinEach > 0
                    ? `, tịch thu ${stakedCamcoinEach} CamCoin cọc của người bùng hẹn và hoàn trả đầy đủ ${stakedCamcoinEach} CamCoin cọc cho bạn`
                    : ' và xử lý cọc CamCoin (nếu có)'}
                  , đồng thời mở khóa lại tin đăng. Chỉ xác nhận khi đã quá giờ hẹn mà đối phương
                  không có mặt.
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="destructive"
                    disabled={isPending}
                    onClick={() => runTransition('FLAG_NO_SHOW')}
                  >
                    Xác nhận báo bùng hẹn
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="bg-white"
                    disabled={isPending}
                    onClick={() => setConfirmingNoShow(false)}
                  >
                    Hủy bỏ
                  </Button>
                </div>
              </div>
            ) : (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="w-full border-red-200 bg-white text-red-700 hover:bg-red-50"
                disabled={isPending}
                onClick={() => setConfirmingNoShow(true)}
              >
                <AlertTriangle className="h-4 w-4 text-red-600" />
                Báo đối phương không đến (Bùng hẹn)
              </Button>
            )
          ) : null}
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
          {isLateCancelUnder2h
            ? 'Hủy lịch hẹn sát giờ (< 2 tiếng — phạt -0.8°C uy tín)'
            : 'Hủy lịch hẹn sớm (Trước giờ hẹn >= 3 tiếng)'}
        </Button>
      ) : null}
    </div>
  );
}
