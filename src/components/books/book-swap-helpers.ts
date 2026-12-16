import { parseAsString } from 'nuqs';
import {
  CURATED_UNIVERSITY_COURSE_PACKS,
  type FeaturedBookSeniorCardData,
  type HanoiUniversityCode,
  type UniversityCoursePackSuggestion,
} from '@/lib/constants/academics';

export interface QuickPreset {
  label: string;
  universityCode: HanoiUniversityCode;
  courses: string[];
}

export const QUICK_PRESETS: readonly QuickPreset[] = [
  {
    label: 'HUST • Giải tích & Đại cương',
    universityCode: 'HUST',
    courses: ['MI1111', 'MI1141', 'PH1110', 'IT3011'],
  },
  {
    label: 'FPTU Hòa Lạc • Kỳ 1–3 SE',
    universityCode: 'FPTU',
    courses: ['PRF192', 'PRO192', 'CSD201', 'DBI202'],
  },
  {
    label: 'VNU / UET • CNTT',
    universityCode: 'VNU',
    courses: ['INT2204', 'MAT1093', 'INT2210'],
  },
  {
    label: 'NEU • Kinh tế đại cương',
    universityCode: 'NEU',
    courses: ['KHMI1101', 'KHMA1101', 'NLKT1101'],
  },
];

export const bookSwapParsers = {
  uni: parseAsString.withDefault(''),
  need: parseAsString.withDefault(''),
  offer: parseAsString.withDefault(''),
};

/**
 * Bảo toàn bất biến Prompt 05: Tuyệt đối CHỈ hiển thị hồ sơ sinh viên thật từ PostgreSQL,
 * 0 hồ sơ .edu.vn giả lập (`isCuratedSuggestion === true` hoặc thiếu `profileHref`).
 */
export function buildRealFeaturedSeniorsForUniversity(
  universityCode: HanoiUniversityCode,
  realSeniors: readonly FeaturedBookSeniorCardData[]
): FeaturedBookSeniorCardData[] {
  const seenUsernames = new Set<string>();
  const picked: FeaturedBookSeniorCardData[] = [];

  for (const s of realSeniors) {
    if (s.isCuratedSuggestion || !s.profileHref) {
      continue;
    }
    if (universityCode !== 'OTHER' && s.universityCode !== universityCode) {
      continue;
    }
    const key = s.username.toLowerCase();
    if (seenUsernames.has(key)) continue;
    seenUsernames.add(key);
    picked.push(s);
    if (picked.length >= 4) break;
  }

  return picked;
}

export function buildSuggestedCoursePacksForUniversity(
  universityCode: HanoiUniversityCode
): UniversityCoursePackSuggestion[] {
  const matched = CURATED_UNIVERSITY_COURSE_PACKS.filter(
    (pack) =>
      universityCode === 'OTHER' || pack.universityCode === universityCode
  );
  if (matched.length > 0) {
    return matched.slice(0, 4);
  }
  return CURATED_UNIVERSITY_COURSE_PACKS.slice(0, 4);
}

export function formatMatchProgressLabel(
  matchedCount: number,
  requestedCount: number
): string {
  const savedTrips = Math.max(0, matchedCount - 1);
  if (savedTrips > 0) {
    return `Khớp ${matchedCount}/${requestedCount} môn • Tiết kiệm ${savedTrips} lần đi lại`;
  }
  return `Khớp ${matchedCount}/${requestedCount} môn • Gom tại 1 điểm hẹn Safe-Spot`;
}
