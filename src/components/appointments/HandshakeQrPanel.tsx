'use client';

import React, { useCallback, useEffect, useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import {
  CheckCircle2,
  QrCode,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import {
  completeAppointmentWithHandshakeAction,
  getBuyerHandshakeQrAction,
  type BuyerHandshakeQrDto,
} from '@/actions/appointment.actions';
import { Button } from '@/components/ui/button';
import { Input, Label } from '@/components/ui/input';

const HANDOVER_WINDOW_LEAD_MS = 2 * 60 * 60 * 1000;

function computeSecondsRemaining(expiresAtIso: string): number {
  const diffMs = new Date(expiresAtIso).getTime() - Date.now();
  return Math.max(0, Math.ceil(diffMs / 1000));
}

function toSvgDataUri(svgString: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgString)}`;
}

export function HandshakeQrPanel({
  appointmentId,
  viewerRole,
  status,
  initialHandshakeQr,
  scheduledAtIso,
  mustUsePin = false,
  involvesMinor1617 = false,
}: {
  appointmentId: string;
  viewerRole: 'BUYER' | 'SELLER';
  status: string;
  initialHandshakeQr: BuyerHandshakeQrDto | null;
  scheduledAtIso?: string;
  mustUsePin?: boolean;
  involvesMinor1617?: boolean;
}): React.JSX.Element | null {
  const router = useRouter();
  const [handshakeQr, setHandshakeQr] = useState<BuyerHandshakeQrDto | null>(
    initialHandshakeQr
  );
  const [secondsLeft, setSecondsLeft] = useState<number>(() =>
    initialHandshakeQr
      ? computeSecondsRemaining(initialHandshakeQr.expiresAtIso)
      : 0
  );
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [sellerInput, setSellerInput] = useState('');
  const [isPending, startTransition] = useTransition();
  const refreshInFlightRef = useRef(false);
  const autoRefreshedIsoRef = useRef<string | null>(null);

  const scheduledMs = scheduledAtIso ? new Date(scheduledAtIso).getTime() : null;
  const isSellerWithinWindow =
    scheduledMs === null ||
    Number.isNaN(scheduledMs) ||
    nowMs >= scheduledMs - HANDOVER_WINDOW_LEAD_MS;

  const refreshBuyerQr = useCallback(
    async (manual = false) => {
      if (refreshInFlightRef.current) return;
      refreshInFlightRef.current = true;
      setIsRefreshing(true);
      try {
        const res = await getBuyerHandshakeQrAction({ appointmentId });
        if (res.ok) {
          setHandshakeQr(res.data.handshakeQr);
          if (res.data.handshakeQr) {
            autoRefreshedIsoRef.current = null;
            setSecondsLeft(
              computeSecondsRemaining(res.data.handshakeQr.expiresAtIso)
            );
          }
        } else if (manual) {
          toast.error(res.message);
        }
      } catch {
        if (manual) {
          toast.error('Mất kết nối tạm thời khi làm mới mã QR.');
        }
      } finally {
        refreshInFlightRef.current = false;
        setIsRefreshing(false);
      }
    },
    [appointmentId]
  );

  useEffect(() => {
    if (viewerRole !== 'BUYER' || status !== 'CONFIRMED_RESERVED' || !handshakeQr) {
      return;
    }

    const currentExpiryIso = handshakeQr.expiresAtIso;
    const timer = window.setInterval(() => {
      const next = computeSecondsRemaining(currentExpiryIso);
      setSecondsLeft(next);
      if (
        next <= 0 &&
        !refreshInFlightRef.current &&
        autoRefreshedIsoRef.current !== currentExpiryIso
      ) {
        autoRefreshedIsoRef.current = currentExpiryIso;
        void refreshBuyerQr(false);
      }
    }, 1000);

    return () => window.clearInterval(timer);
  }, [viewerRole, status, handshakeQr, refreshBuyerQr]);

  useEffect(() => {
    if (
      viewerRole !== 'SELLER' ||
      status !== 'CONFIRMED_RESERVED' ||
      isSellerWithinWindow
    ) {
      return;
    }

    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 15_000);

    return () => window.clearInterval(timer);
  }, [viewerRole, status, isSellerWithinWindow]);

  if (status !== 'CONFIRMED_RESERVED') {
    return null;
  }

  if (viewerRole === 'BUYER') {
    if (!handshakeQr) {
      return (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-3 text-xs text-slate-600">
          <span>
            Mã xác nhận bàn giao sẽ mở trong vòng <strong>2 giờ</strong> trước giờ hẹn.
          </span>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={isRefreshing}
            onClick={() => void refreshBuyerQr(true)}
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${isRefreshing ? 'animate-spin' : ''}`}
            />
            Kiểm tra
          </Button>
        </div>
      );
    }

    const progressPct = Math.min(100, Math.max(0, Math.round((secondsLeft / 60) * 100)));

    return (
      <div className="space-y-3 rounded-xl border-2 border-red-200 bg-white p-4">
        {/* Cảnh báo đỏ chống Social Engineering bắt buộc đặt ngay phía trên QR */}
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-red-300 bg-red-600 px-3.5 py-3 text-xs font-extrabold leading-relaxed text-white"
        >
          <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-white" />
          <span>
            CHỈ ĐƯA QUÉT HOẶC ĐỌC MÃ 6 SỐ KHI ĐÃ CẦM &amp; KIỂM TRA ĐỒ — CẤM CHỤP MÀN HÌNH GỬI QUA CHAT
          </span>
        </div>

        <div className="flex flex-col items-center gap-3 sm:flex-row sm:items-center">
          <div className="flex h-40 w-40 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white p-2">
            <img
              src={toSvgDataUri(handshakeQr.qrSvg)}
              alt="Mã QR bàn giao động 60 giây"
              className="h-full w-full"
            />
          </div>

          <div className="min-w-0 flex-1 space-y-2.5 text-center sm:text-left">
            <div className="flex flex-wrap items-center justify-center gap-2 sm:justify-start">
              <span className="inline-flex items-center gap-1 text-xs font-bold text-slate-900">
                <QrCode className="h-4 w-4 text-[#047857]" />
                Mã QR bàn giao
              </span>
              <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-bold text-[#047857] tabular-nums">
                Còn {secondsLeft}s
              </span>
            </div>

            {/* Thanh đếm ngược 60s */}
            <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
              <div
                className="h-full rounded-full bg-[#047857] transition-all duration-1000"
                style={{ width: `${progressPct}%` }}
              />
            </div>

            <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
              <p className="text-[11px] font-medium text-slate-500">
                Hoặc đọc mã 6 số cho người bán:
              </p>
              <p className="font-mono text-xl font-extrabold tracking-widest text-slate-900 tabular-nums">
                {handshakeQr.fallbackCode6}
              </p>
            </div>

            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={isRefreshing}
              onClick={() => void refreshBuyerQr(true)}
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${isRefreshing ? 'animate-spin' : ''}`}
              />
              Làm mới mã ngay
            </Button>
          </div>
        </div>
      </div>
    );
  }

  // SELLER view: Khu vực xác nhận bàn giao duy nhất (mở trong khung T - 2h)
  if (!isSellerWithinWindow) {
    return (
      <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-3 text-xs text-slate-600">
        <span>
          Xác nhận bàn giao sẽ mở trong vòng <strong>2 giờ</strong> trước giờ hẹn.
        </span>
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => setNowMs(Date.now())}
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Kiểm tra
        </Button>
      </div>
    );
  }

  const handleSellerVerify = (e: React.FormEvent) => {
    e.preventDefault();
    startTransition(async () => {
      try {
        const res = await completeAppointmentWithHandshakeAction({
          appointmentId,
          handshakeInput: sellerInput.trim(),
        });
        if (!res.ok) {
          toast.error(res.message);
          return;
        }
        toast.success(
          'Xác thực bàn giao thành công! Đã hoàn tất pass đồ và cộng nhiệt độ uy tín.'
        );
        setSellerInput('');
        router.refresh();
      } catch {
        toast.error(
          'Mất kết nối tạm thời khi xác thực bàn giao. Vui lòng thử lại.'
        );
      }
    });
  };

  return (
    <form
      onSubmit={handleSellerVerify}
      className="space-y-2.5 rounded-xl border border-emerald-200 bg-[#ECFDF5]/60 p-4"
    >
      <div className="flex items-center gap-1.5 text-xs font-bold text-[#065F46]">
        <QrCode className="h-4 w-4 text-[#047857]" />
        Xác nhận bàn giao
      </div>

      {mustUsePin ? (
        <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50/90 p-2.5 text-xs text-amber-950">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
          <p className="leading-relaxed">
            {involvesMinor1617
              ? 'Lịch hẹn có thành viên 16–17 tuổi bắt buộc xác nhận mã bàn giao tại điểm hẹn công cộng an toàn.'
              : 'Tin trên 150.000đ hoặc có cọc CamCoin bắt buộc xác nhận mã QR hoặc mã 6 số từ người mua tại điểm hẹn.'}
          </p>
        </div>
      ) : null}

      <Label htmlFor="seller-handshake-input" className="text-xs text-slate-700">
        Nhập mã 6 số từ người mua:
      </Label>
      <div className="flex flex-col gap-2 sm:flex-row">
        <Input
          id="seller-handshake-input"
          value={sellerInput}
          onChange={(e) => setSellerInput(e.target.value)}
          placeholder="Nhập mã 6 số..."
          className="bg-white font-mono text-sm"
          maxLength={160}
        />
        <Button
          type="submit"
          disabled={isPending || sellerInput.trim().length < 6}
          className="shrink-0"
        >
          <CheckCircle2 className="h-4 w-4" />
          Xác nhận bàn giao
        </Button>
      </div>
    </form>
  );
}
