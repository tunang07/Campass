'use client';

import React, { useState, useTransition } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { Lock, LogOut, ShieldCheck, Trash2, ExternalLink } from 'lucide-react';
import {
  permanentlyDeleteAccountAction,
  signOutAction,
  updateProfileAction,
} from '@/actions/auth.actions';
import {
  HANOI_DISTRICTS,
  HANOI_DISTRICT_LABELS,
  type HanoiDistrict,
} from '@/lib/constants/hanoi';
import { Button } from '@/components/ui/button';
import { Input, Label } from '@/components/ui/input';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';

export function ProfileManager({
  profile,
  maskedPhone,
  landmarks,
}: {
  profile: {
    id: string;
    username: string;
    email: string;
    eduEmail: string | null;
    fullName: string;
    dateOfBirth: string;
    hanoiDistrict: HanoiDistrict;
    primaryLandmarkId: number | null;
    isEduVerified: boolean;
    trustScore: number;
    ageTier: string;
    hasEncryptedPhoneV1: boolean;
  };
  maskedPhone: string | null;
  landmarks: Array<{ id: number; name: string; district: HanoiDistrict }>;
}): React.JSX.Element {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  const [fullName, setFullName] = useState(profile.fullName);
  const [hanoiDistrict, setHanoiDistrict] = useState<HanoiDistrict>(
    profile.hanoiDistrict
  );
  const [primaryLandmarkId, setPrimaryLandmarkId] = useState<number | ''>(
    profile.primaryLandmarkId ?? ''
  );
  const [rawPhone, setRawPhone] = useState('');
  const [confirmDeleteWord, setConfirmDeleteWord] = useState('');

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    startTransition(async () => {
      const res = await updateProfileAction({
        fullName,
        hanoiDistrict,
        primaryLandmarkId:
          typeof primaryLandmarkId === 'number' ? primaryLandmarkId : null,
        rawPhone,
      });
      if (!res.ok) {
        toast.error(res.message);
        return;
      }
      setRawPhone('');
      toast.success('Đã lưu hồ sơ và bảo vệ số điện thoại của bạn');
      router.refresh();
    });
  };

  const handleSignOut = () => {
    startTransition(async () => {
      await signOutAction();
      toast.success('Đã đăng xuất');
      router.push('/login');
      router.refresh();
    });
  };

  const handlePermanentDelete = (e: React.FormEvent) => {
    e.preventDefault();
    startTransition(async () => {
      const res = await permanentlyDeleteAccountAction(confirmDeleteWord);
      if (!res.ok) {
        toast.error(res.message);
        return;
      }
      toast.success('Tài khoản và dữ liệu cá nhân đã được xóa vĩnh viễn.');
      router.push('/');
      router.refresh();
    });
  };

  return (
    <div className="space-y-6">
      {/* Dashboard Quick Tabs */}
      <div className="flex flex-wrap gap-2">
        <Button asChild variant="outline" size="sm">
          <Link href="/dashboard">Tổng quan</Link>
        </Button>
        <Button asChild variant="default" size="sm">
          <Link href="/dashboard/profile">Hồ sơ &amp; Bảo mật</Link>
        </Button>
        <Button asChild variant="outline" size="sm">
          <Link href="/dashboard/verification">Huy hiệu .edu.vn</Link>
        </Button>
        <Button asChild variant="outline" size="sm">
          <Link href="/dashboard/listings">Tin đăng của tôi</Link>
        </Button>
        <Button asChild variant="outline" size="sm">
          <Link href="/dashboard/wishlist">Wishlist Giáo trình</Link>
        </Button>
        <Button asChild variant="subtle" size="sm">
          <Link href={`/u/${profile.username}`}>
            Hồ sơ công khai
            <ExternalLink className="h-3.5 w-3.5" />
          </Link>
        </Button>
      </div>

      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle>Hồ sơ Cá nhân (@{profile.username})</CardTitle>
              <CardDescription>{profile.email}</CardDescription>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {profile.isEduVerified ? (
                <Badge variant="edu">Đã xác thực .edu.vn</Badge>
              ) : (
                <Badge variant="neutral">Chưa gắn .edu.vn</Badge>
              )}
              <Badge variant="default">Uy tín: {profile.trustScore}</Badge>
              <Badge variant="metro">
                {profile.ageTier === 'MINOR_16_17' ? 'Nhóm 16–17 tuổi' : 'Thành viên 18+'}
              </Badge>
            </div>
          </div>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSave} className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="pf-name">Họ và tên</Label>
                <Input
                  id="pf-name"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="pf-district">Quận / Khu vực Hà Nội</Label>
                <select
                  id="pf-district"
                  value={hanoiDistrict}
                  onChange={(e) => {
                    setHanoiDistrict(e.target.value as HanoiDistrict);
                    setPrimaryLandmarkId('');
                  }}
                  className="flex min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm"
                >
                  {HANOI_DISTRICTS.map((dist) => (
                    <option key={dist} value={dist}>
                      {HANOI_DISTRICT_LABELS[dist]}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="pf-landmark">Trường / Ga Metro ưu tiên</Label>
                <select
                  id="pf-landmark"
                  value={primaryLandmarkId}
                  onChange={(e) =>
                    setPrimaryLandmarkId(e.target.value ? Number(e.target.value) : '')
                  }
                  className="flex min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm"
                >
                  <option value="">-- Chọn điểm mốc --</option>
                  {landmarks
                    .filter((l) => l.district === hanoiDistrict)
                    .map((lm) => (
                      <option key={lm.id} value={lm.id}>
                        {lm.name}
                      </option>
                    ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="pf-phone">
                  Cập nhật số điện thoại liên hệ
                </Label>
                <Input
                  id="pf-phone"
                  type="tel"
                  value={rawPhone}
                  onChange={(e) => setRawPhone(e.target.value)}
                  placeholder={
                    maskedPhone
                      ? `Đang bảo vệ: ${maskedPhone}`
                      : 'Nhập SĐT di động 10 số'
                  }
                />
                {profile.hasEncryptedPhoneV1 ? (
                  <p className="flex items-center gap-1 text-[11px] text-emerald-700">
                    <Lock className="h-3 w-3" />
                    SĐT đang được ẩn bảo mật và chỉ mở cho hai bên khi lịch hẹn đã chốt
                  </p>
                ) : null}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
              <Button type="submit" disabled={isPending}>
                <ShieldCheck className="h-4 w-4" />
                Lưu thay đổi hồ sơ
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={handleSignOut}
                disabled={isPending}
              >
                <LogOut className="h-4 w-4" />
                Đăng xuất
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {/* Danger Zone — Right to Erasure (Luật BVDLCN 2025) */}
      <Card id="danger-zone" className="border-rose-300 bg-rose-50/40">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base text-rose-900">
            <Trash2 className="h-5 w-5 text-rose-600" />
            Xóa Vĩnh Viễn Tài Khoản (Quyền Xóa Dữ Liệu — Luật BVDLCN 2025)
          </CardTitle>
          <CardDescription className="text-rose-900/80">
            Thao tác này sẽ xóa sạch số điện thoại, ẩn danh thông tin cá nhân, gỡ tin đăng, xóa
            ảnh đã tải lên và đăng xuất ngay lập tức.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handlePermanentDelete} className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="del-confirm">
                Nhập cụm từ <code>XOA TAI KHOAN</code> để xác nhận:
              </Label>
              <Input
                id="del-confirm"
                value={confirmDeleteWord}
                onChange={(e) => setConfirmDeleteWord(e.target.value)}
                placeholder="XOA TAI KHOAN"
              />
            </div>
            <Button
              type="submit"
              variant="destructive"
              disabled={
                isPending || confirmDeleteWord.trim().toUpperCase() !== 'XOA TAI KHOAN'
              }
            >
              <Trash2 className="h-4 w-4" />
              Xóa vĩnh viễn tài khoản & ẩn danh PII
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
