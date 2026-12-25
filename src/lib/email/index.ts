import { eq } from 'drizzle-orm';
import { getVietnamCurrentYmd } from '@/lib/age-guard';
import { DOMAIN_TOPOLOGY } from '@/lib/domain';
import { getEnv, isLocalDemoAuthEnabled } from '@/lib/env';
import { consumeRateLimit } from '@/lib/rate-limit';
import { db, type AppDatabase } from '@/db';
import { ensureDatabaseReady } from '@/db/ensure-ready';
import { rateLimits } from '@/db/schema';

export type EmailDeliveryMode = 'console' | 'brevo_live' | 'resend_live';

export type TransactionalEmailTag =
  | 'EDU_OTP'
  | 'PASSWORD_RESET'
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

export interface SendEmailOptions {
  maxAttempts?: number;
  baseBackoffMs?: number;
  fetchImpl?: typeof fetch;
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
  PASSWORD_RESET: 300,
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
    // Trên môi trường test thuần không có DB, cho phép test transport; Production luôn ưu tiên fail-safe theo tag OTP
    if (process.env.NODE_ENV === 'test') {
      return { allowed: true, currentCount: 1 };
    }
    return { allowed: params.tag === 'EDU_OTP', currentCount: ceiling };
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
  signal?: AbortSignal;
}): Promise<{ messageId?: string; httpStatus: number }> {
  const timeoutSignal = AbortSignal.timeout(3500);
  const combinedSignal = params.signal
    ? AbortSignal.any([params.signal, timeoutSignal])
    : timeoutSignal;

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
    signal: combinedSignal,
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

/**
 * EmailProvider Abstraction (CamPass Managed Cloud):
 * - `EMAIL_MODE=console`: Chỉ cho phép cục bộ/test — ghi vào buffer kiểm thử, tuyệt đối cấm trên Production thật.
 * - `EMAIL_MODE=resend_live`: Resend HTTP REST API (có retry backoff).
 * - `EMAIL_MODE=brevo_live`: Brevo HTTP REST API với bộ gác hạn ngạch PostgreSQL + tự chuyển mạch sang Resend nếu có `RESEND_API_KEY`.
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
    const err = new Error('[EmailProvider] Yêu cầu gửi email đã bị hủy.');
    err.name = 'AbortError';
    throw err;
  }

  if (env.EMAIL_MODE === 'console') {
    if (env.NODE_ENV === 'production' && !isLocalDemoAuthEnabled(env)) {
      throw new Error(
        '[EmailProvider] Cấm sử dụng EMAIL_MODE=console trên môi trường Production.'
      );
    }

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
    if (process.env.NODE_ENV === 'development') {
      console.info('[EMAIL_DEV_PREVIEW]', {
        toDomain: recipientDomain,
        tag: input.tag,
        subject: input.subject,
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
      errorMessage:
        'Wishlist email disabled by ENABLE_WISHLIST_EMAILS=false to protect OTP quota',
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
  const maxAttempts = Math.min(
    Math.max(options?.maxAttempts ?? DEFAULT_MAX_ATTEMPTS, 1),
    2
  );
  const baseBackoffMs = options?.baseBackoffMs ?? DEFAULT_BASE_BACKOFF_MS;
  const sleepFn = options?.sleepImpl ?? defaultSleep;

  let currentCount = 0;
  if (!options?.skipDbQuotaTracking && options?.fetchImpl === undefined) {
    const quota = await reserveDailyEmailQuotaSlot({
      tag: input.tag,
      database: options?.database,
    });
    currentCount = quota.currentCount;

    if (!quota.allowed) {
      if (env.RESEND_API_KEY.trim().length > 0) {
        const resendRes = await sendViaResendApi({
          input,
          senderName: env.BREVO_SENDER_NAME,
          senderEmail: env.BREVO_SENDER_EMAIL,
          replyTo,
          resendApiKey: env.RESEND_API_KEY,
          fetchFn,
          signal: options?.signal,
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

  if (
    env.EMAIL_MODE === 'resend_live' ||
    (currentCount > 250 && env.RESEND_API_KEY.trim().length > 0)
  ) {
    let lastResendError: Error | null = null;
    let resendAttempts = 0;
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      resendAttempts = attempt;
      try {
        const resendRes = await sendViaResendApi({
          input,
          senderName: env.BREVO_SENDER_NAME,
          senderEmail: env.BREVO_SENDER_EMAIL,
          replyTo,
          resendApiKey: env.RESEND_API_KEY,
          fetchFn,
          signal: options?.signal,
        });
        const durationMs = Date.now() - startedAt;
        recordDeliveryLog({
          timestamp: new Date().toISOString(),
          mode: 'resend_live',
          tag: input.tag,
          recipientDomain,
          sender: env.BREVO_SENDER_EMAIL,
          status: 'DELIVERED',
          attempts: resendAttempts,
          durationMs,
          httpStatus: resendRes.httpStatus,
          messageId: resendRes.messageId,
        });
        return {
          delivered: true,
          mode: 'resend_live',
          messageId: resendRes.messageId,
          attempts: resendAttempts,
          durationMs,
        };
      } catch (err) {
        lastResendError =
          err instanceof Error
            ? err
            : new Error('[EmailProvider/Resend] Lỗi kết nối mạng.');
        if (attempt >= maxAttempts || options?.signal?.aborted) {
          break;
        }
        await sleepFn(baseBackoffMs * Math.pow(2, attempt - 1));
      }
    }

    const finalResendErr =
      lastResendError ?? new Error('[EmailProvider/Resend] Không thể gửi email.');
    recordDeliveryLog({
      timestamp: new Date().toISOString(),
      mode: 'resend_live',
      tag: input.tag,
      recipientDomain,
      sender: env.BREVO_SENDER_EMAIL,
      status: 'FAILED',
      attempts: resendAttempts,
      durationMs: Date.now() - startedAt,
      errorMessage: finalResendErr.message,
    });
    throw finalResendErr;
  }

  if (!env.BREVO_API_KEY) {
    const msg =
      '[EmailProvider] BREVO_API_KEY bắt buộc phải có khi EMAIL_MODE=brevo_live';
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

      if (response.status === 429 && env.RESEND_API_KEY.trim().length > 0) {
        const resendRes = await sendViaResendApi({
          input,
          senderName: env.BREVO_SENDER_NAME,
          senderEmail: env.BREVO_SENDER_EMAIL,
          replyTo,
          resendApiKey: env.RESEND_API_KEY,
          fetchFn,
          signal: options?.signal,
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
    lastError ??
    new Error('[EmailProvider] Không thể gửi email qua Brevo REST API');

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
    <div style="font-family:system-ui,-apple-system,sans-serif;max-width:520px;margin:0 auto;padding:24px;border:1px solid #e7e5e0;border-radius:16px;">
      <h2 style="color:#065f46;margin:0 0 12px;">Xác thực Sinh viên .edu.vn — CamPass Hà Nội</h2>
      <p>Chào <strong>${safeFullName}</strong>,</p>
      <p>Bạn vừa yêu cầu xác thực email sinh viên <code>${safeEduEmail}</code>.</p>
      <div style="background:#ecfdf5;border:1px solid #a7f3d0;border-radius:12px;padding:16px;text-align:center;margin:20px 0;">
        <span style="font-size:28px;font-weight:800;letter-spacing:6px;color:#065f46;">${safeOtp}</span>
      </div>
      <p style="font-size:13px;color:#57534e;">Mã có hiệu lực trong 10 phút. Huy hiệu sinh viên xác thực giúp tăng độ tin cậy khi trao đổi đồ quanh cụm trường.</p>
      <p style="font-size:12px;color:#78716c;margin-top:16px;border-top:1px solid #e7e5e0;padding-top:12px;">Hỗ trợ &amp; bảo vệ dữ liệu cá nhân: <a href="mailto:${safeSupport}">${safeSupport}</a></p>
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
    <div style="font-family:system-ui,-apple-system,sans-serif;max-width:520px;margin:0 auto;padding:24px;border:1px solid #e7e5e0;border-radius:16px;">
      <h2 style="color:#065f46;margin:0 0 12px;">Bạn có tin nhắn mới trên CamPass Hà Nội</h2>
      <p>Chào <strong>${safeRecipient}</strong>,</p>
      <p><strong>${safeSender}</strong> vừa nhắn cho bạn về món đồ <strong>${safeTitle}</strong>:</p>
      <blockquote style="background:#faf9f6;border-left:4px solid #065f46;margin:16px 0;padding:12px 14px;color:#1c1917;">
        ${safePreview}
      </blockquote>
      <a href="${safeUrl}" style="display:inline-block;background:#065f46;color:#ffffff;text-decoration:none;padding:10px 18px;border-radius:10px;font-weight:600;">Trả lời &amp; Hẹn xem đồ</a>
      <p style="font-size:12px;color:#78716c;margin-top:14px;">Hệ thống tự động gộp thông báo để tránh làm phiền hộp thư của bạn.</p>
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
    <div style="font-family:system-ui,-apple-system,sans-serif;max-width:520px;margin:0 auto;padding:24px;border:1px solid #e7e5e0;border-radius:16px;">
      <h2 style="color:#1c1917;margin:0 0 12px;">Nhắc lịch hẹn xem đồ sau 2 giờ — Mã #${safeCode}</h2>
      <p>Chào <strong>${safeRecipient}</strong>,</p>
      <p>Bạn có lịch hẹn trực tiếp cho món đồ <strong>${safeTitle}</strong>:</p>
      <ul>
        <li><strong>Điểm hẹn:</strong> ${safeLandmark}</li>
        <li><strong>Thời gian:</strong> ${safeScheduledAt}</li>
      </ul>
      <p style="font-size:13px;color:#b45309;background:#fffbeb;padding:10px;border-radius:8px;">
        Lưu ý an toàn: Không chuyển khoản đặt cọc trước khi gặp mặt kiểm tra đồ trực tiếp.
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
    <div style="font-family:system-ui,-apple-system,sans-serif;max-width:520px;margin:0 auto;padding:24px;border:1px solid #e7e5e0;border-radius:16px;">
      <h2 style="color:#065f46;margin:0 0 12px;">Đã có người đăng đúng đồ bạn đang tìm</h2>
      <p>Chào <strong>${safeRecipient}</strong>,</p>
      <p>Cảnh báo săn đồ cho từ khóa <strong>"${safeKeyword}"</strong> vừa khớp với tin mới tại ${safeDistrict}:</p>
      <div style="background:#faf9f6;border:1px solid #e7e5e0;border-radius:12px;padding:14px;margin:16px 0;">
        <p style="margin:0 0 6px;font-weight:700;">${safeTitle}</p>
        <p style="margin:0;color:#065f46;font-weight:700;">Giá tham khảo: ${safePrice}</p>
      </div>
      <a href="${safeUrl}" style="display:inline-block;background:#065f46;color:#ffffff;text-decoration:none;padding:10px 18px;border-radius:10px;font-weight:600;">Xem chi tiết &amp; Đặt hẹn</a>
    </div>
  `.trim();
}

export function buildPasswordResetOtpEmailHtml(params: {
  email: string;
  otpCode: string;
}): string {
  const safeEmail = escapeHtml(params.email);
  const safeOtp = escapeHtml(params.otpCode);

  return `
    <div style="font-family:system-ui,-apple-system,sans-serif;max-width:520px;margin:0 auto;padding:24px;border:1px solid #e7e5e0;border-radius:16px;">
      <h2 style="color:#065f46;margin:0 0 12px;">Đặt lại mật khẩu tài khoản CamPass</h2>
      <p>Chúng tôi nhận được yêu cầu đặt lại mật khẩu cho tài khoản <strong>${safeEmail}</strong>.</p>
      <div style="background:#ecfdf5;border:1px solid #a7f3d0;border-radius:12px;padding:16px;margin:16px 0;text-align:center;">
        <p style="margin:0 0 6px;font-size:12px;color:#065f46;">Mã xác nhận 1 lần (hiệu lực 15 phút):</p>
        <p style="margin:0;font-size:28px;font-weight:800;letter-spacing:6px;color:#047857;">${safeOtp}</p>
      </div>
      <p style="font-size:12px;color:#57534e;">
        Nếu bạn không thực hiện yêu cầu này, vui lòng bỏ qua email — mật khẩu hiện tại của bạn vẫn an toàn.
      </p>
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
    <div style="font-family:system-ui,-apple-system,sans-serif;max-width:520px;margin:0 auto;padding:24px;border:1px solid #e7e5e0;border-radius:16px;">
      <h2 style="color:#065f46;margin:0 0 12px;">CamPass — Kiểm tra khả năng gửi thư .edu.vn (SPF/DKIM/DMARC)</h2>
      <p>Thư kiểm thử được gửi từ <code>${safeSender}</code> tới <code>${safeTarget}</code>.</p>
      <ul>
        <li><strong>Người kích hoạt:</strong> ${safeTestedBy}</li>
        <li><strong>Thời điểm (UTC):</strong> ${safeTs}</li>
        <li><strong>Tên miền:</strong> ${safeProdUrl}</li>
      </ul>
    </div>
  `.trim();
}
