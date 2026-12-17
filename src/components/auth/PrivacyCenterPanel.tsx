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

export function PrivacyCenterPanel({
  username,
  consentVersion,
  sessionVersion,
}: {
  username: string;
  consentVersion: string;
  sessionVersion: number;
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
      toast.success(
        `Đã thu hồi mọi phiên đăng nhập cũ (phiên bản bảo mật v${res.data.nextSessionVersion}).`
      );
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
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Badge variant="default">Luật BVDLCN 2025 • Quyền tự chủ dữ liệu</Badge>
            <Badge variant="neutral">
              Phiên bản đồng thuận v{consentVersion} • Phiên v{sessionVersion}
            </Badge>
          </div>
          <CardTitle className="mt-1 flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-[#047857]" />
            Trung tâm Quyền riêng tư &amp; Bảo vệ Dữ liệu Cá nhân
          </CardTitle>
          <CardDescription>
            CamPass không bao giờ thu thập CCCD, không lưu tọa độ GPS thô khi Check-in điểm hẹn,
            tự động xóa siêu dữ liệu EXIF trên mọi bức ảnh và tự hủy ảnh đính kèm trong Chat sau
            60 ngày.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-col justify-between gap-3 rounded-2xl border border-slate-200 bg-slate-50 p-4 sm:flex-row sm:items-center">
            <div className="space-y-1">
              <p className="flex items-center gap-1.5 text-sm font-semibold text-slate-900">
                <FileJson className="h-4 w-4 text-[#047857]" />
                Trích xuất toàn bộ dữ liệu của tôi (.JSON)
              </p>
              <p className="text-xs text-slate-600">
                Bao gồm hồ sơ, tin đã đăng, lịch hẹn, sổ cái CamCoin và nhận xét do bạn viết (ẩn
                danh 100% thông tin nhạy cảm của đối phương).
              </p>
            </div>
            <Button
              type="button"
              onClick={handleExportJson}
              disabled={isPending}
              className="shrink-0"
            >
              <Download className="h-4 w-4" />
              Tải tệp JSON
            </Button>
          </div>

          <div className="flex flex-col justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 sm:flex-row sm:items-center">
            <div className="space-y-1">
              <p className="text-sm font-semibold text-slate-900">
                Thu hồi toàn bộ phiên đăng nhập trên mọi thiết bị
              </p>
              <p className="text-xs text-slate-600">
                Tăng chỉ số <code className="rounded bg-slate-100 px-1">session_version</code> và
                ngắt kết nối WebSocket tức thì trên các máy tính/điện thoại khác.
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
            Quyền được lãng quên (Xóa &amp; Ẩn danh tài khoản vĩnh viễn)
          </CardTitle>
          <CardDescription className="text-xs text-red-800">
            Xóa vật lý khóa đăng nhập, SĐT mã hóa, kênh thông báo, đưa 100% ảnh đã tải lên vào hàng
            đợi xóa S3 và ẩn danh toàn bộ tin nhắn cũ. Thao tác này không thể hoàn tác.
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
