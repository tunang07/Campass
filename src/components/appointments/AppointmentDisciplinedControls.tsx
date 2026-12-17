'use client';

import React, { useState } from 'react';
import {
  AlertTriangle,
  CalendarClock,
  Handshake,
  MapPinCheck,
} from 'lucide-react';
import { Button } from '@/components/ui/button';

export type AppointmentDisciplinedTransition =
  | 'CHECK_IN_AT_SPOT'
  | 'PROPOSE_RESCHEDULE'
  | 'ACCEPT_RESCHEDULE'
  | 'DECLINE_RESCHEDULE'
  | 'MET_NO_DEAL'
  | 'FLAG_NO_SHOW';

export function AppointmentDisciplinedControls({
  isPending,
  canCheckIn,
  viewerCheckedInIso,
  counterpartyCheckedInIso,
  isWithinNoShowGrace,
  proposedRescheduleAtIso,
  rescheduleProposedByViewer,
  rescheduleCount,
  timeRemainingMs,
  canFlagNoShow,
  stakedCamcoinEach,
  onRunTransition,
}: {
  isPending: boolean;
  canCheckIn: boolean;
  viewerCheckedInIso: string | null;
  counterpartyCheckedInIso: string | null;
  isWithinNoShowGrace: boolean;
  proposedRescheduleAtIso: string | null;
  rescheduleProposedByViewer: boolean;
  rescheduleCount: number;
  timeRemainingMs: number;
  canFlagNoShow: boolean;
  stakedCamcoinEach: number;
  onRunTransition: (
    transition: AppointmentDisciplinedTransition,
    overridePin?: string,
    extra?: { proposedScheduledAtIso?: string }
  ) => void;
}): React.JSX.Element {
  const [confirmingNoShow, setConfirmingNoShow] = useState(false);
  const [showRescheduleInput, setShowRescheduleInput] = useState(false);
  const [rescheduleIsoDraft, setRescheduleIsoDraft] = useState('');

  return (
    <>
      {canCheckIn ? (
        viewerCheckedInIso ? (
          <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-2.5 text-xs font-medium text-emerald-900">
            <MapPinCheck className="h-4 w-4 shrink-0 text-emerald-700" />
            <span>
              Bạn đã Check-in có mặt tại điểm hẹn.{' '}
              {!counterpartyCheckedInIso && isWithinNoShowGrace
                ? 'Khoảng đệm ân hạn kẹt xe 20 phút đang áp dụng cho đối phương.'
                : ''}
            </span>
          </div>
        ) : (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="w-full border-emerald-300 bg-white text-emerald-800 hover:bg-emerald-50"
            disabled={isPending}
            onClick={() => onRunTransition('CHECK_IN_AT_SPOT')}
          >
            <MapPinCheck className="h-4 w-4 text-emerald-600" />
            Check-in Đã Tới Điểm Hẹn
          </Button>
        )
      ) : null}

      {proposedRescheduleAtIso ? (
        <div className="space-y-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-950">
          <p className="font-semibold">
            {rescheduleProposedByViewer
              ? 'Đang chờ đối phương phản hồi đề xuất dời giờ:'
              : 'Đối phương xin dời lịch hẹn (0 phạt):'}{' '}
            {new Date(proposedRescheduleAtIso).toLocaleString('vi-VN')}
          </p>
          {!rescheduleProposedByViewer ? (
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                size="sm"
                disabled={isPending}
                onClick={() => onRunTransition('ACCEPT_RESCHEDULE')}
              >
                Đồng ý giờ mới
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="bg-white"
                disabled={isPending}
                onClick={() => onRunTransition('DECLINE_RESCHEDULE')}
              >
                Giữ nguyên giờ cũ
              </Button>
            </div>
          ) : null}
        </div>
      ) : rescheduleCount < 1 && timeRemainingMs > 0 ? (
        showRescheduleInput ? (
          <div className="space-y-2 rounded-lg border border-zinc-200 bg-white p-3 text-xs">
            <label className="block font-medium text-zinc-800">
              Chọn giờ hẹn mới (đồng thuận 1 lần miễn phạt):
            </label>
            <input
              type="datetime-local"
              value={rescheduleIsoDraft}
              onChange={(e) => setRescheduleIsoDraft(e.target.value)}
              className="w-full rounded-md border border-zinc-300 px-2.5 py-1.5 text-xs"
            />
            <div className="flex gap-2">
              <Button
                type="button"
                size="sm"
                disabled={isPending || !rescheduleIsoDraft}
                onClick={() => {
                  onRunTransition('PROPOSE_RESCHEDULE', undefined, {
                    proposedScheduledAtIso: new Date(
                      rescheduleIsoDraft
                    ).toISOString(),
                  });
                  setShowRescheduleInput(false);
                }}
              >
                Gửi đề xuất
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => setShowRescheduleInput(false)}
              >
                Đóng
              </Button>
            </div>
          </div>
        ) : (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="w-full bg-white"
            disabled={isPending}
            onClick={() => setShowRescheduleInput(true)}
          >
            <CalendarClock className="h-4 w-4 text-amber-600" />
            Xin dời giờ hẹn đồng thuận (Miễn phạt)
          </Button>
        )
      ) : null}

      <Button
        type="button"
        variant="outline"
        size="sm"
        className="w-full bg-white"
        disabled={isPending}
        onClick={() => onRunTransition('MET_NO_DEAL')}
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
              , đồng thời mở khóa lại tin đăng.
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant="destructive"
                disabled={isPending}
                onClick={() => {
                  onRunTransition('FLAG_NO_SHOW');
                  setConfirmingNoShow(false);
                }}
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
    </>
  );
}
