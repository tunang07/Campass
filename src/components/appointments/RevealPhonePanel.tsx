'use client';

import React, { useState, useTransition } from 'react';
import { toast } from 'sonner';
import {
  ExternalLink,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  PhoneCall,
  ShieldCheck,
} from 'lucide-react';
import { revealAppointmentPhoneAction } from '@/actions/appointment.actions';
import { Button } from '@/components/ui/button';

export function RevealPhonePanel({
  appointmentId,
  status,
  hasCounterpartyPhone,
  compact = false,
}: {
  appointmentId: string;
  status: string;
  hasCounterpartyPhone: boolean;
  compact?: boolean;
}): React.JSX.Element {
  const [isPending, startTransition] = useTransition();
  const [revealed, setRevealed] = useState<{
    phone: string;
    counterpartyName: string;
    revealedAtIso: string;
    revealCount: number;
  } | null>(null);
  const [isVisible, setIsVisible] = useState(true);

  const handleReveal = () => {
    startTransition(async () => {
      const res = await revealAppointmentPhoneAction(appointmentId);
      if (!res.ok) {
        toast.error(res.message);
        return;
      }
      setRevealed({
        phone: res.data.phone,
        counterpartyName: res.data.counterpartyName,
        revealedAtIso: res.data.revealedAtIso,
        revealCount: res.data.revealCount,
      });
      setIsVisible(true);
      toast.success('Đã mở xem SĐT liên hệ bảo mật (có ghi nhận audit log).');
    });
  };

  if (status !== 'CONFIRMED_RESERVED') {
    if (compact) {
      return (
        <span className="inline-flex items-center gap-1 rounded-lg bg-zinc-100 px-2.5 py-1.5 text-[11px] font-medium text-zinc-600">
          <Lock className="h-3 w-3 shrink-0" />
          SĐT mở khi chốt hẹn
        </span>
      );
    }

    return (
      <div className="flex items-center gap-2 rounded-xl border border-zinc-200 bg-zinc-50 p-3.5 text-xs text-zinc-600">
        <Lock className="h-4 w-4 shrink-0 text-zinc-500" />
        <span>
          Số điện thoại được ẩn bảo mật và chỉ mở xem sau khi hai bên đã chốt lịch hẹn.
        </span>
      </div>
    );
  }

  if (!hasCounterpartyPhone) {
    if (compact) {
      return (
        <span className="inline-flex items-center gap-1 rounded-lg bg-zinc-100 px-2.5 py-1.5 text-[11px] text-zinc-600">
          Đối phương chưa thêm SĐT — liên hệ qua Chat
        </span>
      );
    }
    return (
      <div className="rounded-xl border border-zinc-200 bg-zinc-50 p-3.5 text-xs text-zinc-600">
        Đối phương chưa cập nhật số điện thoại liên hệ — vui lòng trao đổi trực tiếp qua phòng
        chat.
      </div>
    );
  }

  if (!revealed) {
    if (compact) {
      return (
        <Button
          type="button"
          size="sm"
          variant="default"
          disabled={isPending}
          onClick={handleReveal}
        >
          {isPending ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Eye className="h-3.5 w-3.5" />
          )}
          Xem SĐT liên hệ
        </Button>
      );
    }

    return (
      <div className="space-y-3 rounded-xl border border-emerald-200 bg-[#ECFDF5]/70 p-4 text-xs text-[#065F46]">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-[#047857]" />
            <div>
              <p className="font-bold text-zinc-900">
                Số điện thoại liên hệ đã sẵn sàng
              </p>
              <p className="mt-0.5 leading-relaxed text-zinc-600">
                Để bảo vệ quyền riêng tư, số điện thoại không hiển thị sẵn trên trang hay phòng
                chat. Bấm nút bên dưới khi bạn cần liên hệ trực tiếp.
              </p>
            </div>
          </div>
        </div>
        <Button
          type="button"
          size="sm"
          disabled={isPending}
          onClick={handleReveal}
        >
          {isPending ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Eye className="h-4 w-4" />
          )}
          Xem SĐT liên hệ
        </Button>
      </div>
    );
  }

  if (compact) {
    return (
      <div className="flex flex-wrap items-center gap-1.5">
        {isVisible ? (
          <>
            <Button asChild size="sm" variant="default">
              <a href={`tel:${revealed.phone}`}>
                <PhoneCall className="h-3.5 w-3.5" />
                {revealed.phone}
              </a>
            </Button>
            <Button asChild size="sm" variant="outline" className="bg-white">
              <a
                href={`https://zalo.me/${revealed.phone}`}
                target="_blank"
                rel="noopener noreferrer"
              >
                <ExternalLink className="h-3.5 w-3.5 text-sky-600" />
                Zalo
              </a>
            </Button>
          </>
        ) : null}
        <Button
          type="button"
          size="sm"
          variant="ghost"
          onClick={() => setIsVisible((v) => !v)}
        >
          {isVisible ? (
            <>
              <EyeOff className="h-3.5 w-3.5" />
              Ẩn
            </>
          ) : (
            <>
              <Eye className="h-3.5 w-3.5" />
              Hiện lại
            </>
          )}
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-3 rounded-xl border border-emerald-300 bg-[#ECFDF5] p-4 text-xs text-[#065F46]">
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <PhoneCall className="h-5 w-5 shrink-0 text-[#047857]" />
          <div>
            <p className="font-bold text-zinc-900">
              SĐT liên hệ của {revealed.counterpartyName}
            </p>
            <p className="mt-0.5 font-mono text-base font-extrabold text-[#047857] tabular-nums">
              {isVisible ? revealed.phone : '••••••••••'}
            </p>
          </div>
        </div>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          onClick={() => setIsVisible((v) => !v)}
        >
          {isVisible ? (
            <>
              <EyeOff className="h-3.5 w-3.5" />
              Ẩn SĐT
            </>
          ) : (
            <>
              <Eye className="h-3.5 w-3.5" />
              Hiện SĐT
            </>
          )}
        </Button>
      </div>

      {isVisible ? (
        <div className="flex flex-wrap gap-2">
          <Button asChild size="sm" variant="default">
            <a href={`tel:${revealed.phone}`}>
              <PhoneCall className="h-3.5 w-3.5" />
              Gọi điện ngay
            </a>
          </Button>
          <Button asChild size="sm" variant="outline" className="bg-white">
            <a
              href={`https://zalo.me/${revealed.phone}`}
              target="_blank"
              rel="noopener noreferrer"
            >
              <ExternalLink className="h-3.5 w-3.5 text-sky-600" />
              Nhắn qua Zalo
            </a>
          </Button>
        </div>
      ) : null}

      <p className="text-[11px] text-emerald-800/80">
        Đã mở xem bảo mật (lượt xem #{revealed.revealCount}).
      </p>
    </div>
  );
}
