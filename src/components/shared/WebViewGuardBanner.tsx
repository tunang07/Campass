'use client';

import React, { useEffect, useState } from 'react';
import { toast } from 'sonner';
import {
  ArrowUpRight,
  Check,
  Copy,
  ExternalLink,
  MoreHorizontal,
  Smartphone,
  X,
} from 'lucide-react';
import {
  buildAndroidChromeIntentUrl,
  detectInAppWebView,
  type WebViewDetection,
} from '@/lib/webview';
import { Button } from '@/components/ui/button';
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerHeader,
  DrawerTitle,
} from '@/components/ui/drawer';

export function WebViewGuideSheet({
  open,
  onOpenChange,
  detection,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  detection: WebViewDetection;
}): React.JSX.Element {
  const [copied, setCopied] = useState(false);

  const handleCopyUrl = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      toast.success('Đã sao chép đường dẫn CamPass! Hãy dán vào Safari hoặc Chrome.');
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      toast.info(
        'Hãy bấm biểu tượng (•••) ở góc trên phải rồi chọn "Mở bằng trình duyệt".'
      );
    }
  };

  const handleOpenAndroidChrome = () => {
    const intentUrl = buildAndroidChromeIntentUrl(window.location.href);
    if (intentUrl) {
      window.location.href = intentUrl;
    } else {
      void handleCopyUrl();
    }
  };

  const targetBrowser = detection.platform === 'ios' ? 'Safari' : 'Chrome';

  return (
    <Drawer open={open} onOpenChange={onOpenChange}>
      <DrawerContent>
        <DrawerHeader>
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-100 px-2.5 py-1 text-[11px] font-bold text-amber-900">
              <Smartphone className="h-3.5 w-3.5" />
              Đang mở trong {detection.hostApp ?? 'ứng dụng'}
            </span>
            <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-600">
              Góc trên phải
              <ArrowUpRight className="h-3.5 w-3.5 text-emerald-600" />
            </span>
          </div>
          <DrawerTitle className="mt-2">
            Mở bằng {targetBrowser} để đăng nhập Google &amp; tải ảnh mượt nhất
          </DrawerTitle>
          <DrawerDescription>
            Trình duyệt nội bộ của {detection.hostApp ?? 'Facebook / Zalo'} chặn đăng nhập Google
            OAuth (lỗi 403) và hay gặp lỗi khi chọn ảnh iPhone <code>.HEIC</code>. Bạn vẫn có thể
            xem tin thoải mái ngay tại đây, hoặc chuyển sang {targetBrowser} trong 2 giây:
          </DrawerDescription>
        </DrawerHeader>

        <div className="space-y-3">
          {/* Hướng dẫn trực quan 2 bước trỏ góc trên phải */}
          <div className="rounded-2xl border border-slate-200/80 bg-[#F6F8FA] p-4">
            <ol className="space-y-3 text-xs text-slate-700">
              <li className="flex items-start gap-2.5">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#059669] text-[11px] font-bold text-white">
                  1
                </span>
                <div className="pt-0.5 leading-relaxed">
                  Chạm biểu tượng{' '}
                  <span className="inline-flex items-center rounded-md border border-slate-300 bg-white px-1.5 py-0.5 align-middle font-bold text-slate-900">
                    <MoreHorizontal className="h-3.5 w-3.5" />
                  </span>{' '}
                  ở <strong>góc trên bên phải</strong> màn hình {detection.hostApp}.
                </div>
              </li>
              <li className="flex items-start gap-2.5">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#059669] text-[11px] font-bold text-white">
                  2
                </span>
                <div className="pt-0.5 leading-relaxed">
                  Chọn{' '}
                  <strong className="text-slate-950">
                    &ldquo;Mở bằng {targetBrowser} / Trình duyệt ngoài&rdquo;
                  </strong>
                  .
                </div>
              </li>
            </ol>
          </div>

          <div className="grid gap-2">
            {detection.platform === 'android' ? (
              <Button
                type="button"
                size="lg"
                className="w-full"
                onClick={handleOpenAndroidChrome}
              >
                <ExternalLink className="h-4 w-4" />
                Mở ngay bằng Google Chrome (1 chạm)
              </Button>
            ) : null}

            <Button
              type="button"
              variant={detection.platform === 'android' ? 'outline' : 'default'}
              size="lg"
              className="w-full"
              onClick={handleCopyUrl}
            >
              {copied ? (
                <>
                  <Check className="h-4 w-4" />
                  Đã sao chép đường dẫn!
                </>
              ) : (
                <>
                  <Copy className="h-4 w-4" />
                  Sao chép đường dẫn (1 chạm)
                </>
              )}
            </Button>

            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="w-full text-slate-500"
              onClick={() => onOpenChange(false)}
            >
              Tiếp tục xem đồ tại đây
            </Button>
          </div>
        </div>
      </DrawerContent>
    </Drawer>
  );
}

export function WebViewGuardBanner(): React.JSX.Element | null {
  const [detection, setDetection] = useState<WebViewDetection | null>(null);
  const [dismissed, setDismissed] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);

  useEffect(() => {
    const res = detectInAppWebView(window.navigator.userAgent);
    if (res.isInAppWebView) {
      setDetection(res);
    }
  }, []);

  if (!detection || !detection.isInAppWebView || dismissed) {
    return null;
  }

  const targetBrowser = detection.platform === 'ios' ? 'Safari' : 'Chrome';

  return (
    <>
      <div
        role="region"
        aria-label="Hướng dẫn mở trình duyệt ngoài"
        className="border-b border-amber-200/90 bg-amber-50/95 px-3 py-2 text-xs text-amber-950"
      >
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setSheetOpen(true)}
            className="flex min-h-9 flex-1 items-center gap-2 text-left"
          >
            <Smartphone className="h-4 w-4 shrink-0 text-[#EA580C]" />
            <span className="line-clamp-1 leading-snug">
              Đang mở từ <strong>{detection.hostApp}</strong> • Chạm để mở bằng{' '}
              <strong className="underline underline-offset-2">{targetBrowser}</strong> (tránh lỗi
              Google Login)
            </span>
          </button>

          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              onClick={() => setSheetOpen(true)}
              className="inline-flex min-h-8 items-center gap-1 rounded-full bg-[#EA580C] px-2.5 py-1 text-[11px] font-bold text-white hover:bg-orange-700"
            >
              Hướng dẫn
            </button>
            <button
              type="button"
              onClick={() => setDismissed(true)}
              aria-label="Đóng thanh nhắc trình duyệt ngoài"
              className="inline-flex h-8 w-8 items-center justify-center rounded-full text-amber-800 hover:bg-amber-100"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>

      <WebViewGuideSheet
        open={sheetOpen}
        onOpenChange={setSheetOpen}
        detection={detection}
      />
    </>
  );
}
