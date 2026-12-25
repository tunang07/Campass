import 'server-only';

import { headers } from 'next/headers';
import { z } from 'zod';
import { ensureDatabaseReady } from '@/db/ensure-ready';
import { db } from '@/db';
import { authAccounts, users } from '@/db/schema';
import { eq } from 'drizzle-orm';
import { extractClientIp, toRateLimitIpBucket } from '@/lib/client-ip';
import {
  isDalAuthorizationError,
  requireRole,
  requireUser,
  verifySession,
  type AuthenticatedDalUser,
  type UserRole,
  type VerifiedSession,
} from '@/lib/dal/auth';
import { isDirectVercelOriginBypass } from '@/lib/domain';
import { logStructured, resolveRequestId } from '@/lib/logger';
import {
  consumeRateLimit,
  peekRateLimitMemoryShield,
} from '@/lib/rate-limit';
import { captureServerException } from '@/lib/telemetry';
import { verifyCloudflareTurnstileToken } from '@/lib/turnstile';
import { actionErr, type ActionResult } from '@/types/actions';

export interface RateLimitWindowConfig {
  limit: number;
  windowSeconds: number;
  message?: string;
}

export interface AuthenticatedActionConfig<TOutputSchema> {
  actionName: string;
  allowedRoles?: readonly UserRole[];
  rateLimit?: RateLimitWindowConfig;
  ipRateLimit?: RateLimitWindowConfig;
  requireTurnstile?: boolean;
  extractTurnstileToken?: (parsedInput: TOutputSchema) => string | undefined;
  extractIdempotencyKey?: (parsedInput: TOutputSchema) => string | undefined;
}

export interface AuthenticatedActionContext<TInput> {
  user: AuthenticatedDalUser;
  clientIp: string;
  idempotencyKey: string | undefined;
  input: TInput;
}

export interface PreOnboardingActionConfig<TOutputSchema> {
  actionName: string;
  rateLimit?: RateLimitWindowConfig;
  ipRateLimit?: RateLimitWindowConfig;
  requireTurnstile?: boolean;
  extractTurnstileToken?: (parsedInput: TOutputSchema) => string | undefined;
}

export interface PreOnboardingActionContext<TInput> {
  identity: VerifiedSession;
  clientIp: string;
  input: TInput;
}

export interface PublicActionConfig<TOutputSchema> {
  actionName: string;
  ipRateLimit?: RateLimitWindowConfig;
  requireTurnstile?: boolean;
  extractTurnstileToken?: (parsedInput: TOutputSchema) => string | undefined;
}

export interface PublicActionContext<TInput> {
  clientIp: string;
  input: TInput;
}

const AUTH_INFRA_UNAVAILABLE_MESSAGE =
  'Hệ thống đang bận hoặc gián đoạn kết nối tạm thời. Vui lòng thử lại sau ít giây.';

const idempotencyKeyFormatSchema = z
  .string()
  .trim()
  .min(6, 'Idempotency key tối thiểu 6 ký tự.')
  .max(128, 'Idempotency key tối đa 128 ký tự.')
  .regex(/^[A-Za-z0-9:_-]+$/, 'Idempotency key chứa ký tự không hợp lệ.');

export function buildActionIpRateLimitKey(
  actionName: string,
  clientIp: string
): string {
  const bucket = toRateLimitIpBucket(clientIp);
  return bucket === 'unknown'
    ? `ip:unknown_fallback:${actionName}`
    : `act:${actionName}:ip:${bucket}`;
}

async function resolveRequestEdgeSecurity(): Promise<
  | { ok: true; clientIp: string; requestId: string }
  | { ok: false; error: ActionResult<never> }
> {
  const reqHeaders = await headers();
  const requestId = resolveRequestId(reqHeaders);
  if (
    process.env.VERCEL_ENV === 'production' &&
    isDirectVercelOriginBypass({
      requestHost: reqHeaders.get('host'),
      configuredAppUrl: process.env.NEXT_PUBLIC_APP_URL,
      vercelEnv: process.env.VERCEL_ENV,
    })
  ) {
    logStructured({
      level: 'warn',
      event: 'action_gateway.direct_origin_blocked',
      requestId,
    });
    return {
      ok: false,
      error: actionErr(
        'FORBIDDEN',
        'Truy cập trực tiếp qua tên miền nội bộ bị từ chối. Vui lòng sử dụng tên miền chính thức.'
      ),
    };
  }

  const clientIp = extractClientIp(reqHeaders);
  return { ok: true, clientIp, requestId };
}

