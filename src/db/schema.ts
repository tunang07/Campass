import { sql } from 'drizzle-orm';
import {
  type AnyPgColumn,
  bigserial,
  boolean,
  char,
  check,
  date,
  doublePrecision,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  primaryKey,
  serial,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import { HANOI_DISTRICTS } from '@/lib/constants/hanoi';

export const hanoiDistrictEnum = pgEnum('hanoi_district', HANOI_DISTRICTS);

export const userRoleEnum = pgEnum('user_role', ['USER', 'MODERATOR', 'ADMIN']);

export const personaEnum = pgEnum('user_persona', [
  'HIGH_SCHOOL_STUDENT',
  'UNIVERSITY_STUDENT',
  'YOUNG_WORKER',
]);

export const landmarkTypeEnum = pgEnum('landmark_type', [
  'HIGH_SCHOOL',
  'UNIVERSITY',
  'METRO_STATION',
  'OFFICE_HUB',
  'SAFE_PUBLIC_SPOT',
]);

export const metroLineEnum = pgEnum('metro_line', [
  'LINE_2A_CAT_LINH_HA_DONG',
  'LINE_3_NHON_CAU_GIAY',
]);

export const listingConditionEnum = pgEnum('listing_condition', [
  'LIKE_NEW',
  'GOOD',
  'FAIR',
  'WELL_USED',
]);

export const listingStatusEnum = pgEnum('listing_status', [
  'ACTIVE',
  'PENDING_REVIEW',
  'RESERVED',
  'PASSED',
  'PAUSED_EXPIRED',
  'HIDDEN_REPORTED',
  'REMOVED',
]);

export const messageTypeEnum = pgEnum('message_type', [
  'TEXT',
  'IMAGE',
  'PRICE_OFFER',
  'MEETUP_PROPOSAL',
  'SYSTEM',
]);

export const appointmentStatusEnum = pgEnum('appointment_status', [
  'PENDING_ACCEPT',
  'CONFIRMED_RESERVED',
  'EXPIRED_NO_RESPONSE',
  'CANCELLED_EARLY',
  'COMPLETED_PASSED',
  'MET_NO_DEAL',
  'EXPIRED_UNCONFIRMED',
  'NO_SHOW_FLAGGED',
]);

export const reportReasonEnum = pgEnum('report_reason', [
  'PROHIBITED_ITEM',
  'SCAM_SUSPECTED',
  'SPAM_DUPLICATE',
  'INAPPROPRIATE_CONTENT',
  'OFF_PLATFORM_DEPOSIT_SCAM',
]);

export const reportStatusEnum = pgEnum('report_status', [
  'OPEN',
  'RESOLVED_REMOVED',
  'DISMISSED',
]);

export type AcademicTerm = 'KY_1' | 'KY_2' | 'KY_HE' | 'ON_THI';

export interface AcademicMeta {
  courseCode?: string;
  universityShortName?: string;
  universityCode?: string;
  academicTerm?: AcademicTerm;
  examTag?: 'THPTQG' | 'HSA' | 'TSA' | 'IELTS' | 'TOEIC' | 'OTHER';
}

export interface ListingImageItem {
  url: string;
  fileId: string;
  width: number;
  height: number;
  assetId?: string;
  storageKey?: string;
}

export interface PhoneRevealAuditEntry {
  actorUserId: string;
  viewerRole: 'BUYER' | 'SELLER';
  revealedAtIso: string;
  clientIpHash: string;
}

// 2. hanoi_landmarks
export const hanoiLandmarks = pgTable(
  'hanoi_landmarks',
  {
    id: serial('id').primaryKey(),
    slug: text('slug').notNull().unique(),
    name: text('name').notNull(),
    shortName: text('short_name').notNull(),
    district: hanoiDistrictEnum('district').notNull(),
    landmarkType: landmarkTypeEnum('landmark_type').notNull(),
    metroLine: metroLineEnum('metro_line'),
    isMinorSafeSpot: boolean('is_minor_safe_spot').notNull().default(true),
    safeSpotHint: text('safe_spot_hint').notNull(),
    lat: doublePrecision('lat').notNull(),
    lng: doublePrecision('lng').notNull(),
  },
  (table) => [index('idx_landmarks_lat_lng').on(table.lat, table.lng)]
);

// 1. users (NO static is_minor_16_17 column — dynamic age guard per Law #4)
export const users = pgTable(
  'users',
  {
    id: uuid('id').primaryKey(),
    username: varchar('username', { length: 32 }).notNull().unique(),
    email: text('email').notNull().unique(),
    eduEmail: text('edu_email').unique(),
    fullName: text('full_name').notNull(),
    dateOfBirth: date('date_of_birth').notNull(),
    avatarUrl: text('avatar_url'),
    avatarFileId: text('avatar_file_id'),
    phoneEncrypted: text('phone_encrypted'),
    bankBin: varchar('bank_bin', { length: 6 }),
    bankAccountEncrypted: text('bank_account_encrypted'),
    bankAccountHolderName: varchar('bank_account_holder_name', { length: 80 }),
    role: userRoleEnum('role').notNull().default('USER'),
    persona: personaEnum('persona').notNull().default('UNIVERSITY_STUDENT'),
    isEduVerified: boolean('is_edu_verified').notNull().default(false),
    hanoiDistrict: hanoiDistrictEnum('hanoi_district').notNull(),
    primaryLandmarkId: integer('primary_landmark_id').references(() => hanoiLandmarks.id),
    trustScore: integer('trust_score').notNull().default(100),
    mannerTempCelsius: numeric('manner_temp_celsius', { precision: 4, scale: 1 })
      .notNull()
      .default('36.5'),
    noShowFlags: integer('no_show_flags').notNull().default(0),
    completedPassesCount: integer('completed_passes_count').notNull().default(0),
    camcoinBalance: integer('camcoin_balance').notNull().default(100),
    camcoinStaked: integer('camcoin_staked').notNull().default(0),
    sessionVersion: integer('session_version').notNull().default(1),
    emailVerifiedAt: timestamp('email_verified_at', { withTimezone: true }),
    consentVersion: varchar('consent_version', { length: 24 })
      .notNull()
      .default('2026.1'),
    privacyAcceptedAt: timestamp('privacy_accepted_at', { withTimezone: true }),
    termsAcceptedAt: timestamp('terms_accepted_at', { withTimezone: true }),
    isBanned: boolean('is_banned').notNull().default(false),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check('users_camcoin_balance_check', sql`${table.camcoinBalance} >= 0`),
    check('users_camcoin_staked_check', sql`${table.camcoinStaked} >= 0`),
    check(
      'chk_users_manner_temp_range',
      sql`${table.mannerTempCelsius} >= 0.0 AND ${table.mannerTempCelsius} <= 99.0`
    ),
    check(
      'chk_users_bank_bin_format',
      sql`${table.bankBin} IS NULL OR ${table.bankBin} ~ '^[0-9]{6}$'`
    ),
  ]
);

// 3. categories
export const categories = pgTable('categories', {
  id: serial('id').primaryKey(),
  slug: text('slug').notNull().unique(),
  name: text('name').notNull(),
  iconName: text('icon_name').notNull(),
  isAcademic: boolean('is_academic').notNull().default(false),
  requiresAdult18Plus: boolean('requires_adult_18_plus').notNull().default(false),
  sortOrder: integer('sort_order').notNull().default(0),
});

export type ListingLane = 'COMMUNITY_PASS' | 'NEW_DORM_ESSENTIALS';

// 4. listings
export const listings = pgTable(
  'listings',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    sellerId: uuid('seller_id')
      .notNull()
      .references(() => users.id),
    categoryId: integer('category_id')
      .notNull()
      .references(() => categories.id),
    bundleId: uuid('bundle_id').references(
      (): AnyPgColumn => listingBundles.id,
      { onDelete: 'set null' }
    ),
    title: varchar('title', { length: 120 }).notNull(),
    searchText: text('search_text').notNull(),
    slug: text('slug').notNull().unique(),
    description: text('description').notNull(),
    priceVnd: integer('price_vnd').notNull().default(0),
    originalPriceVnd: integer('original_price_vnd'),
    autoAcceptFloorPriceVnd: integer('auto_accept_floor_price_vnd'),
    isGiveaway: boolean('is_giveaway').notNull().default(false),
    flashDropStartsAt: timestamp('flash_drop_starts_at', { withTimezone: true }),
    isNegotiable: boolean('is_negotiable').notNull().default(true),
    listingLane: varchar('listing_lane', { length: 32 })
      .$type<ListingLane>()
      .notNull()
      .default('COMMUNITY_PASS'),
    passGeneration: integer('pass_generation').notNull().default(1),
    sourcePassedAppointmentId: uuid('source_passed_appointment_id').references(
      (): AnyPgColumn => meetupAppointments.id,
      { onDelete: 'set null' }
    ),
    condition: listingConditionEnum('condition').notNull().default('GOOD'),
    academicMeta: jsonb('academic_meta').$type<AcademicMeta | null>(),
    universityCode: varchar('university_code', { length: 24 }),
    courseCode: varchar('course_code', { length: 32 }),
    academicTerm: varchar('academic_term', { length: 24 }).$type<AcademicTerm | null>(),
    hanoiDistrict: hanoiDistrictEnum('hanoi_district').notNull(),
    landmarkId: integer('landmark_id')
      .notNull()
      .references(() => hanoiLandmarks.id),
    preferredMetroStationId: integer('preferred_metro_station_id').references(
      () => hanoiLandmarks.id
    ),
    meetupNote: varchar('meetup_note', { length: 240 }),
    images: jsonb('images').$type<ListingImageItem[]>().notNull().default([]),
    status: listingStatusEnum('status').notNull().default('ACTIVE'),
    viewsCount: integer('views_count').notNull().default(0),
    favoritesCount: integer('favorites_count').notNull().default(0),
    boostedUntil: timestamp('boosted_until', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [
    check('chk_listings_price_non_negative', sql`${table.priceVnd} >= 0`),
    check(
      'chk_listings_auto_accept_floor_positive',
      sql`${table.autoAcceptFloorPriceVnd} IS NULL OR ${table.autoAcceptFloorPriceVnd} > 0`
    ),
    check(
      'chk_listings_academic_term',
      sql`${table.academicTerm} IS NULL OR ${table.academicTerm} IN ('KY_1', 'KY_2', 'KY_HE', 'ON_THI')`
    ),
    check(
      'chk_listings_lane_valid',
      sql`${table.listingLane} IN ('COMMUNITY_PASS', 'NEW_DORM_ESSENTIALS')`
    ),
    check(
      'chk_listings_pass_generation_min',
      sql`${table.passGeneration} >= 1`
    ),
    index('idx_listings_lane_status_created')
      .on(table.listingLane, table.status, table.createdAt.desc())
      .where(sql`${table.deletedAt} IS NULL`),
    index('idx_listings_search_trgm').using(
      'gin',
      sql`${table.searchText} gin_trgm_ops`
    ),
    index('idx_listings_feed').on(
      table.status,
      table.hanoiDistrict,
      table.boostedUntil.desc(),
      table.createdAt.desc()
    ),
    index('idx_listings_bundle_id')
      .on(table.bundleId)
      .where(sql`${table.bundleId} IS NOT NULL`),
    index('idx_listings_landmark_id')
      .on(table.landmarkId)
      .where(sql`${table.landmarkId} IS NOT NULL`),
    index('idx_listings_seller_status_created')
      .on(table.sellerId, table.status, table.createdAt.desc())
      .where(sql`${table.deletedAt} IS NULL`),
    index('idx_listings_seller_status_created_all').on(
      table.sellerId,
      table.status,
      table.createdAt.desc()
    ),
    index('idx_listings_category_status').on(table.categoryId, table.status),
    index('idx_listings_status_district_created_id')
      .on(
        table.status,
        table.hanoiDistrict,
        table.createdAt.desc(),
        table.id.desc()
      )
      .where(sql`${table.deletedAt} IS NULL`),
    index('idx_listings_status_price_created_id')
      .on(
        table.status,
        table.priceVnd.asc(),
        table.createdAt.desc(),
        table.id.desc()
      )
      .where(sql`${table.deletedAt} IS NULL`),
    index('idx_listings_course_active')
      .on(
        table.universityCode,
        table.courseCode,
        table.status,
        table.createdAt.desc()
      )
      .where(sql`${table.deletedAt} IS NULL AND ${table.courseCode} IS NOT NULL`),
    index('idx_listings_seller_course')
      .on(table.sellerId, table.universityCode, table.status)
      .where(sql`${table.deletedAt} IS NULL AND ${table.courseCode} IS NOT NULL`),
    index('idx_listings_giveaway_flash_drop')
      .on(table.flashDropStartsAt.asc())
      .where(
        sql`${table.status} = 'ACTIVE' AND ${table.isGiveaway} = true AND ${table.deletedAt} IS NULL`
      ),
  ]
);

// 5. conversations
export const conversations = pgTable(
  'conversations',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    listingId: uuid('listing_id')
      .notNull()
      .references(() => listings.id),
    buyerId: uuid('buyer_id')
      .notNull()
      .references(() => users.id),
    sellerId: uuid('seller_id')
      .notNull()
      .references(() => users.id),
    lastMessageAt: timestamp('last_message_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    unreadCountBuyer: integer('unread_count_buyer').notNull().default(0),
    unreadCountSeller: integer('unread_count_seller').notNull().default(0),
    lastMessagePreview: varchar('last_message_preview', { length: 140 }),
    lastMessageSenderId: uuid('last_message_sender_id').references(() => users.id),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check(
      'chk_conversations_unread_buyer_non_negative',
      sql`${table.unreadCountBuyer} >= 0`
    ),
    check(
      'chk_conversations_unread_seller_non_negative',
      sql`${table.unreadCountSeller} >= 0`
    ),
    uniqueIndex('uniq_conversations_listing_buyer').on(table.listingId, table.buyerId),
    index('idx_conversations_buyer_last_message').on(
      table.buyerId,
      table.lastMessageAt.desc()
    ),
    index('idx_conversations_seller_last_message').on(
      table.sellerId,
      table.lastMessageAt.desc()
    ),
    index('idx_conversations_buyer_unread')
      .on(table.buyerId)
      .where(sql`${table.unreadCountBuyer} > 0`),
    index('idx_conversations_seller_unread')
      .on(table.sellerId)
      .where(sql`${table.unreadCountSeller} > 0`),
  ]
);

// 6. messages
export const messages = pgTable(
  'messages',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    conversationId: uuid('conversation_id')
      .notNull()
      .references(() => conversations.id, { onDelete: 'cascade' }),
    senderId: uuid('sender_id')
      .notNull()
      .references(() => users.id),
    messageType: messageTypeEnum('message_type').notNull().default('TEXT'),
    content: text('content').notNull(),
    metadata: jsonb('metadata').$type<Record<string, unknown> | null>(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_messages_conversation_created').on(
      table.conversationId,
      table.createdAt.desc()
    ),
    index('idx_messages_conversation_created_id').on(
      table.conversationId,
      table.createdAt.desc(),
      table.id.desc()
    ),
  ]
);

export interface SpotCheckInProofMeta {
  method: 'ONE_TAP' | 'PHOTO_ASSET' | 'LANDMARK_GEOFENCE';
  proofAssetId?: string;
  verifiedWithinRadius?: boolean;
  distanceBucketMeters?: number;
  checkedInAtIso: string;
}

export type NoShowDisputeStatus = 'NONE' | 'APPEALED' | 'UPHELD' | 'OVERTURNED';

// 7. meetup_appointments
export const meetupAppointments = pgTable(
  'meetup_appointments',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    appointmentCode: varchar('appointment_code', { length: 16 }).notNull().unique(),
    listingId: uuid('listing_id')
      .notNull()
      .references(() => listings.id),
    buyerId: uuid('buyer_id')
      .notNull()
      .references(() => users.id),
    sellerId: uuid('seller_id')
      .notNull()
      .references(() => users.id),
    agreedReferencePriceVnd: integer('agreed_reference_price_vnd')
      .notNull()
      .default(0),
    status: appointmentStatusEnum('status').notNull().default('PENDING_ACCEPT'),
    meetupLandmarkId: integer('meetup_landmark_id')
      .notNull()
      .references(() => hanoiLandmarks.id),
    meetupLocationNote: text('meetup_location_note'),
    meetupScheduledAt: timestamp('meetup_scheduled_at', {
      withTimezone: true,
    }).notNull(),
    completedAt: timestamp('completed_at', { withTimezone: true }),
    noShowReportedBy: uuid('no_show_reported_by').references(() => users.id),
    idempotencyKey: text('idempotency_key').notNull().unique(),
    stakedCamcoinEach: integer('staked_camcoin_each').notNull().default(0),
    buyerStakeConsent: boolean('buyer_stake_consent').notNull().default(false),
    listingTitleSnapshot: text('listing_title_snapshot'),
    listingPriceVndSnapshot: integer('listing_price_vnd_snapshot'),
    listingCoverUrlSnapshot: text('listing_cover_url_snapshot'),
    landmarkNameSnapshot: text('landmark_name_snapshot'),
    landmarkSafeSpotHintSnapshot: text('landmark_safe_spot_hint_snapshot'),
    handoverPinEncrypted: text('handover_pin_encrypted'),
    pinFailedAttempts: integer('pin_failed_attempts').notNull().default(0),
    buyerConfirmedPassedAt: timestamp('buyer_confirmed_passed_at', {
      withTimezone: true,
    }),
    sellerConfirmedPassedAt: timestamp('seller_confirmed_passed_at', {
      withTimezone: true,
    }),
    phoneRevealCount: integer('phone_reveal_count').notNull().default(0),
    phoneLastRevealedAt: timestamp('phone_last_revealed_at', {
      withTimezone: true,
    }),
    phoneLastRevealedBy: uuid('phone_last_revealed_by').references(() => users.id),
    phoneRevealAuditLog: jsonb('phone_reveal_audit_log')
      .$type<PhoneRevealAuditEntry[]>()
      .notNull()
      .default([]),
    rescheduleCount: integer('reschedule_count').notNull().default(0),
    proposedRescheduleAt: timestamp('proposed_reschedule_at', {
      withTimezone: true,
    }),
    rescheduleProposedBy: uuid('reschedule_proposed_by').references(
      () => users.id
    ),
    buyerCheckedInAt: timestamp('buyer_checked_in_at', {
      withTimezone: true,
    }),
    sellerCheckedInAt: timestamp('seller_checked_in_at', {
      withTimezone: true,
    }),
    checkInProofBuyerMeta: jsonb('check_in_proof_buyer_meta').$type<
      SpotCheckInProofMeta | null
    >(),
    checkInProofSellerMeta: jsonb('check_in_proof_seller_meta').$type<
      SpotCheckInProofMeta | null
    >(),
    noShowDisputeStatus: varchar('no_show_dispute_status', { length: 24 })
      .$type<NoShowDisputeStatus>()
      .notNull()
      .default('NONE'),
    noShowDisputeNote: text('no_show_dispute_note'),
    noShowDisputedAt: timestamp('no_show_disputed_at', {
      withTimezone: true,
    }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check('chk_appointment_distinct_parties', sql`${table.buyerId} <> ${table.sellerId}`),
    check(
      'meetup_appointments_staked_camcoin_each_check',
      sql`${table.stakedCamcoinEach} >= 0`
    ),
    check(
      'meetup_appointments_pin_failed_attempts_check',
      sql`${table.pinFailedAttempts} >= 0`
    ),
    check(
      'meetup_appointments_phone_reveal_count_check',
      sql`${table.phoneRevealCount} >= 0`
    ),
    check(
      'chk_meetup_reschedule_count_bounds',
      sql`${table.rescheduleCount} >= 0 AND ${table.rescheduleCount} <= 1`
    ),
    check(
      'chk_meetup_no_show_dispute_status',
      sql`${table.noShowDisputeStatus} IN ('NONE', 'APPEALED', 'UPHELD', 'OVERTURNED')`
    ),
    uniqueIndex('uniq_active_reserved_listing')
      .on(table.listingId)
      .where(sql`${table.status} = 'CONFIRMED_RESERVED'`),
    index('idx_appointments_buyer_created').on(
      table.buyerId,
      table.createdAt.desc()
    ),
    index('idx_appointments_seller_created').on(
      table.sellerId,
      table.createdAt.desc()
    ),
    index('idx_appointments_confirmed_scheduled')
      .on(table.meetupScheduledAt.asc())
      .where(sql`${table.status} = 'CONFIRMED_RESERVED'`),
    index('idx_appointments_listing_status').on(table.listingId, table.status),
  ]
);

// 8. reports
export const reports = pgTable(
  'reports',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    listingId: uuid('listing_id')
      .notNull()
      .references(() => listings.id),
    reporterId: uuid('reporter_id')
      .notNull()
      .references(() => users.id),
    reason: reportReasonEnum('reason').notNull(),
    detail: text('detail').notNull(),
    status: reportStatusEnum('status').notNull().default('OPEN'),
    resolvedBy: uuid('resolved_by').references(() => users.id),
    resolvedAt: timestamp('resolved_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('uniq_reports_listing_reporter').on(
      table.listingId,
      table.reporterId
    ),
    index('idx_reports_status_created').on(table.status, table.createdAt.desc()),
  ]
);

