'use client';

import React, { useState, useTransition } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { toast } from 'sonner';
import {
  GraduationCap,
  Lock,
  LogIn,
  Mail,
  ShieldCheck,
  Sparkles,
  UserCheck,
} from 'lucide-react';
import { signInLocalDemoAccountAction } from '@/actions/auth.actions';
import { useCamPassStore } from '@/components/shared/CamPassInteractiveContext';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input, Label } from '@/components/ui/input';
import { ResponsiveSheet } from '@/components/ui/responsive-sheet';
import { createSupabaseBrowserClient } from '@/lib/supabase/client';
import { sanitizeInternalRedirectPath } from '@/lib/utils';

const DEMO_SANDBOX_ACCOUNTS = [
  {
    demoKey: 'minhHust' as const,
    tag: 'Minh • SV Bách Khoa (.edu.vn ✓)',
    sub: 'minh.nt235101@sis.hust.edu.vn',
  },
  {
    demoKey: 'linhFpt' as const,
    tag: 'Linh • SV FPT Hòa Lạc (.edu.vn ✓)',
    sub: 'linhntkhe180112@fpt.edu.vn',
  },
  {
    demoKey: 'namMinor17' as const,
    tag: 'Nam • HS THPT Ams (17 tuổi)',
    sub: 'Chế độ bảo vệ 07:00–19:00',
  },
  {
    demoKey: 'adminHanoi' as const,
    tag: 'Ban Điều Hành (ADMIN)',
    sub: 'Quyền kiểm duyệt /admin',
  },
];

