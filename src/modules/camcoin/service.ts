import 'server-only';

import crypto from 'node:crypto';
import { and, desc, eq, gte, inArray, or } from 'drizzle-orm';
import { db, type AppDatabase } from '@/db';
import { ensureDatabaseReady } from '@/db/ensure-ready';
import {
  camcoinLedgerEntries,
  listings,
  meetupAppointments,
  users,
} from '@/db/schema';
import { invalidateListingCaches } from '@/lib/cache';
import { recordTelemetryEvent } from '@/lib/telemetry';
import { actionErr, actionOk, type ActionResult } from '@/types/actions';

export const CAMCOIN_AMOUNTS = {
  EDU_VERIFIED_BONUS: 150,
  GIVEAWAY_SELLER_BONUS: 30,
  APPOINTMENT_COMPLETED_BONUS: 15,
  APPOINTMENT_STAKE_EACH: 15,
  BOOST_24H_COST: 20,
} as const;

const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;
const TWENTY_FOUR_HOURS_MS = 24 * 60 * 60 * 1000;
const BOOST_IDEMPOTENCY_MIN_LEN = 8;
const BOOST_IDEMPOTENCY_MAX_LEN = 128;

export function buildScopedBoostIdempotencyKey(
  userId: string,
  listingId: string,
  clientKey: string
): string {
  const hash = crypto
    .createHash('sha256')
    .update(clientKey.trim(), 'utf8')
    .digest('hex')
    .slice(0, 32);
  return `boost:v2:${userId}:${listingId}:${hash}`;
}

type TxLike = Parameters<Parameters<AppDatabase['transaction']>[0]>[0];

const CAMCOIN_USER_COLUMNS = {
  id: users.id,
  camcoinBalance: users.camcoinBalance,
  camcoinStaked: users.camcoinStaked,
} as const;

type CamCoinUserRow = {
  id: string;
  camcoinBalance: number;
  camcoinStaked: number;
};

/**
 * Thưởng +150 CamCoin bên trong transaction hiện có khi xác thực email sinh viên .edu.vn
 * (Idempotent + SELECT ... FOR UPDATE trên dòng `users`).
 */
export async function grantEduVerifiedBonusInTx(
  rawTx: unknown,
  userId: string,
  now: Date = new Date()
): Promise<ActionResult<{ rewarded: boolean; newBalance: number }>> {
  const tx = rawTx as TxLike;
  const idemKey = `edu_verified_bonus:${userId}`;

  const lockedUsers = await tx
    .select(CAMCOIN_USER_COLUMNS)
    .from(users)
    .where(eq(users.id, userId))
    .for('update');

  const user = lockedUsers[0];
  if (!user) {
    return actionErr('VALIDATION_ERROR', 'Người dùng không tồn tại.');
  }

  const existing = await tx
    .select({ id: camcoinLedgerEntries.id })
    .from(camcoinLedgerEntries)
    .where(eq(camcoinLedgerEntries.idempotencyKey, idemKey))
    .limit(1);

  if (existing.length > 0) {
    return actionOk({ rewarded: false, newBalance: user.camcoinBalance });
  }

  const nextBalance =
    user.camcoinBalance + CAMCOIN_AMOUNTS.EDU_VERIFIED_BONUS;

  await tx
    .update(users)
    .set({
      camcoinBalance: nextBalance,
      updatedAt: now,
    })
    .where(eq(users.id, userId));

  await tx.insert(camcoinLedgerEntries).values({
    userId,
    actionType: 'EDU_VERIFIED_BONUS',
    deltaAvailable: CAMCOIN_AMOUNTS.EDU_VERIFIED_BONUS,
    deltaStaked: 0,
    balanceAfter: nextBalance,
    idempotencyKey: idemKey,
    note: 'Thưởng +150 CamCoin xác thực Huy hiệu Sinh viên .edu.vn',
    createdAt: now,
  });

  recordTelemetryEvent('camcoin.ledger_recorded', {
    actionType: 'EDU_VERIFIED_BONUS',
    delta: CAMCOIN_AMOUNTS.EDU_VERIFIED_BONUS,
  });

  return actionOk({ rewarded: true, newBalance: nextBalance });
}

