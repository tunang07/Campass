'use client';

import { useEffect } from 'react';
import * as Sentry from '@sentry/nextjs';
import { DOMAIN_TOPOLOGY } from '@/lib/domain';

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
      <body className="flex min-h-screen items-center justify-center bg-slate-50 p-6 text-slate-900">
        <div className="max-w-md rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-sm">
          <h1 className="text-xl font-bold text-slate-900">
            Đã xảy ra gián đoạn tạm thời
          </h1>
          <p className="mt-2 text-sm text-slate-600">
            Hệ thống CamPass đã ghi nhận sự cố kỹ thuật ẩn danh để xử lý. Bạn vui lòng thử lại hoặc
            liên hệ{' '}
            <a
              href={`mailto:${DOMAIN_TOPOLOGY.supportEmail}`}
              className="font-semibold text-emerald-700 underline"
            >
              {DOMAIN_TOPOLOGY.supportEmail}
            </a>
            .
          </p>
          <button
            type="button"
            onClick={() => reset()}
            className="mt-5 inline-flex min-h-11 items-center justify-center rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700"
          >
            Tải lại trang
          </button>
        </div>
      </body>
    </html>
  );
}
