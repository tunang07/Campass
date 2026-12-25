import 'server-only';

import { metric } from '@/lib/telemetry';
import {
  and,
  desc,
  eq,
  gte,
  inArray,
  ne,
  or,
  sql,
} from 'drizzle-orm';
import { db, type AppDatabase } from '@/db';
import { meetupAppointments, users, userTrustEvents } from '@/db/schema';

export type TrustDbTransaction = Parameters<
  Parameters<AppDatabase['transaction']>[0]
>[0];
export type TrustQueryableDb = AppDatabase | TrustDbTransaction;

export const INITIAL_MANNER_TEMP_CELSIUS = 36.5;
export const MIN_MANNER_TEMP_CELSIUS = 0.0;
export const MAX_MANNER_TEMP_CELSIUS = 99.0;
export const EDU_VERIFIED_MANNER_TEMP_BONUS = 1.5;
export const WEEKLY_POSITIVE_DEAL_TEMP_CAP = 2.0;
export const NO_SHOW_MANNER_TEMP_PENALTY = -2.5;
export const LATE_CANCEL_MANNER_TEMP_PENALTY = -0.8;
export const LATE_CANCEL_1H_TO_3H_MANNER_TEMP_PENALTY = -0.4;
export const LATE_CANCEL_UNDER_1H_MANNER_TEMP_PENALTY = -1.5;
export const GIVEAWAY_MIN_MANNER_TEMP_CELSIUS = 34.0;
export const SYBIL_RING_MAX_COMPONENT_SIZE = 5;
export const SYBIL_CLUSTER_MAX_SIZE = 8;
export const SYBIL_CONDUCTANCE_THRESHOLD = 0.25;
export const SYBIL_RING_MAX_HOPS = 3;
export const SYBIL_RING_EDGE_LIMIT = 100;
export const SYBIL_RING_WINDOW_DAYS = 30;
export const WEEKLY_CAP_WINDOW_DAYS = 7;

export const TRUST_EVENT_TYPES = {
  EDU_VERIFIED: 'EDU_VERIFIED',
  DEAL_COMPLETED: 'DEAL_COMPLETED',
  NO_SHOW: 'NO_SHOW',
  LATE_CANCEL: 'LATE_CANCEL',
} as const;

export type TrustEventType =
  (typeof TRUST_EVENT_TYPES)[keyof typeof TRUST_EVENT_TYPES];

export function roundCelsius(value: number): number {
  if (!Number.isFinite(value)) return INITIAL_MANNER_TEMP_CELSIUS;
  return Math.round(value * 10) / 10;
}

export function clampMannerTempCelsius(value: number): number {
  const rounded = roundCelsius(value);
  return Math.min(
    MAX_MANNER_TEMP_CELSIUS,
    Math.max(MIN_MANNER_TEMP_CELSIUS, rounded)
  );
}

export function parseMannerTempCelsius(
  raw: string | number | null | undefined
): number {
  if (raw === null || raw === undefined) {
    return INITIAL_MANNER_TEMP_CELSIUS;
  }
  const num = typeof raw === 'number' ? raw : Number(raw);
  return Number.isFinite(num)
    ? clampMannerTempCelsius(num)
    : INITIAL_MANNER_TEMP_CELSIUS;
}

function formatNumericCelsius(value: number): string {
  return roundCelsius(value).toFixed(1);
}

/**
 * Khóa nhận đồ tặng 0đ khi nhiệt độ uy tín < 34.0°C (chống người hay bùng hẹn săn đồ miễn phí).
 */
export function canClaimGiveaway(mannerTemp: number | string): boolean {
  return parseMannerTempCelsius(mannerTemp) >= GIVEAWAY_MIN_MANNER_TEMP_CELSIUS;
}

/**
 * Mức tăng cơ sở khi hoàn tất giao dịch giữa cặp (u, v) với giá P và số giao dịch trước đó c:
 * rawDelta = (0.4 / (1 + 2 * c)) * Math.min(2.0, Math.log(1 + Math.max(P, 20_000) / 50_000))
 */