/**
 * Thưởng +150 CamCoin khi xác thực email sinh viên .edu.vn (Idempotent + SELECT ... FOR UPDATE).
 */
export async function grantEduVerifiedBonusInDatabase(
  userId: string,
  database: AppDatabase = db,
  now: Date = new Date()
): Promise<ActionResult<{ rewarded: boolean; newBalance: number }>> {
  return database.transaction((tx) =>
    grantEduVerifiedBonusInTx(tx, userId, now)
  );
}

/**
 * Đẩy tin 24h lên đầu Quận (Boost Listing — -20 CamCoin).
 * Chạy trong PostgreSQL Transaction kèm SELECT ... FOR UPDATE & idempotency_key.
 * Bắn đồng thời 5 request Boost cùng lúc chỉ trừ điểm đúng 1 lần (DoD Phase 8).
 */
export async function boostListingWithCamCoin(
  params: {
    userId: string;
    listingId: string;
    idempotencyKey: string;
    now?: Date;
  },
  database: AppDatabase = db
): Promise<
  ActionResult<{
    boostedUntil: string;
    balanceAfter: number;
    alreadyProcessed: boolean;
  }>
> {
  const now = params.now ?? new Date();
  const trimmedClientKey = params.idempotencyKey.trim();
  if (
    trimmedClientKey.length < BOOST_IDEMPOTENCY_MIN_LEN ||
    trimmedClientKey.length > BOOST_IDEMPOTENCY_MAX_LEN
  ) {
    return actionErr(
      'VALIDATION_ERROR',
      `Idempotency key phải có độ dài từ ${BOOST_IDEMPOTENCY_MIN_LEN} đến ${BOOST_IDEMPOTENCY_MAX_LEN} ký tự.`
    );
  }

  const scopedIdemKey = buildScopedBoostIdempotencyKey(
    params.userId,
    params.listingId,
    trimmedClientKey
  );
  let slugToInvalidateAfterCommit: string | null = null;

  const txOutcome = await database.transaction(async (tx) => {
    // 1. Tuân thủ Hiến pháp Thứ tự Khóa Toàn cục (listings -> users) chống Deadlock 40P01:
    //    Khóa dòng listings FOR UPDATE và kiểm tra quyền sở hữu / trạng thái ACTIVE TRƯỚC,
    //    sau đó mới khóa dòng users FOR UPDATE.
    const lockedListingRows = await tx
      .select()
      .from(listings)
      .where(eq(listings.id, params.listingId))
      .for('update');

    const item = lockedListingRows[0];
    if (!item || item.deletedAt) {
      return actionErr('VALIDATION_ERROR', 'Tin đăng không tồn tại.');
    }

    if (item.sellerId !== params.userId) {
      return actionErr(
        'FORBIDDEN',
        'Bạn chỉ có thể đẩy tin đăng thuộc quyền sở hữu của mình.'
      );
    }

    if (item.status !== 'ACTIVE') {
      return actionErr(
        'CONFLICT',
        'Chỉ tin đăng đang mở (ACTIVE) mới có thể đẩy tin ưu tiên Quận.'
      );
    }

    const lockedUserRows = await tx
      .select(CAMCOIN_USER_COLUMNS)
      .from(users)
      .where(eq(users.id, params.userId))
      .for('update');

    const user = lockedUserRows[0];
    if (!user) {
      return actionErr('UNAUTHORIZED', 'Tài khoản không tồn tại.');
    }

    // 2. Kiểm tra Idempotency Key gắn cứng namespace (userId + listingId + hash) — chống xung đột toàn cục (HIGH-06)
    const existingIdem = await tx
      .select({
        id: camcoinLedgerEntries.id,
        userId: camcoinLedgerEntries.userId,
        listingId: camcoinLedgerEntries.listingId,
      })
      .from(camcoinLedgerEntries)
      .where(eq(camcoinLedgerEntries.idempotencyKey, scopedIdemKey))
      .limit(1);

    const matchedIdem = existingIdem[0];
    if (
      matchedIdem &&
      matchedIdem.userId === params.userId &&
      matchedIdem.listingId === params.listingId
    ) {
      return actionOk({
        boostedUntil: (item.boostedUntil ?? now).toISOString(),
        balanceAfter: user.camcoinBalance,
        alreadyProcessed: true,
      });
    }

    // 3. Nếu tin đăng đã đang trong thời hạn Boost hiệu lực -> chống trừ điểm kép khi bắn đồng thời nhiều request
    if (item.boostedUntil && item.boostedUntil.getTime() > now.getTime()) {
      return actionErr(
        'CONFLICT',
        'Tin đăng này đang trong thời gian đẩy tin ưu tiên 24h.'
      );
    }

    if (user.camcoinBalance < CAMCOIN_AMOUNTS.BOOST_24H_COST) {
      return actionErr(
        'CONFLICT',
        `Số dư CamCoin không đủ (cần ${CAMCOIN_AMOUNTS.BOOST_24H_COST} CamCoin, hiện có ${user.camcoinBalance}).`
      );
    }

    const nextBalance = user.camcoinBalance - CAMCOIN_AMOUNTS.BOOST_24H_COST;
    const boostedUntil = new Date(now.getTime() + TWENTY_FOUR_HOURS_MS);

    await tx
      .update(listings)
      .set({
        boostedUntil,
        updatedAt: now,
      })
      .where(eq(listings.id, item.id));

    await tx
      .update(users)
      .set({
        camcoinBalance: nextBalance,
        updatedAt: now,
      })
      .where(eq(users.id, user.id));

    await tx.insert(camcoinLedgerEntries).values({
      userId: user.id,
      listingId: item.id,
      actionType: 'BOOST_LISTING_DEBIT',
      deltaAvailable: -CAMCOIN_AMOUNTS.BOOST_24H_COST,
      deltaStaked: 0,
      balanceAfter: nextBalance,
      idempotencyKey: scopedIdemKey,
      note: `Đẩy tin "${item.title.slice(0, 60)}" lên đầu Quận trong 24 giờ (-20 CamCoin)`,
    });

    slugToInvalidateAfterCommit = item.slug;

    return actionOk({
      boostedUntil: boostedUntil.toISOString(),
      balanceAfter: nextBalance,
      alreadyProcessed: false,
    });
  });

  if (txOutcome.ok && slugToInvalidateAfterCommit) {
    invalidateListingCaches(slugToInvalidateAfterCommit);
    recordTelemetryEvent('listing.boosted');
  }

  return txOutcome;
}

