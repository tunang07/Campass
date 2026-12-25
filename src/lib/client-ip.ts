import { isIP } from 'node:net';
import { timingSafeEqualStrings } from '@/lib/crypto';
import { logStructured } from '@/lib/logger';

let hasWarnedMissingCfOriginSecret = false;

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

function isValidPortString(portStr: string): boolean {
  if (!/^[1-9]\d{0,4}$/.test(portStr)) {
    return false;
  }
  const port = Number(portStr);
  return Number.isInteger(port) && port >= 1 && port <= 65535;
}

function stripIpv6ZoneIndex(candidate: string): string | null {
  const percentIdx = candidate.indexOf('%');
  if (percentIdx === -1) {
    return candidate;
  }
  const addrPart = candidate.slice(0, percentIdx);
  const zonePart = candidate.slice(percentIdx + 1);
  // RFC 4007 zone index chỉ hợp lệ cho IPv6 với định danh interface chuẩn
  if (!/^[A-Za-z0-9._-]{1,16}$/.test(zonePart)) {
    return null;
  }
  return isIP(addrPart) === 6 ? addrPart : null;
}

export function normalizeAndValidateIp(
  raw: string | null | undefined
): string | null {
  if (!raw) {
    return null;
  }
  const trimmed = raw.trim();
  if (trimmed.length === 0 || trimmed.length > 96) {
    return null;
  }

  // 1. Bracketed IPv6: [2001:db8::1], [2001:db8::1]:443, [fe80::1%eth0]:8080
  if (trimmed.startsWith('[')) {
    const closeBracketIdx = trimmed.indexOf(']');
    if (closeBracketIdx <= 1) {
      return null;
    }
    const insideBrackets = trimmed.slice(1, closeBracketIdx);
    const remainder = trimmed.slice(closeBracketIdx + 1);
    if (remainder.length > 0) {
      if (!remainder.startsWith(':')) {
        return null;
      }
      const portStr = remainder.slice(1);
      if (!isValidPortString(portStr)) {
        return null;
      }
    }
    const withoutZone = stripIpv6ZoneIndex(insideBrackets);
    if (!withoutZone || isIP(withoutZone) !== 6) {
      return null;
    }
    return withoutZone.toLowerCase();
  }

  // 2. IPv4 kèm port hợp lệ (1..65535): 203.0.113.10:8080
  const ipv4WithColonMatch = /^(\d{1,3}(?:\.\d{1,3}){3}):(.*)$/.exec(trimmed);
  if (ipv4WithColonMatch) {
    const ipv4Part = ipv4WithColonMatch[1];
    const portPart = ipv4WithColonMatch[2];
    if (
      ipv4Part &&
      portPart !== undefined &&
      isValidPortString(portPart) &&
      isIP(ipv4Part) === 4
    ) {
      return ipv4Part;
    }
    return null;
  }

  // 3. Địa chỉ IPv4 hoặc IPv6 thuần (hỗ trợ cắt hậu tố zone index %eth0 hợp lệ trên IPv6)
  const withoutZone = stripIpv6ZoneIndex(trimmed);
  if (!withoutZone) {
    return null;
  }

  const ipVersion = isIP(withoutZone);
  if (ipVersion === 4) {
    return withoutZone;
  }
  if (ipVersion === 6) {
    return withoutZone.toLowerCase();
  }

  return null;
}

/**
 * Zero-Trust Client IP Extractor (CamPass v5.1 Lean-Production — HIGH-01 Hardened):
 * - Mặc định CHỈ tin `x-vercel-forwarded-for` do hạ tầng biên Vercel ghi đè trực tiếp từ TCP peer.
 * - Khi `TRUST_CLOUDFLARE_PROXY === 'true'`: CHỈ chấp nhận `cf-connecting-ip` nếu:
 *   1. Có `cf-ray` khác rỗng,
 *   2. Đã cấu hình `CLOUDFLARE_ORIGIN_SECRET` và header `x-campass-cf-origin-secret` khớp timing-safe,
 *   3. `cf-connecting-ip` là IP chuẩn (`node:net.isIP`).
 * - Bác bỏ hoàn toàn `x-forwarded-for`, `x-real-ip` và mọi chuỗi bẩn/giả mạo.
 */
