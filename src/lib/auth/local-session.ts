import { hmacSha256Hex, verifyHmacSha256 } from '@/lib/crypto';

export const LOCAL_DEMO_COOKIE_NAME = 'campass_local_session';
export const LOCAL_SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const CLOCK_SKEW_TOLERANCE_MS = 5 * 60 * 1000;

export interface LocalSessionPayload {
  userId: string;
  email: string;
  issuedAt: number;
}

export interface LocalSessionCookieOptions {
  httpOnly: true;
  secure: boolean;
  sameSite: 'lax';
  path: '/';
  maxAge: number;
}

export function buildLocalSessionCookieOptions(
  isProduction: boolean = process.env.NODE_ENV === 'production'
): LocalSessionCookieOptions {
  return {
    httpOnly: true,
    secure: isProduction,
    sameSite: 'lax',
    path: '/',
    maxAge: Math.floor(LOCAL_SESSION_TTL_MS / 1000),
  };
}

export function encodeSignedLocalSession(payload: LocalSessionPayload): string {
  const json = JSON.stringify(payload);
  const b64 = Buffer.from(json, 'utf8').toString('base64url');
  const sig = hmacSha256Hex(b64, 'local_demo_session');
  return `${b64}.${sig}`;
}

export function decodeSignedLocalSession(
  token: string | undefined,
  nowMs?: number
): LocalSessionPayload | null {
  if (!token) return null;
  const parts = token.split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    return null;
  }

  const [b64, sig] = parts;
  if (!verifyHmacSha256(b64, sig, 'local_demo_session')) {
    return null;
  }

  try {
    const parsed = JSON.parse(
      Buffer.from(b64, 'base64url').toString('utf8')
    ) as LocalSessionPayload;

    if (
      !parsed.userId ||
      !parsed.email ||
      typeof parsed.issuedAt !== 'number' ||
      !Number.isFinite(parsed.issuedAt)
    ) {
      return null;
    }

    const currentNowMs = nowMs ?? Date.now();
    if (
      parsed.issuedAt > currentNowMs + CLOCK_SKEW_TOLERANCE_MS ||
      currentNowMs - parsed.issuedAt > LOCAL_SESSION_TTL_MS
    ) {
      return null;
    }

    return parsed;
  } catch {
    return null;
  }
}
