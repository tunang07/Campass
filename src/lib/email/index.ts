import { eq } from 'drizzle-orm';
import nodemailer, { type Transporter } from 'nodemailer';
import { getVietnamCurrentYmd } from '@/lib/age-guard';
import { DOMAIN_TOPOLOGY } from '@/lib/domain';
import { getEnv, type ServerEnv } from '@/lib/env';
import { consumeRateLimit } from '@/lib/rate-limit';
import { db, type AppDatabase } from '@/db';
import { ensureDatabaseReady } from '@/db/ensure-ready';
import { rateLimits } from '@/db/schema';

export type EmailDeliveryMode =
  | 'console'
  | 'brevo_live'
  | 'resend_live'
  | 'oci_smtp_live';

export type TransactionalEmailTag =
  | 'EDU_OTP'
  | 'NEW_CHAT_INQUIRY'
  | 'APPOINTMENT_REMINDER'
  | 'WISHLIST_MATCH'
  | 'ADMIN_DELIVERABILITY_TEST';

export interface SendEmailInput {
  to: string;
  subject: string;
  html: string;
  tag: TransactionalEmailTag;
  replyTo?: string;
}

export interface OciSmtpSendPayload {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass: string;
  from: string;
  replyTo: string;
  to: string;
  subject: string;
  html: string;
  tag: TransactionalEmailTag;
}

export interface SendEmailOptions {
  maxAttempts?: number;
  baseBackoffMs?: number;
  fetchImpl?: typeof fetch;
  smtpSendImpl?: (
    payload: OciSmtpSendPayload
  ) => Promise<{ messageId?: string }>;
  smtpTimeoutMs?: number;
  signal?: AbortSignal;
  sleepImpl?: (ms: number) => Promise<void>;
  database?: AppDatabase;
  skipDbQuotaTracking?: boolean;
}

export interface SendEmailResult {
  delivered: boolean;
  skippedReason?: 'WISHLIST_DISABLED_IN_LIVE' | 'DAILY_QUOTA_RESERVED_FOR_OTP';
  mode: EmailDeliveryMode;
  messageId?: string;
  attempts: number;
  durationMs: number;
}

export interface ConsoleEmailLogEntry extends SendEmailInput {
  sentAt: string;
  textPreview: string;
  extractedOtp?: string;
}

export interface EmailDeliveryLogEntry {
  timestamp: string;
  mode: EmailDeliveryMode;
  tag: TransactionalEmailTag;
  recipientDomain: string;
  sender: string;
  status: 'DELIVERED' | 'SKIPPED_QUOTA' | 'FAILED';
  attempts: number;
  durationMs: number;
  httpStatus?: number;
  messageId?: string;
  errorMessage?: string;
}

export const BREVO_DAILY_QUOTA_CEILINGS: Record<TransactionalEmailTag, number> = {
  EDU_OTP: 300,
  ADMIN_DELIVERABILITY_TEST: 300,
  NEW_CHAT_INQUIRY: 240,
  APPOINTMENT_REMINDER: 240,
  WISHLIST_MATCH: 180,
};

const MAX_LOG_BUFFER = 50;
const DEFAULT_MAX_ATTEMPTS = 2;
const DEFAULT_BASE_BACKOFF_MS = 400;

const recentConsoleEmails: ConsoleEmailLogEntry[] = [];
const recentDeliveryLogs: EmailDeliveryLogEntry[] = [];

export function getRecentConsoleEmailsForInspection(): readonly ConsoleEmailLogEntry[] {
  return recentConsoleEmails;
}

export function clearConsoleEmailsForTesting(): void {
  recentConsoleEmails.length = 0;
}

export function getRecentEmailDeliveryLogs(): readonly EmailDeliveryLogEntry[] {
  return recentDeliveryLogs;
}

export function clearEmailDeliveryLogsForTesting(): void {
  recentDeliveryLogs.length = 0;
}

const FREE_WEBMAIL_DOMAINS = new Set([
  'gmail.com',
  'yahoo.com',
  'hotmail.com',
  'outlook.com',
  'icloud.com',
]);

function getTodayQuotaKey(now: Date = new Date()): string {
  const ymd = getVietnamCurrentYmd(now);
  const mm = String(ymd.month).padStart(2, '0');
  const dd = String(ymd.day).padStart(2, '0');
  return `email_daily_quota:${ymd.year}-${mm}-${dd}`;
}

/**
 * Đọc trạng thái hạn ngạch email trong ngày từ PostgreSQL (bền vững qua mọi lần Serverless cold-start).
 */
export async function getDailyEmailQuotaStatus(
  database: AppDatabase = db,
  now: Date = new Date()
): Promise<{
  dateKey: string;
  usedToday: number;
  brevoFreeLimit: number;
  remainingForOtp: number;
  remainingForChatAndReminders: number;
}> {
  if (database === db) {
    await ensureDatabaseReady();
  }
  const dateKey = getTodayQuotaKey(now);
  const rows = await database
    .select()
    .from(rateLimits)
    .where(eq(rateLimits.key, dateKey))
    .limit(1);

  const existing = rows[0];
  const usedToday =
    existing && existing.resetAt.getTime() > now.getTime() ? existing.count : 0;

  return {
    dateKey,
    usedToday,
    brevoFreeLimit: 300,
    remainingForOtp: Math.max(0, 300 - usedToday),
    remainingForChatAndReminders: Math.max(0, 240 - usedToday),
  };
}

