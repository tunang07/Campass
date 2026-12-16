'use client';

import React, { useEffect } from 'react';
import * as Sentry from '@sentry/nextjs';
import { SegmentErrorView } from '@/components/shared/SegmentErrorView';

export default function AdminError({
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
      title="Không thể tải phân hệ quản trị"
      description="Báo cáo sự cố ẩn danh đã được gửi về hệ thống giám sát. Vui lòng thử tải lại phân hệ hoặc quay lại trang tổng quan Admin."
      digest={error.digest}
      homeHref="/admin"
      homeLabel="Về Tổng quan Admin"
      onReset={reset}
    />
  );
}
