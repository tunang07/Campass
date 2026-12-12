'use client';

import React, { useState, useTransition } from 'react';
import { toast } from 'sonner';
import { Flag, ShieldAlert } from 'lucide-react';
import { reportListingAction } from '@/actions/listing.actions';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Label, Textarea } from '@/components/ui/input';
import { ResponsiveSheet } from '@/components/ui/responsive-sheet';

type ReportReason =
  | 'OFF_PLATFORM_DEPOSIT_SCAM'
  | 'PROHIBITED_ITEM'
  | 'SCAM_SUSPECTED'
  | 'SPAM_DUPLICATE'
  | 'INAPPROPRIATE_CONTENT';

const REPORT_REASONS: Array<{ value: ReportReason; label: string; hint: string }> = [
  {
    value: 'OFF_PLATFORM_DEPOSIT_SCAM',
    label: 'Yêu cầu chuyển khoản đặt cọc trước',
    hint: 'Vi phạm nguyên tắc gặp trực tiếp kiểm tra đồ',
  },
  {
    value: 'PROHIBITED_ITEM',
    label: 'Hàng cấm học đường (Vape/Pod, pháo, scan lậu...)',
    hint: 'Gỡ bài & xóa ảnh khỏi hệ thống ngay sau khi duyệt',
  },
  {
    value: 'SCAM_SUSPECTED',
    label: 'Dấu hiệu lừa đảo / ảnh sai sự thật',
    hint: 'Ảnh lấy trên mạng hoặc giá ảo dụ nhắn ngoài',
  },
  {
    value: 'SPAM_DUPLICATE',
    label: 'Tin rác / đăng trùng lặp nhiều lần',
    hint: 'Quảng cáo thương mại trá hình',
  },
  {
    value: 'INAPPROPRIATE_CONTENT',
    label: 'Nội dung không phù hợp cộng đồng sinh viên',
    hint: 'Ngôn từ thiếu chuẩn mực hoặc sai danh mục',
  },
];

export function ReportListingModal({
  listingId,
}: {
  listingId: string;
}): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const [isPending, startTransition] = useTransition();
  const [reason, setReason] = useState<ReportReason>('OFF_PLATFORM_DEPOSIT_SCAM');
  const [detail, setDetail] = useState('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    startTransition(async () => {
      const res = await reportListingAction({
        listingId,
        reason,
        detail,
      });
      if (!res.ok) {
        toast.error(res.message);
        return;
      }
      toast.success(
        res.data.autoHidden
          ? 'Đã ghi nhận báo cáo! Bài đăng đã tạm ẩn để Ban điều hành kiểm tra.'
          : 'Cảm ơn bạn đã gửi báo cáo bảo vệ cộng đồng CamPass.'
      );
      setOpen(false);
      setDetail('');
    });
  };

  return (
    <>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        onClick={() => setOpen(true)}
        className="text-slate-500 hover:bg-rose-50 hover:text-[#DC2626]"
      >
        <Flag className="h-3.5 w-3.5" />
        Báo cáo tin
      </Button>

      <ResponsiveSheet
        open={open}
        onOpenChange={setOpen}
        title="Báo cáo tin đăng vi phạm"
        description="Ban điều hành CamPass sẽ xem xét ưu tiên để giữ cộng đồng học đường an toàn."
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <Label>Chọn lý do báo cáo</Label>
            <div className="grid gap-2">
              {REPORT_REASONS.map((opt) => {
                const selected = reason === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setReason(opt.value)}
                    className={cn(
                      'flex flex-col rounded-xl border px-3.5 py-2.5 text-left transition-colors cursor-pointer',
                      selected
                        ? 'border-[#DC2626] bg-red-50/70'
                        : 'border-slate-200 bg-white hover:bg-slate-50'
                    )}
                  >
                    <span className="text-xs font-bold text-slate-900">
                      {opt.label}
                    </span>
                    <span className="text-[11px] text-slate-500">{opt.hint}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="rep-detail">Mô tả chi tiết ngắn gọn</Label>
            <Textarea
              id="rep-detail"
              required
              minLength={5}
              maxLength={500}
              value={detail}
              onChange={(e) => setDetail(e.target.value)}
              placeholder="Ghi rõ dấu hiệu vi phạm để Ban điều hành xử lý nhanh..."
              className="min-h-20 text-xs"
            />
          </div>

          <div className="flex items-center gap-2 rounded-xl bg-slate-50 p-3 text-[11px] text-slate-600">
            <ShieldAlert className="h-4 w-4 shrink-0 text-amber-600" />
            <span>
              Báo cáo sai sự thật hoặc phối hợp dìm tin người khác sẽ bị hệ thống chống lạm dụng bỏ
              qua.
            </span>
          </div>

          <div className="flex gap-2">
            <Button
              type="submit"
              variant="destructive"
              className="flex-1"
              disabled={isPending}
            >
              Gửi báo cáo
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => setOpen(false)}
              disabled={isPending}
            >
              Đóng
            </Button>
          </div>
        </form>
      </ResponsiveSheet>
    </>
  );
}
