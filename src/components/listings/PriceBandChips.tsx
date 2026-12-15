'use client';

import React, { useEffect, useState } from 'react';
import { Loader2, TrendingUp, Zap, Scale, Clock } from 'lucide-react';
import {
  estimateListingPriceAction,
  type MarketPriceBand,
} from '@/actions/listing.actions';
import {
  VALID_CATEGORY_SLUGS,
  type ValidCategorySlug,
} from '@/lib/constants/categories';
import { cn, formatReferencePriceVnd } from '@/lib/utils';

type ListingCondition = 'LIKE_NEW' | 'GOOD' | 'FAIR' | 'WELL_USED';

function isValidCategorySlug(slug: string | undefined): slug is ValidCategorySlug {
  if (!slug) return false;
  return (VALID_CATEGORY_SLUGS as readonly string[]).includes(slug);
}

export interface PriceBandChipsProps {
  categorySlug: string | undefined;
  condition: ListingCondition;
  selectedPriceVnd?: number;
  maxPriceVnd?: number;
  initialBand?: MarketPriceBand | null;
  onSelectPrice: (priceVnd: number) => void;
  compact?: boolean;
}

export function PriceBandChips({
  categorySlug,
  condition,
  selectedPriceVnd,
  maxPriceVnd,
  initialBand = null,
  onSelectPrice,
  compact = false,
}: PriceBandChipsProps): React.JSX.Element | null {
  const [band, setBand] = useState<MarketPriceBand | null>(initialBand);
  const [isLoading, setIsLoading] = useState(false);

  const validSlug = isValidCategorySlug(categorySlug) ? categorySlug : null;

  useEffect(() => {
    if (!validSlug) {
      setBand(null);
      return;
    }

    if (
      initialBand &&
      initialBand.categorySlug === validSlug &&
      initialBand.condition === condition
    ) {
      setBand(initialBand);
      return;
    }

    let cancelled = false;
    setIsLoading(true);

    void estimateListingPriceAction({
      categorySlug: validSlug,
      condition,
    })
      .then((res) => {
        if (cancelled) return;
        if (res.ok) {
          setBand(res.data);
        }
      })
      .catch(() => undefined)
      .finally(() => {
        if (!cancelled) {
          setIsLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [validSlug, condition, initialBand]);

  if (!validSlug) {
    return null;
  }

  const tiers = band
    ? [
        {
          key: 'fast',
          label: 'Bay nhanh < 24h',
          value: band.fastSellVnd,
          icon: Zap,
          accent: 'text-emerald-700',
        },
        {
          key: 'balanced',
          label: 'Cân bằng 2–5 ngày',
          value: band.balancedVnd,
          icon: Scale,
          accent: 'text-sky-700',
        },
        {
          key: 'patient',
          label: 'Chờ giá',
          value: band.patientVnd,
          icon: Clock,
          accent: 'text-amber-700',
        },
      ]
    : [];

  return (
    <div
      className={cn(
        'rounded-xl border border-emerald-200/80 bg-[#ECFDF5]/60',
        compact ? 'space-y-2 p-2.5' : 'space-y-2.5 p-3'
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-800">
          {isLoading ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin text-[#047857]" />
          ) : (
            <TrendingUp className="h-3.5 w-3.5 text-[#047857]" />
          )}
          Gợi ý giá theo thị trường
        </span>

        {band ? (
          <span
            className={cn(
              'rounded-full px-2 py-0.5 text-[11px] font-semibold tabular-nums',
              band.source === 'MARKET_DATA'
                ? 'bg-emerald-100 text-[#065F46]'
                : 'bg-white text-slate-600 ring-1 ring-slate-200'
            )}
          >
            {band.sourceLabel}
          </span>
        ) : null}
      </div>

      {band ? (
        <div
          className={cn(
            'grid gap-2',
            compact ? 'grid-cols-1 sm:grid-cols-3' : 'grid-cols-1 sm:grid-cols-3'
          )}
        >
          {tiers.map((tier) => {
            const Icon = tier.icon;
            const exceedsCap =
              typeof maxPriceVnd === 'number' && tier.value > maxPriceVnd;
            const active =
              typeof selectedPriceVnd === 'number' &&
              selectedPriceVnd === tier.value;

            return (
              <button
                key={tier.key}
                type="button"
                disabled={exceedsCap}
                onClick={() => onSelectPrice(tier.value)}
                className={cn(
                  'flex flex-col items-start gap-0.5 rounded-lg border px-2.5 py-2 text-left transition-all cursor-pointer disabled:cursor-not-allowed disabled:opacity-45',
                  active
                    ? 'border-[#047857] bg-white ring-2 ring-[#047857]/20'
                    : 'border-slate-200 bg-white/95 hover:border-[#047857]/60 hover:bg-white'
                )}
              >
                <span
                  className={cn(
                    'inline-flex items-center gap-1 text-[11px] font-semibold',
                    tier.accent
                  )}
                >
                  <Icon className="h-3 w-3 shrink-0" />
                  {tier.label}
                </span>
                <span className="text-sm font-bold text-slate-900 tabular-nums">
                  {formatReferencePriceVnd(tier.value)}
                </span>
              </button>
            );
          })}
        </div>
      ) : (
        <p className="text-[11px] text-slate-500">
          Đang tải khung giá gợi ý...
        </p>
      )}
    </div>
  );
}