/**
 * Khóa cọc 15 CamCoin mỗi bên khi người bán chấp nhận lịch hẹn có bật Stake + Mã PIN 6 số.
 */
export async function lockAppointmentStakeInTx(
  rawTx: unknown,
  params: {
    appointmentId: string;
    buyerId: string;
    sellerId: string;
    stakeEach: number;
    encryptedPin: string;
  }
): Promise<void> {
  const tx = rawTx as TxLike;
  // Sắp xếp thứ tự khóa UUID tăng dần để chống Deadlock 100%
  const orderedIds = [params.buyerId, params.sellerId].sort();

  const firstRows = await tx
    .select(CAMCOIN_USER_COLUMNS)
    .from(users)
    .where(eq(users.id, orderedIds[0]!))
    .for('update');
  const secondRows = await tx
    .select(CAMCOIN_USER_COLUMNS)
    .from(users)
    .where(eq(users.id, orderedIds[1]!))
    .for('update');

  const userMap = new Map(
    [firstRows[0], secondRows[0]]
      .filter((u): u is CamCoinUserRow => Boolean(u))
      .map((u) => [u.id, u])
  );

  const buyer = userMap.get(params.buyerId);
  const seller = userMap.get(params.sellerId);

  if (!buyer || !seller) {
    throw new Error('CAMCOIN_ERROR: Không tìm thấy tài khoản tham gia đặt cọc.');
  }

  if (buyer.camcoinBalance < params.stakeEach) {
    throw new Error(
      `CAMCOIN_ERROR: Người hẹn xem không đủ ${params.stakeEach} CamCoin khả dụng để khóa cọc.`
    );
  }
  if (seller.camcoinBalance < params.stakeEach) {
    throw new Error(
      `CAMCOIN_ERROR: Bạn không đủ ${params.stakeEach} CamCoin khả dụng để khóa cọc.`
    );
  }

  for (const party of [buyer, seller]) {
    const counterpartyId = party.id === buyer.id ? seller.id : buyer.id;
    const nextAvailable = party.camcoinBalance - params.stakeEach;
    const nextStaked = party.camcoinStaked + params.stakeEach;

    await tx
      .update(users)
      .set({
        camcoinBalance: nextAvailable,
        camcoinStaked: nextStaked,
        updatedAt: new Date(),
      })
      .where(eq(users.id, party.id));

    await tx.insert(camcoinLedgerEntries).values({
      userId: party.id,
      counterpartyUserId: counterpartyId,
      appointmentId: params.appointmentId,
      actionType: 'STAKE_LOCK',
      deltaAvailable: -params.stakeEach,
      deltaStaked: params.stakeEach,
      balanceAfter: nextAvailable,
      idempotencyKey: `stake_lock:${params.appointmentId}:${party.id}`,
      note: `Khóa cọc cam kết đúng hẹn (${params.stakeEach} CamCoin)`,
    });
  }

  await tx
    .update(meetupAppointments)
    .set({
      stakedCamcoinEach: params.stakeEach,
      handoverPinEncrypted: params.encryptedPin,
    })
    .where(eq(meetupAppointments.id, params.appointmentId));
}

