import 'server-only';

import crypto from 'node:crypto';
import { and, asc, eq, inArray, lt, ne, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db, extractQueryRows, type AppDatabase } from '@/db';
import { ensureDatabaseReady } from '@/db/ensure-ready';
import { mediaAssets, type MediaAssetStatus } from '@/db/schema';
import {
  buildUserMediaStorageKey,
  defaultMediaStorageAdapter,
  type MediaStorageAdapter,
} from '@/modules/media/storage';
import { sanitizeWebpRiffBuffer } from '@/modules/media/webp-riff-sanitizer';
import { generateWebpCardVariantIfBeneficial } from '@/modules/media/webp-thumbnail';
import { enqueueOutboxEvent, OUTBOX_TOPICS } from '@/lib/outbox';
import { actionErr, actionOk, type ActionResult } from '@/types/actions';

export type MediaEntityType =
  | 'LISTING'
  | 'BUNDLE'
  | 'USER_AVATAR'
  | 'CHAT_MESSAGE'
  | 'APPOINTMENT_CHECKIN';

export type MediaDbTransaction = Parameters<
  Parameters<AppDatabase['transaction']>[0]
>[0];
export type MediaQueryableDb = AppDatabase | MediaDbTransaction;

export const STALE_STAGED_MEDIA_BATCH_LIMIT = 50;
export const STALE_STAGED_MEDIA_TTL_HOURS = 24;

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const cleanupOrphanedDraftImagesSchema = z
  .array(
    z
      .string()
      .trim()
      .min(1)
      .max(255)
      .regex(/^[A-Za-z0-9:._/-]+$/, 'Mã tệp ảnh không hợp lệ')
  )
  .max(10, 'Mỗi lần chỉ dọn tối đa 10 tệp nháp');

export interface StagedMediaAssetDto {
  assetId: string;
  url: string;
  storageKey: string;
  byteSize: number;
  width: number | null;
  height: number | null;
}

export interface MediaAssetReference {
  assetId?: string;
  storageKey?: string;
}

export interface VerifiedMediaAssetRow {
  id: string;
  ownerId: string;
  storageKey: string;
  publicUrl: string | null;
  byteSize: number;
  width: number | null;
  height: number | null;
  status: MediaAssetStatus;
  attachedEntityType?: string | null;
  attachedEntityId?: string | null;
}

function buildRefPredicate(refs: {
  uuidIds: string[];
  storageKeys: string[];
}) {
  if (refs.uuidIds.length > 0 && refs.storageKeys.length > 0) {
    return or(
      inArray(mediaAssets.id, refs.uuidIds),
      inArray(mediaAssets.storageKey, refs.storageKeys)
    );
  }
  if (refs.uuidIds.length > 0) {
    return inArray(mediaAssets.id, refs.uuidIds);
  }
  if (refs.storageKeys.length > 0) {
    return inArray(mediaAssets.storageKey, refs.storageKeys);
  }
  return undefined;
}

function partitionRawRefs(rawRefs: string[]): {
  uniqueRefs: string[];
  uuidIds: string[];
  storageKeys: string[];
} {
  const uniqueRefs = Array.from(
    new Set(rawRefs.map((ref) => ref.trim()).filter((ref) => ref.length > 0))
  );
  const uuidIds: string[] = [];
  const storageKeys: string[] = [];

  for (const ref of uniqueRefs) {
    if (UUID_REGEX.test(ref)) {
      uuidIds.push(ref);
    } else {
      storageKeys.push(ref);
    }
  }

  return { uniqueRefs, uuidIds, storageKeys };
}

/**
 * Chuyển đổi tham chiếu ảnh bất kỳ (`assetId`, `storageKey`, hoặc `fileId` cũ)
 * thành cặp định danh chuẩn hóa để tra cứu có Index trên `media_assets`.
 */
export function normalizeMediaReference(input: {
  assetId?: string | null;
  storageKey?: string | null;
  fileId?: string | null;
}): MediaAssetReference | null {
  const assetId = input.assetId?.trim() || undefined;
  const storageKey = input.storageKey?.trim() || undefined;

  if (assetId || storageKey) {
    return { assetId, storageKey };
  }

  const fileId = input.fileId?.trim();
  if (!fileId) {
    return null;
  }

  if (UUID_REGEX.test(fileId)) {
    return { assetId: fileId };
  }
  return { storageKey: fileId };
}

