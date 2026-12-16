'use client';

import React from 'react';
import { ListingCard } from '@/components/listings/ListingCard';
import type { ListingCardDto } from '@/modules/search';
import { Badge } from '@/components/ui/badge';

export function SellLivePreviewCard({
  previewListingDto,
}: {
  previewListingDto: ListingCardDto;
}): React.JSX.Element {
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-semibold text-slate-700">Xem trước thẻ tin</p>
        <Badge variant="neutral" className="text-[10px]">
          Cập nhật trực tiếp
        </Badge>
      </div>

      <div className="mx-auto w-full max-w-[280px]">
        <ListingCard item={previewListingDto} isPreview />
      </div>

      <div className="rounded-xl border border-slate-200 bg-white p-3.5 text-xs leading-relaxed text-slate-600">
        <p className="font-semibold text-slate-900">Lưu ý khi đăng tin</p>
        <ul className="mt-1.5 space-y-1 text-[11px]">
          <li>• Ảnh tự động nén nhẹ và xóa vị trí chụp trước khi đăng.</li>
          <li>• Tin tặng 0đ ưu tiên sinh viên .edu.vn trong 15 phút đầu.</li>
          <li>
            • Tin từ 150.000đ trở xuống (18+) cho phép xác nhận hoàn tất từ hai phía.
          </li>
        </ul>
      </div>
    </div>
  );
}