/**
 * Hoàn cọc CamCoin cho hai bên khi hủy sớm >= 3h hoặc đã gặp nhưng không chốt (MET_NO_DEAL).
 */
export async function refundAppointmentStakeIfAnyInTx(
  rawTx: unknown,
  appointmentId: string,
  reason: string
): Promise<void> {
  const tx = rawTx as TxLike;
  const apptRows = await tx
    .select()
    .from(meetupAppointments)
    .where(eq(meetupAppointments.id, appointmentId))
    .limit(1);

  const appt = apptRows[0];
  if (!appt || appt.stakedCamcoinEach <= 0) {
    return;
  }

  const stake = appt.stakedCamcoinEach;
  const orderedIds = [appt.buyerId, appt.sellerId].sort();

  for (const uid of orderedIds) {
    const idemKey = `stake_refund:${appointmentId}:${uid}`;
    const already = await tx
      .select({ id: camcoinLedgerEntries.id })
      .from(camcoinLedgerEntries)
      .where(eq(camcoinLedgerEntries.idempotencyKey, idemKey))
      .limit(1);

    if (already.length > 0) continue;

    const uRows = await tx
      .select(CAMCOIN_USER_COLUMNS)
      .from(users)
      .where(eq(users.id, uid))
      .for('update');
    const u = uRows[0];
    if (!u) continue;

    const nextAvailable = u.camcoinBalance + stake;
    const nextStaked = Math.max(0, u.camcoinStaked - stake);

    await tx
      .update(users)
      .set({
        camcoinBalance: nextAvailable,
        camcoinStaked: nextStaked,
        updatedAt: new Date(),
      })
      .where(eq(users.id, uid));

    await tx.insert(camcoinLedgerEntries).values({
      userId: uid,
      counterpartyUserId: uid === appt.buyerId ? appt.sellerId : appt.buyerId,
      appointmentId,
      actionType: 'STAKE_REFUND',
      deltaAvailable: stake,
      deltaStaked: -stake,
      balanceAfter: nextAvailable,
      idempotencyKey: idemKey,
      note: `Hoàn cọc +${stake} CamCoin (${reason})`,
    });
  }

  await tx
    .update(meetupAppointments)
    .set({ stakedCamcoinEach: 0 })
    .where(eq(meetupAppointments.id, appointmentId));
}

