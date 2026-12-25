'use client';

import React from 'react';
import Link from 'next/link';
import { Heart, LogIn, Search } from 'lucide-react';
import { useSavedItems } from '@/components/shared/SavedItemsContext';
import { Button } from '@/components/ui/button';

/**
 * Hiển thị trạng thái danh sách tin đã lưu tạm trên thiết bị cho khách chưa đăng nhập,
 * giúp khách không bị chuyển hướng đột ngột mà biết rõ các món đã thả tim sẽ tự động đồng bộ sau khi đăng nhập.
 */
export function GuestSavedListingsView(): React.JSX.Element {
  const { savedCount } = useSavedItems();

  return (
    <div className="mx-auto w-full max-w-4xl space-y-5 px-4 py-8 sm:px-6">
      <div className="space-y-1">
        <h1 className="text-xl font-bold tracking-tight text-[#1C1917] tabular-nums">
          Tin đã lưu ({savedCount})
        </h1>
      </div>

      <div className="flex flex-col items-center justify-center gap-4 rounded-xl border border-[#E7E5E0] bg-white px-6 py-12 text-center">
        <span className="flex h-16 w-16 items-center justify-center rounded-full bg-[#ECFDF5] text-[#065F46]">
          <Heart className="h-8 w-8" strokeWidth={1.7} />
        </span>

        {savedCount > 0 ? (
          <div className="max-w-md space-y-1.5">
            <p className="text-base font-semibold text-[#1C1917]">
              Bạn đang có {savedCount} tin đã lưu trên thiết bị này
            </p>
            <p className="text-xs text-[#57534E]">
              Đăng nhập để xem đầy đủ và đồng bộ danh sách đã lưu sang tài khoản của bạn.
            </p>
          </div>
        ) : (
          <div className="max-w-md space-y-1.5">
            <p className="text-base font-semibold text-[#1C1917]">
              Chưa có tin đã lưu
            </p>
            <p className="text-xs text-[#57534E]">
              Đăng nhập để đồng bộ danh sách yêu thích trên mọi thiết bị.
            </p>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
          <Button asChild size="default">
            <Link href="/login?next=/dashboard/saved">
              <LogIn className="h-4 w-4" />
              {savedCount > 0
                ? 'Đăng nhập để xem & đồng bộ'
                : 'Đăng nhập tài khoản'}
            </Link>
          </Button>
          <Button asChild variant="outline" size="default">
            <Link href="/search">
              <Search className="h-4 w-4" />
              Tìm đồ quanh trường
            </Link>
          </Button>
        </div>
      </div>
    </div>
  );
}
