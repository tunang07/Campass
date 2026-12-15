'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ArrowLeftRight,
  BookOpen,
  MapPin,
  MessageSquare,
  Plus,
  Search,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import {
  ACADEMIC_TERM_LABELS,
  HANOI_UNIVERSITIES,
  normalizeCourseCode,
  normalizeCourseCodeList,
  type HanoiUniversityCode,
} from '@/lib/constants/academics';
import { cn, formatReferencePriceVnd } from '@/lib/utils';
import type { BookSwapMatchesResult } from '@/modules/books';
import { MannerTempBadge } from '@/components/shared/MannerTempBadge';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input, Label } from '@/components/ui/input';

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

export function BookSwapClient({
  initialUniversityCode,
  initialNeededCodes,
  initialOfferingCodes,
  initialResult,
}: {
  initialUniversityCode: HanoiUniversityCode;
  initialNeededCodes: string[];
  initialOfferingCodes: string[];
  initialResult: BookSwapMatchesResult | null;
}): React.JSX.Element {
  const router = useRouter();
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

  const navigateWithParams = (
    uni: HanoiUniversityCode,
    need: string[],
    offer: string[]
  ) => {
    const qs = new URLSearchParams();
    qs.set('uni', uni);
    if (need.length > 0) qs.set('need', need.join(','));
    if (offer.length > 0) qs.set('offer', offer.join(','));
    router.push(`/book-swap?${qs.toString()}`);
  };

  const addNeededCode = (raw: string) => {
    const merged = normalizeCourseCodeList([...neededCodes, raw], 10);
    setNeededCodes(merged);
    setNeededDraft('');
  };

  const addOfferingCode = (raw: string) => {
    const merged = normalizeCourseCodeList([...offeringCodes, raw], 10);
    setOfferingCodes(merged);
    setOfferingDraft('');
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const finalNeed = normalizeCourseCodeList(
      neededDraft.trim() ? [...neededCodes, neededDraft] : neededCodes,
      10
    );
    const finalOffer = normalizeCourseCodeList(
      offeringDraft.trim() ? [...offeringCodes, offeringDraft] : offeringCodes,
      10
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

  return (
    <div className="space-y-6">
      {/* Form gom sách theo mã môn */}
      <form
        onSubmit={handleSubmit}
        className="surface-card space-y-4 rounded-xl p-4 sm:p-5"
      >
        {/* Nút mẫu nhanh cho HUST / FPTU / VNU / NEU */}
        <div className="space-y-1.5">
          <p className="text-xs font-semibold text-slate-700">
            Chọn nhanh bộ môn phổ biến:
          </p>
          <div className="flex flex-wrap gap-1.5">
            {QUICK_PRESETS.map((preset) => (
              <button
                key={preset.label}
                type="button"
                onClick={() => applyPreset(preset)}
                className="inline-flex h-8 items-center gap-1 rounded-full border border-emerald-200 bg-[#ECFDF5] px-3 text-xs font-medium text-[#047857] transition-colors hover:bg-emerald-100 cursor-pointer"
              >
                <Sparkles className="h-3 w-3" />
                {preset.label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-[minmax(0,220px)_minmax(0,1fr)]">
          <div className="space-y-1.5">
            <Label htmlFor="swap-uni" className="text-xs">
              Trường Đại học
            </Label>
            <select
              id="swap-uni"
              value={universityCode}
              onChange={(e) =>
                setUniversityCode(e.target.value as HanoiUniversityCode)
              }
              className="flex h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm font-medium text-slate-900 focus:border-[#047857] focus:outline-none"
            >
              {HANOI_UNIVERSITIES.map((u) => (
                <option key={u.code} value={u.code}>
                  {u.shortName}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="swap-need" className="text-xs">
              Mã môn kỳ tới bạn cần (tối đa 10 mã, cách nhau bởi dấu phẩy)
            </Label>
            <div className="flex gap-2">
              <Input
                id="swap-need"
                value={neededDraft}
                onChange={(e) => setNeededDraft(e.target.value.toUpperCase())}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ',') {
                    e.preventDefault();
                    if (neededDraft.trim()) addNeededCode(neededDraft);
                  }
                }}
                placeholder="VD: MI1111, IT3011, PRF192..."
                className="font-mono uppercase"
              />
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  if (neededDraft.trim()) addNeededCode(neededDraft);
                }}
                className="shrink-0"
              >
                <Plus className="h-4 w-4" />
                Thêm
              </Button>
            </div>

            {neededCodes.length > 0 ? (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {neededCodes.map((code) => (
                  <span
                    key={code}
                    className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-[#ECFDF5] px-2 py-0.5 font-mono text-xs font-semibold text-[#047857]"
                  >
                    {code}
                    <button
                      type="button"
                      aria-label={`Xóa mã môn ${code}`}
                      onClick={() =>
                        setNeededCodes((prev) => prev.filter((c) => c !== code))
                      }
                      className="text-emerald-700 hover:text-emerald-950 cursor-pointer"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </span>
                ))}
              </div>
            ) : null}
          </div>
        </div>

        {/* Tùy chọn đổi chéo 1-1 */}
        <div className="border-t border-slate-100 pt-3">
          {!showOfferingBox ? (
            <button
              type="button"
              onClick={() => setShowOfferingBox(true)}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[#047857] hover:underline cursor-pointer"
            >
              <ArrowLeftRight className="h-3.5 w-3.5" />
              Bạn có sách kỳ cũ muốn đổi chéo 1-1? Nhập thêm mã môn đang có
            </button>
          ) : (
            <div className="space-y-1.5">
              <Label htmlFor="swap-offer" className="text-xs">
                Mã môn kỳ cũ bạn đang có để đổi chéo 1-1 (tùy chọn)
              </Label>
              <div className="flex gap-2">
                <Input
                  id="swap-offer"
                  value={offeringDraft}
                  onChange={(e) =>
                    setOfferingDraft(e.target.value.toUpperCase())
                  }
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ',') {
                      e.preventDefault();
                      if (offeringDraft.trim()) addOfferingCode(offeringDraft);
                    }
                  }}
                  placeholder="VD: MI1121, PRO192..."
                  className="font-mono uppercase"
                />
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    if (offeringDraft.trim()) addOfferingCode(offeringDraft);
                  }}
                  className="shrink-0"
                >
                  <Plus className="h-4 w-4" />
                  Thêm
                </Button>
              </div>
              {offeringCodes.length > 0 ? (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {offeringCodes.map((code) => (
                    <span
                      key={code}
                      className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-100 px-2 py-0.5 font-mono text-xs font-semibold text-slate-800"
                    >
                      Đổi: {code}
                      <button
                        type="button"
                        aria-label={`Xóa mã môn đổi ${code}`}
                        onClick={() =>
                          setOfferingCodes((prev) =>
                            prev.filter((c) => c !== code)
                          )
                        }
                        className="text-slate-500 hover:text-slate-900 cursor-pointer"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </span>
                  ))}
                </div>
              ) : null}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <p className="text-[11px] text-slate-500">
            Ưu tiên đàn anh có nhiều cuốn khớp nhất trong 1 lần hẹn gặp tại Safe-Spot.
          </p>
          <Button
            type="submit"
            disabled={
              neededCodes.length === 0 &&
              !normalizeCourseCode(neededDraft)
            }
          >
            <Search className="h-4 w-4" />
            Tìm đàn anh gom sách
          </Button>
        </div>
      </form>

      {/* Kết quả */}
      {initialResult ? (
        initialResult.sellerBundles.length === 0 ? (
          <div className="surface-card flex flex-col items-center gap-3 rounded-xl p-8 text-center">
            <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-slate-100 text-slate-500">
              <BookOpen className="h-6 w-6" />
            </span>
            <div className="max-w-md space-y-1">
              <p className="text-sm font-semibold text-slate-900">
                Chưa có đàn anh nào đang đăng đúng các mã môn này
              </p>
              <p className="text-xs leading-relaxed text-slate-600">
                Bạn có thể đăng yêu cầu lên Bảng tin Cần tìm gấp để các anh chị khóa trên chào sách ngay cho bạn.
              </p>
            </div>
            <div className="flex flex-wrap justify-center gap-2 pt-1">
              <Button asChild size="sm">
                <Link href="/wanted">Đăng tin cần tìm sách</Link>
              </Button>
              <Button asChild size="sm" variant="outline">
                <Link href="/sell">Đăng pass sách của bạn</Link>
              </Button>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-semibold text-slate-900">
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

            <div className="space-y-4">
              {initialResult.sellerBundles.map((bundle) => {
                const firstListing = bundle.listings[0];
                return (
                  <article
                    key={bundle.seller.id}
                    className={cn(
                      'surface-card space-y-3 rounded-xl p-4 sm:p-5',
                      bundle.hasMutualSwap &&
                        'border-emerald-300 ring-1 ring-emerald-200'
                    )}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <Link
                            href={`/u/${bundle.seller.username.toLowerCase()}`}
                            className="text-sm font-bold text-slate-900 hover:text-[#047857]"
                          >
                            {bundle.seller.fullName}
                          </Link>
                          <MannerTempBadge
                            celsius={bundle.seller.mannerTempCelsius}
                            size="xs"
                          />
                          {bundle.seller.isEduVerified ? (
                            <span className="inline-flex items-center gap-0.5 text-[11px] font-medium text-[#047857]">
                              <ShieldCheck className="h-3.5 w-3.5" />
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

                        <p className="flex items-center gap-1.5 text-xs font-medium text-[#047857]">
                          <MapPin className="h-3.5 w-3.5 shrink-0" />
                          <span>{bundle.summaryLabel}</span>
                        </p>

                        {bundle.hasMutualSwap ? (
                          <p className="text-xs text-slate-600">
                            Đàn anh này cũng đang tìm mã môn:{' '}
                            <strong className="font-mono text-slate-900">
                              {bundle.mutualWantedCourses.join(', ')}
                            </strong>
                          </p>
                        ) : null}
                      </div>

                      <div className="flex items-center gap-2.5">
                        <div className="text-right tabular-nums">
                          <p className="text-[11px] text-slate-500">
                            Ước tính gom {bundle.matchedCoursesCount} cuốn
                          </p>
                          <p className="text-base font-bold text-slate-900">
                            {bundle.totalPriceVnd === 0
                              ? '0đ • Tặng'
                              : formatReferencePriceVnd(
                                  bundle.totalPriceVnd,
                                  false
                                )}
                          </p>
                        </div>
                        {firstListing ? (
                          <Button asChild size="sm">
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

                    <div className="grid gap-2 sm:grid-cols-2">
                      {bundle.listings.map((item) => (
                        <Link
                          key={item.id}
                          href={`/items/${item.slug}`}
                          className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50/70 p-2.5 transition-colors hover:border-emerald-300 hover:bg-[#ECFDF5]/40"
                        >
                          <div className="min-w-0 flex-1 space-y-0.5">
                            <div className="flex items-center gap-1.5">
                              <span className="rounded bg-slate-900 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-white">
                                {item.courseCode}
                              </span>
                              {item.academicTerm ? (
                                <span className="text-[10px] text-slate-500">
                                  {ACADEMIC_TERM_LABELS[item.academicTerm]}
                                </span>
                              ) : null}
                            </div>
                            <p className="truncate text-xs font-semibold text-slate-900">
                              {item.title}
                            </p>
                            <p className="truncate text-[11px] text-slate-500">
                              {item.landmarkShortName}
                            </p>
                          </div>
                          <span className="shrink-0 text-xs font-bold text-[#047857] tabular-nums">
                            {item.isGiveaway || item.priceVnd <= 0
                              ? '0đ • Tặng'
                              : formatReferencePriceVnd(item.priceVnd, false)}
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
        <div className="surface-card rounded-xl p-6 text-center text-xs text-slate-600">
          Chọn trường và bấm 1 bộ môn mẫu ở trên (hoặc gõ mã học phần kỳ tới của bạn) để ghép cặp đàn anh đang có nhiều sách nhất.
        </div>
      )}
    </div>
  );
}
