import { z } from 'zod';
import { DOMAIN_TOPOLOGY } from '@/lib/domain';

const hex32BytesRegex = /^[0-9a-fA-F]{64}$/;

const optionalHex32Schema = z
  .string()
  .optional()
  .default('')
  .refine(
    (val) => val === '' || hex32BytesRegex.test(val),
    'Phải rỗng hoặc đủ 64 ký tự hex (32 bytes)'
  );

const optionalUrlSchema = (fieldName: string) =>
  z
    .string()
    .optional()
    .default('')
    .refine(
      (val) => val === '' || z.string().url().safeParse(val).success,
      `${fieldName} phải là URL hợp lệ hoặc để trống`
    );

const booleanStringFlag = (defaultValue: 'true' | 'false') =>
  z
    .enum(['true', 'false'])
    .optional()
    .default(defaultValue)
    .transform((val) => val === 'true');

const DEV_IMAGEKIT_PLACEHOLDER_KEYS = new Set([
  '',
  'private_local_dev_key',
  'private_example_key',
]);

const serverEnvSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),

    // 1. Domain, App & Crypto
    NEXT_PUBLIC_APP_URL: z.string().url().default('http://localhost:3000'),
    NEXT_PUBLIC_SUPPORT_EMAIL: z
      .string()
      .email()
      .default(DOMAIN_TOPOLOGY.supportEmail),
    ENCRYPTION_KEY_V1_HEX: z
      .string()
      .regex(
        hex32BytesRegex,
        'ENCRYPTION_KEY_V1_HEX phải đủ 64 ký tự hex (32 bytes)'
      ),
    ENCRYPTION_KEY_V2_HEX: optionalHex32Schema,
    HMAC_SECRET_HEX: optionalHex32Schema,

    // 2. Database & Auth (Supabase PostgreSQL 16 + SSR Auth + Realtime)
    DATABASE_URL: z.string().min(1),
    DIRECT_URL: z.string().min(1).optional(),
    NEXT_PUBLIC_SUPABASE_URL: z.string().url(),
    NEXT_PUBLIC_SUPABASE_ANON_KEY: z.string().min(10),
    SUPABASE_SERVICE_ROLE_KEY: z.string().optional().default(''),

    // 3. Media Storage (Cloudflare R2 hoặc ImageKit)
    MEDIA_STORAGE_PROVIDER: z
      .enum(['cf_r2', 'imagekit'])
      .optional()
      .default('imagekit'),
    NEXT_PUBLIC_IMAGEKIT_URL_ENDPOINT: z
      .string()
      .url()
      .default('https://ik.imagekit.io/campass'),
    IMAGEKIT_PRIVATE_KEY: z.string().default('private_local_dev_key'),
    R2_S3_ENDPOINT: optionalUrlSchema('R2_S3_ENDPOINT'),
    R2_S3_BUCKET: z.string().optional().default(''),
    R2_S3_ACCESS_KEY_ID: z.string().optional().default(''),
    R2_S3_SECRET_ACCESS_KEY: z.string().optional().default(''),
    NEXT_PUBLIC_R2_MEDIA_CDN_URL: optionalUrlSchema(
      'NEXT_PUBLIC_R2_MEDIA_CDN_URL'
    ),

    // 4. Transactional Email (Resend hoặc Brevo; tuyệt đối không dùng console trên Production)
    EMAIL_MODE: z.enum(['console', 'brevo_live', 'resend_live']),
    ENABLE_EDU_OTP_UI: booleanStringFlag('true'),
    BREVO_API_KEY: z.string().optional().default(''),
    BREVO_SENDER_EMAIL: z
      .string()
      .email()
      .default(DOMAIN_TOPOLOGY.transactionalSenderEmail),
    BREVO_SENDER_NAME: z
      .string()
      .min(2)
      .default(DOMAIN_TOPOLOGY.transactionalSenderName),
    RESEND_API_KEY: z.string().optional().default(''),

    // 5. Cloudflare Turnstile Bot Protection
    NEXT_PUBLIC_TURNSTILE_SITE_KEY: z.string().optional().default(''),
    TURNSTILE_SECRET_KEY: z.string().optional().default(''),

    // 6. Observability & Internal Secrets
    NEXT_PUBLIC_SENTRY_DSN: optionalUrlSchema('NEXT_PUBLIC_SENTRY_DSN'),
    SENTRY_DSN: optionalUrlSchema('SENTRY_DSN'),
    HEALTHCHECK_SECRET: z.string().optional().default(''),
    CRON_SECRET: z.string().optional().default(''),

    // 7. Operational Controls & Optional Integrations
    ENABLE_WISHLIST_EMAILS: booleanStringFlag('false'),
    ALLOW_LOCAL_DEMO_AUTH: booleanStringFlag('false'),
    TRUST_CLOUDFLARE_PROXY: booleanStringFlag('false'),
    CLOUDFLARE_ORIGIN_SECRET: z.string().optional().default(''),
    ALLOW_LEGACY_UNBOUND_PII_V1: booleanStringFlag('false'),
    GEMINI_API_KEY: z.string().optional().default(''),
    TELEGRAM_BOT_TOKEN: z.string().optional().default(''),
    TELEGRAM_WEBHOOK_SECRET: z.string().optional().default(''),
    NEXT_PUBLIC_TELEGRAM_BOT_USERNAME: z.string().optional().default(''),
  })
  .superRefine((data, ctx) => {
    if (
      data.EMAIL_MODE === 'brevo_live' &&
      data.BREVO_API_KEY.trim().length === 0
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['BREVO_API_KEY'],
        message: 'BREVO_API_KEY bắt buộc phải có khi EMAIL_MODE=brevo_live',
      });
    }
    if (
      data.EMAIL_MODE === 'resend_live' &&
      data.RESEND_API_KEY.trim().length === 0
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['RESEND_API_KEY'],
        message: 'RESEND_API_KEY bắt buộc phải có khi EMAIL_MODE=resend_live',
      });
    }
    if (data.MEDIA_STORAGE_PROVIDER === 'cf_r2') {
      const requiredR2Fields: Array<[keyof typeof data, string]> = [
        [
          'R2_S3_ENDPOINT',
          'R2_S3_ENDPOINT bắt buộc khi MEDIA_STORAGE_PROVIDER=cf_r2',
        ],
        [
          'R2_S3_BUCKET',
          'R2_S3_BUCKET bắt buộc khi MEDIA_STORAGE_PROVIDER=cf_r2',
        ],
        [
          'R2_S3_ACCESS_KEY_ID',
          'R2_S3_ACCESS_KEY_ID bắt buộc khi MEDIA_STORAGE_PROVIDER=cf_r2',
        ],
        [
          'R2_S3_SECRET_ACCESS_KEY',
          'R2_S3_SECRET_ACCESS_KEY bắt buộc khi MEDIA_STORAGE_PROVIDER=cf_r2',
        ],
        [
          'NEXT_PUBLIC_R2_MEDIA_CDN_URL',
          'NEXT_PUBLIC_R2_MEDIA_CDN_URL bắt buộc khi MEDIA_STORAGE_PROVIDER=cf_r2',
        ],
      ];
      for (const [key, message] of requiredR2Fields) {
        if (String(data[key] ?? '').trim().length === 0) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: [key],
            message,
          });
        }
      }
    }
  });