/**
 * Thực thi Server Action đã xác thực qua chuỗi 7 chốt chặn Zero-Trust:
 * Origin Guard & IP -> Tier-1 RAM Shield -> Session & Fresh DB RBAC (tách lỗi hạ tầng DB) ->
 * Zod Strict Schema & Idempotency -> Tier-2 Atomic SQL Rate Limit (kể cả unknown IP fallback) ->
 * Turnstile -> Domain Service.
 */
export async function executeAuthenticatedAction<
  TSchema extends z.ZodTypeAny,
  TOutput,
>(
  config: AuthenticatedActionConfig<z.output<TSchema>>,
  schema: TSchema,
  rawInput: unknown,
  handler: (
    ctx: AuthenticatedActionContext<z.output<TSchema>>
  ) => Promise<ActionResult<TOutput>>
): Promise<ActionResult<TOutput>> {
  try {
    // 1. Origin & Verified IP
    const startedAt = performance.now();
    const edge = await resolveRequestEdgeSecurity();
    if (!edge.ok) {
      return edge.error;
    }
    const { clientIp, requestId } = edge;

    // 2. Tầng 1 RAM IP Flood Shield (0ms, 0 kết nối DB khi IP đang bị chặn sẵn)
    const ipRlKey = config.ipRateLimit
      ? buildActionIpRateLimitKey(config.actionName, clientIp)
      : null;
    if (config.ipRateLimit && ipRlKey && peekRateLimitMemoryShield(ipRlKey)) {
      return actionErr(
        'RATE_LIMITED',
        config.ipRateLimit.message ??
          'Mạng khu vực hiện đang gửi quá nhiều yêu cầu cùng lúc. Vui lòng chờ ít phút.'
      );
    }

    // 3. Verified Session & Fresh DB RBAC (is_banned = false AND deleted_at IS NULL)
    let user: AuthenticatedDalUser;
    try {
      user =
        config.allowedRoles && config.allowedRoles.length > 0
          ? await requireRole(config.allowedRoles)
          : await requireUser();
    } catch (authErr) {
      if (isDalAuthorizationError(authErr)) {
        return actionErr(
          authErr.code === 'UNAUTHENTICATED' ? 'UNAUTHORIZED' : 'FORBIDDEN',
          authErr.message
        );
      }
      captureServerException(authErr, {
        action: config.actionName,
        stage: 'auth_resolution',
      });
      return actionErr('INTERNAL_ERROR', AUTH_INFRA_UNAVAILABLE_MESSAGE);
    }

    const userLimitCfg = config.rateLimit ?? {
      limit: 60,
      windowSeconds: 60,
    };
    const userRlKey = `act:${config.actionName}:u:${user.id}`;
    if (peekRateLimitMemoryShield(userRlKey)) {
      return actionErr(
        'RATE_LIMITED',
        userLimitCfg.message ??
          'Bạn thao tác quá nhanh. Vui lòng chờ ít phút rồi thử lại.'
      );
    }

    // 4. Zod Strict Schema & Idempotency Format Validation ở tầng CPU (0 truy vấn ghi rate_limits khi payload lỗi)
    const parsed = schema.safeParse(rawInput);
    if (!parsed.success) {
      return actionErr(
        'VALIDATION_ERROR',
        parsed.error.issues[0]?.message ?? 'Dữ liệu đầu vào không hợp lệ.'
      );
    }
    const validInput = parsed.data as z.output<TSchema>;

    let idempotencyKey: string | undefined;
    if (config.extractIdempotencyKey) {
      const candidateKey = config.extractIdempotencyKey(validInput);
      if (candidateKey !== undefined && candidateKey.trim().length > 0) {
        const parsedKey = idempotencyKeyFormatSchema.safeParse(candidateKey);
        if (!parsedKey.success) {
          return actionErr(
            'VALIDATION_ERROR',
            parsedKey.error.issues[0]?.message ?? 'Idempotency key không hợp lệ.'
          );
        }
        idempotencyKey = parsedKey.data;
      }
    }

    // 5. CGNAT-Aware Atomic SQL Rate Limit (User + IP với khóa dự phòng khi clientIp === 'unknown')
    await ensureDatabaseReady();

    const userRl = await consumeRateLimit({
      key: userRlKey,
      limit: userLimitCfg.limit,
      windowSeconds: userLimitCfg.windowSeconds,
    });
    if (!userRl.allowed) {
      return actionErr(
        'RATE_LIMITED',
        userLimitCfg.message ??
          'Bạn thao tác quá nhanh. Vui lòng chờ ít phút rồi thử lại.'
      );
    }

    if (config.ipRateLimit && ipRlKey) {
      const ipRl = await consumeRateLimit({
        key: ipRlKey,
        limit: config.ipRateLimit.limit,
        windowSeconds: config.ipRateLimit.windowSeconds,
      });
      if (!ipRl.allowed) {
        return actionErr(
          'RATE_LIMITED',
          config.ipRateLimit.message ??
            'Mạng khu vực hiện đang gửi quá nhiều yêu cầu cùng lúc. Vui lòng chờ ít phút.'
        );
      }
    }

    // 6. Optional Cloudflare Turnstile Verification
    if (config.requireTurnstile) {
      const token = config.extractTurnstileToken
        ? config.extractTurnstileToken(validInput)
        : undefined;
      const turnstile = await verifyCloudflareTurnstileToken({
        token,
        remoteIp: clientIp,
      });
      if (!turnstile.success) {
        return actionErr(
          'FORBIDDEN',
          'Xác thực chống bot Cloudflare Turnstile chưa hợp lệ. Vui lòng thử lại.'
        );
      }
    }

    // 7. Domain Service Execution
    const result = await handler({
      user,
      clientIp,
      idempotencyKey,
      input: validInput,
    });
    if (!result.ok && result.code !== 'VALIDATION_ERROR') {
      logStructured({
        level: result.code === 'INTERNAL_ERROR' ? 'error' : 'warn',
        event: 'action_gateway.rejected',
        requestId,
        durationMs: performance.now() - startedAt,
        meta: {
          action: config.actionName,
          code: result.code,
          userId: user.id,
        },
      });
    }
    return result;
  } catch (error) {
    captureServerException(error, { action: config.actionName });
    logStructured({
      level: 'error',
      event: 'action_gateway.unhandled_exception',
      meta: {
        action: config.actionName,
        errorName: error instanceof Error ? error.name : 'UnknownError',
      },
    });
    return actionErr(
      'INTERNAL_ERROR',
      'Không thể thực hiện yêu cầu lúc này. Vui lòng thử lại sau.'
    );
  }
}