export function computeBaseDealMannerDelta(
  priorPairCompletedCount: number,
  priceVnd: number
): number {
  const c = Math.max(0, Math.trunc(priorPairCompletedCount));
  const safePrice = Math.max(priceVnd, 20_000);
  const rawDelta =
    (0.4 / (1 + 2 * c)) * Math.min(2.0, Math.log(1 + safePrice / 50_000));
  return roundCelsius(rawDelta);
}

function addUndirectedEdge(
  adj: Map<string, Set<string>>,
  a: string,
  b: string
): void {
  if (a === b) return;
  let setA = adj.get(a);
  if (!setA) {
    setA = new Set<string>();
    adj.set(a, setA);
  }
  setA.add(b);

  let setB = adj.get(b);
  if (!setB) {
    setB = new Set<string>();
    adj.set(b, setB);
  }
  setB.add(a);
}

function addWeightedUndirectedEdge(
  weights: Map<string, Map<string, number>>,
  a: string,
  b: string,
  deltaWeight = 1
): void {
  if (a === b || deltaWeight <= 0) return;
  let mapA = weights.get(a);
  if (!mapA) {
    mapA = new Map<string, number>();
    weights.set(a, mapA);
  }
  mapA.set(b, (mapA.get(b) ?? 0) + deltaWeight);

  let mapB = weights.get(b);
  if (!mapB) {
    mapB = new Map<string, number>();
    weights.set(b, mapB);
  }
  mapB.set(a, (mapB.get(a) ?? 0) + deltaWeight);
}

/**
 * Tìm đường đi ngắn nhất độ dài >= 2 giữa u và v mà KHÔNG dùng cạnh trực tiếp (u, v).
 * Nếu tồn tại, tập đỉnh trên đường đi hợp với {u, v} tạo thành chu trình hạt giống S_0 (>= 3 đỉnh).
 */
function findShortestAlternateCyclePath(
  adj: Map<string, Set<string>>,
  u: string,
  v: string
): string[] | null {
  const parent = new Map<string, string | null>([[u, null]]);
  const queue: Array<{ node: string; dist: number }> = [{ node: u, dist: 0 }];

  while (queue.length > 0) {
    const current = queue.shift()!;
    const neighbors = adj.get(current.node);
    if (!neighbors) continue;

    for (const next of neighbors) {
      if (
        (current.node === u && next === v) ||
        (current.node === v && next === u)
      ) {
        continue;
      }
      if (next === v && current.dist + 1 >= 2) {
        const path: string[] = [v];
        let cur: string | null = current.node;
        while (cur !== null) {
          path.push(cur);
          cur = parent.get(cur) ?? null;
        }
        return path.reverse();
      }
      if (!parent.has(next)) {
        parent.set(next, current.node);
        queue.push({ node: next, dist: current.dist + 1 });
      }
    }
  }
  return null;
}

function computeLocalClusterConductance(params: {
  cluster: ReadonlySet<string>;
  weights: Map<string, Map<string, number>>;
  totalDegreeByUser: Map<string, number>;
}): number {
  let volumeS = 0;
  let internalDoubleEdges = 0;

  for (const node of params.cluster) {
    volumeS += params.totalDegreeByUser.get(node) ?? 0;
    const neighborWeights = params.weights.get(node);
    if (!neighborWeights) continue;
    for (const [nbr, w] of neighborWeights) {
      if (params.cluster.has(nbr)) {
        internalDoubleEdges += w;
      }
    }
  }

  if (volumeS <= 0) {
    return 1;
  }
  const cutEdges = Math.max(0, volumeS - internalDoubleEdges);
  return cutEdges / volumeS;
}

/**
 * Lớp chống Sybil Ring thế hệ 2 — Local Subgraph Conductance Φ(S) < 0.25 (Q8):
 * - Khắc phục triệt để lỗ hổng "Lollipop Sybil Attack" (nhóm 3..8 acc clone cày chéo điểm uy tín
 *   nhưng cố tình mua 1 món đồ lẻ từ sinh viên thật để nối vào đồ thị liên thông lớn > 5 người).
 * - Tính Φ(S) = |∂S| / vol(S) dựa trên bậc giao dịch thực tế trong 30 ngày:
 *   + Vòng Sybil cô lập (|∂S| = 0): Φ(S) = 0.00 < 0.25 -> Chặn 100%.
 *   + Cụm Lollipop (4 clone 5 giao dịch nội bộ + 1 giao dịch vỏ bọc ra ngoài): Φ(S) = 1/11 = 0.091 < 0.25 -> Chặn 100%.
 *   + Tam giác sinh viên thật hoạt động bình thường (mỗi bạn có >= 2 giao dịch ngoài nhóm): Φ(S) = 6/12 = 0.50 >= 0.25 -> Không chặn oan!
 */
