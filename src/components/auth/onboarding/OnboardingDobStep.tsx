'use client';

import React, { useRef } from 'react';
import { motion } from 'motion/react';
import {
  ArrowRight,
  BookOpen,
  Briefcase,
  Check,
  GraduationCap,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import type { AgeTier } from '@/lib/age-guard';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input, Label } from '@/components/ui/input';

export type OnboardingPersonaType =
  | 'UNIVERSITY_STUDENT'
  | 'HIGH_SCHOOL_STUDENT'
  | 'YOUNG_WORKER';

const ROLE_CARDS: Array<{
  value: OnboardingPersonaType;
  title: string;
  subtitle: string;
  icon: typeof GraduationCap;
  iconBg: string;
}> = [
  {
    value: 'UNIVERSITY_STUDENT',
    title: 'Sinh viên đại học',
    subtitle: 'Tìm giáo trình, đồ trọ, combo KTX',
    icon: GraduationCap,
    iconBg: 'bg-[#ECFDF5] text-[#059669]',
  },
  {
    value: 'HIGH_SCHOOL_STUDENT',
    title: 'Học sinh THPT (16+)',
    subtitle: 'Sách ôn THPTQG, HSA, TSA, Casio',
    icon: BookOpen,
    iconBg: 'bg-[#EEF2FF] text-[#4F46E5]',
  },
  {
    value: 'YOUNG_WORKER',
    title: 'Người đi làm trẻ',
    subtitle: 'Pass đồ phòng trọ và phụ kiện quanh Hà Nội',
    icon: Briefcase,
    iconBg: 'bg-amber-50 text-[#B45309]',
  },
];

