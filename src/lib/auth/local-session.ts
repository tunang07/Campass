import { hmacSha256Hex, verifyHmacSha256 } from '@/lib/crypto';

export const LOCAL_DEMO_COOKIE_NAME = 'campass_local_session';

export interface LocalSessionPayload {
  userId: string;
  email: string;
  issuedAt: number;
}

export function encodeSignedLocalSession(payload: LocalSessionPayload): string {
  const json = JSON.stringify(payload);
  const b64 = Buffer.from(json, 'utf8').toString('base64url');
  const sig = hmacSha256Hex(b64, 'local_demo_session');
  return `${b64}.${sig}`;
}

export function decodeSignedLocalSession(
  token: string | undefined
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

    if (!parsed.userId || !parsed.email) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}
