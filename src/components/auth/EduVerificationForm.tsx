'use client';

import React, { useState, useTransition } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { CheckCircle2, GraduationCap, IdCard, MailCheck } from 'lucide-react';
import {
  requestEduVerificationOtpAction,
  verifyEduVerificationOtpAction,
} from '@/actions/auth.actions';
import { Button } from '@/components/ui/button';
import { Input, Label } from '@/components/ui/input';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';

export function EduVerificationForm({
  isEduVerified,
  currentEduEmail,
  emailMode,
  enableEduOtpUi,
}: {
  isEduVerified: boolean;
  currentEduEmail: string | null;
  emailMode: 'console' | 'brevo_live' | 'resend_live';
  enableEduOtpUi: boolean;
}): React.JSX.Element {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [eduEmail, setEduEmail] = useState(currentEduEmail ?? '');
  const [otpCode, setOtpCode] = useState('');
  const [otpRequested, setOtpRequested] = useState(false);
  const [consolePreviewOtp, setConsolePreviewOtp] = useState<string | null>(null);

  const handleRequestOtp = (e: React.FormEvent) => {
    e.preventDefault();
    startTransition(async () => {
      const res = await requestEduVerificationOtpAction(eduEmail);
      if (!res.ok) {
        toast.error(res.message);
        return;
      }
      setOtpRequested(true);
      setConsolePreviewOtp(res.data.devPreviewOtp ?? null);
      toast.success(
        res.data.mode === 'console'
          ? 'Đã xuất mã OTP ra Console Preview (Chế độ 0đ chờ gắn tên miền)'
          : `Đã gửi mã OTP tới ${res.data.sentTo}`
      );
    });
  };

  const handleVerifyOtp = (e: React.FormEvent) => {
    e.preventDefault();
    startTransition(async () => {
      const res = await verifyEduVerificationOtpAction(otpCode);
      if (!res.ok) {
        toast.error(res.message);
        return;
      }
      toast.success('Chúc mừng! Bạn đã nhận Huy hiệu Sinh viên .edu.vn!');
      setOtpRequested(false);
      setConsolePreviewOtp(null);
      router.refresh();
    });
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap gap-2">
        <Button asChild variant="outline" size="sm">
          <Link href="/dashboard/profile">← Quay lại Hồ sơ</Link>
        </Button>
      </div>

      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Badge variant="edu">Zero-ID-Card Policy • Không thu thẻ SV/CCCD</Badge>
            <Badge variant="neutral">EMAIL_MODE={emailMode}</Badge>
          </div>
          <CardTitle className="mt-1 flex items-center gap-2">
            <GraduationCap className="h-6 w-6 text-sky-600" />
            Xác Thực Huy Hiệu Sinh Viên .edu.vn
          </CardTitle>
          <CardDescription>
            Tăng độ tin cậy trên Hộ Chiếu Uy Tín và nhận thưởng điểm cộng đồng mà không cần chụp ảnh
            thẻ sinh viên.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {isEduVerified && currentEduEmail ? (
            <div className="flex items-start gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-950">
              <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />
              <div>
                <p className="font-bold">Tài khoản đã gắn Huy hiệu .edu.vn chính thức</p>
                <p className="mt-0.5 text-xs text-emerald-800">
                  Hộp thư trường đã xác thực: <strong>{currentEduEmail}</strong>
                </p>
              </div>
            </div>
          ) : !enableEduOtpUi ? (
            <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-950">
              Hệ thống đang ở chế độ chờ kích hoạt tên miền riêng (ENABLE_EDU_OTP_UI=false). Ngay
              khi gắn tên miền .id.vn / .vn kèm SPF/DKIM/DMARC, luồng OTP .edu.vn sẽ tự động mở.
            </div>
          ) : (
            <>
              <form onSubmit={handleRequestOtp} className="space-y-3">
                <div className="space-y-1.5">
                  <Label htmlFor="edu-email">Hộp thư trường (.edu.vn)</Label>
                  <Input
                    id="edu-email"
                    type="email"
                    required
                    placeholder="vd: minh.nt@sis.hust.edu.vn hoặc @vnu.edu.vn / @fpt.edu.vn"
                    value={eduEmail}
                    onChange={(e) => setEduEmail(e.target.value)}
                  />
                </div>
                <Button type="submit" disabled={isPending}>
                  <MailCheck className="h-4 w-4" />
                  Gửi mã OTP 6 số tới hộp thư .edu.vn
                </Button>
              </form>

              {consolePreviewOtp ? (
                <div className="rounded-xl border border-sky-200 bg-sky-50 p-3 text-xs text-sky-950">
                  <strong>[EMAIL_MODE=console Preview]:</strong> Mã OTP thử nghiệm của bạn là{' '}
                  <code className="rounded bg-white px-2 py-0.5 text-sm font-extrabold text-sky-800">
                    {consolePreviewOtp}
                  </code>
                </div>
              ) : null}

              {otpRequested ? (
                <form
                  onSubmit={handleVerifyOtp}
                  className="space-y-3 border-t border-slate-200 pt-4"
                >
                  <div className="space-y-1.5">
                    <Label htmlFor="edu-otp">Nhập mã OTP 6 chữ số (HMAC-SHA256)</Label>
                    <Input
                      id="edu-otp"
                      required
                      maxLength={6}
                      pattern="\d{6}"
                      placeholder="123456"
                      value={otpCode}
                      onChange={(e) => setOtpCode(e.target.value)}
                    />
                  </div>
                  <Button type="submit" variant="secondary" disabled={isPending}>
                    Xác nhận & Gắn Huy hiệu .edu.vn
                  </Button>
                </form>
              ) : null}
            </>
          )}

          <div className="flex items-start gap-2 rounded-xl bg-slate-50 p-3 text-xs text-slate-600">
            <IdCard className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" />
            <span>
              Theo nguyên tắc bảo mật CamPass, chúng tôi không lưu mật khẩu email trường và không bao
              giờ yêu cầu ảnh chụp CCCD/Thẻ học sinh.
            </span>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