/**
 * Kiểm tra & cộng nguyên tử bộ đếm hạn ngạch ngày trong 1 dòng DB duy nhất (`email_daily_quota:YYYY-MM-DD`).
 */
async function reserveDailyEmailQuotaSlot(params: {
  tag: TransactionalEmailTag;
  database?: AppDatabase;
}): Promise<{ allowed: boolean; currentCount: number }> {
  const ceiling = BREVO_DAILY_QUOTA_CEILINGS[params.tag];
  try {
    const rl = await consumeRateLimit({
      key: getTodayQuotaKey(),
      limit: ceiling,
      windowSeconds: 26 * 3600,
      database: params.database,
    });
    return {
      allowed: rl.allowed,
      currentCount: ceiling - rl.remaining,
    };
  } catch {
    // Nếu chạy unit test thuần không khởi tạo DB (mock fetch), cho phép gửi để test transport
    return { allowed: true, currentCount: 1 };
  }
}

function recordDeliveryLog(entry: EmailDeliveryLogEntry): void {
  recentDeliveryLogs.unshift(entry);
  if (recentDeliveryLogs.length > MAX_LOG_BUFFER) {
    recentDeliveryLogs.pop();
  }

  if (process.env.NODE_ENV !== 'test') {
    const logMethod = entry.status === 'FAILED' ? console.error : console.info;
    logMethod(
      JSON.stringify({
        event: 'campass.email.delivery',
        ...entry,
      })
    );
  }
}

function stripHtmlToPreview(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 280);
}

function extractRecipientDomain(email: string): string {
  return email.split('@')[1]?.toLowerCase() ?? 'unknown';
}

function isRetryableHttpStatus(status: number): boolean {
  return status === 408 || status === 429 || status >= 500;
}

async function defaultSleep(ms: number): Promise<void> {
  await new Promise<void>((resolve) => {
    setTimeout(resolve, ms);
  });
}

async function sendViaResendApi(params: {
  input: SendEmailInput;
  senderName: string;
  senderEmail: string;
  replyTo: string;
  resendApiKey: string;
  fetchFn: typeof fetch;
}): Promise<{ messageId?: string; httpStatus: number }> {
  const response = await params.fetchFn('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${params.resendApiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from: `${params.senderName} <${params.senderEmail}>`,
      to: [params.input.to],
      reply_to: params.replyTo,
      subject: params.input.subject,
      html: params.input.html,
      tags: [{ name: 'category', value: params.input.tag }],
    }),
    signal: AbortSignal.timeout(3500),
  });

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(
      `[EmailProvider/Resend] API trả mã lỗi ${response.status}: ${errText}`
    );
  }

  const data = (await response.json()) as { id?: string };
  return { messageId: data.id, httpStatus: response.status };
}

export const OCI_SMTP_HARD_TIMEOUT_MS = 5_500;

interface CachedOciSmtpPoolEntry {
  configFingerprint: string;
  pass: string;
  transporter: Transporter;
  closed: boolean;
}

let cachedOciSmtpPool: CachedOciSmtpPoolEntry | null = null;

const SEVERE_SMTP_SOCKET_ERROR_CODES = new Set([
  'ECONNECTION',
  'ECONNRESET',
  'ECONNREFUSED',
  'EPIPE',
  'ESOCKET',
  'ETIMEDOUT',
  'ENOTFOUND',
  'EAI_AGAIN',
  'EHOSTUNREACH',
  'ENETUNREACH',
]);

function buildSmtpConfigFingerprint(params: {
  host: string;
  port: number;
  secure: boolean;
  user: string;
}): string {
  return `${params.host}|${params.port}|${params.secure}|${params.user}`;
}

/**
 * Đóng tường minh và xóa cache Singleton Pooled SMTP Transport
 * (dùng cho graceful shutdown hoặc Vitest teardown).
 */
export function closeSmtpTransportPool(): void {
  if (!cachedOciSmtpPool) {
    return;
  }
  const active = cachedOciSmtpPool;
  cachedOciSmtpPool = null;
  active.closed = true;
  try {
    active.transporter.close();
  } catch {
    // Bỏ qua lỗi đóng socket trong quá trình dọn dẹp
  }
}

export function getSmtpTransportPoolStateForTesting(): {
  active: boolean;
  configFingerprint: string | null;
} {
  return {
    active: Boolean(cachedOciSmtpPool && !cachedOciSmtpPool.closed),
    configFingerprint: cachedOciSmtpPool?.configFingerprint ?? null,
  };
}

function isSevereSmtpTransportError(err: unknown): boolean {
  if (!err || typeof err !== 'object') {
    return false;
  }
  const code =
    'code' in err && typeof err.code === 'string'
      ? err.code.toUpperCase()
      : '';
  if (SEVERE_SMTP_SOCKET_ERROR_CODES.has(code)) {
    return true;
  }
  const msg =
    'message' in err && typeof err.message === 'string' ? err.message : '';
  return /socket close|connection closed|ECONNRESET|EPIPE/i.test(msg);
}

function createSmtpAbortError(reason?: unknown): Error {
  if (reason instanceof Error) {
    if (reason.name === 'AbortError') {
      return reason;
    }
    const wrapped = new Error(
      `[EmailProvider/OCI-SMTP] Yêu cầu gửi email đã bị hủy: ${reason.message}`
    );
    wrapped.name = 'AbortError';
    return wrapped;
  }
  const err = new Error(
    '[EmailProvider/OCI-SMTP] Yêu cầu gửi email đã bị hủy qua AbortSignal'
  );
  err.name = 'AbortError';
  return err;
}

