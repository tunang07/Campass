import { NextRequest } from 'next/server';
import { describe, expect, it } from 'vitest';
import { GET as getHealth } from '@/app/api/health/route';
import { CAMPASS_VERSION, DOMAIN_TOPOLOGY } from '@/lib/domain';

describe('GET /api/health', () => {
  it('returns 200 OK with v4.1 Cloudflare domain & legal non-commercial metadata', async () => {
    const response = await getHealth(
      new NextRequest('http://localhost:3000/api/health')
    );
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toContain('no-store');

    const payload = (await response.json()) as {
      status: string;
      service: string;
      version: string;
      edition: string;
      legalPositioning: string;
      emailMode: string;
      emailSender: string;
      domain: {
        productionHost: string;
        stagingHost: string;
        supportEmail: string;
      };
      timezone: string;
    };

    expect(payload.status).toBe('ok');
    expect(payload.service).toBe('campass-hn-v5');
    expect(payload.version).toBe(CAMPASS_VERSION);
    expect(payload.edition).toBe('cloudflare-custom-domain');
    expect(payload.legalPositioning).toBe('NON_COMMERCIAL_COMMUNITY_BULLETIN');
    expect(['console', 'brevo_live']).toContain(payload.emailMode);
    expect(payload.emailSender).toBe(DOMAIN_TOPOLOGY.transactionalSenderEmail);
    expect(payload.domain.productionHost).toBe('campass.doantunanghy.dpdns.org');
    expect(payload.domain.stagingHost).toBe('staging.campass.doantunanghy.dpdns.org');
    expect(payload.domain.supportEmail).toBe('support@doantunanghy.dpdns.org');
    expect(payload.timezone).toBe('Asia/Ho_Chi_Minh');
  });

  it('trusts x-vercel-forwarded-for while rejecting spoofed cf-connecting-ip without leaking raw IP', async () => {
    const spoofedReq = new NextRequest('https://campass.doantunanghy.dpdns.org/api/health', {
      headers: {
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

    const vercelReq = new NextRequest('https://campass.doantunanghy.dpdns.org/api/health', {
      headers: {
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
});
