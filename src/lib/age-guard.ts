export type AgeTier = 'UNDER_16' | 'MINOR_16_17' | 'ADULT_18_PLUS';

export const MINOR_16_17_MAX_PRICE_VND = 3_000_000;
export const MINOR_MAX_LISTING_PRICE_VND = MINOR_16_17_MAX_PRICE_VND;
export const MINOR_SAFE_HOUR_START = 7; // 07:00 Asia/Ho_Chi_Minh
export const MINOR_SAFE_HOUR_END = 19; // 19:00 Asia/Ho_Chi_Minh

export function filterCategoriesForAgeTier<
  T extends { requiresAdult18Plus: boolean },
>(categories: readonly T[], ageTier: AgeTier | null | undefined): T[] {
  if (ageTier === 'UNDER_16') {
    return [];
  }
  if (ageTier === 'MINOR_16_17') {
    return categories.filter((c) => !c.requiresAdult18Plus);
  }
  return [...categories];
}

export function filterLandmarksForAgeTier<
  T extends { isMinorSafeSpot: boolean },
>(landmarks: readonly T[], ageTier: AgeTier | null | undefined): T[] {
  if (ageTier === 'UNDER_16') {
    return [];
  }
  if (ageTier === 'MINOR_16_17') {
    return landmarks.filter((lm) => lm.isMinorSafeSpot);
  }
  return [...landmarks];
}

interface YmdParts {
  year: number;
  month: number;
  day: number;
}

function parseDateOfBirthYmd(dateOfBirth: string): YmdParts {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateOfBirth.trim());
  if (!match) {
    throw new Error('Ngày sinh phải đúng định dạng YYYY-MM-DD');
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);

  const checkDate = new Date(Date.UTC(year, month - 1, day));
  if (
    checkDate.getUTCFullYear() !== year ||
    checkDate.getUTCMonth() + 1 !== month ||
    checkDate.getUTCDate() !== day ||
    year < 1920
  ) {
    throw new Error('Ngày sinh không hợp lệ');
  }

  return { year, month, day };
}

export function getVietnamCurrentYmd(now: Date = new Date()): YmdParts {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const parts = formatter.formatToParts(now);
  const year = Number(parts.find((p) => p.type === 'year')?.value ?? '0');
  const month = Number(parts.find((p) => p.type === 'month')?.value ?? '0');
  const day = Number(parts.find((p) => p.type === 'day')?.value ?? '0');
  return { year, month, day };
}

export function calculateExactAgeInVietnam(
  dateOfBirth: string,
  now: Date = new Date()
): number {
  const dob = parseDateOfBirthYmd(dateOfBirth);
  const today = getVietnamCurrentYmd(now);

  let age = today.year - dob.year;
  if (
    today.month < dob.month ||
    (today.month === dob.month && today.day < dob.day)
  ) {
    age -= 1;
  }

  if (age < 0) {
    throw new Error('Ngày sinh không thể nằm ở tương lai');
  }

  return age;
}

/**
 * Tính nhóm tuổi động theo múi giờ Asia/Ho_Chi_Minh (UTC+7).
 * Tuyệt đối không lưu cờ tĩnh is_minor_16_17 trong DB (Nguyên tắc #4).
 */
export function evaluateDynamicAgeTier(
  dateOfBirth: string,
  now: Date = new Date()
): AgeTier {
  const age = calculateExactAgeInVietnam(dateOfBirth, now);
  if (age < 16) {
    return 'UNDER_16';
  }
  if (age < 18) {
    return 'MINOR_16_17';
  }
  return 'ADULT_18_PLUS';
}

export function getVietnamHourAndMinute(instant: Date): {
  hour: number;
  minute: number;
} {
  const formatter = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Ho_Chi_Minh',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  const parts = formatter.formatToParts(instant);
  const rawHour = Number(parts.find((p) => p.type === 'hour')?.value ?? '0');
  const hour = rawHour === 24 ? 0 : rawHour;
  const minute = Number(parts.find((p) => p.type === 'minute')?.value ?? '0');
  return { hour, minute };
}