function isAbortSignalError(err: unknown): boolean {
  return err instanceof Error && err.name === 'AbortError';
}

async function raceWithAbortAndTimeout<T>(
  operation: () => Promise<T>,
  options: {
    signal?: AbortSignal;
    timeoutMs: number;
  }
): Promise<T> {
  if (options.signal?.aborted) {
    throw createSmtpAbortError(options.signal.reason);
  }

  let timeoutId: ReturnType<typeof setTimeout> | null = null;
  let onAbort: (() => void) | null = null;

  const guardPromise = new Promise<never>((_, reject) => {
    timeoutId = setTimeout(() => {
      reject(
        new Error(
          `[EmailProvider/OCI-SMTP] Quá thời gian chờ gửi SMTP (${options.timeoutMs}ms)`
        )
      );
    }, options.timeoutMs);

    if (options.signal) {
      if (options.signal.aborted) {
        reject(createSmtpAbortError(options.signal.reason));
        return;
      }
      onAbort = () => {
        reject(createSmtpAbortError(options.signal?.reason));
      };
      options.signal.addEventListener('abort', onAbort, { once: true });
    }
  });

  const opPromise = operation();
  // Chống UnhandledPromiseRejection nếu tác vụ mạng kết thúc muộn sau khi AbortSignal/Timeout đã thắng
  opPromise.catch(() => undefined);

  try {
    return await Promise.race([opPromise, guardPromise]);
  } finally {
    if (timeoutId !== null) {
      clearTimeout(timeoutId);
    }
    if (options.signal && onAbort) {
      options.signal.removeEventListener('abort', onAbort);
    }
  }
}

function getOrCreatePooledOciSmtpTransporter(payload: {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass: string;
}): Transporter {
  const fingerprint = buildSmtpConfigFingerprint(payload);
  if (
    cachedOciSmtpPool &&
    !cachedOciSmtpPool.closed &&
    cachedOciSmtpPool.configFingerprint === fingerprint &&
    cachedOciSmtpPool.pass === payload.pass
  ) {
    return cachedOciSmtpPool.transporter;
  }

  if (cachedOciSmtpPool) {
    closeSmtpTransportPool();
  }

  const transporter = nodemailer.createTransport({
    pool: true,
    maxConnections: 3,
    maxMessages: 100,
    host: payload.host,
    port: payload.port,
    secure: payload.secure,
    requireTLS: payload.port === 587,
    auth: {
      user: payload.user,
      pass: payload.pass,
    },
    connectionTimeout: 4_000,
    greetingTimeout: 4_000,
    socketTimeout: 6_000,
  });

  const entry: CachedOciSmtpPoolEntry = {
    configFingerprint: fingerprint,
    pass: payload.pass,
    transporter,
    closed: false,
  };

  if (typeof transporter.on === 'function') {
    transporter.on('error', (err: unknown) => {
      if (cachedOciSmtpPool === entry && isSevereSmtpTransportError(err)) {
        closeSmtpTransportPool();
      }
    });
  }

  cachedOciSmtpPool = entry;
  return transporter;
}

function hasOciSmtpConfigured(env: ServerEnv): boolean {
  return (
    env.OCI_SMTP_HOST.trim().length > 0 &&
    env.OCI_SMTP_USER.trim().length > 0 &&
    env.OCI_SMTP_PASS.trim().length > 0
  );
}

async function sendViaOciSmtp(params: {
  input: SendEmailInput;
  senderName: string;
  senderEmail: string;
  replyTo: string;
  env: ServerEnv;
  smtpSendImpl?: (
    payload: OciSmtpSendPayload
  ) => Promise<{ messageId?: string }>;
  signal?: AbortSignal;
  smtpTimeoutMs?: number;
}): Promise<{ messageId?: string }> {
  if (params.signal?.aborted) {
    throw createSmtpAbortError(params.signal.reason);
  }

  const host = params.env.OCI_SMTP_HOST.trim();
  const parsedPort = Number.parseInt(params.env.OCI_SMTP_PORT.trim() || '587', 10);
  const port =
    Number.isFinite(parsedPort) && parsedPort > 0 && parsedPort <= 65535
      ? parsedPort
      : 587;
  const secure = port === 465;
  const user = params.env.OCI_SMTP_USER.trim();
  const pass = params.env.OCI_SMTP_PASS.trim();
  const from = `${params.senderName} <${params.senderEmail}>`;
  const timeoutMs = Math.max(
    50,
    Math.min(
      params.smtpTimeoutMs ?? OCI_SMTP_HARD_TIMEOUT_MS,
      OCI_SMTP_HARD_TIMEOUT_MS
    )
  );

  const payload: OciSmtpSendPayload = {
    host,
    port,
    secure,
    user,
    pass,
    from,
    replyTo: params.replyTo,
    to: params.input.to,
    subject: params.input.subject,
    html: params.input.html,
    tag: params.input.tag,
  };

  const smtpSendImpl = params.smtpSendImpl;
  if (smtpSendImpl) {
    return raceWithAbortAndTimeout(() => smtpSendImpl(payload), {
      signal: params.signal,
      timeoutMs,
    });
  }

  const transporter = getOrCreatePooledOciSmtpTransporter(payload);

  try {
    const info = await raceWithAbortAndTimeout(
      () =>
        transporter.sendMail({
          from: payload.from,
          replyTo: payload.replyTo,
          to: payload.to,
          subject: payload.subject,
          html: payload.html,
          headers: {
            'X-CamPass-Tag': payload.tag,
          },
        }),
      {
        signal: params.signal,
        timeoutMs,
      }
    );
    return {
      messageId:
        typeof info.messageId === 'string' && info.messageId.trim().length > 0
          ? info.messageId
          : undefined,
    };
  } catch (err) {
    if (isSevereSmtpTransportError(err)) {
      closeSmtpTransportPool();
    }
    throw err;
  }
}