// 9. edu_otps
export const eduOtps = pgTable(
  'edu_otps',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    eduEmail: text('edu_email').notNull(),
    otpHash: text('otp_hash').notNull(),
    attempts: integer('attempts').notNull().default(0),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    verifiedAt: timestamp('verified_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_edu_otps_user_created').on(table.userId, table.createdAt.desc()),
    index('idx_edu_otps_expires_at').on(table.expiresAt),
  ]
);

// 10. rate_limits
export const rateLimits = pgTable(
  'rate_limits',
  {
    key: text('key').primaryKey(),
    count: integer('count').notNull().default(1),
    resetAt: timestamp('reset_at', { withTimezone: true }).notNull(),
  },
  (table) => [index('idx_rate_limits_reset_at').on(table.resetAt)]
);

// ==================== PHASE 7: 4 BẢNG MỞ RỘNG BẢN ĐỊA HÓA HÀ NỘI ====================

export const bundleStatusEnum = pgEnum('bundle_status', ['ACTIVE', 'CLOSED']);

// 11. listing_bundles (Combo Chuyển Trọ / Ra Trường 1-Click)
export const listingBundles = pgTable(
  'listing_bundles',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    sellerId: uuid('seller_id')
      .notNull()
      .references(() => users.id),
    title: varchar('title', { length: 120 }).notNull(),
    slug: text('slug').notNull().unique(),
    description: text('description').notNull(),
    hanoiDistrict: hanoiDistrictEnum('hanoi_district').notNull(),
    landmarkId: integer('landmark_id')
      .notNull()
      .references(() => hanoiLandmarks.id),
    moveOutDeadline: timestamp('move_out_deadline', {
      withTimezone: true,
    }).notNull(),
    bundleDiscountNote: varchar('bundle_discount_note', { length: 140 }),
    status: bundleStatusEnum('status').notNull().default('ACTIVE'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_listing_bundles_status_created').on(
      table.status,
      table.createdAt.desc()
    ),
    index('idx_listing_bundles_seller_created').on(
      table.sellerId,
      table.createdAt.desc()
    ),
    index('idx_listing_bundles_active_deadline')
      .on(table.moveOutDeadline)
      .where(
        sql`${table.status} = 'ACTIVE' AND ${table.moveOutDeadline} IS NOT NULL`
      ),
  ]
);

