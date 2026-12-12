import React from 'react';
import Link from 'next/link';

/** Phân trang chuẩn URL: giữ nguyên mọi tham số lọc, chỉ đổi tham số trang. */
export function AdminPagination({
  basePath,
  query,
  pageParam = 'page',
  page,
  totalPages,
  totalCount,
}: {
  basePath: string;
  query: Record<string, string | undefined>;
  pageParam?: string;
  page: number;
  totalPages: number;
  totalCount: number;
}): React.JSX.Element {
  const hrefFor = (target: number): string => {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined && value !== '') {
        params.set(key, value);
      }
    }
    if (target > 1) {
      params.set(pageParam, String(target));
    } else {
      params.delete(pageParam);
    }
    const qs = params.toString();
    return qs ? `${basePath}?${qs}` : basePath;
  };

  const linkClass =
    'inline-flex h-8 items-center rounded-md border border-zinc-200 bg-white px-3 text-xs font-medium text-zinc-700 hover:bg-zinc-50';
  const disabledClass =
    'inline-flex h-8 items-center rounded-md border border-zinc-100 bg-zinc-50 px-3 text-xs font-medium text-zinc-300';

  return (
    <nav
      aria-label="Phân trang"
      className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs text-zinc-600"
    >
      <span className="tabular-nums">
        Trang <strong>{page}</strong>/{totalPages} • {totalCount} bản ghi
      </span>
      <div className="flex gap-1.5">
        {page > 1 ? (
          <Link href={hrefFor(page - 1)} className={linkClass}>
            ← Trước
          </Link>
        ) : (
          <span className={disabledClass}>← Trước</span>
        )}
        {page < totalPages ? (
          <Link href={hrefFor(page + 1)} className={linkClass}>
            Sau →
          </Link>
        ) : (
          <span className={disabledClass}>Sau →</span>
        )}
      </div>
    </nav>
  );
}
