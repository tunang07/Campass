import * as Sentry from '@sentry/nextjs';
import { CAMPASS_RELEASE } from '@/lib/domain';

type SentryInitOptions = NonNullable<Parameters<typeof Sentry.init>[0]>;
export type SentryErrorEvent = Parameters<
  NonNullable<SentryInitOptions['beforeSend']>
>[0];

const SENSITIVE_HEADER_KEYS = new Set([
  'authorization',
  'cookie',
  'set-cookie',
  'x-api-key',
  'api-key',
  'x-goog-api-key',
  'x-health-secret',
  'x-cron-secret',
  'x-telegram-bot-api-secret-token',
  'x-vercel-oidc-token',
  'cf-connecting-ip',
  'x-forwarded-for',
  'x-real-ip',
]);

export const SENSITIVE_EXTRA_KEY_PATTERN =
  /phone|email|otp|pin|token|secret|cookie|password|encrypted|authorization|apikey|api_key|bank|account_?number|stk/i;

const VN_PHONE_PATTERN = /(?:\+84|84|0)(?:3|5|7|8|9)\d{8}\b/g;
const EMAIL_PATTERN = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi;
const ENCRYPTED_BLOB_PATTERN = /\bv[12]:[0-9a-fA-F]{24}:[0-9a-fA-F]{32}:[0-9a-fA-F]+\b/g;
const URL_QUERY_API_KEY_PATTERN = /\bkey=[^&\s]+/gi;
const GOOGLE_API_KEY_PATTERN = /AIza[0-9A-Za-z_-]{20,}/g;
const TELEGRAM_BOT_TOKEN_PATTERN = /bot\d+:[A-Za-z0-9_-]{20,}/g;
const AUTH_BEARER_PATTERN = /Authorization:\s*Bearer\s+[^\s,;]+/gi;

export function scrubPiiText(input: string): string {
  return input
    .replace(AUTH_BEARER_PATTERN, 'Authorization: Bearer [REDACTED_TOKEN]')
    .replace(TELEGRAM_BOT_TOKEN_PATTERN, '[REDACTED_TELEGRAM_TOKEN]')
    .replace(URL_QUERY_API_KEY_PATTERN, 'key=[REDACTED_API_KEY]')
    .replace(GOOGLE_API_KEY_PATTERN, '[REDACTED_API_KEY]')
    .replace(ENCRYPTED_BLOB_PATTERN, '[REDACTED_CIPHER]')
    .replace(EMAIL_PATTERN, '[REDACTED_EMAIL]')
    .replace(VN_PHONE_PATTERN, '[REDACTED_PHONE]');
}

export function scrubUnknownValue(
  value: unknown,
  depth = 0,
  seen = new WeakSet<object>()
): unknown {
  if (value === null || value === undefined) {
    return value;
  }
  if (typeof value === 'string') {
    return scrubPiiText(value);
  }
  if (typeof value === 'number' || typeof value === 'boolean') {
    return value;
  }
  if (value instanceof Error) {
    return {
      name: value.name,
      message: scrubPiiText(value.message),
    };
  }
  if (depth > 5) {
    return '[TRUNCATED]';
  }
  if (Array.isArray(value)) {
    return value
      .slice(0, 50)
      .map((item) => scrubUnknownValue(item, depth + 1, seen));
  }
  if (typeof value === 'object') {
    if (seen.has(value)) {
      return '[CIRCULAR]';
    }
    seen.add(value);
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_EXTRA_KEY_PATTERN.test(k)) {
        out[k] = '[REDACTED]';
      } else {
        out[k] = scrubUnknownValue(v, depth + 1, seen);
      }
    }
    return out;
  }
  return scrubPiiText(String(value));
}

/**
 * PDPL 2025 Compliance — Scrubs all PII before any Sentry error envelope leaves the runtime.
 */
export function scrubSentryEvent(event: SentryErrorEvent): SentryErrorEvent {
  if (typeof event.message === 'string') {
    event.message = scrubPiiText(event.message);
  }

  if (event.exception?.values) {
    for (const ex of event.exception.values) {
      if (typeof ex.value === 'string') {
        ex.value = scrubPiiText(ex.value);
      }
    }
  }

  if (event.request?.headers) {
    const cleanedHeaders: Record<string, string> = {};
    for (const [key, value] of Object.entries(event.request.headers)) {
      if (!SENSITIVE_HEADER_KEYS.has(key.toLowerCase())) {
        cleanedHeaders[key] = typeof value === 'string' ? scrubPiiText(value) : value;
      }
    }
    event.request.headers = cleanedHeaders;
  }

  if (event.user) {
    event.user = event.user.id ? { id: String(event.user.id) } : undefined;
  }

  if (event.tags) {
    const cleanedTags: Record<string, string | number | boolean> = {};
    for (const [key, value] of Object.entries(event.tags)) {
      if (SENSITIVE_EXTRA_KEY_PATTERN.test(key)) {
        cleanedTags[key] = '[REDACTED]';
      } else if (typeof value === 'string') {
        cleanedTags[key] = scrubPiiText(value);
      } else if (typeof value === 'number' || typeof value === 'boolean') {
        cleanedTags[key] = value;
      }
    }
    event.tags = cleanedTags;
  }

  if (Array.isArray(event.breadcrumbs)) {
    event.breadcrumbs = event.breadcrumbs.map((crumb) => ({
      ...crumb,
      ...(typeof crumb.message === 'string'
        ? { message: scrubPiiText(crumb.message) }
        : {}),
      ...(crumb.data
        ? { data: scrubUnknownValue(crumb.data, 1) as Record<string, unknown> }
        : {}),
    }));
  }

  if (event.contexts) {
    event.contexts = scrubUnknownValue(event.contexts, 1) as typeof event.contexts;
  }

  if (event.extra) {
    event.extra = scrubUnknownValue(event.extra, 0) as Record<string, unknown>;
  }

  return event;
}

export function buildSentryBaseOptions(dsn: string): SentryInitOptions {
  return {
    dsn,
    release: CAMPASS_RELEASE,
    environment: process.env.VERCEL_ENV ?? process.env.NODE_ENV ?? 'development',
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpHeaders: false,
      httpBodies: [],
      urlQueryParams: false,
      databaseQueryData: false,
      stackFrameVariables: false,
    },
    tracesSampleRate: 0.1,
    beforeSend(event) {
      return scrubSentryEvent(event);
    },
  };
}

/**
 * Emits a controlled diagnostic event through the active Sentry SDK client.
 * Returns the generated Sentry eventId for observability verification.
 */
export function captureSentryDiagnosticTest(
  label = 'campass-phase1-diagnostic'
): string {
  return Sentry.captureException(
    new Error(`[CamPass Diagnostic] ${label}`),
    {
      tags: {
        diagnostic: 'true',
        release: CAMPASS_RELEASE,
      },
    }
  );
}
