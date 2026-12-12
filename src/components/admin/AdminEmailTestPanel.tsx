'use client';

import React, { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { MailCheck, Send } from 'lucide-react';
import { adminSendDeliverabilityTestEmailAction } from '@/actions/admin.actions';
import { Button } from '@/components/ui/button';
import { Input, Label } from '@/components/ui/input';

const SAMPLE_EDU_TARGETS = [
  'test@sis.hust.edu.vn',
  'test@vnu.edu.vn',
  'test@st.neu.edu.vn',
  'test@fpt.edu.vn',
];

export function AdminEmailTestPanel({
  canSend,
}: {
  /** Chỉ ADMIN mới được gửi thư kiểm thử; MODERATOR chỉ xem. */
  canSend: boolean;
}): React.JSX.Element {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [targetEmail, setTargetEmail] = useState('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSend) return;
    startTransition(async () => {
      const res = await adminSendDeliverabilityTestEmailAction(targetEmail);
      if (!res.ok) {
        toast.error(res.message);
        return;
      }
      toast.success(
        `Đã gửi thư kiểm thử (${res.data.mode}) trong ${res.data.durationMs}ms (${res.data.attempts} lần thử).`
      );
      router.refresh();
    });
  };

  if (!canSend) {
    return (
      <p className="rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 text-xs text-zinc-600">
        Chỉ tài khoản <code className="font-mono">ADMIN</code> được gửi thư kiểm thử. Vai trò
        MODERATOR chỉ xem trạng thái hệ thống.
      </p>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-3">
      <div className="space-y-1.5">
        <Label htmlFor="admin-test-email">
          Hộp thư đích cần kiểm tra SPF / DKIM / DMARC
        </Label>
        <div className="flex flex-col gap-2 sm:flex-row">
          <Input
            id="admin-test-email"
            type="email"
            required
            placeholder="sv@sis.hust.edu.vn hoặc sv@vnu.edu.vn"
            value={targetEmail}
            onChange={(e) => setTargetEmail(e.target.value)}
          />
          <Button type="submit" disabled={isPending} className="shrink-0">
            <Send className="h-4 w-4" />
            Gửi thư kiểm thử
          </Button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1.5 text-xs text-zinc-600">
        <MailCheck className="h-3.5 w-3.5 text-emerald-600" />
        <span>Mẫu tên miền trường ĐH Hà Nội:</span>
        {SAMPLE_EDU_TARGETS.map((sample) => (
          <button
            key={sample}
            type="button"
            onClick={() => setTargetEmail(sample)}
            className="rounded-md border border-zinc-200 bg-zinc-50 px-2 py-1 font-mono text-[11px] hover:border-emerald-400 hover:bg-emerald-50"
          >
            {sample}
          </button>
        ))}
      </div>
    </form>
  );
}
