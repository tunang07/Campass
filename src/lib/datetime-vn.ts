/**
 * Nguồn sự thật duy nhất cho định dạng và phân tích ngày giờ theo múi giờ Việt Nam (Asia/Ho_Chi_Minh, UTC+7).
 * Đảm bảo kết quả đồng nhất tuyệt đối giữa Server (TZ=UTC) và trình duyệt Client (triệt tiêu Hydration Mismatch & lỗi lệch -7h).
 */

export const VIETNAM_TIME_ZONE = 'Asia/Ho_Chi_Minh' as const;

interface VnDateParts {
  year: string;
  month: string;
  day: string;
  hour: string;
  minute: string;
}

const VN_PARTS_FORMATTER = new Intl.DateTimeFormat('vi-VN', {
  timeZone: VIETNAM_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

function toValidDate(input: Date | string | number): Date | null {
  const date = input instanceof Date ? input : new Date(input);
  return Number.isNaN(date.getTime()) ? null : date;
}

function extractVnDateParts(date: Date): VnDateParts {
  const parts = VN_PARTS_FORMATTER.formatToParts(date);
  const pick = (type: Intl.DateTimeFormatPartTypes): string =>
    parts.find((p) => p.type === type)?.value ?? '00';

  const rawHour = pick('hour');
  const hour = rawHour === '24' ? '00' : rawHour.padStart(2, '0');

  return {
    year: pick('year').padStart(4, '0'),
    month: pick('month').padStart(2, '0'),
    day: pick('day').padStart(2, '0'),
    hour,
    minute: pick('minute').padStart(2, '0'),
  };
}

/**
 * Định dạng ngày giờ chuẩn Việt Nam theo múi giờ Asia/Ho_Chi_Minh: `HH:mm DD/MM/YYYY`.
 */
export function formatVnDateTime(input: Date | string | number): string {
  const date = toValidDate(input);
  if (!date) return '';
  const { day, month, year, hour, minute } = extractVnDateParts(date);
  return `${hour}:${minute} ${day}/${month}/${year}`;
}

/**
 * Định dạng ngày chuẩn Việt Nam theo múi giờ Asia/Ho_Chi_Minh: `DD/MM/YYYY`.
 */
export function formatVnDate(input: Date | string | number): string {
  const date = toValidDate(input);
  if (!date) return '';
  const { day, month, year } = extractVnDateParts(date);
  return `${day}/${month}/${year}`;
}

/**
 * Định dạng giờ chuẩn Việt Nam theo múi giờ Asia/Ho_Chi_Minh: `HH:mm`.
 */
export function formatVnTime(input: Date | string | number): string {
  const date = toValidDate(input);
  if (!date) return '';
  const { hour, minute } = extractVnDateParts(date);
  return `${hour}:${minute}`;
}

/**
 * Định dạng ngắn `HH:mm DD/MM` theo múi giờ Asia/Ho_Chi_Minh (dùng cho thẻ chat/lịch hẹn gọn).
 */
export function formatVnShortDateTime(input: Date | string | number): string {
  const date = toValidDate(input);
  if (!date) return '';
  const { day, month, hour, minute } = extractVnDateParts(date);
  return `${hour}:${minute} ${day}/${month}`;
}

/**
 * Chuyển mốc thời gian sang giá trị `YYYY-MM-DDTHH:mm` tính theo giờ Hà Nội (UTC+7)
 * để điền trực tiếp vào `<input type="datetime-local" />` mà không bao giờ bị lệch -7h UTC.
 */
export function toVnDatetimeLocalInput(input: Date | string | number): string {
  const date = toValidDate(input);
  if (!date) return '';
  const { year, month, day, hour, minute } = extractVnDateParts(date);
  return `${year}-${month}-${day}T${hour}:${minute}`;
}

const DATETIME_LOCAL_PATTERN =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/;

/**
 * Giải mã chuỗi `YYYY-MM-DDTHH:mm` từ `<input type="datetime-local" />`
 * luôn neo cứng ở múi giờ `+07:00` (Asia/Ho_Chi_Minh), bất kể múi giờ hệ điều hành.
 */
export function parseVnDatetimeLocalInput(value: string): Date | null {
  const trimmed = value.trim();
  const match = DATETIME_LOCAL_PATTERN.exec(trimmed);
  if (!match) {
    return null;
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6] ?? '0');

  if (
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31 ||
    hour < 0 ||
    hour > 23 ||
    minute < 0 ||
    minute > 59 ||
    second < 0 ||
    second > 59
  ) {
    return null;
  }

  // Kiểm tra ngày dương lịch hợp lệ (tránh 2026-02-31 bị tự nhảy sang tháng 3)
  const calendarCheck = new Date(Date.UTC(year, month - 1, day));
  if (
    calendarCheck.getUTCFullYear() !== year ||
    calendarCheck.getUTCMonth() + 1 !== month ||
    calendarCheck.getUTCDate() !== day
  ) {
    return null;
  }

  const isoWithOffset = `${match[1]}-${match[2]}-${match[3]}T${match[4]}:${match[5]}:${String(second).padStart(2, '0')}+07:00`;
  const parsed = new Date(isoWithOffset);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

/**
 * Tạo chuỗi `YYYY-MM-DDTHH:mm` theo giờ Hà Nội cho `daysOffset` ngày sau lúc `hour:minute`.
 */
export function createVnDatetimeLocalAt(
  daysOffset: number,
  hour: number,
  minute: number,
  now: Date = new Date()
): string {
  const baseDate = new Date(now.getTime() + daysOffset * 24 * 60 * 60 * 1000);
  const { year, month, day } = extractVnDateParts(baseDate);
  const hh = String(hour).padStart(2, '0');
  const mm = String(minute).padStart(2, '0');
  return `${year}-${month}-${day}T${hh}:${mm}`;
}