/**
 * Quyết toán cọc CamCoin khi một bên báo cáo đối phương bùng hẹn hợp lệ (FLAG_NO_SHOW):
 * - Khóa 2 dòng `users` theo thứ tự UUID tăng dần `[buyerId, sellerId].sort() FOR UPDATE`.
 * - Người đến đúng hẹn (`reporterUserId`): giải tỏa `camcoin_staked` và hoàn trả đầy đủ vào `camcoin_balance`.
 * - Kẻ bùng hẹn (`offenderUserId`): giải tỏa `camcoin_staked` và TỊCH THU cọc (TUYỆT ĐỐI KHÔNG hoàn vào `camcoin_balance`).
 */
export async function settleNoShowAppointmentStakeInTx(
  rawTx: unknown,
  params: {
    appointmentId: string;
    stakedCamcoinEach: number;
    reporterUserId: string;
    offenderUserId: string;
    now?: Date;
  }
): Promise<void> {
  const stake = Math.trunc(params.stakedCamcoinEach);
  if (stake <= 0) {
    return;
  }

  const tx = rawTx as TxLike;
  const now = params.now ?? new Date();
  const orderedIds = Array.from(
    new Set([params.reporterUserId, params.offenderUserId])
  ).sort();

  const lockedUsers = new Map<string, CamCoinUserRow>();
  for (const uid of orderedIds) {
    const rows = await tx
      .select(CAMCOIN_USER_COLUMNS)
      .from(users)
      .where(eq(users.id, uid))
      .for('update');
    const row = rows[0];
    if (row) {
      lockedUsers.set(uid, row);
    }
  }

  for (const uid of orderedIds) {
    const u = lockedUsers.get(uid);
    if (!u) continue;

    const isReporter = uid === params.reporterUserId;
    const idemKey = isReporter
      ? `stake_refund:${params.appointmentId}:${uid}`
      : `stake_forfeit:${params.appointmentId}:${uid}`;

    const already = await tx
      .select({ id: camcoinLedgerEntries.id })
      .from(camcoinLedgerEntries)
      .where(eq(camcoinLedgerEntries.idempotencyKey, idemKey))
      .limit(1);

    if (already.length > 0) continue;

    const nextStaked = Math.max(0, u.camcoinStaked - stake);

    if (isReporter) {
      const nextAvailable = u.camcoinBalance + stake;
      await tx
        .update(users)
        .set({
          camcoinBalance: nextAvailable,
          camcoinStaked: nextStaked,
          updatedAt: now,
        })
        .where(eq(users.id, uid));

      await tx.insert(camcoinLedgerEntries).values({
        userId: uid,
        counterpartyUserId: params.offenderUserId,
        appointmentId: params.appointmentId,
        actionType: 'STAKE_REFUND',
        deltaAvailable: stake,
        deltaStaked: -stake,
        balanceAfter: nextAvailable,
        idempotencyKey: idemKey,
        note: `Hoàn cọc +${stake} CamCoin (đến đúng hẹn — đối phương bùng hẹn)`,
        createdAt: now,
      });
    } else {
      const nextAvailable = u.camcoinBalance;
      await tx
        .update(users)
        .set({
          camcoinStaked: nextStaked,
          updatedAt: now,
        })
        .where(eq(users.id, uid));

      await tx.insert(camcoinLedgerEntries).values({
        userId: uid,
        counterpartyUserId: params.reporterUserId,
        appointmentId: params.appointmentId,
        actionType: 'STAKE_LOCK',
        deltaAvailable: 0,
        deltaStaked: -stake,
        balanceAfter: nextAvailable,
        idempotencyKey: idemKey,
        note: `Tịch thu cọc ${stake} CamCoin do không đến điểm hẹn (NO_SHOW_FLAGGED)`,
        createdAt: now,
      });
    }
  }

  await tx
    .update(meetupAppointments)
    .set({ stakedCamcoinEach: 0, updatedAt: now })
    .where(eq(meetupAppointments.id, params.appointmentId));
}

