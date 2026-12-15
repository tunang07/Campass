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
  const [isPending, startTransition] = useTransition();

  const handleConnect = () => {
    startTransition(async () => {
      const res = await createTelegramConnectLinkAction();
      if (!res.ok) {
        toast.error(res.message);
        return;
      }

      if (!res.data.enabled || !res.data.deepLinkUrl || !res.data.expiresAtIso) {
        toast.info(
          'Bot Telegram chưa được bật trên môi trường này. Hệ thống vẫn gửi Email gộp mỗi 2 giờ.'
        );
        return;
      }

      setPendingDeepLink({
        url: res.data.deepLinkUrl,
        expiresAtIso: res.data.expiresAtIso,
      });
      window.open(res.data.deepLinkUrl, '_blank', 'noopener,noreferrer');
      toast.success(
        'Đã mở Telegram — bấm Start để kích hoạt thông báo tức thì (hiệu lực 10 phút).'
      );
    });
  };

  const handleDisconnect = () => {
    startTransition(async () => {
      const res = await disconnectTelegramAction();
      if (!res.ok) {
        toast.error(res.message);
        return;
      }
      setStatus((prev) => ({ ...prev, telegramConnected: false }));
      setPendingDeepLink(null);
      toast.success('Đã tắt thông báo Telegram.');
    });
  };

  const handleRefreshStatus = () => {
    startTransition(async () => {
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
    });
  };

  return (
    <section className="rounded-xl border border-zinc-200 bg-white p-5">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-sky-50 text-sky-600">
              <Send className="h-4 w-4" />
            </span>
            <h2 className="text-sm font-semibold text-zinc-900">
              Nhận tin hỏi mua tức thì qua Telegram (1 chạm — hỗ trợ iPhone)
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
          <p className="text-xs leading-relaxed text-zinc-600">
            {status.telegramConnected
              ? 'Tin nhắn hỏi mua, trả giá 1 chạm, chào món Cần tìm và nhắc hẹn 2 giờ sẽ báo ngay qua Telegram (miễn phí, không trễ trên iOS).'
              : 'iPhone không hỗ trợ thông báo đẩy ổn định từ trình duyệt. Nối Telegram 1 chạm để nhận báo tin tức thì; nếu tắt, hệ thống gửi Email gộp tối đa 1 lần / 2 giờ.'}
          </p>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {status.telegramConnected ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isPending}
              onClick={handleDisconnect}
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
              Kết nối Telegram 1 chạm
            </Button>
          )}
        </div>
      </div>

      {pendingDeepLink && !status.telegramConnected ? (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-sky-200 bg-sky-50/70 px-3.5 py-2.5 text-xs text-sky-950">
          <div className="flex flex-wrap items-center gap-2">
            <span>
              Mở Telegram và nhấn <strong>Start</strong> trong vòng 10 phút:
            </span>
            <a
              href={pendingDeepLink.url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 font-semibold text-sky-700 underline"
            >
              Mở liên kết Telegram
              <ExternalLink className="h-3 w-3" />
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
    </section>
  );
}
