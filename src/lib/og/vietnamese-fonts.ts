import fs from 'node:fs/promises';
import path from 'node:path';
import { getEnv } from '@/lib/env';
import { detectImageMimeFromMagicBytes } from '@/lib/media/validate-upload';

export interface OgFontDefinition {
  name: string;
  data: ArrayBuffer;
  weight: 400 | 700;
  style: 'normal';
}

const MAX_EXTERNAL_POSTER_IMAGE_BYTES = 2 * 1024 * 1024; // 2MB
const EXTERNAL_IMAGE_FETCH_TIMEOUT_MS = 3_000; // 3s anti-SSRF timeout

let cachedFontsPromise: Promise<OgFontDefinition[]> | null = null;

function bufferToArrayBuffer(buf: Buffer): ArrayBuffer {
  const copy = new Uint8Array(buf.byteLength);
  copy.set(buf);
  return copy.buffer;
}

/**
 * Đọc font Be Vietnam Pro (SIL OFL 1.1) cục bộ từ ổ đĩa và cache trong bộ nhớ module.
 * Tuyệt đối không fetch Google Fonts qua mạng lúc runtime để tránh timeout & lỗi dấu tiếng Việt trên Satori.
 */
export async function getVietnameseOgFonts(): Promise<OgFontDefinition[]> {
  if (!cachedFontsPromise) {
    cachedFontsPromise = (async () => {
      const fontsDir = path.resolve(process.cwd(), 'src/assets/fonts');
      const [regularBuf, boldBuf] = await Promise.all([
        fs.readFile(path.join(fontsDir, 'BeVietnamPro-Regular.ttf')),
        fs.readFile(path.join(fontsDir, 'BeVietnamPro-Bold.ttf')),
      ]);

      return [
        {
          name: 'Be Vietnam Pro',
          data: bufferToArrayBuffer(regularBuf),
          weight: 400 as const,
          style: 'normal' as const,
        },
        {
          name: 'Be Vietnam Pro',
          data: bufferToArrayBuffer(boldBuf),
          weight: 700 as const,
          style: 'normal' as const,
        },
      ];
    })().catch((err) => {
      cachedFontsPromise = null;
      throw err;
    });
  }

  return cachedFontsPromise;
}

function matchesAllowedHttpsEndpoint(
  target: URL,
  configuredEndpoint: string
): boolean {
  const trimmedEndpoint = configuredEndpoint.trim();
  if (!trimmedEndpoint) {
    return false;
  }
  try {
    const allowed = new URL(trimmedEndpoint);
    if (allowed.protocol !== 'https:') {
      return false;
    }
    if (target.hostname.toLowerCase() !== allowed.hostname.toLowerCase()) {
      return false;
    }

    const allowedPrefix = allowed.pathname.replace(/\/+$/, '');
    if (
      allowedPrefix.length > 0 &&
      allowedPrefix !== '/' &&
      !target.pathname.startsWith(`${allowedPrefix}/`)
    ) {
      return false;
    }

    return true;
  } catch {
    return false;
  }
}

/**
 * Kiểm tra chặt URL ảnh ngoài chỉ thuộc đúng domain ImageKit hoặc OCI Object Storage CDN đã cấu hình (chống SSRF).
 */
export function isAllowedImageKitPosterUrl(
  rawUrl: string,
  configuredEndpoint: string = getEnv().NEXT_PUBLIC_IMAGEKIT_URL_ENDPOINT,
  configuredOciCdnEndpoint: string = getEnv().NEXT_PUBLIC_OCI_MEDIA_CDN_URL
): boolean {
  try {
    const target = new URL(rawUrl);

    if (target.protocol !== 'https:') {
      return false;
    }
    if (target.username || target.password) {
      return false;
    }
    if (target.port && target.port !== '443') {
      return false;
    }

    return (
      matchesAllowedHttpsEndpoint(target, configuredEndpoint) ||
      matchesAllowedHttpsEndpoint(target, configuredOciCdnEndpoint)
    );
  } catch {
    return false;
  }
}

/**
 * Chuyển đổi ảnh sản phẩm sang Data URI Base64 an toàn cho Satori:
 * - Ảnh cục bộ `/images/demo/*`: đọc trực tiếp từ `public/` (chống Path Traversal).
 * - Ảnh ngoài: chỉ chấp nhận đúng domain ImageKit đã cấu hình kèm timeout 3s + chặn redirect (chống SSRF).
 * - Hỗ trợ `data:image/(jpeg|png|webp);base64,...` đã tạo cục bộ (từ chối tuyệt đối SVG).
 */
