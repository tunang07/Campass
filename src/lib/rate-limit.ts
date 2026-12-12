import { eq } from 'drizzle-orm';
import { ensureDatabaseReady } from '@/db/ensure-ready';
import { db, type AppDatabase } from '@/db';
import { rateLimits } from '@/db/schema';

export interface RateLimitCheckResult {
  allowed: boolean;
  remaining: number;
  resetAt: Date;
}

/**
 * Component [5] Caching & Rate Limit Service Adapter:
 * Giai đoạn MVP (< 1.000 users): Dùng bảng nhẹ `rate_limits` trong PostgreSQL.
 * Scale-out (> 10.000 users): Thay Adapter sang Upstash Redis Sliding Window mà không sửa Server Action.
 */
export async function consumeRateLimit(params: {
  key: string;
  limit: number;
  windowSeconds: number;
  database?: AppDatabase;
  now?: Date;
}): Promise<RateLimitCheckResult> {
  const database = params.database ?? db;
  if (!params.database) {
    await ensureDatabaseReady();
  }

  const now = params.now ?? new Date();
  const nextResetAt = new Date(now.getTime() + params.windowSeconds * 1000);

  return database.transaction(async (tx) => {
    const existingRows = await tx
      .select()
      .from(rateLimits)
      .where(eq(rateLimits.key, params.key))
      .for('update');

    const existing = existingRows[0];

    if (!existing || existing.resetAt.getTime() <= now.getTime()) {
      await tx
        .insert(rateLimits)
        .values({
          key: params.key,
          count: 1,
          resetAt: nextResetAt,
        })
        .onConflictDoUpdate({
          target: rateLimits.key,
          set: {
            count: 1,
            resetAt: nextResetAt,
          },
        });

      return {
        allowed: true,
        remaining: Math.max(0, params.limit - 1),
        resetAt: nextResetAt,
      };
    }

    if (existing.count >= params.limit) {
      return {
        allowed: false,
        remaining: 0,
        resetAt: existing.resetAt,
      };
    }

    const updatedCount = existing.count + 1;
    await tx
      .update(rateLimits)
      .set({ count: updatedCount })
      .where(eq(rateLimits.key, params.key));

    return {
      allowed: true,
      remaining: Math.max(0, params.limit - updatedCount),
      resetAt: existing.resetAt,
    };
  });
}