/**
 * Pipeline Zero-Trust Server Upload:
 * 1. Lọc nhị phân WebP RIFF (`sanitizeWebpRiffBuffer`) — cắt sạch 100% EXIF/XMP & chặn file lỗi/quá 512KB.
 * 2. Khóa cứng khóa lưu trữ theo đúng chủ sở hữu: `users/${ownerId}/${assetId}.webp`.
 * 3. Đẩy buffer đã sạch lên storage adapter.
 * 4. Ghi nhận bản ghi `STAGED` vào `media_assets` (hoàn tác storage nếu DB insert lỗi).
 */
export async function stageUploadedWebpMediaForUser(params: {
  ownerId: string;
  rawBytes: Uint8Array;
  database?: AppDatabase;
  storageAdapter?: MediaStorageAdapter;
}): Promise<StagedMediaAssetDto> {
  const database = params.database ?? db;
  if (database === db) {
    await ensureDatabaseReady();
  }
  const storageAdapter = params.storageAdapter ?? defaultMediaStorageAdapter;

  const { sanitized, width, height } = sanitizeWebpRiffBuffer(params.rawBytes);
  const cardVariantBuffer = await generateWebpCardVariantIfBeneficial(
    sanitized,
    { width, height }
  );
  const assetId = crypto.randomUUID();
  const baseStorageKey = buildUserMediaStorageKey(params.ownerId, assetId);

  const uploaded = await storageAdapter.uploadWebp({
    buffer: sanitized,
    storageKey: baseStorageKey,
    assetId,
    ownerId: params.ownerId,
    cardVariantBuffer,
  });
  const storedKey = uploaded.storageKey || baseStorageKey;

  try {
    await database.insert(mediaAssets).values({
      id: assetId,
      ownerId: params.ownerId,
      provider: uploaded.provider,
      storageKey: storedKey,
      publicUrl: uploaded.url,
      byteSize: sanitized.byteLength,
      mimeType: 'image/webp',
      width,
      height,
      exifStripped: true,
      status: 'STAGED',
    });
  } catch (error) {
    await storageAdapter
      .deleteByStorageKeys([storedKey])
      .catch(() => undefined);
    throw error;
  }

  return {
    assetId,
    url: uploaded.url,
    storageKey: storedKey,
    byteSize: sanitized.byteLength,
    width,
    height,
  };
}

/**
 * Khóa Quyền Sở Hữu & Chống IDOR 100% khi gắn ảnh vào Tin đăng (`LISTING`) hoặc Ảnh đại diện (`USER_AVATAR`):
 * - Bắt buộc mọi `assetId` / `storageKey` đều tồn tại trong `media_assets` với `owner_id === actorUserId`
 *   và `status IN ('STAGED', 'ATTACHED')`.
 * - Nếu bất kỳ tệp nào không tồn tại, thuộc người khác, hoặc đã bị gỡ (`PENDING_DELETE`/`DELETED`) -> trả `FORBIDDEN`.
 * - Chuyển toàn bộ ảnh hợp lệ sang `ATTACHED` kèm `attached_entity_type` & `attached_entity_id`.
 */
