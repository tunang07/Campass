import { getEnv } from '@/lib/env';

export interface TurnstileVerifyResult {
  success: boolean;
  mode: 'disabled_noop' | 'turnstile_live';
  errorCodes?: string[];
}

const TURNSTILE_TIMEOUT_MS = 3_500;

/**
 * Cloudflare Turnstile Server-Side Verifier (0 VNĐ/tháng, vô hình, không chặn sinh viên cùng Wifi KTX).
 * - Khi chưa khai báo `TURNSTILE_SECRET_KEY`: tự động cho qua (`disabled_noop`) ở giai đoạn dev/pilot.
 * - Khi đã khai báo `TURNSTILE_SECRET_KEY`: xác thực nghiêm ngặt qua `challenges.cloudflare.com` với timeout 3.5s.
 */
export async function verifyCloudflareTurnstileToken(params: {
  token?: string | null;
  remoteIp?: string | null;
  fetchImpl?: typeof fetch;
}): Promise<TurnstileVerifyResult> {
  const env = getEnv();
  const secret = env.TURNSTILE_SECRET_KEY.trim();

  if (!secret) {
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
