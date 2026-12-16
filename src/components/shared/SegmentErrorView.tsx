'use client';

import React from 'react';
import Link from 'next/link';
import { AlertTriangle, ArrowLeft, RefreshCw } from 'lucide-react';
import { PUBLIC_SUPPORT_EMAIL } from '@/lib/domain';

export interface SegmentErrorViewProps {
  title: string;
  description: string;
  digest?: string;
  homeHref: string;
  homeLabel: string;
  onReset: () => void;
}

/**
 * Khung hiển thị lỗi cấp phân đoạn (giữ nguyên Header/Sidebar của Layout cha).
 * Chỉ hiển thị mã tra cứu `digest` — tuyệt đối không in `error.stack` hay lỗi SQL thô.
 */
export function SegmentErrorView({
  title,
  description,
  digest,
  homeHref,
  homeLabel,
  onReset,
}: SegmentErrorViewProps): React.JSX.Element {
  return (
    <section
      role="alert"
      className="mx-auto flex min-h-[52vh] max-w-xl items-center justify-center px-4 py-12"
    >
      <div className="w-full rounded-2xl border border-zinc-200 bg-white p-6 text-center shadow-xs sm:p-8">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-amber-50 text-amber-700">
          <AlertTriangle className="h-6 w-6" aria-hidden="true" />
        </div>

        <h1 className="mt-4 text-lg font-bold tracking-tight text-zinc-900 sm:text-xl">
          {title}
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-zinc-600">
          {description}
        </p>

        {digest ? (
          <p className="mt-3 inline-flex items-center rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-1 font-mono text-xs text-zinc-600">
            Mã sự cố: {digest}
          </p>
        ) : null}

        <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5">
          <button
            type="button"
            onClick={onReset}
            className="inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-xl bg-[#047857] px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#065F46]"
          >
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
            Thử tải lại
          </button>

          <Link
            href={homeHref}
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-zinc-200 bg-white px-5 py-2.5 text-sm font-semibold text-zinc-800 transition-colors hover:bg-zinc-50"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            {homeLabel}
          </Link>
        </div>

        <p className="mt-5 text-xs text-zinc-500">
          Nếu sự cố lặp lại, vui lòng báo cho đội ngũ CamPass qua{' '}
          <a
            href={`mailto:${PUBLIC_SUPPORT_EMAIL}`}
            className="font-medium text-[#047857] hover:underline"
          >
            {PUBLIC_SUPPORT_EMAIL}
          </a>
          .
        </p>
      </div>
    </section>
  );
}