export async function verifyAndAttachMediaAssetsInTx(
  database: MediaQueryableDb,
  params: {
    actorUserId: string;
    entityType: MediaEntityType;
    entityId: string;
    refs: MediaAssetReference[];
  }
): Promise<ActionResult<{ assets: VerifiedMediaAssetRow[] }>> {
  if (params.refs.length === 0) {
    return actionOk({ assets: [] });
  }

  const uuidIds = new Set<string>();
  const storageKeys = new Set<string>();

  for (const ref of params.refs) {
    if (!ref.assetId && !ref.storageKey) {
      return actionErr(
        'FORBIDDEN',
        'Ảnh đính kèm thiếu mã định danh hợp lệ.'
      );
    }
    if (ref.assetId) {
      if (!UUID_REGEX.test(ref.assetId)) {
        return actionErr('FORBIDDEN', 'Mã định danh ảnh không hợp lệ.');
      }
      uuidIds.add(ref.assetId);
    }
    if (ref.storageKey) {
      storageKeys.add(ref.storageKey);
    }
  }

  const predicate = buildRefPredicate({
    uuidIds: Array.from(uuidIds),
    storageKeys: Array.from(storageKeys),
  });

  if (!predicate) {
    return actionErr('FORBIDDEN', 'Ảnh đính kèm không hợp lệ.');
  }

  const rows = await database
    .select({
      id: mediaAssets.id,
      ownerId: mediaAssets.ownerId,
      storageKey: mediaAssets.storageKey,
      publicUrl: mediaAssets.publicUrl,
      byteSize: mediaAssets.byteSize,
      width: mediaAssets.width,
      height: mediaAssets.height,
      status: mediaAssets.status,
      attachedEntityType: mediaAssets.attachedEntityType,
      attachedEntityId: mediaAssets.attachedEntityId,
    })
    .from(mediaAssets)
    .where(predicate)
    .for('update');

  const byId = new Map<string, VerifiedMediaAssetRow>();
  const byStorageKey = new Map<string, VerifiedMediaAssetRow>();
  for (const row of rows) {
    byId.set(row.id, row);
    byStorageKey.set(row.storageKey, row);
  }

  const resolvedOrdered: VerifiedMediaAssetRow[] = [];
  const attachIds = new Set<string>();

  for (const ref of params.refs) {
    let matched: VerifiedMediaAssetRow | undefined;

    if (ref.assetId && ref.storageKey) {
      const fromId = byId.get(ref.assetId);
      if (!fromId || fromId.storageKey !== ref.storageKey) {
        return actionErr(
          'FORBIDDEN',
          'Ảnh đính kèm không khớp với bản ghi đã tải lên của bạn.'
        );
      }
      matched = fromId;
    } else if (ref.assetId) {
      matched = byId.get(ref.assetId);
    } else if (ref.storageKey) {
      matched = byStorageKey.get(ref.storageKey);
    }

    if (!matched) {
      return actionErr(
        'FORBIDDEN',
        'Ảnh không tồn tại hoặc không thuộc quyền sở hữu của bạn.'
      );
    }

    if (matched.ownerId !== params.actorUserId) {
      return actionErr(
        'FORBIDDEN',
        'Bạn không có quyền sử dụng ảnh thuộc tài khoản khác.'
      );
    }

    const isStaged = matched.status === 'STAGED';
    const isSameAttachedEntity =
      matched.status === 'ATTACHED' &&
      matched.attachedEntityType === params.entityType &&
      matched.attachedEntityId === params.entityId;

    if (!isStaged && !isSameAttachedEntity) {
      if (matched.status === 'ATTACHED') {
        return actionErr(
          'FORBIDDEN',
          'Ảnh này đã được đính kèm với một tin đăng khác. Vui lòng không dùng chung một bản ghi ảnh cho nhiều tin đăng.'
        );
      }
      return actionErr(
        'FORBIDDEN',
        'Ảnh này đã bị gỡ bỏ hoặc không còn khả dụng để đính kèm.'
      );
    }

    resolvedOrdered.push(matched);
    attachIds.add(matched.id);
  }

  const updated = await database
    .update(mediaAssets)
    .set({
      status: 'ATTACHED',
      attachedEntityType: params.entityType,
      attachedEntityId: params.entityId,
    })
    .where(
      and(
        eq(mediaAssets.ownerId, params.actorUserId),
        inArray(mediaAssets.id, Array.from(attachIds)),
        or(
          eq(mediaAssets.status, 'STAGED'),
          and(
            eq(mediaAssets.status, 'ATTACHED'),
            eq(mediaAssets.attachedEntityType, params.entityType),
            eq(mediaAssets.attachedEntityId, params.entityId)
          )
        )
      )
    )
    .returning({ id: mediaAssets.id });

  if (updated.length !== attachIds.size) {
    return actionErr(
      'FORBIDDEN',
      'Không thể xác minh quyền sở hữu ảnh đính kèm.'
    );
  }

  return actionOk({
    assets: resolvedOrdered.map((asset) => ({
      ...asset,
      status: 'ATTACHED',
    })),
  });
}

/**
 * Chuyển các ảnh thuộc `owner_id === actorUserId` sang `PENDING_DELETE` khi xóa ảnh hoặc gỡ tin.
 * Nếu bất kỳ tham chiếu nào thuộc người dùng khác -> từ chối `FORBIDDEN` (chống IDOR).
 */
export async function markMediaAssetsPendingDeleteForUser(
  actorUserId: string,
  rawRefs: string[],
  database: MediaQueryableDb = db,
  now: Date = new Date()
): Promise<
  ActionResult<{
    markedCount: number;
    markedAssets: Array<{ id: string; storageKey: string }>;
  }>
