import 'server-only';

import type { ListingImageItem } from '@/db/schema';
import type { HanoiDistrict } from '@/lib/constants/hanoi';

/**
 * [P0-2 Hardened] Strict Output DTO cho mọi thao tác chuyển trạng thái lịch hẹn.
 * TUYỆT ĐỐI KHÔNG BAO GIỜ chứa `generatedHandoverPin` hay `handoverPinEncrypted` để chống
 * Người bán tự lấy mã PIN 6 số rồi giả mạo Người mua bấm hoàn tất một mình.
 */
export interface AppointmentTransitionActorDto {
  appointmentId: string;
  newStatus: string;
  awaitingCounterpartyConfirmation?: boolean;
  buyerConfirmedAt?: string | null;
  sellerConfirmedAt?: string | null;
  requiresPin?: boolean;
  slashedCamcoin?: number;
  checkedInAtIso?: string | null;
  proposedRescheduleAtIso?: string | null;
  noShowDisputeStatus?: string;
}

export function toAppointmentActorDTO(raw: {
  appointmentId: string;
  newStatus: string;
  awaitingCounterpartyConfirmation?: boolean;
  buyerConfirmedAt?: string | null;
  sellerConfirmedAt?: string | null;
  requiresPin?: boolean;
  slashedCamcoin?: number;
  checkedInAtIso?: string | null;
  proposedRescheduleAtIso?: string | null;
  noShowDisputeStatus?: string;
}): AppointmentTransitionActorDto {
  return {
    appointmentId: raw.appointmentId,
    newStatus: raw.newStatus,
    ...(raw.awaitingCounterpartyConfirmation !== undefined
      ? {
          awaitingCounterpartyConfirmation:
            raw.awaitingCounterpartyConfirmation,
        }
      : {}),
    ...(raw.buyerConfirmedAt !== undefined
      ? { buyerConfirmedAt: raw.buyerConfirmedAt }
      : {}),
    ...(raw.sellerConfirmedAt !== undefined
      ? { sellerConfirmedAt: raw.sellerConfirmedAt }
      : {}),
    ...(raw.requiresPin !== undefined ? { requiresPin: raw.requiresPin } : {}),
    ...(raw.slashedCamcoin !== undefined
      ? { slashedCamcoin: raw.slashedCamcoin }
      : {}),
    ...(raw.checkedInAtIso !== undefined
      ? { checkedInAtIso: raw.checkedInAtIso }
      : {}),
    ...(raw.proposedRescheduleAtIso !== undefined
      ? { proposedRescheduleAtIso: raw.proposedRescheduleAtIso }
      : {}),
    ...(raw.noShowDisputeStatus !== undefined
      ? { noShowDisputeStatus: raw.noShowDisputeStatus }
      : {}),
  };
}