// 12. reviews (Đánh giá 2 chiều sau hẹn gặp thực tế)
export const reviews = pgTable(
  'reviews',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    appointmentId: uuid('appointment_id')
      .notNull()
      .references(() => meetupAppointments.id, { onDelete: 'cascade' }),
    reviewerId: uuid('reviewer_id')
      .notNull()
      .references(() => users.id),
    revieweeId: uuid('reviewee_id')
      .notNull()
      .references(() => users.id),
    rating: integer('rating').notNull(),
    isOnTime: boolean('is_on_time').notNull().default(true),
    comment: text('comment').notNull(),
    publishedAt: timestamp('published_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check('chk_reviews_rating_range', sql`${table.rating} BETWEEN 1 AND 5`),
    check('chk_reviews_distinct_users', sql`${table.reviewerId} <> ${table.revieweeId}`),
    uniqueIndex('uniq_reviews_appointment_reviewer').on(
      table.appointmentId,
      table.reviewerId
    ),
    index('idx_reviews_reviewee').on(table.revieweeId, table.createdAt.desc()),
    index('idx_reviews_reviewee_published')
      .on(table.revieweeId, table.publishedAt.desc())
      .where(sql`${table.publishedAt} IS NOT NULL`),
  ]
);

// 13. favorites
export const favorites = pgTable(
  'favorites',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    listingId: uuid('listing_id')
      .notNull()
      .references(() => listings.id, { onDelete: 'cascade' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.listingId] }),
    index('idx_favorites_listing_id').on(table.listingId),
  ]
);