export async function detectSybilRingInDb(
  database: TrustQueryableDb,
  params: {
    userU: string;
    userV: string;
    excludeAppointmentId?: string;
    now?: Date;
  }
): Promise<{
  isSybilRing: boolean;
  componentSize: number;
  conductance?: number;
}> {
  const now = params.now ?? new Date();
  const since30d = new Date(
    now.getTime() - SYBIL_RING_WINDOW_DAYS * 24 * 60 * 60 * 1000
  );

  const adj = new Map<string, Set<string>>();
  const weights = new Map<string, Map<string, number>>();
  const seenAppointmentIds = new Set<string>();
  const visitedNodes = new Set<string>([params.userU, params.userV]);
  let frontier = new Set<string>([params.userU, params.userV]);
  let fetchedEdgeCount = 0;

  for (
    let hop = 0;
    hop < SYBIL_RING_MAX_HOPS &&
    frontier.size > 0 &&
    fetchedEdgeCount < SYBIL_RING_EDGE_LIMIT;
    hop += 1
  ) {
    const frontierIds = Array.from(frontier);
    const remainingBudget = SYBIL_RING_EDGE_LIMIT - fetchedEdgeCount;

    const whereClauses = [
      eq(meetupAppointments.status, 'COMPLETED_PASSED'),
      sql`COALESCE(${meetupAppointments.completedAt}, ${meetupAppointments.updatedAt}) >= ${since30d.toISOString()}::timestamptz`,
      or(
        inArray(meetupAppointments.buyerId, frontierIds),
        inArray(meetupAppointments.sellerId, frontierIds)
      ),
    ];
    if (params.excludeAppointmentId) {
      whereClauses.push(ne(meetupAppointments.id, params.excludeAppointmentId));
    }

    const edgeRows = await database
      .select({
        id: meetupAppointments.id,
        buyerId: meetupAppointments.buyerId,
        sellerId: meetupAppointments.sellerId,
      })
      .from(meetupAppointments)
      .where(and(...whereClauses))
      .orderBy(desc(meetupAppointments.createdAt))
      .limit(remainingBudget);

    fetchedEdgeCount += edgeRows.length;

    const nextFrontier = new Set<string>();
    for (const edge of edgeRows) {
      if (seenAppointmentIds.has(edge.id)) continue;
      seenAppointmentIds.add(edge.id);
      addUndirectedEdge(adj, edge.buyerId, edge.sellerId);
      addWeightedUndirectedEdge(weights, edge.buyerId, edge.sellerId, 1);
      if (!visitedNodes.has(edge.buyerId)) {
        visitedNodes.add(edge.buyerId);
        nextFrontier.add(edge.buyerId);
      }
      if (!visitedNodes.has(edge.sellerId)) {
        visitedNodes.add(edge.sellerId);
        nextFrontier.add(edge.sellerId);
      }
    }
    frontier = nextFrontier;
  }

  // 1. Tìm chu trình hạt giống độ dài >= 3 đi qua (u, v)
  const seedCyclePath = findShortestAlternateCyclePath(
    adj,
    params.userU,
    params.userV
  );
  if (
    !seedCyclePath ||
    seedCyclePath.length < 3 ||
    seedCyclePath.length > SYBIL_CLUSTER_MAX_SIZE
  ) {
    return { isSybilRing: false, componentSize: visitedNodes.size };
  }

  // 2. Cộng thêm cạnh giao dịch hiện tại (u, v) vào trọng số đồ thị cục bộ
  addUndirectedEdge(adj, params.userU, params.userV);
  addWeightedUndirectedEdge(weights, params.userU, params.userV, 1);

  // 3. Truy vấn chính xác tổng bậc giao dịch 30 ngày thực tế từ DB cho mọi đỉnh trong lân cận đã duyệt
  const candidateIds = Array.from(visitedNodes);
  const degreeWhere = [
    eq(meetupAppointments.status, 'COMPLETED_PASSED'),
    sql`COALESCE(${meetupAppointments.completedAt}, ${meetupAppointments.updatedAt}) >= ${since30d.toISOString()}::timestamptz`,
    or(
      inArray(meetupAppointments.buyerId, candidateIds),
      inArray(meetupAppointments.sellerId, candidateIds)
    ),
  ];
  if (params.excludeAppointmentId) {
    degreeWhere.push(ne(meetupAppointments.id, params.excludeAppointmentId));
  }

  const allIncidentDeals = await database
    .select({
      buyerId: meetupAppointments.buyerId,
      sellerId: meetupAppointments.sellerId,
    })
    .from(meetupAppointments)
    .where(and(...degreeWhere))
    .limit(2000);

  const totalDegreeByUser = new Map<string, number>();
  for (const deal of allIncidentDeals) {
    if (visitedNodes.has(deal.buyerId)) {
      totalDegreeByUser.set(
        deal.buyerId,
        (totalDegreeByUser.get(deal.buyerId) ?? 0) + 1
      );
    }
    if (visitedNodes.has(deal.sellerId)) {
      totalDegreeByUser.set(
        deal.sellerId,
        (totalDegreeByUser.get(deal.sellerId) ?? 0) + 1
      );
    }
  }
  // Cộng 1 bậc cho cạnh giao dịch hiện tại (u, v)
  totalDegreeByUser.set(
    params.userU,
    (totalDegreeByUser.get(params.userU) ?? 0) + 1
  );
  totalDegreeByUser.set(
    params.userV,
    (totalDegreeByUser.get(params.userV) ?? 0) + 1
  );

  // 4. Tìm cụm cục bộ S (3 <= |S| <= 8) chứa chu trình hạt giống có Độ dẫn Φ(S) thấp nhất
  const cluster = new Set<string>(seedCyclePath);
  let bestPhi = computeLocalClusterConductance({
    cluster,
    weights,
    totalDegreeByUser,
  });
  let bestSize = cluster.size;

  while (cluster.size < SYBIL_CLUSTER_MAX_SIZE) {
    const neighborCandidates = new Set<string>();
    for (const member of cluster) {
      const nbrs = adj.get(member);
      if (!nbrs) continue;
      for (const nbr of nbrs) {
        if (!cluster.has(nbr)) {
          neighborCandidates.add(nbr);
        }
      }
    }
    if (neighborCandidates.size === 0) break;

    let bestCandidate: string | null = null;
    let candidateMinPhi = bestPhi;
    for (const cand of neighborCandidates) {
      // Chỉ kết nạp đỉnh thực sự thuộc lõi biconnected của cụm Sybil:
      // phải nối với >= 2 thành viên khác nhau trong S VÀ >= 50% giao dịch của đỉnh đó nằm trong S
      // (ngăn tuyệt đối việc nuốt nhầm các sinh viên thật ở nhánh ngoài đồ thị).
      const candWeights = weights.get(cand);
      if (!candWeights) continue;
      let distinctPeersInCluster = 0;
      let weightIntoCluster = 0;
      for (const [peer, w] of candWeights) {
        if (cluster.has(peer)) {
          distinctPeersInCluster += 1;
          weightIntoCluster += w;
        }
      }
      const candTotalDeg = totalDegreeByUser.get(cand) ?? 0;
      if (
        distinctPeersInCluster < 2 ||
        candTotalDeg <= 0 ||
        weightIntoCluster * 2 < candTotalDeg
      ) {
        continue;
      }

      cluster.add(cand);
      const phi = computeLocalClusterConductance({
        cluster,
        weights,
        totalDegreeByUser,
      });
      cluster.delete(cand);
      if (phi < candidateMinPhi) {
        candidateMinPhi = phi;
        bestCandidate = cand;
      }
    }

    if (!bestCandidate) break;
    cluster.add(bestCandidate);
    bestPhi = candidateMinPhi;
    bestSize = cluster.size;
  }

  return {
    isSybilRing: bestPhi < SYBIL_CONDUCTANCE_THRESHOLD,
    componentSize: bestSize,
    conductance: Number(bestPhi.toFixed(4)),
  };
}

