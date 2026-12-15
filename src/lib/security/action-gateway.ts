import 'server-only';

import { headers } from 'next/headers';
import { z } from 'zod';
import { ensureDatabaseReady } from '@/db/ensure-ready';
import { db } from '@/db';
import { users } from '@/db/schema';
import { eq } from 'drizzle-orm';
import { extractClientIp } from '@/lib/client-ip';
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
import { consumeRateLimit } from '@/lib/rate-limit';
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

const idempotencyKeyFormatSchema = z
  .string()
  .trim()
  .min(6, 'Idempotency key tối thiểu 6 ký tự.')
  .max(128, 'Idempotency key tối đa 128 ký tự.')
  .regex(/^[A-Za-z0-9:_-]+$/, 'Idempotency key chứa ký tự không hợp lệ.');

async function resolveRequestEdgeSecurity(): Promise<
  | { ok: true; clientIp: string }
  | { ok: false; error: ActionResult<never> }
> {
  const reqHeaders = await headers();
  if (
    process.env.VERCEL_ENV === 'production' &&
    isDirectVercelOriginBypass({
      requestHost: reqHeaders.get('host'),
      configuredAppUrl: process.env.NEXT_PUBLIC_APP_URL,
      vercelEnv: process.env.VERCEL_ENV,
    })
  ) {
    return {
      ok: false,
      error: actionErr(
        'FORBIDDEN',
        'Truy cập trực tiếp qua tên miền nội bộ bị từ chối. Vui lòng sử dụng tên miền chính thức.'
      ),
    };
  }

  const clientIp = extractClientIp(reqHeaders);
  return { ok: true, clientIp };
}

/**
 * Thực thi Server Action đã xác thực qua chuỗi 7 chốt chặn Zero-Trust:
 * Origin Guard -> Verified IP -> Session & Fresh DB Ban Check -> CGNAT Rate Limit ->
 * Zod Strict Schema -> Turnstile / Idempotency -> Domain Service.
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
    const edge = await resolveRequestEdgeSecurity();
    if (!edge.ok) {
      return edge.error;
    }
    const { clientIp } = edge;

    // 2. Verified Session & Fresh DB RBAC (is_banned = false AND deleted_at IS NULL)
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
      return actionErr(
        'UNAUTHORIZED',
        'Vui lòng đăng nhập để thực hiện thao tác này.'
      );
    }

    await ensureDatabaseReady();

    // 3. CGNAT-Aware Rate Limit (Chặt theo User, rộng theo IP để bảo vệ Wifi Ký túc xá)
    const userLimitCfg = config.rateLimit ?? {
      limit: 60,
      windowSeconds: 60,
    };
    const userRl = await consumeRateLimit({
      key: `act:${config.actionName}:u:${user.id}`,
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

    if (config.ipRateLimit && clientIp !== 'unknown') {
      const ipRl = await consumeRateLimit({
        key: `act:${config.actionName}:ip:${clientIp}`,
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

    // 4. Zod Strict Schema Validation (Mọi UUID qua z.string().uuid() chặn lỗi Postgres 22P02)
    const parsed = schema.safeParse(rawInput);
    if (!parsed.success) {
      return actionErr(
        'VALIDATION_ERROR',
        parsed.error.issues[0]?.message ?? 'Dữ liệu đầu vào không hợp lệ.'
      );
    }
    const validInput = parsed.data as z.output<TSchema>;

    // 5. Optional Cloudflare Turnstile Verification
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

    // 6. Optional Idempotency Key Format Validation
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

    // 7. Domain Service Execution
    return await handler({
      user,
      clientIp,
      idempotencyKey,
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

    const identity = await verifySession();
    if (!identity) {
      return actionErr(
        'UNAUTHORIZED',
        'Bạn cần đăng nhập trước khi thực hiện thao tác này.'
      );
    }

    await ensureDatabaseReady();

    // Kiểm tra tươi DB: Tài khoản đã bị khóa không bao giờ được lách qua Pre-Onboarding Action
    const existingRows = await db
      .select({ isBanned: users.isBanned })
      .from(users)
      .where(eq(users.id, identity.userId))
      .limit(1);
    if (existingRows[0]?.isBanned) {
      return actionErr(
        'FORBIDDEN',
        'Tài khoản của bạn đã bị khóa do vi phạm quy định cộng đồng.'
      );
    }

    const userLimitCfg = config.rateLimit ?? {
      limit: 15,
      windowSeconds: 300,
    };
    const rl = await consumeRateLimit({
      key: `act:${config.actionName}:u:${identity.userId}`,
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

    if (config.ipRateLimit && clientIp !== 'unknown') {
      const ipRl = await consumeRateLimit({
        key: `act:${config.actionName}:ip:${clientIp}`,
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

    const parsed = schema.safeParse(rawInput);
    if (!parsed.success) {
      return actionErr(
        'VALIDATION_ERROR',
        parsed.error.issues[0]?.message ?? 'Dữ liệu đầu vào không hợp lệ.'
      );
    }
    const validInput = parsed.data as z.output<TSchema>;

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
 * với giới hạn tốc độ theo IP và kiểm chứng Zod nghiêm ngặt.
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

    if (config.ipRateLimit && clientIp !== 'unknown') {
      await ensureDatabaseReady();
      const ipRl = await consumeRateLimit({
        key: `act:${config.actionName}:ip:${clientIp}`,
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

    const parsed = schema.safeParse(rawInput);
    if (!parsed.success) {
      return actionErr(
        'VALIDATION_ERROR',
        parsed.error.issues[0]?.message ?? 'Dữ liệu đầu vào không hợp lệ.'
      );
    }
    const validInput = parsed.data as z.output<TSchema>;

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
