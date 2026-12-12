'use client';

import React, { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import {
  CheckCircle2,
  Handshake,
  KeyRound,
  XCircle,
} from 'lucide-react';
import { transitionAppointmentAction } from '@/actions/appointment.actions';
import { Button } from '@/components/ui/button';
import { Input, Label } from '@/components/ui/input';

export function AppointmentActionPanel({
  appointmentId,
  status,
  viewerRole,
  scheduledAtIso,
  stakedCamcoinEach,
  buyerHandoverPinToReadInPerson,
  camcoinFeatureAvailable = false,
}: {
  appointmentId: string;
  status: string;
  viewerRole: 'BUYER' | 'SELLER';
  scheduledAtIso: string;
  stakedCamcoinEach: number;
  buyerHandoverPinToReadInPerson: string | null;
  camcoinFeatureAvailable?: boolean;
}): React.JSX.Element {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [pinInput, setPinInput] = useState('');

  const runTransition = (
    transition:
      | 'ACCEPT_RESERVE'
      | 'CANCEL_EARLY'
      | 'COMPLETE_PASSED'
      | 'MET_NO_DEAL'
  ) => {
    startTransition(async () => {
      const res = await transitionAppointmentAction({
        appointmentId,
        transition,
        handoverPinInput: pinInput || undefined,
      });

      if (!res.ok) {
        toast.error(res.message);
        return;
      }

      toast.success(
        transition === 'ACCEPT_RESERVE'
          ? 'Đã chốt lịch hẹn & mở khóa SĐT liên hệ!'
          : transition === 'COMPLETE_PASSED'
            ? 'Tuyệt vời! Đã xác nhận pass xong thành công.'
            : 'Đã cập nhật trạng thái lịch hẹn.'
      );
      router.refresh();
    });
  };

  const canCancelEarly =
    status === 'PENDING_ACCEPT' ||
    (status === 'CONFIRMED_RESERVED' &&
      new Date(scheduledAtIso).getTime() - Date.now() >= 3 * 3600 * 1000);

  // Zero-Friction MVP: chỉ hiển thị PIN nếu lịch hẹn cũ thực sự đang có stake > 0
  const hasActiveStake = camcoinFeatureAvailable && stakedCamcoinEach > 0;

  return (
    <div className="space-y-4">
      {hasActiveStake &&
      status === 'CONFIRMED_RESERVED' &&
      viewerRole === 'BUYER' &&
      buyerHandoverPinToReadInPerson ? (
        <div className="rounded-2xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-950">
          <p className="flex items-center gap-1.5 font-bold">
            <KeyRound className="h-4 w-4 text-amber-700" />
            Mã PIN bàn giao 6 số:
          </p>
          <p className="mt-2 font-mono text-2xl font-extrabold tracking-widest text-amber-900 tabular-nums">
            {buyerHandoverPinToReadInPerson}
          </p>
        </div>
      ) : null}

      {/* Bước 2: Người đăng chấp nhận lịch hẹn -> Mở khóa SĐT */}
      {status === 'PENDING_ACCEPT' && viewerRole === 'SELLER' ? (
        <div className="space-y-3 rounded-2xl border border-emerald-200 bg-[#ECFDF5]/70 p-4">
          <p className="text-xs leading-relaxed text-[#065F46]">
            Khi bạn chấp nhận lịch hẹn, món đồ sẽ tự động tạm giữ chỗ và mở khóa SĐT liên hệ cho
            cả hai bên.
          </p>
          <Button
            type="button"
            size="lg"
            className="w-full"
            disabled={isPending}
            onClick={() => runTransition('ACCEPT_RESERVE')}
          >
            <CheckCircle2 className="h-4 w-4" />
            Chấp nhận Lịch hẹn &amp; Mở khóa Số điện thoại
          </Button>
        </div>
      ) : null}

      {/* Bước 3: Xác nhận 1 chạm Đã pass xong */}
      {status === 'CONFIRMED_RESERVED' ? (
        <div className="space-y-3 rounded-2xl border border-slate-200/80 bg-[#F6F8FA] p-4">
          {hasActiveStake && viewerRole === 'SELLER' ? (
            <div className="space-y-1.5">
              <Label htmlFor="pin-confirm" className="text-xs">
                Nhập Mã PIN 6 số từ người hẹn xem:
              </Label>
              <Input
                id="pin-confirm"
                maxLength={6}
                value={pinInput}
                onChange={(e) => setPinInput(e.target.value)}
                placeholder="Nhập 6 chữ số..."
              />
            </div>
          ) : null}

          <Button
            type="button"
            size="lg"
            className="w-full"
            disabled={
              isPending ||
              (hasActiveStake &&
                viewerRole === 'SELLER' &&
                pinInput.trim().length !== 6)
            }
            onClick={() => runTransition('COMPLETE_PASSED')}
          >
            <CheckCircle2 className="h-5 w-5" />
            Xác nhận Đã Pass Xong (1 chạm)
          </Button>

          <Button
            type="button"
            variant="outline"
            size="sm"
            className="w-full"
            disabled={isPending}
            onClick={() => runTransition('MET_NO_DEAL')}
          >
            <Handshake className="h-4 w-4 text-sky-600" />
            Đã gặp kiểm tra nhưng chưa chốt (Mở lại tin miễn phí)
          </Button>
        </div>
      ) : null}

      {canCancelEarly ? (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={isPending}
          onClick={() => runTransition('CANCEL_EARLY')}
          className="w-full text-slate-600 hover:text-[#DC2626]"
        >
          <XCircle className="h-4 w-4" />
          Hủy lịch hẹn sớm (Trước giờ hẹn &gt;= 3 tiếng)
        </Button>
      ) : null}
    </div>
  );
}
