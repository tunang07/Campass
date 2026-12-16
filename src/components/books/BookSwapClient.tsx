'use client';

import React, { useEffect, useMemo, useState, useTransition } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowLeft,
  ArrowLeftRight,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Loader2,
  MapPin,
  MessageSquare,
  Search,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import {
  ACADEMIC_TERM_LABELS,
  CURATED_FEATURED_BOOK_SENIORS,
  HANOI_UNIVERSITIES,
  getCourseByCode,
  getUniversityLabel,
  normalizeCourseCodeList,
  resolveCourseInputToCode,
  type FeaturedBookSeniorCardData,
  type HanoiUniversityCode,
} from '@/lib/constants/academics';
import { cn, formatReferencePriceVnd, getInitials } from '@/lib/utils';
import type { BookSwapMatchesResult } from '@/modules/books';
import { CourseCodeCombobox } from '@/components/books/CourseCodeCombobox';
import { MannerTempBadge } from '@/components/shared/MannerTempBadge';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/input';

interface QuickPreset {
  label: string;
  universityCode: HanoiUniversityCode;
  courses: string[];
}

const QUICK_PRESETS: readonly QuickPreset[] = [
  {
    label: 'HUST • Giải tích & Đại cương',
    universityCode: 'HUST',
    courses: ['MI1111', 'MI1141', 'PH1110', 'IT3011'],
  },
  {
    label: 'FPTU Hòa Lạc • Kỳ 1–3 SE',
    universityCode: 'FPTU',
    courses: ['PRF192', 'PRO192', 'CSD201', 'DBI202'],
  },
  {
    label: 'VNU / UET • CNTT',
    universityCode: 'VNU',
    courses: ['INT2204', 'MAT1093', 'INT2210'],
  },
  {
    label: 'NEU • Kinh tế đại cương',
    universityCode: 'NEU',
    courses: ['KHMI1101', 'KHMA1101', 'NLKT1101'],
  },
];

function buildFeaturedSeniorsForUniversity(
  universityCode: HanoiUniversityCode,
  realSeniors: readonly FeaturedBookSeniorCardData[]
): FeaturedBookSeniorCardData[] {
  const seenUsernames = new Set<string>();
  const picked: FeaturedBookSeniorCardData[] = [];

  const pushUnique = (item: FeaturedBookSeniorCardData) => {
    const key = item.username.toLowerCase();
    if (seenUsernames.has(key)) return;
    seenUsernames.add(key);
    picked.push(item);
  };

  // 1. Ưu tiên đàn anh thực tế trong DB thuộc trường đang chọn
  for (const s of realSeniors) {
    if (universityCode === 'OTHER' || s.universityCode === universityCode) {
      pushUnique(s);
      if (picked.length >= 4) return picked;
    }
  }

  // 2. Bổ sung đàn anh gợi ý đúng trường đang chọn để luôn đủ 3–4 thẻ (Kill Cold Start)
  for (const s of CURATED_FEATURED_BOOK_SENIORS) {
    if (universityCode === 'OTHER' || s.universityCode === universityCode) {
      pushUnique(s);
      if (picked.length >= 4) return picked;
    }
  }

  // 3. Nếu trường nhỏ có ít thẻ hơn 3, bổ sung thêm đàn anh thực tế / cụm trường gần nhất
  if (picked.length < 3) {
    for (const s of realSeniors) {
      pushUnique(s);
      if (picked.length >= 3) break;
    }
  }
  if (picked.length < 3) {
    for (const s of CURATED_FEATURED_BOOK_SENIORS) {
      pushUnique(s);
      if (picked.length >= 3) break;
    }
  }

  return picked.slice(0, 4);
}

function formatMatchProgressLabel(
  matchedCount: number,
  requestedCount: number
): string {
  const savedTrips = Math.max(0, matchedCount - 1);
  if (savedTrips > 0) {
    return `Khớp ${matchedCount}/${requestedCount} môn • Tiết kiệm ${savedTrips} lần đi lại`;
  }
  return `Khớp ${matchedCount}/${requestedCount} môn • Gom tại 1 điểm hẹn Safe-Spot`;
}

