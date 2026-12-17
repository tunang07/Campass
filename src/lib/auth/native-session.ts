import crypto from 'node:crypto';
import { hmacSha256Hex, verifyHmacSha256 } from '@/lib/crypto';

export const NATIVE_SESSION_COOKIE_NAME = 'campass_session';
export const NATIVE_SESSION_TTL_MS = 14 * 24 * 60 * 60 * 1000;
const CLOCK_SKEW_TOLERANCE_MS = 5 * 60 * 1000;
const NATIVE_SESSION_HMAC_CONTEXT = 'native_pg_session_v1';

const SCRYPT_N = 16_384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const SCRYPT_KEYLEN = 64;

export interface NativeSessionPayload {
  v: 1;
  userId: string;
  email: string;
  sver: number;
  iat: number;
  exp: number;
}

export interface NativeSessionCookieOptions {
  httpOnly: true;
  secure: boolean;
  sameSite: 'lax';
  path: '/';
  maxAge: number;
}

export function buildNativeSessionCookieOptions(
  isProduction: boolean = process.env.NODE_ENV === 'production'
): NativeSessionCookieOptions {
  return {
    httpOnly: true,
    secure: isProduction,
    sameSite: 'lax',
    path: '/',
    maxAge: Math.floor(NATIVE_SESSION_TTL_MS / 1000),
  };
}

export function encodeSignedNativeSession(params: {
  userId: string;
  email: string;
  sessionVersion: number;
  nowMs?: number;
}): string {
  const iat = params.nowMs ?? Date.now();
  const payload: NativeSessionPayload = {
    v: 1,
    userId: params.userId,
    email: params.email.trim().toLowerCase(),
    sver: Math.max(1, Math.trunc(params.sessionVersion)),
    iat,
    exp: iat + NATIVE_SESSION_TTL_MS,
  };
  const b64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = hmacSha256Hex(b64, NATIVE_SESSION_HMAC_CONTEXT);
  return `${b64}.${sig}`;
}

export function decodeSignedNativeSession(
  token: string | undefined,
  nowMs?: number
): NativeSessionPayload | null {
  if (!token) {
    return null;
  }
  const parts = token.split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    return null;
  }

  const [b64, sig] = parts;
  if (!verifyHmacSha256(b64, sig, NATIVE_SESSION_HMAC_CONTEXT)) {
    return null;
  }

  try {
    const parsed = JSON.parse(
      Buffer.from(b64, 'base64url').toString('utf8')
    ) as Partial<NativeSessionPayload>;

    if (
      parsed.v !== 1 ||
      typeof parsed.userId !== 'string' ||
      parsed.userId.length < 8 ||
      typeof parsed.email !== 'string' ||
      parsed.email.length < 3 ||
      typeof parsed.sver !== 'number' ||
      !Number.isInteger(parsed.sver) ||
      parsed.sver < 1 ||
      typeof parsed.iat !== 'number' ||
      !Number.isFinite(parsed.iat) ||
      typeof parsed.exp !== 'number' ||
      !Number.isFinite(parsed.exp)
    ) {
      return null;
    }

    const currentNowMs = nowMs ?? Date.now();
    if (
      parsed.iat > currentNowMs + CLOCK_SKEW_TOLERANCE_MS ||
      currentNowMs >= parsed.exp
    ) {
      return null;
    }

    return parsed as NativeSessionPayload;
  } catch {
    return null;
  }
}

export async function hashNativePasswordScrypt(
  plainPassword: string
): Promise<string> {
  const salt = crypto.randomBytes(16);
  const derivedKey = await new Promise<Buffer>((resolve, reject) => {
    crypto.scrypt(
      plainPassword.normalize('NFKC'),
      salt,
      SCRYPT_KEYLEN,
      { N: SCRYPT_N, r: SCRYPT_R, p: SCRYPT_P, maxmem: 32 * 1024 * 1024 },
      (err, key) => {
        if (err) reject(err);
        else resolve(key);
      }
    );
  });
  return `scrypt$${SCRYPT_N}$${SCRYPT_R}$${SCRYPT_P}$${salt.toString('base64url')}$${derivedKey.toString('base64url')}`;
}

export async function verifyNativePasswordScrypt(
  plainPassword: string,
  encodedHash: string
): Promise<boolean> {
  const parts = encodedHash.split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') {
    return false;
  }

  const n = Number(parts[1]);
  const r = Number(parts[2]);
  const p = Number(parts[3]);
  if (
    !Number.isInteger(n) ||
    n < 1024 ||
    n > 65_536 ||
    !Number.isInteger(r) ||
    r < 1 ||
    r > 16 ||
    !Number.isInteger(p) ||
    p < 1 ||
    p > 4
  ) {
    return false;
  }

  try {
    const salt = Buffer.from(parts[4]!, 'base64url');
    const expectedKey = Buffer.from(parts[5]!, 'base64url');
    if (salt.length < 16 || expectedKey.length !== SCRYPT_KEYLEN) {
      return false;
    }

    const derivedKey = await new Promise<Buffer>((resolve, reject) => {
      crypto.scrypt(
        plainPassword.normalize('NFKC'),
        salt,
        expectedKey.length,
        { N: n, r, p, maxmem: 64 * 1024 * 1024 },
        (err, key) => {
          if (err) reject(err);
          else resolve(key);
        }
      );
    });

    return crypto.timingSafeEqual(derivedKey, expectedKey);
  } catch {
    return false;
  }
}
