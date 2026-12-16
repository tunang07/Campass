import React from 'react';
import Link from 'next/link';
import { Home, Package, Search, Truck } from 'lucide-react';

export default function NotFound(): React.JSX.Element {
  return (
    <main className="flex min-h-[75vh] items-center justify-center bg-[#FAF9F6] px-4 py-14 text-[#1C1917]">
      <div className="w-full max-w-lg rounded-2xl border border-[#E7E5E0] bg-white p-7 text-center shadow-xs sm:p-9">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#ECFDF5] text-[#047857]">
          <Truck className="h-7 w-7" aria-hidden="true" />
        </div>

        <p className="mt-4 font-mono text-xs font-semibold uppercase tracking-widest text-[#047857]">
          Lỗi 404 • CamPass Hà Nội
        </p>
        <h1 className="mt-2 text-xl font-bold tracking-tight text-[#1C1917] sm:text-2xl">
          Món đồ hoặc trang này đã chuyển trọ rồi!
        </h1>
        <p className="mt-2.5 text-sm leading-relaxed text-[#57534E]">
          Tin đăng có thể đã được bạn sinh viên khác nhận pass, chủ tin đã ẩn bài hoặc
          đường dẫn không còn tồn tại. Bạn thử tìm các món tương tự quanh cụm trường nhé.
        </p>

        <div className="mt-6 flex flex-col gap-2.5 sm:flex-row sm:justify-center">
          <Link
            href="/"
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-[#047857] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#065F46]"
          >
            <Home className="h-4 w-4" aria-hidden="true" />
            Về Trang chủ
          </Link>

          <Link
            href="/search"
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-[#E7E5E0] bg-white px-4 py-2.5 text-sm font-semibold text-[#1C1917] transition-colors hover:bg-[#FAF9F6]"
          >
            <Search className="h-4 w-4 text-[#047857]" aria-hidden="true" />
            Tìm đồ quanh trường
          </Link>

          <Link
            href="/bundles"
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-[#E7E5E0] bg-white px-4 py-2.5 text-sm font-semibold text-[#1C1917] transition-colors hover:bg-[#FAF9F6]"
          >
            <Package className="h-4 w-4 text-[#047857]" aria-hidden="true" />
            Kệ Combo chuyển trọ
          </Link>
        </div>
      </div>
    </main>
  );
}
