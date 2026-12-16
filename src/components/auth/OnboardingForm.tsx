'use client';

import React, { useMemo, useRef, useState, useTransition } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AnimatePresence, motion } from 'motion/react';
import { toast } from 'sonner';
import { completeOnboardingAction } from '@/actions/auth.actions';
import { OnboardingCampusStep } from '@/components/auth/onboarding/OnboardingCampusStep';
import {
  OnboardingDobStep,
  type OnboardingPersonaType,
} from '@/components/auth/onboarding/OnboardingDobStep';
import {
  evaluateDynamicAgeTier,
  filterLandmarksForAgeTier,
  type AgeTier,
} from '@/lib/age-guard';
import type { LocalSchoolOption } from '@/lib/constants/clusters';
import type { HanoiDistrict } from '@/lib/constants/locations';
import { Badge } from '@/components/ui/badge';

export interface LandmarkOption {
  id: number;
  slug?: string;
  name: string;
  district: HanoiDistrict;
  isMinorSafeSpot: boolean;
  safeSpotHint?: string | null;
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function buildValidIsoDate(
  dayStr: string,
  monthStr: string,
  yearStr: string
): { iso: string; error: string | null } {
  if (!dayStr && !monthStr && !yearStr) {
    return { iso: '', error: null };
  }
  if (yearStr.length < 4 || !dayStr || !monthStr) {
    return { iso: '', error: null };
  }
  const d = Number(dayStr);
  const m = Number(monthStr);
  const y = Number(yearStr);
  const currentYear = new Date().getFullYear();

  if (
    !Number.isInteger(d) ||
    !Number.isInteger(m) ||
    !Number.isInteger(y) ||
    y < 1945 ||
    y > currentYear ||
    m < 1 ||
    m > 12 ||
    d < 1 ||
    d > 31
  ) {
    return { iso: '', error: 'Ngày sinh chưa hợp lệ, vui lòng kiểm tra lại.' };
  }

  const probe = new Date(Date.UTC(y, m - 1, d));
  if (
    probe.getUTCFullYear() !== y ||
    probe.getUTCMonth() !== m - 1 ||
    probe.getUTCDate() !== d
  ) {
    return { iso: '', error: 'Ngày này không tồn tại trong lịch.' };
  }

  return { iso: `${y}-${pad2(m)}-${pad2(d)}`, error: null };
}

export function OnboardingForm({
  email,
  landmarks,
}: {
  email: string;
  landmarks: LandmarkOption[];
}): React.JSX.Element {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  const [step, setStep] = useState<1 | 2>(1);
  const [persona, setPersona] =
    useState<OnboardingPersonaType>('UNIVERSITY_STUDENT');

  const [dobDay, setDobDay] = useState('');
  const [dobMonth, setDobMonth] = useState('');
  const [dobYear, setDobYear] = useState('');
  const [dateOfBirth, setDateOfBirth] = useState('');
  const [dobFormatError, setDobFormatError] = useState<string | null>(null);
  const dayInputRef = useRef<HTMLInputElement | null>(null);

  const [username, setUsername] = useState(
    email
      .split('@')[0]
      ?.toLowerCase()
      .replace(/[^a-z0-9_]/g, '_')
      .slice(0, 24) ?? ''
  );
  const [fullName, setFullName] = useState('');

  const [selectedSchoolSlug, setSelectedSchoolSlug] =
    useState<string>('dh-bach-khoa-hust');
  const [hanoiDistrict, setHanoiDistrict] =
    useState<HanoiDistrict>('HAI_BA_TRUNG');
  const [primaryLandmarkId, setPrimaryLandmarkId] = useState<number | ''>(
    () =>
      landmarks.find((l) => l.slug === 'dh-bach-khoa-hust')?.id ??
      landmarks.find((l) => l.district === 'HAI_BA_TRUNG')?.id ??
      ''
  );
  const [rawPhone, setRawPhone] = useState('');
  // PDPL 2025: Hộp kiểm đồng ý điều khoản luôn khởi tạo ở trạng thái chưa tích (false)
  const [acceptTerms, setAcceptTerms] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState<string>('');
  const [turnstileResetKey, setTurnstileResetKey] = useState(0);
  const turnstileRequired =
    (process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ?? '').trim().length > 0;

  const syncDobFromParts = (d: string, m: string, y: string) => {
    setDobDay(d);
    setDobMonth(m);
    setDobYear(y);
    const { iso, error } = buildValidIsoDate(d, m, y);
    setDateOfBirth(iso);
    setDobFormatError(error);
  };

  const handleDirectDateChange = (val: string) => {
    setDateOfBirth(val);
    setDobFormatError(null);
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(val);
    if (match) {
      setDobYear(match[1]!);
      setDobMonth(match[2]!);
      setDobDay(match[3]!);
    }
  };

  const previewAgeTier = useMemo<AgeTier | 'INVALID' | null>(() => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateOfBirth)) return null;
    try {
      return evaluateDynamicAgeTier(dateOfBirth);
    } catch {
      return 'INVALID';
    }
  }, [dateOfBirth]);

  const effectiveAgeTier: AgeTier | null =
    previewAgeTier && previewAgeTier !== 'INVALID' ? previewAgeTier : null;

  const safeLandmarks = useMemo(
    () => filterLandmarksForAgeTier(landmarks, effectiveAgeTier),
    [landmarks, effectiveAgeTier]
  );

  const handlePickSchool = (school: LocalSchoolOption) => {
    setSelectedSchoolSlug(school.slug);
    setHanoiDistrict(school.district);
    const matched =
      safeLandmarks.find((l) => l.slug === school.slug) ??
      safeLandmarks.find((l) => l.name === school.name) ??
      safeLandmarks.find((l) => l.district === school.district);
    setPrimaryLandmarkId(matched?.id ?? '');
  };

  const handleNextStep = () => {
    if (!dateOfBirth || !/^\d{4}-\d{2}-\d{2}$/.test(dateOfBirth)) {
      toast.error('Vui lòng nhập đầy đủ ngày, tháng, năm sinh hợp lệ.');
      dayInputRef.current?.focus();
      return;
    }
    if (previewAgeTier === 'UNDER_16') {
      toast.error('CamPass chỉ tiếp nhận thành viên từ đủ 16 tuổi trở lên.');
      return;
    }
    if (fullName.trim().length < 2) {
      toast.error('Vui lòng nhập họ và tên hiển thị (tối thiểu 2 ký tự).');
      return;
    }
    if (!/^[a-z0-9_]{3,32}$/.test(username.trim().toLowerCase())) {
      toast.error(
        'Username gồm 3–32 ký tự chữ thường, số hoặc dấu gạch dưới.'
      );
      return;
    }
    // Đồng bộ lại điểm hẹn an toàn nếu học sinh 16-17 tuổi
    if (
      typeof primaryLandmarkId === 'number' &&
      !safeLandmarks.some((lm) => lm.id === primaryLandmarkId)
    ) {
      const nextSafe = safeLandmarks.find((lm) => lm.district === hanoiDistrict);
      setPrimaryLandmarkId(nextSafe?.id ?? '');
    }
    setStep(2);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (previewAgeTier === 'UNDER_16') {
      toast.error('CamPass chỉ tiếp nhận thành viên từ đủ 16 tuổi trở lên.');
      return;
    }
    if (!acceptTerms) {
      toast.error('Bạn cần xác nhận đồng ý điều khoản sử dụng cộng đồng.');
      return;
    }

    startTransition(async () => {
      const res = await completeOnboardingAction({
        username: username.trim().toLowerCase(),
        fullName: fullName.trim(),
        dateOfBirth,
        persona,
        hanoiDistrict,
        primaryLandmarkId:
          typeof primaryLandmarkId === 'number' ? primaryLandmarkId : null,
        rawPhone,
        acceptTerms: true,
        turnstileToken: turnstileToken || undefined,
      });

      if (!res.ok) {
        setTurnstileToken('');
        setTurnstileResetKey((k) => k + 1);
        toast.error(res.message);
        return;
      }

      toast.success('Chào mừng bạn đến với cộng đồng CamPass Hà Nội');
      router.push('/');
      router.refresh();
    });
  };

  return (
    <div className="space-y-4 pb-24">
      <div className="overflow-hidden rounded-3xl border border-emerald-200/80 bg-white shadow-[0_14px_40px_-10px_rgba(5,150,105,0.12)]">
        <div className="border-b border-slate-100 bg-white px-5 pb-4 pt-5 sm:px-7">
          <div className="flex items-center justify-between gap-2 text-xs">
            <Badge variant="default">
              Bước {step} / 2 • Thiết lập hồ sơ nhanh
            </Badge>
            <span className="truncate text-xs font-medium text-slate-600">
              {email}
            </span>
          </div>

          <div className="mt-3 grid grid-cols-2 gap-2">
            <div className="h-1.5 overflow-hidden rounded-full bg-slate-100">
              <motion.div
                initial={false}
                animate={{ width: '100%' }}
                className="h-full rounded-full bg-[#059669]"
              />
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-slate-100">
              <motion.div
                initial={false}
                animate={{ width: step === 2 ? '100%' : '0%' }}
                transition={{ duration: 0.25 }}
                className="h-full rounded-full bg-[#059669]"
              />
            </div>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="p-5 sm:p-7">
          <AnimatePresence mode="wait" initial={false}>
            {step === 1 ? (
              <OnboardingDobStep
                persona={persona}
                onPersonaChange={setPersona}
                dobDay={dobDay}
                dobMonth={dobMonth}
                dobYear={dobYear}
                dateOfBirth={dateOfBirth}
                dobFormatError={dobFormatError}
                previewAgeTier={previewAgeTier}
                fullName={fullName}
                username={username}
                onDobPartsChange={syncDobFromParts}
                onDirectDateChange={handleDirectDateChange}
                onFullNameChange={setFullName}
                onUsernameChange={setUsername}
                onNextStep={handleNextStep}
                dayInputRef={dayInputRef}
              />
            ) : (
              <OnboardingCampusStep
                landmarks={landmarks}
                ageTier={effectiveAgeTier}
                selectedSchoolSlug={selectedSchoolSlug}
                hanoiDistrict={hanoiDistrict}
                primaryLandmarkId={primaryLandmarkId}
                rawPhone={rawPhone}
                acceptTerms={acceptTerms}
                isPending={isPending}
                turnstileRequired={turnstileRequired}
                turnstileToken={turnstileToken}
                turnstileResetKey={turnstileResetKey}
                onBackStep={() => setStep(1)}
                onPickSchool={handlePickSchool}
                onDistrictChange={(nextDist) => {
                  setSelectedSchoolSlug('');
                  setHanoiDistrict(nextDist);
                }}
                onLandmarkChange={setPrimaryLandmarkId}
                onRawPhoneChange={setRawPhone}
                onAcceptTermsChange={setAcceptTerms}
                onTurnstileTokenChange={setTurnstileToken}
              />
            )}
          </AnimatePresence>
        </form>
      </div>

      <p className="text-center text-xs text-slate-600">
        Thông tin của bạn được bảo vệ theo{' '}
        <Link
          href="/privacy"
          className="font-semibold text-[#047857] hover:underline"
        >
          Chính sách bảo mật
        </Link>{' '}
        •{' '}
        <Link
          href="/terms"
          className="font-semibold text-[#047857] hover:underline"
        >
          Điều khoản cộng đồng
        </Link>
      </p>
    </div>
  );
}
