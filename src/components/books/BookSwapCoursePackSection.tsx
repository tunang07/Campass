'use client';

import React from 'react';
import Link from 'next/link';
import { ArrowRight, BookOpen, MapPin, ShieldCheck } from 'lucide-react';
import {
  getCourseByCode,
  getUniversityLabel,
  type FeaturedBookSeniorCardData,
  type HanoiUniversityCode,
  type UniversityCoursePackSuggestion,
} from '@/lib/constants/academics';
import { cn, getInitials } from '@/lib/utils';
import { MannerTempBadge } from '@/components/shared/MannerTempBadge';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';

export function BookSwapCoursePackSection({
  universityCode,
  neededCodes,
  featuredSeniors,
  suggestedCoursePacks,
  onAddCourseFromSenior,
  onFilterByCourseCode,
  onApplyCoursePack,
}: {
  universityCode: HanoiUniversityCode;
  neededCodes: readonly string[];
  featuredSeniors: readonly FeaturedBookSeniorCardData[];
  suggestedCoursePacks: readonly UniversityCoursePackSuggestion[];
  onAddCourseFromSenior: (code: string, cardUni: HanoiUniversityCode) => void;
  onFilterByCourseCode: (code: string, cardUni: HanoiUniversityCode) => void;
  onApplyCoursePack: (pack: UniversityCoursePackSuggestion) => void;
}): React.JSX.Element {
  return (
    <div className="space-y-6">
      {featuredSeniors.length > 0 ? (
        <section className="space-y-3.5">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div className="space-y-0.5">
              <h2 className="text-base font-bold tracking-tight text-[#1C1917] sm:text-lg">
                Sinh viên đang mở tủ giáo trình tại{' '}
                {getUniversityLabel(universityCode)}
              </h2>
              <p className="text-xs text-[#57534E]">
                Các tài khoản thực tế trên CamPass đang có sẵn nhiều giáo trình cùng trường.
              </p>
            </div>
            <span className="text-[11px] font-medium text-[#78716C] tabular-nums">
              {featuredSeniors.length} tủ sách đang mở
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
                          <Link
                            href={
                              senior.profileHref ??
                              `/u/${senior.username.toLowerCase()}`
                            }
                            className="truncate text-sm font-semibold text-[#1C1917] hover:text-[#065F46]"
                          >
                            {senior.fullName}
                          </Link>
                          {senior.isEduVerified ? (
                            <span className="inline-flex shrink-0 items-center gap-0.5 rounded-md border border-[#A7F3D0] bg-[#ECFDF5] px-1.5 py-0.5 text-[10px] font-semibold text-[#065F46]">
                              <ShieldCheck className="h-3 w-3" />
                              .edu.vn
                            </span>
                          ) : null}
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-[#78716C]">
                          <span className="truncate">{senior.cohortLabel}</span>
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
                            onAddCourseFromSenior(code, senior.universityCode)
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
                    <span className="truncate">{senior.safeSpotShortName}</span>
                  </p>

                  <Button
                    asChild
                    size="sm"
                    variant="outline"
                    className="h-8 min-h-8 shrink-0 border-[#D6D3CD] bg-white px-2.5 text-xs font-medium text-[#1C1917] hover:border-[#065F46] hover:bg-[#F0FDF4] hover:text-[#065F46]"
                  >
                    <Link
                      href={
                        senior.profileHref ??
                        `/u/${senior.username.toLowerCase()}`
                      }
                    >
                      Xem trang cá nhân
                      <ArrowRight className="h-3 w-3" />
                    </Link>
                  </Button>
                </div>
              </article>
            ))}
          </div>
        </section>
      ) : null}

      <section className="space-y-3.5">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div className="space-y-0.5">
            <h2 className="text-base font-bold tracking-tight text-[#1C1917] sm:text-lg">
              Gợi ý Học phần Đại cương &amp; Chuyên ngành Phổ biến theo Trường
            </h2>
            <p className="text-xs text-[#57534E]">
              Chọn nhanh mã môn thực tế tại{' '}
              <strong className="font-semibold text-[#1C1917]">
                {getUniversityLabel(universityCode)}
              </strong>{' '}
              để lọc ngay giáo trình đang mở bán hoặc gom trọn bộ theo kỳ học.
            </p>
          </div>
          <Badge variant="neutral">Danh mục mã môn chính thức</Badge>
        </div>

        <div className="grid gap-3.5 sm:grid-cols-2">
          {suggestedCoursePacks.map((pack) => (
            <article
              key={pack.id}
              className="surface-card surface-card-hover flex flex-col justify-between gap-3.5 rounded-xl p-4"
            >
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-2.5">
                  <div className="space-y-0.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge variant="neutral" className="text-[10px]">
                        {pack.universityShortName}
                      </Badge>
                      <span className="text-[11px] font-medium text-[#78716C]">
                        {pack.trackLabel}
                      </span>
                    </div>
                    <h3 className="text-sm font-bold text-[#1C1917]">
                      {pack.title}
                    </h3>
                  </div>

                  <span className="inline-flex shrink-0 items-center gap-1 rounded-md border border-[#E7E5E0] bg-[#FAF9F6] px-2 py-0.5 text-[11px] font-semibold text-[#1C1917] tabular-nums">
                    <BookOpen className="h-3 w-3 text-[#065F46]" />
                    {pack.courseCodes.length} học phần
                  </span>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {pack.courseCodes.map((code) => {
                    const courseInfo = getCourseByCode(
                      code,
                      pack.universityCode
                    );
                    const isSelected = neededCodes.includes(code);
                    return (
                      <button
                        key={code}
                        type="button"
                        onClick={() =>
                          onFilterByCourseCode(code, pack.universityCode)
                        }
                        title={
                          courseInfo
                            ? `Lọc ngay giáo trình ${code} — ${courseInfo.name}`
                            : `Lọc ngay giáo trình ${code}`
                        }
                        className={cn(
                          'inline-flex cursor-pointer items-center gap-1 rounded-md border px-2 py-1 text-[11px] transition-colors',
                          isSelected
                            ? 'border-[#065F46] bg-[#ECFDF5] font-semibold text-[#065F46]'
                            : 'border-[#E7E5E0] bg-[#FAF9F6] text-[#1C1917] hover:border-[#A7F3D0] hover:bg-[#ECFDF5]/60'
                        )}
                      >
                        <span className="font-mono font-semibold">{code}</span>
                        {courseInfo ? (
                          <span className="max-w-[120px] truncate text-[#57534E]">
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
                    Điểm hẹn gợi ý: {pack.recommendedSafeSpot}
                  </span>
                </p>

                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => onApplyCoursePack(pack)}
                  className="h-8 min-h-8 shrink-0 border-[#D6D3CD] bg-white px-2.5 text-xs font-medium text-[#1C1917] hover:border-[#065F46] hover:bg-[#F0FDF4] hover:text-[#065F46]"
                >
                  Lọc bộ môn này
                  <ArrowRight className="h-3 w-3" />
                </Button>
              </div>
            </article>
          ))}
        </div>
      </section>
    </div>
  );
}