> {
  const parsed = cleanupOrphanedDraftImagesSchema.safeParse(rawRefs);
  if (!parsed.success) {
    return actionErr(
      'VALIDATION_ERROR',
      parsed.error.issues[0]?.message ?? 'Danh sách tệp ảnh không hợp lệ.'
    );
  }

  const { uniqueRefs, uuidIds, storageKeys } = partitionRawRefs(parsed.data);
  if (uniqueRefs.length === 0) {
    return actionOk({ markedCount: 0, markedAssets: [] });
  }

  const refPredicate = buildRefPredicate({ uuidIds, storageKeys });
  if (!refPredicate) {
    return actionOk({ markedCount: 0, markedAssets: [] });
  }

  const foreignRows = await database
    .select({ id: mediaAssets.id })
    .from(mediaAssets)
    .where(and(refPredicate, ne(mediaAssets.ownerId, actorUserId)))
    .limit(1);

  if (foreignRows.length > 0) {
    return actionErr(
      'FORBIDDEN',
      'Bạn không có quyền xóa ảnh thuộc tài khoản khác.'
    );
  }

  const updated = await database
    .update(mediaAssets)
    .set({
      status: 'PENDING_DELETE',
      deletedAt: now,
    })
    .where(
      and(
        eq(mediaAssets.ownerId, actorUserId),
        refPredicate,
        inArray(mediaAssets.status, ['STAGED', 'ATTACHED'])
      )
    )
    .returning({
      id: mediaAssets.id,
      storageKey: mediaAssets.storageKey,
    });

  return actionOk({ markedCount: updated.length, markedAssets: updated });
}

/**
 * Chuyển toàn bộ ảnh gắn với 1 thực thể (ví dụ `LISTING` khi gỡ tin hoặc `USER_AVATAR` khi đổi ảnh đại diện)
 * thuộc đúng `actorUserId` sang `PENDING_DELETE` trong cùng transaction.
 */
export async function markEntityMediaPendingDeleteInTx(
  database: MediaQueryableDb,
  params: {
    actorUserId: string;
    entityType: MediaEntityType;
    entityId: string;
    extraRefs?: string[];
    now?: Date;
  }
): Promise<{
  markedIds: string[];
  markedStorageKeys: string[];
  markedAssets: Array<{ id: string; storageKey: string }>;
}> {
  const now = params.now ?? new Date();
  const { uuidIds, storageKeys } = partitionRawRefs(params.extraRefs ?? []);
  const extraPredicate = buildRefPredicate({ uuidIds, storageKeys });

  const entityPredicate = and(
    eq(mediaAssets.attachedEntityType, params.entityType),
    eq(mediaAssets.attachedEntityId, params.entityId)
  );

  const matchPredicate = extraPredicate
    ? or(entityPredicate, extraPredicate)
    : entityPredicate;

  const updated = await database
    .update(mediaAssets)
    .set({
      status: 'PENDING_DELETE',
      deletedAt: now,
    })
    .where(
      and(
        eq(mediaAssets.ownerId, params.actorUserId),
        inArray(mediaAssets.status, ['STAGED', 'ATTACHED']),
        matchPredicate
      )
    )
    .returning({
      id: mediaAssets.id,
      storageKey: mediaAssets.storageKey,
    });

  return {
    markedIds: updated.map((r) => r.id),
    markedStorageKeys: updated.map((r) => r.storageKey),
    markedAssets: updated,
  };
}

/**
 * Dọn tệp ảnh nháp (`STAGED`) khi chính chủ hủy nháp:
 * - Xóa 100% Full-Table Scan trên `listings` & `users`.
 * - Truy vấn trực tiếp có Index trên `media_assets` (`owner_id = $1 AND status = 'STAGED' AND id = ANY($2)`).
 * - Chặn tuyệt đối IDOR (`FORBIDDEN`) nếu yêu cầu chứa `assetId`/`storageKey` thuộc tài khoản khác.
 */
