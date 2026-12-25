/**
 * Canonical Domain & Origin Guard for CamPass (Single Source of Truth).
 * Luôn ưu tiên đọc từ biến môi trường `NEXT_PUBLIC_APP_URL` và `NEXT_PUBLIC_SUPPORT_EMAIL`,
 * tuyệt đối không hardcode tên miền cá nhân tạm thời.
 */
export const CAMPASS_VERSION = '5.0.0' as const;
export const CAMPASS_RELEASE = `campass@${CAMPASS_VERSION}` as const;

const DEFAULT_ROOT_DOMAIN = 'campass.vn';
const DEFAULT_PROD_HOST = DEFAULT_ROOT_DOMAIN;

function extractHostnameSafe(
  rawUrl: string | undefined,
  fallbackHost: string
): string {
  if (!rawUrl) return fallbackHost;
  try {
    return new URL(rawUrl).hostname.toLowerCase();
  } catch {
    return fallbackHost;
  }
}

export const DOMAIN_TOPOLOGY = {
  rootDomain: DEFAULT_ROOT_DOMAIN,
  wildcardOrigin: `https://*.${DEFAULT_ROOT_DOMAIN}`,
  productionHost: DEFAULT_PROD_HOST,
  productionUrl: `https://${DEFAULT_PROD_HOST}`,
  stagingHost: `staging.${DEFAULT_ROOT_DOMAIN}`,
  stagingUrl: `https://staging.${DEFAULT_ROOT_DOMAIN}`,
  transactionalSenderEmail: `noreply@${DEFAULT_ROOT_DOMAIN}`,
  transactionalSenderName: 'CamPass Ha Noi',
  supportEmail: `support@${DEFAULT_ROOT_DOMAIN}`,
  timezone: 'Asia/Ho_Chi_Minh',
} as const;

export const DEFAULT_PUBLIC_SUPPORT_EMAIL = DOMAIN_TOPOLOGY.supportEmail;

const BASIC_EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function resolveCanonicalOrigin(
  configuredAppUrl: string | undefined = process.env.NEXT_PUBLIC_APP_URL
): string {
  const trimmed = (configuredAppUrl ?? '').trim();
  if (trimmed) {
    try {
      return new URL(trimmed).origin;
    } catch {
      // Fall through to default below
    }
  }
  return process.env.NODE_ENV === 'production'
    ? DOMAIN_TOPOLOGY.productionUrl
    : 'http://localhost:3000';
}

export function resolvePublicSupportEmail(
  configuredEmail: string | undefined = process.env.NEXT_PUBLIC_SUPPORT_EMAIL,
  configuredAppUrl: string | undefined = process.env.NEXT_PUBLIC_APP_URL
): string {
  const trimmed = configuredEmail?.trim();
  if (trimmed && BASIC_EMAIL_PATTERN.test(trimmed)) {
    return trimmed;
  }

  const publicAppHostname = extractHostnameSafe(configuredAppUrl, '');
  if (
    publicAppHostname &&
    publicAppHostname !== 'localhost' &&
    publicAppHostname !== '127.0.0.1' &&
    !publicAppHostname.endsWith('.vercel.app')
  ) {
    return `support@${publicAppHostname.replace(/^www\./, '')}`;
  }

  const senderFallback = process.env.BREVO_SENDER_EMAIL?.trim();
  if (senderFallback && BASIC_EMAIL_PATTERN.test(senderFallback)) {
    const senderDomain = senderFallback.split('@')[1]?.toLowerCase();
    if (senderDomain) {
      return `support@${senderDomain}`;
    }
  }

  return DEFAULT_PUBLIC_SUPPORT_EMAIL;
}

export const PUBLIC_SUPPORT_EMAIL: string = resolvePublicSupportEmail();

export function getActiveCanonicalHost(appUrl?: string): string {
  return extractHostnameSafe(
    appUrl ?? process.env.NEXT_PUBLIC_APP_URL,
    DOMAIN_TOPOLOGY.productionHost
  );
}

export function isTrustedCamPassOrigin(
  originUrl: string,
  configuredAppUrl?: string
): boolean {
  try {
    const parsed = new URL(originUrl);
    const host = parsed.hostname.toLowerCase();
    if (host === 'localhost' || host === '127.0.0.1') {
      if (process.env.NODE_ENV === 'production') {
        return false;
      }
      return parsed.protocol === 'http:' || parsed.protocol === 'https:';
    }
    if (parsed.protocol !== 'https:') {
      return false;
    }
    const activeHost = getActiveCanonicalHost(configuredAppUrl);
    return (
      host === activeHost ||
      host === DOMAIN_TOPOLOGY.productionHost ||
      host === DOMAIN_TOPOLOGY.stagingHost ||
      host.endsWith(`.${DOMAIN_TOPOLOGY.rootDomain}`)
    );
  } catch {
    return false;
  }
}

/**
 * Kiểm tra request có đang cố tình đánh thẳng vào `*.vercel.app` để né tên miền chính thức trên Production hay không.
 */
export function isDirectVercelOriginBypass(params: {
  requestHost: string | null | undefined;
  configuredAppUrl?: string;
  vercelEnv?: string;
}): boolean {
  const rawHost =
    (params.requestHost ?? '').trim().toLowerCase().split(':')[0] ?? '';
  if (!rawHost || !rawHost.endsWith('.vercel.app')) {
    return false;
  }

  // Chỉ chặn trên Vercel Production thật — TUYỆT ĐỐI không dùng NODE_ENV để tránh tự chặn Vercel Preview.
  if (params.vercelEnv !== 'production') {
    return false;
  }

  const canonicalHost = getActiveCanonicalHost(params.configuredAppUrl);
  if (
    !canonicalHost ||
    canonicalHost === 'localhost' ||
    canonicalHost === '127.0.0.1' ||
    canonicalHost.endsWith('.vercel.app')
  ) {
    return false;
  }

  return rawHost !== canonicalHost;
}
