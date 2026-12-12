'use client';

import React, { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import {
  adminChangeUserRoleAction,
  adminSetUserBanStatusAction,
  adminToggleSafeSpotAction,
  adminWarnUserAction,
} from '@/actions/admin.actions';
import { ReasonDialog } from '@/components/admin/ReasonDialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import type {
  AdminLedgerEntryRow,
  AdminSafeSpotRow,
  AdminStaffRole,
  AdminUserRow,
} from '@/lib/dal/admin-types';
import { HANOI_DISTRICT_LABELS } from '@/lib/constants/hanoi';

type UserDialog = { kind: 'BAN' | 'UNBAN' | 'WARN'; row: AdminUserRow } | null;

function canActOn(
  viewerId: string,
  viewerRole: AdminStaffRole,
  target: AdminUserRow
): boolean {
  if (target.id === viewerId) return false;
  if (viewerRole === 'MODERATOR' && target.role !== 'USER') return false;
  return true;
}

export function AdminUsersTable({
  rows,
  viewerId,
  viewerRole,
}: {
  rows: AdminUserRow[];
  viewerId: string;
  viewerRole: AdminStaffRole;
}): React.JSX.Element {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [dialog, setDialog] = useState<UserDialog>(null);
  const [penaltyPoints, setPenaltyPoints] = useState(15);

  const handleConfirm = (reason: string) => {
    if (!dialog) return;
    const { kind, row } = dialog;
    startTransition(async () => {
      if (kind === 'WARN') {
        const res = await adminWarnUserAction({
          targetUserId: row.id,
          penaltyPoints,
          reason,
        });
        if (!res.ok) {
          toast.error(res.message);
          return;
        }
        toast.success(
          `Đã cảnh cáo @${row.username}: ${res.data.previousTrustScore} → ${res.data.newTrustScore}`
        );
      } else {
        const res = await adminSetUserBanStatusAction({
          targetUserId: row.id,
          isBanned: kind === 'BAN',
          reason,
        });
        if (!res.ok) {
          toast.error(res.message);
          return;
        }
        toast.success(kind === 'BAN' ? 'Đã khóa tài khoản.' : 'Đã mở khóa tài khoản.');
      }
      setDialog(null);
      router.refresh();
    });
  };

  const handleRoleChange = (row: AdminUserRow, nextRole: 'USER' | 'MODERATOR') => {
    if (nextRole === row.role) return;
    if (!window.confirm(`Đổi vai trò của @${row.username} từ ${row.role} sang ${nextRole}?`)) {
      return;
    }
    startTransition(async () => {
      const res = await adminChangeUserRoleAction({
        targetUserId: row.id,
        newRole: nextRole,
      });
      if (!res.ok) {
        toast.error(res.message);
        return;
      }
      toast.success(`Đã đổi vai trò @${row.username} → ${nextRole}`);
      router.refresh();
    });
  };

  if (rows.length === 0) {
    return (
      <p className="px-3.5 py-8 text-center text-[13px] text-zinc-500">
        Không có thành viên nào khớp bộ lọc.
      </p>
    );
  }

  return (
    <>
      <div className="overflow-x-auto">
        <table className="w-full text-left text-[12px]">
          <thead className="border-b border-zinc-100 text-zinc-500">
            <tr>
              <th className="px-3.5 py-2 font-medium">Thành viên</th>
              <th className="px-2 py-2 font-medium">Vai trò</th>
              <th className="px-2 py-2 text-right font-medium">Trust</th>
              <th className="px-2 py-2 text-right font-medium">Bùng hẹn</th>
              <th className="px-2 py-2 font-medium">Tuổi</th>
              <th className="px-2 py-2 text-right font-medium">CamCoin</th>
              <th className="px-3.5 py-2 text-right font-medium">Thao tác</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-100 tabular-nums">
            {rows.map((row) => {
              const actionable = canActOn(viewerId, viewerRole, row);
              const isSelf = row.id === viewerId;
              return (
                <tr key={row.id} className={row.isBanned ? 'bg-red-50/40' : undefined}>
                  <td className="px-3.5 py-2">
                    <div className="flex flex-wrap items-center gap-1">
                      <span className="font-medium text-zinc-900">@{row.username}</span>
                      {row.isEduVerified ? <Badge variant="edu">.edu.vn</Badge> : null}
                      {row.isBanned ? <Badge variant="danger">Đã khóa</Badge> : null}
                      {isSelf ? <Badge variant="neutral">Bạn</Badge> : null}
                    </div>
                    <p className="text-[11px] text-zinc-500">{row.email}</p>
                  </td>
                  <td className="px-2 py-2">
                    {viewerRole === 'ADMIN' && !isSelf ? (
                      <select
                        aria-label={`Vai trò của @${row.username}`}
                        value={row.role}
                        disabled={isPending}
                        onChange={(e) =>
                          handleRoleChange(row, e.target.value as 'USER' | 'MODERATOR')
                        }
                        className="h-8 rounded-md border border-zinc-200 bg-white px-1.5 text-[12px]"
                      >
                        <option value="USER">USER</option>
                        <option value="MODERATOR">MODERATOR</option>
                        <option value="ADMIN" disabled>
                          ADMIN
                        </option>
                      </select>
                    ) : (
                      <Badge variant={row.role === 'USER' ? 'neutral' : 'warning'}>{row.role}</Badge>
                    )}
                  </td>
                  <td className="px-2 py-2 text-right font-semibold">{row.trustScore}</td>
                  <td className="px-2 py-2 text-right">{row.noShowFlags}</td>
                  <td className="px-2 py-2">
                    {row.ageTier === 'MINOR_16_17' ? '16–17' : row.ageTier === 'ADULT_18_PLUS' ? '18+' : row.ageTier}
                  </td>
                  <td className="px-2 py-2 text-right">
                    {row.camcoinBalance}
                    {row.camcoinStaked > 0 ? (
                      <span className="text-zinc-400"> (+{row.camcoinStaked} cọc)</span>
                    ) : null}
                  </td>
                  <td className="px-3.5 py-2">
                    <div className="flex justify-end gap-1">
                      <Button
                        type="button"
                        size="sm"
                        variant="amber"
                        disabled={isPending || !actionable}
                        onClick={() => setDialog({ kind: 'WARN', row })}
                      >
                        Cảnh cáo
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant={row.isBanned ? 'outline' : 'destructive'}
                        disabled={isPending || !actionable}
                        onClick={() =>
                          setDialog({ kind: row.isBanned ? 'UNBAN' : 'BAN', row })
                        }
                      >
                        {row.isBanned ? 'Mở khóa' : 'Khóa'}
                      </Button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <ReasonDialog
        open={dialog !== null}
        onOpenChange={(open) => {
          if (!open) setDialog(null);
        }}
        title={
          dialog?.kind === 'WARN'
            ? `Cảnh cáo @${dialog.row.username}`
            : dialog?.kind === 'UNBAN'
              ? `Mở khóa @${dialog.row.username}`
              : `Khóa @${dialog?.row.username ?? ''}`
        }
        description={
          dialog?.kind === 'WARN'
            ? 'Trừ điểm tin cậy thật trong cơ sở dữ liệu; điểm không bao giờ xuống dưới 0.'
            : dialog?.kind === 'UNBAN'
              ? 'Tài khoản sẽ có thể đăng nhập và thao tác trở lại.'
              : 'Tài khoản sẽ bị chặn mọi thao tác ngay lập tức.'
        }
        confirmLabel={
          dialog?.kind === 'WARN'
            ? 'Xác nhận cảnh cáo'
            : dialog?.kind === 'UNBAN'
              ? 'Xác nhận mở khóa'
              : 'Xác nhận khóa'
        }
        destructive={dialog?.kind === 'BAN'}
        pending={isPending}
        onConfirm={handleConfirm}
      >
        {dialog?.kind === 'WARN' ? (
          <div className="space-y-1.5">
            <label htmlFor="user-penalty" className="text-xs font-medium text-zinc-700">
              Số điểm trừ
            </label>
            <select
              id="user-penalty"
              value={penaltyPoints}
              onChange={(e) => setPenaltyPoints(Number(e.target.value))}
              className="h-10 w-full rounded-lg border border-zinc-200 bg-white px-3 text-sm"
            >
              {[5, 10, 15, 25, 50].map((points) => (
                <option key={points} value={points}>
                  −{points} điểm
                </option>
              ))}
            </select>
          </div>
        ) : null}
      </ReasonDialog>
    </>
  );
}

export function AdminLedgerTable({
  rows,
}: {
  rows: AdminLedgerEntryRow[];
}): React.JSX.Element {
  if (rows.length === 0) {
    return (
      <p className="px-3.5 py-8 text-center text-[13px] text-zinc-500">
        Sổ cái CamCoin chưa có bút toán nào.
      </p>
    );
  }
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-[12px]">
        <thead className="border-b border-zinc-100 text-zinc-500">
          <tr>
            <th className="px-3.5 py-2 font-medium">Thời gian</th>
            <th className="px-2 py-2 font-medium">Thành viên</th>
            <th className="px-2 py-2 font-medium">Loại</th>
            <th className="px-2 py-2 text-right font-medium">Δ khả dụng</th>
            <th className="px-2 py-2 text-right font-medium">Δ cọc</th>
            <th className="px-2 py-2 text-right font-medium">Số dư sau</th>
            <th className="px-3.5 py-2 font-medium">Ghi chú</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-zinc-100 tabular-nums">
          {rows.map((row) => (
            <tr key={row.id}>
              <td className="whitespace-nowrap px-3.5 py-2">
                {new Date(row.createdAtIso).toLocaleString('vi-VN')}
              </td>
              <td className="px-2 py-2">@{row.username}</td>
              <td className="px-2 py-2 font-mono text-[11px]">{row.actionType}</td>
              <td
                className={`px-2 py-2 text-right font-semibold ${
                  row.deltaAvailable < 0 ? 'text-[#DC2626]' : 'text-[#047857]'
                }`}
              >
                {row.deltaAvailable > 0 ? `+${row.deltaAvailable}` : row.deltaAvailable}
              </td>
              <td className="px-2 py-2 text-right">{row.deltaStaked}</td>
              <td className="px-2 py-2 text-right">{row.balanceAfter}</td>
              <td className="max-w-[280px] truncate px-3.5 py-2 text-zinc-600">{row.note}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function AdminSafeSpotsTable({
  rows,
  canEdit,
}: {
  rows: AdminSafeSpotRow[];
  canEdit: boolean;
}): React.JSX.Element {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  const toggle = (row: AdminSafeSpotRow) => {
    startTransition(async () => {
      const res = await adminToggleSafeSpotAction({
        landmarkId: row.id,
        isMinorSafeSpot: !row.isMinorSafeSpot,
      });
      if (!res.ok) {
        toast.error(res.message);
        return;
      }
      toast.success(
        res.data.isMinorSafeSpot
          ? `Đã bật "${row.shortName}" là điểm hẹn an toàn cho 16–17 tuổi.`
          : `Đã tắt "${row.shortName}" khỏi điểm hẹn an toàn cho 16–17 tuổi.`
      );
      router.refresh();
    });
  };

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-[12px]">
        <thead className="border-b border-zinc-100 text-zinc-500">
          <tr>
            <th className="px-3.5 py-2 font-medium">Điểm hẹn</th>
            <th className="px-2 py-2 font-medium">Quận</th>
            <th className="px-2 py-2 font-medium">Loại</th>
            <th className="px-2 py-2 font-medium">Gợi ý an toàn</th>
            <th className="px-3.5 py-2 text-right font-medium">An toàn 16–17</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-zinc-100">
          {rows.map((row) => (
            <tr key={row.id}>
              <td className="px-3.5 py-2 font-medium text-zinc-900">{row.shortName}</td>
              <td className="px-2 py-2">{HANOI_DISTRICT_LABELS[row.district]}</td>
              <td className="px-2 py-2 font-mono text-[11px]">{row.landmarkType}</td>
              <td className="max-w-[260px] truncate px-2 py-2 text-zinc-600">{row.safeSpotHint}</td>
              <td className="px-3.5 py-2 text-right">
                <button
                  type="button"
                  role="switch"
                  aria-checked={row.isMinorSafeSpot}
                  aria-label={`Điểm hẹn an toàn ${row.shortName}`}
                  disabled={!canEdit || isPending}
                  onClick={() => toggle(row)}
                  className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                    row.isMinorSafeSpot ? 'bg-[#047857]' : 'bg-zinc-300'
                  }`}
                >
                  <span
                    className={`inline-block h-4 w-4 rounded-full bg-white transition-transform ${
                      row.isMinorSafeSpot ? 'translate-x-4' : 'translate-x-0.5'
                    }`}
                  />
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
