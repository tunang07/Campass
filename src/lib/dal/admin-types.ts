import type { ListingImageItem } from '@/db/schema';
import type { AgeTier } from '@/lib/age-guard';
import type { HanoiDistrict } from '@/lib/constants/hanoi';

/**
 * DTO của khu Back-Office: KHÔNG bao giờ chứa `phoneEncrypted`, `handoverPinEncrypted`,
 * `otpHash` hay bất kỳ token nhạy cảm nào. Chỉ chứa kiểu dữ liệu thuần (an toàn import ở Client Component).
 */

export type AdminStaffRole = 'ADMIN' | 'MODERATOR';
export type AdminUserRole = 'USER' | 'MODERATOR' | 'ADMIN';

export const ADMIN_LISTING_STATUS_FILTERS = [
  'ALL',
  'ACTIVE',
  'PENDING_REVIEW',
  'RESERVED',
  'PASSED',
  'HIDDEN_REPORTED',
  'REMOVED',
] as const;
export type AdminListingStatusFilter = (typeof ADMIN_LISTING_STATUS_FILTERS)[number];

export interface AdminShellSummary {
  staff: {
    id: string;
    username: string;
    fullName: string;
    role: AdminStaffRole;
  };
  openReportsCount: number;
  flaggedListingsCount: number;
  /** Số tin riêng biệt đang chờ xử lý (cờ tự động ∪ có báo cáo mở) — dùng cho badge sidebar */
  pendingModerationCount: number;
  dbEngine: 'SUPABASE_POSTGRES' | 'LOCAL_PGLITE';
  emailMode: string;
}

export interface AdminUrgentReport {
  id: string;
  listingId: string;
  listingTitle: string;
  listingStatus: string;
  reason: string;
  reporterUsername: string;
  createdAtIso: string;
}

export interface AdminNoShowAppointment {
  id: string;
  appointmentCode: string;
  listingTitle: string;
  listingSlug: string;
  landmarkShortName: string;
  buyerUsername: string;
  sellerUsername: string;
  meetupScheduledAtIso: string;
  noShowReportedByUsername: string | null;
}

export interface DistrictAnalyticsRow {
  district: HanoiDistrict;
  total_listings: number;
  active_listings: number;
  reserved_listings: number;
  passed_listings: number;
  giveaway_listings: number;
  pass_rate_percent: string | number;
  avg_reference_price_vnd: number;
}

export interface LandmarkAnalyticsRow {
  landmark_id: number;
  landmark_slug: string;
  landmark_short_name: string;
  district: HanoiDistrict;
  landmark_type: string;
  total_listings: number;
  passed_listings: number;
  total_appointments: number;
}

export interface AdminOverviewData {
  kpis: {
    activeListingsCount: number;
    openReportsCount: number;
    flaggedListingsCount: number;
    completedAppointmentsCount: number;
    noShowAppointmentsCount: number;
    eduVerifiedUsersCount: number;
    totalUsersCount: number;
  };
  urgentReports: AdminUrgentReport[];
  noShowAppointments: AdminNoShowAppointment[];
  districtAnalytics: DistrictAnalyticsRow[];
  landmarkAnalytics: LandmarkAnalyticsRow[];
}

export interface AdminSystemHealth {
  dbEngine: 'SUPABASE_POSTGRES' | 'LOCAL_PGLITE';
  emailMode: string;
  senderEmail: string;
  supportEmail: string;
  resendFailoverConfigured: boolean;
  wishlistEmailsEnabled: boolean;
  quota: {
    usedToday: number;
    brevoFreeLimit: number;
    remainingForOtp: number;
  };
  recentLogs: Array<{
    timestamp: string;
    tag: string;
    recipientDomain: string;
    status: string;
    attempts: number;
    durationMs: number;
  }>;
}

export interface AdminReportEntry {
  id: string;
  reason: string;
  detail: string;
  reporterUsername: string;
  createdAtIso: string;
}

export interface AdminSellerProfile {
  id: string;
  username: string;
  fullName: string;
  role: AdminUserRole;
  trustScore: number;
  noShowFlags: number;
  isBanned: boolean;
  isEduVerified: boolean;
  openReportsCount: number;
  removedListingsCount: number;
}

export interface AdminModerationEntry {
  listingId: string;
  slug: string;
  title: string;
  description: string;
  images: ListingImageItem[];
  status: string;
  priceVnd: number;
  isGiveaway: boolean;
  hanoiDistrict: HanoiDistrict;
  createdAtIso: string;
  seller: AdminSellerProfile;
  reports: AdminReportEntry[];
}

export interface AdminPage<T> {
  items: T[];
  page: number;
  pageSize: number;
  totalCount: number;
  totalPages: number;
}

export interface AdminListingRow {
  id: string;
  slug: string;
  title: string;
  status: string;
  priceVnd: number;
  isGiveaway: boolean;
  hanoiDistrict: HanoiDistrict;
  createdAtIso: string;
  sellerId: string;
  sellerUsername: string;
  openReportsCount: number;
}

export interface AdminBundleRow {
  id: string;
  slug: string;
  title: string;
  status: 'ACTIVE' | 'CLOSED';
  hanoiDistrict: HanoiDistrict;
  moveOutDeadlineIso: string;
  createdAtIso: string;
  sellerId: string;
  sellerUsername: string;
  totalItemsCount: number;
  remainingActiveCount: number;
}

export interface AdminUserRow {
  id: string;
  username: string;
  email: string;
  fullName: string;
  role: AdminUserRole;
  isEduVerified: boolean;
  isBanned: boolean;
  trustScore: number;
  noShowFlags: number;
  completedPassesCount: number;
  camcoinBalance: number;
  camcoinStaked: number;
  /** Tính động theo ngày hiện tại (Asia/Ho_Chi_Minh) — KHÔNG xuất ngày sinh ra DTO */
  ageTier: AgeTier;
  createdAtIso: string;
}

export interface AdminLedgerEntryRow {
  id: string;
  username: string;
  actionType: string;
  deltaAvailable: number;
  deltaStaked: number;
  balanceAfter: number;
  note: string;
  createdAtIso: string;
}

export interface AdminSafeSpotRow {
  id: number;
  slug: string;
  name: string;
  shortName: string;
  district: HanoiDistrict;
  landmarkType: string;
  isMinorSafeSpot: boolean;
  safeSpotHint: string;
}

export interface AdminListQueryParams {
  q?: string;
  page?: number;
  pageSize?: number;
}

export interface AdminListingsQueryParams extends AdminListQueryParams {
  status?: AdminListingStatusFilter;
  district?: HanoiDistrict | 'ALL';
}

export interface AdminBundlesQueryParams extends AdminListQueryParams {
  status?: 'ALL' | 'ACTIVE' | 'CLOSED';
}

export interface AdminUsersQueryParams extends AdminListQueryParams {
  edu?: 'all' | 'verified' | 'unverified';
  banned?: 'all' | 'banned' | 'active';
  role?: 'all' | AdminUserRole;
}

export interface AdminSafeSpotsQueryParams {
  q?: string;
  district?: HanoiDistrict | 'ALL';
}