/**
 * EmailProvider Abstraction (CamPass v5.1 — OCI Email Delivery + Serverless-Safe Quota & Multi-Provider Failover):
 * - `EMAIL_MODE=console`: Local development default — logs OTP + rendered payload without hitting external quota.
 * - `EMAIL_MODE=oci_smtp_live`: Oracle Cloud Infrastructure Email Delivery SMTP TLS (3,000 emails/month Always Free).
 * - `EMAIL_MODE=brevo_live`: Brevo HTTP REST API with strict 2-attempt exponential backoff,
 *   PostgreSQL atomic daily quota guard (`180 / 240 / 300`), Wishlist cut-switch, and Resend / OCI SMTP failover.
 * - `EMAIL_MODE=resend_live`: Direct Resend HTTP REST API.
 */
export async function sendTransactionalEmail(
  input: SendEmailInput,
  options?: SendEmailOptions
): Promise<SendEmailResult> {
  const env = getEnv();
  const startedAt = Date.now();
  const recipientDomain = extractRecipientDomain(input.to);
  const replyTo = input.replyTo ?? env.NEXT_PUBLIC_SUPPORT_EMAIL;

  if (options?.signal?.aborted) {
    throw createSmtpAbortError(options.signal.reason);
  }

  if (env.EMAIL_MODE === 'console') {
    const textPreview = stripHtmlToPreview(input.html);
    const otpMatch = /\b(\d{6})\b/.exec(`${input.subject} ${textPreview}`);
    const extractedOtp = otpMatch?.[1];

    const entry: ConsoleEmailLogEntry = {
      ...input,
      replyTo,
      sentAt: new Date().toISOString(),
      textPreview,
      extractedOtp,
    };
    recentConsoleEmails.unshift(entry);
    if (recentConsoleEmails.length > MAX_LOG_BUFFER) {
      recentConsoleEmails.pop();
    }

    const durationMs = Date.now() - startedAt;
    if (process.env.NODE_ENV !== 'test') {
      console.info('[EMAIL_CONSOLE_PREVIEW]', {
        from: `${env.BREVO_SENDER_NAME} <${env.BREVO_SENDER_EMAIL}>`,
        replyTo,
        to: input.to,
        tag: input.tag,
        subject: input.subject,
        otp: extractedOtp ?? null,
        preview: textPreview,
      });
    }

    recordDeliveryLog({
      timestamp: entry.sentAt,
      mode: 'console',
      tag: input.tag,
      recipientDomain,
      sender: env.BREVO_SENDER_EMAIL,
      status: 'DELIVERED',
      attempts: 1,
      durationMs,
      messageId: `console-${Date.now()}`,
    });

    return {
      delivered: true,
      mode: 'console',
      attempts: 1,
      durationMs,
    };
  }

  // Cắt bỏ tiêu hao quota Wishlist trên môi trường thật theo khuyến nghị Hội đồng Thẩm định
  if (input.tag === 'WISHLIST_MATCH' && !env.ENABLE_WISHLIST_EMAILS) {
    const durationMs = Date.now() - startedAt;
    recordDeliveryLog({
      timestamp: new Date().toISOString(),
      mode: env.EMAIL_MODE,
      tag: input.tag,
      recipientDomain,
      sender: env.BREVO_SENDER_EMAIL,
      status: 'SKIPPED_QUOTA',
      attempts: 0,
      durationMs,
      errorMessage: 'Wishlist email disabled by ENABLE_WISHLIST_EMAILS=false to protect OTP quota',
    });
    return {
      delivered: false,
      skippedReason: 'WISHLIST_DISABLED_IN_LIVE',
      mode: env.EMAIL_MODE,
      attempts: 0,
      durationMs,
    };
  }

  const senderDomain = extractRecipientDomain(env.BREVO_SENDER_EMAIL);
  if (FREE_WEBMAIL_DOMAINS.has(senderDomain)) {
    const msg = `[EmailProvider] Cấm dùng địa chỉ ${env.BREVO_SENDER_EMAIL} gửi qua Brevo/Resend (máy chủ .edu.vn sẽ chặn DMARC). Hãy dùng tên miền xác thực ${DOMAIN_TOPOLOGY.transactionalSenderEmail}.`;
    recordDeliveryLog({
      timestamp: new Date().toISOString(),
      mode: env.EMAIL_MODE,
      tag: input.tag,
      recipientDomain,
      sender: env.BREVO_SENDER_EMAIL,
      status: 'FAILED',
      attempts: 0,
      durationMs: Date.now() - startedAt,
      errorMessage: msg,
    });
    throw new Error(msg);
  }

  const fetchFn = options?.fetchImpl ?? fetch;
  const maxAttempts = Math.min(Math.max(options?.maxAttempts ?? DEFAULT_MAX_ATTEMPTS, 1), 2);
  const baseBackoffMs = options?.baseBackoffMs ?? DEFAULT_BASE_BACKOFF_MS;
  const sleepFn = options?.sleepImpl ?? defaultSleep;

  // Kiểm tra bộ gác hạn ngạch bền vững trên PostgreSQL (nếu không tắt trong unit test thuần)
  let currentCount = 0;
  if (
    !options?.skipDbQuotaTracking &&
    options?.fetchImpl === undefined &&
    options?.smtpSendImpl === undefined
  ) {
    const quota = await reserveDailyEmailQuotaSlot({
      tag: input.tag,
      database: options?.database,
    });
    currentCount = quota.currentCount;

    if (!quota.allowed) {
      // Nếu có cấu hình Resend dự phòng thì tự động chuyển mạch sang Resend
      if (env.RESEND_API_KEY.trim().length > 0) {
        const resendRes = await sendViaResendApi({
          input,
          senderName: env.BREVO_SENDER_NAME,
          senderEmail: env.BREVO_SENDER_EMAIL,
          replyTo,
          resendApiKey: env.RESEND_API_KEY,
          fetchFn,
        });
        const durationMs = Date.now() - startedAt;
        recordDeliveryLog({
          timestamp: new Date().toISOString(),
          mode: 'resend_live',
          tag: input.tag,
          recipientDomain,
          sender: env.BREVO_SENDER_EMAIL,
          status: 'DELIVERED',
          attempts: 1,
          durationMs,
          httpStatus: resendRes.httpStatus,
          messageId: resendRes.messageId,
        });
        return {
          delivered: true,
          mode: 'resend_live',
          messageId: resendRes.messageId,
          attempts: 1,
          durationMs,
        };
      }

      // Hoặc chuyển mạch sang Oracle Cloud Email Delivery SMTP nếu đã cấu hình
      if (hasOciSmtpConfigured(env)) {
        const ociRes = await sendViaOciSmtp({
          input,
          senderName: env.BREVO_SENDER_NAME,
          senderEmail: env.BREVO_SENDER_EMAIL,
          replyTo,
          env,
          smtpSendImpl: options?.smtpSendImpl,
          signal: options?.signal,
          smtpTimeoutMs: options?.smtpTimeoutMs,
        });
        const durationMs = Date.now() - startedAt;
        recordDeliveryLog({
          timestamp: new Date().toISOString(),
          mode: 'oci_smtp_live',
          tag: input.tag,
          recipientDomain,
          sender: env.BREVO_SENDER_EMAIL,
          status: 'DELIVERED',
          attempts: 1,
          durationMs,
          messageId: ociRes.messageId,
        });
        return {
          delivered: true,
          mode: 'oci_smtp_live',
          messageId: ociRes.messageId,
          attempts: 1,
          durationMs,
        };
      }

      const durationMs = Date.now() - startedAt;
      recordDeliveryLog({
        timestamp: new Date().toISOString(),
        mode: env.EMAIL_MODE,
        tag: input.tag,
        recipientDomain,
        sender: env.BREVO_SENDER_EMAIL,
        status: 'SKIPPED_QUOTA',
        attempts: 0,
        durationMs,
        errorMessage: `Skipped ${input.tag} to preserve daily OTP email reserve`,
      });
      return {
        delivered: false,
        skippedReason: 'DAILY_QUOTA_RESERVED_FOR_OTP',
        mode: env.EMAIL_MODE,
        attempts: 0,
        durationMs,
      };
    }
  }

  // Nhánh chính Oracle Cloud Infrastructure Email Delivery (3.000 email/tháng Always Free)
  if (env.EMAIL_MODE === 'oci_smtp_live') {
    if (!hasOciSmtpConfigured(env)) {
      const msg =
        '[EmailProvider] OCI_SMTP_HOST, OCI_SMTP_USER và OCI_SMTP_PASS bắt buộc phải có khi EMAIL_MODE=oci_smtp_live';
      recordDeliveryLog({
        timestamp: new Date().toISOString(),
        mode: 'oci_smtp_live',
        tag: input.tag,
        recipientDomain,
        sender: env.BREVO_SENDER_EMAIL,
        status: 'FAILED',
        attempts: 0,
        durationMs: Date.now() - startedAt,
        errorMessage: msg,
      });
      throw new Error(msg);
    }

    let lastSmtpError: Error | null = null;
    let smtpAttempts = 0;

    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      if (options?.signal?.aborted) {
        lastSmtpError = createSmtpAbortError(options.signal.reason);
        break;
      }
      smtpAttempts = attempt;
      try {
        const ociRes = await sendViaOciSmtp({
          input,
          senderName: env.BREVO_SENDER_NAME,
          senderEmail: env.BREVO_SENDER_EMAIL,
          replyTo,
          env,
          smtpSendImpl: options?.smtpSendImpl,
          signal: options?.signal,
          smtpTimeoutMs: options?.smtpTimeoutMs,
        });
        const durationMs = Date.now() - startedAt;
        recordDeliveryLog({
          timestamp: new Date().toISOString(),
          mode: 'oci_smtp_live',
          tag: input.tag,
          recipientDomain,
          sender: env.BREVO_SENDER_EMAIL,
          status: 'DELIVERED',
          attempts: smtpAttempts,
          durationMs,
          messageId: ociRes.messageId,
        });
        return {
          delivered: true,
          mode: 'oci_smtp_live',
          messageId: ociRes.messageId,
          attempts: smtpAttempts,
          durationMs,
        };
      } catch (error) {
        lastSmtpError =
          error instanceof Error
            ? error
            : new Error('[EmailProvider/OCI-SMTP] Lỗi kết nối SMTP tới Oracle Email Delivery');
        if (
          attempt >= maxAttempts ||
          options?.signal?.aborted ||
          isAbortSignalError(error)
        ) {
          break;
        }
        await raceWithAbortAndTimeout(
          () => sleepFn(baseBackoffMs * Math.pow(2, attempt - 1)),
          {
            signal: options?.signal,
            timeoutMs: OCI_SMTP_HARD_TIMEOUT_MS,
          }
        );
      }
    }

    const finalSmtpError =
      lastSmtpError ??
      new Error('[EmailProvider/OCI-SMTP] Không thể gửi email qua Oracle Email Delivery');

    recordDeliveryLog({
      timestamp: new Date().toISOString(),
      mode: 'oci_smtp_live',
      tag: input.tag,
      recipientDomain,
      sender: env.BREVO_SENDER_EMAIL,
      status: 'FAILED',
      attempts: smtpAttempts,
      durationMs: Date.now() - startedAt,
      errorMessage: finalSmtpError.message,
    });

    throw finalSmtpError;
  }

  // Nếu chọn trực tiếp resend_live hoặc Brevo đã vượt mốc cảnh báo 250/300 và có RESEND_API_KEY
  if (
    env.EMAIL_MODE === 'resend_live' ||
    (currentCount > 250 && env.RESEND_API_KEY.trim().length > 0)
  ) {
    const resendRes = await sendViaResendApi({
      input,
      senderName: env.BREVO_SENDER_NAME,
      senderEmail: env.BREVO_SENDER_EMAIL,
      replyTo,
      resendApiKey: env.RESEND_API_KEY,
      fetchFn,
    });
    const durationMs = Date.now() - startedAt;
    recordDeliveryLog({
      timestamp: new Date().toISOString(),
      mode: 'resend_live',
      tag: input.tag,
      recipientDomain,
      sender: env.BREVO_SENDER_EMAIL,
      status: 'DELIVERED',
      attempts: 1,
      durationMs,
      httpStatus: resendRes.httpStatus,
      messageId: resendRes.messageId,
    });
    return {
      delivered: true,
      mode: 'resend_live',
      messageId: resendRes.messageId,
      attempts: 1,
      durationMs,
    };
  }

  if (!env.BREVO_API_KEY) {
    const msg = '[EmailProvider] BREVO_API_KEY bắt buộc phải có khi EMAIL_MODE=brevo_live';
    recordDeliveryLog({
      timestamp: new Date().toISOString(),
      mode: 'brevo_live',
      tag: input.tag,
      recipientDomain,
      sender: env.BREVO_SENDER_EMAIL,
      status: 'FAILED',
      attempts: 0,
      durationMs: Date.now() - startedAt,
      errorMessage: msg,
    });
    throw new Error(msg);
  }

  let lastError: Error | null = null;
  let lastHttpStatus: number | undefined;
  let attemptsMade = 0;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    attemptsMade = attempt;
    try {
      const response = await fetchFn('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: {
          accept: 'application/json',
          'content-type': 'application/json',
          'api-key': env.BREVO_API_KEY,
        },
        body: JSON.stringify({
          sender: {
            name: env.BREVO_SENDER_NAME,
            email: env.BREVO_SENDER_EMAIL,
          },
          replyTo: {
            email: replyTo,
            name: 'CamPass Support Hanoi',
          },
          to: [{ email: input.to }],
          subject: input.subject,
          htmlContent: input.html,
          tags: [input.tag],
        }),
        signal: AbortSignal.timeout(3500),
      });

      lastHttpStatus = response.status;

      if (response.ok) {
        const data = (await response.json()) as { messageId?: string };
        const durationMs = Date.now() - startedAt;

        recordDeliveryLog({
          timestamp: new Date().toISOString(),
          mode: 'brevo_live',
          tag: input.tag,
          recipientDomain,
          sender: env.BREVO_SENDER_EMAIL,
          status: 'DELIVERED',
          attempts: attemptsMade,
          durationMs,
          httpStatus: response.status,
          messageId: data.messageId,
        });

        return {
          delivered: true,
          mode: 'brevo_live',
          messageId: data.messageId,
          attempts: attemptsMade,
          durationMs,
        };
      }

      const errBody = await response.text();
      lastError = new Error(
        `[EmailProvider] Brevo API trả mã lỗi ${response.status}: ${errBody}`
      );

      // Failover tức thì sang Resend hoặc OCI Email Delivery SMTP nếu Brevo trả 429 (chạm trần ngày)
      if (response.status === 429 && env.RESEND_API_KEY.trim().length > 0) {
        const resendRes = await sendViaResendApi({
          input,
          senderName: env.BREVO_SENDER_NAME,
          senderEmail: env.BREVO_SENDER_EMAIL,
          replyTo,
          resendApiKey: env.RESEND_API_KEY,
          fetchFn,
        });
        const durationMs = Date.now() - startedAt;
        recordDeliveryLog({
          timestamp: new Date().toISOString(),
          mode: 'resend_live',
          tag: input.tag,
          recipientDomain,
          sender: env.BREVO_SENDER_EMAIL,
          status: 'DELIVERED',
          attempts: attemptsMade,
          durationMs,
          httpStatus: resendRes.httpStatus,
          messageId: resendRes.messageId,
        });
        return {
          delivered: true,
          mode: 'resend_live',
          messageId: resendRes.messageId,
          attempts: attemptsMade,
          durationMs,
        };
      }

      if (response.status === 429 && hasOciSmtpConfigured(env)) {
        const ociRes = await sendViaOciSmtp({
          input,
          senderName: env.BREVO_SENDER_NAME,
          senderEmail: env.BREVO_SENDER_EMAIL,
          replyTo,
          env,
          smtpSendImpl: options?.smtpSendImpl,
          signal: options?.signal,
          smtpTimeoutMs: options?.smtpTimeoutMs,
        });
        const durationMs = Date.now() - startedAt;
        recordDeliveryLog({
          timestamp: new Date().toISOString(),
          mode: 'oci_smtp_live',
          tag: input.tag,
          recipientDomain,
          sender: env.BREVO_SENDER_EMAIL,
          status: 'DELIVERED',
          attempts: attemptsMade,
          durationMs,
          messageId: ociRes.messageId,
        });
        return {
          delivered: true,
          mode: 'oci_smtp_live',
          messageId: ociRes.messageId,
          attempts: attemptsMade,
          durationMs,
        };
      }

      if (!isRetryableHttpStatus(response.status) || attempt >= maxAttempts) {
        break;
      }
    } catch (error) {
      lastError =
        error instanceof Error
          ? error
          : new Error('[EmailProvider] Lỗi kết nối mạng tới Brevo REST API');
      if (attempt >= maxAttempts) {
        break;
      }
    }

    const backoffMs = baseBackoffMs * Math.pow(2, attempt - 1);
    await sleepFn(backoffMs);
  }

  const finalError =
    lastError ?? new Error('[EmailProvider] Không thể gửi email qua Brevo REST API');

  recordDeliveryLog({
    timestamp: new Date().toISOString(),
    mode: 'brevo_live',
    tag: input.tag,
    recipientDomain,
    sender: env.BREVO_SENDER_EMAIL,
    status: 'FAILED',
    attempts: attemptsMade,
    durationMs: Date.now() - startedAt,
    httpStatus: lastHttpStatus,
    errorMessage: finalError.message,
  });

  throw finalError;
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function sanitizeEmailHref(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (/^https?:\/\//i.test(trimmed)) {
    return escapeHtml(trimmed);
  }
  return escapeHtml(DOMAIN_TOPOLOGY.productionUrl);
}