export function QuickLoginModal(): React.JSX.Element {
  const router = useRouter();
  const pathname = usePathname();
  const [isPending, startTransition] = useTransition();
  const { loginModalOpen, setLoginModalOpen, authConfig } = useCamPassStore();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [isSignUp, setIsSignUp] = useState(false);

  const safeCurrentPath = sanitizeInternalRedirectPath(pathname, '/');

  const handleEmailAuth = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanEmail = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      toast.error('Vui lòng nhập địa chỉ email hợp lệ.');
      return;
    }

    if (!authConfig.supabaseConfigured) {
      if (!authConfig.allowLocalDemo) {
        toast.error('Hệ thống chưa kết nối máy chủ xác thực Supabase.');
        return;
      }

      startTransition(async () => {
        const res = await signInLocalDemoAccountAction({
          customEmail: cleanEmail,
        });
        if (!res.ok) {
          toast.error(res.message);
          return;
        }
        setEmail('');
        setLoginModalOpen(false);
        if (res.data.redirectTo === '/onboarding') {
          toast.success(
            'Chào thành viên mới! Vui lòng hoàn tất xác nhận độ tuổi 16+ (12 giây).'
          );
          router.push('/onboarding');
        } else {
          toast.success('Đã đăng nhập thành công!');
        }
        router.refresh();
      });
      return;
    }

    startTransition(async () => {
      const supabase = createSupabaseBrowserClient();
      if (isSignUp) {
        const { error } = await supabase.auth.signUp({
          email: cleanEmail,
          password,
          options: {
            emailRedirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent(safeCurrentPath)}`,
          },
        });
        if (error) {
          toast.error(error.message);
          return;
        }
        setLoginModalOpen(false);
        toast.success('Đăng ký thành công! Đang chuyển tới thiết lập hồ sơ 16+...');
        router.push('/onboarding');
        router.refresh();
      } else {
        const { error } = await supabase.auth.signInWithPassword({
          email: cleanEmail,
          password,
        });
        if (error) {
          toast.error(error.message);
          return;
        }
        setLoginModalOpen(false);
        toast.success('Đăng nhập thành công!');
        router.refresh();
      }
    });
  };

  const handleDemoSwitch = (
    demoKey: 'minhHust' | 'linhFpt' | 'namMinor17' | 'adminHanoi'
  ) => {
    startTransition(async () => {
      const res = await signInLocalDemoAccountAction({ demoKey });
      if (!res.ok) {
        toast.error(res.message);
        return;
      }
      setLoginModalOpen(false);
      toast.success('Đã đăng nhập phiên xác thực thật trên hệ thống!');
      router.refresh();
    });
  };

  return (
    <ResponsiveSheet
      open={loginModalOpen}
      onOpenChange={setLoginModalOpen}
      title="Đăng nhập CamPass Hà Nội"
      description="Phiên đăng nhập bảo mật đồng bộ toàn hệ thống để đăng tin, tạo Combo 60s, nhắn tin và đặt lịch hẹn xem đồ."
      desktopClassName="max-w-md"
    >
      <div className="space-y-4">
        <form onSubmit={handleEmailAuth} className="space-y-3.5">
          <div className="space-y-1.5">
            <Label htmlFor="ql-email">Địa chỉ Email của bạn</Label>
            <Input
              id="ql-email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="vd: ban@sis.hust.edu.vn hoặc email cá nhân"
            />
          </div>

          {authConfig.supabaseConfigured ? (
            <div className="space-y-1.5">
              <Label htmlFor="ql-password">Mật khẩu</Label>
              <Input
                id="ql-password"
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
              />
            </div>
          ) : null}

          <Button
            type="submit"
            size="lg"
            className="w-full"
            disabled={isPending}
          >
            {authConfig.supabaseConfigured ? (
              <Mail className="h-4 w-4" />
            ) : (
              <LogIn className="h-4 w-4" />
            )}
            {authConfig.supabaseConfigured
              ? isSignUp
                ? 'Tạo tài khoản mới'
                : 'Đăng nhập bằng Email'
              : 'Tiếp tục bằng Email'}
          </Button>

          {authConfig.supabaseConfigured ? (
            <button
              type="button"
              onClick={() => setIsSignUp((v) => !v)}
              className="w-full text-center text-xs font-semibold text-[#047857] hover:underline cursor-pointer"
            >
              {isSignUp
                ? 'Đã có tài khoản? Chuyển sang Đăng nhập'
                : 'Chưa có tài khoản? Đăng ký mới'}
            </button>
          ) : null}
        </form>

        {/* Tài khoản mẫu trên Local Sandbox (tạo HTTP-only signed cookie thật) */}
        {authConfig.allowLocalDemo ? (
          <div className="space-y-2 rounded-2xl border border-emerald-200/80 bg-[#ECFDF5]/60 p-3.5">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-xs font-bold text-slate-900">
                <Sparkles className="h-3.5 w-3.5 text-[#059669]" />
                Vào nhanh tài khoản mẫu (Local Sandbox)
              </span>
              <Badge variant="default">Cookie Thật</Badge>
            </div>
            <div className="grid gap-1.5">
              {DEMO_SANDBOX_ACCOUNTS.map((acc) => (
                <button
                  key={acc.demoKey}
                  type="button"
                  disabled={isPending}
                  onClick={() => handleDemoSwitch(acc.demoKey)}
                  className="flex min-h-10 w-full items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-white px-3 py-2 text-left text-xs transition-colors hover:border-[#059669] hover:bg-emerald-50/40 disabled:opacity-60 cursor-pointer"
                >
                  <span className="flex items-center gap-2 font-bold text-slate-900">
                    <UserCheck className="h-4 w-4 shrink-0 text-[#059669]" />
                    <span>{acc.tag}</span>
                  </span>
                  <span className="truncate text-[11px] text-slate-500">
                    {acc.sub}
                  </span>
                </button>
              ))}
            </div>
          </div>
        ) : null}

        <div className="flex items-start gap-2 rounded-xl bg-[#F6F8FA] p-3 text-[11px] leading-relaxed text-slate-600">
          <GraduationCap className="mt-0.5 h-4 w-4 shrink-0 text-[#4F46E5]" />
          <span>
            Huy hiệu Sinh viên <code>.edu.vn</code> được xác thực tự nguyện qua mã OTP gửi về hộp
            thư trường tại mục Hồ sơ — tuyệt đối không thu ảnh CCCD hay thẻ sinh viên.
          </span>
        </div>

        <div className="flex items-center justify-between border-t border-slate-100 pt-2 text-[11px] text-slate-500">
          <span className="inline-flex items-center gap-1">
            <Lock className="h-3.5 w-3.5 text-[#059669]" />
            <ShieldCheck className="h-3.5 w-3.5 text-[#059669]" />
            Bảo mật SĐT AES-256
          </span>
          <Link
            href={`/login?next=${encodeURIComponent(safeCurrentPath)}`}
            onClick={() => setLoginModalOpen(false)}
            className="font-semibold text-[#059669] hover:underline"
          >
            Trang đăng nhập đầy đủ →
          </Link>
        </div>
      </div>
    </ResponsiveSheet>
  );
}
