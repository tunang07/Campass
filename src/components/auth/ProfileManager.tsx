'use client';

import React, { useState, useTransition } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import {
  ArrowRight,
  ExternalLink,
  Lock,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import {
  permanentlyDeleteAccountAction,
  updateProfileAction,
} from '@/actions/auth.actions';
import {
  DistrictLandmarkSelect,
  type DistrictLandmarkOption,
} from '@/components/shared/DistrictLandmarkSelect';
import type { AgeTier } from '@/lib/age-guard';
import type { HanoiDistrict } from '@/lib/constants/locations';
import { formatUsernameHandle } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input, Label } from '@/components/ui/input';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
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
  landmarks: DistrictLandmarkOption[];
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
  const [clearPhone, setClearPhone] = useState(false);
  const [confirmDeleteWord, setConfirmDeleteWord] = useState('');

  const resolvedAgeTier: AgeTier =
    profile.ageTier === 'MINOR_16_17'
      ? 'MINOR_16_17'
      : profile.ageTier === 'UNDER_16'
        ? 'UNDER_16'
        : 'ADULT_18_PLUS';

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    startTransition(async () => {
      const res = await updateProfileAction({
        fullName,
        hanoiDistrict,
        primaryLandmarkId:
          typeof primaryLandmarkId === 'number' ? primaryLandmarkId : null,
        rawPhone,
        clearPhone,
      });
      if (!res.ok) {
        toast.error(res.message);
        return;
      }
      setRawPhone('');
      setClearPhone(false);
      toast.success('Đã lưu thay đổi hồ sơ');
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
      toast.success('Tài khoản của bạn đã được xóa vĩnh viễn.');
      router.push('/');
      router.refresh();
    });
  };

  const normalizedHandle = formatUsernameHandle(profile.username);

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader className="space-y-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 space-y-0.5">
              <CardTitle className="text-lg font-semibold text-slate-900">
                Hồ sơ cá nhân ({normalizedHandle})
              </CardTitle>
              <CardDescription className="text-xs text-slate-600">
                {profile.email}
              </CardDescription>
            </div>

            <Button asChild variant="outline" size="sm" className="shrink-0">
              <Link href={`/u/${profile.username.toLowerCase()}`}>
                Hồ sơ công khai
                <ExternalLink className="h-3.5 w-3.5" />
              </Link>
            </Button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {profile.isEduVerified ? (
              <Badge variant="edu">Đã xác thực .edu.vn</Badge>
            ) : (
              <Link
                href="/dashboard/verification"
                className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-800 transition-colors hover:bg-amber-100"
              >
                <span>Xác thực .edu.vn ngay</span>
                <ArrowRight className="h-3 w-3" />
              </Link>
            )}
            <Badge variant="default" className="tabular-nums">
              Uy tín: {profile.trustScore}
            </Badge>
            <Badge variant="metro">
              {profile.ageTier === 'MINOR_16_17'
                ? 'Nhóm 16–17 tuổi'
                : 'Thành viên 18+'}
            </Badge>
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
                <Label htmlFor="pf-phone">
                  Cập nhật số điện thoại liên hệ
                </Label>
                <Input
                  id="pf-phone"
                  type="tel"
                  disabled={clearPhone}
                  value={rawPhone}
                  onChange={(e) => setRawPhone(e.target.value)}
                  placeholder={
                    maskedPhone
                      ? `Đang bảo vệ: ${maskedPhone}`
                      : 'Nhập số điện thoại 10 số'
                  }
                />
                {profile.hasEncryptedPhoneV1 ? (
                  <div className="space-y-1.5">
                    <p className="flex items-center gap-1 text-xs text-emerald-700">
                      <Lock className="h-3 w-3 shrink-0" />
                      Số điện thoại luôn được ẩn và chỉ mở cho hai bên khi lịch hẹn đã chốt
                    </p>
                    <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-slate-600">
                      <input
                        type="checkbox"
                        checked={clearPhone}
                        onChange={(e) => {
                          setClearPhone(e.target.checked);
                          if (e.target.checked) {
                            setRawPhone('');
                          }
                        }}
                        className="h-3.5 w-3.5 rounded border-slate-300 accent-rose-600"
                      />
                      <span>Gỡ số điện thoại đã lưu khỏi hồ sơ</span>
                    </label>
                  </div>
                ) : null}
              </div>
            </div>

            <DistrictLandmarkSelect
              landmarks={landmarks}
              ageTier={resolvedAgeTier}
              district={hanoiDistrict}
              landmarkId={primaryLandmarkId}
              onDistrictChange={setHanoiDistrict}
              onLandmarkChange={setPrimaryLandmarkId}
              districtId="pf-district"
              landmarkSelectId="pf-landmark"
              districtLabel="Khu vực Hà Nội"
              landmarkLabel="Trường hoặc ga Metro ưu tiên"
              landmarkPlaceholder="Chọn điểm hẹn quen thuộc"
              allowEmptyLandmark
              showSafeSpotHint={false}
            />

            <div className="pt-2">
              <Button type="submit" disabled={isPending}>
                <ShieldCheck className="h-4 w-4" />
                Lưu thay đổi hồ sơ
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      <Card id="danger-zone" className="border-rose-200 bg-rose-50/40">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base font-semibold text-rose-900">
            <Trash2 className="h-5 w-5 shrink-0 text-rose-600" />
            Xóa vĩnh viễn tài khoản
          </CardTitle>
          <CardDescription className="text-xs leading-relaxed text-rose-900/80">
            Toàn bộ số điện thoại, tin đăng và ảnh đã tải lên của bạn sẽ bị xóa vĩnh viễn và không
            thể khôi phục.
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
                isPending ||
                confirmDeleteWord.trim().toUpperCase() !== 'XOA TAI KHOAN'
              }
            >
              <Trash2 className="h-4 w-4" />
              Xóa vĩnh viễn tài khoản
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
