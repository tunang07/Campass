'use client';

import React, { useState, useTransition } from 'react';
import { toast } from 'sonner';
import {
  BellOff,
  BellRing,
  CheckCircle2,
  ExternalLink,
  Loader2,
  RefreshCw,
  Send,
} from 'lucide-react';
import {
  createTelegramConnectLinkAction,
  disconnectTelegramAction,
  getMyNotificationStatusAction,
  type UserNotificationStatusDto,
} from '@/actions/notification.actions';
import { ConfirmActionDialog } from '@/components/shared/ConfirmActionDialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';

export function TelegramNotificationCard({
  initialStatus,
}: {
  initialStatus: UserNotificationStatusDto;
}): React.JSX.Element {
  const [status, setStatus] = useState<UserNotificationStatusDto>(initialStatus);
  const [pendingDeepLink, setPendingDeepLink] = useState<{
    url: string;
    expiresAtIso: string;
  } | null>(null);
  const [confirmDisconnectOpen, setConfirmDisconnectOpen] = useState(false);
  const [isPending, startTransition] = useTransition();

  const handleConnect = () => {
    startTransition(async () => {
      try {
        const res = await createTelegramConnectLinkAction();
        if (!res.ok) {
          toast.error(res.message);
          return;
        }

        if (
          !res.data.enabled ||
          !res.data.deepLinkUrl ||
          !res.data.expiresAtIso
        ) {
          toast.info(
            'Thông báo Telegram tạm chưa khả dụng. Bạn vẫn nhận thông báo qua Email.'
          );
          return;
        }

        setPendingDeepLink({
          url: res.data.deepLinkUrl,
          expiresAtIso: res.data.expiresAtIso,
        });
        const opened = window.open(
          res.data.deepLinkUrl,
          '_blank',
          'noopener,noreferrer'
        );
        if (opened) {
          toast.success(
            'Đã mở Telegram — bấm Start để kích hoạt thông báo tức thì (hiệu lực 10 phút).'
          );
        } else {
          toast.info(
            'Trình duyệt chặn mở tab tự động — hãy bấm vào nút "Mở liên kết Telegram" ngay bên dưới.'
          );
        }
      } catch {
        toast.error('Mất kết nối tạm thời khi tạo liên kết Telegram.');
      }
    });
  };

  const handleDisconnect = () => {
    startTransition(async () => {
      try {
        const res = await disconnectTelegramAction();
        if (!res.ok) {
          toast.error(res.message);
          return;
        }
        setStatus((prev) => ({ ...prev, telegramConnected: false }));
        setPendingDeepLink(null);
        setConfirmDisconnectOpen(false);
        toast.success('Đã tắt thông báo Telegram.');
      } catch {
        toast.error('Không thể ngắt kết nối Telegram lúc này. Vui lòng thử lại.');
      }
    });
  };

  const handleRefreshStatus = () => {
    startTransition(async () => {
      try {
        const res = await getMyNotificationStatusAction();
        if (!res.ok) {
          toast.error(res.message);
          return;
        }
        setStatus(res.data);
        if (res.data.telegramConnected) {
          setPendingDeepLink(null);
          toast.success('Đã xác nhận kết nối Telegram thành công!');
        } else {
          toast.info('Chưa thấy xác nhận /start từ Telegram.');
        }
      } catch {
        toast.error('Không thể kiểm tra trạng thái Telegram lúc này.');
      }
    });
  };

  return (
    <section className="rounded-xl border border-[#E7E5E0] bg-white p-5">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#ECFDF5] text-[#065F46]">
              <Send className="h-4 w-4" />
            </span>
            <h2 className="text-sm font-semibold text-[#1C1917]">
              Thông báo qua Telegram
            </h2>
            {status.telegramConnected ? (
              <Badge variant="edu">
                <CheckCircle2 className="h-3 w-3" />
                Đã kết nối
              </Badge>
            ) : (
              <Badge variant="neutral">Chưa kết nối</Badge>
            )}
          </div>
          <p className="text-xs text-[#57534E]">
            {status.telegramConnected
              ? 'Tin nhắn, trả giá và lịch hẹn mới sẽ được gửi ngay qua Telegram.'
              : 'Nhận thông báo tin nhắn mới và nhắc lịch hẹn ngay trên Telegram.'}
          </p>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {status.telegramConnected ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isPending}
              onClick={() => setConfirmDisconnectOpen(true)}
            >
              {isPending ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <BellOff className="h-3.5 w-3.5" />
              )}
              Tắt Telegram
            </Button>
          ) : (
            <Button
              type="button"
              size="sm"
              disabled={isPending}
              onClick={handleConnect}
            >
              {isPending ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <BellRing className="h-3.5 w-3.5" />
              )}
              Kết nối Telegram
            </Button>
          )}
        </div>
      </div>

      {pendingDeepLink && !status.telegramConnected ? (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-[#ECFDF5]/60 px-3.5 py-2.5 text-xs text-[#1C1917]">
          <div className="flex flex-wrap items-center gap-2">
            <span>
              Mở Telegram và nhấn <strong>Start</strong> trong vòng 10 phút:
            </span>
            <a
              href={pendingDeepLink.url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-9 items-center gap-1 rounded-md bg-[#065F46] px-3 py-1.5 font-semibold text-white hover:bg-[#047857]"
            >
              Mở liên kết Telegram
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={isPending}
            onClick={handleRefreshStatus}
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Kiểm tra lại
          </Button>
        </div>
      ) : null}

      <ConfirmActionDialog
        open={confirmDisconnectOpen}
        onOpenChange={setConfirmDisconnectOpen}
        title="Ngắt kết nối thông báo Telegram?"
        description="Sau khi tắt, bạn sẽ không còn nhận tin báo tức thì qua Telegram. Hệ thống vẫn duy trì gửi email gộp định kỳ khi có tin nhắn hoặc lịch hẹn mới."
        confirmLabel="Ngắt kết nối"
        cancelLabel="Giữ kết nối"
        variant="danger"
        pending={isPending}
        onConfirm={handleDisconnect}
      />
    </section>
  );
}
