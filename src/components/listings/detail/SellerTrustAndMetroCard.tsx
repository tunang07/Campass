'use client';

import React from 'react';
import Link from 'next/link';
import {
  BadgeCheck,
  ChevronRight,
  MapPin,
  ShieldAlert,
  TrainFront,
} from 'lucide-react';
import type { SafeSpotChoice } from '@/components/appointments/MeetupProposalSheet';
import { MannerTempBadge } from '@/components/shared/MannerTempBadge';
import { formatUsernameHandle, getInitials } from '@/lib/utils';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';

export function SellerTrustAndMetroCard({
  seller,
  sellerSpot,
  metroMidpoints,
  districtLabel,
  meetupNote,
  involvesMinor1617,
}: {
  seller: {
    username: string;
    fullName: string;
    avatarUrl: string | null;
    isEduVerified: boolean;
    trustScore: number;
    mannerTempCelsius?: number;
    completedPasses: number;
  };
  sellerSpot: SafeSpotChoice;
  metroMidpoints: SafeSpotChoice[];
  districtLabel: string;
  meetupNote: string | null;
  involvesMinor1617: boolean;
}): React.JSX.Element {
  return (
    <>
      {involvesMinor1617 ? (
        <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs text-amber-900">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
          <p className="leading-relaxed">
            Gặp mặt tại điểm công cộng an toàn (quy định cho dưới 18 tuổi, khung giờ 07:00 –
            19:00).
          </p>
        </div>
      ) : null}

      <div className="border-t border-zinc-100 pt-4">
        <Link
          href={`/u/${seller.username}`}
          className="group -mx-1.5 flex items-center justify-between gap-3 rounded-lg p-1.5 transition-colors hover:bg-zinc-50"
        >
          <div className="flex min-w-0 items-center gap-3">
            <Avatar className="h-10 w-10">
              {seller.avatarUrl ? (
                <AvatarImage src={seller.avatarUrl} alt={seller.fullName} />
              ) : null}
              <AvatarFallback className="bg-zinc-100 text-xs font-semibold text-zinc-700">
                {getInitials(seller.fullName)}
              </AvatarFallback>
            </Avatar>
            <div className="min-w-0">
              <p className="flex flex-wrap items-center gap-1.5 text-sm font-semibold text-zinc-900 group-hover:text-[#047857]">
                <span className="truncate">{seller.fullName}</span>
                {seller.isEduVerified ? (
                  <BadgeCheck
                    aria-label="Đã xác thực .edu.vn"
                    className="h-4 w-4 shrink-0 text-[#047857]"
                  />
                ) : null}
                <MannerTempBadge
                  celsius={seller.mannerTempCelsius ?? 36.5}
                  size="xs"
                />
              </p>
              <p className="text-xs text-slate-500 tabular-nums">
                {formatUsernameHandle(seller.username)} • Uy tín{' '}
                {seller.trustScore} • Đã pass {seller.completedPasses} món
              </p>
            </div>
          </div>
          <ChevronRight className="h-4 w-4 shrink-0 text-zinc-400" />
        </Link>
      </div>

      <div className="space-y-2.5 border-t border-zinc-100 pt-4 text-xs">
        <p className="font-semibold text-zinc-900">Điểm hẹn đề xuất</p>
        <div className="space-y-1 text-zinc-600">
          <p className="flex items-start gap-1.5 font-medium text-zinc-800">
            <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#047857]" />
            <span>
              {sellerSpot.name} ({districtLabel})
            </span>
          </p>
          <p className="pl-5 text-[11px] leading-relaxed text-zinc-500">
            {sellerSpot.safeSpotHint}
          </p>
          {meetupNote ? (
            <p className="pl-5 text-[11px] font-medium text-zinc-700">
              Ghi chú giờ gặp: {meetupNote}
            </p>
          ) : null}
        </div>

        {metroMidpoints.length > 0 ? (
          <div className="space-y-1.5 rounded-lg bg-zinc-50 p-2.5">
            <p className="flex items-center gap-1 text-[11px] font-semibold text-zinc-700">
              <TrainFront className="h-3.5 w-3.5 text-[#047857]" />
              Gợi ý ga Metro trung điểm
            </p>
            {metroMidpoints.slice(0, 2).map((spot) => (
              <div
                key={spot.id}
                className="flex items-center justify-between gap-2 text-[11px] text-zinc-600"
              >
                <span className="truncate font-medium text-zinc-800">
                  {spot.shortName}
                </span>
                {spot.distanceLabel ? (
                  <span className="shrink-0 text-zinc-500">
                    {spot.distanceLabel}
                  </span>
                ) : null}
              </div>
            ))}
          </div>
        ) : null}
      </div>
    </>
  );
}
