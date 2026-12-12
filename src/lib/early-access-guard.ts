export const EARLY_ACCESS_WINDOW_MINUTES = 15;
export const EARLY_ACCESS_WINDOW_MS = EARLY_ACCESS_WINDOW_MINUTES * 60 * 1000;
export const EARLY_ACCESS_MIN_TRUST_SCORE = 110;

const VN_TIME_HM_FORMATTER = new Intl.DateTimeFormat('vi-VN', {
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
  timeZone: 'Asia/Ho_Chi_Minh',
});

export interface EarlyAccessListingInfo {
  priceVnd: number;
  isGiveaway: boolean;
  sellerId: string;
  createdAt: Date;
}

export interface EarlyAccessViewerInfo {
  id: string;
  isEduVerified: boolean;
  trustScore: number;
  completedPassesCount: number;
  noShowFlags: number;
}

export interface EarlyAccessEvaluation {
  isWindowActive: boolean;
  allowed: boolean;
  unlockAtIso: string | null;
  unlockTimeVi: string | null;
  remainingMinutes: number;
  reason?: string;
}

/**
 * Cổng "Anti-Scalper Early Access 0đ 15 phút" (Phase 2 — Chốt chặn #2):
 * - Áp dụng cho tin tặng 0đ (`priceVnd === 0` hoặc `isGiveaway === true`) trong 15 phút đầu sau `createdAt`.
 * - Người bán của chính tin đăng đó luôn được miễn.
 * - Trong 15 phút đầu, chỉ tài khoản đã xác thực `.edu.vn` và đạt ngưỡng tin cậy/đóng góp
 *   (`noShowFlags === 0` và `trustScore >= 110 || completedPassesCount >= 1`) mới được nhắn hỏi hoặc đặt lịch hẹn.
 * - Sau phút thứ 15, tin đăng mở tự do cho toàn bộ thành viên hợp lệ.
 */
export function evaluateGiveawayEarlyAccess(params: {
  listing: EarlyAccessListingInfo;
  viewer: EarlyAccessViewerInfo | null;
  now?: Date;
}): EarlyAccessEvaluation {
  const { listing, viewer } = params;
  const now = params.now ?? new Date();

  const isFreeGiveaway = listing.priceVnd === 0 || listing.isGiveaway;
  if (!isFreeGiveaway) {
    return {
      isWindowActive: false,
      allowed: true,
      unlockAtIso: null,
      unlockTimeVi: null,
      remainingMinutes: 0,
    };
  }

  const unlockMs = listing.createdAt.getTime() + EARLY_ACCESS_WINDOW_MS;
  const remainingMs = unlockMs - now.getTime();
  if (remainingMs <= 0) {
    return {
      isWindowActive: false,
      allowed: true,
      unlockAtIso: null,
      unlockTimeVi: null,
      remainingMinutes: 0,
    };
  }

  const unlockDate = new Date(unlockMs);
  const unlockAtIso = unlockDate.toISOString();
  const unlockTimeVi = VN_TIME_HM_FORMATTER.format(unlockDate);
  const remainingMinutes = Math.max(1, Math.ceil(remainingMs / 60_000));

  // Người bán của chính tin đó luôn được miễn
  if (viewer && viewer.id === listing.sellerId) {
    return {
      isWindowActive: true,
      allowed: true,
      unlockAtIso,
      unlockTimeVi,
      remainingMinutes,
    };
  }

  if (!viewer) {
    return {
      isWindowActive: true,
      allowed: false,
      unlockAtIso,
      unlockTimeVi,
      remainingMinutes,
      reason: `Tin tặng 0đ đang trong 15 phút ưu tiên sinh viên đã xác thực .edu.vn (chống gom đồ bán lại). Vui lòng đăng nhập .edu.vn hoặc quay lại lúc ${unlockTimeVi} (còn ${remainingMinutes} phút).`,
    };
  }

  if (!viewer.isEduVerified) {
    return {
      isWindowActive: true,
      allowed: false,
      unlockAtIso,
      unlockTimeVi,
      remainingMinutes,
      reason: `Tin tặng 0đ đang trong 15 phút ưu tiên sinh viên đã xác thực .edu.vn (chống gom đồ bán lại). Tin sẽ mở tự do cho mọi thành viên lúc ${unlockTimeVi} (còn ${remainingMinutes} phút).`,
    };
  }

  const meetsTrustContributionThreshold =
    viewer.noShowFlags === 0 &&
    (viewer.trustScore >= EARLY_ACCESS_MIN_TRUST_SCORE ||
      viewer.completedPassesCount >= 1);

  if (!meetsTrustContributionThreshold) {
    return {
      isWindowActive: true,
      allowed: false,
      unlockAtIso,
      unlockTimeVi,
      remainingMinutes,
      reason: `Tin tặng 0đ đang trong 15 phút ưu tiên thành viên .edu.vn đạt ngưỡng tin cậy (không có cờ bùng hẹn, điểm uy tín >= ${EARLY_ACCESS_MIN_TRUST_SCORE} hoặc đã có ít nhất 1 lần pass thành công). Mở tự do lúc ${unlockTimeVi} (còn ${remainingMinutes} phút).`,
    };
  }

  return {
    isWindowActive: true,
    allowed: true,
    unlockAtIso,
    unlockTimeVi,
    remainingMinutes,
  };
}
