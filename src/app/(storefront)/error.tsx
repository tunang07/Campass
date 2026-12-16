'use client';

import React, { useEffect } from 'react';
import * as Sentry from '@sentry/nextjs';
import { SegmentErrorView } from '@/components/shared/SegmentErrorView';

export default function StorefrontError({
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
      title="Không thể tải trang tin đăng lúc này"
      description="Kết nối tới kệ đồ CamPass đang bị gián đoạn tạm thời. Bạn có thể bấm thử tải lại hoặc quay về trang chủ để tiếp tục tìm đồ."
      digest={error.digest}
      homeHref="/"
      homeLabel="Về Trang chủ"
      onReset={reset}
    />
  );
}
