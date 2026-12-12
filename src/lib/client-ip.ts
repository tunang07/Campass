import { isIP } from 'node:net';

export type ClientIpSource =
  | 'cf-connecting-ip'
  | 'x-forwarded-for'
  | 'x-real-ip'
  | 'fallback';

export interface ClientIpResolution {
  ip: string;
  source: ClientIpSource;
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

  // Strip optional bracketed IPv6 + port (e.g. "[2001:db8::1]:443")
  const bracketedIpv6Match = /^\[([0-9a-fA-F:]+)\](?::\d+)?$/.exec(trimmed);
  if (bracketedIpv6Match?.[1] && isIP(bracketedIpv6Match[1]) === 6) {
    return bracketedIpv6Match[1].toLowerCase();
  }

  // Strip optional IPv4 + port (e.g. "203.0.113.10:54321")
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
 * Extracts client IP safely under Cloudflare Edge + Vercel proxy topology:
 * Priority: `cf-connecting-ip` -> first valid hop of `x-forwarded-for` -> `x-real-ip` -> `'unknown'`.
 */
export function resolveClientIp(headers: HeaderReadable): ClientIpResolution {
  const cfRay = headers.get('cf-ray')?.trim() || null;
  const cfCountry = headers.get('cf-ipcountry')?.trim() || null;
  const cfIpRaw = headers.get('cf-connecting-ip');
  const isCloudflareProxied = Boolean(cfRay || cfIpRaw);

  const cfIp = normalizeAndValidateIp(cfIpRaw);
  if (cfIp) {
    return {
      ip: cfIp,
      source: 'cf-connecting-ip',
      isCloudflareProxied: true,
      cfRay,
      cfCountry,
    };
  }

  const forwardedFor = headers.get('x-forwarded-for');
  if (forwardedFor) {
    const hops = forwardedFor.split(',');
    for (const hop of hops) {
      const validHop = normalizeAndValidateIp(hop);
      if (validHop) {
        return {
          ip: validHop,
          source: 'x-forwarded-for',
          isCloudflareProxied,
          cfRay,
          cfCountry,
        };
      }
    }
  }

  const realIp = normalizeAndValidateIp(headers.get('x-real-ip'));
  if (realIp) {
    return {
      ip: realIp,
      source: 'x-real-ip',
      isCloudflareProxied,
      cfRay,
      cfCountry,
    };
  }

  return {
    ip: 'unknown',
    source: 'fallback',
    isCloudflareProxied,
    cfRay,
    cfCountry,
  };
}

export function extractClientIp(headers: HeaderReadable): string {
  return resolveClientIp(headers).ip;
}