// 14. listing_wishlists
export const listingWishlists = pgTable(
  'listing_wishlists',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    keyword: text('keyword').notNull(),
    courseCode: text('course_code'),
    district: hanoiDistrictEnum('district'),
    maxPriceVnd: integer('max_price_vnd'),
    isActive: boolean('is_active').notNull().default(true),
    lastNotifiedAt: timestamp('last_notified_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_wishlists_active').on(table.isActive, table.district),
    index('idx_listing_wishlists_user_created').on(
      table.userId,
      table.createdAt.desc()
    ),
  ]
);

// ==================== PHASE 8: BẢNG 15 — SỔ CÁI CAMCOIN BẤT BIẾN ====================

export const camcoinActionTypeEnum = pgEnum('camcoin_action_type', [
  'WELCOME_GRANT',
  'EDU_VERIFIED_BONUS',
  'GIVEAWAY_COMPLETED_BONUS',
  'APPOINTMENT_COMPLETED_BONUS',
  'STAKE_LOCK',
  'STAKE_REFUND',
  'BOOST_LISTING_DEBIT',
  'LATE_CANCEL_SLASH_FORFEIT',
  'LATE_CANCEL_SLASH_COMPENSATION',
]);

// 15. camcoin_ledger_entries (Append-Only — Khóa bằng Trigger prevent_camcoin_ledger_mutation)
export const camcoinLedgerEntries = pgTable(
  'camcoin_ledger_entries',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    counterpartyUserId: uuid('counterparty_user_id').references(() => users.id),
    appointmentId: uuid('appointment_id').references(() => meetupAppointments.id),
    listingId: uuid('listing_id').references(() => listings.id),
    actionType: camcoinActionTypeEnum('action_type').notNull(),
    deltaAvailable: integer('delta_available').notNull(),
    deltaStaked: integer('delta_staked').notNull().default(0),
    balanceAfter: integer('balance_after').notNull(),
    idempotencyKey: text('idempotency_key').notNull().unique(),
    note: text('note').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    check('chk_camcoin_balance_after_non_negative', sql`${table.balanceAfter} >= 0`),
    index('idx_camcoin_ledger_user_created').on(
      table.userId,
      table.createdAt.desc()
    ),
    index('idx_camcoin_ledger_sybil_pair')
      .on(table.userId, table.counterpartyUserId, table.createdAt.desc())
      .where(sql`${table.counterpartyUserId} IS NOT NULL`),
    index('idx_camcoin_ledger_created_desc').on(table.createdAt.desc()),
  ]
);