export async function cleanupOrphanedDraftImagesForUser(
  actorUserId: string,
  rawFileIds: string[],
  database: AppDatabase = db,
  storageAdapter: MediaStorageAdapter = defaultMediaStorageAdapter
): Promise<ActionResult<{ deletedCount: number }>> {
  const parsed = cleanupOrphanedDraftImagesSchema.safeParse(rawFileIds);
  if (!parsed.success) {
    return actionErr(
      'VALIDATION_ERROR',
      parsed.error.issues[0]?.message ?? 'Danh sách tệp ảnh không hợp lệ.'
    );
  }

  const { uniqueRefs, uuidIds, storageKeys } = partitionRawRefs(parsed.data);
  if (uniqueRefs.length === 0) {
    return actionOk({ deletedCount: 0 });
  }

  const refPredicate = buildRefPredicate({ uuidIds, storageKeys });
  if (!refPredicate) {
    return actionOk({ deletedCount: 0 });
  }

  const ownStagedRows = await database
    .select({
      id: mediaAssets.id,
      storageKey: mediaAssets.storageKey,
    })
    .from(mediaAssets)
    .where(
      and(
        eq(mediaAssets.ownerId, actorUserId),
        eq(mediaAssets.status, 'STAGED'),
        refPredicate
      )
    )
    .limit(10);

  // Chặn IDOR nếu có bất kỳ tài nguyên nào thuộc người dùng khác trong danh sách yêu cầu
  if (ownStagedRows.length < uniqueRefs.length) {
    const foreignRows = await database
      .select({ id: mediaAssets.id })
      .from(mediaAssets)
      .where(and(refPredicate, ne(mediaAssets.ownerId, actorUserId)))
      .limit(1);

    if (foreignRows.length > 0) {
      return actionErr(
        'FORBIDDEN',
        'Bạn không có quyền xóa tệp ảnh thuộc tài khoản khác.'
      );
    }
  }

  if (ownStagedRows.length === 0) {
    return actionOk({ deletedCount: 0 });
  }

  const now = new Date();
  const claimed = await database
    .update(mediaAssets)
    .set({
      status: 'PENDING_DELETE',
      deletedAt: now,
    })
    .where(
      and(
        eq(mediaAssets.ownerId, actorUserId),
        eq(mediaAssets.status, 'STAGED'),
        inArray(
          mediaAssets.id,
          ownStagedRows.map((r) => r.id)
        )
      )
    )
    .returning({
      id: mediaAssets.id,
      storageKey: mediaAssets.storageKey,
    });

  if (claimed.length === 0) {
    return actionOk({ deletedCount: 0 });
  }

  await storageAdapter.deleteByStorageKeys(claimed.map((r) => r.storageKey));

  await database
    .update(mediaAssets)
    .set({
      status: 'DELETED',
      deletedAt: now,
    })
    .where(
      and(
        eq(mediaAssets.ownerId, actorUserId),
        eq(mediaAssets.status, 'PENDING_DELETE'),
        inArray(
          mediaAssets.id,
          claimed.map((r) => r.id)
        )
      )
    );

  return actionOk({ deletedCount: claimed.length });
}

/**
 * Dọn định kỳ tệp nháp `STAGED` quá 24 giờ có giới hạn lô `LIMIT <= 50`:
 * - Khai thác trực tiếp partial index `idx_media_assets_gc_queue (created_at ASC) WHERE status IN ('STAGED', 'PENDING_DELETE')`.
 * - Tuyệt đối không chạm vào các bản ghi `ATTACHED`.
 */
export async function cleanupStaleStagedMediaAssets(options?: {
  database?: AppDatabase;
  now?: Date;
  limit?: number;
  storageAdapter?: MediaStorageAdapter;
}): Promise<{
  processedCount: number;
  deletedCount: number;
  processedIds: string[];
}> {
  const database = options?.database ?? db;
  if (database === db) {
    await ensureDatabaseReady();
  }
  const now = options?.now ?? new Date();
  const storageAdapter = options?.storageAdapter ?? defaultMediaStorageAdapter;
  const effectiveLimit = Math.min(
    Math.max(1, Math.trunc(options?.limit ?? STALE_STAGED_MEDIA_BATCH_LIMIT)),
    STALE_STAGED_MEDIA_BATCH_LIMIT
  );

  const cutoff = new Date(
    now.getTime() - STALE_STAGED_MEDIA_TTL_HOURS * 60 * 60 * 1000
  );

  const staleCandidates = await database
    .select({
      id: mediaAssets.id,
      storageKey: mediaAssets.storageKey,
    })
    .from(mediaAssets)
    .where(
      and(eq(mediaAssets.status, 'STAGED'), lt(mediaAssets.createdAt, cutoff))
    )
    .orderBy(asc(mediaAssets.createdAt))
    .limit(effectiveLimit);

  if (staleCandidates.length === 0) {
    return { processedCount: 0, deletedCount: 0, processedIds: [] };
  }

  const claimed = await database
    .update(mediaAssets)
    .set({
      status: 'PENDING_DELETE',
      deletedAt: now,
    })
    .where(
      and(
        eq(mediaAssets.status, 'STAGED'),
        inArray(
          mediaAssets.id,
          staleCandidates.map((r) => r.id)
        )
      )
    )
    .returning({
      id: mediaAssets.id,
      storageKey: mediaAssets.storageKey,
    });

  if (claimed.length === 0) {
    return { processedCount: 0, deletedCount: 0, processedIds: [] };
  }

  await storageAdapter.deleteByStorageKeys(claimed.map((r) => r.storageKey));

  await database
    .update(mediaAssets)
    .set({
      status: 'DELETED',
      deletedAt: now,
    })
    .where(
      and(
        eq(mediaAssets.status, 'PENDING_DELETE'),
        inArray(
          mediaAssets.id,
          claimed.map((r) => r.id)
        )
      )
    );

  return {
    processedCount: claimed.length,
    deletedCount: claimed.length,
    processedIds: claimed.map((r) => r.id),
  };
}

