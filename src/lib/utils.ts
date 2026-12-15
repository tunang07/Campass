import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';
import {
  normalizeVietnameseSearch,
  stripVietnameseAccents,
} from '@/lib/search/normalize-vi';

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}

export function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'CP';
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]![0] ?? ''}${parts[parts.length - 1]![0] ?? ''}`.toUpperCase();
}

/**
 * Định dạng Giá pass tham khảo chuẩn pháp lý phi thương mại (0đ = Tặng miễn phí khóa dưới).
 */
export function formatReferencePriceVnd(
  priceVnd: number,
  isGiveaway = false
): string {
  if (isGiveaway || priceVnd <= 0) {
    return 'Tặng 0đ (Cộng đồng)';
  }
  return `${new Intl.NumberFormat('vi-VN').format(priceVnd)}đ`;
}

/**
 * Loại bỏ tiền tố lặp "Tặng 0đ" / "Tặng miễn phí 0đ" ở đầu tiêu đề tin đăng khi hiển thị trên thẻ sản phẩm.
 */
export function stripGiveawayTitlePrefix(rawTitle: string): string {
  const cleaned = rawTitle
    .trim()
    .replace(
      /^(?:\[?\s*tặng(?:\s+miễn\s+phí)?\s*0\s*đ\s*\]?|\[\s*0\s*đ\s*\]|0\s*đ)\s*[:–—•-]?\s*/i,
      ''
    )
    .trim();
  if (!cleaned) return rawTitle.trim();
  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
}

/**
 * Chuẩn hóa hiển thị @username luôn viết thường trên toàn ứng dụng.
 */
export function formatUsernameHandle(username: string): string {
  return `@${username.trim().replace(/^@+/, '').toLowerCase()}`;
}

/**
 * Hiển thị mốc thời gian đăng gọn nhẹ chuẩn tiếng Việt (VD: "Vừa xong", "15p trước", "2g trước", "3 ngày trước").
 */
export function formatRelativeTimeVi(input: Date | string): string {
  const date = typeof input === 'string' ? new Date(input) : input;
  const diffSec = Math.max(0, Math.floor((Date.now() - date.getTime()) / 1000));
  if (diffSec < 60) return 'Vừa xong';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}p trước`;
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return `${diffHours}g trước`;
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays < 30) return `${diffDays} ngày trước`;
  return date.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit' });
}

/**
 * Chuẩn hóa chuỗi tiếng Việt sang không dấu, chữ thường (phục vụ search_text & slug).
 */
export function stripVietnameseDiacritics(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D');
}

export function slugifyVietnamese(input: string, suffix?: string): string {
  const base = stripVietnameseDiacritics(input)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 72);

  return suffix ? `${base}-${suffix}` : base;
}

export function buildListingSearchText(
  parts: Array<string | null | undefined>
): string {
  const joined = parts
    .filter((part): part is string => Boolean(part && part.trim().length > 0))
    .join(' ');
  const rawAscii = stripVietnameseAccents(joined)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  const aliasExpanded = normalizeVietnameseSearch(joined);
  return Array.from(
    new Set(`${aliasExpanded} ${rawAscii}`.split(/\s+/).filter(Boolean))
  ).join(' ');
}

/**
 * Chống lỗ hổng Open Redirect trên /login và /auth/callback:
 * Chỉ cho phép đường dẫn nội bộ bắt đầu bằng đúng một dấu `/`, cấm `//evil.com`, `/\evil.com` và ký tự điều khiển.
 */
export function sanitizeInternalRedirectPath(
  rawNext: string | null | undefined,
  fallback = '/'
): string {
  if (!rawNext || typeof rawNext !== 'string') {
    return fallback;
  }
  const trimmed = rawNext.trim();
  if (
    !trimmed.startsWith('/') ||
    trimmed.startsWith('//') ||
    trimmed.startsWith('/\\') ||
    /[\r\n\0\\]/.test(trimmed)
  ) {
    return fallback;
  }
  try {
    const parsed = new URL(trimmed, 'http://campass.internal');
    if (parsed.origin !== 'http://campass.internal') {
      return fallback;
    }
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return fallback;
  }
}

/**
 * Kiểm tra nghiêm ngặt tên miền hộp thư học thuật Việt Nam (*.edu.vn):
 * Chặn triệt để kỹ thuật vượt rào bằng `attacker.edu.vn@gmail.com` hoặc `user@fake.edu.vn.evil.com`.
 */
export function isValidVietnameseEduEmail(rawEmail: string): boolean {
  const clean = rawEmail.trim().toLowerCase();
  const parts = clean.split('@');
  if (parts.length !== 2) {
    return false;
  }
  const [localPart, domain] = parts;
  if (!localPart || !domain || localPart.length > 64 || domain.length > 253) {
    return false;
  }
  if (!/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+$/.test(localPart)) {
    return false;
  }
  // Phải có ít nhất 1 nhãn tên trường hợp lệ đứng trước `.edu.vn` (vd: hust.edu.vn, sis.hust.edu.vn, fpt.edu.vn)
  return /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*\.edu\.vn$/.test(
    domain
  );
}

const LISTING_STATUS_LABELS_VI: Readonly<Record<string, string>> = {
  ACTIVE: 'Đang mở',
  PENDING_REVIEW: 'Chờ duyệt an toàn',
  RESERVED: 'Đang hẹn giữ chỗ',
  PASSED: 'Đã pass',
  PAUSED_EXPIRED: 'Tạm dừng',
  HIDDEN_REPORTED: 'Tạm ẩn rà soát',
  REMOVED: 'Đã gỡ',
};

export function formatListingStatusVi(status: string): string {
  return LISTING_STATUS_LABELS_VI[status] ?? 'Đang xử lý';
}

const REPORT_REASON_LABELS_VI: Readonly<Record<string, string>> = {
  PROHIBITED_ITEM: 'Mặt hàng cấm lưu hành',
  SCAM_SUSPECTED: 'Nghi vấn lừa đảo',
  SPAM_DUPLICATE: 'Tin rác / Trùng lặp',
  INAPPROPRIATE_CONTENT: 'Nội dung không phù hợp',
  OFF_PLATFORM_DEPOSIT_SCAM: 'Đòi chuyển khoản đặt cọc trước',
};

export function formatReportReasonVi(reason: string): string {
  return REPORT_REASON_LABELS_VI[reason] ?? 'Báo cáo cộng đồng';
}
