import { sql } from 'drizzle-orm';
import { users } from '@/db/schema';

/**
 * Single Source of Truth cho tập cột User an toàn ở tầng DAL & Session:
 * Loại bỏ hoàn toàn `phoneEncrypted` và `bankAccountEncrypted` (AES-256-GCM ciphertext)
 * ngay từ tầng SQL projection, chỉ xuất cờ boolean `hasPhoneOnFile` / `hasPayoutBankOnFile`.
 */
export const SAFE_DAL_USER_COLUMNS = {
  id: users.id,
  username: users.username,
  email: users.email,
  eduEmail: users.eduEmail,
  fullName: users.fullName,
  avatarUrl: users.avatarUrl,
  avatarFileId: users.avatarFileId,
  dateOfBirth: users.dateOfBirth,
  persona: users.persona,
  hanoiDistrict: users.hanoiDistrict,
  primaryLandmarkId: users.primaryLandmarkId,
  isEduVerified: users.isEduVerified,
  role: users.role,
  trustScore: users.trustScore,
  mannerTempCelsius: users.mannerTempCelsius,
  completedPassesCount: users.completedPassesCount,
  noShowFlags: users.noShowFlags,
  camcoinBalance: users.camcoinBalance,
  camcoinStaked: users.camcoinStaked,
  bankBin: users.bankBin,
  bankAccountHolderName: users.bankAccountHolderName,
  sessionVersion: users.sessionVersion,
  emailVerifiedAt: users.emailVerifiedAt,
  consentVersion: users.consentVersion,
  privacyAcceptedAt: users.privacyAcceptedAt,
  termsAcceptedAt: users.termsAcceptedAt,
  isBanned: users.isBanned,
  deletedAt: users.deletedAt,
  createdAt: users.createdAt,
  updatedAt: users.updatedAt,
  hasPhoneOnFile: sql<boolean>`(${users.phoneEncrypted} IS NOT NULL AND btrim(${users.phoneEncrypted}) <> '')`,
  hasPayoutBankOnFile: sql<boolean>`(${users.bankAccountEncrypted} IS NOT NULL AND btrim(${users.bankAccountEncrypted}) <> '')`,
} as const;