export function OnboardingDobStep({
  persona,
  onPersonaChange,
  dobDay,
  dobMonth,
  dobYear,
  dateOfBirth,
  dobFormatError,
  previewAgeTier,
  fullName,
  username,
  onDobPartsChange,
  onDirectDateChange,
  onFullNameChange,
  onUsernameChange,
  onNextStep,
  dayInputRef,
}: {
  persona: OnboardingPersonaType;
  onPersonaChange: (next: OnboardingPersonaType) => void;
  dobDay: string;
  dobMonth: string;
  dobYear: string;
  dateOfBirth: string;
  dobFormatError: string | null;
  previewAgeTier: AgeTier | 'INVALID' | null;
  fullName: string;
  username: string;
  onDobPartsChange: (d: string, m: string, y: string) => void;
  onDirectDateChange: (iso: string) => void;
  onFullNameChange: (val: string) => void;
  onUsernameChange: (val: string) => void;
  onNextStep: () => void;
  dayInputRef: React.RefObject<HTMLInputElement | null>;
}): React.JSX.Element {
  const monthInputRef = useRef<HTMLInputElement | null>(null);
  const yearInputRef = useRef<HTMLInputElement | null>(null);

  const handleDayChange = (raw: string) => {
    const digits = raw.replace(/\D/g, '').slice(0, 2);
    onDobPartsChange(digits, dobMonth, dobYear);
    if (digits.length === 2) {
      monthInputRef.current?.focus();
    }
  };

  const handleMonthChange = (raw: string) => {
    const digits = raw.replace(/\D/g, '').slice(0, 2);
    onDobPartsChange(dobDay, digits, dobYear);
    if (digits.length === 2) {
      yearInputRef.current?.focus();
    }
  };

  const handleYearChange = (raw: string) => {
    const digits = raw.replace(/\D/g, '').slice(0, 4);
    onDobPartsChange(dobDay, dobMonth, digits);
  };

  return (
    <motion.div
      key="step-1"
      initial={{ opacity: 0, x: -12 }}
      animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0, x: -12 }}
      transition={{ duration: 0.18 }}
      className="space-y-5"
    >
      <div className="space-y-1">
        <h1 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
          Chào mừng bạn đến với CamPass Hà Nội
        </h1>
        <p className="text-xs leading-relaxed text-slate-600">
          Chọn vai trò để hệ thống gợi ý đúng giáo trình, đồ phòng trọ và áp dụng chế độ bảo vệ độ
          tuổi phù hợp.
        </p>
      </div>

      <div className="grid gap-2.5 sm:grid-cols-3">
        {ROLE_CARDS.map((card) => {
          const Icon = card.icon;
          const active = persona === card.value;
          return (
            <button
              key={card.value}
              type="button"
              onClick={() => onPersonaChange(card.value)}
              className={cn(
                'relative flex flex-row items-center gap-3 rounded-2xl border-2 p-3.5 text-left transition-all sm:flex-col sm:items-start sm:gap-2 cursor-pointer',
                active
                  ? 'border-[#059669] bg-[#ECFDF5]/60 shadow-xs'
                  : 'border-slate-200/80 bg-white hover:border-slate-300'
              )}
            >
              <span
                className={cn(
                  'flex h-11 w-11 shrink-0 items-center justify-center rounded-xl',
                  card.iconBg
                )}
              >
                <Icon className="h-5 w-5" />
              </span>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-slate-900">
                  {card.title}
                </p>
                <p className="mt-0.5 text-xs leading-snug text-slate-600">
                  {card.subtitle}
                </p>
              </div>
              {active ? (
                <span className="absolute right-2.5 top-2.5 flex h-5 w-5 items-center justify-center rounded-full bg-[#059669] text-white">
                  <Check className="h-3 w-3" strokeWidth={3} />
                </span>
              ) : null}
            </button>
          );
        })}
      </div>

      <div className="space-y-2">
        <Label htmlFor="ob-dob-day">Ngày sinh (xác nhận từ đủ 16 tuổi)</Label>
        <div className="flex items-center gap-2">
          <div className="w-24">
            <Input
              ref={dayInputRef}
              id="ob-dob-day"
              type="text"
              inputMode="numeric"
              autoComplete="bday-day"
              maxLength={2}
              aria-label="Ngày sinh"
              placeholder="DD"
              value={dobDay}
              onChange={(e) => handleDayChange(e.target.value)}
              className="text-center font-medium tabular-nums"
            />
          </div>
          <span className="text-slate-400" aria-hidden="true">
            /
          </span>
          <div className="w-24">
            <Input
              ref={monthInputRef}
              id="ob-dob-month"
              type="text"
              inputMode="numeric"
              autoComplete="bday-month"
              maxLength={2}
              aria-label="Tháng sinh"
              placeholder="MM"
              value={dobMonth}
              onChange={(e) => handleMonthChange(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Backspace' && dobMonth === '') {
                  dayInputRef.current?.focus();
                }
              }}
              className="text-center font-medium tabular-nums"
            />
          </div>
          <span className="text-slate-400" aria-hidden="true">
            /
          </span>
          <div className="flex-1 sm:max-w-[140px]">
            <Input
              ref={yearInputRef}
              id="ob-dob-year"
              type="text"
              inputMode="numeric"
              autoComplete="bday-year"
              maxLength={4}
              aria-label="Năm sinh"
              placeholder="YYYY"
              value={dobYear}
              onChange={(e) => handleYearChange(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Backspace' && dobYear === '') {
                  monthInputRef.current?.focus();
                }
              }}
              className="text-center font-medium tabular-nums"
            />
          </div>
        </div>
        <p className="text-xs text-slate-500">
          Gõ trực tiếp ví dụ: 15 / 04 / 2005
        </p>

        {dobFormatError ? (
          <p className="text-xs font-medium text-rose-600">{dobFormatError}</p>
        ) : null}

        <Input
          id="ob-dob"
          type="date"
          aria-label="Ngày sinh (YYYY-MM-DD)"
          value={dateOfBirth}
          onChange={(e) => onDirectDateChange(e.target.value)}
          className="sr-only"
          tabIndex={-1}
        />

        {previewAgeTier === 'UNDER_16' ? (
          <div
            role="alert"
            className="flex items-start gap-2.5 rounded-2xl border border-red-200 bg-red-50 p-3.5 text-xs text-red-900"
          >
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-[#DC2626]" />
            <div className="space-y-0.5">
              <p className="font-semibold">
                Chưa đủ điều kiện độ tuổi (dưới 16 tuổi)
              </p>
              <p className="leading-relaxed">
                CamPass hiện chỉ tiếp nhận thành viên từ đủ 16 tuổi trở lên. Hẹn gặp lại bạn khi
                đủ 16 tuổi nhé.
              </p>
            </div>
          </div>
        ) : previewAgeTier === 'MINOR_16_17' ? (
          <div className="flex items-start gap-2.5 rounded-2xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-950">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
            <p className="leading-relaxed">
              <strong>Chế độ bảo vệ học sinh 16–17 tuổi đã bật:</strong> Hẹn gặp ban ngày{' '}
              <strong>07:00 – 19:00</strong> tại điểm công cộng có bảo vệ và ẩn các danh mục dành
              cho 18+.
            </p>
          </div>
        ) : null}
      </div>

      <div className="grid gap-3.5 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="ob-fullname">Họ và tên hiển thị</Label>
          <Input
            id="ob-fullname"
            required
            minLength={2}
            maxLength={80}
            value={fullName}
            onChange={(e) => onFullNameChange(e.target.value)}
            placeholder="VD: Nguyễn Minh Anh"
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="ob-username">Tên người dùng công khai</Label>
          <Input
            id="ob-username"
            required
            minLength={3}
            maxLength={32}
            value={username}
            onChange={(e) => onUsernameChange(e.target.value.toLowerCase())}
            placeholder="vd: minhanh_hust"
          />
        </div>
      </div>

      <Button
        type="button"
        size="lg"
        className="w-full"
        disabled={previewAgeTier === 'UNDER_16'}
        onClick={onNextStep}
      >
        Tiếp tục chọn trường và khu vực
        <ArrowRight className="h-4 w-4" />
      </Button>
    </motion.div>
  );
}
