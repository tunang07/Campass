import React, { Suspense } from 'react';
import Link from 'next/link';

export default function AuthLayout({
  children,
}: {
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <div
      data-shell="auth"
      className="flex min-h-dvh flex-col bg-[#F8F9FA]"
    >
      <header className="border-b border-zinc-200 bg-white">
        <div className="mx-auto flex h-14 max-w-5xl items-center justify-between px-4 sm:px-6">
          <Link href="/" className="flex items-center gap-2">
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#047857] text-xs font-bold text-white">
              C
            </span>
            <span className="text-[15px] font-bold tracking-tight text-zinc-900">
              CamPass Hà Nội
            </span>
          </Link>
          <Link
            href="/privacy"
            className="text-xs font-medium text-zinc-600 hover:text-zinc-900 hover:underline"
          >
            Quy định bảo mật
          </Link>
        </div>
      </header>

      <main className="flex flex-1 flex-col justify-center">
        <Suspense
          fallback={
            <div
              className="mx-auto my-12 h-72 w-full max-w-md animate-pulse rounded-xl border border-zinc-200 bg-white"
              aria-busy="true"
            />
          }
        >
          {children}
        </Suspense>
      </main>
    </div>
  );
}
