import crypto from 'node:crypto';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { extractQueryRows, type AppDatabase } from '@/db';
import { actionErr, type ActionResult } from '@/types/actions';

export const DEFAULT_IDEMPOTENCY_TTL_SECONDS = 900;

export const IDEMPOTENCY_CONFLICT_MESSAGE =
  'Thao tác này đang được xử lý hoặc đã hoàn tất, vui lòng không bấm lặp lại.';

export const optionalIdempotencyKeySchema = z
  .string()
  .trim()
  .min(8, 'Idempotency key tối thiểu 8 ký tự.')
  .max(128, 'Idempotency key tối đa 128 ký tự.')
  .optional();

export type WithOptionalIdempotencyKey<T> = T & {
  idempotencyKey?: string | undefined;
};

export type IdempotencySqlExecutor = Pick<AppDatabase, 'execute'>;
export type AppTransaction = Parameters<
  Parameters<AppDatabase['transaction']>[0]
>[0];

export interface ClaimTransactionalIdempotencyParams {
  scope: string;
  userId: string;
  idempotencyKey?: string | null | undefined;
  ttlSeconds?: number;
  now?: Date;
}

export interface ClaimTransactionalIdempotencyResult {
  claimed: boolean;
  storageKey: string | null;
}

export function buildIdempotencyStorageKey(params: {
  scope: string;
  userId: string;
  idempotencyKey: string;
}): string {
  const digestHex = crypto
    .createHash('sha256')
    .update(
      `${params.scope}:${params.userId}:${params.idempotencyKey.trim()}`,
      'utf8'
    )
    .digest('hex');
  return `idem:v1:${params.scope}:${digestHex.slice(0, 40)}`;
}

/**
 * Claim khóa Idempotency nguyên tử `$0` ngay trên bảng `public.rate_limits` bên trong `tx` của nghiệp vụ:
 * - Không truyền `idempotencyKey` (undefined / chuỗi rỗng): trả `{ claimed: true }` để tương thích ngược 100%.
 * - Khóa mới hoặc đã hết hạn `reset_at <= now`: ghi `count = 1` -> `{ claimed: true }`.
 * - Khóa đang còn hạn và đã claim trước đó (`count > 1`): trả `{ claimed: false }`.
 * - Được `campass_nightly_cleanup()` tự động dọn rác khi quá `reset_at`, không sinh bảng thứ 27.
 */
export async function claimTransactionalIdempotencyKey(
  tx: IdempotencySqlExecutor,
  params: ClaimTransactionalIdempotencyParams
): Promise<ClaimTransactionalIdempotencyResult> {
  const trimmedKey = params.idempotencyKey?.trim() ?? '';
  if (trimmedKey.length === 0) {
    return {
      claimed: true,
      storageKey: null,
    };
  }

  const now = params.now ?? new Date();
  const ttlSeconds = Math.max(
    1,
    Math.trunc(params.ttlSeconds ?? DEFAULT_IDEMPOTENCY_TTL_SECONDS)
  );
  const nextResetAt = new Date(now.getTime() + ttlSeconds * 1000);
  const storageKey = buildIdempotencyStorageKey({
    scope: params.scope,
    userId: params.userId,
    idempotencyKey: trimmedKey,
  });

  const nowIso = now.toISOString();
  const nextResetIso = nextResetAt.toISOString();

  const queryResult = await tx.execute(sql`
    INSERT INTO public.rate_limits (key, count, reset_at)
    VALUES (${storageKey}, 1, ${nextResetIso}::timestamptz)
    ON CONFLICT (key) DO UPDATE
    SET
      count = CASE
        WHEN public.rate_limits.reset_at <= ${nowIso}::timestamptz THEN 1
        ELSE public.rate_limits.count + 1
      END,
      reset_at = CASE
        WHEN public.rate_limits.reset_at <= ${nowIso}::timestamptz THEN ${nextResetIso}::timestamptz
        ELSE public.rate_limits.reset_at
      END
    RETURNING count
  `);

  const rows = extractQueryRows<{ count: number | string }>(queryResult);
  const currentCount = Number(rows[0]?.count ?? 1);

  return {
    claimed: currentCount === 1,
    storageKey,
  };
}

