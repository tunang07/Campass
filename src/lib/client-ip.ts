import { isIP } from 'node:net';

export type ClientIpSource =
  | 'x-vercel-forwarded-for'
  | 'cf-connecting-ip'
  | 'fallback';

export interface ClientIpResolution {
  ip: string;
  source: ClientIpSource;
  isVercelEdgeVerified: boolean;
  isCloudflareProxied: boolean;
  cfRay: string | null;
  cfCountry: string | null;
}

export interface HeaderReadable {
  get(name: string): string | null;
}

function normalizeAndValidateIp(raw: string | null | undefined): string | null {
  if (!raw) {
    return null;
  }
  const trimmed = raw.trim();
  if (trimmed.length === 0 || trimmed.length > 64) {
    return null;
  }

  const bracketedIpv6Match = /^\[([0-9a-fA-F:]+)\](?::\d+)?$/.exec(trimmed);
  if (bracketedIpv6Match?.[1] && isIP(bracketedIpv6Match[1]) === 6) {
    return bracketedIpv6Match[1].toLowerCase();
  }

  const ipv4PortMatch = /^(\d{1,3}(?:\.\d{1,3}){3}):\d+$/.exec(trimmed);
  if (ipv4PortMatch?.[1] && isIP(ipv4PortMatch[1]) === 4) {
    return ipv4PortMatch[1];
  }

  if (isIP(trimmed) !== 0) {
    return trimmed.toLowerCase();
  }

  return null;
}

/**
 * Zero-Trust Client IP Extractor (CamPass v5.1 Lean-Production):
 * - Mặc định CHỈ tin `x-vercel-forwarded-for` do hạ tầng biên Vercel ghi đè trực tiếp từ TCP peer.
 * - CHỈ đọc `cf-connecting-ip` khi `process.env.TRUST_CLOUDFLARE_PROXY === 'true'` (khi lưu lượng đi qua Cloudflare Proxy).
 * - Bác bỏ hoàn toàn `x-forwarded-for` và `x-real-ip` để chặn giả mạo IP vượt Rate Limit.
 */
export function resolveClientIp(headers: HeaderReadable): ClientIpResolution {
  const cfRay = headers.get('cf-ray')?.trim() || null;
  const cfCountry = headers.get('cf-ipcountry')?.trim() || null;
  const isCloudflareProxied = Boolean(cfRay);

  const vercelForwarded = headers.get('x-vercel-forwarded-for');
  let trustedVercelHop: string | null = null;
  if (vercelForwarded) {
    const hops = vercelForwarded
      .split(',')
      .map((hop) => normalizeAndValidateIp(hop))
      .filter((hop): hop is string => hop !== null);

    // Lấy hop cuối cùng do chính Edge của Vercel gắn vào (không tin prefix phía trái)
    trustedVercelHop = hops[hops.length - 1] ?? null;
  }

  if (process.env.TRUST_CLOUDFLARE_PROXY === 'true') {
    const cfConnectingIp = normalizeAndValidateIp(
      headers.get('cf-connecting-ip')
    );
    if (cfConnectingIp) {
      return {
        ip: cfConnectingIp,
        source: 'cf-connecting-ip',
        isVercelEdgeVerified: Boolean(trustedVercelHop),
        isCloudflareProxied: true,
        cfRay,
        cfCountry,
      };
    }
  }

  if (trustedVercelHop) {
    return {
      ip: trustedVercelHop,
      source: 'x-vercel-forwarded-for',
      isVercelEdgeVerified: true,
      isCloudflareProxied,
      cfRay,
      cfCountry,
    };
  }

  return {
    ip: 'unknown',
    source: 'fallback',
    isVercelEdgeVerified: false,
    isCloudflareProxied,
    cfRay,
    cfCountry,
  };
}

export function extractClientIp(headers: HeaderReadable): string {
  return resolveClientIp(headers).ip;
}
