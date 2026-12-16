import crypto from 'node:crypto';
import { getEnv, isTurnstileRequiredInRuntime } from '@/lib/env';

export interface TurnstileVerifyResult {
  success: boolean;
  mode: 'disabled_noop' | 'turnstile_live';
  errorCodes?: string[];
}

const TURNSTILE_TIMEOUT_MS = 3_500;

export const MEDIA_UPLOAD_PASS_COOKIE_NAME = 'campass_media_upload_pass';
export const MEDIA_UPLOAD_PASS_TTL_SECONDS = 600;
const MEDIA_UPLOAD_PASS_PURPOSE = 'media_upload_pass_v1' as const;

interface MediaUploadPassPayload {
  uid: string;
  purpose: typeof MEDIA_UPLOAD_PASS_PURPOSE;
  exp: number;
}

function deriveMediaUploadPassKey(): Buffer {
  const currentEnv = getEnv();
  const baseKeyHex =
    currentEnv.HMAC_SECRET_HEX && currentEnv.HMAC_SECRET_HEX.length === 64
      ? currentEnv.HMAC_SECRET_HEX
      : currentEnv.ENCRYPTION_KEY_V1_HEX;

  const derived = crypto.hkdfSync(
    'sha256',
    Buffer.from(baseKeyHex, 'hex'),
    Buffer.from('campass-media-upload-pass-hkdf-salt-v1', 'utf8'),
    Buffer.from(MEDIA_UPLOAD_PASS_PURPOSE, 'utf8'),
    32
  );
  return Buffer.from(derived);
}

/**
 * Ký stateless cookie `campass_media_upload_pass` (thời hạn 10 phút) ràng buộc chặt vào `uid`
 * bằng khóa dẫn xuất HKDF-SHA256 + HMAC-SHA256.
 */
export function issueMediaUploadPassToken(
  userId: string,
  nowMs: number = Date.now(),
  ttlSeconds: number = MEDIA_UPLOAD_PASS_TTL_SECONDS
): string {
  const exp = Math.floor(nowMs / 1000) + ttlSeconds;
  const payload: MediaUploadPassPayload = {
    uid: userId,
    purpose: MEDIA_UPLOAD_PASS_PURPOSE,
    exp,
  };
  const encodedPayload = Buffer.from(JSON.stringify(payload), 'utf8').toString(
    'base64url'
  );
  const key = deriveMediaUploadPassKey();
  const sigHex = crypto
    .createHmac('sha256', key)
    .update(encodedPayload, 'utf8')
    .digest('hex');

  return `${encodedPayload}.${sigHex}`;
}

/**
 * Kiểm chứng cookie `campass_media_upload_pass` bằng `crypto.timingSafeEqual` và đối chiếu đúng `expectedUserId`.
 */
export function verifyMediaUploadPassToken(
  rawToken: string | undefined | null,
  expectedUserId: string,
  nowMs: number = Date.now()
): boolean {
  if (!rawToken || !expectedUserId) {
    return false;
  }

  const dotIdx = rawToken.indexOf('.');
  if (dotIdx <= 0 || dotIdx !== rawToken.lastIndexOf('.')) {
    return false;
  }

  const encodedPayload = rawToken.slice(0, dotIdx);
  const providedSigHex = rawToken.slice(dotIdx + 1);
  if (!/^[0-9a-fA-F]{64}$/.test(providedSigHex)) {
    return false;
  }

  let key: Buffer;
  try {
    key = deriveMediaUploadPassKey();
  } catch {
    return false;
  }

  const expectedSig = crypto
    .createHmac('sha256', key)
    .update(encodedPayload, 'utf8')
    .digest();
  const providedSig = Buffer.from(providedSigHex, 'hex');
  if (
    expectedSig.length !== providedSig.length ||
    !crypto.timingSafeEqual(expectedSig, providedSig)
  ) {
    return false;
  }

  try {
    const decoded = JSON.parse(
      Buffer.from(encodedPayload, 'base64url').toString('utf8')
    ) as Partial<MediaUploadPassPayload>;

    if (
      typeof decoded.uid !== 'string' ||
      decoded.purpose !== MEDIA_UPLOAD_PASS_PURPOSE ||
      typeof decoded.exp !== 'number' ||
      !Number.isFinite(decoded.exp)
    ) {
      return false;
    }

    const nowSec = Math.floor(nowMs / 1000);
    if (decoded.exp <= nowSec) {
      return false;
    }

    const uidCandidate = Buffer.from(decoded.uid, 'utf8');
    const uidExpected = Buffer.from(expectedUserId, 'utf8');
    if (uidCandidate.length !== uidExpected.length) {
      return false;
    }

    return crypto.timingSafeEqual(uidCandidate, uidExpected);
  } catch {
    return false;
  }
}

