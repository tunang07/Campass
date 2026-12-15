'use client';

import React, { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { Building2, Lock, QrCode, ShieldCheck, Trash2 } from 'lucide-react';
import {
  updateMyPayoutBankAction,
  type PayoutBankSummaryDto,
} from '@/actions/auth.actions';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Input, Label } from '@/components/ui/input';

export interface PayoutBankOption {
  readonly bin: string;
  readonly shortName: string;
  readonly name: string;
}

export function PayoutBankCard({
  initialBank,
  banks,
}: {
  initialBank: PayoutBankSummaryDto;
  banks: readonly PayoutBankOption[];
}): React.JSX.Element {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [bankSummary, setBankSummary] =
    useState<PayoutBankSummaryDto>(initialBank);
  const [bankBin, setBankBin] = useState<string>(
    initialBank.bankBin ?? banks[0]?.bin ?? '970436'
  );
  const [accountNumber, setAccountNumber] = useState<string>('');
  const [accountHolderName, setAccountHolderName] = useState<string>(
    initialBank.accountHolderName ?? ''
  );

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    startTransition(async () => {
      const res = await updateMyPayoutBankAction({
        bankBin,
        accountNumber: accountNumber.trim(),
        accountHolderName: accountHolderName.trim() || undefined,
      });
      if (!res.ok) {
        toast.error(res.message);
        return;
      }
      setBankSummary(res.data);
      setAccountNumber('');
      setAccountHolderName(res.data.accountHolderName ?? '');
      toast.success(
        'Đã mã hóa & lưu tài khoản VietQR nhận tiền trực tiếp tại điểm hẹn.'
      );
      router.refresh();
    });
  };

  const handleClear = () => {
    startTransition(async () => {
      const res = await updateMyPayoutBankAction({ clear: true });
      if (!res.ok) {
        toast.error(res.message);
        return;
      }
      setBankSummary(res.data);
      setAccountNumber('');
      setAccountHolderName('');
      toast.success('Đã gỡ tài khoản ngân hàng VietQR khỏi hồ sơ.');
      router.refresh();
    });
  };

  return (
    <Card>
      <CardHeader className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle className="flex items-center gap-2 text-base font-semibold text-slate-900">
            <QrCode className="h-5 w-5 text-[#047857]" />
            Tài khoản nhận chuyển khoản VietQR P2P (0% phí)
          </CardTitle>
          <Badge variant={bankSummary.hasBankConfigured ? 'default' : 'neutral'}>
            {bankSummary.hasBankConfigured
              ? 'Đã cấu hình VietQR'
              : 'Chưa cấu hình (Tùy chọn)'}
          </Badge>
        </div>
        <CardDescription className="text-xs leading-relaxed text-slate-600">
          CamPass không giữ tiền trung gian. Tiền chuyển thẳng từ ứng dụng ngân hàng của Người mua
          vào tài khoản của bạn qua chuẩn <strong>VietQR EMVCo Napas 247</strong> khi hai bên gặp
          mặt kiểm tra đồ tận tay (tự mở khóa trong 2 giờ trước giờ hẹn).
        </CardDescription>
      </CardHeader>

      <CardContent className="space-y-4">
        {bankSummary.hasBankConfigured ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-[#ECFDF5]/70 px-4 py-3 text-xs">
            <div className="space-y-0.5">
              <p className="flex items-center gap-1.5 font-bold text-[#065F46]">
                <Building2 className="h-4 w-4 text-[#047857]" />
                {bankSummary.bankShortName} • STK:{' '}
                <span className="font-mono tracking-wider">
                  {bankSummary.maskedAccountNumber}
                </span>
              </p>
              {bankSummary.accountHolderName ? (
                <p className="font-semibold text-slate-700">
                  Chủ TK: {bankSummary.accountHolderName}
                </p>
              ) : null}
              <p className="flex items-center gap-1 text-[11px] text-emerald-800/80">
                <Lock className="h-3 w-3 shrink-0" />
                STK gốc được mã hóa AES-256-GCM và không bao giờ hiển thị công khai trên tin đăng.
              </p>
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={isPending}
              onClick={handleClear}
              className="border-rose-200 bg-white text-rose-700 hover:bg-rose-50"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Gỡ tài khoản
            </Button>
          </div>
        ) : null}

        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="payout-bank-bin">Ngân hàng (Napas 247)</Label>
              <select
                id="payout-bank-bin"
                value={bankBin}
                onChange={(e) => setBankBin(e.target.value)}
                className="flex min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900"
              >
                {banks.map((b) => (
                  <option key={b.bin} value={b.bin}>
                    {b.shortName} ({b.bin}) — {b.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="payout-account-number">
                Số tài khoản nhận tiền
              </Label>
              <Input
                id="payout-account-number"
                required
                autoComplete="off"
                value={accountNumber}
                onChange={(e) => setAccountNumber(e.target.value)}
                maxLength={19}
                placeholder={
                  bankSummary.maskedAccountNumber
                    ? `Đang lưu: ${bankSummary.maskedAccountNumber} (nhập STK mới để đổi)`
                    : 'Nhập 4–19 ký tự chữ/số (không khoảng trắng)'
                }
                className="font-mono"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="payout-holder-name">
              Tên chủ tài khoản (tùy chọn — in hoa không dấu để Người mua đối chiếu)
            </Label>
            <Input
              id="payout-holder-name"
              value={accountHolderName}
              onChange={(e) => setAccountHolderName(e.target.value)}
              maxLength={80}
              placeholder="VD: NGUYEN VAN MINH"
            />
          </div>

          <Button
            type="submit"
            disabled={isPending || accountNumber.trim().length < 4}
          >
            <ShieldCheck className="h-4 w-4" />
            {bankSummary.hasBankConfigured
              ? 'Cập nhật tài khoản VietQR'
              : 'Lưu tài khoản VietQR'}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
