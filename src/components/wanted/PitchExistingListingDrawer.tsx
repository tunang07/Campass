'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { toast } from 'sonner';
import { Loader2, Plus, Send, X } from 'lucide-react';
import { pitchListingToWantedAction } from '@/actions/wanted.actions';
import { cn, formatReferencePriceVnd } from '@/lib/utils';
import type {
  ViewerActiveListingOptionDto,
  WantedRequestCardDto,
} from '@/modules/wanted';
import { Button } from '@/components/ui/button';
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerTitle,
} from '@/components/ui/drawer';
import { Input, Label } from '@/components/ui/input';

export function PitchExistingListingDrawer({
  pitchTarget,
  viewerActiveListings,
  isPending,
  startTransition,
  onClose,
  onPitched,
}: {
  pitchTarget: WantedRequestCardDto | null;
  viewerActiveListings: ViewerActiveListingOptionDto[];
  isPending: boolean;
  startTransition: React.TransitionStartFunction;
  onClose: () => void;
  onPitched: () => void;
}): React.JSX.Element {
  const [selectedListingId, setSelectedListingId] = useState<string>(
    viewerActiveListings[0]?.id ?? ''
  );
  const [pitchMessage, setPitchMessage] = useState('');

  useEffect(() => {
    if (pitchTarget && !selectedListingId && viewerActiveListings[0]?.id) {
      setSelectedListingId(viewerActiveListings[0].id);
    }
  }, [pitchTarget, selectedListingId, viewerActiveListings]);

  const handlePitchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!pitchTarget || !selectedListingId) return;

    startTransition(async () => {
      const res = await pitchListingToWantedAction({
        wantedRequestId: pitchTarget.id,
        listingId: selectedListingId,
        message: pitchMessage.trim() || null,
      });

      if (!res.ok) {
        toast.error(res.message);
        return;
      }

      toast.success('Đã gửi chào món của bạn thành công!');
      setPitchMessage('');
      onClose();
      onPitched();
    });
  };

  return (
    <Drawer
      open={Boolean(pitchTarget)}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DrawerContent
        unstyledBody
        className="mx-auto max-h-[85dvh] max-w-lg rounded-t-2xl border-slate-200"
      >
        <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
          <DrawerTitle className="text-sm font-bold text-slate-900">
            Chào món của bạn trong 1 chạm
          </DrawerTitle>
          <DrawerDescription className="sr-only">
            Chọn 1 tin đăng đang hoạt động của bạn để gửi chào
          </DrawerDescription>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="bottom-safe min-h-0 flex-1 overflow-y-auto px-4 py-4">
          {pitchTarget ? (
            <p className="mb-3 rounded-lg bg-slate-50 p-2.5 text-xs text-slate-700">
              Đang chào cho yêu cầu:{' '}
              <strong className="text-slate-900">{pitchTarget.title}</strong>
            </p>
          ) : null}

          {viewerActiveListings.length === 0 ? (
            <div className="space-y-3 py-4 text-center">
              <p className="text-xs text-slate-600">
                Bạn chưa có tin đăng nào đang hiển thị (ACTIVE) để chào món.
              </p>
              <Button asChild size="sm">
                <Link href="/sell">
                  <Plus className="h-4 w-4" />
                  Đăng tin ngay
                </Link>
              </Button>
            </div>
          ) : (
            <form onSubmit={handlePitchSubmit} className="space-y-3.5">
              <div className="space-y-2">
                <Label className="text-xs">
                  Chọn 1 món đang bán của bạn:
                </Label>
                <div className="max-h-56 space-y-1.5 overflow-y-auto pr-1">
                  {viewerActiveListings.map((item) => {
                    const selected = selectedListingId === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setSelectedListingId(item.id)}
                        className={cn(
                          'flex w-full items-center justify-between gap-2 rounded-xl border p-2.5 text-left transition-colors cursor-pointer',
                          selected
                            ? 'border-[#047857] bg-[#ECFDF5] ring-1 ring-[#047857]/20'
                            : 'border-slate-200 bg-white hover:bg-slate-50'
                        )}
                      >
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-xs font-semibold text-slate-900">
                            {item.title}
                          </p>
                          <p className="truncate text-[11px] text-slate-500">
                            {item.landmarkShortName}
                            {item.courseCode ? ` • ${item.courseCode}` : ''}
                          </p>
                        </div>
                        <span className="shrink-0 text-xs font-bold text-[#047857] tabular-nums">
                          {item.isGiveaway || item.priceVnd === 0
                            ? '0đ'
                            : formatReferencePriceVnd(item.priceVnd, false)}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-1">
                <Label htmlFor="pitch-msg" className="text-xs">
                  Lời nhắn ngắn (tùy chọn, tối đa 200 ký tự)
                </Label>
                <Input
                  id="pitch-msg"
                  maxLength={200}
                  value={pitchMessage}
                  onChange={(e) => setPitchMessage(e.target.value)}
                  placeholder="VD: Mình đang có sẵn ở Bách Khoa, hẹn gặp chiều nay nhé!"
                />
              </div>

              <Button
                type="submit"
                className="w-full"
                disabled={isPending || !selectedListingId}
              >
                {isPending ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Send className="h-4 w-4" />
                )}
                Gửi chào món ngay
              </Button>
            </form>
          )}
        </div>
      </DrawerContent>
    </Drawer>
  );
}