export function createAuthenticatedAction<
  TSchema extends z.ZodTypeAny,
  TOutput,
>(
  config: AuthenticatedActionConfig<z.output<TSchema>>,
  schema: TSchema,
  handler: (
    ctx: AuthenticatedActionContext<z.output<TSchema>>
  ) => Promise<ActionResult<TOutput>>
): (rawInput: z.input<TSchema>) => Promise<ActionResult<TOutput>> {
  return async (rawInput: z.input<TSchema>) =>
    executeAuthenticatedAction(config, schema, rawInput, handler);
}

/**
 * Dành riêng cho 2 luồng Pre-Onboarding (`completeOnboardingAction`) và Self-Erasure (`permanentlyDeleteAccountAction`),
 * nơi user đã có phiên Auth hợp lệ nhưng có thể chưa tạo hồ sơ `public.users` — vẫn kiểm tra cứng `isBanned === false` từ DB!
 */
export async function executePreOnboardingAction<
  TSchema extends z.ZodTypeAny,
  TOutput,
>(
  config: PreOnboardingActionConfig<z.output<TSchema>>,
  schema: TSchema,
  rawInput: unknown,
  handler: (
    ctx: PreOnboardingActionContext<z.output<TSchema>>
  ) => Promise<ActionResult<TOutput>>
): Promise<ActionResult<TOutput>> {
  try {
    const edge = await resolveRequestEdgeSecurity();
    if (!edge.ok) {
      return edge.error;
    }
    const { clientIp } = edge;

    const ipRlKey = config.ipRateLimit
      ? buildActionIpRateLimitKey(config.actionName, clientIp)
      : null;
    if (config.ipRateLimit && ipRlKey && peekRateLimitMemoryShield(ipRlKey)) {
      return actionErr(
        'RATE_LIMITED',
        config.ipRateLimit.message ??
          'Mạng khu vực hiện đang gửi quá nhiều yêu cầu cùng lúc.'
      );
    }

    let identity: VerifiedSession | null;
    let isBanned = false;
    let isDeleted = false;
    let isRevokedSession = false;
    try {
      identity = await verifySession();
      if (identity) {
        await ensureDatabaseReady();
        const existingRows = await db
          .select({
            isBanned: users.isBanned,
            deletedAt: users.deletedAt,
            sessionVersion: users.sessionVersion,
          })
          .from(users)
          .where(eq(users.id, identity.userId))
          .limit(1);

        const existingUser = existingRows[0];
        if (existingUser) {
          isBanned = Boolean(existingUser.isBanned);
          isDeleted = existingUser.deletedAt !== null;
          if (
            identity.source === 'native_pg' &&
            identity.sessionVersion !== undefined &&
            existingUser.sessionVersion !== identity.sessionVersion
          ) {
            isRevokedSession = true;
          }
        } else if (
          identity.source === 'native_pg' &&
          identity.sessionVersion !== undefined
        ) {
          const authRows = await db
            .select({
              sessionVersion: authAccounts.sessionVersion,
              deletedAt: authAccounts.deletedAt,
            })
            .from(authAccounts)
            .where(eq(authAccounts.id, identity.userId))
            .limit(1);
          const authRow = authRows[0];
          if (authRow?.deletedAt != null) {
            isDeleted = true;
          } else if (
            authRow &&
            authRow.sessionVersion !== identity.sessionVersion
          ) {
            isRevokedSession = true;
          }
        }
      }
    } catch (authErr) {
      if (isDalAuthorizationError(authErr)) {
        return actionErr(
          authErr.code === 'UNAUTHENTICATED' ? 'UNAUTHORIZED' : 'FORBIDDEN',
          authErr.message
        );
      }
      captureServerException(authErr, {
        action: config.actionName,
        stage: 'auth_resolution',
      });
      return actionErr('INTERNAL_ERROR', AUTH_INFRA_UNAVAILABLE_MESSAGE);
    }

    if (!identity || isRevokedSession) {
      return actionErr(
        'UNAUTHORIZED',
        'Phiên đăng nhập đã hết hạn hoặc bị thu hồi. Vui lòng đăng nhập lại.'
      );
    }

    if (isDeleted) {
      return actionErr(
        'FORBIDDEN',
        'Tài khoản này đã được xóa vĩnh viễn và không còn hoạt động.'
      );
    }

    // Kiểm tra tươi DB: Tài khoản đã bị khóa không bao giờ được lách qua Pre-Onboarding Action
    if (isBanned) {
      return actionErr(
        'FORBIDDEN',
        'Tài khoản của bạn đã bị khóa do vi phạm quy định cộng đồng.'
      );
    }

    const userLimitCfg = config.rateLimit ?? {
      limit: 15,
      windowSeconds: 300,
    };
    const userRlKey = `act:${config.actionName}:u:${identity.userId}`;
    if (peekRateLimitMemoryShield(userRlKey)) {
      return actionErr(
        'RATE_LIMITED',
        userLimitCfg.message ??
          'Bạn gửi quá nhiều yêu cầu. Vui lòng thử lại sau ít phút.'
      );
    }

    const parsed = schema.safeParse(rawInput);
    if (!parsed.success) {
      return actionErr(
        'VALIDATION_ERROR',
        parsed.error.issues[0]?.message ?? 'Dữ liệu đầu vào không hợp lệ.'
      );
    }
    const validInput = parsed.data as z.output<TSchema>;

    const rl = await consumeRateLimit({
      key: userRlKey,
      limit: userLimitCfg.limit,
      windowSeconds: userLimitCfg.windowSeconds,
    });
    if (!rl.allowed) {
      return actionErr(
        'RATE_LIMITED',
        userLimitCfg.message ??
          'Bạn gửi quá nhiều yêu cầu. Vui lòng thử lại sau ít phút.'
      );
    }

    if (config.ipRateLimit && ipRlKey) {
      const ipRl = await consumeRateLimit({
        key: ipRlKey,
        limit: config.ipRateLimit.limit,
        windowSeconds: config.ipRateLimit.windowSeconds,
      });
      if (!ipRl.allowed) {
        return actionErr(
          'RATE_LIMITED',
          config.ipRateLimit.message ??
            'Mạng khu vực hiện đang gửi quá nhiều yêu cầu cùng lúc.'
        );
      }
    }

    if (config.requireTurnstile) {
      const token = config.extractTurnstileToken
        ? config.extractTurnstileToken(validInput)
        : undefined;
      const turnstile = await verifyCloudflareTurnstileToken({
        token,
        remoteIp: clientIp,
      });
      if (!turnstile.success) {
        return actionErr(
          'FORBIDDEN',
          'Xác thực chống bot Cloudflare Turnstile chưa hợp lệ.'
        );
      }
    }

    return await handler({
      identity,
      clientIp,
      input: validInput,
    });
  } catch (error) {
    captureServerException(error, { action: config.actionName });
    return actionErr(
      'INTERNAL_ERROR',
      'Không thể thực hiện thao tác lúc này. Vui lòng thử lại sau.'
    );
  }
}