export function resolveClientIp(headers: HeaderReadable): ClientIpResolution {
  const rawCfRay = headers.get('cf-ray')?.trim() ?? '';
  const cfRay =
    rawCfRay.length > 0 && rawCfRay.length <= 128 ? rawCfRay : null;
  const cfCountry = headers.get('cf-ipcountry')?.trim() || null;
  const isCloudflareProxied = cfRay !== null;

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

  if (process.env.TRUST_CLOUDFLARE_PROXY === 'true' && cfRay !== null) {
    const expectedOriginSecret = (
      process.env.CLOUDFLARE_ORIGIN_SECRET ?? ''
    ).trim();
    const providedOriginSecret = (
      headers.get('x-campass-cf-origin-secret') ?? ''
    ).trim();

    if (expectedOriginSecret.length === 0) {
      if (
        process.env.NODE_ENV === 'production' &&
        !hasWarnedMissingCfOriginSecret
      ) {
        hasWarnedMissingCfOriginSecret = true;
        logStructured({
          level: 'warn',
          event: 'security.cloudflare_origin_secret_missing',
          meta: {
            detail:
              'TRUST_CLOUDFLARE_PROXY=true nhưng thiếu CLOUDFLARE_ORIGIN_SECRET — từ chối tin cf-connecting-ip (fail-closed).',
          },
        });
      }
    } else if (
      providedOriginSecret.length > 0 &&
      timingSafeEqualStrings(providedOriginSecret, expectedOriginSecret)
    ) {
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

function expandIpv6ToHextets(ipv6: string): number[] | null {
  let working = ipv6.trim().toLowerCase();
  const zoneIdx = working.indexOf('%');
  if (zoneIdx !== -1) {
    working = working.slice(0, zoneIdx);
  }

  // Hỗ trợ dạng nhúng IPv4 ở cuối (vd ::ffff:203.0.113.10)
  const embeddedIpv4Match = /^(.*:)(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(
    working
  );
  if (embeddedIpv4Match) {
    const prefix = embeddedIpv4Match[1]!;
    const octets = [
      Number(embeddedIpv4Match[2]),
      Number(embeddedIpv4Match[3]),
      Number(embeddedIpv4Match[4]),
      Number(embeddedIpv4Match[5]),
    ];
    if (octets.some((o) => !Number.isInteger(o) || o < 0 || o > 255)) {
      return null;
    }
    const hi = ((octets[0]! << 8) | octets[1]!).toString(16);
    const lo = ((octets[2]! << 8) | octets[3]!).toString(16);
    working = `${prefix}${hi}:${lo}`;
  }

  const doubleColonParts = working.split('::');
  if (doubleColonParts.length > 2) {
    return null;
  }

  const parseSide = (side: string): number[] | null => {
    if (side.length === 0) return [];
    const tokens = side.split(':');
    const out: number[] = [];
    for (const tok of tokens) {
      if (!/^[0-9a-f]{1,4}$/.test(tok)) {
        return null;
      }
      out.push(Number.parseInt(tok, 16));
    }
    return out;
  };

  if (doubleColonParts.length === 1) {
    const full = parseSide(doubleColonParts[0]!);
    return full && full.length === 8 ? full : null;
  }

  const left = parseSide(doubleColonParts[0]!);
  const right = parseSide(doubleColonParts[1]!);
  if (!left || !right || left.length + right.length >= 8) {
    return null;
  }

  const zeroCount = 8 - left.length - right.length;
  return [...left, ...new Array<number>(zeroCount).fill(0), ...right];
}

/**
 * Chuẩn hóa địa chỉ IP về bucket chống lách Rate-Limit:
 * - `'unknown'` -> `'unknown'`
 * - IPv4 (`203.0.113.10`) hoặc IPv4-mapped IPv6 (`::ffff:203.0.113.10`) -> `'203.0.113.10'`
 * - IPv6 loopback (`::1`) -> `'::1'`
 * - Mọi địa chỉ IPv6 toàn cục (4G/FTTH Việt Nam cấp cả prefix `/64`) -> gom về `<h0>:<h1>:<h2>:<h3>::/64`
 *   để chặn kỹ thuật xoay 2^64 địa chỉ đuôi trên cùng 1 thuê bao.
 */
export function toRateLimitIpBucket(rawIp: string | null | undefined): string {
  if (!rawIp || rawIp === 'unknown') {
    return 'unknown';
  }
  const normalized = normalizeAndValidateIp(rawIp);
  if (!normalized) {
    return 'unknown';
  }

  const version = isIP(normalized);
  if (version === 4) {
    return normalized;
  }
  if (version !== 6) {
    return 'unknown';
  }

  const hextets = expandIpv6ToHextets(normalized);
  if (!hextets) {
    return normalized;
  }

  const isLoopback =
    hextets.slice(0, 7).every((h) => h === 0) && hextets[7] === 1;
  if (isLoopback) {
    return '::1';
  }

  const isIpv4Mapped =
    hextets.slice(0, 5).every((h) => h === 0) && hextets[5] === 0xffff;
  if (isIpv4Mapped) {
    const hi = hextets[6]!;
    const lo = hextets[7]!;
    return `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
  }

  const prefix64 = hextets
    .slice(0, 4)
    .map((h) => h.toString(16))
    .join(':');
  return `${prefix64}::/64`;
}