export interface MannerTempEventOutcome {
  userId: string;
  eventType: TrustEventType;
  deltaCelsius: number;
  resultingTempCelsius: number;
  reason: string | null;
}

async function applyMannerTempMutationInTx(
  tx: TrustQueryableDb,
  params: {
    userId: string;
    counterpartyId?: string | null;
    appointmentId?: string | null;
    eventType: TrustEventType;
    deltaCelsius: number;
    reason: string | null;
    now: Date;
  }
): Promise<MannerTempEventOutcome> {
  const userRows = await tx
    .select({
      id: users.id,
      mannerTempCelsius: users.mannerTempCelsius,
    })
    .from(users)
    .where(eq(users.id, params.userId))
    .limit(1)
    .for('update');

  const currentTemp = parseMannerTempCelsius(userRows[0]?.mannerTempCelsius);
  const cleanDelta = roundCelsius(params.deltaCelsius);
  const nextTemp = clampMannerTempCelsius(currentTemp + cleanDelta);
  const actualDelta = roundCelsius(nextTemp - currentTemp);

  if (actualDelta !== 0) {
    await tx
      .update(users)
      .set({
        mannerTempCelsius: formatNumericCelsius(nextTemp),
        updatedAt: params.now,
      })
      .where(eq(users.id, params.userId));
  }

  await tx.insert(userTrustEvents).values({
    userId: params.userId,
    counterpartyId: params.counterpartyId ?? null,
    appointmentId: params.appointmentId ?? null,
    eventType: params.eventType,
    deltaCelsius: formatNumericCelsius(actualDelta),
    resultingTempCelsius: formatNumericCelsius(nextTemp),
    reason: params.reason,
    createdAt: params.now,
  });

  metric('campass.trust.manner_temp_event', 1, {
    eventType: params.eventType,
    suppressed: params.reason === 'SYBIL_RING_SUPPRESSED' ? 'true' : 'false',
  });

  return {
    userId: params.userId,
    eventType: params.eventType,
    deltaCelsius: actualDelta,
    resultingTempCelsius: nextTemp,
    reason: params.reason,
  };
}

