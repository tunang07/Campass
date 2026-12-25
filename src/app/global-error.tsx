'use client';

import './globals.css';
import { useEffect } from 'react';
import * as Sentry from '@sentry/nextjs';
import { PUBLIC_SUPPORT_EMAIL } from '@/lib/domain';

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}): React.JSX.Element {
  useEffect(() => {
    if (process.env.NEXT_PUBLIC_SENTRY_DSN) {
      Sentry.captureException(error);
    }
  }, [error]);

  return (
    <html lang="vi">
      <body className="flex min-h-screen items-center justify-center bg-[#FAF9F6] p-6 text-[#1C1917]">
        <div className="max-w-md rounded-2xl border border-[#E7E5E0] bg-white p-6 text-center shadow-sm">
          <h1 className="text-xl font-bold text-[#1C1917]">
            Đã xảy ra gián đoạn tạm thời
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-[#57534E]">
            Hệ thống CamPass đã ghi nhận sự cố kỹ thuật để xử lý. Bạn vui lòng
            tải lại trang hoặc liên hệ{' '}
            <a
              href={`mailto:${PUBLIC_SUPPORT_EMAIL}`}
              className="font-semibold text-[#065F46] underline"
            >
              {PUBLIC_SUPPORT_EMAIL}
            </a>
            .
          </p>
          <button
            type="button"
            onClick={() => reset()}
            className="mt-5 inline-flex min-h-11 cursor-pointer items-center justify-center rounded-xl bg-[#065F46] px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#047857]"
          >
            Thử lại
          </button>
        </div>
      </body>
    </html>
  );
}