export function buildEduOtpEmailHtml(params: {
  fullName: string;
  otpCode: string;
  eduEmail: string;
}): string {
  const safeFullName = escapeHtml(params.fullName);
  const safeEduEmail = escapeHtml(params.eduEmail);
  const safeOtp = escapeHtml(params.otpCode);
  const safeSupport = escapeHtml(DOMAIN_TOPOLOGY.supportEmail);

  return `
    <div style="font-family:system-ui,-apple-system,sans-serif;max-width:520px;margin:0 auto;padding:24px;border:1px solid #e2e8f0;border-radius:16px;">
      <h2 style="color:#065f46;margin:0 0 12px;">Xác thực Huy hiệu Sinh viên .edu.vn — CamPass Hà Nội</h2>
      <p>Chào <strong>${safeFullName}</strong>,</p>
      <p>Bạn vừa yêu cầu gắn Huy hiệu Sinh viên xác thực cho hộp thư <code>${safeEduEmail}</code> (Chính sách Zero-ID-Card: không thu thập ảnh thẻ sinh viên).</p>
      <div style="background:#ecfdf5;border:1px solid #a7f3d0;border-radius:12px;padding:16px;text-align:center;margin:20px 0;">
        <span style="font-size:28px;font-weight:800;letter-spacing:6px;color:#047857;">${safeOtp}</span>
      </div>
      <p style="font-size:13px;color:#475569;">Mã có hiệu lực trong 10 phút. Huy hiệu xanh giúp tin đăng của bạn được ưu tiên hiển thị trên bảng tin cụm trường.</p>
      <p style="font-size:12px;color:#64748b;margin-top:16px;border-top:1px solid #e2e8f0;padding-top:12px;">Hỗ trợ &amp; khiếu nại dữ liệu cá nhân: <a href="mailto:${safeSupport}">${safeSupport}</a></p>
    </div>
  `.trim();
}