// 16. edu_verification_tombstones (Chống tái sử dụng email .edu.vn cày điểm sau khi xóa tài khoản theo Luật BVDLCN 2025)
export const eduVerificationTombstones = pgTable(
  'edu_verification_tombstones',
  {
    emailHmacSha256: varchar('email_hmac_sha256', { length: 64 }).primaryKey(),
    erasedAt: timestamp('erased_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  }
);

// ==================== PHASE 1A: AUDIT LOGS, MEDIA ASSETS, OUTBOX & NOTIFICATION CHANNELS ====================

// 17. admin_audit_logs (Append-Only — Khóa bằng Trigger trg_admin_audit_logs_immutable ERRCODE 42501)
export const adminAuditLogs = pgTable(
  'admin_audit_logs',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    actorId: uuid('actor_id')
      .notNull()
      .references(() => users.id),
    action: varchar('action', { length: 80 }).notNull(),
    targetType: varchar('target_type', { length: 40 }).notNull(),
    targetId: varchar('target_id', { length: 128 }).notNull(),
    reason: text('reason'),
    diffJsonb: jsonb('diff_jsonb').$type<Record<string, unknown> | null>(),
    ipHash: char('ip_hash', { length: 64 }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index('idx_admin_audit_logs_created').on(table.createdAt.desc()),
    index('idx_admin_audit_logs_target_created').on(
      table.targetType,
      table.targetId,
      table.createdAt.desc()
    ),
  ]
);

export type MediaAssetStatus =
  | 'STAGED'
  | 'ATTACHED'
  | 'PENDING_DELETE'
  | 'DELETED';

// 18. media_assets (Đăng ký tài nguyên WebP đã tách EXIF — chuẩn bị bước 1B)
export const mediaAssets = pgTable(
  'media_assets',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    ownerId: uuid('owner_id')
      .notNull()
      .references(() => users.id),
    provider: varchar('provider', { length: 24 }).notNull(),
    storageKey: varchar('storage_key', { length: 255 }).notNull().unique(),
    publicUrl: text('public_url'),
    byteSize: integer('byte_size').notNull(),
    mimeType: varchar('mime_type', { length: 32 }).notNull(),
    width: integer('width'),
    height: integer('height'),
    exifStripped: boolean('exif_stripped').notNull(),
    status: varchar('status', { length: 24 })
      .$type<MediaAssetStatus>()
      .notNull()
      .default('STAGED'),
    attachedEntityType: varchar('attached_entity_type', { length: 32 }),
    attachedEntityId: uuid('attached_entity_id'),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [
    check(
      'chk_media_assets_byte_size',
      sql`${table.byteSize} > 0 AND ${table.byteSize} <= 524288`
    ),
    check('chk_media_assets_mime_type', sql`${table.mimeType} = 'image/webp'`),
    check('chk_media_assets_exif_stripped', sql`${table.exifStripped} = true`),
    check(
      'chk_media_assets_status',
      sql`${table.status} IN ('STAGED', 'ATTACHED', 'PENDING_DELETE', 'DELETED')`
    ),
    index('idx_media_assets_owner_status_created').on(
      table.ownerId,
      table.status,
      table.createdAt.desc()
    ),
    index('idx_media_assets_gc_queue')
      .on(table.createdAt.asc())
      .where(sql`${table.status} IN ('STAGED', 'PENDING_DELETE')`),
    index('idx_media_assets_chat_attached_created')
      .on(table.createdAt.asc())
      .where(
        sql`${table.status} = 'ATTACHED' AND ${table.attachedEntityType} = 'CHAT_MESSAGE'`
      ),
  ]
);

export type OutboxEventStatus =
  | 'PENDING'
  | 'PROCESSING'
  | 'PROCESSED'
  | 'DEAD_LETTER';

// 19. outbox_events (Transactional Outbox — chuẩn bị bước 1C & GĐ2)
export const outboxEvents = pgTable(
  'outbox_events',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    topic: varchar('topic', { length: 80 }).notNull(),
    aggregateId: varchar('aggregate_id', { length: 128 }).notNull(),
    idempotencyKey: varchar('idempotency_key', { length: 160 }).unique(),
    payload: jsonb('payload').$type<Record<string, unknown>>().notNull(),
    status: varchar('status', { length: 24 })
      .$type<OutboxEventStatus>()
      .notNull()
      .default('PENDING'),
    attempts: integer('attempts').notNull().default(0),
    maxAttempts: integer('max_attempts').notNull().default(5),
    lastError: text('last_error'),
    nextRetryAt: timestamp('next_retry_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    processedAt: timestamp('processed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    check(
      'chk_outbox_events_status',
      sql`${table.status} IN ('PENDING', 'PROCESSING', 'PROCESSED', 'DEAD_LETTER')`
    ),
    index('idx_outbox_events_pending_retry')
      .on(table.nextRetryAt.asc())
      .where(sql`${table.status} = 'PENDING'`),
  ]
);

export type NotificationChannelType = 'TELEGRAM' | 'WEB_PUSH' | 'EMAIL_PREFS';

// 20. notification_channels (Kênh nhận thông báo của người dùng — chuẩn bị bước 1C & GĐ2)
export const notificationChannels = pgTable(
  'notification_channels',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    channelType: varchar('channel_type', { length: 24 })
      .$type<NotificationChannelType>()
      .notNull(),
    destination: text('destination').notNull(),
    keysJsonb: jsonb('keys_jsonb').$type<Record<string, unknown> | null>(),
    isActive: boolean('is_active').notNull().default(true),
    lastNotifiedAt: timestamp('last_notified_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    check(
      'chk_notification_channels_type',
      sql`${table.channelType} IN ('TELEGRAM', 'WEB_PUSH', 'EMAIL_PREFS')`
    ),
    unique('uniq_notification_channels_user_type_dest').on(
      table.userId,
      table.channelType,
      table.destination
    ),
  ]
);

// ==================== PHASE E2: MANNER TEMP TRUST EVENTS & 1-TAP PRICE OFFERS ====================

// 21. user_trust_events (Nhật ký biến động nhiệt độ uy tín 36.5°C chống Sybil Ring)
export const userTrustEvents = pgTable(
  'user_trust_events',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    counterpartyId: uuid('counterparty_id').references(() => users.id),
    appointmentId: uuid('appointment_id').references(() => meetupAppointments.id),
    eventType: varchar('event_type', { length: 40 }).notNull(),
    deltaCelsius: numeric('delta_celsius', { precision: 4, scale: 1 }).notNull(),
    resultingTempCelsius: numeric('resulting_temp_celsius', {
      precision: 4,
      scale: 1,
    }).notNull(),
    reason: text('reason'),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index('idx_user_trust_events_user_created').on(
      table.userId,
      table.createdAt.desc()
    ),
    index('idx_user_trust_events_user_counterparty_created').on(
      table.userId,
      table.counterpartyId,
      table.createdAt.desc()
    ),
  ]
);

