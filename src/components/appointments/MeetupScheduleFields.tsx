'use client';

import React from 'react';
import { Clock } from 'lucide-react';
import { TurnstileWidget } from '@/components/security/TurnstileWidget';
import { Input, Label } from '@/components/ui/input';
import {
  createVnDatetimeLocalAt,
  parseVnDatetimeLocalInput,
} from '@/lib/datetime-vn';
import { cn } from '@/lib/utils';

export interface QuickMeetupTimeSlot {
  label: string;
  localValue: string;
}

/**
 * Tạo danh sách khung giờ hẹn nhanh 1 chạm luôn neo theo múi giờ Hà Nội (Asia/Ho_Chi_Minh),
 * đảm bảo các mốc mặc định nằm trong khung 07:00 – 19:00 an toàn cho học sinh 16–17 tuổi.
 */
export function buildVnQuickMeetupSlots(
  now: Date = new Date()
): QuickMeetupTimeSlot[] {
  const slots: QuickMeetupTimeSlot[] = [];
  const todayAfternoonVal = createVnDatetimeLocalAt(0, 16, 30, now);
  const todayAfternoonDate = parseVnDatetimeLocalInput(todayAfternoonVal);

  if (
    todayAfternoonDate &&
    todayAfternoonDate.getTime() > now.getTime() + 45 * 60 * 1000
  ) {
    slots.push({
      label: 'Chiều nay • 16:30',
      localValue: todayAfternoonVal,
    });
  }

  slots.push({
    label: 'Sáng mai • 10:00',
    localValue: createVnDatetimeLocalAt(1, 10, 0, now),
  });
  slots.push({
    label: 'Chiều mai • 15:30',
    localValue: createVnDatetimeLocalAt(1, 15, 30, now),
  });
  return slots;
}

export function toMeetupScheduledIsoOrNull(scheduledLocal: string): string | null {
  const parsed = parseVnDatetimeLocalInput(scheduledLocal);
  return parsed ? parsed.toISOString() : null;
}

export function MeetupScheduleFields({
  timeInputId,
  noteInputId,
  quickSlots,
  scheduledLocal,
  onScheduledLocalChange,
  locationNote,
  onLocationNoteChange,
  locationNotePlaceholder,
  involvesMinor1617,
  onTurnstileTokenChange,
  turnstileResetKey,
  showQuickSlots = true,
  extraRow,
}: {
  timeInputId: string;
  noteInputId: string;
  quickSlots?: readonly QuickMeetupTimeSlot[];
  scheduledLocal: string;
  onScheduledLocalChange: (nextValue: string) => void;
  locationNote: string;
  onLocationNoteChange: (nextNote: string) => void;
  locationNotePlaceholder: string;
  involvesMinor1617: boolean;
  onTurnstileTokenChange: (token: string) => void;
  turnstileResetKey: number;
  showQuickSlots?: boolean;
  extraRow?: React.ReactNode;
}): React.JSX.Element {
  return (
    <>
      <div className="space-y-2">
        <Label htmlFor={timeInputId}>
          Khung giờ gặp mặt (giờ Hà Nội){' '}
          {involvesMinor1617 ? '(07:00 – 19:00)' : ''}
        </Label>
        {showQuickSlots && quickSlots && quickSlots.length > 0 ? (
          <div className="flex flex-wrap gap-1.5">
            {quickSlots.map((slot) => (
              <button
                key={slot.localValue}
                type="button"
                onClick={() => onScheduledLocalChange(slot.localValue)}
                className={cn(
                  'inline-flex min-h-9 items-center gap-1 rounded-full border px-3 text-xs font-semibold transition-colors cursor-pointer',
                  scheduledLocal === slot.localValue
                    ? 'border-[#059669] bg-[#ECFDF5] text-[#047857]'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                )}
              >
                <Clock className="h-3 w-3" />
                {slot.label}
              </button>
            ))}
          </div>
        ) : null}
        <Input
          id={timeInputId}
          type="datetime-local"
          required
          value={scheduledLocal}
          onChange={(e) => onScheduledLocalChange(e.target.value)}
        />
      </div>

      {extraRow}

      <div className="space-y-1.5">
        <Label htmlFor={noteInputId}>
          Ghi chú vị trí đứng đợi (Tùy chọn)
        </Label>
        <Input
          id={noteInputId}
          maxLength={200}
          value={locationNote}
          onChange={(e) => onLocationNoteChange(e.target.value)}
          placeholder={locationNotePlaceholder}
        />
      </div>

      <TurnstileWidget
        onTokenChange={onTurnstileTokenChange}
        resetKey={turnstileResetKey}
      />
    </>
  );
}