/**
 * Gom tối đa 50 `media_assets` đang ở trạng thái `PENDING_DELETE` hoặc `STAGED` quá 24 giờ
 * vào bảng `outbox_events` (`MEDIA_STORAGE_PURGE`, lũy đẳng theo `idempotency_key = 'media-purge:<id>'`).
 * Tuyệt đối KHÔNG gọi HTTP xóa storage bên trong DB Transaction.
 */
export async function enqueuePendingAndStaleMediaPurgeToOutbox(options?: {
  database?: AppDatabase;
  now?: Date;
  limit?: number;
}): Promise<{
  sweptCount: number;
  enqueuedCount: number;
  assetIds: string[];
}> {
  const database = options?.database ?? db;
  if (database === db) {
    await ensureDatabaseReady();
  }
  const now = options?.now ?? new Date();
  const effectiveLimit = Math.min(
    Math.max(1, Math.trunc(options?.limit ?? STALE_STAGED_MEDIA_BATCH_LIMIT)),
    STALE_STAGED_MEDIA_BATCH_LIMIT
  );

  const cutoff = new Date(
    now.getTime() - STALE_STAGED_MEDIA_TTL_HOURS * 60 * 60 * 1000
  );

  return database.transaction(async (tx) => {
    const rawResult = await tx.execute(sql`
      SELECT m.id, m.storage_key, m.status
      FROM media_assets m
      WHERE (
        m.status = 'PENDING_DELETE'
        OR (m.status = 'STAGED' AND m.created_at < ${cutoff})
      )
      AND NOT EXISTS (
        SELECT 1
        FROM outbox_events o
        WHERE o.idempotency_key = 'media-purge:' || m.id::text
      )
      ORDER BY m.created_at ASC
      LIMIT ${effectiveLimit}
    `);

    const candidates = extractQueryRows<{
      id: string;
      storage_key: string;
      status: MediaAssetStatus;
    }>(rawResult);

    if (candidates.length === 0) {
      return { sweptCount: 0, enqueuedCount: 0, assetIds: [] };
    }

    const staleStagedIds = candidates
      .filter((row) => row.status === 'STAGED')
      .map((row) => row.id);

    if (staleStagedIds.length > 0) {
      await tx
        .update(mediaAssets)
        .set({
          status: 'PENDING_DELETE',
          deletedAt: now,
        })
        .where(
          and(
            eq(mediaAssets.status, 'STAGED'),
            inArray(mediaAssets.id, staleStagedIds)
          )
        );
    }

    let enqueuedCount = 0;
    const assetIds: string[] = [];

    for (const candidate of candidates) {
      const res = await enqueueOutboxEvent(tx, {
        topic: OUTBOX_TOPICS.MEDIA_STORAGE_PURGE,
        aggregateId: candidate.id,
        idempotencyKey: `media-purge:${candidate.id}`,
        payload: {
          assetId: candidate.id,
          storageKey: candidate.storage_key,
        },
      });
      if (res.enqueued) {
        enqueuedCount += 1;
      }
      assetIds.push(candidate.id);
    }

    return {
      sweptCount: candidates.length,
      enqueuedCount,
      assetIds,
    };
  });
}
