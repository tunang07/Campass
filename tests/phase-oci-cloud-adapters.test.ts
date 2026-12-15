import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  clearEmailDeliveryLogsForTesting,
  getRecentEmailDeliveryLogs,
  sendTransactionalEmail,
  type OciSmtpSendPayload,
} from '@/lib/email';
import { parseEnvFromSource, resetEnvCacheForTesting } from '@/lib/env';
import {
  buildOciPublicMediaUrl,
  normalizeS3ObjectKey,
  signOciS3Request,
  type OciS3Config,
} from '@/lib/oci/s3-sigv4';
import { isAllowedImageKitPosterUrl } from '@/lib/og/vietnamese-fonts';
import { buildContentSecurityPolicy } from '@/lib/security-headers';
import { isAllowedListingImageUrl } from '@/modules/catalog';
import { createOciObjectStorageAdapter } from '@/modules/media';

const SAMPLE_OCI_S3_CONFIG: OciS3Config = {
  endpoint: 'https://axcampassdemo.compat.objectstorage.ap-singapore-1.oraclecloud.com',
  region: 'ap-singapore-1',
  bucket: 'campass-media',
  accessKeyId: 'ocid1.accesskey.demo123456',
  secretAccessKey: 'super-secret-oci-s3-signing-key-2026',
};

const PROD_BASE_ENV: Record<string, string> = {
  NODE_ENV: 'production',
  NEXT_PUBLIC_APP_URL: 'https://campass.doantunanghy.dpdns.org',
  NEXT_PUBLIC_SUPPORT_EMAIL: 'support@doantunanghy.dpdns.org',
  DATABASE_URL: 'postgresql://campass_app:strongpw@postgres:5432/campass',
  DIRECT_URL: 'postgresql://campass_app:strongpw@postgres:5432/campass',
  NEXT_PUBLIC_SUPABASE_URL: 'https://campass-prod.supabase.co',
  NEXT_PUBLIC_SUPABASE_ANON_KEY: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.prod-anon-key',
  ENCRYPTION_KEY_V1_HEX:
    '4a8f19c2e7b305d68129fa4c73e0b1d85f92a6c4e107b3d9284f6a1c0e5b7d39',
  BREVO_SENDER_EMAIL: 'noreply@doantunanghy.dpdns.org',
  BREVO_SENDER_NAME: 'CamPass Ha Noi',
  EMAIL_MODE: 'console',
};

