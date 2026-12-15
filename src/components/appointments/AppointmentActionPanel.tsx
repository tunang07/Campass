'use client';

import React, { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import {
  CheckCircle2,
  Clock,
  Handshake,
  KeyRound,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import {
  transitionAppointmentAction,
  type BuyerHandshakeQrDto,
} from '@/actions/appointment.actions';
import { HandshakeQrPanel } from '@/components/appointments/HandshakeQrPanel';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input, Label } from '@/components/ui/input';

export function AppointmentActionPanel({
  appointmentId,
  status,
  viewerRole,
  scheduledAtIso,
  stakedCamcoinEach,
  buyerHandoverPinToReadInPerson,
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
  buyerHandoverPinToReadInPerson: string | null;
  buyerHandshakeQr?: BuyerHandshakeQrDto | null;
  camcoinFeatureAvailable?: boolean;
  requiresPinForCompletion?: boolean;
  involvesMinor1617?: boolean;
  buyerConfirmedAtIso?: string | null;
  sellerConfirmedAtIso?: string | null;
}): React.JSX.Element {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [pinInput, setPinInput] = useState('');
  const [showOptionalPin, setShowOptionalPin] = useState(false);
  const [buyerConfirmed, setBuyerConfirmed] = useState<string | null>(
    buyerConfirmedAtIso
  );
  const [sellerConfirmed, setSellerConfirmed] = useState<string | null>(
    sellerConfirmedAtIso
  );

  const runTransition = (
    transition:
      | 'ACCEPT_RESERVE'
      | 'CANCEL_EARLY'
      | 'COMPLETE_PASSED'
      | 'MET_NO_DEAL',
    overridePin?: string
  ) => {
    startTransition(async () => {
      const res = await transitionAppointmentAction({
        appointmentId,
        transition,
        handoverPinInput: overridePin ?? (pinInput.trim() || undefined),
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
      } else {
        toast.success('Đã cập nhật trạng thái lịch hẹn.');
      }
      router.refresh();
    });
  };

  const canCancelEarly =
    status === 'PENDING_ACCEPT' ||
    (status === 'CONFIRMED_RESERVED' &&
      new Date(scheduledAtIso).getTime() - Date.now() >= 3 * 3600 * 1000);

  const mustUsePin = requiresPinForCompletion || stakedCamcoinEach > 0;
  const iAlreadyConfirmed =
    viewerRole === 'BUYER' ? Boolean(buyerConfirmed) : Boolean(sellerConfirmed);
  const counterpartyConfirmed =
    viewerRole === 'BUYER' ? Boolean(sellerConfirmed) : Boolean(buyerConfirmed);

  return (
    <div className="space-y-4">
      {/* QR Handshake động 60 giây (Buyer hiện QR + cảnh báo đỏ; Seller quét/nhập mã 60s) */}
      <HandshakeQrPanel
        appointmentId={appointmentId}
        viewerRole={viewerRole}
        status={status}
        initialHandshakeQr={buyerHandshakeQr}
      />

      {/* Mã PIN 6 số cho NGƯỜI MUA đọc trực tiếp tại điểm hẹn */}
      {status === 'CONFIRMED_RESERVED' &&
      viewerRole === 'BUYER' &&
      buyerHandoverPinToReadInPerson ? (
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-950">
          <p className="flex items-center gap-1.5 font-bold">
            <KeyRound className="h-4 w-4 text-amber-700" />
            {mustUsePin
              ? 'Mã PIN bàn giao 6 số (Bắt buộc đọc khi nhận đồ):'
              : 'Mã PIN bàn giao 6 số (Tùy chọn để chốt tức thì tại chỗ):'}
          </p>
          <p className="mt-2 font-mono text-2xl font-extrabold tracking-widest text-amber-900 tabular-nums">
            {buyerHandoverPinToReadInPerson}
          </p>
          <p className="mt-1.5 text-[11px] leading-relaxed text-amber-900/80">
            Tuyệt đối không nhắn mã này qua phòng chat. Chỉ đọc cho người bán sau khi đã kiểm tra
            món đồ trực tiếp.
          </p>
        </div>
      ) : null}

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

      {/* Bước 3: Phân tầng xác nhận hoàn tất */}
      {status === 'CONFIRMED_RESERVED' ? (
        <div className="space-y-3 rounded-xl border border-zinc-200 bg-[#F8F9FA] p-4">
          {mustUsePin ? (
            <>
              <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50/80 p-3 text-xs text-amber-950">
                <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                <p className="leading-relaxed">
                  {involvesMinor1617
                    ? 'Lịch hẹn có thành viên 16–17 tuổi bắt buộc hoàn tất bằng Mã PIN 6 số tại điểm hẹn công cộng an toàn.'
                    : 'Tin trên 150.000đ hoặc có cọc CamCoin bắt buộc người bán nhập Mã PIN 6 số từ người mua tại điểm hẹn.'}
                </p>
              </div>

              {viewerRole === 'SELLER' ? (
                <div className="space-y-2.5">
                  <div className="space-y-1.5">
                    <Label htmlFor="pin-confirm" className="text-xs">
                      Nhập Mã PIN 6 số từ người mua tại điểm hẹn:
                    </Label>
                    <Input
                      id="pin-confirm"
                      inputMode="numeric"
                      maxLength={6}
                      value={pinInput}
                      onChange={(e) =>
                        setPinInput(e.target.value.replace(/\D/g, '').slice(0, 6))
                      }
                      placeholder="Nhập 6 chữ số..."
                      className="font-mono tracking-widest"
                    />
                  </div>
                  <Button
                    type="button"
                    size="lg"
                    className="w-full"
                    disabled={isPending || pinInput.trim().length !== 6}
                    onClick={() => runTransition('COMPLETE_PASSED')}
                  >
                    <CheckCircle2 className="h-5 w-5" />
                    Xác nhận hoàn tất bằng Mã PIN
                  </Button>
                </div>
              ) : (
                <p className="text-xs text-zinc-600">
                  Sau khi kiểm tra đồ trực tiếp tại điểm hẹn, hãy đọc <strong>Mã PIN 6 số</strong>{' '}
                  ở trên cho người bán nhập để hoàn tất.
                </p>
              )}
            </>
          ) : (
            <>
              {/* Tin <= 150.000đ & cả 2 bên >= 18 tuổi: Xác nhận chéo 2 phía */}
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
                  Cả hai bên cùng bấm xác nhận để hoàn tất và cộng điểm uy tín (chống tự bấm hoàn
                  tất 1 phía).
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

              {viewerRole === 'SELLER' ? (
                <div className="space-y-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setShowOptionalPin((prev) => !prev)}
                    className="text-[11px] font-semibold text-[#047857] hover:underline cursor-pointer"
                  >
                    {showOptionalPin
                      ? 'Ẩn ô nhập Mã PIN tức thì'
                      : 'Muốn chốt tức thì tại chỗ? Nhập Mã PIN 6 số của người mua →'}
                  </button>
                  {showOptionalPin ? (
                    <div className="flex gap-2">
                      <Input
                        inputMode="numeric"
                        maxLength={6}
                        value={pinInput}
                        onChange={(e) =>
                          setPinInput(
                            e.target.value.replace(/\D/g, '').slice(0, 6)
                          )
                        }
                        placeholder="Mã PIN 6 số..."
                        className="font-mono tracking-widest"
                      />
                      <Button
                        type="button"
                        size="sm"
                        disabled={isPending || pinInput.trim().length !== 6}
                        onClick={() => runTransition('COMPLETE_PASSED')}
                      >
                        Chốt PIN
                      </Button>
                    </div>
                  ) : null}
                </div>
              ) : null}
            </>
          )}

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
          Hủy lịch hẹn sớm (Trước giờ hẹn &gt;= 3 tiếng)
        </Button>
      ) : null}
    </div>
  );
}
