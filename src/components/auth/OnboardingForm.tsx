'use client';

import React, { useMemo, useState, useTransition } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AnimatePresence, motion } from 'motion/react';
import { toast } from 'sonner';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Briefcase,
  Check,
  GraduationCap,
  MapPin,
  Search,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { completeOnboardingAction } from '@/actions/auth.actions';
import { evaluateDynamicAgeTier } from '@/lib/age-guard';
import {
  LOCAL_HANOI_SCHOOLS,
  POPULAR_SCHOOL_CHIPS,
  type LocalSchoolOption,
} from '@/lib/constants/clusters';
import {
  HANOI_DISTRICTS,
  HANOI_DISTRICT_LABELS,
  type HanoiDistrict,
} from '@/lib/constants/hanoi';
import { cn, stripVietnameseDiacritics } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input, Label } from '@/components/ui/input';

export interface LandmarkOption {
  id: number;
  slug?: string;
  name: string;
  district: HanoiDistrict;
}

type PersonaType = 'UNIVERSITY_STUDENT' | 'HIGH_SCHOOL_STUDENT' | 'YOUNG_WORKER';

const ROLE_CARDS: Array<{
  value: PersonaType;
  title: string;
  subtitle: string;
  icon: typeof GraduationCap;
  iconBg: string;
}> = [
  {
    value: 'UNIVERSITY_STUDENT',
    title: 'Sinh viên Đại học',
    subtitle: 'Tìm giáo trình, đồ trọ, Combo KTX',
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
    subtitle: 'Pass đồ phòng trọ & phụ kiện quanh Hà Nội',
    icon: Briefcase,
    iconBg: 'bg-amber-50 text-[#B45309]',
  },
];

const YEARS = Array.from({ length: 45 }, (_, i) => 2016 - i);
const MONTHS = Array.from({ length: 12 }, (_, i) => i + 1);
const DAYS = Array.from({ length: 31 }, (_, i) => i + 1);