/**
 * Cộng duy nhất 1 lần +1.5°C khi tài khoản hoàn tất xác thực hộp thư .edu.vn.
 */
export async function grantEduVerifiedMannerTempInTx(
  tx: TrustQueryableDb,
  userId: string,
  now: Date = new Date()
): Promise<MannerTempEventOutcome & { alreadyGranted: boolean }> {
  const existing = await tx
    .select({
      id: userTrustEvents.id,
      resultingTempCelsius: userTrustEvents.resultingTempCelsius,
    })
    .from(userTrustEvents)
    .where(
      and(
        eq(userTrustEvents.userId, userId),
        eq(userTrustEvents.eventType, TRUST_EVENT_TYPES.EDU_VERIFIED)
      )
    )
    .limit(1);

  if (existing.length > 0) {
    const userRows = await tx
      .select({ mannerTempCelsius: users.mannerTempCelsius })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);
    return {
      userId,
      eventType: TRUST_EVENT_TYPES.EDU_VERIFIED,
      deltaCelsius: 0,
      resultingTempCelsius: parseMannerTempCelsius(
        userRows[0]?.mannerTempCelsius
      ),
      reason: 'ALREADY_GRANTED',
      alreadyGranted: true,
    };
  }

  const outcome = await applyMannerTempMutationInTx(tx, {
    userId,
    eventType: TRUST_EVENT_TYPES.EDU_VERIFIED,
    deltaCelsius: EDU_VERIFIED_MANNER_TEMP_BONUS,
    reason: 'EDU_VERIFIED_BONUS',
    now,
  });

  return { ...outcome, alreadyGranted: false };
}

/**
 * Cập nhật nhiệt độ uy tín cho cả 2 bên (buyer & seller) khi hoàn tất giao dịch:
 * - Giảm dần theo số lần giao dịch cùng cặp `1 / (1 + 2*c)` và trọng số log giá trị `P`.
 * - Chặn vòng tròn Sybil Ring `A -> B -> C -> A` (<= 5 tài khoản khép kín) -> delta = 0 + `SYBIL_RING_SUPPRESSED`.
 * - Trần tăng tối đa `+2.0°C` / 7 ngày cho mỗi tài khoản.
 */