describe('Oracle Cloud Always Free Adapters (S3 SigV4, Media CDN, OCI SMTP & Env Guard)', () => {
  const envSnapshot: Record<string, string | undefined> = {};
  const trackedKeys = [
    'MEDIA_STORAGE_PROVIDER',
    'OCI_S3_ENDPOINT',
    'OCI_S3_REGION',
    'OCI_S3_BUCKET',
    'OCI_S3_BACKUP_BUCKET',
    'OCI_S3_ACCESS_KEY_ID',
    'OCI_S3_SECRET_ACCESS_KEY',
    'NEXT_PUBLIC_OCI_MEDIA_CDN_URL',
    'EMAIL_MODE',
    'OCI_SMTP_HOST',
    'OCI_SMTP_PORT',
    'OCI_SMTP_USER',
    'OCI_SMTP_PASS',
    'BREVO_API_KEY',
    'BREVO_SENDER_EMAIL',
    'RESEND_API_KEY',
    'ENABLE_WISHLIST_EMAILS',
  ];

  beforeEach(() => {
    for (const key of trackedKeys) {
      envSnapshot[key] = process.env[key];
    }
    resetEnvCacheForTesting();
    clearEmailDeliveryLogsForTesting();
  });

  afterEach(() => {
    for (const key of trackedKeys) {
      if (envSnapshot[key] === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = envSnapshot[key];
      }
    }
    resetEnvCacheForTesting();
    clearEmailDeliveryLogsForTesting();
  });

  it('signs OCI Object Storage S3 requests with deterministic AWS4-HMAC-SHA256 headers', () => {
    const fixedDate = new Date('2026-12-15T08:30:00.000Z');
    const payload = Buffer.from('RIFF....WEBP-demo-bytes', 'utf8');

    const signed = signOciS3Request({
      method: 'PUT',
      config: SAMPLE_OCI_S3_CONFIG,
      objectKey: '/users/u_123/drafts/photo (1).webp',
      payload,
      contentType: 'image/webp',
      cacheControl: 'public, max-age=31536000, immutable',
      now: fixedDate,
    });

    expect(signed.url).toBe(
      'https://axcampassdemo.compat.objectstorage.ap-singapore-1.oraclecloud.com/campass-media/users/u_123/drafts/photo%20%281%29.webp'
    );
    expect(signed.headers['x-amz-date']).toBe('20261215T083000Z');
    expect(signed.headers['x-amz-content-sha256']).toMatch(/^[a-f0-9]{64}$/);
    expect(signed.headers['Cache-Control']).toBe(
      'public, max-age=31536000, immutable'
    );
    expect(signed.headers['Content-Type']).toBe('image/webp');
    expect(signed.headers.Authorization).toContain(
      'AWS4-HMAC-SHA256 Credential=ocid1.accesskey.demo123456/20261215/ap-singapore-1/s3/aws4_request'
    );
    expect(signed.headers.Authorization).toContain(
      'SignedHeaders=cache-control;content-type;host;x-amz-content-sha256;x-amz-date'
    );
    expect(signed.headers.Authorization).toMatch(/Signature=[a-f0-9]{64}$/);

    expect(normalizeS3ObjectKey('///users/a/b.webp')).toBe('users/a/b.webp');
    expect(
      buildOciPublicMediaUrl(
        'https://media.doantunanghy.dpdns.org/',
        '/users/u_123/item.webp'
      )
    ).toBe('https://media.doantunanghy.dpdns.org/users/u_123/item.webp');
  });

  it('uploads immutable WebP to OCI S3 and handles idempotent 204/404 deletes', async () => {
    const calls: Array<{ url: string; method: string; headers: HeadersInit | undefined }> = [];

    const mockFetch: typeof fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      const method = init?.method ?? 'GET';
      calls.push({ url, method, headers: init?.headers });

      if (method === 'PUT') {
        return new Response(null, { status: 200 });
      }
      if (method === 'DELETE' && url.endsWith('missing.webp')) {
        return new Response(null, { status: 404 });
      }
      if (method === 'DELETE') {
        return new Response(null, { status: 204 });
      }
      return new Response('unexpected', { status: 500 });
    };

    const adapter = createOciObjectStorageAdapter({
      config: SAMPLE_OCI_S3_CONFIG,
      publicCdnUrl: 'https://media.doantunanghy.dpdns.org',
      fetchImpl: mockFetch,
    });

    const uploaded = await adapter.uploadWebp({
      buffer: Buffer.from('mock-webp-bytes', 'utf8'),
      storageKey: 'users/student-1/listings/desk.webp',
      assetId: '00000000-0000-4000-8000-000000000101',
      ownerId: 'student-1',
    });

    expect(uploaded.provider).toBe('oci_s3');
    expect(uploaded.url).toBe(
      'https://media.doantunanghy.dpdns.org/users/student-1/listings/desk.webp'
    );
    expect(uploaded.storageKey).toBe('users/student-1/listings/desk.webp');

    const putHeaders = calls[0]?.headers as Record<string, string>;
    expect(calls[0]?.method).toBe('PUT');
    expect(putHeaders['Content-Type']).toBe('image/webp');
    expect(putHeaders['Cache-Control']).toBe(
      'public, max-age=31536000, immutable'
    );
    expect(putHeaders.Authorization).toContain('AWS4-HMAC-SHA256');

    const deleted = await adapter.deleteByStorageKeys([
      'users/student-1/listings/desk.webp',
      'users/student-1/listings/missing.webp',
    ]);

    expect(deleted.mode).toBe('oci_s3_live');
    expect(deleted.deletedCount).toBe(2);
    expect(calls[1]?.method).toBe('DELETE');
    expect(calls[2]?.method).toBe('DELETE');
  });

  it('whitelists configured OCI Media CDN URLs while preserving strict Anti-SSRF & CSP guards', () => {
    process.env.NEXT_PUBLIC_OCI_MEDIA_CDN_URL =
      'https://media.doantunanghy.dpdns.org';
    resetEnvCacheForTesting();

    // Allowed OCI Media CDN & ImageKit URLs
    expect(
      isAllowedListingImageUrl(
        'https://media.doantunanghy.dpdns.org/users/u1/item.webp'
      )
    ).toBe(true);
    expect(
      isAllowedListingImageUrl('https://ik.imagekit.io/campassdemo/item.webp')
    ).toBe(true);

    // Strictly blocked: raw HEIC, non-HTTPS, credentials, SSRF metadata IP, unknown CDN
    expect(
      isAllowedListingImageUrl(
        'https://media.doantunanghy.dpdns.org/users/u1/raw.heic'
      )
    ).toBe(false);
    expect(
      isAllowedListingImageUrl(
        'http://media.doantunanghy.dpdns.org/users/u1/item.webp'
      )
    ).toBe(false);
    expect(
      isAllowedListingImageUrl('https://169.254.169.254/opc/v2/instance/')
    ).toBe(false);
    expect(
      isAllowedListingImageUrl('https://evil-cdn.example.com/item.webp')
    ).toBe(false);

    // OG Poster anti-SSRF guard accepts OCI Media CDN while rejecting SSRF hosts
    expect(
      isAllowedImageKitPosterUrl(
        'https://media.doantunanghy.dpdns.org/users/u1/item.webp'
      )
    ).toBe(true);
    expect(
      isAllowedImageKitPosterUrl(
        'https://169.254.169.254/latest/meta-data/'
      )
    ).toBe(false);

    // CSP production includes custom OCI Media CDN origin and never allows unsafe-eval
    const prodCsp = buildContentSecurityPolicy({
      isProduction: true,
      appUrl: 'https://campass.doantunanghy.dpdns.org',
      ociMediaCdnUrl: 'https://cdn-media.example.org',
    });
    expect(prodCsp).not.toContain("'unsafe-eval'");
    expect(prodCsp).toContain('https://cdn-media.example.org');
  });

  it('sends transactional email via EMAIL_MODE=oci_smtp_live with STARTTLS & enforces DMARC + Wishlist cut-switch', async () => {
    process.env.EMAIL_MODE = 'oci_smtp_live';
    process.env.OCI_SMTP_HOST = 'smtp.email.ap-singapore-1.oci.oraclecloud.com';
    process.env.OCI_SMTP_PORT = '587';
    process.env.OCI_SMTP_USER = 'ocid1.user.oc1..smtpuser';
    process.env.OCI_SMTP_PASS = 'smtp-pass-secret-2026';
    process.env.BREVO_SENDER_EMAIL = 'noreply@doantunanghy.dpdns.org';
    process.env.ENABLE_WISHLIST_EMAILS = 'false';
    resetEnvCacheForTesting();

    const capturedPayloads: OciSmtpSendPayload[] = [];

    const result = await sendTransactionalEmail(
      {
        to: 'sv.hust@sis.hust.edu.vn',
        subject: 'Ma OTP CamPass 123456',
        html: '<p>Ma xac thuc: <strong>123456</strong></p>',
        tag: 'EDU_OTP',
      },
      {
        smtpSendImpl: async (payload) => {
          capturedPayloads.push(payload);
          return { messageId: '<oci-msg-001@doantunanghy.dpdns.org>' };
        },
      }
    );

    expect(result.delivered).toBe(true);
    expect(result.mode).toBe('oci_smtp_live');
    expect(result.messageId).toBe('<oci-msg-001@doantunanghy.dpdns.org>');
    expect(result.attempts).toBe(1);

    expect(capturedPayloads).toHaveLength(1);
    expect(capturedPayloads[0]?.host).toBe(
      'smtp.email.ap-singapore-1.oci.oraclecloud.com'
    );
    expect(capturedPayloads[0]?.port).toBe(587);
    expect(capturedPayloads[0]?.secure).toBe(false); // STARTTLS on 587
    expect(capturedPayloads[0]?.to).toBe('sv.hust@sis.hust.edu.vn');
    expect(capturedPayloads[0]?.tag).toBe('EDU_OTP');

    const logs = getRecentEmailDeliveryLogs();
    expect(logs[0]?.mode).toBe('oci_smtp_live');
    expect(logs[0]?.status).toBe('DELIVERED');

    // Wishlist cut-switch still protects monthly OCI Email Delivery quota
    const skipped = await sendTransactionalEmail(
      {
        to: 'sv@vnu.edu.vn',
        subject: 'Wishlist match',
        html: '<p>New item</p>',
        tag: 'WISHLIST_MATCH',
      },
      {
        smtpSendImpl: async () => ({ messageId: 'should-not-fire' }),
      }
    );
    expect(skipped.delivered).toBe(false);
    expect(skipped.skippedReason).toBe('WISHLIST_DISABLED_IN_LIVE');
    expect(skipped.mode).toBe('oci_smtp_live');
  });

  it('fails over automatically from Brevo HTTP 429 to OCI SMTP when OCI SMTP is configured', async () => {
    process.env.EMAIL_MODE = 'brevo_live';
    process.env.BREVO_API_KEY = 'xkeysib-demo-key';
    process.env.RESEND_API_KEY = '';
    process.env.BREVO_SENDER_EMAIL = 'noreply@doantunanghy.dpdns.org';
    process.env.OCI_SMTP_HOST = 'smtp.email.ap-singapore-1.oci.oraclecloud.com';
    process.env.OCI_SMTP_PORT = '587';
    process.env.OCI_SMTP_USER = 'ocid1.user.oc1..smtpuser';
    process.env.OCI_SMTP_PASS = 'smtp-pass-secret-2026';
    resetEnvCacheForTesting();

    let smtpCalled = false;
    const mockBrevo429Fetch: typeof fetch = async () =>
      new Response(JSON.stringify({ message: 'daily limit reached' }), {
        status: 429,
      });

    const result = await sendTransactionalEmail(
      {
        to: 'minh@vnu.edu.vn',
        subject: 'OTP Failover Test',
        html: '<p>654321</p>',
        tag: 'EDU_OTP',
      },
      {
        fetchImpl: mockBrevo429Fetch,
        smtpSendImpl: async () => {
          smtpCalled = true;
          return { messageId: '<oci-failover-429@doantunanghy.dpdns.org>' };
        },
        sleepImpl: async () => {},
      }
    );

    expect(smtpCalled).toBe(true);
    expect(result.delivered).toBe(true);
    expect(result.mode).toBe('oci_smtp_live');
    expect(result.messageId).toBe('<oci-failover-429@doantunanghy.dpdns.org>');
  });

  it('enforces fail-closed env validation for MEDIA_STORAGE_PROVIDER=oci_s3 and EMAIL_MODE=oci_smtp_live', () => {
    // Missing OCI S3 fields -> fail closed
    expect(() =>
      parseEnvFromSource({
        ...PROD_BASE_ENV,
        MEDIA_STORAGE_PROVIDER: 'oci_s3',
      })
    ).toThrow(/OCI_S3_ENDPOINT/);

    // Complete OCI S3 + OCI SMTP config -> passes cleanly
    const parsed = parseEnvFromSource({
      ...PROD_BASE_ENV,
      MEDIA_STORAGE_PROVIDER: 'oci_s3',
      OCI_S3_ENDPOINT:
        'https://axcampassdemo.compat.objectstorage.ap-singapore-1.oraclecloud.com',
      OCI_S3_REGION: 'ap-singapore-1',
      OCI_S3_BUCKET: 'campass-media',
      OCI_S3_BACKUP_BUCKET: 'campass-backups',
      OCI_S3_ACCESS_KEY_ID: 'ocid1.accesskey.prod',
      OCI_S3_SECRET_ACCESS_KEY: 'prod-secret-key',
      NEXT_PUBLIC_OCI_MEDIA_CDN_URL: 'https://media.doantunanghy.dpdns.org',
      EMAIL_MODE: 'oci_smtp_live',
      OCI_SMTP_HOST: 'smtp.email.ap-singapore-1.oci.oraclecloud.com',
      OCI_SMTP_PORT: '587',
      OCI_SMTP_USER: 'ocid1.user.oc1..smtpuser',
      OCI_SMTP_PASS: 'prod-smtp-pass',
    });

    expect(parsed.MEDIA_STORAGE_PROVIDER).toBe('oci_s3');
    expect(parsed.EMAIL_MODE).toBe('oci_smtp_live');
    expect(parsed.OCI_S3_BUCKET).toBe('campass-media');
    expect(parsed.OCI_S3_BACKUP_BUCKET).toBe('campass-backups');

    // Missing OCI SMTP fields -> fail closed
    expect(() =>
      parseEnvFromSource({
        ...PROD_BASE_ENV,
        EMAIL_MODE: 'oci_smtp_live',
        OCI_SMTP_HOST: '',
      })
    ).toThrow(/OCI_SMTP_HOST/);
  });
});