export type PriceOfferStatus =
  | 'PENDING'
  | 'AUTO_ACCEPTED'
  | 'ACCEPTED'
  | 'REJECTED'
  | 'EXPIRED';

// 22. price_offers (Trả giá văn minh 1 chạm -5% / -10% / -15%)
export const priceOffers = pgTable(
  'price_offers',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    listingId: uuid('listing_id')
      .notNull()
      .references(() => listings.id, { onDelete: 'cascade' }),
    buyerId: uuid('buyer_id')
      .notNull()
      .references(() => users.id),
    sellerId: uuid('seller_id')
      .notNull()
      .references(() => users.id),
    listPriceVnd: integer('list_price_vnd').notNull(),
    listingTitleSnapshot: text('listing_title_snapshot'),
    listingPriceVndSnapshot: integer('listing_price_vnd_snapshot'),
    discountPercent: integer('discount_percent').notNull(),
    offeredPriceVnd: integer('offered_price_vnd').notNull(),
    status: varchar('status', { length: 24 })
      .$type<PriceOfferStatus>()
      .notNull()
      .default('PENDING'),
    idempotencyKey: varchar('idempotency_key', { length: 160 }).unique(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    respondedAt: timestamp('responded_at', { withTimezone: true }),
  },
  (table) => [
    check(
      'chk_price_offers_discount_percent',
      sql`${table.discountPercent} IN (5, 10, 15)`
    ),
    check(
      'chk_price_offers_offered_price_positive',
      sql`${table.offeredPriceVnd} > 0`
    ),
    check(
      'chk_price_offers_status',
      sql`${table.status} IN ('PENDING', 'AUTO_ACCEPTED', 'ACCEPTED', 'REJECTED', 'EXPIRED')`
    ),
    index('idx_price_offers_listing_buyer_created').on(
      table.listingId,
      table.buyerId,
      table.createdAt.desc()
    ),
    index('idx_price_offers_seller_status_created').on(
      table.sellerId,
      table.status,
      table.createdAt.desc()
    ),
  ]
);

