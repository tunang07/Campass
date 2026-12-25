'use client';

import React, { useEffect, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { AlertTriangle, Mail } from 'lucide-react';
import {
  confirmNativePasswordResetAction,
  registerNativeAccountAction,
  requestPasswordResetAction,
  signInNativeAccountAction,
} from '@/actions/auth.actions';
import {
  AUTH_ERROR_MESSAGES,
  GoogleLogoSvg,
  PasswordResetConfirmFields,
} from '@/components/auth/LoginAuthHelpers';
import { LoginBrandingColumn } from '@/components/auth/LoginBrandingAndDemo';
import { TurnstileWidget } from '@/components/security/TurnstileWidget';
import { WebViewGuideSheet } from '@/components/shared/WebViewGuardBanner';
import { createSupabaseBrowserClient } from '@/lib/supabase/client';
import {
  detectInAppWebView,
  type WebViewDetection,
} from '@/lib/webview';
import { Button } from '@/components/ui/button';
import { Input, Label } from '@/components/ui/input';

export function LoginForm({
  supabaseConfigured,
  nextPath,
  initialErrorCode,
  turnstileSiteKey,
}: {
  supabaseConfigured: boolean;
  nextPath: string;
  initialErrorCode?: string;
  turnstileSiteKey?: string;
}): React.JSX.Element {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [resetOtpCode, setResetOtpCode] = useState('');
  const [authMode, setAuthMode] = useState<
    'signin' | 'signup' | 'reset' | 'reset_confirm'
  >('signin');
  const [webViewInfo, setWebViewInfo] = useState<WebViewDetection | null>(null);
  const [guideOpen, setGuideOpen] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState<string>('');
  const [turnstileResetKey, setTurnstileResetKey] = useState(0);
  const [emailFormEngaged, setEmailFormEngaged] = useState(false);
  const initialErrorBanner = initialErrorCode
    ? AUTH_ERROR_MESSAGES[initialErrorCode] ?? 'Đăng nhập không thành công. Vui lòng thử lại.'
    : null;

  const resetTurnstile = () => {
    setTurnstileToken('');
    setTurnstileResetKey((k) => k + 1);
  };

  useEffect(() => {
    const info = detectInAppWebView(window.navigator.userAgent);
    if (info.isInAppWebView) {
      setWebViewInfo(info);
    }
  }, []);

  const handleNativeOrEmailAuth = (e: React.FormEvent) => {
    e.preventDefault();
    startTransition(async () => {
      try {
        if (authMode === 'reset') {
          const res = await requestPasswordResetAction({
            email,
            turnstileToken: turnstileToken || undefined,
          });
          resetTurnstile();
          if (!res.ok) {
            toast.error(res.message);
            return;
          }
          toast.success(res.data.message);
          setResetOtpCode('');
          setPassword('');
          setAuthMode('reset_confirm');
          return;
        }

        if (authMode === 'reset_confirm') {
          const res = await confirmNativePasswordResetAction({
            email,
            otpCode: resetOtpCode,
            newPassword: password,
            turnstileToken: turnstileToken || undefined,
          });
          resetTurnstile();
          if (!res.ok) {
            toast.error(res.message);
            return;
          }
          toast.success(
            'Đã đặt lại mật khẩu thành công! Bạn có thể đăng nhập bằng mật khẩu mới.'
          );
          setResetOtpCode('');
          setPassword('');
          setAuthMode('signin');
          return;
        }

        if (authMode === 'signup') {
          const res = await registerNativeAccountAction({
            email,
            password,
            turnstileToken: turnstileToken || undefined,
          });
          if (!res.ok) {
            resetTurnstile();
            toast.error(res.message);
            return;
          }
          toast.success(
            'Tạo tài khoản thành công! Đang chuyển sang thiết lập hồ sơ 2 bước...'
          );
          router.push('/onboarding');
          router.refresh();
          return;
        }

        const res = await signInNativeAccountAction({
          email,
          password,
          turnstileToken: turnstileToken || undefined,
        });
        if (!res.ok) {
          resetTurnstile();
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
      } catch {
        resetTurnstile();
        toast.error('Mất kết nối máy chủ. Vui lòng thử lại sau ít giây.');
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
        'Đăng nhập Google chưa khả dụng lúc này. Vui lòng dùng Email bên dưới.'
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

  return (
    <div className="space-y-5">
      <div className="overflow-hidden rounded-3xl border border-slate-200/80 bg-white shadow-[0_14px_40px_-10px_rgba(15,23,42,0.1)] md:grid md:grid-cols-12">
        <LoginBrandingColumn />

        <div className="space-y-5 p-6 sm:p-8 md:col-span-7">
          <div className="space-y-1">
            <h1 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
              Đăng nhập CamPass
            </h1>
            <p className="text-xs leading-relaxed text-slate-600">
              Đăng nhập để nhắn tin, đặt lịch hẹn xem đồ và tạo combo dọn phòng.
            </p>
          </div>

          {initialErrorBanner ? (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-2xl border border-rose-200 bg-rose-50 p-3 text-xs font-medium text-rose-900"
            >
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
              <span>{initialErrorBanner}</span>
            </div>
          ) : null}

          {webViewInfo?.isInAppWebView ? (
            <button
              type="button"
              onClick={() => setGuideOpen(true)}
              className="flex w-full items-start gap-2.5 rounded-2xl border border-amber-300 bg-amber-50 p-3 text-left text-xs text-amber-950"
            >
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#EA580C]" />
              <span>
                Đang mở từ <strong>{webViewInfo.hostApp}</strong>: Google chặn đăng nhập trong app.
                Bấm vào đây xem cách mở bằng{' '}
                <strong className="underline">
                  {webViewInfo.platform === 'ios' ? 'Safari' : 'Chrome'}
                </strong>{' '}
                hoặc dùng Email bên dưới.
              </span>
            </button>
          ) : null}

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

          <form
            onSubmit={handleNativeOrEmailAuth}
            onFocus={() => setEmailFormEngaged(true)}
            className="space-y-3.5"
          >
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

            {authMode === 'reset_confirm' ? (
              <PasswordResetConfirmFields
                resetOtpCode={resetOtpCode}
                password={password}
                onOtpChange={setResetOtpCode}
                onPasswordChange={setPassword}
              />
            ) : authMode !== 'reset' ? (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <Label htmlFor="login-password">Mật khẩu</Label>
                  {authMode === 'signin' ? (
                    <button
                      type="button"
                      onClick={() => setAuthMode('reset')}
                      className="text-xs font-medium text-[#065F46] hover:underline cursor-pointer"
                    >
                      Quên mật khẩu?
                    </button>
                  ) : null}
                </div>
                <Input
                  id="login-password"
                  type="password"
                  required
                  minLength={8}
                  autoComplete={authMode === 'signup' ? 'new-password' : 'current-password'}
                  placeholder="••••••••"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              </div>
            ) : (
              <p className="rounded-xl border border-[#E7E5E0] bg-[#FAF9F6] p-3 text-xs leading-relaxed text-[#57534E]">
                Nhập email tài khoản của bạn để nhận mã xác nhận 6 chữ số hoặc liên kết khôi phục mật khẩu.
              </p>
            )}

            {emailFormEngaged || authMode !== 'signin' ? (
              <TurnstileWidget
                siteKey={turnstileSiteKey}
                onTokenChange={setTurnstileToken}
                resetKey={turnstileResetKey}
              />
            ) : null}

            <Button
              type="submit"
              size="lg"
              className="w-full"
              disabled={isPending}
            >
              <Mail className="h-4 w-4" />
              {authMode === 'reset'
                ? 'Gửi mã xác nhận'
                : authMode === 'reset_confirm'
                  ? 'Xác nhận đặt lại mật khẩu'
                  : authMode === 'signup'
                    ? 'Tạo tài khoản mới'
                    : 'Đăng nhập bằng Email'}
            </Button>

            <button
              type="button"
              onClick={() =>
                setAuthMode((mode) => (mode === 'signin' ? 'signup' : 'signin'))
              }
              className="w-full py-1 text-center text-xs font-semibold text-[#065F46] hover:underline cursor-pointer"
            >
              {authMode === 'signin'
                ? 'Chưa có tài khoản? Đăng ký ngay'
                : 'Đã có tài khoản? Đăng nhập'}
            </button>
          </form>
        </div>
      </div>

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
