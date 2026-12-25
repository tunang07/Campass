'use client';

import React from 'react';
import Link from 'next/link';
import {
  CalendarCheck,
  Gift,
  Loader2,
  MessageSquare,
} from 'lucide-react';
import type { EarlyAccessEvaluation } from '@/lib/early-access-guard';
import { formatCountdownMmSs } from '@/components/listings/detail/FlashGiveawayBox';
import { Button } from '@/components/ui/button';

export function MobileListingStickyCta({
  listingId,
  isGiveaway,
  priceVnd,
  formattedPrice,
  hasLiveGiveawayHold,
  holdRemainingMs,
  isWaitingForFlashOpen,
  flashWaitRemainingMs,
  isClaimingGiveaway,
  earlyAccess,
  onOpenMeetup,
  onClaimGiveaway,
}: {
  listingId: string;
  isGiveaway: boolean;
  priceVnd: number;
  formattedPrice: string;
  hasLiveGiveawayHold: boolean;
  holdRemainingMs: number;
  isWaitingForFlashOpen: boolean;
  flashWaitRemainingMs: number;
  isClaimingGiveaway: boolean;
  earlyAccess?: EarlyAccessEvaluation;
  onOpenMeetup: () => void;
  onClaimGiveaway: () => void;
}): React.JSX.Element {
  return (
    <div
      data-shell="item-mobile-action-bar"
      className="bottom-safe fixed inset-x-0 bottom-0 z-40 border-t border-zinc-200 bg-white px-3.5 py-2.5 lg:hidden"
    >
      <div className="mx-auto flex max-w-xl items-center justify-between gap-2.5">
        <div className="min-w-0">
          <p className="text-[10px] font-medium text-zinc-500">
            {hasLiveGiveawayHold
              ? `Giữ suất còn ${formatCountdownMmSs(holdRemainingMs)}`
              : 'Giá tham khảo'}
          </p>
          <p
            className={`truncate text-base font-bold tabular-nums ${
              isGiveaway || priceVnd <= 0 ? 'text-[#047857]' : 'text-zinc-900'
            }`}
          >
            {formattedPrice}
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {earlyAccess?.isWindowActive && !earlyAccess.allowed ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-11 px-3.5"
              disabled
            >
              <MessageSquare className="h-4 w-4 text-zinc-400" />
              Mở {earlyAccess.unlockTimeVi}
            </Button>
          ) : (
            <Button
              asChild
              variant="outline"
              size="sm"
              className="h-11 px-3.5"
            >
              <Link href={`/messages?listingId=${listingId}`}>
                <MessageSquare className="h-4 w-4 text-zinc-700" />
                Nhắn tin
              </Link>
            </Button>
          )}

          {hasLiveGiveawayHold ? (
            <Button
              type="button"
              size="sm"
              className="h-11 px-4"
              onClick={onOpenMeetup}
            >
              <CalendarCheck className="h-4 w-4" />
              Chọn điểm hẹn
            </Button>
          ) : isGiveaway ? (
            <Button
              type="button"
              size="sm"
              className="h-11 px-4"
              disabled={
                isClaimingGiveaway ||
                isWaitingForFlashOpen ||
                Boolean(earlyAccess?.isWindowActive && !earlyAccess.allowed)
              }
              onClick={onClaimGiveaway}
            >
              {isClaimingGiveaway ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Gift className="h-4 w-4" />
              )}
              {earlyAccess?.isWindowActive && !earlyAccess.allowed
                ? `Mở ${earlyAccess.unlockTimeVi}`
                : isWaitingForFlashOpen
                  ? formatCountdownMmSs(flashWaitRemainingMs)
                  : 'Nhận suất 0đ'}
            </Button>
          ) : (
            <Button
              type="button"
              size="sm"
              className="h-11 px-4"
              disabled={Boolean(
                earlyAccess?.isWindowActive && !earlyAccess.allowed
              )}
              onClick={onOpenMeetup}
            >
              <CalendarCheck className="h-4 w-4" />
              {earlyAccess?.isWindowActive && !earlyAccess.allowed
                ? `Mở ${earlyAccess.unlockTimeVi}`
                : 'Hẹn xem đồ'}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