export function BookSwapClient({
  initialUniversityCode,
  initialNeededCodes,
  initialOfferingCodes,
  initialResult,
  realFeaturedSeniors = [],
}: {
  initialUniversityCode: HanoiUniversityCode;
  initialNeededCodes: string[];
  initialOfferingCodes: string[];
  initialResult: BookSwapMatchesResult | null;
  realFeaturedSeniors?: FeaturedBookSeniorCardData[];
}): React.JSX.Element {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  const [universityCode, setUniversityCode] = useState<HanoiUniversityCode>(
    initialUniversityCode
  );
  const [neededCodes, setNeededCodes] = useState<string[]>(initialNeededCodes);
  const [neededDraft, setNeededDraft] = useState('');
  const [offeringCodes, setOfferingCodes] =
    useState<string[]>(initialOfferingCodes);
  const [offeringDraft, setOfferingDraft] = useState('');
  const [showOfferingBox, setShowOfferingBox] = useState(
    initialOfferingCodes.length > 0
  );
  const [previewSenior, setPreviewSenior] =
    useState<FeaturedBookSeniorCardData | null>(null);

  const initialNeededKey = initialNeededCodes.join(',');
  const initialOfferingKey = initialOfferingCodes.join(',');

  useEffect(() => {
    setUniversityCode(initialUniversityCode);
    setNeededCodes(initialNeededKey ? initialNeededKey.split(',') : []);
    setOfferingCodes(initialOfferingKey ? initialOfferingKey.split(',') : []);
    if (initialOfferingKey) {
      setShowOfferingBox(true);
    }
  }, [initialUniversityCode, initialNeededKey, initialOfferingKey]);

  const navigateWithParams = (
    uni: HanoiUniversityCode,
    need: string[],
    offer: string[]
  ) => {
    const qs = new URLSearchParams();
    qs.set('uni', uni);
    if (need.length > 0) qs.set('need', need.join(','));
    if (offer.length > 0) qs.set('offer', offer.join(','));
    startTransition(() => {
      router.push(`/book-swap?${qs.toString()}`);
    });
  };

  const resetToDiscovery = () => {
    setNeededCodes([]);
    setNeededDraft('');
    setOfferingCodes([]);
    setOfferingDraft('');
    startTransition(() => {
      router.push(`/book-swap?uni=${universityCode}`);
    });
  };

  const resolveDraftList = (
    existing: string[],
    draft: string,
    uni: HanoiUniversityCode
  ): string[] => {
    const trimmed = draft.trim();
    if (!trimmed) return existing;
    const tokens = trimmed
      .split(/[,;\n]+/)
      .map((t) => resolveCourseInputToCode(t, uni))
      .filter((t): t is string => Boolean(t));
    return normalizeCourseCodeList([...existing, ...tokens], 10);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const finalNeed = resolveDraftList(
      neededCodes,
      neededDraft,
      universityCode
    );
    const finalOffer = resolveDraftList(
      offeringCodes,
      offeringDraft,
      universityCode
    );
    setNeededCodes(finalNeed);
    setNeededDraft('');
    setOfferingCodes(finalOffer);
    setOfferingDraft('');
    if (finalNeed.length === 0) return;
    navigateWithParams(universityCode, finalNeed, finalOffer);
  };

  const applyPreset = (preset: QuickPreset) => {
    setUniversityCode(preset.universityCode);
    setNeededCodes(preset.courses);
    setNeededDraft('');
    navigateWithParams(preset.universityCode, preset.courses, offeringCodes);
  };

  const addSingleCourseFromCard = (
    code: string,
    cardUni: HanoiUniversityCode
  ) => {
    const targetUni = universityCode === 'OTHER' ? cardUni : universityCode;
    if (universityCode === 'OTHER' && cardUni !== 'OTHER') {
      setUniversityCode(cardUni);
    }
    const merged = normalizeCourseCodeList([...neededCodes, code], 10);
    setNeededCodes(merged);
    if (targetUni !== universityCode) {
      setUniversityCode(targetUni);
    }
  };

  const searchWithSeniorCourses = (senior: FeaturedBookSeniorCardData) => {
    setPreviewSenior(null);
    setUniversityCode(senior.universityCode);
    setNeededCodes(senior.highlightedCourseCodes);
    setNeededDraft('');
    navigateWithParams(
      senior.universityCode,
      senior.highlightedCourseCodes,
      offeringCodes
    );
  };

  const featuredSeniors = useMemo(
    () => buildFeaturedSeniorsForUniversity(universityCode, realFeaturedSeniors),
    [universityCode, realFeaturedSeniors]
  );

  const canSubmit =
    neededCodes.length > 0 ||
    Boolean(resolveCourseInputToCode(neededDraft, universityCode));

  const activeSectionKey = initialResult
    ? `results-${initialResult.universityCode ?? 'none'}-${initialResult.neededCourseCodes.join('-')}`
    : `discovery-${universityCode}`;

  return (
    <div className="space-y-6">
      {/* Form gom sách theo mã môn */}
      <form
        onSubmit={handleSubmit}
        className="surface-card space-y-4 rounded-xl p-4 sm:p-5"
      >
        {/* Hàng chip chọn nhanh bộ môn phổ biến theo từng trường */}
        <div className="space-y-2">
          <p className="text-xs font-semibold text-[#57534E]">
            Chọn nhanh bộ môn phổ biến:
          </p>
          <div className="flex flex-wrap gap-1.5">
            {QUICK_PRESETS.map((preset) => {
              const isPresetActive =
                universityCode === preset.universityCode &&
                preset.courses.length === neededCodes.length &&
                preset.courses.every((c) => neededCodes.includes(c));

              return (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => applyPreset(preset)}
                  className={cn(
                    'inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition-colors',
                    isPresetActive
                      ? 'border-[#065F46] bg-[#ECFDF5] text-[#065F46]'
                      : 'border-[#E7E5E0] bg-[#FAF9F6] text-[#57534E] hover:border-[#065F46]/40 hover:bg-[#ECFDF5]/60 hover:text-[#065F46]'
                  )}
                >
                  <Sparkles className="h-3 w-3 shrink-0 text-[#065F46]" />
                  <span>{preset.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-[minmax(0,220px)_minmax(0,1fr)]">
          <div className="space-y-1.5">
            <Label htmlFor="swap-uni" className="text-xs text-[#57534E]">
              Trường Đại học
            </Label>
            <select
              id="swap-uni"
              value={universityCode}
              onChange={(e) =>
                setUniversityCode(e.target.value as HanoiUniversityCode)
              }
              className="flex h-11 w-full rounded-xl border border-[#D6D3CD] bg-white px-3 text-sm font-medium text-[#1C1917] transition-colors hover:border-[#A8A29E] focus:border-[#065F46] focus:ring-2 focus:ring-[#065F46]/15 focus:outline-none"
            >
              {HANOI_UNIVERSITIES.map((u) => (
                <option key={u.code} value={u.code}>
                  {u.shortName}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <Label htmlFor="swap-need" className="text-xs text-[#57534E]">
                Môn học kỳ tới bạn cần
              </Label>
              <span className="text-[11px] font-medium text-[#78716C] tabular-nums">
                {neededCodes.length}/10 môn
              </span>
            </div>

            <CourseCodeCombobox
              id="swap-need"
              universityCode={universityCode}
              selectedCodes={neededCodes}
              onChangeSelectedCodes={setNeededCodes}
              draft={neededDraft}
              onDraftChange={setNeededDraft}
              maxCourses={10}
              placeholder="Gõ tên môn (Giải tích 1), tiếng lóng (gt1) hoặc mã môn (MI1111)..."
              chipTone="emerald"
              ariaLabel="Môn học kỳ tới bạn cần"
            />
          </div>
        </div>

        {/* Tùy chọn đổi chéo 1-1 */}
        <div className="border-t border-[#F0EEE9] pt-3">
          {!showOfferingBox ? (
            <button
              type="button"
              onClick={() => setShowOfferingBox(true)}
              className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-medium text-[#065F46] hover:underline"
            >
              <ArrowLeftRight className="h-3.5 w-3.5" />
              Bạn có sách kỳ cũ muốn đổi chéo 1-1? Chọn thêm môn đang có
            </button>
          ) : (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <Label htmlFor="swap-offer" className="text-xs text-[#57534E]">
                  Môn kỳ cũ bạn đang có để đổi chéo 1-1 (tùy chọn)
                </Label>
                <span className="text-[11px] font-medium text-[#78716C] tabular-nums">
                  {offeringCodes.length}/10 môn
                </span>
              </div>
              <CourseCodeCombobox
                id="swap-offer"
                universityCode={universityCode}
                selectedCodes={offeringCodes}
                onChangeSelectedCodes={setOfferingCodes}
                draft={offeringDraft}
                onDraftChange={setOfferingDraft}
                maxCourses={10}
                placeholder="VD: Giải tích 2, pro192, MI1121..."
                chipPrefix="Đổi:"
                chipTone="stone"
                ariaLabel="Môn kỳ cũ bạn đang có để đổi chéo 1-1"
              />
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <p className="text-[11px] text-[#78716C]">
            Gõ tên môn, tiếng lóng (gt1, dstt, ctdl...) hoặc mã môn đều khớp — ưu tiên gom từ 1 đàn anh tại Safe-Spot.
          </p>
          <Button
            type="submit"
            disabled={!canSubmit || isPending}
            className="bg-[#065F46] text-white shadow-[0_1px_2px_rgba(6,95,70,0.2)] hover:bg-[#047857]"
          >
            {isPending ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Search className="h-4 w-4" />
            )}
            Tìm đàn anh gom sách
          </Button>
        </div>
      </form>

      {/* Khu vực nội dung bên dưới: mượt mà chuyển giữa Gợi ý đàn anh <-> Kết quả khớp */}
      <AnimatePresence mode="wait">
        <motion.div
          key={activeSectionKey}
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: isPending ? 0.65 : 1, y: 0 }}
          exit={{ opacity: 0, y: -6 }}
          transition={{ duration: 0.18, ease: 'easeOut' }}
        >
          {initialResult ? (
            initialResult.sellerBundles.length === 0 ? (
              <div className="surface-card flex flex-col items-center gap-3 rounded-xl p-8 text-center">
                <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-[#F5F4F0] text-[#57534E]">
                  <BookOpen className="h-6 w-6" />
                </span>
                <div className="max-w-md space-y-1">
                  <p className="text-sm font-semibold text-[#1C1917]">
                    Chưa có đàn anh nào đang đăng đúng các mã môn này tại{' '}
                    {getUniversityLabel(
                      initialResult.universityCode ?? universityCode
                    )}
                  </p>
                  <p className="text-xs leading-relaxed text-[#57534E]">
                    Bạn có thể đăng tin lên Bảng tin Cần tìm để anh chị khóa trên chủ động chào sách ngay cho bạn, hoặc quay lại xem các tủ sách đang mở.
                  </p>
                </div>
                <div className="flex flex-wrap justify-center gap-2 pt-1">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={resetToDiscovery}
                    className="border-[#D6D3CD] bg-white text-[#1C1917] hover:bg-[#F5F4F0]"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" />
                    Xem đàn anh đang sẵn sách
                  </Button>
                  <Button
                    asChild
                    size="sm"
                    variant="outline"
                    className="border-[#065F46]/30 bg-[#ECFDF5] text-[#065F46] hover:bg-[#D1FAE5]"
                  >
                    <Link href="/wanted">Đăng tin cần tìm sách</Link>
                  </Button>
                  <Button
                    asChild
                    size="sm"
                    variant="outline"
                    className="border-[#D6D3CD] bg-white text-[#1C1917] hover:bg-[#F5F4F0]"
                  >
                    <Link href="/sell">Đăng pass sách của bạn</Link>
                  </Button>
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-sm font-semibold text-[#1C1917]">
                      Tìm thấy {initialResult.sellerBundles.length} đàn anh có sách khớp (
                      {initialResult.totalMatchedListings} cuốn)
                    </p>
                    {initialResult.mutualSwaps.length > 0 ? (
                      <Badge variant="default" className="gap-1">
                        <ArrowLeftRight className="h-3 w-3" />
                        {initialResult.mutualSwaps.length} khớp đổi chéo 1-1!
                      </Badge>
                    ) : null}
                  </div>
                  <button
                    type="button"
                    onClick={resetToDiscovery}
                    className="inline-flex cursor-pointer items-center gap-1 text-xs font-medium text-[#57534E] transition-colors hover:text-[#065F46]"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" />
                    Xem đàn anh sẵn nhiều sách
                  </button>
                </div>

                <div className="space-y-4">
                  {initialResult.sellerBundles.map((bundle) => {
                    const firstListing = bundle.listings[0];
                    const matchPct =
                      bundle.requestedCoursesCount > 0
                        ? Math.round(
                            (bundle.matchedCoursesCount /
                              bundle.requestedCoursesCount) *
                              100
                          )
                        : 0;
                    const progressText = formatMatchProgressLabel(
                      bundle.matchedCoursesCount,
                      bundle.requestedCoursesCount
                    );

                    return (
                      <article
                        key={bundle.seller.id}
                        className={cn(
                          'surface-card space-y-3.5 rounded-xl p-4 sm:p-5',
                          bundle.hasMutualSwap &&
                            'border-[#A7F3D0] ring-1 ring-[#A7F3D0]'
                        )}
                      >
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div className="space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <Link
                                href={`/u/${bundle.seller.username.toLowerCase()}`}
                                className="text-sm font-bold text-[#1C1917] hover:text-[#065F46]"
                              >
                                {bundle.seller.fullName}
                              </Link>
                              <MannerTempBadge
                                celsius={bundle.seller.mannerTempCelsius}
                                size="xs"
                              />
                              {bundle.seller.isEduVerified ? (
                                <span className="inline-flex items-center gap-0.5 rounded-md border border-[#A7F3D0] bg-[#ECFDF5] px-1.5 py-0.5 text-[11px] font-medium text-[#065F46]">
                                  <ShieldCheck className="h-3 w-3" />
                                  .edu.vn
                                </span>
                              ) : null}
                              {bundle.hasMutualSwap ? (
                                <Badge variant="default" className="gap-1">
                                  <ArrowLeftRight className="h-3 w-3" />
                                  {bundle.mutualBadgeLabel}
                                </Badge>
                              ) : null}
                            </div>

                            <p className="flex items-center gap-1.5 text-xs font-medium text-[#57534E]">
                              <MapPin className="h-3.5 w-3.5 shrink-0 text-[#065F46]" />
                              <span>{bundle.summaryLabel}</span>
                            </p>

                            {bundle.hasMutualSwap ? (
                              <p className="text-xs text-[#57534E]">
                                Đàn anh này cũng đang tìm mã môn:{' '}
                                <strong className="font-mono text-[#1C1917]">
                                  {bundle.mutualWantedCourses.join(', ')}
                                </strong>
                              </p>
                            ) : null}
                          </div>

                          <div className="flex items-center gap-2.5">
                            <div className="text-right tabular-nums">
                              <p className="text-[11px] text-[#78716C]">
                                Ước tính gom {bundle.matchedCoursesCount} cuốn
                              </p>
                              <p className="text-base font-bold text-[#1C1917]">
                                {bundle.totalPriceVnd === 0
                                  ? '0đ • Tặng'
                                  : formatReferencePriceVnd(
                                      bundle.totalPriceVnd,
                                      false
                                    )}
                              </p>
                            </div>
                            {firstListing ? (
                              <Button
                                asChild
                                size="sm"
                                variant="outline"
                                className="border-[#065F46]/30 bg-[#ECFDF5] font-semibold text-[#065F46] hover:bg-[#065F46] hover:text-white"
                              >
                                <Link
                                  href={`/messages?listingId=${firstListing.id}`}
                                >
                                  <MessageSquare className="h-3.5 w-3.5" />
                                  Nhắn gom luôn
                                </Link>
                              </Button>
                            ) : null}
                          </div>
                        </div>

                        {/* Thanh tiến độ khớp môn & tiết kiệm số lần đi lại */}
                        <div className="space-y-1.5 rounded-lg border border-[#E7E5E0] bg-[#FAF9F6] px-3 py-2.5">
                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                            <span className="inline-flex items-center gap-1.5 font-semibold text-[#065F46] tabular-nums">
                              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                              {progressText}
                            </span>
                            {bundle.missingCourseCodes.length > 0 ? (
                              <span className="text-[11px] text-[#78716C]">
                                Còn thiếu:{' '}
                                <span className="font-mono font-medium text-[#57534E]">
                                  {bundle.missingCourseCodes.join(', ')}
                                </span>
                              </span>
                            ) : (
                              <span className="text-[11px] font-semibold text-[#065F46]">
                                Đủ trọn bộ 100%
                              </span>
                            )}
                          </div>
                          <div
                            role="progressbar"
                            aria-valuenow={matchPct}
                            aria-valuemin={0}
                            aria-valuemax={100}
                            aria-label={progressText}
                            className="h-2 w-full overflow-hidden rounded-full bg-[#EFECE6]"
                          >
                            <div
                              className="h-full rounded-full bg-[#065F46] transition-all duration-300"
                              style={{
                                width: `${Math.max(matchPct, 12)}%`,
                              }}
                            />
                          </div>
                        </div>

                        <div className="grid gap-2 sm:grid-cols-2">
                          {bundle.listings.map((item) => (
                            <Link
                              key={item.id}
                              href={`/items/${item.slug}`}
                              className="flex items-center justify-between gap-3 rounded-lg border border-[#E7E5E0] bg-[#FAF9F6]/70 p-2.5 transition-colors hover:border-[#A7F3D0] hover:bg-[#ECFDF5]/40"
                            >
                              <div className="min-w-0 flex-1 space-y-0.5">
                                <div className="flex items-center gap-1.5">
                                  <span className="rounded bg-[#1C1917] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-white">
                                    {item.courseCode}
                                  </span>
                                  {item.academicTerm ? (
                                    <span className="text-[10px] text-[#78716C]">
                                      {ACADEMIC_TERM_LABELS[item.academicTerm]}
                                    </span>
                                  ) : null}
                                </div>
                                <p className="truncate text-xs font-semibold text-[#1C1917]">
                                  {item.title}
                                </p>
                                <p className="truncate text-[11px] text-[#78716C]">
                                  {item.landmarkShortName}
                                </p>
                              </div>
                              <span className="shrink-0 text-xs font-bold text-[#065F46] tabular-nums">
                                {item.isGiveaway || item.priceVnd <= 0
                                  ? '0đ • Tặng'
                                  : formatReferencePriceVnd(
                                      item.priceVnd,
                                      false
                                    )}
                              </span>
                            </Link>
                          ))}
                        </div>
                      </article>
                    );
                  })}
                </div>
              </div>
            )
          ) : (
            /* Kill Cold Start: Đàn anh đang sẵn nhiều sách kỳ này */
            <section className="space-y-3.5">
              <div className="flex flex-wrap items-end justify-between gap-2">
                <div className="space-y-0.5">
                  <h2 className="text-base font-bold tracking-tight text-[#1C1917] sm:text-lg">
                    Đàn anh đang sẵn nhiều sách kỳ này
                  </h2>
                  <p className="text-xs text-[#57534E]">
                    Gợi ý tủ sách nổi bật tại{' '}
                    <strong className="font-semibold text-[#1C1917]">
                      {getUniversityLabel(universityCode)}
                    </strong>{' '}
                    — bấm vào mã môn để thêm nhanh hoặc xem trọn tủ sách.
                  </p>
                </div>
                <span className="text-[11px] font-medium text-[#78716C]">
                  {featuredSeniors.length} tủ sách nổi bật
                </span>
              </div>

              <div className="grid gap-3.5 sm:grid-cols-2">
                {featuredSeniors.map((senior) => (
                  <article
                    key={senior.id}
                    className="surface-card surface-card-hover flex flex-col justify-between gap-3.5 rounded-xl p-4"
                  >
                    <div className="space-y-3">
                      <div className="flex items-start justify-between gap-2.5">
                        <div className="flex min-w-0 items-center gap-2.5">
                          <Avatar className="h-10 w-10 shrink-0 border border-[#E7E5E0]">
                            {senior.avatarUrl ? (
                              <AvatarImage
                                src={senior.avatarUrl}
                                alt={senior.fullName}
                              />
                            ) : null}
                            <AvatarFallback className="bg-[#F5F4F0] text-xs font-semibold text-[#1C1917]">
                              {getInitials(senior.fullName)}
                            </AvatarFallback>
                          </Avatar>

                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <h3 className="truncate text-sm font-semibold text-[#1C1917]">
                                {senior.fullName}
                              </h3>
                              {senior.isEduVerified ? (
                                <span className="inline-flex shrink-0 items-center gap-0.5 rounded-md border border-[#A7F3D0] bg-[#ECFDF5] px-1.5 py-0.5 text-[10px] font-semibold text-[#065F46]">
                                  <ShieldCheck className="h-3 w-3" />
                                  .edu.vn
                                </span>
                              ) : null}
                            </div>
                            <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-[#78716C]">
                              <span className="truncate">
                                {senior.cohortLabel}
                              </span>
                              <span>•</span>
                              <MannerTempBadge
                                celsius={senior.mannerTempCelsius}
                                size="xs"
                              />
                            </div>
                          </div>
                        </div>

                        <span className="inline-flex shrink-0 items-center gap-1 rounded-md border border-[#E7E5E0] bg-[#FAF9F6] px-2 py-0.5 text-[11px] font-semibold text-[#1C1917] tabular-nums">
                          <BookOpen className="h-3 w-3 text-[#065F46]" />
                          {senior.booksCount} cuốn
                        </span>
                      </div>

                      {/* 3–4 mã môn nổi bật */}
                      <div className="flex flex-wrap gap-1.5">
                        {senior.highlightedCourseCodes.slice(0, 4).map((code) => {
                          const courseInfo = getCourseByCode(
                            code,
                            senior.universityCode
                          );
                          const isSelected = neededCodes.includes(code);
                          return (
                            <button
                              key={code}
                              type="button"
                              onClick={() =>
                                addSingleCourseFromCard(
                                  code,
                                  senior.universityCode
                                )
                              }
                              title={
                                courseInfo
                                  ? `Thêm ${code} — ${courseInfo.name}`
                                  : `Thêm mã môn ${code}`
                              }
                              className={cn(
                                'inline-flex cursor-pointer items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] transition-colors',
                                isSelected
                                  ? 'border-[#065F46] bg-[#ECFDF5] font-semibold text-[#065F46]'
                                  : 'border-[#E7E5E0] bg-[#FAF9F6] text-[#1C1917] hover:border-[#A7F3D0] hover:bg-[#ECFDF5]/60'
                              )}
                            >
                              <span className="font-mono font-semibold">
                                {code}
                              </span>
                              {courseInfo ? (
                                <span className="max-w-[110px] truncate text-[#57534E]">
                                  {courseInfo.name}
                                </span>
                              ) : null}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2 border-t border-[#F0EEE9] pt-3">
                      <p className="flex min-w-0 items-center gap-1 text-xs text-[#57534E]">
                        <MapPin className="h-3.5 w-3.5 shrink-0 text-[#065F46]" />
                        <span className="truncate">
                          {senior.safeSpotShortName}
                        </span>
                      </p>

                      {senior.profileHref ? (
                        <Button
                          asChild
                          size="sm"
                          variant="outline"
                          className="h-8 min-h-8 shrink-0 border-[#D6D3CD] bg-white px-2.5 text-xs font-medium text-[#1C1917] hover:border-[#065F46] hover:bg-[#F0FDF4] hover:text-[#065F46]"
                        >
                          <Link href={senior.profileHref}>
                            Xem tủ sách
                            <ArrowRight className="h-3 w-3" />
                          </Link>
                        </Button>
                      ) : (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => setPreviewSenior(senior)}
                          className="h-8 min-h-8 shrink-0 border-[#D6D3CD] bg-white px-2.5 text-xs font-medium text-[#1C1917] hover:border-[#065F46] hover:bg-[#F0FDF4] hover:text-[#065F46]"
                        >
                          Xem tủ sách
                          <ArrowRight className="h-3 w-3" />
                        </Button>
                      )}
                    </div>
                  </article>
                ))}
              </div>
            </section>
          )}
        </motion.div>
      </AnimatePresence>

      {/* Dialog xem nhanh tủ sách của đàn anh gợi ý */}
      <Dialog
        open={Boolean(previewSenior)}
        onOpenChange={(open) => {
          if (!open) setPreviewSenior(null);
        }}
      >
        <DialogContent className="border-[#E7E5E0] bg-white sm:max-w-md">
          {previewSenior ? (
            <>
              <DialogHeader>
                <div className="flex items-center gap-2.5">
                  <Avatar className="h-10 w-10 border border-[#E7E5E0]">
                    <AvatarFallback className="bg-[#F5F4F0] text-xs font-semibold text-[#1C1917]">
                      {getInitials(previewSenior.fullName)}
                    </AvatarFallback>
                  </Avatar>
                  <div>
                    <DialogTitle className="flex flex-wrap items-center gap-1.5 text-base text-[#1C1917]">
                      <span>{previewSenior.fullName}</span>
                      {previewSenior.isEduVerified ? (
                        <span className="inline-flex items-center gap-0.5 rounded-md border border-[#A7F3D0] bg-[#ECFDF5] px-1.5 py-0.5 text-[10px] font-semibold text-[#065F46]">
                          <ShieldCheck className="h-3 w-3" />
                          .edu.vn
                        </span>
                      ) : null}
                    </DialogTitle>
                    <DialogDescription className="text-xs text-[#57534E]">
                      {previewSenior.cohortLabel} •{' '}
                      {previewSenior.universityShortName}
                    </DialogDescription>
                  </div>
                </div>
              </DialogHeader>

              <div className="space-y-3">
                <div className="flex items-start gap-2 rounded-lg border border-[#E7E5E0] bg-[#FAF9F6] p-3 text-xs text-[#57534E]">
                  <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#065F46]" />
                  <div>
                    <p className="font-semibold text-[#1C1917]">
                      Điểm hẹn Safe-Spot: {previewSenior.safeSpotShortName}
                    </p>
                    <p className="mt-0.5 text-[11px] text-[#78716C]">
                      {previewSenior.safeSpotHint}
                    </p>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <p className="text-xs font-semibold text-[#1C1917]">
                    Các môn nổi bật trong tủ ({previewSenior.booksCount} cuốn):
                  </p>
                  <div className="space-y-1.5">
                    {previewSenior.highlightedCourseCodes.map((code) => {
                      const info = getCourseByCode(
                        code,
                        previewSenior.universityCode
                      );
                      return (
                        <div
                          key={code}
                          className="flex items-center justify-between gap-2 rounded-lg border border-[#E7E5E0] bg-white px-3 py-2 text-xs"
                        >
                          <div className="flex min-w-0 items-center gap-2">
                            <span className="rounded bg-[#1C1917] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-white">
                              {code}
                            </span>
                            <span className="truncate font-medium text-[#1C1917]">
                              {info?.name ?? `Giáo trình học phần ${code}`}
                            </span>
                          </div>
                          {info?.termHint ? (
                            <span className="shrink-0 text-[11px] text-[#78716C]">
                              {info.termHint}
                            </span>
                          ) : null}
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>

              <DialogFooter className="gap-2 pt-1">
                <Button
                  asChild
                  size="sm"
                  variant="outline"
                  className="border-[#D6D3CD] bg-white text-[#1C1917] hover:bg-[#F5F4F0]"
                >
                  <Link href="/wanted">Đăng tin cần tìm</Link>
                </Button>
                <Button
                  type="button"
                  size="sm"
                  onClick={() => searchWithSeniorCourses(previewSenior)}
                  className="bg-[#065F46] text-white hover:bg-[#047857]"
                >
                  <Search className="h-3.5 w-3.5" />
                  Gom bộ mã môn này ngay
                </Button>
              </DialogFooter>
            </>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