function pad2(n: number): string {
  return String(n).padStart(2, '0');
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
  const [persona, setPersona] = useState<PersonaType>('UNIVERSITY_STUDENT');

  // DOB quick-select trio + synced YYYY-MM-DD
  const [dobDay, setDobDay] = useState('');
  const [dobMonth, setDobMonth] = useState('');
  const [dobYear, setDobYear] = useState('');
  const [dateOfBirth, setDateOfBirth] = useState('');

  const [username, setUsername] = useState(
    email
      .split('@')[0]
      ?.toLowerCase()
      .replace(/[^a-z0-9_]/g, '_')
      .slice(0, 24) ?? ''
  );
  const [fullName, setFullName] = useState('');

  // Step 2: 32 trường cục bộ từ hanoi.ts — tìm kiếm 0ms không bao giờ lỗi mạng
  const [schoolSearch, setSchoolSearch] = useState('');
  const [selectedSchoolSlug, setSelectedSchoolSlug] = useState<string>(
    'dh-bach-khoa-hust'
  );
  const [hanoiDistrict, setHanoiDistrict] =
    useState<HanoiDistrict>('HAI_BA_TRUNG');
  const [rawPhone, setRawPhone] = useState('');
  const [acceptTerms, setAcceptTerms] = useState(true);

  const syncDateParts = (y: string, m: string, d: string) => {
    setDobYear(y);
    setDobMonth(m);
    setDobDay(d);
    if (y && m && d) {
      setDateOfBirth(`${y}-${pad2(Number(m))}-${pad2(Number(d))}`);
    } else {
      setDateOfBirth('');
    }
  };

  const handleDirectDateChange = (val: string) => {
    setDateOfBirth(val);
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(val);
    if (match) {
      setDobYear(match[1]!);
      setDobMonth(String(Number(match[2]!)));
      setDobDay(String(Number(match[3]!)));
    }
  };

  const previewAgeTier = useMemo(() => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateOfBirth)) return null;
    try {
      return evaluateDynamicAgeTier(dateOfBirth);
    } catch {
      return 'INVALID';
    }
  }, [dateOfBirth]);

  // 0ms client diacritic-free search across 32 local Hanoi schools
  const filteredSchools = useMemo(() => {
    const q = stripVietnameseDiacritics(schoolSearch).toLowerCase().trim();
    if (!q) return LOCAL_HANOI_SCHOOLS;
    return LOCAL_HANOI_SCHOOLS.filter((s) => s.searchNormalized.includes(q));
  }, [schoolSearch]);

  const selectedSchool = useMemo(
    () => LOCAL_HANOI_SCHOOLS.find((s) => s.slug === selectedSchoolSlug) ?? null,
    [selectedSchoolSlug]
  );

  // Map selected local school -> DB primaryLandmarkId seamlessly
  const resolvedPrimaryLandmarkId = useMemo<number | null>(() => {
    if (selectedSchool) {
      const bySlug = landmarks.find((l) => l.slug === selectedSchool.slug);
      if (bySlug) return bySlug.id;
      const byName = landmarks.find((l) => l.name === selectedSchool.name);
      if (byName) return byName.id;
    }
    const fallbackInDistrict = landmarks.find((l) => l.district === hanoiDistrict);
    return fallbackInDistrict?.id ?? null;
  }, [landmarks, selectedSchool, hanoiDistrict]);

  const handlePickSchool = (school: LocalSchoolOption) => {
    setSelectedSchoolSlug(school.slug);
    setHanoiDistrict(school.district);
  };

  const handleNextStep = () => {
    if (!dateOfBirth || !/^\d{4}-\d{2}-\d{2}$/.test(dateOfBirth)) {
      toast.error('Vui lòng chọn đầy đủ ngày, tháng, năm sinh của bạn.');
      return;
    }
    if (previewAgeTier === 'UNDER_16') {
      toast.error(
        'CamPass chỉ tiếp nhận thành viên từ đủ 16 tuổi trở lên theo quy định pháp luật.'
      );
      return;
    }
    if (fullName.trim().length < 2) {
      toast.error('Vui lòng nhập họ và tên hiển thị (tối thiểu 2 ký tự).');
      return;
    }
    if (!/^[a-z0-9_]{3,32}$/.test(username.trim().toLowerCase())) {
      toast.error('Username gồm 3–32 ký tự chữ thường, số hoặc dấu gạch dưới.');
      return;
    }
    setStep(2);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (previewAgeTier === 'UNDER_16') {
      toast.error(
        'CamPass từ chối đăng ký đối với người dưới 16 tuổi theo Luật Trẻ em & Luật BVDLCN 2025.'
      );
      return;
    }
    if (!acceptTerms) {
      toast.error('Bạn cần xác nhận đồng ý Điều khoản cộng đồng phi lợi nhuận.');
      return;
    }

    startTransition(async () => {
      const res = await completeOnboardingAction({
        username: username.trim().toLowerCase(),
        fullName: fullName.trim(),
        dateOfBirth,
        persona,
        hanoiDistrict,
        primaryLandmarkId: resolvedPrimaryLandmarkId,
        rawPhone,
        acceptTerms: true,
      });

      if (!res.ok) {
        toast.error(res.message);
        return;
      }

      toast.success('Chào mừng bạn đến với cộng đồng CamPass Hà Nội!');
      router.push('/');
      router.refresh();
    });
  };

  return (
    <div className="space-y-4 pb-24">
      {/* Card trắng nổi bật trên nền Emerald dịu mắt + Linear Progress Bar 2 nấc */}
      <div className="overflow-hidden rounded-3xl border border-emerald-200/80 bg-white shadow-[0_14px_40px_-10px_rgba(5,150,105,0.12)]">
        {/* Progress Header */}
        <div className="border-b border-slate-100 bg-white px-5 pb-4 pt-5 sm:px-7">
          <div className="flex items-center justify-between gap-2 text-xs">
            <Badge variant="default">Bước {step} / 2 • Chỉ mất 12 giây</Badge>
            <span className="truncate text-[11px] font-medium text-slate-500">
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
                    Chào bạn mới! Bạn đang là ai tại Hà Nội?
                  </h1>
                  <p className="text-xs leading-relaxed text-slate-600">
                    Giúp CamPass gợi ý đúng giáo trình, đồ trọ và áp dụng chế độ bảo vệ độ tuổi
                    16+ theo quy định pháp luật.
                  </p>
                </div>

                {/* 3 Thẻ Vai trò lớn trực quan */}
                <div className="grid gap-2.5 sm:grid-cols-3">
                  {ROLE_CARDS.map((card) => {
                    const Icon = card.icon;
                    const active = persona === card.value;
                    return (
                      <button
                        key={card.value}
                        type="button"
                        onClick={() => setPersona(card.value)}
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
                          <p className="text-sm font-bold text-slate-900">
                            {card.title}
                          </p>
                          <p className="mt-0.5 text-[11px] leading-snug text-slate-500">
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

                {/* Ngày / Tháng / Năm sinh chọn nhanh trên Mobile */}
                <div className="space-y-2">
                  <Label htmlFor="ob-dob">
                    Ngày sinh (Xác nhận từ đủ 16 tuổi)
                  </Label>
                  <div className="grid grid-cols-3 gap-2">
                    <select
                      aria-label="Ngày sinh"
                      value={dobDay}
                      onChange={(e) => syncDateParts(dobYear, dobMonth, e.target.value)}
                      className="flex min-h-11 w-full rounded-xl border border-slate-200/90 bg-white px-3 py-2 text-sm font-medium text-slate-900"
                    >
                      <option value="">Ngày</option>
                      {DAYS.map((d) => (
                        <option key={d} value={String(d)}>
                          Ngày {d}
                        </option>
                      ))}
                    </select>
                    <select
                      aria-label="Tháng sinh"
                      value={dobMonth}
                      onChange={(e) => syncDateParts(dobYear, e.target.value, dobDay)}
                      className="flex min-h-11 w-full rounded-xl border border-slate-200/90 bg-white px-3 py-2 text-sm font-medium text-slate-900"
                    >
                      <option value="">Tháng</option>
                      {MONTHS.map((m) => (
                        <option key={m} value={String(m)}>
                          Tháng {m}
                        </option>
                      ))}
                    </select>
                    <select
                      aria-label="Năm sinh"
                      value={dobYear}
                      onChange={(e) => syncDateParts(e.target.value, dobMonth, dobDay)}
                      className="flex min-h-11 w-full rounded-xl border border-slate-200/90 bg-white px-3 py-2 text-sm font-medium text-slate-900"
                    >
                      <option value="">Năm</option>
                      {YEARS.map((y) => (
                        <option key={y} value={String(y)}>
                          {y}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Hidden-on-visual / synced native date input for keyboard & automated accessibility */}
                  <Input
                    id="ob-dob"
                    type="date"
                    aria-label="Ngày sinh (YYYY-MM-DD)"
                    value={dateOfBirth}
                    onChange={(e) => handleDirectDateChange(e.target.value)}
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
                        <p className="font-bold">
                          Không đủ điều kiện độ tuổi (&lt; 16 tuổi)
                        </p>
                        <p className="leading-relaxed">
                          Theo Luật Trẻ em 2016 và Luật Bảo vệ Dữ liệu Cá nhân 2025, CamPass rất
                          tiếc chưa thể tiếp nhận thành viên dưới 16 tuổi. Hẹn gặp lại bạn khi đủ
                          16 tuổi nhé!
                        </p>
                      </div>
                    </div>
                  ) : previewAgeTier === 'MINOR_16_17' ? (
                    <div className="flex items-start gap-2.5 rounded-2xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-950">
                      <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                      <p className="leading-relaxed">
                        <strong>Chế độ Bảo vệ Học sinh 16–17 tuổi đã bật:</strong> Hẹn gặp ban ngày{' '}
                        <strong>07:00 – 19:00</strong> tại điểm công cộng có bảo vệ &amp; ẩn danh
                        mục 18+.
                      </p>
                    </div>
                  ) : null}
                </div>

                {/* Họ tên & Username */}
                <div className="grid gap-3.5 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="ob-fullname">Họ và tên hiển thị</Label>
                    <Input
                      id="ob-fullname"
                      required
                      minLength={2}
                      maxLength={80}
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="VD: Nguyễn Minh Anh"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="ob-username">Username công khai</Label>
                    <Input
                      id="ob-username"
                      required
                      minLength={3}
                      maxLength={32}
                      value={username}
                      onChange={(e) => setUsername(e.target.value.toLowerCase())}
                      placeholder="vd: minhanh_hust"
                    />
                  </div>
                </div>

                <Button
                  type="button"
                  size="lg"
                  className="w-full"
                  disabled={previewAgeTier === 'UNDER_16'}
                  onClick={handleNextStep}
                >
                  Tiếp tục chọn trường / khu vực
                  <ArrowRight className="h-4 w-4" />
                </Button>
              </motion.div>
            ) : (
              <motion.div
                key="step-2"
                initial={{ opacity: 0, x: 12 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: 12 }}
                transition={{ duration: 0.18 }}
                className="space-y-5"
              >
                <div className="space-y-1">
                  <button
                    type="button"
                    onClick={() => setStep(1)}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500 hover:text-slate-900 cursor-pointer"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" />
                    Quay lại bước 1
                  </button>
                  <h1 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
                    Bạn là &lsquo;cư dân&rsquo; của ngôi trường / khu vực nào?
                  </h1>
                  <p className="text-xs leading-relaxed text-slate-600">
                    Chạm 1 cái để ưu tiên tin pass ngay gần cổng trường hoặc ký túc xá của bạn.
                  </p>
                </div>

                {/* 6 Chip trường phổ biến nhất chạm 1 cái là xong */}
                <div className="space-y-2">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    Chọn nhanh 1 chạm
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {POPULAR_SCHOOL_CHIPS.map((school) => {
                      const active = selectedSchoolSlug === school.slug;
                      return (
                        <button
                          key={school.slug}
                          type="button"
                          onClick={() => handlePickSchool(school)}
                          className={cn(
                            'inline-flex min-h-10 items-center gap-1.5 rounded-full border px-3.5 text-xs font-bold transition-all cursor-pointer',
                            active
                              ? 'border-[#059669] bg-[#059669] text-white shadow-xs'
                              : 'border-slate-200 bg-white text-slate-800 hover:border-[#059669] hover:bg-[#ECFDF5]'
                          )}
                        >
                          {active ? <Check className="h-3.5 w-3.5" /> : null}
                          {school.popularChipLabel ?? school.shortName}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Tìm kiếm 0ms tức thì không dấu trong 32 trường cục bộ (hanoi.ts) */}
                <div className="space-y-2">
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <Input
                      value={schoolSearch}
                      onChange={(e) => setSchoolSearch(e.target.value)}
                      placeholder="Gõ không dấu tên trường (VD: bach khoa, ngoai thuong, amsterdam)..."
                      className="pl-10"
                    />
                  </div>

                  <div className="max-h-48 space-y-1 overflow-y-auto rounded-2xl border border-slate-200/80 bg-[#F6F8FA] p-2">
                    {filteredSchools.length === 0 ? (
                      <div className="space-y-2 p-3 text-center text-xs text-slate-600">
                        <p>Không thấy trường của bạn? Chọn trực tiếp quận tại Hà Nội:</p>
                        <select
                          value={hanoiDistrict}
                          onChange={(e) => {
                            setSelectedSchoolSlug('');
                            setHanoiDistrict(e.target.value as HanoiDistrict);
                          }}
                          className="mx-auto flex min-h-10 w-full max-w-xs rounded-xl border border-slate-300 bg-white px-3 text-xs font-semibold"
                        >
                          {HANOI_DISTRICTS.map((d) => (
                            <option key={d} value={d}>
                              {HANOI_DISTRICT_LABELS[d]}
                            </option>
                          ))}
                        </select>
                      </div>
                    ) : (
                      filteredSchools.map((school) => {
                        const active = selectedSchoolSlug === school.slug;
                        return (
                          <button
                            key={school.slug}
                            type="button"
                            onClick={() => handlePickSchool(school)}
                            className={cn(
                              'flex min-h-11 w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-xs transition-colors cursor-pointer',
                              active
                                ? 'bg-[#ECFDF5] font-bold text-[#047857]'
                                : 'bg-white text-slate-700 hover:bg-slate-50'
                            )}
                          >
                            <span className="truncate">{school.name}</span>
                            <span className="shrink-0 text-[11px] text-slate-400">
                              {HANOI_DISTRICT_LABELS[school.district]}
                            </span>
                          </button>
                        );
                      })
                    )}
                  </div>
                </div>

                {/* SĐT tùy chọn (mã hóa AES-256) */}
                <div className="space-y-1.5">
                  <Label htmlFor="ob-phone">
                    Số điện thoại liên hệ (Tùy chọn • Ẩn công khai bằng AES-256)
                  </Label>
                  <Input
                    id="ob-phone"
                    type="tel"
                    value={rawPhone}
                    onChange={(e) => setRawPhone(e.target.value)}
                    placeholder="098xxxxxxx — chỉ mở khi chốt lịch hẹn xem đồ"
                  />
                </div>

                {/* Đồng ý điều khoản */}
                <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-slate-200/80 bg-[#F6F8FA] p-3 text-xs text-slate-700">
                  <input
                    type="checkbox"
                    checked={acceptTerms}
                    onChange={(e) => setAcceptTerms(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded border-slate-300 accent-[#059669]"
                  />
                  <span>
                    Tôi xác nhận mình từ đủ 16 tuổi trở lên và đồng ý với Điều khoản bảng tin cộng
                    đồng 100% phi lợi nhuận.
                  </span>
                </label>

                {/* Chân card luôn hiển thị trạng thái đã chọn + CTA chính */}
                <div className="space-y-2.5 border-t border-slate-100 pt-3">
                  <div className="flex items-center justify-between gap-2 rounded-xl bg-[#ECFDF5]/80 px-3.5 py-2 text-xs text-[#065F46]">
                    <span className="flex min-w-0 items-center gap-1.5 font-semibold">
                      <MapPin className="h-3.5 w-3.5 shrink-0 text-[#059669]" />
                      <span className="truncate">
                        {selectedSchool
                          ? selectedSchool.shortName
                          : HANOI_DISTRICT_LABELS[hanoiDistrict]}
                      </span>
                    </span>
                    <span className="shrink-0 text-[11px] text-[#047857]">
                      {HANOI_DISTRICT_LABELS[hanoiDistrict]}
                    </span>
                  </div>

                  <Button
                    type="submit"
                    size="lg"
                    className="w-full"
                    disabled={isPending || previewAgeTier === 'UNDER_16'}
                  >
                    Bắt đầu khám phá →
                  </Button>

                  <p className="text-center text-[11px] text-slate-500">
                    Xác thực <code>.edu.vn</code> sau để nhận Huy hiệu Sinh viên tự nguyện
                  </p>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </form>
      </div>

      {/* Thông báo quyền riêng tư tinh tế nằm ngoài card — không bao giờ đè lên chân card */}
      <p className="text-center text-[11px] text-slate-500">
        Thông tin của bạn được bảo vệ theo{' '}
        <Link href="/privacy" className="font-semibold text-[#047857] hover:underline">
          Chính sách Bảo vệ Dữ liệu Cá nhân 2025
        </Link>{' '}
        •{' '}
        <Link href="/terms" className="font-semibold text-[#047857] hover:underline">
          Điều khoản cộng đồng
        </Link>
      </p>
    </div>
  );
}
