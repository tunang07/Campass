'use client';

import React, { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { Star } from 'lucide-react';
import { submitAppointmentReviewAction } from '@/actions/review.actions';
import { Button } from '@/components/ui/button';
import { Label, Textarea } from '@/components/ui/input';

export function AppointmentReviewBox({
  appointmentId,
  alreadyReviewed,
}: {
  appointmentId: string;
  alreadyReviewed: boolean;
}): React.JSX.Element {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [rating, setRating] = useState(5);
  const [isOnTime, setIsOnTime] = useState(true);
  const [comment, setComment] = useState('');

  if (alreadyReviewed) {
    return (
      <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-3.5 text-xs font-semibold text-emerald-900">
        ✓ Bạn đã gửi đánh giá xác thực lên Hộ Chiếu Uy Tín của đối tác.
      </div>
    );
  }

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    startTransition(async () => {
      const res = await submitAppointmentReviewAction({
        appointmentId,
        rating,
        isOnTime,
        comment,
      });

      if (!res.ok) {
        toast.error(res.message);
        return;
      }

      toast.success('Đã ghi nhận đánh giá 2 chiều lên Hộ Chiếu Uy Tín!');
      router.refresh();
    });
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="space-y-3 rounded-2xl border border-sky-200 bg-sky-50/50 p-4"
    >
      <p className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
        <Star className="h-4 w-4 text-amber-500" />
        Đánh Giá 2 Chiều Sau Lịch Hẹn Đã Gặp Thực Tế
      </p>

      <div className="flex flex-wrap items-center gap-4">
        <div className="flex items-center gap-1">
          {[1, 2, 3, 4, 5].map((n) => (
            <button
              key={n}
              type="button"
              onClick={() => setRating(n)}
              className={`rounded-lg px-2.5 py-1 text-xs font-bold ${
                rating >= n
                  ? 'bg-amber-400 text-slate-950'
                  : 'bg-white text-slate-500'
              }`}
            >
              {n} ★
            </button>
          ))}
        </div>

        <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-slate-800">
          <input
            type="checkbox"
            checked={isOnTime}
            onChange={(e) => setIsOnTime(e.target.checked)}
            className="h-4 w-4 rounded border-slate-300 text-emerald-600"
          />
          <span>Đối tác đến đúng giờ hẹn</span>
        </label>
      </div>

      <div className="space-y-1">
        <Label htmlFor="rev-comment" className="text-xs">
          Nhận xét trung thực về lịch hẹn
        </Label>
        <Textarea
          id="rev-comment"
          required
          minLength={4}
          maxLength={500}
          value={comment}
          onChange={(e) => setComment(e.target.value)}
          placeholder="VD: Bạn đến đúng giờ tại Ga Cát Linh, sách Giải tích còn rất mới đúng như mô tả..."
          className="min-h-20 bg-white text-xs"
        />
      </div>

      <Button type="submit" size="sm" disabled={isPending}>
        Gửi đánh giá lên Hộ Chiếu Uy Tín
      </Button>
    </form>
  );
}
