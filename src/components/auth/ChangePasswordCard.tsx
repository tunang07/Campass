'use client';

import React, { useState, useTransition } from 'react';
import { toast } from 'sonner';
import { KeyRound } from 'lucide-react';
import { changeNativePasswordAction } from '@/actions/auth.actions';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Input, Label } from '@/components/ui/input';

export function ChangePasswordCard(): React.JSX.Element {
  const [isPending, startTransition] = useTransition();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword !== confirmNewPassword) {
      toast.error('Mật khẩu mới và xác nhận mật khẩu không khớp.');
      return;
    }

    startTransition(async () => {
      const res = await changeNativePasswordAction({
        currentPassword,
        newPassword,
      });
      if (!res.ok) {
        toast.error(res.message);
        return;
      }
      setCurrentPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
      toast.success(
        'Đã đổi mật khẩu thành công và đăng xuất mọi phiên cũ trên thiết bị khác.'
      );
    });
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base font-semibold text-slate-900">
          <KeyRound className="h-4 w-4 text-[#047857]" />
          Đổi mật khẩu đăng nhập
        </CardTitle>
        <CardDescription className="text-xs text-slate-600">
          Sau khi đổi mật khẩu thành công, toàn bộ các thiết bị đã đăng nhập trước đó sẽ tự động bị đăng xuất.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div className="space-y-1.5">
            <Label htmlFor="cp-current">Mật khẩu hiện tại</Label>
            <Input
              id="cp-current"
              type="password"
              required
              autoComplete="current-password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              placeholder="••••••••"
            />
          </div>
          <div className="grid gap-3.5 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="cp-new">Mật khẩu mới (tối thiểu 8 ký tự)</Label>
              <Input
                id="cp-new"
                type="password"
                required
                minLength={8}
                maxLength={128}
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="••••••••"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="cp-confirm">Nhập lại mật khẩu mới</Label>
              <Input
                id="cp-confirm"
                type="password"
                required
                minLength={8}
                maxLength={128}
                autoComplete="new-password"
                value={confirmNewPassword}
                onChange={(e) => setConfirmNewPassword(e.target.value)}
                placeholder="••••••••"
              />
            </div>
          </div>
          <Button type="submit" variant="outline" disabled={isPending}>
            <KeyRound className="h-4 w-4" />
            Cập nhật mật khẩu
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
