'use client';

import React from 'react';
import {
  CalendarCheck,
  CheckCircle2,
  Clock,
  Loader2,
  Tag,
  XCircle,
} from 'lucide-react';
import type { ChatActivePriceOfferDto } from '@/components/chat/chat-types';
import { formatReferencePriceVnd } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';

export function ChatPriceOfferBanner({
  livePriceOffer,
  listingPriceVnd,
  viewerIsBuyer,
  hasSellerSpot,
  respondingOfferDecision,
  isPending,
  onRespond,
  onOpenMeetupSheet,
}: {
  livePriceOffer: ChatActivePriceOfferDto;
  listingPriceVnd: number;
  viewerIsBuyer: boolean;
  hasSellerSpot: boolean;
  respondingOfferDecision: 'ACCEPT' | 'REJECT' | null;
  isPending: boolean;
  onRespond: (decision: 'ACCEPT' | 'REJECT') => void;
  onOpenMeetupSheet: () => void;
}): React.JSX.Element {
  if (livePriceOffer.status === 'PENDING' && !viewerIsBuyer) {
    return (
      <div className="shrink-0 border-b border-amber-200 bg-amber-50/85 px-3.5 py-2.5 text-xs">
        <div className="flex flex-col justify-between gap-2.5 sm:flex-row sm:items-center">
          <div className="space-y-0.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <Badge variant="warning">Đề nghị trả giá văn minh</Badge>
              <span className="font-semibold text-amber-900 tabular-nums">
                -{livePriceOffer.discountPercent}%
              </span>
            </div>
            <p className="font-medium text-slate-900 tabular-nums">
              Người mua đề nghị chốt mức giá{' '}
              <strong className="text-[#047857]">
                {formatReferencePriceVnd(livePriceOffer.offeredPriceVnd, false)}
              </strong>{' '}
              <span className="text-slate-500">
                (niêm yết {formatReferencePriceVnd(listingPriceVnd, false)})
              </span>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <Button
              type="button"
              size="sm"
              disabled={respondingOfferDecision !== null || isPending}
              onClick={() => onRespond('ACCEPT')}
            >
              {respondingOfferDecision === 'ACCEPT' ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <CheckCircle2 className="h-3.5 w-3.5" />
              )}
              Chấp nhận{' '}
              {formatReferencePriceVnd(livePriceOffer.offeredPriceVnd, false)}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="bg-white"
              disabled={respondingOfferDecision !== null || isPending}
              onClick={() => onRespond('REJECT')}
            >
              {respondingOfferDecision === 'REJECT' ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <XCircle className="h-3.5 w-3.5 text-slate-500" />
              )}
              Từ chối
            </Button>
          </div>
        </div>
      </div>
    );
  }

  if (
    livePriceOffer.status === 'ACCEPTED' ||
    livePriceOffer.status === 'AUTO_ACCEPTED'
  ) {
    return (
      <div className="shrink-0 border-b border-emerald-200 bg-[#ECFDF5]/90 px-3.5 py-2.5 text-xs">
        <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
          <div className="flex flex-wrap items-center gap-1.5 text-emerald-950">
            <Tag className="h-3.5 w-3.5 shrink-0 text-[#047857]" />
            <Badge variant="default">Đã chốt giá trả giá</Badge>
            <span className="font-semibold text-[#047857] tabular-nums">
              {formatReferencePriceVnd(livePriceOffer.offeredPriceVnd, false)} (-
              {livePriceOffer.discountPercent}%)
            </span>
          </div>
          {viewerIsBuyer && hasSellerSpot ? (
            <Button type="button" size="sm" onClick={onOpenMeetupSheet}>
              <CalendarCheck className="h-3.5 w-3.5" />
              Đặt hẹn giá{' '}
              {formatReferencePriceVnd(livePriceOffer.offeredPriceVnd, false)}
            </Button>
          ) : null}
        </div>
      </div>
    );
  }

  return (
    <div className="shrink-0 border-b border-slate-200 bg-slate-50 px-3.5 py-2 text-xs text-slate-700">
      <span className="inline-flex items-center gap-1.5 font-medium tabular-nums">
        <Clock className="h-3.5 w-3.5 shrink-0 text-amber-600" />
        Đề nghị trả giá{' '}
        <strong>
          {formatReferencePriceVnd(livePriceOffer.offeredPriceVnd, false)}
        </strong>{' '}
        (-{livePriceOffer.discountPercent}%) đang chờ người bán phản hồi.
      </span>
    </div>
  );
}
