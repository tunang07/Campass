import { stripVietnameseDiacritics } from '@/lib/utils';

export type ModerationVerdict = 'ALLOW' | 'FLAG_FOR_REVIEW' | 'HARD_BLOCK';

export interface ModerationResult {
  verdict: ModerationVerdict;
  matchedRule?: string;
  reason?: string;
}

/**
 * Chuẩn hóa chuỗi chống lách luật (bỏ dấu, chữ thường, gom ký tự lách 0->o, @->a, $->s, xóa dấu chấm xen kẽ).
 */
export function normalizeForModeration(raw: string): string {
  const ascii = stripVietnameseDiacritics(raw)
    .toLowerCase()
    .replace(/@/g, 'a')
    .replace(/\$/g, 's')
    // Chỉ đổi số sang chữ khi số nằm sát chữ cái (tránh biến giá 300000 thành 3ooooo)
    .replace(/(?<=[a-z])0|0(?=[a-z])/g, 'o')
    .replace(/(?<=[a-z])1|1(?=[a-z])/g, 'i')
    .replace(/(?<=[a-z])3|3(?=[a-z])/g, 'e')
    .replace(/(?<=[a-z])4|4(?=[a-z])/g, 'a');

  // Gom các từ viết cách chấm/gạch để lách như v.a.p.e hoặc p-o-d
  const deobfuscated = ascii.replace(
    /\b([a-z])[.\-_]([a-z])[.\-_]([a-z])(?:[.\-_]([a-z]))?(?:[.\-_]([a-z]))?\b/g,
    (_m, c1: string, c2: string, c3: string, c4?: string, c5?: string) =>
      `${c1}${c2}${c3}${c4 ?? ''}${c5 ?? ''}`
  );

  return deobfuscated.replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
}

// Danh sách từ hợp pháp dễ bị trùng âm "pod" / "tinh dau" / "sach scan" -> xóa trước khi quét cấm
const ALLOWLIST_PATTERNS: RegExp[] = [
  /\bairpods?\b/g,
  /\bearpods?\b/g,
  /\bhomepods?\b/g,
  /\bipods?\b/g,
  /\btripods?\b/g,
  /\bmonopods?\b/g,
  /\bpodcasts?\b/g,
  /\bpodium\b/g,
  /\btinh dau thom\b/g,
  /\btinh dau buoi\b/g,
  /\btinh dau sa\b/g,
  /\btinh dau tram\b/g,
  /\btinh dau bac ha\b/g,
  /\btinh dau oai huong\b/g,
  /\btinh dau cam\b/g,
  /\btinh dau que\b/g,
  /\btinh dau khuech tan\b/g,
  /\btinh dau xong phong\b/g,
  /\btinh dau duong toc\b/g,
  /\bkhong phai sach scan\b/g,
];

const HARD_BLOCK_RULES: Array<{ id: string; pattern: RegExp; reason: string }> = [
  {
    id: 'PROHIBITED_VAPE_POD',
    pattern:
      /\b(vape|vaping|pod|pods|iqos|heets|relx|saltnic|salt nic|tinh dau pod|juice pod|juice vape|thuoc la dien tu|thuoc la nung nong|shisha|bong cuoi|khi cuoi|can sa|ma tuy)\b/,
    reason:
      'Vi phạm danh mục hàng cấm: CamPass nghiêm cấm đăng thuốc lá điện tử (Vape/Pod/IQOS) và chất kích thích.',
  },
  {
    id: 'PROHIBITED_WEAPONS_EXPLOSIVES',
    pattern:
      /\b(phao no|phao coi|phao bi|phao hoa lau|phao dien|thuoc phao|vu khi|dao gam|ma tau|kiem nhat|sung dan|dui cui dien|binh xit hoi cay)\b/,
    reason:
      'Vi phạm pháp luật: Nghiêm cấm đăng tải pháo, vật liệu nổ, vũ khí và công cụ hỗ trợ.',
  },
  {
    id: 'PROHIBITED_PIRACY_AND_ID_CARDS',
    pattern:
      /\b(sach scan lau|file scan lau|pdf scan lau|ban cccd|mua ban cccd|lam the sinh vien gia|bang dai hoc gia|chung chi ielts gia|chung chi toeic gia|giay kham suc khoe gia|de thi mat)\b/,
    reason:
      'Vi phạm bản quyền & định danh: Cấm đăng sách scan lậu, giấy tờ tùy thân CCCD, văn bằng/chứng chỉ hoặc thẻ giả.',
  },
  {
    id: 'PROHIBITED_GAMBLING_AND_MULE_ACCOUNTS',
    pattern:
      /\b(ca do bong da|tai xiu online|game bai doi thuong|no hu doi thuong|ban tai khoan ngan hang|thue tai khoan ngan hang|cho thue the atm)\b/,
    reason:
      'Vi phạm pháp luật: Nghiêm cấm quảng bá cờ bạc trực tuyến hoặc mua bán/cho thuê tài khoản ngân hàng.',
  },
];

