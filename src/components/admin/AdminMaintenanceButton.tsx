'use client';

import React, { useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { Play } from 'lucide-react';
import { adminRunMaintenanceAndRemindersAction } from '@/actions/admin.actions';
import { Button } from '@/components/ui/button';

export function AdminMaintenanceButton(): React.JSX.Element {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  const handleRun = () => {
    startTransition(async () => {
      const res = await adminRunMaintenanceAndRemindersAction();
      if (!res.ok) {
        toast.error(res.message);
        return;
      }
      toast.success(
        `Đã chạy bảo trì: hủy ${res.data.expiredPendingCount} hẹn quá 24h, ẩn ${res.data.expiredUnconfirmedCount} hẹn quá 48h, gửi ${res.data.emailsDispatched} email nhắc hẹn.`
      );
      router.refresh();
    });
  };

  return (
    <Button
      type="button"
      size="sm"
      variant="outline"
      disabled={isPending}
      onClick={handleRun}
    >
      <Play className="h-3.5 w-3.5 text-[#059669]" />
      Chạy Cron &amp; nhắc hẹn ngay
    </Button>
  );
}
