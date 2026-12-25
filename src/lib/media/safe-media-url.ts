/**
 * Single Source of Truth cho xác thực URL ảnh/media ở cả Server & Client (HIGH-02):
 * - Chỉ cho phép `https://` thuộc đúng CDN host đã cấu hình (`ik.imagekit.io` hoặc hostname từ
 *   `NEXT_PUBLIC_IMAGEKIT_URL_ENDPOINT` / `NEXT_PUBLIC_R2_MEDIA_CDN_URL`).
 * - Cấm tuyệt đối `data:image/svg+xml`, `javascript:`, credentials trong URL, custom port,
 *   file `.heic/.heif/.svg`, và mọi kỹ thuật path traversal (`..`, `\`, `%2e`, ký tự điều khiển).
 * - Chỉ chấp nhận đường dẫn cục bộ `/images/demo/*` hoặc `/seed-items/*` sạch không có `..`.
 */

export const MAX_SAFE_CDN_MEDIA_URL_LENGTH = 2048;
export const MAX_DEV_DATA_IMAGE_URL_LENGTH = 65_536;

const LOCAL_DEMO_PATH_REGEX = /^\/(?:seed-items|images\/demo)\/[a-zA-Z0-9._/-]+$/;
const SAFE_DEV_RASTER_DATA_IMAGE_REGEX =
  /^data:image\/(webp|jpeg|png);base64,[A-Za-z0-9+/=]+$/i;
const FORBIDDEN_MEDIA_EXT_REGEX = /\.(?:heic|heif|svg)$/i;

function containsControlChars(input: string): boolean {
  for (let i = 0; i < input.length; i += 1) {
    const code = input.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) {
      return true;
    }
  }
  return false;
}

function readPublicEnvValue(key: string): string {
  if (typeof process === 'undefined' || !process.env) {
    return '';
  }
  return (process.env[key] ?? '').trim();
}

export function getConfiguredCdnMediaHosts(
  extraConfiguredUrls: readonly string[] = []
): string[] {
  const hosts = new Set<string>(['ik.imagekit.io']);
  const candidates = [
    readPublicEnvValue('NEXT_PUBLIC_IMAGEKIT_URL_ENDPOINT'),
    readPublicEnvValue('NEXT_PUBLIC_R2_MEDIA_CDN_URL'),
    ...extraConfiguredUrls,
  ];

  for (const raw of candidates) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol === 'https:' && parsed.hostname) {
        hosts.add(parsed.hostname.toLowerCase());
      }
    } catch {
      // ignore invalid URL
    }
  }

  return Array.from(hosts);
}

export function isSafeLocalDemoMediaPath(rawUrl: string): boolean {
  const url = rawUrl.trim();
  if (
    url.length === 0 ||
    url.length > MAX_SAFE_CDN_MEDIA_URL_LENGTH ||
    containsControlChars(url)
  ) {
    return false;
  }
  if (!LOCAL_DEMO_PATH_REGEX.test(url)) {
    return false;
  }
  if (
    url.includes('..') ||
    url.includes('\\') ||
    url.includes('//') ||
    /%2e|%2f|%5c/i.test(url) ||
    FORBIDDEN_MEDIA_EXT_REGEX.test(url)
  ) {
    return false;
  }
  return true;
}

export interface SafeMediaUrlOptions {
  allowLocalDemoPaths?: boolean;
  allowDevDataImage?: boolean;
  extraConfiguredUrls?: readonly string[];
}

export function isSafeCdnMediaUrl(
  rawUrl: string,
  options?: SafeMediaUrlOptions
): boolean {
  const url = rawUrl.trim();
  if (url.length === 0 || containsControlChars(url)) {
    return false;
  }

  const allowLocalDemo = options?.allowLocalDemoPaths ?? true;
  if (
    allowLocalDemo &&
    (url.startsWith('/seed-items/') || url.startsWith('/images/demo/'))
  ) {
    return isSafeLocalDemoMediaPath(url);
  }

  const lower = url.toLowerCase();
  if (lower.startsWith('data:')) {
    // Cấm tuyệt đối data:image/svg+xml ở mọi môi trường
    if (lower.includes('svg')) {
      return false;
    }
    const isProduction = readPublicEnvValue('NODE_ENV') === 'production';
    const allowDevData = options?.allowDevDataImage ?? false;
    if (!allowDevData || isProduction) {
      return false;
    }
    return (
      url.length <= MAX_DEV_DATA_IMAGE_URL_LENGTH &&
      SAFE_DEV_RASTER_DATA_IMAGE_REGEX.test(url)
    );
  }

  if (url.length > MAX_SAFE_CDN_MEDIA_URL_LENGTH) {
    return false;
  }

  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:') {
      return false;
    }
    if (parsed.username || parsed.password) {
      return false;
    }
    if (parsed.port && parsed.port !== '443') {
      return false;
    }

    const hostname = parsed.hostname.toLowerCase();
    const allowedHosts = getConfiguredCdnMediaHosts(
      options?.extraConfiguredUrls
    );
    if (!allowedHosts.includes(hostname)) {
      return false;
    }

    if (
      parsed.pathname.includes('..') ||
      parsed.pathname.includes('\\') ||
      /%2e%2e|%5c/i.test(parsed.pathname) ||
      FORBIDDEN_MEDIA_EXT_REGEX.test(parsed.pathname)
    ) {
      return false;
    }

    return true;
  } catch {
    return false;
  }
}

export function isSafeClientDisplayMediaUrl(rawUrl: string): boolean {
  return isSafeCdnMediaUrl(rawUrl, {
    allowLocalDemoPaths: true,
    allowDevDataImage: readPublicEnvValue('NODE_ENV') !== 'production',
  });
}

export function buildCanonicalMediaUrlFromStorageKey(
  storageKey: string
): string {
  const cleanKey = storageKey.trim().replace(/^\/+/, '');
  if (
    cleanKey.length === 0 ||
    cleanKey.includes('..') ||
    cleanKey.includes('\\') ||
    containsControlChars(cleanKey)
  ) {
    throw new Error('storageKey không hợp lệ để tạo URL CDN an toàn.');
  }

  const provider = readPublicEnvValue('MEDIA_STORAGE_PROVIDER');
  const r2Base = readPublicEnvValue('NEXT_PUBLIC_R2_MEDIA_CDN_URL').replace(
    /\/+$/,
    ''
  );
  const ikBase = (
    readPublicEnvValue('NEXT_PUBLIC_IMAGEKIT_URL_ENDPOINT') ||
    'https://ik.imagekit.io/campass'
  ).replace(/\/+$/, '');

  const base = provider === 'cf_r2' && r2Base.length > 0 ? r2Base : ikBase;
  return `${base}/${cleanKey}`;
}

/**
 * Luôn chỉ phân giải URL media đã xác thực từ bản ghi `media_assets` ở server,
 * TUYỆT ĐỐI không fallback sang URL do client gửi lên.
 */
export function resolveVerifiedAssetMediaUrl(asset: {
  publicUrl: string | null | undefined;
  storageKey: string;
}): string {
  const candidate = asset.publicUrl?.trim() ?? '';
  if (
    candidate.length > 0 &&
    isSafeCdnMediaUrl(candidate, {
      allowLocalDemoPaths: true,
      allowDevDataImage: readPublicEnvValue('NODE_ENV') !== 'production',
    })
  ) {
    return candidate;
  }
  return buildCanonicalMediaUrlFromStorageKey(asset.storageKey);
}