const FLAG_FOR_REVIEW_RULES: Array<{
  id: string;
  pattern: RegExp;
  reason: string;
}> = [
  {
    id: 'SUSPICIOUS_UPFRONT_DEPOSIT',
    pattern:
      /\b(chuyen khoan coc truoc|coc giu don|coc truoc 50|ck coc|dat coc tien mat)\b/,
    reason:
      'Tin đăng có dấu hiệu yêu cầu chuyển khoản đặt cọc tiền mặt trước — chuyển sang hàng đợi kiểm duyệt an toàn.',
  },
  {
    id: 'AMBIGUOUS_RESTRICTED_GOODS',
    pattern:
      /\b(ruou ngam|ruou ngoai|bia nhap khau|thuoc ke don|sach photo gia re|tinh dau)\b/,
    reason:
      'Nội dung chứa từ khóa nhạy cảm cần Ban điều hành kiểm tra thủ công trước khi hiển thị rộng rãi.',
  },
];

/**
 * Bộ lọc Nội dung Thông minh Không Chặn Oan (Chương 6 & Phase 4).
 */
export function moderateListingContent(params: {
  title: string;
  description: string;
  meetupNote?: string | null;
}): ModerationResult {
  const combined = `${params.title} ${params.description} ${params.meetupNote ?? ''}`;
  let scrubbed = normalizeForModeration(combined);

  for (const allowRegex of ALLOWLIST_PATTERNS) {
    scrubbed = scrubbed.replace(allowRegex, ' ');
  }
  scrubbed = scrubbed.replace(/\s+/g, ' ').trim();

  for (const rule of HARD_BLOCK_RULES) {
    if (rule.pattern.test(scrubbed)) {
      return {
        verdict: 'HARD_BLOCK',
        matchedRule: rule.id,
        reason: rule.reason,
      };
    }
  }

  for (const rule of FLAG_FOR_REVIEW_RULES) {
    if (rule.pattern.test(scrubbed)) {
      return {
        verdict: 'FLAG_FOR_REVIEW',
        matchedRule: rule.id,
        reason: rule.reason,
      };
    }
  }

  return { verdict: 'ALLOW' };
}

const SUSPICIOUS_LINK_REGEX =
  /https?:\/\/(?:bit\.ly|tinyurl\.com|t\.me|cutt\.ly|rb\.gy|is\.gd|\d{1,3}(?:\.\d{1,3}){3}|[a-z0-9-]+\.(?:xyz|top|click|loan|work))\b/i;

/**
 * Bộ lọc bảo vệ khung Chat Realtime:
 * - Chặn link rút gọn/tên miền lừa đảo cọc tiền.
 * - PIN Leak Guard (Phase 8): Chặn gửi mã PIN bàn giao 6 số qua tin nhắn từ xa.
 */
export function inspectChatMessageSafety(
  content: string,
  options?: { enforcePinLeakGuard?: boolean }
): { safe: true } | { safe: false; reason: string } {
  if (SUSPICIOUS_LINK_REGEX.test(content)) {
    return {
      safe: false,
      reason:
        'Hệ thống đã chặn đường dẫn rút gọn/tên miền lạ để bảo vệ bạn khỏi lừa đảo đặt cọc bên ngoài CamPass.',
    };
  }

  const normalized = normalizeForModeration(content);
  if (/\b(vape|pod|iqos|phao no)\b/.test(normalized) && !/\bairpods?\b/.test(normalized)) {
    return {
      safe: false,
      reason: 'Tin nhắn chứa từ khóa mặt hàng bị cấm trên CamPass.',
    };
  }

  if (options?.enforcePinLeakGuard) {
    // Phát hiện chuỗi 6 chữ số độc lập (không phải số tiền có k/đ/000 nối tiếp hoặc SĐT 10 số)
    const compact = content.replace(/\s+/g, ' ');
    const hasExplicitPinLeak =
      /\b(?:pin|ma pin|ma xac nhan|code)\s*[:=-]?\s*\d{6}\b/i.test(compact) ||
      /(?:^|\s)\d{6}(?:\s|$)/.test(compact);

    if (hasExplicitPinLeak) {
      return {
        safe: false,
        reason:
          '[PIN Leak Guard] Để bảo vệ điểm cọc CamCoin, tuyệt đối không nhắn mã PIN 6 số qua khung chat! Chỉ đọc mã PIN khi đã gặp mặt trực tiếp.',
      };
    }
  }

  return { safe: true };
}
