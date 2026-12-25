import { NextRequest } from 'next/server';
import { afterEach, describe, expect, it } from 'vitest';
import { GET as getHealth } from '@/app/api/health/route';
import { CAMPASS_VERSION, DOMAIN_TOPOLOGY } from '@/lib/domain';
import { resetEnvCacheForTesting } from '@/lib/env';
import { buildStructuredLogEntry, resolveRequestId } from '@/lib/logger';

describe('GET /api/health', () => {
  const prevSecret = process.env.HEALTHCHECK_SECRET;

  afterEach(() => {
    if (prevSecret === undefined) {
      delete process.env.HEALTHCHECK_SECRET;
    } else {
      process.env.HEALTHCHECK_SECRET = prevSecret;
    }
    resetEnvCacheForTesting();
  });

  it('returns minimal payload without internal config when x-health-secret is absent, and returns full diagnostics when authorized', async () => {
    process.env.HEALTHCHECK_SECRET = 'unit-test-health-secret-key';
    resetEnvCacheForTesting();

    const publicResp = await getHealth(
      new NextRequest(
        'http://localhost:3000/api/health?token=unit-test-health-secret-key'
      )
    );
    expect(publicResp.status).toBe(200);
    expect(publicResp.headers.get('cache-control')).toContain('no-store');
    const publicPayload = (await publicResp.json()) as Record<string, unknown>;
    expect(publicPayload.ok).toBe(true);
    expect(publicPayload.status).toBe('ok');
    expect(typeof publicPayload.timestamp).toBe('string');
    expect(publicPayload).not.toHaveProperty('emailSender');
    expect(publicPayload).not.toHaveProperty('mediaStorageProvider');
    expect(publicPayload).not.toHaveProperty('domain');
    expect(publicPayload).not.toHaveProperty('edge');

    const response = await getHealth(
      new NextRequest('http://localhost:3000/api/health', {
        headers: {
          'x-health-secret': 'unit-test-health-secret-key',
        },
      })
    );
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toContain('no-store');

    const payload = (await response.json()) as {
      ok: boolean;
      status: string;
      service: string;
      version: string;
      edition: string;
      emailMode: string;
      emailSender: string;
      domain: {
        productionHost: string;
        stagingHost: string;
        supportEmail: string;
      };
      timezone: string;
    };

    expect(response.headers.get('x-request-id')).toBeTruthy();
    expect(payload.ok).toBe(true);
    expect(payload.status).toBe('ok');
    expect(payload.service).toBe('campass-hanoi');
    expect(payload.version).toBe(CAMPASS_VERSION);
    expect(payload.edition).toBe('managed-cloud');
    expect(['console', 'brevo_live']).toContain(payload.emailMode);
    expect(payload.emailSender).toBe(DOMAIN_TOPOLOGY.transactionalSenderEmail);
    expect(payload.domain.productionHost).toBe(DOMAIN_TOPOLOGY.productionHost);
    expect(payload.domain.stagingHost).toBe(DOMAIN_TOPOLOGY.stagingHost);
    expect(payload.domain.supportEmail).toBe(DOMAIN_TOPOLOGY.supportEmail);
    expect(payload.timezone).toBe('Asia/Ho_Chi_Minh');
  });

  it('trusts x-vercel-forwarded-for while rejecting spoofed cf-connecting-ip without leaking raw IP', async () => {
    process.env.HEALTHCHECK_SECRET = 'unit-test-health-secret-key';
    resetEnvCacheForTesting();

    const spoofedReq = new NextRequest('https://campass.vn/api/health', {
      headers: {
        'x-health-secret': 'unit-test-health-secret-key',
        'cf-connecting-ip': '203.113.152.10',
        'cf-ray': '8f1234567890abcd-HAN',
      },
    });
    const spoofedResp = await getHealth(spoofedReq);
    expect(spoofedResp.status).toBe(200);
    const spoofedPayload = (await spoofedResp.json()) as {
      edge: {
        cloudflareProxied: boolean;
        vercelEdgeVerified: boolean;
        clientIpSource: string;
      };
    };
    expect(spoofedPayload.edge.cloudflareProxied).toBe(true);
    expect(spoofedPayload.edge.vercelEdgeVerified).toBe(false);
    expect(spoofedPayload.edge.clientIpSource).toBe('fallback');

    const vercelReq = new NextRequest('https://campass.vn/api/health', {
      headers: {
        'x-health-secret': 'unit-test-health-secret-key',
        'x-vercel-forwarded-for': '203.113.152.10',
      },
    });
    const vercelResp = await getHealth(vercelReq);
    const vercelPayload = (await vercelResp.json()) as {
      edge: { vercelEdgeVerified: boolean; clientIpSource: string };
    };
    expect(vercelPayload.edge.vercelEdgeVerified).toBe(true);
    expect(vercelPayload.edge.clientIpSource).toBe('x-vercel-forwarded-for');
    expect(JSON.stringify(vercelPayload)).not.toContain('203.113.152.10');
  });

  it('builds structured JSON logs with requestId and recursively redacts PII/secrets', () => {
    const reqHeaders = new Headers({ 'x-request-id': 'req-trace-998877' });
    expect(resolveRequestId(reqHeaders)).toBe('req-trace-998877');

    const entry = buildStructuredLogEntry({
      level: 'warn',
      event: 'auth.failed for student@sis.hust.edu.vn phone 0987654321',
      requestId: 'req-trace-998877',
      durationMs: 12.3456,
      meta: {
        password: 'SuperSecretPassword!',
        nested: {
          phoneEncrypted: 'v2:00112233445566778899aabb:00112233445566778899aabbccddeeff:deadbeef',
          note: 'Authorization: Bearer top-secret-jwt-token',
          userEmail: 'alice@hust.edu.vn',
        },
        safeCount: 3,
      },
    });

    const serialized = JSON.stringify(entry);
    expect(entry.requestId).toBe('req-trace-998877');
    expect(entry.durationMs).toBe(12.35);
    expect(serialized).not.toContain('SuperSecretPassword!');
    expect(serialized).not.toContain('0987654321');
    expect(serialized).not.toContain('student@sis.hust.edu.vn');
    expect(serialized).not.toContain('alice@hust.edu.vn');
    expect(serialized).not.toContain('top-secret-jwt-token');
    expect(serialized).not.toContain('deadbeef');
    expect(entry.meta?.safeCount).toBe(3);
  });
});