export interface AppointmentDetailSafeAppointmentDto {
  id: string;
  appointmentCode: string;
  listingId: string;
  buyerId: string;
  sellerId: string;
  agreedReferencePriceVnd: number;
  status:
    | 'PENDING_ACCEPT'
    | 'CONFIRMED_RESERVED'
    | 'EXPIRED_NO_RESPONSE'
    | 'CANCELLED_EARLY'
    | 'COMPLETED_PASSED'
    | 'MET_NO_DEAL'
    | 'EXPIRED_UNCONFIRMED'
    | 'NO_SHOW_FLAGGED';
  meetupLandmarkId: number;
  meetupLocationNote: string | null;
  meetupScheduledAt: Date;
  stakedCamcoinEach: number;
  buyerConfirmedPassedAt: Date | null;
  sellerConfirmedPassedAt: Date | null;
  buyerCheckedInAt?: Date | null;
  sellerCheckedInAt?: Date | null;
  rescheduleCount?: number;
  proposedRescheduleAt?: Date | null;
  rescheduleProposedBy?: string | null;
  noShowDisputeStatus?: string;
  completedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface AppointmentDetailSafeListingDto {
  id: string;
  slug: string;
  sellerId: string;
  title: string;
  priceVnd: number;
  isGiveaway: boolean;
  condition: 'LIKE_NEW' | 'GOOD' | 'FAIR' | 'WELL_USED';
  status: string;
  hanoiDistrict: HanoiDistrict;
  landmarkId: number;
  images: ListingImageItem[];
  createdAt: Date;
}

export interface AppointmentDetailSafeLandmarkDto {
  id: number;
  slug: string;
  name: string;
  shortName: string;
  district: HanoiDistrict;
  isMinorSafeSpot: boolean;
  safeSpotHint: string;
  lat: number;
  lng: number;
}

export interface BuyerHandshakeQrDto {
  qrSvg: string;
  fallbackCode6: string;
  expiresAtIso: string;
}

export interface AppointmentDetailActorDto {
  appointment: AppointmentDetailSafeAppointmentDto;
  listing: AppointmentDetailSafeListingDto;
  landmark: AppointmentDetailSafeLandmarkDto;
  viewerRole: 'BUYER' | 'SELLER';
  involvesMinor1617: boolean;
  requiresPinForCompletion: boolean;
  buyerConfirmedPassedAt: Date | null;
  sellerConfirmedPassedAt: Date | null;
  buyer: {
    id: string;
    username: string;
    fullName: string;
    isEduVerified: boolean;
  };
  seller: {
    id: string;
    username: string;
    fullName: string;
    isEduVerified: boolean;
  };
  hasCounterpartyPhone: boolean;
  canRevealCounterpartyPhone: boolean;
  phoneRevealCount: number;
  stakedCamcoinEach: number;
  buyerHandoverPinToReadInPerson: string | null;
  buyerHandshakeQr?: BuyerHandshakeQrDto | null;
  conversationId?: string | null;
}

/**
 * Chiếu (project) kết quả chi tiết lịch hẹn theo đúng vai trò người xem (`BUYER` hoặc `SELLER`):
 * - Cắt bỏ 100% trường nhạy cảm nội bộ ORM (`handoverPinEncrypted`, `phoneRevealAuditLog`, `idempotencyKey`, `dateOfBirth`, `phoneEncrypted`).
 * - Chỉ cho phép `buyerHandoverPinToReadInPerson` khác `null` khi và chỉ khi `viewerRole === 'BUYER'` và `status === 'CONFIRMED_RESERVED'`.
 */
export function toAppointmentDetailActorDTO(
  input: AppointmentDetailActorDto
): AppointmentDetailActorDto {
  const safePinForViewer =
    input.viewerRole === 'BUYER' &&
    input.appointment.status === 'CONFIRMED_RESERVED'
      ? input.buyerHandoverPinToReadInPerson
      : null;

  const safeHandshakeQrForViewer =
    input.viewerRole === 'BUYER' &&
    input.appointment.status === 'CONFIRMED_RESERVED'
      ? (input.buyerHandshakeQr ?? null)
      : null;

  return {
    appointment: {
      id: input.appointment.id,
      appointmentCode: input.appointment.appointmentCode,
      listingId: input.appointment.listingId,
      buyerId: input.appointment.buyerId,
      sellerId: input.appointment.sellerId,
      agreedReferencePriceVnd: input.appointment.agreedReferencePriceVnd,
      status: input.appointment.status,
      meetupLandmarkId: input.appointment.meetupLandmarkId,
      meetupLocationNote: input.appointment.meetupLocationNote,
      meetupScheduledAt: input.appointment.meetupScheduledAt,
      stakedCamcoinEach: input.appointment.stakedCamcoinEach,
      buyerConfirmedPassedAt: input.appointment.buyerConfirmedPassedAt,
      sellerConfirmedPassedAt: input.appointment.sellerConfirmedPassedAt,
      buyerCheckedInAt: input.appointment.buyerCheckedInAt ?? null,
      sellerCheckedInAt: input.appointment.sellerCheckedInAt ?? null,
      rescheduleCount: input.appointment.rescheduleCount ?? 0,
      proposedRescheduleAt: input.appointment.proposedRescheduleAt ?? null,
      rescheduleProposedBy: input.appointment.rescheduleProposedBy ?? null,
      noShowDisputeStatus: input.appointment.noShowDisputeStatus ?? 'NONE',
      completedAt: input.appointment.completedAt,
      createdAt: input.appointment.createdAt,
      updatedAt: input.appointment.updatedAt,
    },
    listing: {
      id: input.listing.id,
      slug: input.listing.slug,
      sellerId: input.listing.sellerId,
      title: input.listing.title,
      priceVnd: input.listing.priceVnd,
      isGiveaway: input.listing.isGiveaway,
      condition: input.listing.condition,
      status: input.listing.status,
      hanoiDistrict: input.listing.hanoiDistrict,
      landmarkId: input.listing.landmarkId,
      images: input.listing.images,
      createdAt: input.listing.createdAt,
    },
    landmark: {
      id: input.landmark.id,
      slug: input.landmark.slug,
      name: input.landmark.name,
      shortName: input.landmark.shortName,
      district: input.landmark.district,
      isMinorSafeSpot: input.landmark.isMinorSafeSpot,
      safeSpotHint: input.landmark.safeSpotHint,
      lat: input.landmark.lat,
      lng: input.landmark.lng,
    },
    viewerRole: input.viewerRole,
    involvesMinor1617: input.involvesMinor1617,
    requiresPinForCompletion: input.requiresPinForCompletion,
    buyerConfirmedPassedAt: input.buyerConfirmedPassedAt,
    sellerConfirmedPassedAt: input.sellerConfirmedPassedAt,
    buyer: {
      id: input.buyer.id,
      username: input.buyer.username,
      fullName: input.buyer.fullName,
      isEduVerified: input.buyer.isEduVerified,
    },
    seller: {
      id: input.seller.id,
      username: input.seller.username,
      fullName: input.seller.fullName,
      isEduVerified: input.seller.isEduVerified,
    },
    hasCounterpartyPhone: input.hasCounterpartyPhone,
    canRevealCounterpartyPhone: input.canRevealCounterpartyPhone,
    phoneRevealCount: input.phoneRevealCount,
    stakedCamcoinEach: input.stakedCamcoinEach,
    buyerHandoverPinToReadInPerson: safePinForViewer,
    buyerHandshakeQr: safeHandshakeQrForViewer,
    conversationId: input.conversationId ?? null,
  };
}