export type ServerEnv = z.infer<typeof serverEnvSchema>;
export const DECLARED_SERVER_ENV_KEYS = Object.keys(
  serverEnvSchema.innerType().shape
) as ReadonlyArray<keyof ServerEnv>;

function buildRawEnv(
  source: Record<string, string | undefined> = process.env
): Record<string, string | undefined> {
  const nodeEnv = source.NODE_ENV ?? 'development';
  const isNonProd = nodeEnv !== 'production';
  const isBuildPhase = source.NEXT_PHASE === 'phase-production-build';
  const allowDevEmailDefault = isNonProd || isBuildPhase;

  return {
    NODE_ENV: nodeEnv,
    NEXT_PUBLIC_APP_URL:
      source.NEXT_PUBLIC_APP_URL ??
      (isNonProd ? 'http://localhost:3000' : DOMAIN_TOPOLOGY.productionUrl),
    NEXT_PUBLIC_SUPPORT_EMAIL:
      source.NEXT_PUBLIC_SUPPORT_EMAIL ?? DOMAIN_TOPOLOGY.supportEmail,
    DATABASE_URL:
      source.DATABASE_URL ??
      (isNonProd ? 'pglite://./.local-pgdata' : undefined),
    DIRECT_URL:
      source.DIRECT_URL ??
      source.DATABASE_URL ??
      (isNonProd ? 'pglite://./.local-pgdata' : undefined),
    NEXT_PUBLIC_SUPABASE_URL:
      source.NEXT_PUBLIC_SUPABASE_URL ??
      (isNonProd ? 'https://campass-demo.supabase.co' : undefined),
    NEXT_PUBLIC_SUPABASE_ANON_KEY:
      source.NEXT_PUBLIC_SUPABASE_ANON_KEY ??
      (isNonProd
        ? 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.campass-local-dev-anon-key'
        : undefined),
    SUPABASE_SERVICE_ROLE_KEY: source.SUPABASE_SERVICE_ROLE_KEY,
    ENCRYPTION_KEY_V1_HEX:
      source.ENCRYPTION_KEY_V1_HEX ??
      (isNonProd
        ? '4a8f19c2e7b305d68129fa4c73e0b1d85f92a6c4e107b3d9284f6a1c0e5b7d39'
        : undefined),
    ENCRYPTION_KEY_V2_HEX: source.ENCRYPTION_KEY_V2_HEX,
    HMAC_SECRET_HEX: source.HMAC_SECRET_HEX,
    MEDIA_STORAGE_PROVIDER: source.MEDIA_STORAGE_PROVIDER,
    NEXT_PUBLIC_IMAGEKIT_URL_ENDPOINT: source.NEXT_PUBLIC_IMAGEKIT_URL_ENDPOINT,
    IMAGEKIT_PRIVATE_KEY: source.IMAGEKIT_PRIVATE_KEY,
    R2_S3_ENDPOINT: source.R2_S3_ENDPOINT,
    R2_S3_BUCKET: source.R2_S3_BUCKET,
    R2_S3_ACCESS_KEY_ID: source.R2_S3_ACCESS_KEY_ID,
    R2_S3_SECRET_ACCESS_KEY: source.R2_S3_SECRET_ACCESS_KEY,
    NEXT_PUBLIC_R2_MEDIA_CDN_URL: source.NEXT_PUBLIC_R2_MEDIA_CDN_URL,
    EMAIL_MODE: source.EMAIL_MODE ?? (allowDevEmailDefault ? 'console' : undefined),
    ENABLE_EDU_OTP_UI: source.ENABLE_EDU_OTP_UI,
    BREVO_API_KEY: source.BREVO_API_KEY,
    BREVO_SENDER_EMAIL:
      source.BREVO_SENDER_EMAIL ?? DOMAIN_TOPOLOGY.transactionalSenderEmail,
    BREVO_SENDER_NAME:
      source.BREVO_SENDER_NAME ?? DOMAIN_TOPOLOGY.transactionalSenderName,
    RESEND_API_KEY: source.RESEND_API_KEY,
    NEXT_PUBLIC_TURNSTILE_SITE_KEY: source.NEXT_PUBLIC_TURNSTILE_SITE_KEY,
    TURNSTILE_SECRET_KEY: source.TURNSTILE_SECRET_KEY,
    NEXT_PUBLIC_SENTRY_DSN: source.NEXT_PUBLIC_SENTRY_DSN,
    SENTRY_DSN: source.SENTRY_DSN,
    HEALTHCHECK_SECRET: source.HEALTHCHECK_SECRET,
    CRON_SECRET: source.CRON_SECRET,
    ENABLE_WISHLIST_EMAILS: source.ENABLE_WISHLIST_EMAILS,
    ALLOW_LOCAL_DEMO_AUTH: source.ALLOW_LOCAL_DEMO_AUTH,
    TRUST_CLOUDFLARE_PROXY: source.TRUST_CLOUDFLARE_PROXY,
    CLOUDFLARE_ORIGIN_SECRET: source.CLOUDFLARE_ORIGIN_SECRET,
    ALLOW_LEGACY_UNBOUND_PII_V1: source.ALLOW_LEGACY_UNBOUND_PII_V1,
    GEMINI_API_KEY: source.GEMINI_API_KEY,
    TELEGRAM_BOT_TOKEN: source.TELEGRAM_BOT_TOKEN,
    TELEGRAM_WEBHOOK_SECRET: source.TELEGRAM_WEBHOOK_SECRET,
    NEXT_PUBLIC_TELEGRAM_BOT_USERNAME: source.NEXT_PUBLIC_TELEGRAM_BOT_USERNAME,
  };
}

