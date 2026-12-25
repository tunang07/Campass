'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { toast } from 'sonner';
import {
  Building2,
  Clock,
  Lock,
  QrCode,
  RefreshCw,
  ShieldAlert,
} from 'lucide-react';
import {
  getBuyerMeetupVietQrAction,
  type MeetupVietQrDto,
} from '@/actions/appointment.actions';
import { formatReferencePriceVnd } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';

function toSvgDataUri(svgString: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgString)}`;
}

function computeRemainingSeconds(targetIso: string): number {
  const diffMs = new Date(targetIso).getTime() - Date.now();
  return Math.max(0, Math.ceil(diffMs / 1000));
}

function formatCountdownHms(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const seconds = safe % 60;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

export function MeetupVietQrPanel({
  appointmentId,
  viewerRole,
  status,
  agreedReferencePriceVnd,
  isGiveaway,
  initialVietQr,
}: {
  appointmentId: string;
  viewerRole: 'BUYER' | 'SELLER';
  status: string;
  agreedReferencePriceVnd: number;
  isGiveaway: boolean;
  initialVietQr: MeetupVietQrDto | null;
}): React.JSX.Element | null {
  const [vietQr, setVietQr] = useState<MeetupVietQrDto | null>(initialVietQr);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const refreshInFlightRef = useRef(false);
  const autoRefreshedIsoRef = useRef<string | null>(null);

  const lockedUntilIso =
    vietQr &&
    !vietQr.available &&
    vietQr.reason === 'UNLOCKS_2H_BEFORE_MEETUP' &&
    vietQr.unlocksAtIso
      ? vietQr.unlocksAtIso
      : null;

  const [secondsToUnlock, setSecondsToUnlock] = useState<number>(() =>
    lockedUntilIso ? computeRemainingSeconds(lockedUntilIso) : 0
  );

  const refreshVietQr = useCallback(
    async (manual = false) => {
      if (refreshInFlightRef.current) return;
      refreshInFlightRef.current = true;
      setIsRefreshing(true);
      try {
        const res = await getBuyerMeetupVietQrAction({ appointmentId });
        if (res.ok) {
          setVietQr(res.data);
          if (
            !res.data.available &&
            res.data.reason === 'UNLOCKS_2H_BEFORE_MEETUP' &&
            res.data.unlocksAtIso
          ) {
            setSecondsToUnlock(computeRemainingSeconds(res.data.unlocksAtIso));
          } else {
            autoRefreshedIsoRef.current = null;
            setSecondsToUnlock(0);
          }
        } else if (manual) {
          toast.error(res.message);
        }
      } catch {
        if (manual) {
          toast.error('Mất kết nối tạm thời khi tải mã VietQR.');
        }
      } finally {
        refreshInFlightRef.current = false;
        setIsRefreshing(false);
      }
    },
    [appointmentId]
  );

  useEffect(() => {
    if (!lockedUntilIso) {
      return;
    }

    const timer = window.setInterval(() => {
      const next = computeRemainingSeconds(lockedUntilIso);
      setSecondsToUnlock(next);
      if (
        next <= 0 &&
        !refreshInFlightRef.current &&
        autoRefreshedIsoRef.current !== lockedUntilIso
      ) {
        autoRefreshedIsoRef.current = lockedUntilIso;
        void refreshVietQr(false);
      }
    }, 1000);

    return () => window.clearInterval(timer);
  }, [lockedUntilIso, refreshVietQr]);

  if (
    status !== 'CONFIRMED_RESERVED' ||
    isGiveaway ||
    agreedReferencePriceVnd <= 0 ||
    !vietQr
  ) {
    return null;
  }

  return (
    <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
          <QrCode className="h-4 w-4 text-[#047857]" />
          Chuyển khoản VietQR
        </h3>
        <Badge variant="default">Chuyển trực tiếp</Badge>
      </div>

      {!vietQr.available ? (
        vietQr.reason === 'UNLOCKS_2H_BEFORE_MEETUP' ? (
          <div className="space-y-3 rounded-xl border border-amber-200 bg-amber-50/80 p-3.5 text-xs text-amber-950">
            <div className="flex items-start gap-2.5">
              <Lock className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
              <div className="space-y-1">
                <p className="font-bold">
                  Mã VietQR mở trước giờ hẹn 2 tiếng
                </p>
                <p className="leading-relaxed text-amber-900/90">
                  Chỉ chuyển khoản sau khi gặp mặt và kiểm tra trực tiếp món đồ.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-white px-3 py-2">
              <div className="flex items-center gap-2">
                <Clock className="h-4 w-4 text-amber-700" />
                <span className="text-[11px] text-slate-600">Mở khóa sau:</span>
                <span className="font-mono text-sm font-extrabold text-slate-900 tabular-nums">
                  {formatCountdownHms(secondsToUnlock)}
                </span>
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={isRefreshing}
                onClick={() => void refreshVietQr(true)}
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${isRefreshing ? 'animate-spin' : ''}`}
                />
                Kiểm tra
              </Button>
            </div>
          </div>
        ) : vietQr.reason === 'SELLER_BANK_NOT_CONFIGURED' ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-3 text-xs text-slate-600">
            <span>
              {viewerRole === 'SELLER'
                ? 'Bạn chưa cấu hình tài khoản ngân hàng VietQR nhận tiền trực tiếp tại điểm hẹn.'
                : 'Người bán chưa cấu hình tài khoản VietQR — hai bên có thể thanh toán tiền mặt hoặc chuyển khoản trực tiếp khi gặp mặt.'}
            </span>
            {viewerRole === 'SELLER' ? (
              <Button asChild size="sm" variant="outline" className="bg-white">
                <Link href="/dashboard/profile">Cài đặt VietQR</Link>
              </Button>
            ) : null}
          </div>
        ) : null
      ) : (
        <div className="space-y-3">
          {/* Cảnh báo đỏ cố định bắt buộc ngay phía trên mã VietQR */}
          <div
            role="alert"
            className="flex items-start gap-2.5 rounded-xl border border-red-300 bg-red-600 px-3.5 py-3 text-xs font-extrabold leading-relaxed text-white"
          >
            <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-white" />
            <span>
              CHỈ QUÉT CHUYỂN KHOẢN KHI ĐÃ GẶP MẶT &amp; KIỂM TRA ĐỒ TẬN TAY — KHÔNG CHUYỂN CỌC TRƯỚC
            </span>
          </div>

          {viewerRole === 'SELLER' ? (
            <p className="rounded-lg border border-emerald-200 bg-[#ECFDF5] px-3 py-2 text-[11px] font-medium text-[#065F46]">
              Bản xem trước mã VietQR của bạn. Tiền sẽ chuyển thẳng vào tài khoản ngân hàng của bạn
              khi Người mua quét mã tại điểm hẹn.
            </p>
          ) : null}

          <div className="flex flex-col items-center gap-4 sm:flex-row sm:items-start">
            <div className="flex h-44 w-44 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white p-2 shadow-xs">
              <img
                src={toSvgDataUri(vietQr.qrSvg)}
                alt="Mã VietQR chuyển khoản"
                className="h-full w-full"
              />
            </div>

            <div className="w-full min-w-0 flex-1 space-y-2 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 text-xs">
              <div className="flex items-center justify-between gap-2 border-b border-slate-200 pb-2">
                <span className="text-slate-500">Ngân hàng</span>
                <span className="inline-flex items-center gap-1 font-bold text-slate-900">
                  <Building2 className="h-3.5 w-3.5 text-[#047857]" />
                  {vietQr.bankShortName}
                </span>
              </div>
              {vietQr.accountHolderName ? (
                <div className="flex items-center justify-between gap-2 border-b border-slate-200 pb-2">
                  <span className="text-slate-500">Chủ tài khoản</span>
                  <span className="font-bold text-slate-900">
                    {vietQr.accountHolderName}
                  </span>
                </div>
              ) : null}
              <div className="flex items-center justify-between gap-2 border-b border-slate-200 pb-2">
                <span className="text-slate-500">Số tài khoản</span>
                <span className="font-mono font-bold text-slate-900">
                  {vietQr.maskedAccountNumber}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 border-b border-slate-200 pb-2">
                <span className="text-slate-500">Số tiền</span>
                <span className="font-bold text-[#047857] tabular-nums">
                  {formatReferencePriceVnd(vietQr.amountVnd)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-500">Nội dung CK</span>
                <span className="font-mono font-bold text-slate-900">
                  {vietQr.transferMemo}
                </span>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