// ==================== PHASE E3: WANTED REQUESTS & BOOK SWAP ====================

export type WantedRequestStatus = 'OPEN' | 'FULFILLED' | 'EXPIRED' | 'CLOSED';
export type WantedPitchStatus = 'SENT' | 'ACCEPTED' | 'DECLINED';

// 23. wanted_requests (Reverse Marketplace — Cần Mua / Săn Đồ Gấp Quanh Đây)
export const wantedRequests = pgTable(
  'wanted_requests',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    buyerId: uuid('buyer_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    title: varchar('title', { length: 100 }).notNull(),
    normalizedQuery: text('normalized_query').notNull(),
    categorySlug: varchar('category_slug', { length: 64 }).references(
      () => categories.slug,
      { onUpdate: 'cascade', onDelete: 'restrict' }
    ),
    universityCode: varchar('university_code', { length: 24 }),
    courseCode: varchar('course_code', { length: 32 }),
    hanoiDistrict: varchar('hanoi_district', { length: 64 }).notNull(),
    landmarkId: integer('landmark_id').references(() => hanoiLandmarks.id),
    maxBudgetVnd: integer('max_budget_vnd').notNull(),
    note: varchar('note', { length: 280 }),
    status: varchar('status', { length: 24 })
      .$type<WantedRequestStatus>()
      .notNull()
      .default('OPEN'),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    check(
      'chk_wanted_requests_max_budget',
      sql`${table.maxBudgetVnd} >= 0 AND ${table.maxBudgetVnd} <= 50000000`
    ),
    check(
      'chk_wanted_requests_status',
      sql`${table.status} IN ('OPEN', 'FULFILLED', 'EXPIRED', 'CLOSED')`
    ),
    check(
      'chk_wanted_requests_hanoi_district',
      sql`${table.hanoiDistrict} IS NULL OR ${table.hanoiDistrict} IN ('CAU_GIAY', 'DONG_DA', 'HAI_BA_TRUNG', 'THANH_XUAN', 'NAM_TU_LIEM', 'BAC_TU_LIEM', 'BA_DINH', 'HOAN_KIEM', 'HOANG_MAI', 'TAY_HO', 'LONG_BIEN', 'HA_DONG', 'THACH_THAT', 'GIA_LAM', 'DONG_ANH', 'THANH_TRI', 'HOAI_DUC', 'SOC_SON', 'CHUONG_MY', 'SON_TAY')`
    ),
    index('idx_wanted_requests_open_district_created')
      .on(
        table.status,
        table.hanoiDistrict,
        table.createdAt.desc(),
        table.id.desc()
      )
      .where(sql`${table.status} = 'OPEN'`),
    index('idx_wanted_requests_buyer_status_created').on(
      table.buyerId,
      table.status,
      table.createdAt.desc()
    ),
    index('idx_wanted_requests_user_created').on(
      table.buyerId,
      table.createdAt.desc()
    ),
    index('idx_wanted_requests_query_trgm').using(
      'gin',
      sql`${table.normalizedQuery} gin_trgm_ops`
    ),
    index('idx_wanted_requests_open_course')
      .on(table.universityCode, table.courseCode)
      .where(
        sql`${table.status} = 'OPEN' AND ${table.courseCode} IS NOT NULL`
      ),
  ]
);

// 24. wanted_pitches (Chào món có sẵn của mình 1 chạm)
export const wantedPitches = pgTable(
  'wanted_pitches',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    wantedRequestId: uuid('wanted_request_id')
      .notNull()
      .references(() => wantedRequests.id, { onDelete: 'cascade' }),
    sellerId: uuid('seller_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    listingId: uuid('listing_id')
      .notNull()
      .references(() => listings.id, { onDelete: 'cascade' }),
    message: varchar('message', { length: 200 }),
    status: varchar('status', { length: 24 })
      .$type<WantedPitchStatus>()
      .notNull()
      .default('SENT'),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    check(
      'chk_wanted_pitches_status',
      sql`${table.status} IN ('SENT', 'ACCEPTED', 'DECLINED')`
    ),
    unique('uniq_wanted_pitches_request_listing').on(
      table.wantedRequestId,
      table.listingId
    ),
    index('idx_wanted_pitches_request_created').on(
      table.wantedRequestId,
      table.createdAt.desc()
    ),
    index('idx_wanted_pitches_seller_created').on(
      table.sellerId,
      table.createdAt.desc()
    ),
  ]
);

// ==================== PHASE E4: GIVEAWAY FLASH-DROP ATOMIC CLAIMS ====================

export type GiveawayClaimStatus =
  | 'HOLDING'
  | 'CONVERTED_TO_APPOINTMENT'
  | 'EXPIRED_RELEASED'
  | 'CANCELLED';

