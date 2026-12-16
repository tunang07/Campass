'use client';

import React from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  KeyRound,
  MapPin,
} from 'lucide-react';
import { RevealPhonePanel } from '@/components/appointments/RevealPhonePanel';
import type { ChatActiveAppointmentDto } from '@/components/chat/chat-types';
import { formatVnDateTime } from '@/lib/datetime-vn';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';

export function ChatAppointmentBar({
  appointment,
  isPending,
  confirmingNoShowApptId,
  onToggleConfirmNoShow,
  onTransition,
  onSuggestReschedule,
}: {
  appointment: ChatActiveAppointmentDto;
  isPending: boolean;
  confirmingNoShowApptId: string | null;
  onToggleConfirmNoShow: (appointmentId: string | null) => void;
  onTransition: (
    appointmentId: string,
    transition: 'ACCEPT_RESERVE' | 'COMPLETE_PASSED' | 'FLAG_NO_SHOW'
  ) => void;
  onSuggestReschedule: () => void;
}): React.JSX.Element {
  const iConfirmedOneTap =
    appointment.viewerRole === 'BUYER'
      ? Boolean(appointment.buyerConfirmedAtIso)
      : Boolean(appointment.sellerConfirmedAtIso);

  const counterpartyConfirmedOneTap =
    appointment.viewerRole === 'BUYER'
      ? Boolean(appointment.sellerConfirmedAtIso)
      : Boolean(appointment.buyerConfirmedAtIso);

  const isPastMeetupTime =
    Date.now() >= new Date(appointment.meetupScheduledAtIso).getTime();

  return (
    <div
      className={cn(
        'shrink-0 border-b px-3.5 py-2.5 text-xs',
        appointment.status === 'CONFIRMED_RESERVED'
          ? 'border-emerald-200 bg-[#ECFDF5]/90'
          : 'border-amber-200 bg-amber-50/70'
      )}
    >
      <div className="flex flex-col justify-between gap-2.5 sm:flex-row sm:items-center">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge
              variant={
                appointment.status === 'CONFIRMED_RESERVED'
                  ? 'default'
                  : 'warning'
              }
            >
              {appointment.status === 'CONFIRMED_RESERVED'
                ? 'Đã chốt lịch hẹn'
                : 'Đề xuất lịch hẹn xem đồ'}
            </Badge>
            <Link
              href={`/appointments/${appointment.id}`}
              className="font-mono text-[11px] font-semibold text-slate-700 hover:underline"
            >
              #{appointment.appointmentCode}
            </Link>
          </div>
          <p className="flex items-center gap-1 font-medium text-slate-900">
            <MapPin className="h-3.5 w-3.5 shrink-0 text-[#047857]" />
            <span>
              {appointment.landmarkName} •{' '}
              {formatVnDateTime(appointment.meetupScheduledAtIso)}
            </span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {appointment.status === 'PENDING_ACCEPT' ? (
            appointment.viewerRole === 'SELLER' ? (
              <>
                <Button
                  type="button"
                  size="sm"
                  disabled={isPending}
                  onClick={() => onTransition(appointment.id, 'ACCEPT_RESERVE')}
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Chốt hẹn
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={onSuggestReschedule}
                >
                  Đổi giờ khác
                </Button>
              </>
            ) : (
              <Button asChild variant="outline" size="sm">
                <Link href={`/appointments/${appointment.id}`}>
                  Xem chi tiết lịch hẹn
                </Link>
              </Button>
            )
          ) : (
            <>
              <RevealPhonePanel
                appointmentId={appointment.id}
                status={appointment.status}
                hasCounterpartyPhone={appointment.hasCounterpartyPhone}
                compact
              />

              {appointment.requiresPinForCompletion ? (
                <Button
                  asChild
                  size="sm"
                  variant="outline"
                  className="bg-white"
                >
                  <Link href={`/appointments/${appointment.id}`}>
                    <KeyRound className="h-3.5 w-3.5 text-amber-700" />
                    Xác nhận bàn giao
                  </Link>
                </Button>
              ) : iConfirmedOneTap && !counterpartyConfirmedOneTap ? (
                <span className="inline-flex items-center gap-1 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[11px] font-semibold text-amber-900">
                  <Clock className="h-3.5 w-3.5" />
                  Chờ đối phương xác nhận
                </span>
              ) : (
                <Button
                  type="button"
                  size="sm"
                  variant="subtle"
                  disabled={isPending}
                  onClick={() =>
                    onTransition(appointment.id, 'COMPLETE_PASSED')
                  }
                  className="border border-emerald-300 bg-white font-semibold"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  {counterpartyConfirmedOneTap
                    ? 'Xác nhận chéo để hoàn tất'
                    : 'Xác nhận đã pass (2 phía)'}
                </Button>
              )}

              {isPastMeetupTime ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={isPending}
                  onClick={() =>
                    onToggleConfirmNoShow(
                      confirmingNoShowApptId === appointment.id
                        ? null
                        : appointment.id
                    )
                  }
                  className="border-red-200 bg-white text-red-700 hover:bg-red-50"
                >
                  <AlertTriangle className="h-3.5 w-3.5 text-red-600" />
                  Báo đối phương không đến (Bùng hẹn)
                </Button>
              ) : null}
            </>
          )}
        </div>
      </div>

      {/* Xác nhận 2 lớp chống bấm nhầm nút báo bùng hẹn (Prompt 04) */}
      {appointment.status === 'CONFIRMED_RESERVED' &&
      confirmingNoShowApptId === appointment.id ? (
        <div className="mt-2.5 flex flex-col justify-between gap-2 rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-[11px] text-red-950 sm:flex-row sm:items-center">
          <span>
            <strong>Xác nhận báo bùng hẹn?</strong> Đối phương sẽ bị trừ{' '}
            <strong>-2.5°C</strong> uy tín và tịch thu cọc CamCoin (nếu có); tin đăng được mở khóa
            lại.
          </span>
          <div className="flex shrink-0 items-center gap-1.5">
            <Button
              type="button"
              size="sm"
              variant="destructive"
              disabled={isPending}
              onClick={() => onTransition(appointment.id, 'FLAG_NO_SHOW')}
            >
              Xác nhận bùng hẹn
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="bg-white"
              disabled={isPending}
              onClick={() => onToggleConfirmNoShow(null)}
            >
              Hủy
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
