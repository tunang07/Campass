'use client';

import React, { useEffect, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import {
  AlertTriangle,
  CheckCircle2,
  Compass,
  Lock,
  Mail,
  PackageOpen,
  ShieldCheck,
  Sparkles,
  UserCheck,
} from 'lucide-react';
import { signInLocalDemoAccountAction } from '@/actions/auth.actions';
import { TurnstileWidget } from '@/components/security/TurnstileWidget';
import { WebViewGuideSheet } from '@/components/shared/WebViewGuardBanner';
import { createSupabaseBrowserClient } from '@/lib/supabase/client';
import {
  detectInAppWebView,
  type WebViewDetection,
} from '@/lib/webview';
import { Button } from '@/components/ui/button';
import { Input, Label } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';

function GoogleLogoSvg(): React.JSX.Element {
  return (
    <svg className="h-5 w-5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
      />
      <path
        fill="#34A853"
        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
      />
      <path
        fill="#FBBC05"
        d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
      />
      <path
        fill="#EA4335"
        d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
      />
    </svg>
  );
}

export function LoginForm({
  allowLocalDemo,
  supabaseConfigured,
  nextPath,
}: {
  allowLocalDemo: boolean;
  supabaseConfigured: boolean;
  nextPath: string;
}): React.JSX.Element {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [isSignUp, setIsSignUp] = useState(false);
  const [webViewInfo, setWebViewInfo] = useState<WebViewDetection | null>(null);
  const [guideOpen, setGuideOpen] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState<string | undefined>(
    undefined
  );

  useEffect(() => {
    const info = detectInAppWebView(window.navigator.userAgent);
    if (info.isInAppWebView) {
      setWebViewInfo(info);
    }
  }, []);

  const handleSupabaseEmailAuth = (e: React.FormEvent) => {
    e.preventDefault();
    if (!supabaseConfigured) {
      if (allowLocalDemo) {
        startTransition(async () => {
          const res = await signInLocalDemoAccountAction({
            customEmail: email,
            turnstileToken,
          });
          if (!res.ok) {
            toast.error(res.message);
            return;
          }
          if (res.data.redirectTo === '/onboarding') {
            router.push('/onboarding');
          } else {
            toast.success('Đăng nhập thành công');
            router.push(nextPath);
          }
          router.refresh();
        });
        return;
      }
      toast.error('Dự án chưa kết nối Supabase thật.');
      return;
    }

    startTransition(async () => {
      const supabase = createSupabaseBrowserClient();
      if (isSignUp) {
        const { error } = await supabase.auth.signUp({
          email,
          password,
          options: {
            emailRedirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent(nextPath)}`,
          },
        });
        if (error) {
          toast.error(error.message);
          return;
        }
        toast.success('Đăng ký thành công! Đang chuyển sang thiết lập nhanh 2 bước...');
        router.push('/onboarding');
        router.refresh();
      } else {
        const { error } = await supabase.auth.signInWithPassword({
          email,
          password,
        });
        if (error) {
          toast.error(error.message);
          return;
        }
        toast.success('Đăng nhập thành công');
        router.push(nextPath);
        router.refresh();
      }
    });
  };

  const handleGoogleOAuth = async () => {
    if (webViewInfo?.isInAppWebView) {
      setGuideOpen(true);
      return;
    }
    if (!supabaseConfigured) {
      toast.info(
        'Google OAuth hoạt động ngay khi cấu hình Supabase. Bạn có thể chọn Email hoặc tài khoản thử nghiệm ngay bên dưới!'
      );
      return;
    }
    const supabase = createSupabaseBrowserClient();
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent(nextPath)}`,
      },
    });
    if (error) {
      toast.error(error.message);
    }
  };

  const handleDemoQuickSwitch = (
    demoKey: 'minhHust' | 'linhFpt' | 'namMinor17' | 'adminHanoi'
  ) => {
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
    <div className="space-y-5">
      {/* Split-Card (Desktop) / Compact Single Card (Mobile) */}
      <div className="overflow-hidden rounded-3xl border border-slate-200/80 bg-white shadow-[0_14px_40px_-10px_rgba(15,23,42,0.1)] md:grid md:grid-cols-12">
        {/* Cột trái Emerald–Indigo (chỉ hiện Desktop) */}
        <div className="relative hidden flex-col justify-between bg-gradient-to-br from-[#047857] via-[#059669] to-[#4F46E5] p-8 text-white md:col-span-5 md:flex">
          <div className="space-y-4">
            <div className="inline-flex items-center gap-2 rounded-full bg-white/15 px-3 py-1 text-xs font-bold backdrop-blur-xs">
              <Compass className="h-4 w-4" />
              CamPass Hà Nội
            </div>
            <h2 className="text-2xl font-bold leading-snug tracking-tight">
              Bảng tin trao đổi đồ cũ của sinh viên quanh cổng trường
            </h2>
            <p className="text-xs leading-relaxed text-emerald-50/90">
              Dành cho học sinh THPT từ đủ 16 tuổi, sinh viên Đại học và người đi làm trẻ tại TP.
              Hà Nội.
            </p>
          </div>

          <ul className="space-y-3 text-sm font-medium">
            <li className="flex items-center gap-2.5">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-white/15">
                <CheckCircle2 className="h-4 w-4" />
              </span>
              <span>Gặp trực tiếp tại trường, không thu phí trung gian</span>
            </li>
            <li className="flex items-center gap-2.5">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-white/15">
                <PackageOpen className="h-4 w-4" />
              </span>
              <span>Tạo Combo dọn phòng trong 1 phút để chia sẻ nhóm trường</span>
            </li>
            <li className="flex items-center gap-2.5">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-white/15">
                <Lock className="h-4 w-4" />
              </span>
              <span>Ẩn số điện thoại công khai, chỉ mở khi hai bên chốt hẹn</span>
            </li>
          </ul>

          <p className="flex items-center gap-1.5 text-[11px] text-emerald-100/80">
            <ShieldCheck className="h-4 w-4 shrink-0" />
            Không thu ảnh CCCD hay thẻ sinh viên
          </p>
        </div>

        {/* Cột phải: Form Đăng nhập sạch tinh khiết */}
        <div className="space-y-5 p-6 sm:p-8 md:col-span-7">
          <div className="space-y-1">
            <h1 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
              Đăng nhập CamPass
            </h1>
            <p className="text-xs leading-relaxed text-slate-600">
              Đăng nhập để nhắn tin, đặt lịch hẹn xem đồ và tạo combo dọn phòng.
            </p>
          </div>

          {/* Cảnh báo WebView Facebook / Zalo ngay trên nút Google */}
          {webViewInfo?.isInAppWebView ? (
            <button
              type="button"
              onClick={() => setGuideOpen(true)}
              className="flex w-full items-start gap-2.5 rounded-2xl border border-amber-300 bg-amber-50 p-3 text-left text-xs text-amber-950"
            >
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#EA580C]" />
              <span>
                Đang mở từ <strong>{webViewInfo.hostApp}</strong>: Google chặn đăng nhập trong
                app. Bấm vào đây xem cách mở bằng{' '}
                <strong className="underline">
                  {webViewInfo.platform === 'ios' ? 'Safari' : 'Chrome'}
                </strong>{' '}
                hoặc dùng Email bên dưới.
              </span>
            </button>
          ) : null}

          {/* Priority #1: Google OAuth */}
          <Button
            type="button"
            variant="outline"
            size="lg"
            className="w-full border-slate-300/90 bg-white font-bold text-slate-900 hover:bg-slate-50"
            onClick={handleGoogleOAuth}
            disabled={isPending}
          >
            <GoogleLogoSvg />
            <span>Tiếp tục với Google</span>
          </Button>

          <div className="relative flex items-center py-0.5">
            <div className="flex-1 border-t border-slate-200" />
            <span className="px-3 text-[11px] font-medium text-slate-400">
              hoặc bằng Email
            </span>
            <div className="flex-1 border-t border-slate-200" />
          </div>

          <form onSubmit={handleSupabaseEmailAuth} className="space-y-3.5">
            <div className="space-y-1.5">
              <Label htmlFor="login-email">Địa chỉ email</Label>
              <Input
                id="login-email"
                type="email"
                required
                autoComplete="email"
                placeholder="ban@sv.hust.edu.vn hoặc email cá nhân"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>

            {supabaseConfigured ? (
              <div className="space-y-1.5">
                <Label htmlFor="login-password">Mật khẩu</Label>
                <Input
                  id="login-password"
                  type="password"
                  required
                  minLength={6}
                  autoComplete={isSignUp ? 'new-password' : 'current-password'}
                  placeholder="••••••••"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              </div>
            ) : null}

            <TurnstileWidget onTokenChange={setTurnstileToken} />

            <Button type="submit" size="lg" className="w-full" disabled={isPending}>
              <Mail className="h-4 w-4" />
              {supabaseConfigured
                ? isSignUp
                  ? 'Tạo tài khoản mới'
                  : 'Tiếp tục bằng email'
                : 'Tiếp tục bằng email'}
            </Button>

            {supabaseConfigured ? (
              <button
                type="button"
                onClick={() => setIsSignUp((v) => !v)}
                className="w-full py-1 text-center text-xs font-semibold text-[#047857] hover:underline cursor-pointer"
              >
                {isSignUp
                  ? 'Đã có tài khoản? Chuyển sang Đăng nhập'
                  : 'Chưa có tài khoản? Đăng ký mới'}
              </button>
            ) : null}
          </form>
        </div>
      </div>

      {/* Local Sandbox Accounts (chỉ hiển thị ở local dev) */}
      {allowLocalDemo ? (
        <div className="surface-card space-y-3 rounded-2xl border-emerald-200/80 bg-[#ECFDF5]/60 p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="flex items-center gap-1.5 text-xs font-bold text-slate-900">
              <Sparkles className="h-4 w-4 text-[#059669]" />
              Vào nhanh bằng tài khoản mẫu (Môi trường thử nghiệm)
            </p>
            <Badge variant="default">Thử nghiệm</Badge>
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
              <UserCheck className="h-4 w-4 shrink-0 text-[#4F46E5]" />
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
      ) : null}

      {webViewInfo ? (
        <WebViewGuideSheet
          open={guideOpen}
          onOpenChange={setGuideOpen}
          detection={webViewInfo}
        />
      ) : null}
    </div>
  );
}
