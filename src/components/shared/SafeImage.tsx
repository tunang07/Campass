'use client';

import React, { useState } from 'react';
import { ImageOff } from 'lucide-react';
import { cn } from '@/lib/utils';

export interface SafeImageProps
  extends Omit<React.ImgHTMLAttributes<HTMLImageElement>, 'src'> {
  src: string | null | undefined;
  alt: string;
  fallbackText?: string;
  fallbackClassName?: string;
}

/**
 * Ảnh thương mại có fallback thanh lịch khi URL ảnh gốc lỗi hoặc bị xóa (zero broken-image icon).
 */
export function SafeImage({
  src,
  alt,
  className,
  fallbackText = 'Ảnh đang cập nhật',
  fallbackClassName,
  onError,
  ...rest
}: SafeImageProps): React.JSX.Element {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const trimmedSrc = typeof src === 'string' ? src.trim() : '';
  const showFallback = !trimmedSrc || failedSrc === trimmedSrc;

  if (showFallback) {
    return (
      <div
        role="img"
        aria-label={alt}
        className={cn(
          'flex h-full w-full flex-col items-center justify-center gap-1.5 bg-[#F5F3EE] p-3 text-center text-[#78716C]',
          fallbackClassName,
          className
        )}
      >
        <ImageOff className="h-5 w-5 shrink-0 opacity-70" strokeWidth={1.6} />
        <span className="max-w-full truncate text-[11px] font-medium">
          {fallbackText}
        </span>
      </div>
    );
  }

  return (
    <img
      src={trimmedSrc}
      alt={alt}
      className={className}
      onError={(event) => {
        setFailedSrc(trimmedSrc);
        onError?.(event);
      }}
      {...rest}
    />
  );
}
