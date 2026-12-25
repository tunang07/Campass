'use client';

import React, { useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { Sparkles, UserCheck } from 'lucide-react';
import { signInLocalDemoAccountAction } from '@/actions/auth.actions';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';

export type LocalDemoAccountKey =
  | 'minhHust'
  | 'linhFpt'
  | 'namMinor17'
  | 'adminHanoi';

/**
 * Thẻ đăng nhập thử nghiệm 1-chạm CHỈ nạp động ở môi trường `development` + `pglite://`
 * từ Server Component `login/page.tsx` để production build hoàn toàn không chứa mã nguồn hay
 * định danh tài khoản mẫu (`adminHanoi`).
 */
export function LoginLocalDemoCard({
  nextPath,
}: {
  nextPath: string;
}): React.JSX.Element {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  const handleDemoQuickSwitch = (demoKey: LocalDemoAccountKey) => {
    startTransition(async () => {
      const res = await signInLocalDemoAccountAction({ demoKey });
      if (!res.ok) {
        toast.error(res.message);
        return;
      }
      toast.success('Đã đăng nhập thành công');
      router.push(nextPath);
      router.refresh();
    });
  };

  return (
    <div className="surface-card space-y-3 rounded-2xl border-emerald-200/80 bg-[#ECFDF5]/60 p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex items-center gap-1.5 text-xs font-bold text-slate-900">
          <Sparkles className="h-4 w-4 text-[#059669]" />
          Vào nhanh bằng tài khoản mẫu (Môi trường phát triển cục bộ)
        </p>
        <Badge variant="default">Dev Local</Badge>
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="justify-start bg-white text-left"
          disabled={isPending}
          onClick={() => handleDemoQuickSwitch('minhHust')}
        >
          <UserCheck className="h-4 w-4 shrink-0 text-[#059669]" />
          <span className="truncate">Minh (SV Bách Khoa • .edu.vn)</span>
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="justify-start bg-white text-left"
          disabled={isPending}
          onClick={() => handleDemoQuickSwitch('linhFpt')}
        >
          <UserCheck className="h-4 w-4 shrink-0 text-[#065F46]" />
          <span className="truncate">Linh (SV FPT Hòa Lạc • Combo)</span>
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="justify-start bg-white text-left"
          disabled={isPending}
          onClick={() => handleDemoQuickSwitch('namMinor17')}
        >
          <UserCheck className="h-4 w-4 shrink-0 text-amber-600" />
          <span className="truncate">Nam (HS THPT Ams • 17 tuổi)</span>
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="justify-start bg-white text-left"
          disabled={isPending}
          onClick={() => handleDemoQuickSwitch('adminHanoi')}
        >
          <UserCheck className="h-4 w-4 shrink-0 text-slate-700" />
          <span className="truncate">Ban Điều Hành (ADMIN)</span>
        </Button>
      </div>
    </div>
  );
}