/**
 * Cloudflare Turnstile Server-Side Verifier (0 VNĐ/tháng, vô hình, không chặn sinh viên cùng Wifi KTX).
 * - Trên Production runtime thực (ngoài `next build` & local demo): bắt buộc fail-closed nếu thiếu `TURNSTILE_SECRET_KEY`.
 * - Ở giai đoạn dev/test chưa khai báo `TURNSTILE_SECRET_KEY`: tự động cho qua (`disabled_noop`).
 * - Khi đã khai báo `TURNSTILE_SECRET_KEY`: xác thực nghiêm ngặt qua `challenges.cloudflare.com` với timeout 3.5s.
 */
export async function verifyCloudflareTurnstileToken(params: {
  token?: string | null;
  remoteIp?: string | null;
  fetchImpl?: typeof fetch;
}): Promise<TurnstileVerifyResult> {
  let secret = '';
  let enforceFailClosedProd = false;

  try {
    const currentEnv = getEnv();
    secret = currentEnv.TURNSTILE_SECRET_KEY.trim();
    enforceFailClosedProd = isTurnstileRequiredInRuntime(currentEnv, process.env);
  } catch {
    secret = (process.env.TURNSTILE_SECRET_KEY ?? '').trim();
    const isProdNode = process.env.NODE_ENV === 'production';
    const isBuildPhase = process.env.NEXT_PHASE === 'phase-production-build';
    const isLocalPgliteDemo =
      process.env.ALLOW_LOCAL_DEMO_AUTH === 'true' &&
      (process.env.DATABASE_URL ?? '').startsWith('pglite://') &&
      process.env.VERCEL !== '1' &&
      !process.env.VERCEL_ENV;
    enforceFailClosedProd = isProdNode && !isBuildPhase && !isLocalPgliteDemo;
  }

  if (!secret) {
    if (enforceFailClosedProd) {
      return {
        success: false,
        mode: 'turnstile_live',
        errorCodes: ['missing-secret-in-production'],
      };
    }
    return { success: true, mode: 'disabled_noop' };
  }

  const candidateToken = (params.token ?? '').trim();
  if (!candidateToken) {
    return {
      success: false,
      mode: 'turnstile_live',
      errorCodes: ['missing-input-response'],
    };
  }

  const fetchFn = params.fetchImpl ?? fetch;
  const body = new URLSearchParams();
  body.set('secret', secret);
  body.set('response', candidateToken);
  if (params.remoteIp && params.remoteIp !== 'unknown') {
    body.set('remoteip', params.remoteIp);
  }

  try {
    const resp = await fetchFn(
      'https://challenges.cloudflare.com/turnstile/v0/siteverify',
      {
        method: 'POST',
        headers: {
          'content-type': 'application/x-www-form-urlencoded',
        },
        body: body.toString(),
        signal: AbortSignal.timeout(TURNSTILE_TIMEOUT_MS),
      }
    );

    if (!resp.ok) {
      return {
        success: false,
        mode: 'turnstile_live',
        errorCodes: [`http-${resp.status}`],
      };
    }

    const data = (await resp.json()) as {
      success?: boolean;
      'error-codes'?: string[];
    };

    return {
      success: Boolean(data.success),
      mode: 'turnstile_live',
      errorCodes: data['error-codes'],
    };
  } catch {
    return {
      success: false,
      mode: 'turnstile_live',
      errorCodes: ['network-error'],
    };
  }
}
