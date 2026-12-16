'use client';

import React from 'react';
import Link from 'next/link';
import { motion } from 'motion/react';
import {
  BadgeCheck,
  Check,
  Copy,
  Download,
  Link2,
  MapPin,
  MessageSquare,
  Sparkles,
} from 'lucide-react';
import { MoveOutCountdown } from '@/components/bundles/MoveOutCountdown';
import {
  formatReferencePriceVnd,
  formatUsernameHandle,
  getInitials,
} from '@/lib/utils';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';

export function BundleCountdownAndPosterBar({
  bundle,
  seller,
  location,
  isOwner,
  remainingActiveCount,
  passedCount,
  totalCount,
  progressPercent,
  remainingTotalVnd,
  versionStamp,
  copiedCaption,
  copiedLink,
  firstActiveItemId,
  onCopyCleanCaption,
  onCopyCommentLink,
}: {
  bundle: {
    slug: string;
    title: string;
    description: string;
    moveOutDeadlineIso: string;
    bundleDiscountNote: string | null;
  };
  seller: {
    username: string;
    fullName: string;
    avatarUrl: string | null;
    isEduVerified: boolean;
    trustScore: number;
    completedPasses: number;
  };
  location: {
    landmarkName: string;
    districtLabel: string;
  };
  isOwner: boolean;
  remainingActiveCount: number;
  passedCount: number;
  totalCount: number;
  progressPercent: number;
  remainingTotalVnd: number;
  versionStamp: number;
  copiedCaption: boolean;
  copiedLink: boolean;
  firstActiveItemId: string | null;
  onCopyCleanCaption: () => void;
  onCopyCommentLink: () => void;
}): React.JSX.Element {
  return (
    <section className="rounded-xl border border-zinc-200 bg-white">
      <div className="space-y-5 p-5 sm:p-6">
        <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-start">
          <div className="min-w-0 flex-1 space-y-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="neutral">Combo dọn phòng</Badge>
              <Badge variant="default" className="tabular-nums">
                Còn {remainingActiveCount}/{totalCount} món
              </Badge>
              {isOwner ? (
                <Badge variant="neutral">Chế độ chủ phòng</Badge>
              ) : null}
            </div>

            <h1 className="text-xl font-bold leading-[1.3] tracking-tight text-zinc-900 sm:text-2xl">
              {bundle.title}
            </h1>

            <p className="text-sm leading-relaxed text-zinc-600">
              {bundle.description}
            </p>

            <p className="flex items-center gap-1.5 text-xs font-medium text-zinc-600">
              <MapPin className="h-4 w-4 shrink-0 text-[#047857]" />
              <span>
                <strong className="text-zinc-900">
                  {location.landmarkName}
                </strong>{' '}
                ({location.districtLabel})
              </span>
            </p>
          </div>

          <div className="shrink-0 rounded-lg border border-zinc-200 bg-zinc-50 p-3.5">
            <MoveOutCountdown
              deadlineIso={bundle.moveOutDeadlineIso}
              variant="hero"
            />
          </div>
        </div>

        {bundle.bundleDiscountNote ? (
          <div className="flex items-start gap-2.5 rounded-2xl border border-emerald-200/80 bg-[#ECFDF5] p-3.5 text-xs font-semibold text-[#065F46]">
            <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-[#059669]" />
            <span>{bundle.bundleDiscountNote}</span>
          </div>
        ) : null}

        <div className="space-y-2 rounded-2xl bg-[#F6F8FA] p-4">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-bold text-slate-900 tabular-nums">
              Đã pass {passedCount}/{totalCount} món — Còn{' '}
              {remainingActiveCount} món đang chờ
            </span>
            <span className="font-bold text-[#059669] tabular-nums">
              Tổng giá tham khảo món còn lại:{' '}
              {formatReferencePriceVnd(remainingTotalVnd)}
            </span>
          </div>
          <div
            role="progressbar"
            aria-valuenow={progressPercent}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label="Tiến độ dọn phòng"
            className="h-2.5 w-full overflow-hidden rounded-full bg-slate-200/80"
          >
            <motion.div
              initial={false}
              animate={{
                width: `${passedCount > 0 ? Math.max(progressPercent, 8) : 0}%`,
              }}
              transition={{ type: 'spring', stiffness: 260, damping: 28 }}
              className="h-full rounded-full bg-gradient-to-r from-[#059669] to-[#10B981]"
            />
          </div>
        </div>

        <div className="flex flex-col justify-between gap-4 border-t border-slate-100 pt-4 sm:flex-row sm:items-center">
          <Link
            href={`/u/${seller.username.toLowerCase()}`}
            className="group flex items-center gap-3"
          >
            <Avatar className="h-11 w-11">
              {seller.avatarUrl ? (
                <AvatarImage src={seller.avatarUrl} alt={seller.fullName} />
              ) : null}
              <AvatarFallback>{getInitials(seller.fullName)}</AvatarFallback>
            </Avatar>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-sm font-bold text-slate-900 group-hover:text-[#047857]">
                  {seller.fullName}
                </span>
                {seller.isEduVerified ? (
                  <Badge variant="edu">
                    <BadgeCheck className="h-3 w-3" />
                    Sinh viên .edu.vn
                  </Badge>
                ) : null}
              </div>
              <p className="text-xs text-slate-600 tabular-nums">
                {formatUsernameHandle(seller.username)} • Uy tín{' '}
                {seller.trustScore} • Đã pass {seller.completedPasses} món
              </p>
            </div>
          </Link>

          <div className="flex flex-wrap gap-2">
            <Button asChild variant="outline" className="flex-1 sm:flex-none">
              <a
                href={`/api/og/bundle-poster/${bundle.slug}?v=${versionStamp}&download=1`}
                download={`campass-${bundle.slug}.png`}
              >
                <Download className="h-4 w-4 text-[#047857]" />
                Tải ảnh Poster 4:5 đăng Facebook
              </a>
            </Button>

            <Button
              type="button"
              variant="outline"
              onClick={onCopyCleanCaption}
              className="flex-1 sm:flex-none"
            >
              {copiedCaption ? (
                <>
                  <Check className="h-4 w-4 text-[#047857]" />
                  Đã copy Caption sạch!
                </>
              ) : (
                <>
                  <Copy className="h-4 w-4 text-[#047857]" />
                  Copy Caption sạch (không dính link)
                </>
              )}
            </Button>

            <Button
              type="button"
              variant="outline"
              onClick={onCopyCommentLink}
              className="flex-1 sm:flex-none"
            >
              {copiedLink ? (
                <>
                  <Check className="h-4 w-4 text-[#047857]" />
                  Đã copy Link!
                </>
              ) : (
                <>
                  <Link2 className="h-4 w-4 text-[#047857]" />
                  Copy Link dán bình luận / Zalo
                </>
              )}
            </Button>

            {!isOwner && firstActiveItemId ? (
              <Button asChild className="flex-1 sm:flex-none">
                <Link href={`/messages?listingId=${firstActiveItemId}`}>
                  <MessageSquare className="h-4 w-4" />
                  Nhắn hỏi mua nhiều món
                </Link>
              </Button>
            ) : null}
          </div>
        </div>
      </div>
    </section>
  );
}
