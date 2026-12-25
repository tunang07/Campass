'use client';

import React, { useEffect, useId } from 'react';
import { AlertTriangle, X } from 'lucide-react';
import { Button } from '@/components/ui/button';

export interface ConfirmActionDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: 'danger' | 'primary';
  pending?: boolean;
  onConfirm: () => void | Promise<void>;
}

/**
 * Hộp thoại xác nhận thao tác có tính hủy diệt chuẩn Warm Campus (thay thế hoàn toàn window.confirm).
 */
export function ConfirmActionDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel = 'Xác nhận',
  cancelLabel = 'Giữ lại',
  variant = 'danger',
  pending = false,
  onConfirm,
}: ConfirmActionDialogProps): React.JSX.Element | null {
  const titleId = useId();
  const descId = useId();

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !pending) {
        onOpenChange(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, pending, onOpenChange]);

  if (!open) {
    return null;
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#1C1917]/50 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      aria-describedby={descId}
      onClick={(e) => {
        if (e.target === e.currentTarget && !pending) {
          onOpenChange(false);
        }
      }}
    >
      <div className="w-full max-w-md rounded-2xl border border-[#E7E5E0] bg-white p-5 shadow-xl">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div
              className={
                variant === 'danger'
                  ? 'mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-rose-50 text-[#DC2626]'
                  : 'mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#ECFDF5] text-[#065F46]'
              }
            >
              <AlertTriangle className="h-4.5 w-4.5" strokeWidth={1.9} />
            </div>
            <div className="space-y-1">
              <h2
                id={titleId}
                className="text-base font-semibold text-[#1C1917]"
              >
                {title}
              </h2>
              <p
                id={descId}
                className="text-sm leading-relaxed text-[#57534E]"
              >
                {description}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={pending}
            onClick={() => onOpenChange(false)}
            aria-label="Đóng hộp thoại"
            className="inline-flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-lg text-[#78716C] hover:bg-[#F5F3EE] hover:text-[#1C1917] disabled:opacity-50"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button
            type="button"
            variant="outline"
            disabled={pending}
            onClick={() => onOpenChange(false)}
            className="min-h-11 sm:min-h-10"
          >
            {cancelLabel}
          </Button>
          <Button
            type="button"
            variant={variant === 'danger' ? 'destructive' : 'default'}
            disabled={pending}
            onClick={() => void onConfirm()}
            className="min-h-11 sm:min-h-10"
          >
            {pending ? 'Đang xử lý...' : confirmLabel}
          </Button>
        </div>
      </div>
    </div>
  );
}
