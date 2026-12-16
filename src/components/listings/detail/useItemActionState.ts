'use client';

import { useEffect, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import {
  claimGiveawayFlashAction,
  submitPriceOfferAction,
} from '@/actions/listing.actions';
import { formatReferencePriceVnd } from '@/lib/utils';

const FLASH_EDU_EARLY_ACCESS_MS = 15 * 60 * 1000;

export interface ActiveOfferSeed {
  id: string;
  offeredPriceVnd: number;
  discountPercent: 5 | 10 | 15;
  status: 'PENDING' | 'ACCEPTED' | 'AUTO_ACCEPTED';
  expiresAt: string;
}

export interface GiveawayHoldSeed {
  claimId: string;
  listingId: string;
  expiresAtIso: string;
}

export function useItemActionState({
  itemId,
  itemSlug,
  isGiveaway,
  flashDropStartsAtIso,
  isOwner,
  isLoggedIn,
  viewerIsEduVerified,
  initialGiveawayHold,
  initialActiveOffer,
  onAutoAcceptOpenMeetup,
}: {
  itemId: string;
  itemSlug: string;
  isGiveaway: boolean;
  flashDropStartsAtIso?: string | null;
  isOwner: boolean;
  isLoggedIn: boolean;
  viewerIsEduVerified: boolean;
  initialGiveawayHold: GiveawayHoldSeed | null;
  initialActiveOffer: ActiveOfferSeed | null;
  onAutoAcceptOpenMeetup: () => void;
}) {
  const router = useRouter();
  const [agreedOfferPriceVnd, setAgreedOfferPriceVnd] = useState<number | null>(
    () =>
      initialActiveOffer &&
      (initialActiveOffer.status === 'ACCEPTED' ||
        initialActiveOffer.status === 'AUTO_ACCEPTED')
        ? initialActiveOffer.offeredPriceVnd
        : null
  );
  const [pendingOfferLabel, setPendingOfferLabel] = useState<string | null>(
    () =>
      initialActiveOffer && initialActiveOffer.status === 'PENDING'
        ? `Đã gửi đề nghị ${formatReferencePriceVnd(initialActiveOffer.offeredPriceVnd, false)} (-${initialActiveOffer.discountPercent}%) — Chờ người bán phản hồi.`
        : null
  );
  const [offerPendingDiscount, setOfferPendingDiscount] = useState<
    5 | 10 | 15 | null
  >(null);
  const [isSubmittingOffer, startOfferTransition] = useTransition();
  const [activeGiveawayHold, setActiveGiveawayHold] =
    useState(initialGiveawayHold);
  const [isClaimingGiveaway, startClaimGiveawayTransition] = useTransition();
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    if (
      initialActiveOffer &&
      (initialActiveOffer.status === 'ACCEPTED' ||
        initialActiveOffer.status === 'AUTO_ACCEPTED')
    ) {
      setAgreedOfferPriceVnd(initialActiveOffer.offeredPriceVnd);
      setPendingOfferLabel(null);
    } else if (initialActiveOffer && initialActiveOffer.status === 'PENDING') {
      setAgreedOfferPriceVnd(null);
      setPendingOfferLabel(
        `Đã gửi đề nghị ${formatReferencePriceVnd(initialActiveOffer.offeredPriceVnd, false)} (-${initialActiveOffer.discountPercent}%) — Chờ người bán phản hồi.`
      );
    }
  }, [initialActiveOffer]);

  const flashBaseOpenMs = flashDropStartsAtIso
    ? new Date(flashDropStartsAtIso).getTime()
    : null;
  const flashEffectiveOpenMs =
    flashBaseOpenMs !== null
      ? viewerIsEduVerified
        ? flashBaseOpenMs - FLASH_EDU_EARLY_ACCESS_MS
        : flashBaseOpenMs
      : null;
  const holdExpiresMs = activeGiveawayHold
    ? new Date(activeGiveawayHold.expiresAtIso).getTime()
    : null;

  const holdRemainingMs =
    holdExpiresMs !== null ? Math.max(0, holdExpiresMs - nowMs) : 0;
  const hasLiveGiveawayHold = Boolean(
    isGiveaway && activeGiveawayHold && holdRemainingMs > 0
  );
  const flashWaitRemainingMs =
    isGiveaway && flashEffectiveOpenMs !== null
      ? Math.max(0, flashEffectiveOpenMs - nowMs)
      : 0;
  const isWaitingForFlashOpen =
    isGiveaway && !hasLiveGiveawayHold && flashWaitRemainingMs > 0;

  useEffect(() => {
    if (
      !isGiveaway ||
      isOwner ||
      (!hasLiveGiveawayHold && !isWaitingForFlashOpen)
    ) {
      return;
    }
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [isGiveaway, isOwner, hasLiveGiveawayHold, isWaitingForFlashOpen]);

  const handleClaimFlashGiveaway = () => {
    if (!isLoggedIn) {
      router.push(`/login?next=/items/${encodeURIComponent(itemSlug)}`);
      return;
    }
    startClaimGiveawayTransition(async () => {
      const idempotencyKey =
        typeof crypto !== 'undefined' && 'randomUUID' in crypto
          ? `flash-${crypto.randomUUID()}`
          : `flash-${Date.now()}-${itemId.slice(0, 8)}`;

      const res = await claimGiveawayFlashAction({
        listingId: itemId,
        idempotencyKey,
      });
      if (!res.ok) {
        toast.error(res.message);
        return;
      }
      if (res.data.claimId && res.data.expiresAtIso) {
        setActiveGiveawayHold({
          claimId: res.data.claimId,
          listingId: itemId,
          expiresAtIso: res.data.expiresAtIso,
        });
        setNowMs(Date.now());
        toast.success(res.data.message);
      }
    });
  };

  const handleOneTapOffer = (discountPercent: 5 | 10 | 15) => {
    if (!isLoggedIn) {
      router.push(`/login?next=/items/${encodeURIComponent(itemSlug)}`);
      return;
    }
    setOfferPendingDiscount(discountPercent);
    startOfferTransition(async () => {
      const idempotencyKey =
        typeof crypto !== 'undefined' && 'randomUUID' in crypto
          ? crypto.randomUUID()
          : `${Date.now()}-0000-4000-8000-000000000000`;

      const res = await submitPriceOfferAction({
        listingId: itemId,
        discountPercent,
        idempotencyKey,
      });
      setOfferPendingDiscount(null);

      if (!res.ok) {
        toast.error(res.message);
        return;
      }

      if (res.data.status === 'AUTO_ACCEPTED' && res.data.agreedPriceVnd) {
        setAgreedOfferPriceVnd(res.data.agreedPriceVnd);
        toast.success(
          `Chốt nhanh thành công ở mức ${formatReferencePriceVnd(res.data.agreedPriceVnd, false)}! Chọn giờ hẹn ngay.`
        );
        onAutoAcceptOpenMeetup();
      } else {
        const label = `Đã gửi đề nghị ${formatReferencePriceVnd(res.data.offeredPriceVnd, false)} (-${discountPercent}%) — Chờ người bán phản hồi.`;
        setPendingOfferLabel(label);
        toast.success(label);
      }
    });
  };

  return {
    agreedOfferPriceVnd,
    pendingOfferLabel,
    offerPendingDiscount,
    isSubmittingOffer,
    isClaimingGiveaway,
    holdRemainingMs,
    hasLiveGiveawayHold,
    flashWaitRemainingMs,
    isWaitingForFlashOpen,
    handleClaimFlashGiveaway,
    handleOneTapOffer,
  };
}
