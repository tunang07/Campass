import { describe, expect, it } from 'vitest';
import {
  calculateResizedDimensions,
  MAX_IMAGE_DIMENSION_PX,
} from '@/components/upload/ImageUploader';
import {
  inspectChatMessageSafety,
  moderateListingContent,
} from '@/lib/moderation';
import {
  clearDeletedImageKitAuditForTesting,
  createImageKitUploadSignature,
  deleteImageKitFiles,
  getDeletedImageKitFileIdsForTesting,
} from '@/services/imagekit.service';

describe('Phase 4 DoD — Moderation Allowlist/Hard-Block & ImageKit Media Guard', () => {
  it('allows "AirPods Pro", "HomePod" and "Tinh dầu bưởi" without false-positive blocking', () => {
    expect(
      moderateListingContent({
        title: 'Pass tai nghe AirPods Pro 2 chính hãng fullbox',
        description: 'Còn bảo hành Apple, hẹn xem tại Ga Metro Cầu Giấy',
      }).verdict
    ).toBe('ALLOW');

    expect(
      moderateListingContent({
        title: 'Loa Apple HomePod Mini + Tinh dầu bưởi dưỡng tóc + Tinh dầu thơm phòng',
        description: 'Chuyển trọ pass nhanh tại Xuân Thủy',
      }).verdict
    ).toBe('ALLOW');
  });

  it('hard-blocks "Pass pod chill", vape/IQOS, fireworks, weapons, and pirated scanned textbooks', () => {
    expect(
      moderateListingContent({
        title: 'Pass pod chill vị đào 50ni',
        description: 'Mới hút vài hơi',
      }).verdict
    ).toBe('HARD_BLOCK');

    // Evasion attempt with dots/leetspeak: v.a.p.e / p0d
    expect(
      moderateListingContent({
        title: 'Thanh lý máy v.a.p.e relx kèm tinh dầu p0d',
        description: 'Inbox nhanh',
      }).verdict
    ).toBe('HARD_BLOCK');

    expect(
      moderateListingContent({
        title: 'File sách scan lậu Giải tích và pháo nổ tết',
        description: 'Giá rẻ',
      }).verdict
    ).toBe('HARD_BLOCK');
  });

  it('flags upfront cash deposit solicitation for admin review', () => {
    expect(
      moderateListingContent({
        title: 'Bàn học gỗ sồi mới 98%',
        description: 'Ai lấy vui lòng chuyển khoản cọc trước 100k giữ đồ',
      }).verdict
    ).toBe('FLAG_FOR_REVIEW');
  });

  it('computes <= 1200px dimensions accurately and signs/cleans ImageKit fileIds', async () => {
    const resized = calculateResizedDimensions(4032, 3024);
    expect(resized.width).toBe(MAX_IMAGE_DIMENSION_PX);
    expect(resized.height).toBe(900);

    const auth = createImageKitUploadSignature({
      token: 'fixed-token-123',
      expireUnixSeconds: 1900000000,
    });
    expect(auth.signature).toHaveLength(40); // HMAC-SHA1 hex

    clearDeletedImageKitAuditForTesting();
    const del = await deleteImageKitFiles(['ik_101', 'ik_102', 'ik_101']);
    expect(del.deletedCount).toBe(2);
    expect(getDeletedImageKitFileIdsForTesting()).toEqual(['ik_101', 'ik_102']);
  });

  it('blocks phishing links and 6-digit PIN leaks in chat messages', () => {
    expect(
      inspectChatMessageSafety('Vào link https://bit.ly/coc-tien-nhanh để cọc nhé').safe
    ).toBe(false);

    expect(
      inspectChatMessageSafety('Mã PIN của mình là 482910 bạn bấm xác nhận trước đi', {
        enforcePinLeakGuard: true,
      }).safe
    ).toBe(false);

    expect(
      inspectChatMessageSafety('Mình đang đứng ở cổng Parabol Bách Khoa áo xanh nhé!', {
        enforcePinLeakGuard: true,
      }).safe
    ).toBe(true);
  });
});
