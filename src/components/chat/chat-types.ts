import type { PublicChatMessageMetadata } from '@/actions/chat.actions';
import { isSafeClientDisplayMediaUrl } from '@/lib/media/safe-media-url';

export interface ChatMessageDto {
  id: string;
  senderId: string;
  messageType: string;
  content: string;
  metadata?: PublicChatMessageMetadata | null;
  createdAt: string;
  optimistic?: boolean;
}

/**
 * Chốt chặn #4: DTO lịch hẹn trong chat tuyệt đối CHỈ chứa appointmentId + metadata công khai,
 * KHÔNG BAO GIỜ chứa số điện thoại plaintext!
 */
export interface ChatActiveAppointmentDto {
  id: string;
  appointmentCode: string;
  status: string;
  meetupScheduledAtIso: string;
  agreedReferencePriceVnd: number;
  landmarkName: string;
  safeSpotHint: string;
  viewerRole: 'BUYER' | 'SELLER';
  hasCounterpartyPhone: boolean;
  requiresPinForCompletion: boolean;
  buyerConfirmedAtIso: string | null;
  sellerConfirmedAtIso: string | null;
}

export interface ChatActivePriceOfferDto {
  id: string;
  offeredPriceVnd: number;
  discountPercent: 5 | 10 | 15;
  status: 'PENDING' | 'ACCEPTED' | 'AUTO_ACCEPTED';
  expiresAt: string;
}

export const QUICK_REPLIES = [
  'Món này còn không?',
  'Gặp ở cổng trường nhé?',
  'Hẹn xem đồ hôm nay được không?',
] as const;

export const SEND_COOLDOWN_MS = 500;

export const SUSPICIOUS_LINK_PREVIEW_REGEX =
  /https?:\/\/(?:bit\.ly|tinyurl\.com|t\.me|cutt\.ly|rb\.gy|is\.gd|\d{1,3}(?:\.\d{1,3}){3}|[a-z0-9-]+\.(?:xyz|top|click|loan|work))\b/i;

export const SAFE_REFERENCE_LINK_REGEX =
  /https?:\/\/(?:maps\.app\.goo\.gl|maps\.google\.com|www\.google\.com\/maps|shopee\.vn|tiki\.vn)\b/i;

export function createMessageIdempotencyKey(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `msg-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
}

export function sanitizeRealtimeMetadata(
  raw: unknown
): PublicChatMessageMetadata | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const out: PublicChatMessageMetadata = {};
  if (typeof obj.appointmentId === 'string') out.appointmentId = obj.appointmentId;
  if (typeof obj.appointmentCode === 'string')
    out.appointmentCode = obj.appointmentCode;
  if (typeof obj.landmarkName === 'string') out.landmarkName = obj.landmarkName;
  if (typeof obj.landmarkShortName === 'string')
    out.landmarkShortName = obj.landmarkShortName;
  if (typeof obj.meetupScheduledAtIso === 'string')
    out.meetupScheduledAtIso = obj.meetupScheduledAtIso;
  if (typeof obj.agreedReferencePriceVnd === 'number')
    out.agreedReferencePriceVnd = obj.agreedReferencePriceVnd;
  if (typeof obj.offeredPriceVnd === 'number')
    out.offeredPriceVnd = obj.offeredPriceVnd;
  if (typeof obj.stakeCamCoinRequested === 'boolean')
    out.stakeCamCoinRequested = obj.stakeCamCoinRequested;
  if (Array.isArray(obj.attachments)) {
    const clean = obj.attachments
      .slice(0, 3)
      .filter(
        (it): it is {
          assetId: string;
          url: string;
          storageKey: string;
          width?: number | null;
          height?: number | null;
        } =>
          Boolean(
            it &&
              typeof it === 'object' &&
              typeof (it as Record<string, unknown>).assetId === 'string' &&
              typeof (it as Record<string, unknown>).url === 'string' &&
              isSafeClientDisplayMediaUrl(
                String((it as Record<string, unknown>).url)
              ) &&
              typeof (it as Record<string, unknown>).storageKey === 'string'
          )
      )
      .map((it) => ({
        assetId: it.assetId,
        url: it.url,
        storageKey: it.storageKey,
        width: typeof it.width === 'number' ? it.width : null,
        height: typeof it.height === 'number' ? it.height : null,
      }));
    if (clean.length > 0) {
      out.attachments = clean;
    }
  }
  return Object.keys(out).length > 0 ? out : null;
}