/**
 * Quyết toán cắt cọc CamCoin bậc thang (Zero-Sum Slashing — 0 lạm phát CamCoin) khi hủy hẹn đơn phương < 3h:
 * - `[T-3h, T-1h)`: `slashRatio = 0.3` (cắt 30% cọc của bên hủy chuyển sang bồi thường cho đối phương, hoàn 70% còn lại).
 * - `< T-1h`: `slashRatio = 1.0` (cắt 100% cọc của bên hủy chuyển sang bồi thường cho đối phương).
 * - Khóa `users` theo thứ tự UUID tăng dần chống tuyệt đối Deadlock 40P01.
 */
export async function settleLateCancelSlashedStakeInTx(
  rawTx: unknown,
  params: {
    appointmentId: string;
    stakedCamcoinEach: number;
    cancellerUserId: string;
    counterpartyUserId: string;
    slashRatio: number;
    reasonLabel: string;
    now?: Date;
  }
): Promise<{ slashedCamcoin: number; refundedToCanceller: number }> {
  const stake = Math.trunc(params.stakedCamcoinEach);
  if (stake <= 0 || params.slashRatio <= 0) {
    return { slashedCamcoin: 0, refundedToCanceller: Math.max(0, stake) };
  }

  const clampedRatio = Math.min(1, Math.max(0, params.slashRatio));
  const slashedCamcoin =
    clampedRatio >= 1
      ? stake
      : Math.min(stake, Math.max(1, Math.round(stake * clampedRatio)));
  const refundedToCanceller = stake - slashedCamcoin;

  const tx = rawTx as TxLike;
  const now = params.now ?? new Date();
  const orderedIds = Array.from(
    new Set([params.cancellerUserId, params.counterpartyUserId])
  ).sort();

  const lockedUsers = new Map<string, CamCoinUserRow>();
  for (const uid of orderedIds) {
    const rows = await tx
      .select(CAMCOIN_USER_COLUMNS)
      .from(users)
      .where(eq(users.id, uid))
      .for('update');
    if (rows[0]) {
      lockedUsers.set(uid, rows[0]);
    }
  }

  for (const uid of orderedIds) {
    const u = lockedUsers.get(uid);
    if (!u) continue;

    const isCanceller = uid === params.cancellerUserId;
    if (isCanceller) {
      const idemKey = `stake_slash_forfeit:${params.appointmentId}:${uid}`;
      const already = await tx
        .select({ id: camcoinLedgerEntries.id })
        .from(camcoinLedgerEntries)
        .where(eq(camcoinLedgerEntries.idempotencyKey, idemKey))
        .limit(1);
      if (already.length > 0) continue;

      const nextStaked = Math.max(0, u.camcoinStaked - stake);
      const nextAvailable = u.camcoinBalance + refundedToCanceller;

      await tx
        .update(users)
        .set({
          camcoinBalance: nextAvailable,
          camcoinStaked: nextStaked,
          updatedAt: now,
        })
        .where(eq(users.id, uid));

      await tx.insert(camcoinLedgerEntries).values({
        userId: uid,
        counterpartyUserId: params.counterpartyUserId,
        appointmentId: params.appointmentId,
        actionType: 'LATE_CANCEL_SLASH_FORFEIT',
        deltaAvailable: refundedToCanceller,
        deltaStaked: -stake,
        balanceAfter: nextAvailable,
        idempotencyKey: idemKey,
        note:
          refundedToCanceller > 0
            ? `Khấu trừ ${slashedCamcoin}/${stake} CamCoin cọc do hủy sát giờ (${params.reasonLabel}), hoàn lại +${refundedToCanceller} CamCoin`
            : `Khấu trừ 100% cọc (${slashedCamcoin} CamCoin) bồi thường đối phương do hủy sát giờ < 1 tiếng (${params.reasonLabel})`,
        createdAt: now,
      });
    } else {
      const refundIdemKey = `stake_refund:${params.appointmentId}:${uid}`;
      const compIdemKey = `stake_slash_comp:${params.appointmentId}:${uid}`;
      const existingRows = await tx
        .select({ idempotencyKey: camcoinLedgerEntries.idempotencyKey })
        .from(camcoinLedgerEntries)
        .where(
          inArray(camcoinLedgerEntries.idempotencyKey, [
            refundIdemKey,
            compIdemKey,
          ])
        );
      if (existingRows.length > 0) continue;

      const nextStaked = Math.max(0, u.camcoinStaked - stake);
      const balanceAfterRefund = u.camcoinBalance + stake;
      const finalBalance = balanceAfterRefund + slashedCamcoin;

      await tx
        .update(users)
        .set({
          camcoinBalance: finalBalance,
          camcoinStaked: nextStaked,
          updatedAt: now,
        })
        .where(eq(users.id, uid));

      await tx.insert(camcoinLedgerEntries).values([
        {
          userId: uid,
          counterpartyUserId: params.cancellerUserId,
          appointmentId: params.appointmentId,
          actionType: 'STAKE_REFUND',
          deltaAvailable: stake,
          deltaStaked: -stake,
          balanceAfter: balanceAfterRefund,
          idempotencyKey: refundIdemKey,
          note: `Hoàn cọc +${stake} CamCoin (đối phương đơn phương hủy sát giờ)`,
          createdAt: now,
        },
        {
          userId: uid,
          counterpartyUserId: params.cancellerUserId,
          appointmentId: params.appointmentId,
          actionType: 'LATE_CANCEL_SLASH_COMPENSATION',
          deltaAvailable: slashedCamcoin,
          deltaStaked: 0,
          balanceAfter: finalBalance,
          idempotencyKey: compIdemKey,
          note: `Bồi thường +${slashedCamcoin} CamCoin từ cọc của đối phương hủy sát giờ (${params.reasonLabel})`,
          createdAt: now,
        },
      ]);
    }
  }

  await tx
    .update(meetupAppointments)
    .set({ stakedCamcoinEach: 0, updatedAt: now })
    .where(eq(meetupAppointments.id, params.appointmentId));

  return { slashedCamcoin, refundedToCanceller };
}

