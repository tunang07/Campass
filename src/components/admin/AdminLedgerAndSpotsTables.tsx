'use client';

import React, { useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { adminToggleSafeSpotAction } from '@/actions/admin.actions';
import type {
  AdminLedgerEntryRow,
  AdminSafeSpotRow,
} from '@/lib/dal/admin-types';
import { HANOI_DISTRICT_LABELS } from '@/lib/constants/hanoi';
import { formatVnDateTime } from '@/lib/datetime-vn';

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
                {formatVnDateTime(row.createdAtIso)}
              </td>
              <td className="px-2 py-2">@{row.username}</td>
              <td className="px-2 py-2 font-mono text-[11px]">
                {row.actionType}
              </td>
              <td
                className={`px-2 py-2 text-right font-semibold ${
                  row.deltaAvailable < 0 ? 'text-[#DC2626]' : 'text-[#047857]'
                }`}
              >
                {row.deltaAvailable > 0
                  ? `+${row.deltaAvailable}`
                  : row.deltaAvailable}
              </td>
              <td className="px-2 py-2 text-right">{row.deltaStaked}</td>
              <td className="px-2 py-2 text-right">{row.balanceAfter}</td>
              <td className="max-w-[280px] truncate px-3.5 py-2 text-zinc-600">
                {row.note}
              </td>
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
            <th className="px-3.5 py-2 text-right font-medium">
              An toàn 16–17
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-zinc-100">
          {rows.map((row) => (
            <tr key={row.id}>
              <td className="px-3.5 py-2 font-medium text-zinc-900">
                {row.shortName}
              </td>
              <td className="px-2 py-2">
                {HANOI_DISTRICT_LABELS[row.district]}
              </td>
              <td className="px-2 py-2 font-mono text-[11px]">
                {row.landmarkType}
              </td>
              <td className="max-w-[260px] truncate px-2 py-2 text-zinc-600">
                {row.safeSpotHint}
              </td>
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
