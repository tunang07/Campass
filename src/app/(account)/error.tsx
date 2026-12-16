'use client';

import React, { useEffect } from 'react';
import * as Sentry from '@sentry/nextjs';
import { SegmentErrorView } from '@/components/shared/SegmentErrorView';

export default function AccountError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}): React.JSX.Element {
  useEffect(() => {
    Sentry.captureException(error);
  }, [error]);

  return (
    <SegmentErrorView
      title="Khu vực tài khoản tạm thời gián đoạn"
      description="Dữ liệu cá nhân, tin nhắn hoặc lịch hẹn của bạn vẫn an toàn. Hãy thử tải lại trang hoặc quay về bảng điều khiển tài khoản."
      digest={error.digest}
      homeHref="/dashboard"
      homeLabel="Về Bảng điều khiển"
      onReset={reset}
    />
  );
}
