import React from 'react';
import Link from 'next/link';
import { ShieldAlert } from 'lucide-react';

/**
 * Màn hình 403 chuẩn Back-Office — 0 thành phần giao diện Storefront công khai.
 */
export function AdminForbiddenView(): React.JSX.Element {
  return (
    <div
      data-shell="admin-forbidden"
      className="flex min-h-[60dvh] items-center justify-center bg-[#F4F4F5] px-4 py-12"
    >
      <div className="w-full max-w-md rounded-xl border border-zinc-200 bg-white p-6 text-center">
        <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-lg bg-red-50 text-[#DC2626]">
          <ShieldAlert className="h-5 w-5" />
        </div>
        <h1 className="mt-4 text-base font-semibold text-zinc-900">
          403 — Không có quyền truy cập khu vực quản trị
        </h1>
        <p className="mt-1.5 text-[13px] leading-relaxed text-zinc-600">
          Khu vực vận hành CamPass chỉ dành cho tài khoản có vai trò{' '}
          <code className="rounded bg-zinc-100 px-1.5 py-0.5 font-mono text-xs text-zinc-800">
            ADMIN
          </code>{' '}
          hoặc{' '}
          <code className="rounded bg-zinc-100 px-1.5 py-0.5 font-mono text-xs text-zinc-800">
            MODERATOR
          </code>{' '}
          đang hoạt động.
        </p>
        <div className="mt-5 flex justify-center">
          <Link
            href="/"
            className="inline-flex h-10 items-center justify-center rounded-lg border border-zinc-200 bg-white px-4 text-xs font-semibold text-zinc-800 hover:bg-zinc-50"
          >
            Quay về trang người dùng
          </Link>
        </div>
      </div>
    </div>
  );
}