export async function applyDealCompletedMannerTempInTx(
  tx: TrustQueryableDb,
  params: {
    appointmentId?: string | null;
    buyerId: string;
    sellerId: string;
    priceVnd: number;
    now?: Date;
  }
): Promise<{
  buyer: MannerTempEventOutcome;
  seller: MannerTempEventOutcome;
  sybilRingSuppressed: boolean;
}> {
  const now = params.now ?? new Date();
  const weekAgo = new Date(
    now.getTime() - WEEKLY_CAP_WINDOW_DAYS * 24 * 60 * 60 * 1000
  );

  // 1. Đếm số giao dịch hoàn tất trước đó giữa đúng cặp (buyerId, sellerId)
  const priorPairConditions = [
    eq(meetupAppointments.status, 'COMPLETED_PASSED'),
    or(
      and(
        eq(meetupAppointments.buyerId, params.buyerId),
        eq(meetupAppointments.sellerId, params.sellerId)
      ),
      and(
        eq(meetupAppointments.buyerId, params.sellerId),
        eq(meetupAppointments.sellerId, params.buyerId)
      )
    ),
  ];
  if (params.appointmentId) {
    priorPairConditions.push(ne(meetupAppointments.id, params.appointmentId));
  }

  const [priorCountRows, sybilCheck] = await Promise.all([
    tx
      .select({ c: sql<number>`count(*)::int` })
      .from(meetupAppointments)
      .where(and(...priorPairConditions)),
    detectSybilRingInDb(tx, {
      userU: params.buyerId,
      userV: params.sellerId,
      excludeAppointmentId: params.appointmentId ?? undefined,
      now,
    }),
  ]);

  const priorCount = Number(priorCountRows[0]?.c ?? 0);
  const baseDelta = computeBaseDealMannerDelta(priorCount, params.priceVnd);

  const settleOneSide = async (
    targetUserId: string,
    counterpartyId: string
  ): Promise<MannerTempEventOutcome> => {
    if (sybilCheck.isSybilRing) {
      return applyMannerTempMutationInTx(tx, {
        userId: targetUserId,
        counterpartyId,
        appointmentId: params.appointmentId ?? null,
        eventType: TRUST_EVENT_TYPES.DEAL_COMPLETED,
        deltaCelsius: 0,
        reason: 'SYBIL_RING_SUPPRESSED',
        now,
      });
    }

    // Kiểm tra trần tăng +2.0°C trong 7 ngày gần nhất
    const weeklyRows = await tx
      .select({
        totalPositive: sql<string>`COALESCE(SUM(CASE WHEN ${userTrustEvents.deltaCelsius} > 0 THEN ${userTrustEvents.deltaCelsius} ELSE 0 END), 0)::text`,
      })
      .from(userTrustEvents)
      .where(
        and(
          eq(userTrustEvents.userId, targetUserId),
          eq(userTrustEvents.eventType, TRUST_EVENT_TYPES.DEAL_COMPLETED),
          gte(userTrustEvents.createdAt, weekAgo)
        )
      );

    const weeklySoFar = roundCelsius(Number(weeklyRows[0]?.totalPositive ?? 0));
    const remainingCap = Math.max(
      0,
      roundCelsius(WEEKLY_POSITIVE_DEAL_TEMP_CAP - weeklySoFar)
    );
    const cappedDelta = Math.min(baseDelta, remainingCap);
    const reason =
      cappedDelta === 0 && baseDelta > 0
        ? 'WEEKLY_CAP_REACHED'
        : cappedDelta < baseDelta
          ? 'WEEKLY_CAP_TRIMMED'
          : 'DEAL_COMPLETED';

    return applyMannerTempMutationInTx(tx, {
      userId: targetUserId,
      counterpartyId,
      appointmentId: params.appointmentId ?? null,
      eventType: TRUST_EVENT_TYPES.DEAL_COMPLETED,
      deltaCelsius: cappedDelta,
      reason,
      now,
    });
  };

  // Khóa hàng theo thứ tự ID cố định để tránh deadlock giữa hai giao dịch đồng thời
  const orderedParties: Array<{ target: string; counterparty: string }> =
    params.buyerId < params.sellerId
      ? [
          { target: params.buyerId, counterparty: params.sellerId },
          { target: params.sellerId, counterparty: params.buyerId },
        ]
      : [
          { target: params.sellerId, counterparty: params.buyerId },
          { target: params.buyerId, counterparty: params.sellerId },
        ];

  const firstOutcome = await settleOneSide(
    orderedParties[0]!.target,
    orderedParties[0]!.counterparty
  );
  const secondOutcome = await settleOneSide(
    orderedParties[1]!.target,
    orderedParties[1]!.counterparty
  );

  const buyerOutcome =
    firstOutcome.userId === params.buyerId ? firstOutcome : secondOutcome;
  const sellerOutcome =
    firstOutcome.userId === params.sellerId ? firstOutcome : secondOutcome;

  return {
    buyer: buyerOutcome,
    seller: sellerOutcome,
    sybilRingSuppressed: sybilCheck.isSybilRing,
  };
}

