'use client';

import React from 'react';
import { Input, Label } from '@/components/ui/input';

export const AUTH_ERROR_MESSAGES: Record<string, string> = {
  missing_code:
    'Phiên đăng nhập Google bị gián đoạn (thiếu mã xác thực). Vui lòng thử lại.',
  oauth_failed:
    'Không thể hoàn tất đăng nhập bằng Google. Vui lòng thử lại hoặc dùng Email.',
  account_banned:
    'Tài khoản này đã bị khóa do vi phạm quy tắc cộng đồng CamPass.',
  account_suspended:
    'Tài khoản này đã bị khóa do vi phạm quy tắc cộng đồng CamPass.',
  account_deleted:
    'Tài khoản này đã được xóa vĩnh viễn và không thể kích hoạt lại.',
};

export function GoogleLogoSvg(): React.JSX.Element {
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

export function PasswordResetConfirmFields({
  resetOtpCode,
  password,
  onOtpChange,
  onPasswordChange,
}: {
  resetOtpCode: string;
  password: string;
  onOtpChange: (value: string) => void;
  onPasswordChange: (value: string) => void;
}): React.JSX.Element {
  return (
    <div className="space-y-3">
      <div className="space-y-1.5">
        <Label htmlFor="login-reset-otp">Mã xác nhận 6 chữ số (từ email)</Label>
        <Input
          id="login-reset-otp"
          type="text"
          inputMode="numeric"
          required
          minLength={6}
          maxLength={6}
          placeholder="123456"
          value={resetOtpCode}
          onChange={(e) =>
            onOtpChange(e.target.value.replace(/\D/g, '').slice(0, 6))
          }
        />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="login-password">Mật khẩu mới</Label>
        <Input
          id="login-password"
          type="password"
          required
          minLength={8}
          autoComplete="new-password"
          placeholder="••••••••"
          value={password}
          onChange={(e) => onPasswordChange(e.target.value)}
        />
      </div>
    </div>
  );
}