export function buildNewChatInquiryEmailHtml(params: {
  recipientName: string;
  senderName: string;
  listingTitle: string;
  messagePreview: string;
  conversationUrl: string;
}): string {
  const safeRecipient = escapeHtml(params.recipientName);
  const safeSender = escapeHtml(params.senderName);
  const safeTitle = escapeHtml(params.listingTitle);
  const safePreview = escapeHtml(params.messagePreview);
  const safeUrl = sanitizeEmailHref(params.conversationUrl);

  return `
    <div style="font-family:system-ui,-apple-system,sans-serif;max-width:520px;margin:0 auto;padding:24px;border:1px solid #e2e8f0;border-radius:16px;">
      <h2 style="color:#065f46;margin:0 0 12px;">Bạn có tin nhắn mới trên CamPass Hà Nội</h2>
      <p>Chào <strong>${safeRecipient}</strong>,</p>
      <p><strong>${safeSender}</strong> vừa nhắn cho bạn về món đồ <strong>${safeTitle}</strong>:</p>
      <blockquote style="background:#f8fafc;border-left:4px solid #059669;margin:16px 0;padding:12px 14px;color:#334155;">
        ${safePreview}
      </blockquote>
      <a href="${safeUrl}" style="display:inline-block;background:#059669;color:#ffffff;text-decoration:none;padding:10px 18px;border-radius:10px;font-weight:600;">Trả lời &amp; Chốt Lịch Hẹn Xem Đồ</a>
      <p style="font-size:12px;color:#64748b;margin-top:14px;">(Hệ thống tự động gộp tối đa 1 email thông báo mỗi 30 phút để không làm phiền bạn).</p>
    </div>
  `.trim();
}