export async function loadPosterImageDataUri(
  rawUrl: string | null | undefined,
  options?: {
    publicDir?: string;
    configuredImageKitEndpoint?: string;
    fetchImpl?: typeof fetch;
    timeoutMs?: number;
  }
): Promise<string | null> {
  if (!rawUrl) {
    return null;
  }

  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return null;
  }

  // 1. Safe inline raster data URI (tuyệt đối từ chối SVG)
  if (trimmed.startsWith('data:')) {
    const match = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(
      trimmed
    );
    if (!match) {
      return null;
    }
    const base64Body = match[2]!;
    if (base64Body.length > 1_200_000) {
      return null;
    }
    return trimmed;
  }

  // 2. Local demo image under `/images/demo/*` -> read directly from `public/`
  if (trimmed.startsWith('/images/demo/')) {
    const cleanRel = trimmed.split('?')[0]?.split('#')[0] ?? '';
    const publicRoot = path.resolve(
      options?.publicDir ?? path.join(process.cwd(), 'public')
    );
    const demoRoot = path.resolve(publicRoot, 'images', 'demo');
    const candidatePath = path.resolve(
      publicRoot,
      cleanRel.replace(/^\/+/, '')
    );

    if (
      candidatePath !== demoRoot &&
      !candidatePath.startsWith(`${demoRoot}${path.sep}`)
    ) {
      return null;
    }

    try {
      const buf = await fs.readFile(candidatePath);
      if (buf.byteLength === 0 || buf.byteLength > MAX_EXTERNAL_POSTER_IMAGE_BYTES) {
        return null;
      }
      const detectedMime = detectImageMimeFromMagicBytes(buf);
      if (
        detectedMime !== 'image/jpeg' &&
        detectedMime !== 'image/png' &&
        detectedMime !== 'image/webp'
      ) {
        return null;
      }
      return `data:${detectedMime};base64,${buf.toString('base64')}`;
    } catch {
      return null;
    }
  }

  // 3. External image -> ONLY configured ImageKit / OCI Media CDN domain + 3s timeout + no redirects (Anti-SSRF)
  const configuredEndpoint =
    options?.configuredImageKitEndpoint ??
    getEnv().NEXT_PUBLIC_IMAGEKIT_URL_ENDPOINT;
  const configuredOciCdnEndpoint = getEnv().NEXT_PUBLIC_OCI_MEDIA_CDN_URL;

  if (
    !isAllowedImageKitPosterUrl(
      trimmed,
      configuredEndpoint,
      configuredOciCdnEndpoint
    )
  ) {
    return null;
  }

  const fetchImpl = options?.fetchImpl ?? fetch;
  const timeoutMs = options?.timeoutMs ?? EXTERNAL_IMAGE_FETCH_TIMEOUT_MS;

  try {
    const optimizedUrl = new URL(trimmed);
    // Yêu cầu JPEG nhẹ từ ImageKit vì Satori render JPEG/PNG nhanh và ổn định nhất;
    // Ảnh lưu trên OCI Object Storage CDN đã được chuyển sang WebP/raster tối ưu trước khi upload.
    if (optimizedUrl.hostname.toLowerCase().endsWith('imagekit.io')) {
      optimizedUrl.searchParams.set('tr', 'w-540,h-540,c-at_max,q-78,f-jpg');
    }

    const response = await fetchImpl(optimizedUrl.toString(), {
      method: 'GET',
      redirect: 'error',
      signal: AbortSignal.timeout(timeoutMs),
    });

    if (!response.ok) {
      return null;
    }

    const contentLengthHeader = response.headers.get('content-length');
    if (
      contentLengthHeader &&
      Number(contentLengthHeader) > MAX_EXTERNAL_POSTER_IMAGE_BYTES
    ) {
      return null;
    }

    const arrayBuf = await response.arrayBuffer();
    if (
      arrayBuf.byteLength === 0 ||
      arrayBuf.byteLength > MAX_EXTERNAL_POSTER_IMAGE_BYTES
    ) {
      return null;
    }

    const bytes = new Uint8Array(arrayBuf);
    const detectedMime = detectImageMimeFromMagicBytes(bytes);
    if (
      detectedMime !== 'image/jpeg' &&
      detectedMime !== 'image/png' &&
      detectedMime !== 'image/webp'
    ) {
      return null;
    }

    return `data:${detectedMime};base64,${Buffer.from(bytes).toString('base64')}`;
  } catch {
    return null;
  }
}