class IdempotencyRollbackCarrier extends Error {
  readonly actionResult: ActionResult<unknown>;

  constructor(actionResult: ActionResult<unknown>) {
    super('IDEMPOTENCY_TX_ROLLBACK');
    this.actionResult = actionResult;
  }
}

/**
 * Thực thi nghiệp vụ bên trong `database.transaction` kèm claim khóa Idempotency:
 * - Nếu trùng khóa đang còn hạn -> rollback thao tác tăng `count` và trả `CONFLICT`.
 * - Nếu `work(tx)` trả `actionErr` hoặc ném ngoại lệ -> PostgreSQL thực thi `ROLLBACK` thật sự,
 *   tự động nhả khóa `rate_limits` để người dùng sửa lỗi và gửi lại được ngay!
 */
export async function runWithTransactionalIdempotency<T>(
  database: AppDatabase,
  params: ClaimTransactionalIdempotencyParams,
  work: (tx: AppTransaction) => Promise<ActionResult<T>>
): Promise<ActionResult<T>> {
  const trimmedKey = params.idempotencyKey?.trim() ?? '';
  if (trimmedKey.length === 0) {
    return database.transaction(async (tx) => work(tx));
  }

  try {
    return await database.transaction(async (tx) => {
      const claim = await claimTransactionalIdempotencyKey(tx, params);
      if (!claim.claimed) {
        throw new IdempotencyRollbackCarrier(
          actionErr('CONFLICT', IDEMPOTENCY_CONFLICT_MESSAGE)
        );
      }

      const outcome = await work(tx);
      if (!outcome.ok) {
        throw new IdempotencyRollbackCarrier(outcome);
      }

      return outcome;
    });
  } catch (error) {
    if (error instanceof IdempotencyRollbackCarrier) {
      return error.actionResult as ActionResult<T>;
    }
    throw error;
  }
}

/**
 * Bọc một Zod Schema sẵn có (kể cả `.strict()` hoặc `.refine()`) với trường tùy chọn `idempotencyKey?: string`
 * hoàn toàn tương thích ngược và `0 any`.
 */
export function withOptionalIdempotencyKey<TSchema extends z.ZodTypeAny>(
  baseSchema: TSchema
): z.ZodType<
  WithOptionalIdempotencyKey<z.output<TSchema>>,
  z.ZodTypeDef,
  WithOptionalIdempotencyKey<z.input<TSchema>>
> {
  return z.unknown().transform((raw, ctx) => {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      const baseParsed = baseSchema.safeParse(raw);
      if (!baseParsed.success) {
        for (const issue of baseParsed.error.issues) {
          ctx.addIssue(issue);
        }
        return z.NEVER;
      }
      return baseParsed.data as WithOptionalIdempotencyKey<z.output<TSchema>>;
    }

    const record = raw as Record<string, unknown>;
    const { idempotencyKey: rawIdemKey, ...rest } = record;

    const idemParsed = optionalIdempotencyKeySchema.safeParse(rawIdemKey);
    if (!idemParsed.success) {
      for (const issue of idemParsed.error.issues) {
        ctx.addIssue({
          ...issue,
          path: ['idempotencyKey', ...issue.path],
        });
      }
      return z.NEVER;
    }

    const baseParsed = baseSchema.safeParse(rest);
    if (!baseParsed.success) {
      for (const issue of baseParsed.error.issues) {
        ctx.addIssue(issue);
      }
      return z.NEVER;
    }

    const out = baseParsed.data as Record<string, unknown>;
    return (
      idemParsed.data !== undefined
        ? { ...out, idempotencyKey: idemParsed.data }
        : out
    ) as WithOptionalIdempotencyKey<z.output<TSchema>>;
  }) as unknown as z.ZodType<
    WithOptionalIdempotencyKey<z.output<TSchema>>,
    z.ZodTypeDef,
    WithOptionalIdempotencyKey<z.input<TSchema>>
  >;
}