/**
 * Phạt phi đối xứng khi bùng hẹn (NO_SHOW): -2.5°C.
 */
export async function applyNoShowMannerTempPenaltyInTx(
  tx: TrustQueryableDb,
  params: {
    absentUserId: string;
    reporterUserId?: string | null;
    appointmentId?: string | null;
    now?: Date;
  }
): Promise<MannerTempEventOutcome> {
  return applyMannerTempMutationInTx(tx, {
    userId: params.absentUserId,
    counterpartyId: params.reporterUserId ?? null,
    appointmentId: params.appointmentId ?? null,
    eventType: TRUST_EVENT_TYPES.NO_SHOW,
    deltaCelsius: NO_SHOW_MANNER_TEMP_PENALTY,
    reason: 'NO_SHOW_PENALTY',
    now: params.now ?? new Date(),
  });
}

/**
 * Phạt phi đối xứng khi hủy sát giờ:
 * - Mặc định `-0.8°C` (tương thích ngược các bài test đơn vị gọi trực tiếp).
 * - Truyền `deltaCelsius = -0.4` cho vùng `[T-3h, T-1h)` và `-1.5` cho vùng `< T-1h`.
 */
export async function applyLateCancelMannerTempPenaltyInTx(
  tx: TrustQueryableDb,
  params: {
    actorUserId: string;
    counterpartyId?: string | null;
    appointmentId?: string | null;
    deltaCelsius?: number;
    reason?: string;
    now?: Date;
  }
): Promise<MannerTempEventOutcome> {
  return applyMannerTempMutationInTx(tx, {
    userId: params.actorUserId,
    counterpartyId: params.counterpartyId ?? null,
    appointmentId: params.appointmentId ?? null,
    eventType: TRUST_EVENT_TYPES.LATE_CANCEL,
    deltaCelsius: params.deltaCelsius ?? LATE_CANCEL_MANNER_TEMP_PENALTY,
    reason: params.reason ?? 'LATE_CANCEL_UNDER_2H',
    now: params.now ?? new Date(),
  });
}

export async function grantEduVerifiedMannerTemp(
  userId: string,
  database: AppDatabase = db,
  now: Date = new Date()
) {
  return database.transaction((tx) =>
    grantEduVerifiedMannerTempInTx(tx, userId, now)
  );
}

export async function applyDealCompletedMannerTemp(
  params: {
    appointmentId?: string | null;
    buyerId: string;
    sellerId: string;
    priceVnd: number;
    now?: Date;
  },
  database: AppDatabase = db
) {
  return database.transaction((tx) =>
    applyDealCompletedMannerTempInTx(tx, params)
  );
}

export async function applyNoShowMannerTempPenalty(
  params: {
    absentUserId: string;
    reporterUserId?: string | null;
    appointmentId?: string | null;
    now?: Date;
  },
  database: AppDatabase = db
) {
  return database.transaction((tx) =>
    applyNoShowMannerTempPenaltyInTx(tx, params)
  );
}

export async function applyLateCancelMannerTempPenalty(
  params: {
    actorUserId: string;
    counterpartyId?: string | null;
    appointmentId?: string | null;
    now?: Date;
  },
  database: AppDatabase = db
) {
  return database.transaction((tx) =>
    applyLateCancelMannerTempPenaltyInTx(tx, params)
  );
}
