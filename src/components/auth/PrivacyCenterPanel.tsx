'use client';

import React, { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import {
  Download,
  FileJson,
  LogOut,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import {
  exportMyPersonalDataJsonAction,
  permanentlyDeleteAccountAction,
  signOutAllDevicesAction,
} from '@/actions/auth.actions';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Input, Label } from '@/components/ui/input';

export function PrivacyCenterPanel({
  username,
}: {
  username: string;
}): React.JSX.Element {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [deleteWord, setDeleteWord] = useState('');

  const handleExportJson = () => {
    startTransition(async () => {
      const res = await exportMyPersonalDataJsonAction();
      if (!res.ok) {
        toast.error(res.message);
        return;
      }
      const jsonString = JSON.stringify(res.data, null, 2);
      const blob = new Blob([jsonString], {
        type: 'application/json;charset=utf-8',
      });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `campass-pdpl-data-${username}-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
      toast.success('Đã tải xuống bản trích xuất dữ liệu cá nhân (.json)!');
    });
  };

  const handleRevokeAllDevices = () => {
    startTransition(async () => {
      const res = await signOutAllDevicesAction();
      if (!res.ok) {
        toast.error(res.message);
        return;
      }
      toast.success('Đã đăng xuất khỏi tất cả các thiết bị khác.');
      router.push('/login');
      router.refresh();
    });
  };

  const handlePermanentDelete = (e: React.FormEvent) => {
    e.preventDefault();
    startTransition(async () => {
      const res = await permanentlyDeleteAccountAction(deleteWord);
      if (!res.ok) {
        toast.error(res.message);
        return;
      }
      toast.success('Đã xóa và ẩn danh toàn bộ dữ liệu cá nhân của bạn.');
      router.push('/');
      router.refresh();
    });
  };

  return (
    <div className="space-y-6">
      <Card className="border-emerald-200/80">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-[#047857]" />
            Quyền riêng tư &amp; Dữ liệu cá nhân
          </CardTitle>
          <CardDescription>
            Tải bản sao dữ liệu, quản lý phiên đăng nhập hoặc xóa tài khoản của bạn.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-col justify-between gap-3 rounded-2xl border border-slate-200 bg-slate-50 p-4 sm:flex-row sm:items-center">
            <div className="space-y-1">
              <p className="flex items-center gap-1.5 text-sm font-semibold text-slate-900">
                <FileJson className="h-4 w-4 text-[#047857]" />
                Tải xuống dữ liệu của tôi
              </p>
              <p className="text-xs text-slate-600">
                Hồ sơ, tin đã đăng, lịch hẹn và nhận xét của bạn dưới định dạng JSON.
              </p>
            </div>
            <Button
              type="button"
              onClick={handleExportJson}
              disabled={isPending}
              className="shrink-0"
            >
              <Download className="h-4 w-4" />
              Tải dữ liệu
            </Button>
          </div>

          <div className="flex flex-col justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 sm:flex-row sm:items-center">
            <div className="space-y-1">
              <p className="text-sm font-semibold text-slate-900">
                Đăng xuất khỏi tất cả thiết bị
              </p>
              <p className="text-xs text-slate-600">
                Kết thúc phiên đăng nhập trên toàn bộ máy tính và điện thoại khác.
              </p>
            </div>
            <Button
              type="button"
              variant="outline"
              onClick={handleRevokeAllDevices}
              disabled={isPending}
              className="shrink-0"
            >
              <LogOut className="h-4 w-4" />
              Đăng xuất mọi thiết bị
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card className="border-red-200 bg-red-50/30">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base text-red-900">
            <Trash2 className="h-4.5 w-4.5 text-red-600" />
            Xóa vĩnh viễn tài khoản
          </CardTitle>
          <CardDescription className="text-xs text-red-800">
            Xóa toàn bộ thông tin cá nhân, tin đăng và ảnh đã tải lên. Thao tác này không thể hoàn
            tác.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handlePermanentDelete} className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="confirm-delete-word" className="text-xs text-red-900">
                Nhập chính xác cụm từ <strong>XOA TAI KHOAN</strong> để xác nhận:
              </Label>
              <Input
                id="confirm-delete-word"
                value={deleteWord}
                onChange={(e) => setDeleteWord(e.target.value)}
                placeholder="XOA TAI KHOAN"
                className="bg-white"
              />
            </div>
            <Button
              type="submit"
              variant="destructive"
              size="sm"
              disabled={isPending || deleteWord.trim().toUpperCase() !== 'XOA TAI KHOAN'}
            >
              <Trash2 className="h-4 w-4" />
              Xác nhận xóa vĩnh viễn tài khoản
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
