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

const serverEnvSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),

    // 1. Domain, App & Crypto (Cloudflare Custom Domain / Oracle Cloud IPv4)
    NEXT_PUBLIC_APP_URL: z.string().url().default('http://localhost:3000'),
    NEXT_PUBLIC_SUPPORT_EMAIL: z
      .string()
      .email()
      .default(DOMAIN_TOPOLOGY.supportEmail),
    ENCRYPTION_KEY_V1_HEX: z
      .string()
      .regex(hex32BytesRegex, 'ENCRYPTION_KEY_V1_HEX phải đủ 64 ký tự hex (32 bytes)'),
    ENCRYPTION_KEY_V2_HEX: optionalHex32Schema,
    HMAC_SECRET_HEX: optionalHex32Schema,

    // 2. PostgreSQL 16 (Self-hosted Oracle ARM hoặc Supabase) + Supabase Auth/Realtime
    DATABASE_URL: z.string().min(1),
    DIRECT_URL: z.string().min(1).optional(),
    NEXT_PUBLIC_SUPABASE_URL: z.string().url(),
    NEXT_PUBLIC_SUPABASE_ANON_KEY: z.string().min(10),
    SUPABASE_SERVICE_ROLE_KEY: z.string().optional().default(''),

    // 3. Media Storage (ImageKit CDN, Oracle Cloud Object Storage S3 20GB, Cloudflare R2 10GB, hoặc Dual-S3 Router)
    MEDIA_STORAGE_PROVIDER: z
      .enum(['imagekit', 'oci_s3', 'cf_r2', 'dual_s3'])
      .optional()
      .default('imagekit'),
    NEXT_PUBLIC_IMAGEKIT_URL_ENDPOINT: z
      .string()
      .url()
      .default('https://ik.imagekit.io/campass'),
    NEXT_PUBLIC_IMAGEKIT_PUBLIC_KEY: z.string().default('public_local_dev_key'),
    IMAGEKIT_PRIVATE_KEY: z.string().default('private_local_dev_key'),
    OCI_S3_ENDPOINT: optionalUrlSchema('OCI_S3_ENDPOINT'),
    OCI_S3_REGION: z.string().optional().default('ap-singapore-1'),
    OCI_S3_BUCKET: z.string().optional().default(''),
    OCI_S3_BACKUP_BUCKET: z.string().optional().default(''),
    OCI_S3_ACCESS_KEY_ID: z.string().optional().default(''),
    OCI_S3_SECRET_ACCESS_KEY: z.string().optional().default(''),
    NEXT_PUBLIC_OCI_MEDIA_CDN_URL: optionalUrlSchema('NEXT_PUBLIC_OCI_MEDIA_CDN_URL'),
    R2_S3_ENDPOINT: optionalUrlSchema('R2_S3_ENDPOINT'),
    R2_S3_BUCKET: z.string().optional().default(''),
    R2_S3_ACCESS_KEY_ID: z.string().optional().default(''),
    R2_S3_SECRET_ACCESS_KEY: z.string().optional().default(''),
    NEXT_PUBLIC_R2_MEDIA_CDN_URL: optionalUrlSchema('NEXT_PUBLIC_R2_MEDIA_CDN_URL'),

    // 4. Transactional Email (Brevo / Resend / Oracle Cloud Email Delivery SMTP 3.000/tháng)
    EMAIL_MODE: z
      .enum(['console', 'brevo_live', 'resend_live', 'oci_smtp_live'])
      .default('console'),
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
    OCI_SMTP_HOST: z.string().optional().default(''),
    OCI_SMTP_PORT: z
      .string()
      .optional()
      .default('587')
      .refine((val) => {
        const n = Number(val);
        return Number.isInteger(n) && n >= 1 && n <= 65535;
      }, 'OCI_SMTP_PORT phải là cổng TCP hợp lệ (mặc định 587)'),
    OCI_SMTP_USER: z.string().optional().default(''),
    OCI_SMTP_PASS: z.string().optional().default(''),

    // 5. Cloudflare Turnstile Bot Protection (Protects Campus NAT Wi-Fi)
    NEXT_PUBLIC_TURNSTILE_SITE_KEY: z.string().optional().default(''),
    TURNSTILE_SECRET_KEY: z.string().optional().default(''),

    // 6. Observability & Keepalive Health Secret
    NEXT_PUBLIC_SENTRY_DSN: optionalUrlSchema('NEXT_PUBLIC_SENTRY_DSN'),
    SENTRY_DSN: optionalUrlSchema('SENTRY_DSN'),
    HEALTHCHECK_SECRET: z.string().optional().default(''),
    CRON_SECRET: z.string().optional().default(''),

    // 7. Real Active Operational Controls (Zero Placebo Flags!)
    ENABLE_WISHLIST_EMAILS: booleanStringFlag('false'),
    ALLOW_LOCAL_DEMO_AUTH: booleanStringFlag('false'),
    TRUST_CLOUDFLARE_PROXY: booleanStringFlag('false'),

    // 8. Optional Vision AI Key cho tính năng Đăng tin 15s (Graceful Degradation khi bỏ trống)
    GEMINI_API_KEY: z.string().optional().default(''),

    // 9. Telegram 1-Tap Instant Alerts (Cứu iPhone — optional, fail-closed webhook)
    TELEGRAM_BOT_TOKEN: z.string().optional().default(''),
    TELEGRAM_WEBHOOK_SECRET: z.string().optional().default(''),
    NEXT_PUBLIC_TELEGRAM_BOT_USERNAME: z.string().optional().default(''),

    // 10. Valkey 8 Distributed Cache / Rate Limit / Circuit Breaker (Optional on Oracle ARM)
    VALKEY_URL: z.string().optional().default(''),
  })
  .superRefine((data, ctx) => {
    if (data.EMAIL_MODE === 'brevo_live' && data.BREVO_API_KEY.trim().length === 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['BREVO_API_KEY'],
        message: 'BREVO_API_KEY bắt buộc phải có khi EMAIL_MODE=brevo_live',
      });
    }
    if (data.EMAIL_MODE === 'resend_live' && data.RESEND_API_KEY.trim().length === 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['RESEND_API_KEY'],
        message: 'RESEND_API_KEY bắt buộc phải có khi EMAIL_MODE=resend_live',
      });
    }
    if (data.EMAIL_MODE === 'oci_smtp_live') {
      if (data.OCI_SMTP_HOST.trim().length === 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['OCI_SMTP_HOST'],
          message: 'OCI_SMTP_HOST bắt buộc phải có khi EMAIL_MODE=oci_smtp_live',
        });
      }
      if (data.OCI_SMTP_USER.trim().length === 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['OCI_SMTP_USER'],
          message: 'OCI_SMTP_USER bắt buộc phải có khi EMAIL_MODE=oci_smtp_live',
        });
      }
      if (data.OCI_SMTP_PASS.trim().length === 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['OCI_SMTP_PASS'],
          message: 'OCI_SMTP_PASS bắt buộc phải có khi EMAIL_MODE=oci_smtp_live',
        });
      }
    }
    if (
      data.MEDIA_STORAGE_PROVIDER === 'oci_s3' ||
      data.MEDIA_STORAGE_PROVIDER === 'dual_s3'
    ) {
      const requiredOciFields: Array<[keyof typeof data, string]> = [
        ['OCI_S3_ENDPOINT', 'OCI_S3_ENDPOINT bắt buộc khi MEDIA_STORAGE_PROVIDER dùng oci_s3'],
        ['OCI_S3_BUCKET', 'OCI_S3_BUCKET bắt buộc khi MEDIA_STORAGE_PROVIDER dùng oci_s3'],
        ['OCI_S3_ACCESS_KEY_ID', 'OCI_S3_ACCESS_KEY_ID bắt buộc khi MEDIA_STORAGE_PROVIDER dùng oci_s3'],
        ['OCI_S3_SECRET_ACCESS_KEY', 'OCI_S3_SECRET_ACCESS_KEY bắt buộc khi MEDIA_STORAGE_PROVIDER dùng oci_s3'],
        ['NEXT_PUBLIC_OCI_MEDIA_CDN_URL', 'NEXT_PUBLIC_OCI_MEDIA_CDN_URL bắt buộc khi MEDIA_STORAGE_PROVIDER dùng oci_s3'],
      ];
      for (const [key, message] of requiredOciFields) {
        if (String(data[key] ?? '').trim().length === 0) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: [key],
            message,
          });
        }
      }
    }
    if (
      data.MEDIA_STORAGE_PROVIDER === 'cf_r2' ||
      data.MEDIA_STORAGE_PROVIDER === 'dual_s3'
    ) {
      const requiredR2Fields: Array<[keyof typeof data, string]> = [
        ['R2_S3_ENDPOINT', 'R2_S3_ENDPOINT bắt buộc khi MEDIA_STORAGE_PROVIDER dùng cf_r2'],
        ['R2_S3_BUCKET', 'R2_S3_BUCKET bắt buộc khi MEDIA_STORAGE_PROVIDER dùng cf_r2'],
        ['R2_S3_ACCESS_KEY_ID', 'R2_S3_ACCESS_KEY_ID bắt buộc khi MEDIA_STORAGE_PROVIDER dùng cf_r2'],
        ['R2_S3_SECRET_ACCESS_KEY', 'R2_S3_SECRET_ACCESS_KEY bắt buộc khi MEDIA_STORAGE_PROVIDER dùng cf_r2'],
        ['NEXT_PUBLIC_R2_MEDIA_CDN_URL', 'NEXT_PUBLIC_R2_MEDIA_CDN_URL bắt buộc khi MEDIA_STORAGE_PROVIDER dùng cf_r2'],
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

  return {
    NODE_ENV: nodeEnv,
    NEXT_PUBLIC_APP_URL:
      source.NEXT_PUBLIC_APP_URL ??
      (isNonProd ? 'http://localhost:3000' : DOMAIN_TOPOLOGY.productionUrl),
    NEXT_PUBLIC_SUPPORT_EMAIL:
      source.NEXT_PUBLIC_SUPPORT_EMAIL ?? DOMAIN_TOPOLOGY.supportEmail,
    DATABASE_URL:
      source.DATABASE_URL ?? (isNonProd ? 'pglite://./.local-pgdata' : undefined),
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
    NEXT_PUBLIC_IMAGEKIT_PUBLIC_KEY: source.NEXT_PUBLIC_IMAGEKIT_PUBLIC_KEY,
    IMAGEKIT_PRIVATE_KEY: source.IMAGEKIT_PRIVATE_KEY,
    OCI_S3_ENDPOINT: source.OCI_S3_ENDPOINT,
    OCI_S3_REGION: source.OCI_S3_REGION,
    OCI_S3_BUCKET: source.OCI_S3_BUCKET,
    OCI_S3_BACKUP_BUCKET: source.OCI_S3_BACKUP_BUCKET,
    OCI_S3_ACCESS_KEY_ID: source.OCI_S3_ACCESS_KEY_ID,
    OCI_S3_SECRET_ACCESS_KEY: source.OCI_S3_SECRET_ACCESS_KEY,
    NEXT_PUBLIC_OCI_MEDIA_CDN_URL: source.NEXT_PUBLIC_OCI_MEDIA_CDN_URL,
    R2_S3_ENDPOINT: source.R2_S3_ENDPOINT,
    R2_S3_BUCKET: source.R2_S3_BUCKET,
    R2_S3_ACCESS_KEY_ID: source.R2_S3_ACCESS_KEY_ID,
    R2_S3_SECRET_ACCESS_KEY: source.R2_S3_SECRET_ACCESS_KEY,
    NEXT_PUBLIC_R2_MEDIA_CDN_URL: source.NEXT_PUBLIC_R2_MEDIA_CDN_URL,
    EMAIL_MODE: source.EMAIL_MODE ?? (isNonProd ? 'console' : undefined),
    ENABLE_EDU_OTP_UI: source.ENABLE_EDU_OTP_UI,
    BREVO_API_KEY: source.BREVO_API_KEY,
    BREVO_SENDER_EMAIL:
      source.BREVO_SENDER_EMAIL ?? DOMAIN_TOPOLOGY.transactionalSenderEmail,
    BREVO_SENDER_NAME:
      source.BREVO_SENDER_NAME ?? DOMAIN_TOPOLOGY.transactionalSenderName,
    RESEND_API_KEY: source.RESEND_API_KEY,
    OCI_SMTP_HOST: source.OCI_SMTP_HOST,
    OCI_SMTP_PORT: source.OCI_SMTP_PORT,
    OCI_SMTP_USER: source.OCI_SMTP_USER,
    OCI_SMTP_PASS: source.OCI_SMTP_PASS,
    NEXT_PUBLIC_TURNSTILE_SITE_KEY: source.NEXT_PUBLIC_TURNSTILE_SITE_KEY,
    TURNSTILE_SECRET_KEY: source.TURNSTILE_SECRET_KEY,
    NEXT_PUBLIC_SENTRY_DSN: source.NEXT_PUBLIC_SENTRY_DSN,
    SENTRY_DSN: source.SENTRY_DSN,
    HEALTHCHECK_SECRET: source.HEALTHCHECK_SECRET,
    CRON_SECRET: source.CRON_SECRET,
    ENABLE_WISHLIST_EMAILS: source.ENABLE_WISHLIST_EMAILS,
    ALLOW_LOCAL_DEMO_AUTH: source.ALLOW_LOCAL_DEMO_AUTH,
    TRUST_CLOUDFLARE_PROXY: source.TRUST_CLOUDFLARE_PROXY,
    GEMINI_API_KEY: source.GEMINI_API_KEY,
    TELEGRAM_BOT_TOKEN: source.TELEGRAM_BOT_TOKEN,
    TELEGRAM_WEBHOOK_SECRET: source.TELEGRAM_WEBHOOK_SECRET,
    NEXT_PUBLIC_TELEGRAM_BOT_USERNAME: source.NEXT_PUBLIC_TELEGRAM_BOT_USERNAME,
    VALKEY_URL: source.VALKEY_URL,
  };
}

let cachedEnv: ServerEnv | null = null;

export function parseEnvFromSource(
  source: Record<string, string | undefined>,
  options?: { enforceRuntimeTurnstile?: boolean }
): ServerEnv {
  const parsed = serverEnvSchema.safeParse(buildRawEnv(source));
  if (!parsed.success) {
    const formatted = parsed.error.issues
      .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
      .join('; ');
    throw new Error(`[CamPass Env Validation Failed] ${formatted}`);
  }

  const shouldEnforceProdTurnstile =
    options?.enforceRuntimeTurnstile === true ||
    source === process.env ||
    process.env.NODE_ENV === 'production';

  if (
    shouldEnforceProdTurnstile &&
    isTurnstileRequiredInRuntime(parsed.data, source)
  ) {
    const missing: string[] = [];
    if (parsed.data.NEXT_PUBLIC_TURNSTILE_SITE_KEY.trim().length === 0) {
      missing.push(
        'NEXT_PUBLIC_TURNSTILE_SITE_KEY: NEXT_PUBLIC_TURNSTILE_SITE_KEY bắt buộc phải cấu hình trên Production runtime'
      );
    }
    if (parsed.data.TURNSTILE_SECRET_KEY.trim().length === 0) {
      missing.push(
        'TURNSTILE_SECRET_KEY: TURNSTILE_SECRET_KEY bắt buộc phải cấu hình trên Production runtime'
      );
    }
    if (missing.length > 0) {
      throw new Error(`[CamPass Env Validation Failed] ${missing.join('; ')}`);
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
 * P0 Security Guard:
 * Local Demo Auth is strictly forbidden in Vercel deployments (`VERCEL_ENV` set)
 * and forbidden whenever `NODE_ENV === 'production'` is connected to a real PostgreSQL URL.
 */
export function isLocalDemoAuthEnabled(
  currentEnv: ServerEnv = getEnv(),
  runtimeSource: Record<string, string | undefined> = process.env
): boolean {
  if (!currentEnv.ALLOW_LOCAL_DEMO_AUTH) {
    return false;
  }
  if (runtimeSource.VERCEL === '1' || Boolean(runtimeSource.VERCEL_ENV)) {
    return false;
  }
  if (
    currentEnv.NODE_ENV === 'production' &&
    !currentEnv.DATABASE_URL.startsWith('pglite://')
  ) {
    return false;
  }
  return true;
}

/**
 * Fail-Closed Guard cho Cloudflare Turnstile trên Production runtime thực:
 * Bắt buộc bật khi `NODE_ENV === 'production'`, không phải pha `next build` (`phase-production-build`)
 * và không phải chế độ E2E loopback local demo (`isLocalDemoAuthEnabled`).
 */
export function isTurnstileRequiredInRuntime(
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

export function resetEnvCacheForTesting(): void {
  cachedEnv = null;
}

export const env: ServerEnv = new Proxy({} as ServerEnv, {
  get(_target, prop: string) {
    const resolved = getEnv();
    return resolved[prop as keyof ServerEnv];
  },
});