export function createPreOnboardingAction<
  TSchema extends z.ZodTypeAny,
  TOutput,
>(
  config: PreOnboardingActionConfig<z.output<TSchema>>,
  schema: TSchema,
  handler: (
    ctx: PreOnboardingActionContext<z.output<TSchema>>
  ) => Promise<ActionResult<TOutput>>
): (rawInput: z.input<TSchema>) => Promise<ActionResult<TOutput>> {
  return async (rawInput: z.input<TSchema>) =>
    executePreOnboardingAction(config, schema, rawInput, handler);
}

/**
 * Dành riêng cho thao tác trước đăng nhập (`signInLocalDemoAccountAction`, `signOutAction`)
 * với giới hạn tốc độ theo IP (kể cả fallback khi IP = 'unknown') và kiểm chứng Zod ở tầng CPU trước DB.
 */
export async function executePublicRateLimitedAction<
  TSchema extends z.ZodTypeAny,
  TOutput,
>(
  config: PublicActionConfig<z.output<TSchema>>,
  schema: TSchema,
  rawInput: unknown,
  handler: (
    ctx: PublicActionContext<z.output<TSchema>>
  ) => Promise<ActionResult<TOutput>>
): Promise<ActionResult<TOutput>> {
  try {
    const edge = await resolveRequestEdgeSecurity();
    if (!edge.ok) {
      return edge.error;
    }
    const { clientIp } = edge;

    const ipRlKey = config.ipRateLimit
      ? buildActionIpRateLimitKey(config.actionName, clientIp)
      : null;
    if (config.ipRateLimit && ipRlKey && peekRateLimitMemoryShield(ipRlKey)) {
      return actionErr(
        'RATE_LIMITED',
        config.ipRateLimit.message ??
          'Quá nhiều yêu cầu từ mạng hiện tại. Vui lòng thử lại sau ít phút.'
      );
    }

    const parsed = schema.safeParse(rawInput);
    if (!parsed.success) {
      return actionErr(
        'VALIDATION_ERROR',
        parsed.error.issues[0]?.message ?? 'Dữ liệu đầu vào không hợp lệ.'
      );
    }
    const validInput = parsed.data as z.output<TSchema>;

    if (config.ipRateLimit && ipRlKey) {
      await ensureDatabaseReady();
      const ipRl = await consumeRateLimit({
        key: ipRlKey,
        limit: config.ipRateLimit.limit,
        windowSeconds: config.ipRateLimit.windowSeconds,
      });
      if (!ipRl.allowed) {
        return actionErr(
          'RATE_LIMITED',
          config.ipRateLimit.message ??
            'Quá nhiều yêu cầu từ mạng hiện tại. Vui lòng thử lại sau ít phút.'
        );
      }
    }

    if (config.requireTurnstile) {
      const token = config.extractTurnstileToken
        ? config.extractTurnstileToken(validInput)
        : undefined;
      const turnstile = await verifyCloudflareTurnstileToken({
        token,
        remoteIp: clientIp,
      });
      if (!turnstile.success) {
        return actionErr(
          'FORBIDDEN',
          'Xác thực chống bot Cloudflare Turnstile chưa hợp lệ.'
        );
      }
    }

    return await handler({
      clientIp,
      input: validInput,
    });
  } catch (error) {
    captureServerException(error, { action: config.actionName });
    return actionErr(
      'INTERNAL_ERROR',
      'Không thể thực hiện yêu cầu lúc này. Vui lòng thử lại sau.'
    );
  }
}

export function createPublicRateLimitedAction<
  TSchema extends z.ZodTypeAny,
  TOutput,
>(
  config: PublicActionConfig<z.output<TSchema>>,
  schema: TSchema,
  handler: (
    ctx: PublicActionContext<z.output<TSchema>>
  ) => Promise<ActionResult<TOutput>>
): (rawInput: z.input<TSchema>) => Promise<ActionResult<TOutput>> {
  return async (rawInput: z.input<TSchema>) =>
    executePublicRateLimitedAction(config, schema, rawInput, handler);
}