/**
 * Kiểm tra Luật Anti-Sybil: tối đa 1 lần thưởng CamCoin / 7 ngày giữa cùng một cặp tài khoản.
 */
export async function hasPairReceivedBonusInLast7DaysInTx(
  tx: TxLike,
  userA: string,
  userB: string,
  now: Date
): Promise<boolean> {
  const sevenDaysAgo = new Date(now.getTime() - SEVEN_DAYS_MS);

  const recentRewards = await tx
    .select({ id: camcoinLedgerEntries.id })
    .from(camcoinLedgerEntries)
    .where(
      and(
        inArray(camcoinLedgerEntries.actionType, [
          'GIVEAWAY_COMPLETED_BONUS',
          'APPOINTMENT_COMPLETED_BONUS',
        ]),
        gte(camcoinLedgerEntries.createdAt, sevenDaysAgo),
        or(
          and(
            eq(camcoinLedgerEntries.userId, userA),
            eq(camcoinLedgerEntries.counterpartyUserId, userB)
          ),
          and(
            eq(camcoinLedgerEntries.userId, userB),
            eq(camcoinLedgerEntries.counterpartyUserId, userA)
          )
        )
      )
    )
    .limit(1);

  return recentRewards.length > 0;
}

/**
 * Quyết toán hoàn tất lịch hẹn (COMPLETED_PASSED):
 * 1. Mở khóa cọc 15 CamCoin (nếu có).
 * 2. Áp dụng Anti-Sybil 1 lần/tuần giữa cùng cặp tài khoản:
 *    - Nếu hợp lệ: thưởng +30 CamCoin cho người tặng đồ 0đ (hoặc +15 CamCoin pass thường) và +15 CamCoin cho người nhận/mua.
 */
