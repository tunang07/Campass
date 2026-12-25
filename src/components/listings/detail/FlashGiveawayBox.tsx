'use client';

import React from 'react';
import Link from 'next/link';
import {
  CalendarCheck,
  Clock,
  Gift,
  GraduationCap,
  Loader2,
} from 'lucide-react';
import type { EarlyAccessEvaluation } from '@/lib/early-access-guard';
import { Button } from '@/components/ui/button';

export function formatCountdownMmSs(remainingMs: number): string {
  const totalSec = Math.max(0, Math.ceil(remainingMs / 1000));
  const hours = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  if (hours > 0) {
    return `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function EarlyAccessWindowBanner({
  earlyAccess,
  isLoggedIn,
}: {
  earlyAccess: EarlyAccessEvaluation;
  isLoggedIn: boolean;
}): React.JSX.Element {
  return (
    <div
      className={`flex items-start gap-2 rounded-lg border px-3 py-2.5 text-xs ${
        earlyAccess.allowed
          ? 'border-emerald-200 bg-[#ECFDF5] text-[#065F46]'
          : 'border-amber-200 bg-amber-50 text-amber-950'
      }`}
    >
      <Clock className="mt-0.5 h-4 w-4 shrink-0" />
      <div className="space-y-1">
        <p className="font-semibold">
          {earlyAccess.allowed
            ? `Ưu tiên .edu.vn — Có thể nhận ngay`
            : `Mở tự do lúc ${earlyAccess.unlockTimeVi} (ưu tiên .edu.vn)`}
        </p>
        {!earlyAccess.allowed && earlyAccess.reason ? (
          <p className="text-[11px] leading-relaxed">
            {earlyAccess.reason}{' '}
            {isLoggedIn ? (
              <Link
                href="/dashboard/verification"
                className="font-semibold text-[#047857] underline"
              >
                Xác thực .edu.vn
              </Link>
            ) : null}
          </p>
        ) : null}
      </div>
    </div>
  );
}

export function FlashGiveawayHoldBox({
  holdRemainingMs,
  onOpenMeetup,
}: {
  holdRemainingMs: number;
  onOpenMeetup: () => void;
}): React.JSX.Element {
  return (
    <div className="space-y-3 rounded-xl border border-emerald-200 bg-emerald-50/70 p-4">
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-900">
          <Gift className="h-4 w-4 text-emerald-700" />
          Bạn đang giữ suất 0đ này
        </span>
        <span className="rounded-md bg-emerald-700 px-2 py-0.5 text-xs font-bold text-white tabular-nums">
          Còn {formatCountdownMmSs(holdRemainingMs)}
        </span>
      </div>
      <p className="text-xs leading-relaxed text-emerald-900/90">
        Chọn điểm hẹn trong 15 phút để chốt lịch nhận đồ.
      </p>
      <Button type="button" size="lg" className="w-full" onClick={onOpenMeetup}>
        <CalendarCheck className="h-4 w-4" />
        Chọn điểm hẹn ngay
      </Button>
    </div>
  );
}

export function FlashGiveawayClaimBox({
  flashDropStartsAtIso,
  isWaitingForFlashOpen,
  flashWaitRemainingMs,
  isClaimingGiveaway,
  earlyAccessLocked = false,
  earlyAccessUnlockTimeVi,
  onClaim,
}: {
  flashDropStartsAtIso?: string | null;
  isWaitingForFlashOpen: boolean;
  flashWaitRemainingMs: number;
  isClaimingGiveaway: boolean;
  earlyAccessLocked?: boolean;
  earlyAccessUnlockTimeVi?: string;
  onClaim: () => void;
}): React.JSX.Element {
  return (
    <div className="space-y-2.5">
      {flashDropStartsAtIso ? (
        <div className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50/60 px-3 py-2 text-xs text-emerald-950">
          <GraduationCap className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
          <div className="space-y-0.5">
            <p className="font-semibold">
              Mở tặng theo khung giờ
            </p>
            <p className="text-[11px] text-emerald-800 tabular-nums">
              {isWaitingForFlashOpen
                ? `Mở nhận sau ${formatCountdownMmSs(flashWaitRemainingMs)}`
                : 'Đang mở nhận'}
            </p>
          </div>
        </div>
      ) : null}

      <Button
        type="button"
        size="lg"
        className="w-full"
        disabled={isClaimingGiveaway || isWaitingForFlashOpen || earlyAccessLocked}
        onClick={onClaim}
      >
        {isClaimingGiveaway ? (
          <Loader2 className="h-4 w-4 animate-spin" />
        ) : earlyAccessLocked ? (
          <Clock className="h-4 w-4" />
        ) : (
          <Gift className="h-4 w-4" />
        )}
        {earlyAccessLocked
          ? `Mở nhận lúc ${earlyAccessUnlockTimeVi ?? 'ít phút nữa'}`
          : isWaitingForFlashOpen
            ? `Mở nhận sau ${formatCountdownMmSs(flashWaitRemainingMs)}`
            : 'Nhận món này (0đ)'}
      </Button>
    </div>
  );
}