let cachedEnv: ServerEnv | null = null;

/**
 * Xác định môi trường Production runtime thực tế (không phải pha `next build`
 * và không phải chế độ E2E local demo dùng PGlite).
 */
export function isStrictProductionRuntime(
  currentEnv: ServerEnv,
  runtimeSource: Record<string, string | undefined> = process.env
): boolean {
  if (currentEnv.NODE_ENV !== 'production') {
    return false;
  }
  if (runtimeSource.NEXT_PHASE === 'phase-production-build') {
    return false;
  }
  if (isLocalDemoAuthEnabled(currentEnv, runtimeSource)) {
    return false;
  }
  return true;
}

export function parseEnvFromSource(
  source: Record<string, string | undefined>,
  options?: { enforceRuntimeGuards?: boolean; enforceRuntimeTurnstile?: boolean }
): ServerEnv {
  const parsed = serverEnvSchema.safeParse(buildRawEnv(source));
  if (!parsed.success) {
    const formatted = parsed.error.issues
      .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
      .join('; ');
    throw new Error(`[CamPass Env Validation Failed] ${formatted}`);
  }

  const shouldEnforceStrictGuards =
    options?.enforceRuntimeGuards === true ||
    options?.enforceRuntimeTurnstile === true ||
    source === process.env ||
    process.env.NODE_ENV === 'production';

  if (
    shouldEnforceStrictGuards &&
    isStrictProductionRuntime(parsed.data, source)
  ) {
    const prodIssues: string[] = [];

    if (parsed.data.EMAIL_MODE === 'console') {
      prodIssues.push(
        'EMAIL_MODE: Cấm dùng EMAIL_MODE=console trên Production runtime (chọn resend_live hoặc brevo_live)'
      );
    }

    if (
      parsed.data.MEDIA_STORAGE_PROVIDER === 'imagekit' &&
      DEV_IMAGEKIT_PLACEHOLDER_KEYS.has(parsed.data.IMAGEKIT_PRIVATE_KEY.trim())
    ) {
      prodIssues.push(
        'IMAGEKIT_PRIVATE_KEY: Phải cấu hình khóa ImageKit thật trên Production (cấm fallback Base64 stub)'
      );
    }

    if (parsed.data.NEXT_PUBLIC_TURNSTILE_SITE_KEY.trim().length === 0) {
      prodIssues.push(
        'NEXT_PUBLIC_TURNSTILE_SITE_KEY: Bắt buộc phải cấu hình trên Production runtime'
      );
    }
    if (parsed.data.TURNSTILE_SECRET_KEY.trim().length === 0) {
      prodIssues.push(
        'TURNSTILE_SECRET_KEY: Bắt buộc phải cấu hình trên Production runtime'
      );
    }

    if (parsed.data.CRON_SECRET.trim().length < 16) {
      prodIssues.push(
        'CRON_SECRET: Bắt buộc tối thiểu 16 ký tự trên Production runtime'
      );
    }
    if (parsed.data.HEALTHCHECK_SECRET.trim().length < 16) {
      prodIssues.push(
        'HEALTHCHECK_SECRET: Bắt buộc tối thiểu 16 ký tự trên Production runtime'
      );
    }
    if (!hex32BytesRegex.test(parsed.data.HMAC_SECRET_HEX.trim())) {
      prodIssues.push(
        'HMAC_SECRET_HEX: Bắt buộc cấu hình khóa riêng 64 ký tự hex (32 bytes) trên Production runtime'
      );
    }

    if (prodIssues.length > 0) {
      throw new Error(
        `[CamPass Env Validation Failed] ${prodIssues.join('; ')}`
      );
    }
  }

  return parsed.data;
}

