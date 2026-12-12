import { describe, expect, it } from 'vitest';
import {
  calculateExactAgeInVietnam,
  checkMinorAppointmentCompliance,
  checkMinorListingCompliance,
  evaluateDynamicAgeTier,
  isMeetupTimeSafeForMinor,
  MINOR_MAX_LISTING_PRICE_VND,
} from '@/lib/age-guard';
import {
  inspectChatMessageSafety,
  moderateListingContent,
} from '@/lib/moderation';
import { formatReferencePriceVnd } from '@/lib/utils';

describe('Phase 10 Unit Suite #1 — Vietnam Legal Compliance & Dynamic Age Guard', () => {
  it('enforces non-commercial terminology for 0đ giveaways and reference pass prices', () => {
    expect(formatReferencePriceVnd(0, true)).toBe('Tặng 0đ (Cộng đồng)');
    expect(formatReferencePriceVnd(45000, false)).toContain('45.000');
  });

  it('rejects UNDER_16 and dynamically upgrades MINOR_16_17 to ADULT_18_PLUS at midnight Asia/Ho_Chi_Minh', () => {
    // 2026-06-14T16:59:59Z = 2026-06-14 23:59:59 in Hanoi (+07:00)
    const beforeMidnightVn = new Date('2026-06-14T16:59:59.000Z');
    // 2026-06-14T17:00:01Z = 2026-06-15 00:00:01 in Hanoi (+07:00)
    const afterMidnightVn = new Date('2026-06-14T17:00:01.000Z');

    expect(evaluateDynamicAgeTier('2008-06-15', beforeMidnightVn)).toBe(
      'MINOR_16_17'
    );
    expect(evaluateDynamicAgeTier('2008-06-15', afterMidnightVn)).toBe(
      'ADULT_18_PLUS'
    );
    expect(calculateExactAgeInVietnam('2011-12-30', afterMidnightVn)).toBe(14);
    expect(evaluateDynamicAgeTier('2011-12-30', afterMidnightVn)).toBe(
      'UNDER_16'
    );
  });

  it('enforces Điều 21 Bộ luật Dân sự 2015 constraints for MINOR_16_17 listings & meetups', () => {
    const refNow = new Date('2026-12-12T04:00:00.000Z');

    // Minor blocked from 18+ registered asset category
    const catCheck = checkMinorListingCompliance({
      sellerDateOfBirth: '2009-05-10',
      priceVnd: 500000,
      categoryRequiresAdult18Plus: true,
      now: refNow,
    });
    expect(catCheck.allowed).toBe(false);

    // Minor blocked above 3,000,000 VND
    const priceCheck = checkMinorListingCompliance({
      sellerDateOfBirth: '2009-05-10',
      priceVnd: MINOR_MAX_LISTING_PRICE_VND + 1,
      categoryRequiresAdult18Plus: false,
      now: refNow,
    });
    expect(priceCheck.allowed).toBe(false);

    // Minor allowed at <= 3,000,000 VND on safe academic category
    const validCheck = checkMinorListingCompliance({
      sellerDateOfBirth: '2009-05-10',
      priceVnd: 350000,
      categoryRequiresAdult18Plus: false,
      now: refNow,
    });
    expect(validCheck.allowed).toBe(true);

    // Minor meetup blocked outside 07:00 - 19:00 Vietnam time or at non-safe spot
    expect(
      isMeetupTimeSafeForMinor(new Date('2026-12-12T12:00:00.000Z')) // 19:00 VN
    ).toBe(true);
    expect(
      isMeetupTimeSafeForMinor(new Date('2026-12-12T12:01:00.000Z')) // 19:01 VN
    ).toBe(false);

    const unsafeSpotAppt = checkMinorAppointmentCompliance({
      buyerDateOfBirth: '2009-05-10',
      sellerDateOfBirth: '2003-01-01',
      scheduledAt: new Date('2026-12-13T03:00:00.000Z'), // 10:00 VN
      isMinorSafeSpot: false,
      agreedPriceVnd: 100000,
      categoryRequiresAdult18Plus: false,
      now: refNow,
    });
    expect(unsafeSpotAppt.allowed).toBe(false);
  });

  it(' enforces Zero-False-Positive Allowlist while Hard-Blocking prohibited items & PIN leaks', () => {
    expect(
      moderateListingContent({
        title: 'AirPods 3 + Tripod máy ảnh + Tinh dầu tràm Huế',
        description: 'Hàng chính hãng sinh viên dùng kỹ',
      }).verdict
    ).toBe('ALLOW');

    expect(
      moderateListingContent({
        title: 'Thanh lý IQOS và tinh dầu pod lạnh',
        description: ' Hàng mới',
      }).verdict
    ).toBe('HARD_BLOCK');

    expect(
      inspectChatMessageSafety('Gửi bạn mã xác nhận: 908172 nhé', {
        enforcePinLeakGuard: true,
      }).safe
    ).toBe(false);
  });
});