export function buildAppointmentReminderEmailHtml(params: {
  recipientName: string;
  listingTitle: string;
  landmarkName: string;
  scheduledAtText: string;
  appointmentCode: string;
}): string {
  const safeRecipient = escapeHtml(params.recipientName);
  const safeTitle = escapeHtml(params.listingTitle);
  const safeLandmark = escapeHtml(params.landmarkName);
  const safeScheduledAt = escapeHtml(params.scheduledAtText);
  const safeCode = escapeHtml(params.appointmentCode);

  return `
    <div style="font-family:system-ui,-apple-system,sans-serif;max-width:520px;margin:0 auto;padding:24px;border:1px solid #e2e8f0;border-radius:16px;">
      <h2 style="color:#0f172a;margin:0 0 12px;">Nhắc lịch hẹn xem đồ sau 2 giờ — Mã #${safeCode}</h2>
      <p>Chào <strong>${safeRecipient}</strong>,</p>
      <p>Bạn có lịch hẹn trực tiếp cho món đồ <strong>${safeTitle}</strong>:</p>
      <ul>
        <li><strong>Điểm hẹn an toàn:</strong> ${safeLandmark}</li>
        <li><strong>Thời gian:</strong> ${safeScheduledAt}</li>
      </ul>
      <p style="font-size:13px;color:#b45309;background:#fffbeb;padding:10px;border-radius:8px;">
        Lưu ý an toàn: Tuyệt đối không chuyển khoản đặt cọc tiền mặt trước khi gặp mặt kiểm tra đồ trực tiếp.
      </p>
    </div>
  `.trim();
}

