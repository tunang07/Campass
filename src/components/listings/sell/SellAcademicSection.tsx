'use client';

import React from 'react';
import type { AcademicTerm } from '@/db/schema';
import {
  ACADEMIC_TERM_OPTIONS,
  HANOI_UNIVERSITIES,
  normalizeCourseCode,
  type HanoiUniversityCode,
} from '@/lib/constants/academics';
import { Input, Label } from '@/components/ui/input';

export type SellExamTag =
  | ''
  | 'THPTQG'
  | 'HSA'
  | 'TSA'
  | 'IELTS'
  | 'TOEIC'
  | 'OTHER';

export function SellAcademicSection({
  universityCode,
  courseCode,
  academicTerm,
  examTag,
  onUniversityCodeChange,
  onCourseCodeChange,
  onAcademicTermChange,
  onExamTagChange,
}: {
  universityCode: '' | HanoiUniversityCode;
  courseCode: string;
  academicTerm: '' | AcademicTerm;
  examTag: SellExamTag;
  onUniversityCodeChange: (next: '' | HanoiUniversityCode) => void;
  onCourseCodeChange: (next: string) => void;
  onAcademicTermChange: (next: '' | AcademicTerm) => void;
  onExamTagChange: (next: SellExamTag) => void;
}): React.JSX.Element {
  return (
    <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
      <div className="flex flex-wrap items-center justify-between gap-1">
        <p className="text-xs font-semibold text-slate-900">
          Ngữ cảnh học thuật (tùy chọn — giúp khóa dưới gom sách theo mã môn)
        </p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1">
          <Label htmlFor="sell-uni" className="text-xs">
            Trường Đại học
          </Label>
          <select
            id="sell-uni"
            value={universityCode}
            onChange={(e) =>
              onUniversityCodeChange(e.target.value as '' | HanoiUniversityCode)
            }
            className="flex min-h-11 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900"
          >
            <option value="">Chọn trường ĐH (tùy chọn)</option>
            {HANOI_UNIVERSITIES.map((uni) => (
              <option key={uni.code} value={uni.code}>
                {uni.shortName}
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-1">
          <Label htmlFor="sell-course" className="text-xs">
            Mã môn học (tự chuẩn hóa in hoa)
          </Label>
          <Input
            id="sell-course"
            maxLength={32}
            value={courseCode}
            onChange={(e) => onCourseCodeChange(e.target.value.toUpperCase())}
            onBlur={(e) =>
              onCourseCodeChange(normalizeCourseCode(e.target.value) ?? '')
            }
            placeholder="VD: MI1111, PRF192, INT2204"
            className="bg-white font-mono uppercase"
          />
        </div>

        <div className="space-y-1">
          <Label htmlFor="sell-term" className="text-xs">
            Kỳ học
          </Label>
          <select
            id="sell-term"
            value={academicTerm}
            onChange={(e) =>
              onAcademicTermChange(e.target.value as '' | AcademicTerm)
            }
            className="flex min-h-11 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900"
          >
            <option value="">Không chọn</option>
            {ACADEMIC_TERM_OPTIONS.map((term) => (
              <option key={term.value} value={term.value}>
                {term.label}
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-1">
          <Label htmlFor="sell-exam" className="text-xs">
            Kỳ thi liên quan
          </Label>
          <select
            id="sell-exam"
            value={examTag}
            onChange={(e) => onExamTagChange(e.target.value as SellExamTag)}
            className="flex min-h-11 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900"
          >
            <option value="">Không chọn</option>
            <option value="THPTQG">Kỳ thi THPTQG</option>
            <option value="HSA">Đánh giá năng lực HSA</option>
            <option value="TSA">Đánh giá tư duy TSA</option>
            <option value="IELTS">Luyện thi IELTS</option>
            <option value="TOEIC">Luyện thi TOEIC</option>
          </select>
        </div>
      </div>
    </div>
  );
}