/**
 * Kiểm tra khung giờ an toàn 07:00 – 19:00 theo giờ Việt Nam cho thành viên 16–17 tuổi.
 */
export function isMeetupTimeSafeForMinor(scheduledAt: Date): boolean {
  const { hour, minute } = getVietnamHourAndMinute(scheduledAt);
  const totalMinutes = hour * 60 + minute;
  const minMinutes = MINOR_SAFE_HOUR_START * 60; // 07:00 -> 420
  const maxMinutes = MINOR_SAFE_HOUR_END * 60; // 19:00 -> 1140
  return totalMinutes >= minMinutes && totalMinutes <= maxMinutes;
}

export function checkMinorListingCompliance(params: {
  sellerDateOfBirth: string;
  priceVnd: number;
  categoryRequiresAdult18Plus: boolean;
  now?: Date;
}):
  | { allowed: true; tier: 'MINOR_16_17' | 'ADULT_18_PLUS' }
  | { allowed: false; message: string } {
  const tier = evaluateDynamicAgeTier(params.sellerDateOfBirth, params.now);

  if (tier === 'UNDER_16') {
    return {
      allowed: false,
      message:
        'Tài khoản dưới 16 tuổi không được phép tham gia đăng tin trên CamPass theo Luật Trẻ em & Luật BVDLCN 2025.',
    };
  }

  if (tier === 'MINOR_16_17') {
    if (params.categoryRequiresAdult18Plus) {
      return {
        allowed: false,
        message:
          'Theo Điều 21 Bộ luật Dân sự 2015, thành viên 16–17 tuổi không được đăng danh mục tài sản yêu cầu từ đủ 18 tuổi trở lên.',
      };
    }
    if (params.priceVnd > MINOR_MAX_LISTING_PRICE_VND) {
      return {
        allowed: false,
        message:
          'Thành viên 16–17 tuổi chỉ được đăng tin có Giá pass tham khảo tối đa 3.000.000 VNĐ.',
      };
    }
  }

  return { allowed: true, tier };
}

export function checkMinorAppointmentCompliance(params: {
  buyerDateOfBirth: string;
  sellerDateOfBirth: string;
  scheduledAt: Date;
  isMinorSafeSpot: boolean;
  agreedPriceVnd: number;
  categoryRequiresAdult18Plus: boolean;
  now?: Date;
}): { allowed: true } | { allowed: false; message: string } {
  const buyerTier = evaluateDynamicAgeTier(params.buyerDateOfBirth, params.now);
  const sellerTier = evaluateDynamicAgeTier(params.sellerDateOfBirth, params.now);

  if (buyerTier === 'UNDER_16' || sellerTier === 'UNDER_16') {
    return {
      allowed: false,
      message: 'Không thể xác lập lịch hẹn với tài khoản dưới 16 tuổi.',
    };
  }

  const involvesMinor =
    buyerTier === 'MINOR_16_17' || sellerTier === 'MINOR_16_17';

  if (involvesMinor) {
    if (params.categoryRequiresAdult18Plus) {
      return {
        allowed: false,
        message:
          'Danh mục tài sản 18+ không hỗ trợ đặt lịch hẹn cho thành viên dưới 18 tuổi.',
      };
    }
    if (params.agreedPriceVnd > MINOR_MAX_LISTING_PRICE_VND) {
      return {
        allowed: false,
        message:
          'Lịch hẹn có thành viên 16–17 tuổi không được vượt quá mức tham khảo 3.000.000 VNĐ.',
      };
    }
    if (!params.isMinorSafeSpot) {
      return {
        allowed: false,
        message:
          'Lịch hẹn có thành viên 16–17 tuổi bắt buộc diễn ra tại Điểm hẹn công cộng an toàn (Ga Metro, cổng trường có bảo vệ hoặc nhà sách lớn).',
      };
    }
    if (!isMeetupTimeSafeForMinor(params.scheduledAt)) {
      return {
        allowed: false,
        message:
          'Vì an toàn học đường, lịch hẹn có thành viên 16–17 tuổi chỉ được đặt trong khung giờ ban ngày 07:00 – 19:00.',
      };
    }
  }

  return { allowed: true };
}
