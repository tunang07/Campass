import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  date,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  serial,
  text,
  timestamp,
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

export interface AcademicMeta {
  courseCode?: string;
  universityShortName?: string;
  examTag?: 'THPTQG' | 'HSA' | 'TSA' | 'IELTS' | 'TOEIC' | 'OTHER';
}

export interface ListingImageItem {
  url: string;
  fileId: string;
  width: number;
  height: number;
}

export interface PhoneRevealAuditEntry {
  actorUserId: string;
  viewerRole: 'BUYER' | 'SELLER';
  revealedAtIso: string;
  clientIpHash: string;
}

// 2. hanoi_landmarks
export const hanoiLandmarks = pgTable('hanoi_landmarks', {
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
});

// 1. users (NO static is_minor_16_17 column — dynamic age guard per Law #4)
export const users = pgTable('users', {
  id: uuid('id').primaryKey(),
  username: varchar('username', { length: 32 }).notNull().unique(),
  email: text('email').notNull().unique(),
  eduEmail: text('edu_email').unique(),
  fullName: text('full_name').notNull(),
  dateOfBirth: date('date_of_birth').notNull(),
  avatarUrl: text('avatar_url'),
  avatarFileId: text('avatar_file_id'),
  phoneEncrypted: text('phone_encrypted'),
  role: userRoleEnum('role').notNull().default('USER'),
  persona: personaEnum('persona').notNull().default('UNIVERSITY_STUDENT'),
  isEduVerified: boolean('is_edu_verified').notNull().default(false),
  hanoiDistrict: hanoiDistrictEnum('hanoi_district').notNull(),
  primaryLandmarkId: integer('primary_landmark_id').references(() => hanoiLandmarks.id),
  trustScore: integer('trust_score').notNull().default(100),
  noShowFlags: integer('no_show_flags').notNull().default(0),
  completedPassesCount: integer('completed_passes_count').notNull().default(0),
  camcoinBalance: integer('camcoin_balance').notNull().default(100),
  camcoinStaked: integer('camcoin_staked').notNull().default(0),
  termsAcceptedAt: timestamp('terms_accepted_at', { withTimezone: true }),
  isBanned: boolean('is_banned').notNull().default(false),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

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
    bundleId: uuid('bundle_id'),
    title: varchar('title', { length: 120 }).notNull(),
    searchText: text('search_text').notNull(),
    slug: text('slug').notNull().unique(),
    description: text('description').notNull(),
    priceVnd: integer('price_vnd').notNull().default(0),
    originalPriceVnd: integer('original_price_vnd'),
    isGiveaway: boolean('is_giveaway').notNull().default(false),
    isNegotiable: boolean('is_negotiable').notNull().default(true),
    condition: listingConditionEnum('condition').notNull().default('GOOD'),
    academicMeta: jsonb('academic_meta').$type<AcademicMeta | null>(),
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
    index('idx_listings_feed').on(
      table.status,
      table.hanoiDistrict,
      table.boostedUntil,
      table.createdAt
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
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('uniq_conversations_listing_buyer').on(table.listingId, table.buyerId),
  ]
);

// 6. messages
export const messages = pgTable(
  'messages',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    conversationId: uuid('conversation_id')
      .notNull()
      .references(() => conversations.id),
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
      table.createdAt
    ),
  ]
);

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
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check('chk_appointment_distinct_parties', sql`${table.buyerId} <> ${table.sellerId}`),
    uniqueIndex('uniq_active_reserved_listing')
      .on(table.listingId)
      .where(sql`${table.status} = 'CONFIRMED_RESERVED'`),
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
  ]
);

// 9. edu_otps
export const eduOtps = pgTable('edu_otps', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id')
    .notNull()
    .references(() => users.id),
  eduEmail: text('edu_email').notNull(),
  otpHash: text('otp_hash').notNull(),
  attempts: integer('attempts').notNull().default(0),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  verifiedAt: timestamp('verified_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

// 10. rate_limits
export const rateLimits = pgTable('rate_limits', {
  key: text('key').primaryKey(),
  count: integer('count').notNull().default(1),
  resetAt: timestamp('reset_at', { withTimezone: true }).notNull(),
});

// ==================== PHASE 7: 4 BẢNG MỞ RỘNG BẢN ĐỊA HÓA HÀ NỘI ====================

export const bundleStatusEnum = pgEnum('bundle_status', ['ACTIVE', 'CLOSED']);

// 11. listing_bundles (Combo Chuyển Trọ / Ra Trường 1-Click)
export const listingBundles = pgTable('listing_bundles', {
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
});

// 12. reviews (Đánh giá 2 chiều sau hẹn gặp thực tế)
export const reviews = pgTable(
  'reviews',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    appointmentId: uuid('appointment_id')
      .notNull()
      .references(() => meetupAppointments.id),
    reviewerId: uuid('reviewer_id')
      .notNull()
      .references(() => users.id),
    revieweeId: uuid('reviewee_id')
      .notNull()
      .references(() => users.id),
    rating: integer('rating').notNull(),
    isOnTime: boolean('is_on_time').notNull().default(true),
    comment: text('comment').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check('chk_reviews_rating_range', sql`${table.rating} BETWEEN 1 AND 5`),
    uniqueIndex('uniq_reviews_appointment_reviewer').on(
      table.appointmentId,
      table.reviewerId
    ),
  ]
);

// 13. favorites
export const favorites = pgTable(
  'favorites',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    listingId: uuid('listing_id')
      .notNull()
      .references(() => listings.id),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.userId, table.listingId] })]
);

// 14. listing_wishlists
export const listingWishlists = pgTable('listing_wishlists', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id')
    .notNull()
    .references(() => users.id),
  keyword: text('keyword').notNull(),
  courseCode: text('course_code'),
  district: hanoiDistrictEnum('district'),
  maxPriceVnd: integer('max_price_vnd'),
  isActive: boolean('is_active').notNull().default(true),
  lastNotifiedAt: timestamp('last_notified_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

// ==================== PHASE 8: BẢNG 15 — SỔ CÁI CAMCOIN BẤT BIẾN ====================

export const camcoinActionTypeEnum = pgEnum('camcoin_action_type', [
  'WELCOME_GRANT',
  'EDU_VERIFIED_BONUS',
  'GIVEAWAY_COMPLETED_BONUS',
  'APPOINTMENT_COMPLETED_BONUS',
  'STAKE_LOCK',
  'STAKE_REFUND',
  'BOOST_LISTING_DEBIT',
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
    index('idx_camcoin_ledger_user_created').on(table.userId, table.createdAt),
  ]
);