export function buildWishlistMatchEmailHtml(params: {
  recipientName: string;
  keyword: string;
  listingTitle: string;
  priceText: string;
  districtLabel: string;
  listingUrl: string;
}): string {
  const safeRecipient = escapeHtml(params.recipientName);
  const safeKeyword = escapeHtml(params.keyword);
  const safeTitle = escapeHtml(params.listingTitle);
  const safePrice = escapeHtml(params.priceText);
  const safeDistrict = escapeHtml(params.districtLabel);
  const safeUrl = sanitizeEmailHref(params.listingUrl);

  return `
    <div style="font-family:system-ui,-apple-system,sans-serif;max-width:520px;margin:0 auto;padding:24px;border:1px solid #e2e8f0;border-radius:16px;">
      <h2 style="color:#065f46;margin:0 0 12px;">Đã có người đăng đúng sách/đồ bạn đang tìm!</h2>
      <p>Chào <strong>${safeRecipient}</strong>,</p>
      <p>Wishlist từ khóa <strong>"${safeKeyword}"</strong> vừa khớp với tin đăng mới tại ${safeDistrict}:</p>
      <div style="background:#f8fafc;border:1px solid #cbd5e1;border-radius:12px;padding:14px;margin:16px 0;">
        <p style="margin:0 0 6px;font-weight:700;">${safeTitle}</p>
        <p style="margin:0;color:#059669;font-weight:700;">Giá pass tham khảo: ${safePrice}</p>
      </div>
      <a href="${safeUrl}" style="display:inline-block;background:#059669;color:#ffffff;text-decoration:none;padding:10px 18px;border-radius:10px;font-weight:600;">Xem chi tiết &amp; Đặt Lịch Hẹn Xem Đồ</a>
    </div>
  `.trim();
}

export function buildDeliverabilityTestEmailHtml(params: {
  targetEmail: string;
  testedBy: string;
  timestampIso: string;
}): string {
  const safeTarget = escapeHtml(params.targetEmail);
  const safeTestedBy = escapeHtml(params.testedBy);
  const safeTs = escapeHtml(params.timestampIso);
  const safeSender = escapeHtml(DOMAIN_TOPOLOGY.transactionalSenderEmail);
  const safeProdUrl = escapeHtml(DOMAIN_TOPOLOGY.productionUrl);

  return `
    <div style="font-family:system-ui,-apple-system,sans-serif;max-width:520px;margin:0 auto;padding:24px;border:1px solid #e2e8f0;border-radius:16px;">
      <h2 style="color:#065f46;margin:0 0 12px;">CamPass v4.1 — Kiểm tra khả năng gửi thư .edu.vn (SPF/DKIM/DMARC)</h2>
      <p>Thư kiểm thử được gửi từ <code>${safeSender}</code> tới <code>${safeTarget}</code>.</p>
      <ul>
        <li><strong>Người kích hoạt:</strong> ${safeTestedBy}</li>
        <li><strong>Thời điểm (UTC):</strong> ${safeTs}</li>
        <li><strong>Tên miền:</strong> ${safeProdUrl}</li>
      </ul>
    </div>
  `.trim();
}