export async function settleCompletedAppointmentCamCoinInTx(
  rawTx: unknown,
  params: {
    appointmentId: string;
    sellerId: string;
    buyerId: string;
    isGiveaway: boolean;
    now?: Date;
  }
): Promise<{ rewarded: boolean }> {
  const tx = rawTx as TxLike;
  const now = params.now ?? new Date();

  await refundAppointmentStakeIfAnyInTx(
    tx,
    params.appointmentId,
    'COMPLETED_PASSED'
  );

  const sybilBlocked = await hasPairReceivedBonusInLast7DaysInTx(
    tx,
    params.sellerId,
    params.buyerId,
    now
  );

  if (sybilBlocked) {
    return { rewarded: false };
  }

  const orderedIds = [params.buyerId, params.sellerId].sort();
  for (const uid of orderedIds) {
    const isSeller = uid === params.sellerId;
    const bonus =
      isSeller && params.isGiveaway
        ? CAMCOIN_AMOUNTS.GIVEAWAY_SELLER_BONUS
        : CAMCOIN_AMOUNTS.APPOINTMENT_COMPLETED_BONUS;

    const actionType =
      isSeller && params.isGiveaway
        ? ('GIVEAWAY_COMPLETED_BONUS' as const)
        : ('APPOINTMENT_COMPLETED_BONUS' as const);

    const idemKey = `appt_bonus:${params.appointmentId}:${uid}`;
    const existing = await tx
      .select({ id: camcoinLedgerEntries.id })
      .from(camcoinLedgerEntries)
      .where(eq(camcoinLedgerEntries.idempotencyKey, idemKey))
      .limit(1);
    if (existing.length > 0) continue;

    const uRows = await tx
      .select(CAMCOIN_USER_COLUMNS)
      .from(users)
      .where(eq(users.id, uid))
      .for('update');
    const u = uRows[0];
    if (!u) continue;

    const nextBalance = u.camcoinBalance + bonus;
    await tx
      .update(users)
      .set({
        camcoinBalance: nextBalance,
        updatedAt: now,
      })
      .where(eq(users.id, uid));

    await tx.insert(camcoinLedgerEntries).values({
      userId: uid,
      counterpartyUserId: isSeller ? params.buyerId : params.sellerId,
      appointmentId: params.appointmentId,
      actionType,
      deltaAvailable: bonus,
      deltaStaked: 0,
      balanceAfter: nextBalance,
      idempotencyKey: idemKey,
      note:
        isSeller && params.isGiveaway
          ? 'Thưởng +30 CamCoin tặng đồ/giáo trình 0đ cho khóa dưới'
          : 'Thưởng +15 CamCoin hoàn tất lịch hẹn đúng giờ',
      createdAt: now,
    });
  }

  return { rewarded: true };
}

export async function getUserCamCoinStatement(
  userId: string,
  database: AppDatabase = db
) {
  if (database === db) {
    await ensureDatabaseReady();
  }

  const [userRows, entries] = await Promise.all([
    database
      .select(CAMCOIN_USER_COLUMNS)
      .from(users)
      .where(eq(users.id, userId))
      .limit(1),
    database
      .select()
      .from(camcoinLedgerEntries)
      .where(eq(camcoinLedgerEntries.userId, userId))
      .orderBy(desc(camcoinLedgerEntries.createdAt))
      .limit(50),
  ]);

  const u = userRows[0];
  return {
    availableBalance: u?.camcoinBalance ?? 0,
    stakedBalance: u?.camcoinStaked ?? 0,
    entries,
  };
}