// 25. giveaway_claims (Khóa nguyên tử giữ suất 0đ trong 15 phút)
export const giveawayClaims = pgTable(
  'giveaway_claims',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    listingId: uuid('listing_id')
      .notNull()
      .references(() => listings.id, { onDelete: 'cascade' }),
    claimerId: uuid('claimer_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    idempotencyKey: varchar('idempotency_key', { length: 160 }).unique(),
    status: varchar('status', { length: 32 })
      .$type<GiveawayClaimStatus>()
      .notNull()
      .default('HOLDING'),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    releasedAt: timestamp('released_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    check(
      'chk_giveaway_claims_status',
      sql`${table.status} IN ('HOLDING', 'CONVERTED_TO_APPOINTMENT', 'EXPIRED_RELEASED', 'CANCELLED')`
    ),
    uniqueIndex('idx_giveaway_claims_one_active_hold')
      .on(table.listingId)
      .where(sql`${table.status} = 'HOLDING'`),
    index('idx_giveaway_claims_claimer_day')
      .on(table.claimerId, table.createdAt.desc())
      .where(
        sql`${table.status} IN ('HOLDING', 'CONVERTED_TO_APPOINTMENT')`
      ),
  ]
);

// ==================== PHASE 2 / PROMPT 03: IMMUTABLE PHONE REVEAL AUDIT ====================

// 26. phone_reveal_audit_logs (Nhật ký pháp y mở khóa SĐT bất biến — Append-Only P3-04)
export const phoneRevealAuditLogs = pgTable(
  'phone_reveal_audit_logs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    appointmentId: uuid('appointment_id')
      .notNull()
      .references(() => meetupAppointments.id, { onDelete: 'restrict' }),
    revealerUserId: uuid('revealer_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    targetUserId: uuid('target_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    clientIpHash: varchar('client_ip_hash', { length: 128 }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index('idx_phone_reveal_audit_appt_created').on(
      table.appointmentId,
      table.createdAt.desc()
    ),
    index('idx_phone_reveal_audit_revealer_created').on(
      table.revealerUserId,
      table.createdAt.desc()
    ),
  ]
);

export type PhoneRevealAuditLogRow = typeof phoneRevealAuditLogs.$inferSelect;
export type NewPhoneRevealAuditLogRow = typeof phoneRevealAuditLogs.$inferInsert;

// ==================== PHASE V6.0 / STAGE 4: SELF-HOSTED POSTGRESQL 16 AUTH ====================

// 27. auth_accounts (Tài khoản tự chủ PostgreSQL 16 — scrypt + session_version, 0% Hard-Bounce)
export const authAccounts = pgTable(
  'auth_accounts',
  {
    id: uuid('id').primaryKey(),
    loginEmail: text('login_email').notNull().unique(),
    passwordHash: text('password_hash').notNull(),
    googleSub: text('google_sub').unique(),
    sessionVersion: integer('session_version').notNull().default(1),
    lastLoginAt: timestamp('last_login_at', { withTimezone: true }),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    check(
      'chk_auth_accounts_session_version_positive',
      sql`${table.sessionVersion} >= 1`
    ),
    index('idx_auth_accounts_email_active')
      .on(table.loginEmail)
      .where(sql`${table.deletedAt} IS NULL`),
  ]
);

export type AuthAccountRow = typeof authAccounts.$inferSelect;
export type NewAuthAccountRow = typeof authAccounts.$inferInsert;

// ==================== PHASE V6.0 / STAGE 14: DYNAMIC MULTI-CITY GEOGRAPHY ====================

// 28. cities
export const cities = pgTable('cities', {
  slug: varchar('slug', { length: 32 }).primaryKey(),
  name: text('name').notNull(),
  countryCode: char('country_code', { length: 2 }).notNull().default('VN'),
  centerLat: doublePrecision('center_lat').notNull(),
  centerLng: doublePrecision('center_lng').notNull(),
  isActive: boolean('is_active').notNull().default(false),
  sortOrder: integer('sort_order').notNull().default(0),
  createdAt: timestamp('created_at', { withTimezone: true })
    .notNull()
    .defaultNow(),
});

// 29. city_districts
export const cityDistricts = pgTable(
  'city_districts',
  {
    code: varchar('code', { length: 48 }).primaryKey(),
    citySlug: varchar('city_slug', { length: 32 })
      .notNull()
      .references(() => cities.slug, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    isCampusHub: boolean('is_campus_hub').notNull().default(false),
    isActive: boolean('is_active').notNull().default(true),
    sortOrder: integer('sort_order').notNull().default(0),
  },
  (table) => [
    index('idx_city_districts_city_active').on(
      table.citySlug,
      table.isActive,
      table.sortOrder.asc()
    ),
  ]
);

// 30. city_safe_spots
export const citySafeSpots = pgTable(
  'city_safe_spots',
  {
    slug: varchar('slug', { length: 80 }).primaryKey(),
    citySlug: varchar('city_slug', { length: 32 })
      .notNull()
      .references(() => cities.slug, { onDelete: 'cascade' }),
    districtCode: varchar('district_code', { length: 48 })
      .notNull()
      .references(() => cityDistricts.code, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    shortName: text('short_name').notNull(),
    spotType: varchar('spot_type', { length: 32 })
      .notNull()
      .default('UNIVERSITY'),
    transitLine: varchar('transit_line', { length: 32 })
      .notNull()
      .default('NONE'),
    lat: doublePrecision('lat').notNull(),
    lng: doublePrecision('lng').notNull(),
    safeSpotHint: text('safe_spot_hint').notNull(),
    isMinorSafeSpot: boolean('is_minor_safe_spot').notNull().default(true),
    isActive: boolean('is_active').notNull().default(true),
  },
  (table) => [
    index('idx_city_safe_spots_city_district').on(
      table.citySlug,
      table.districtCode,
      table.isActive
    ),
  ]
);