export function getEnv(): ServerEnv {
  if (cachedEnv) {
    return cachedEnv;
  }
  cachedEnv = parseEnvFromSource(process.env);
  return cachedEnv;
}

/**
 * Kiểm tra cấu hình Fail-Fast ngay khi máy chủ khởi động (`src/instrumentation.ts`).
 */
export function validateBootEnv(): ServerEnv {
  return getEnv();
}

/**
 * P0 Security Guard (CRIT-02):
 * Local Demo Auth CHỈ được phép bật khi hội đủ cả 4 điều kiện:
 * 1. `ALLOW_LOCAL_DEMO_AUTH === true`
 * 2. `NODE_ENV === 'development'` (tuyệt đối khóa cứng trên `production` kể cả khi dùng `pglite://`)
 * 3. Không chạy trên Vercel (`VERCEL !== '1'` và không có `VERCEL_ENV`)
 * 4. `DATABASE_URL` bắt đầu bằng `pglite://`
 */
export function isLocalDemoAuthEnabled(
  currentEnv: ServerEnv = getEnv(),
  runtimeSource: Record<string, string | undefined> = process.env
): boolean {
  if (!currentEnv.ALLOW_LOCAL_DEMO_AUTH) {
    return false;
  }
  if (currentEnv.NODE_ENV !== 'development') {
    return false;
  }
  if (runtimeSource.VERCEL === '1' || Boolean(runtimeSource.VERCEL_ENV)) {
    return false;
  }
  if (!currentEnv.DATABASE_URL.startsWith('pglite://')) {
    return false;
  }
  return true;
}

export function isTurnstileRequiredInRuntime(
  currentEnv: ServerEnv,
  runtimeSource: Record<string, string | undefined> = process.env
): boolean {
  return isStrictProductionRuntime(currentEnv, runtimeSource);
}

export function resetEnvCacheForTesting(): void {
  cachedEnv = null;
}

export const env: ServerEnv = new Proxy({} as ServerEnv, {
  get(_target, prop: string) {
    const resolved = getEnv();
    return resolved[prop as keyof ServerEnv];
  },
});
