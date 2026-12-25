import * as Sentry from '@sentry/nextjs';
import { afterEach, describe, expect, it } from 'vitest';
import { extractClientIp, resolveClientIp } from '@/lib/client-ip';
import { DOMAIN_TOPOLOGY, isTrustedCamPassOrigin } from '@/lib/domain';
import {
  buildEduOtpEmailHtml,
  clearConsoleEmailsForTesting,
  clearEmailDeliveryLogsForTesting,
  getRecentConsoleEmailsForInspection,
  getRecentEmailDeliveryLogs,
  sendTransactionalEmail,
} from '@/lib/email';
import { parseEnvFromSource, resetEnvCacheForTesting } from '@/lib/env';
import {
  buildContentSecurityPolicy,
  buildSecurityHeaders,
  STRICT_IMAGE_REMOTE_PATTERNS,
} from '@/lib/security-headers';
import {
  buildSentryBaseOptions,
  captureSentryDiagnosticTest,
  scrubPiiText,
  scrubSentryEvent,
  type SentryErrorEvent,
} from '@/lib/sentry';

describe('Phase 1 v4.1 Foundation — Domain, Env, Cloudflare IP, CSP, Brevo Retry & Sentry', () => {
  afterEach(() => {
    clearConsoleEmailsForTesting();
    clearEmailDeliveryLogsForTesting();
    resetEnvCacheForTesting();
  });

  it('validates strict production env fail-fast contract (blocks console email, placeholder media keys, missing secrets & Turnstile)', () => {
    const validProdEnv = {
      NODE_ENV: 'production',
      NEXT_PUBLIC_APP_URL: 'https://campass.vn',
      NEXT_PUBLIC_SUPPORT_EMAIL: 'support@campass.vn',
      ENCRYPTION_KEY_V1_HEX:
        '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
      HMAC_SECRET_HEX:
        'fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210',
      DATABASE_URL:
        'postgresql://postgres.ref:pw@aws-0-ap-southeast-1.pooler.supabase.com:6543/postgres',
      DIRECT_URL:
        'postgresql://postgres.ref:pw@aws-0-ap-southeast-1.pooler.supabase.com:5432/postgres',
      NEXT_PUBLIC_SUPABASE_URL: 'https://ref.supabase.co',
      NEXT_PUBLIC_SUPABASE_ANON_KEY: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.valid-key',
      NEXT_PUBLIC_IMAGEKIT_URL_ENDPOINT: 'https://ik.imagekit.io/campass',
      IMAGEKIT_PRIVATE_KEY: 'private_live_123',
      EMAIL_MODE: 'brevo_live',
      BREVO_API_KEY: 'xkeysib-test-live-key',
      BREVO_SENDER_EMAIL: 'noreply@campass.vn',
      BREVO_SENDER_NAME: 'CamPass Ha Noi',
      NEXT_PUBLIC_TURNSTILE_SITE_KEY: '0x4AAAAAA_valid_site_key',
      TURNSTILE_SECRET_KEY: '0x4AAAAAA_valid_secret_key',
      CRON_SECRET: 'cron-prod-secret-at-least-16-chars',
      HEALTHCHECK_SECRET: 'health-prod-secret-at-least-16-chars',
      NEXT_PUBLIC_SENTRY_DSN: 'https://public@o123.ingest.sentry.io/456',
    };

    const parsed = parseEnvFromSource(validProdEnv, {
      enforceRuntimeGuards: true,
    });

    expect(parsed.NEXT_PUBLIC_APP_URL).toBe(DOMAIN_TOPOLOGY.productionUrl);
    expect(parsed.NEXT_PUBLIC_SUPPORT_EMAIL).toBe(DOMAIN_TOPOLOGY.supportEmail);
    expect(parsed.BREVO_SENDER_EMAIL).toBe(DOMAIN_TOPOLOGY.transactionalSenderEmail);
    expect(parsed.HMAC_SECRET_HEX).toHaveLength(64);

    // Reject brevo_live without BREVO_API_KEY
    expect(() =>
      parseEnvFromSource({ ...validProdEnv, BREVO_API_KEY: '' }, {
        enforceRuntimeGuards: true,
      })
    ).toThrow(/BREVO_API_KEY/);

    // Reject EMAIL_MODE=console in production runtime (prevents plaintext OTP stdout leak)
    expect(() =>
      parseEnvFromSource({ ...validProdEnv, EMAIL_MODE: 'console' }, {
        enforceRuntimeGuards: true,
      })
    ).toThrow(/EMAIL_MODE/);

    // Reject omitted EMAIL_MODE in production runtime
    expect(() =>
      parseEnvFromSource({ ...validProdEnv, EMAIL_MODE: undefined }, {
        enforceRuntimeGuards: true,
      })
    ).toThrow(/EMAIL_MODE/);

    // Reject placeholder IMAGEKIT_PRIVATE_KEY in production (prevents Base64-in-DB stub mode)
    expect(() =>
      parseEnvFromSource(
        { ...validProdEnv, IMAGEKIT_PRIVATE_KEY: 'private_local_dev_key' },
        { enforceRuntimeGuards: true }
      )
    ).toThrow(/IMAGEKIT_PRIVATE_KEY/);

    // Reject missing CRON_SECRET / HEALTHCHECK_SECRET / HMAC_SECRET_HEX in production
    expect(() =>
      parseEnvFromSource(
        { ...validProdEnv, CRON_SECRET: '', HMAC_SECRET_HEX: '' },
        { enforceRuntimeGuards: true }
      )
    ).toThrow(/CRON_SECRET.*HMAC_SECRET_HEX/);

    expect(isTrustedCamPassOrigin('https://campass.vn')).toBe(true);
    expect(isTrustedCamPassOrigin('https://staging.campass.vn')).toBe(true);
    expect(isTrustedCamPassOrigin('https://evil.example.com')).toBe(false);
  });

  it('enforces all mandatory CSP origins including R2 media CDN and strict image domains', () => {
    const prodCsp = buildContentSecurityPolicy({
      isProduction: true,
      r2MediaCdnUrl: 'https://media.campass.vn',
    });
    expect(prodCsp).toContain('wss://*.supabase.co');
    expect(prodCsp).toContain('https://ik.imagekit.io');
    expect(prodCsp).toContain('https://upload.imagekit.io');
    expect(prodCsp).toContain('https://*.sentry.io');
    expect(prodCsp).toContain('https://*.ingest.sentry.io');
    expect(prodCsp).toContain(`https://*.${DOMAIN_TOPOLOGY.rootDomain}`);
    expect(prodCsp).toContain('https://media.campass.vn');
    expect(prodCsp).toContain("frame-ancestors 'none'");
    expect(prodCsp).toContain('upgrade-insecure-requests');
    expect(prodCsp).not.toContain("'unsafe-eval'");

    const devCsp = buildContentSecurityPolicy({ isProduction: false });
    expect(devCsp).not.toContain('upgrade-insecure-requests');

    const headers = buildSecurityHeaders({ isProduction: true });
    expect(headers.find((h) => h.key === 'X-Frame-Options')?.value).toBe('DENY');
    expect(headers.find((h) => h.key === 'X-Content-Type-Options')?.value).toBe('nosniff');
    expect(STRICT_IMAGE_REMOTE_PATTERNS.map((p) => p.hostname)).toContain('ik.imagekit.io');
    expect(STRICT_IMAGE_REMOTE_PATTERNS.map((p) => p.hostname)).toContain(
      `**.${DOMAIN_TOPOLOGY.rootDomain}`
    );
  });

  it('extracts client IP strictly from x-vercel-forwarded-for and rejects spoofed cf-connecting-ip / x-forwarded-for', () => {
    const spoofedHeaders = new Headers({
      'cf-connecting-ip': '14.232.164.88',
      'x-forwarded-for': '198.51.100.7, 172.70.143.12',
      'x-real-ip': '198.51.100.9',
      'cf-ray': '8f1234-HAN',
      'cf-ipcountry': 'VN',
    });
    const spoofedRes = resolveClientIp(spoofedHeaders);
    expect(spoofedRes.ip).toBe('unknown');
    expect(spoofedRes.source).toBe('fallback');
    expect(spoofedRes.isCloudflareProxied).toBe(true);
    expect(spoofedRes.cfCountry).toBe('VN');

    const vercelHeaders = new Headers({
      'cf-connecting-ip': '1.2.3.4',
      'x-vercel-forwarded-for': '198.51.100.7, 203.113.152.42:54321',
    });
    const vercelRes = resolveClientIp(vercelHeaders);
    expect(vercelRes.ip).toBe('203.113.152.42');
    expect(vercelRes.source).toBe('x-vercel-forwarded-for');

    const ipv6Headers = new Headers({
      'x-vercel-forwarded-for': '[2001:db8::1]:443',
    });
    expect(extractClientIp(ipv6Headers)).toBe('2001:db8::1');

    expect(extractClientIp(new Headers())).toBe('unknown');
  });

  it('logs OTP + rendered payload in console mode and retries Brevo live up to 2 attempts with exponential backoff', async () => {
    // 1. Console mode (local dev default)
    const consoleRes = await sendTransactionalEmail({
      to: 'minh.hust@sis.hust.edu.vn',
      subject: '[CamPass] Mã OTP xác thực sinh viên',
      html: buildEduOtpEmailHtml({
        fullName: 'Nguyễn Văn Minh',
        otpCode: '849201',
        eduEmail: 'minh.hust@sis.hust.edu.vn',
      }),
      tag: 'EDU_OTP',
    });

    expect(consoleRes.delivered).toBe(true);
    expect(consoleRes.mode).toBe('console');
    expect(consoleRes.attempts).toBe(1);
    const inspected = getRecentConsoleEmailsForInspection()[0];
    expect(inspected?.extractedOtp).toBe('849201');
    expect(inspected?.textPreview).toContain('minh.hust@sis.hust.edu.vn');
    expect(getRecentEmailDeliveryLogs()[0]?.status).toBe('DELIVERED');

    // 2. Brevo live mode — transient 503 on attempt 1, succeeds on attempt 2 with backoff
    const prevMode = process.env.EMAIL_MODE;
    const prevKey = process.env.BREVO_API_KEY;
    const prevSender = process.env.BREVO_SENDER_EMAIL;
    try {
      process.env.EMAIL_MODE = 'brevo_live';
      process.env.BREVO_API_KEY = 'xkeysib-unit-test-key';
      process.env.BREVO_SENDER_EMAIL = 'noreply@campass.vn';
      resetEnvCacheForTesting();

      const backoffCalls: number[] = [];
      let callCount = 0;
      const mockFetch: typeof fetch = async () => {
        callCount += 1;
        if (callCount === 1) {
          return new Response('Service Unavailable', { status: 503 });
        }
        return new Response(JSON.stringify({ messageId: '<msg-retry-ok@brevo>' }), {
          status: 201,
          headers: { 'content-type': 'application/json' },
        });
      };

      const retryRes = await sendTransactionalEmail(
        {
          to: 'sv@vnu.edu.vn',
          subject: '[CamPass] Kiểm thử retry',
          html: '<p>OTP: 112233</p>',
          tag: 'EDU_OTP',
        },
        {
          maxAttempts: 2,
          baseBackoffMs: 250,
          fetchImpl: mockFetch,
          sleepImpl: async (ms) => {
            backoffCalls.push(ms);
          },
        }
      );

      expect(retryRes.delivered).toBe(true);
      expect(retryRes.mode).toBe('brevo_live');
      expect(retryRes.attempts).toBe(2);
      expect(retryRes.messageId).toBe('<msg-retry-ok@brevo>');
      expect(backoffCalls).toEqual([250]);

      // 3. Brevo live mode — non-retryable 400 fails immediately on attempt 1
      let badReqCalls = 0;
      await expect(
        sendTransactionalEmail(
          {
            to: 'sv@fpt.edu.vn',
            subject: 'Bad request test',
            html: '<p>Test</p>',
            tag: 'ADMIN_DELIVERABILITY_TEST',
          },
          {
            maxAttempts: 2,
            baseBackoffMs: 100,
            fetchImpl: async () => {
              badReqCalls += 1;
              return new Response('Bad Request', { status: 400 });
            },
            sleepImpl: async () => {
              throw new Error('Should not sleep on non-retryable 400');
            },
          }
        )
      ).rejects.toThrow(/400/);
      expect(badReqCalls).toBe(1);
      expect(getRecentEmailDeliveryLogs()[0]?.status).toBe('FAILED');
      expect(getRecentEmailDeliveryLogs()[0]?.httpStatus).toBe(400);
    } finally {
      if (prevMode === undefined) delete process.env.EMAIL_MODE;
      else process.env.EMAIL_MODE = prevMode;
      if (prevKey === undefined) delete process.env.BREVO_API_KEY;
      else process.env.BREVO_API_KEY = prevKey;
      if (prevSender === undefined) delete process.env.BREVO_SENDER_EMAIL;
      else process.env.BREVO_SENDER_EMAIL = prevSender;
      resetEnvCacheForTesting();
    }
  });

  it('captures Sentry diagnostic error envelopes cleanly while scrubbing all PII (PDPL 2025)', async () => {
    const scrubbedText = scrubPiiText(
      'Failed for 0987654321 / sv@sis.hust.edu.vn cipher=v1:0123456789abcdef01234567:0123456789abcdef0123456789abcdef:aabbcc'
    );
    expect(scrubbedText).toContain('[REDACTED_PHONE]');
    expect(scrubbedText).toContain('[REDACTED_EMAIL]');
    expect(scrubbedText).toContain('[REDACTED_CIPHER]');
    expect(scrubbedText).not.toContain('0987654321');
    expect(scrubbedText).not.toContain('sv@sis.hust.edu.vn');

    const capturedPayloads: string[] = [];
    const baseOptions = buildSentryBaseOptions(
      'https://11111111111111111111111111111111@o123456.ingest.sentry.io/789012'
    );
    expect(baseOptions.dataCollection).toMatchObject({
      userInfo: false,
      cookies: false,
      httpHeaders: false,
      httpBodies: [],
      urlQueryParams: false,
      databaseQueryData: false,
      stackFrameVariables: false,
    });

    const mockEvent: SentryErrorEvent = {
      type: undefined,
      message: 'User 0912345678 email test@vnu.edu.vn failed',
      request: {
        headers: {
          authorization: 'Bearer super-secret',
          cookie: 'sb-access-token=secret',
          'cf-connecting-ip': '14.232.164.88',
          'user-agent': 'CamPassTest/4.1',
        },
      },
      user: {
        id: 'user-uuid-123',
        email: 'test@vnu.edu.vn',
        ip_address: '14.232.164.88',
      },
      extra: {
        phoneEncrypted: 'v1:aaa',
        safeContext: 'hanoi-cau-giay',
      },
    };
    const scrubbedEvent = scrubSentryEvent(mockEvent);
    expect(scrubbedEvent.message).not.toContain('0912345678');
    expect(scrubbedEvent.request?.headers?.authorization).toBeUndefined();
    expect(scrubbedEvent.request?.headers?.cookie).toBeUndefined();
    expect(scrubbedEvent.request?.headers?.['cf-connecting-ip']).toBeUndefined();
    expect(scrubbedEvent.request?.headers?.['user-agent']).toBe('CamPassTest/4.1');
    expect(scrubbedEvent.user).toEqual({ id: 'user-uuid-123' });
    expect(scrubbedEvent.extra?.phoneEncrypted).toBe('[REDACTED]');
    expect(scrubbedEvent.extra?.safeContext).toBe('hanoi-cau-giay');

    // Initialize real Sentry SDK with custom in-memory transport to prove capture works end-to-end
    Sentry.init({
      ...baseOptions,
      transport: () =>
        Sentry.createTransport({ recordDroppedEvent: () => undefined }, async (request) => {
          capturedPayloads.push(
            typeof request.body === 'string'
              ? request.body
              : Buffer.from(request.body).toString('utf8')
          );
          return { statusCode: 200 };
        }),
    });

    const eventId = captureSentryDiagnosticTest('phase1-verify-capture');
    await Sentry.flush(2000);

    expect(eventId).toMatch(/^[0-9a-f]{32}$/);
    expect(capturedPayloads.length).toBeGreaterThanOrEqual(1);
    expect(capturedPayloads.join('\n')).toContain('phase1-verify-capture');
  });
});
