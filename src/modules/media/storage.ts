import 'server-only';

import { getEnv } from '@/lib/env';
import {
  buildOciPublicMediaUrl,
  deleteObjectFromOciS3,
  putObjectToOciS3,
  type OciS3Config,
} from '@/lib/oci/s3-sigv4';
import {
  getPairedCardVariantStorageKey,
  toDualVariantFullStorageKey,
} from '@/modules/media/webp-thumbnail';

export interface MediaStorageUploadInput {
  buffer: Uint8Array;
  storageKey: string;
  assetId: string;
  ownerId: string;
  cardVariantBuffer?: Uint8Array | null;
}

export interface MediaStorageUploadResult {
  provider: 'imagekit' | 'imagekit_stub' | 'oci_s3' | 'cf_r2';
  url: string;
  storageKey: string;
}

export interface MediaStorageDeleteResult {
  deletedCount: number;
  mode: 'local_stub' | 'imagekit_live' | 'oci_s3_live' | 'cf_r2_live' | 'dual_s3_live';
}

export interface MediaStorageAdapter {
  uploadWebp(input: MediaStorageUploadInput): Promise<MediaStorageUploadResult>;
  deleteByStorageKeys(storageKeys: string[]): Promise<MediaStorageDeleteResult>;
}

const deletedStorageKeyAuditLog: string[] = [];
const deletedImageKitFileAuditLog: string[] = [];

export function getDeletedMediaStorageKeysForTesting(): readonly string[] {
  return deletedStorageKeyAuditLog;
}

export function clearDeletedMediaStorageKeysForTesting(): void {
  deletedStorageKeyAuditLog.length = 0;
}

export function getDeletedImageKitFileIdsForTesting(): readonly string[] {
  return deletedImageKitFileAuditLog;
}

export function clearDeletedImageKitAuditForTesting(): void {
  deletedImageKitFileAuditLog.length = 0;
}

/**
 * Xóa sạch ảnh gốc trên ImageKit khi người dùng xóa bài, hủy nháp, xóa tài khoản hoặc Admin gỡ bài.
 */
export async function deleteImageKitFiles(fileIds: string[]): Promise<{
  deletedCount: number;
  mode: 'local_stub' | 'imagekit_live';
}> {
  const uniqueIds = Array.from(
    new Set(fileIds.map((id) => id.trim()).filter((id) => id.length > 0))
  );

  if (uniqueIds.length === 0) {
    return { deletedCount: 0, mode: 'local_stub' };
  }

  const env = getEnv();
  deletedImageKitFileAuditLog.push(...uniqueIds);

  if (
    env.IMAGEKIT_PRIVATE_KEY === 'private_local_dev_key' ||
    env.IMAGEKIT_PRIVATE_KEY === 'private_example_key'
  ) {
    return { deletedCount: uniqueIds.length, mode: 'local_stub' };
  }

  const remoteFileIds = uniqueIds.filter((id) => !id.startsWith('seed_demo_'));
  if (remoteFileIds.length === 0) {
    return { deletedCount: uniqueIds.length, mode: 'local_stub' };
  }

  const response = await fetch(
    'https://api.imagekit.io/v1/files/batch/deleteByFileIds',
    {
      method: 'POST',
      headers: {
        Authorization: buildImageKitBasicAuthHeader(env.IMAGEKIT_PRIVATE_KEY),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ fileIds: remoteFileIds }),
      signal: AbortSignal.timeout(3500),
    }
  );

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    throw new Error(
      `[ImageKit Cleanup Failed] HTTP ${response.status}: ${errText}`
    );
  }

  return { deletedCount: uniqueIds.length, mode: 'imagekit_live' };
}

export function buildUserMediaStorageKey(
  ownerId: string,
  assetId: string,
  options?: { dualVariant?: boolean }
): string {
  const suffix = options?.dualVariant ? '-dv.webp' : '.webp';
  return `users/${ownerId}/${assetId}${suffix}`;
}

export function isOciObjectStorageEnabled(): boolean {
  const env = getEnv();
  return (
    (env.MEDIA_STORAGE_PROVIDER === 'oci_s3' ||
      env.MEDIA_STORAGE_PROVIDER === 'dual_s3') &&
    env.OCI_S3_ENDPOINT.trim().length > 0 &&
    env.OCI_S3_BUCKET.trim().length > 0 &&
    env.OCI_S3_ACCESS_KEY_ID.trim().length > 0 &&
    env.OCI_S3_SECRET_ACCESS_KEY.trim().length > 0 &&
    env.NEXT_PUBLIC_OCI_MEDIA_CDN_URL.trim().length > 0
  );
}

export function isCloudflareR2StorageEnabled(): boolean {
  const env = getEnv();
  return (
    (env.MEDIA_STORAGE_PROVIDER === 'cf_r2' ||
      env.MEDIA_STORAGE_PROVIDER === 'dual_s3') &&
    env.R2_S3_ENDPOINT.trim().length > 0 &&
    env.R2_S3_BUCKET.trim().length > 0 &&
    env.R2_S3_ACCESS_KEY_ID.trim().length > 0 &&
    env.R2_S3_SECRET_ACCESS_KEY.trim().length > 0 &&
    env.NEXT_PUBLIC_R2_MEDIA_CDN_URL.trim().length > 0
  );
}

export function isLocalMediaStubMode(): boolean {
  if (isOciObjectStorageEnabled() || isCloudflareR2StorageEnabled()) {
    return false;
  }
  const env = getEnv();
  return (
    env.IMAGEKIT_PRIVATE_KEY === 'private_local_dev_key' ||
    env.IMAGEKIT_PRIVATE_KEY === 'private_example_key'
  );
}

function getOciMediaS3Config(): OciS3Config {
  const env = getEnv();
  return {
    endpoint: env.OCI_S3_ENDPOINT,
    region: env.OCI_S3_REGION,
    bucket: env.OCI_S3_BUCKET,
    accessKeyId: env.OCI_S3_ACCESS_KEY_ID,
    secretAccessKey: env.OCI_S3_SECRET_ACCESS_KEY,
  };
}

function getCloudflareR2S3Config(): OciS3Config {
  const env = getEnv();
  return {
    endpoint: env.R2_S3_ENDPOINT,
    region: 'auto',
    bucket: env.R2_S3_BUCKET,
    accessKeyId: env.R2_S3_ACCESS_KEY_ID,
    secretAccessKey: env.R2_S3_SECRET_ACCESS_KEY,
  };
}

function buildImageKitBasicAuthHeader(privateKey: string): string {
  const encoded = Buffer.from(`${privateKey}:`, 'utf8').toString('base64');
  return `Basic ${encoded}`;
}

async function resolveImageKitFileIdsByStorageKeys(
  storageKeys: string[],
  privateKey: string
): Promise<string[]> {
  const resolvedIds: string[] = [];
  const authHeader = buildImageKitBasicAuthHeader(privateKey);

  for (const key of storageKeys) {
    const normalized = key.replace(/^\/+/, '');
    if (!normalized.includes('/')) {
      resolvedIds.push(normalized);
      continue;
    }

    const lastSlash = normalized.lastIndexOf('/');
    const folderPath = `/${normalized.slice(0, lastSlash)}`;
    const fileName = normalized.slice(lastSlash + 1);
    const searchParams = new URLSearchParams({
      path: folderPath,
      name: fileName,
      limit: '5',
    });

    const response = await fetch(
      `https://api.imagekit.io/v1/files?${searchParams.toString()}`,
      {
        method: 'GET',
        headers: {
          Authorization: authHeader,
        },
        signal: AbortSignal.timeout(3500),
      }
    );

    if (response.status === 404) {
      continue;
    }

    if (!response.ok) {
      const errText = await response.text().catch(() => '');
      throw new Error(
        `[ImageKit Lookup Failed] HTTP ${response.status} for "${normalized}": ${errText}`
      );
    }

    const items = (await response.json()) as Array<{
      fileId?: string;
      filePath?: string;
    }>;
    for (const item of items) {
      if (item.fileId) {
        resolvedIds.push(item.fileId);
      }
    }
  }

  return Array.from(new Set(resolvedIds));
}

export function createOciObjectStorageAdapter(options?: {
  config?: OciS3Config;
  publicCdnUrl?: string;
  fetchImpl?: typeof fetch;
}): MediaStorageAdapter {
  return {
    async uploadWebp(
      input: MediaStorageUploadInput
    ): Promise<MediaStorageUploadResult> {
      const env = getEnv();
      const config = options?.config ?? getOciMediaS3Config();
      const publicCdnUrl =
        options?.publicCdnUrl ?? env.NEXT_PUBLIC_OCI_MEDIA_CDN_URL;

      const hasCardVariant = Boolean(
        input.cardVariantBuffer && input.cardVariantBuffer.byteLength > 0
      );
      const effectiveFullKey = hasCardVariant
        ? toDualVariantFullStorageKey(input.storageKey)
        : input.storageKey;
      const pairedCardKey = hasCardVariant
        ? getPairedCardVariantStorageKey(effectiveFullKey)
        : null;

      // Lưu ảnh WebP sạch EXIF với Cache-Control 1 năm (immutable) để Cloudflare CDN
      // cache 99%+ lượt xem, bảo vệ quota 50.000 API requests/tháng của OCI Object Storage Free.
      if (hasCardVariant && pairedCardKey && input.cardVariantBuffer) {
        await Promise.all([
          putObjectToOciS3({
            config,
            objectKey: effectiveFullKey,
            body: input.buffer,
            contentType: 'image/webp',
            cacheControl: 'public, max-age=31536000, immutable',
            fetchImpl: options?.fetchImpl,
          }),
          putObjectToOciS3({
            config,
            objectKey: pairedCardKey,
            body: input.cardVariantBuffer,
            contentType: 'image/webp',
            cacheControl: 'public, max-age=31536000, immutable',
            fetchImpl: options?.fetchImpl,
          }),
        ]);
      } else {
        await putObjectToOciS3({
          config,
          objectKey: effectiveFullKey,
          body: input.buffer,
          contentType: 'image/webp',
          cacheControl: 'public, max-age=31536000, immutable',
          fetchImpl: options?.fetchImpl,
        });
      }

      return {
        provider: 'oci_s3',
        url: buildOciPublicMediaUrl(publicCdnUrl, effectiveFullKey),
        storageKey: effectiveFullKey,
      };
    },

    async deleteByStorageKeys(
      storageKeys: string[]
    ): Promise<MediaStorageDeleteResult> {
      const uniqueKeys = Array.from(
        new Set(storageKeys.map((k) => k.trim()).filter((k) => k.length > 0))
      );
      if (uniqueKeys.length === 0) {
        return { deletedCount: 0, mode: 'oci_s3_live' };
      }

      const config = options?.config ?? getOciMediaS3Config();
      let deletedCount = 0;

      for (const key of uniqueKeys) {
        const pairedCardKey = getPairedCardVariantStorageKey(key);
        if (pairedCardKey) {
          // Xóa đồng bộ cả ảnh gốc `-dv.webp` lẫn biến thể thẻ `-dv.card.webp` (404 được coi là đã xóa sạch)
          const [fullRes] = await Promise.all([
            deleteObjectFromOciS3({
              config,
              objectKey: key,
              fetchImpl: options?.fetchImpl,
            }),
            deleteObjectFromOciS3({
              config,
              objectKey: pairedCardKey,
              fetchImpl: options?.fetchImpl,
            }),
          ]);
          if (fullRes.deleted) {
            deletedCount += 1;
          }
        } else {
          const res = await deleteObjectFromOciS3({
            config,
            objectKey: key,
            fetchImpl: options?.fetchImpl,
          });
          if (res.deleted) {
            deletedCount += 1;
          }
        }
      }

      return {
        deletedCount,
        mode: 'oci_s3_live',
      };
    },
  };
}

export function createCloudflareR2StorageAdapter(options?: {
  config?: OciS3Config;
  publicCdnUrl?: string;
  fetchImpl?: typeof fetch;
}): MediaStorageAdapter {
  const baseAdapter = createOciObjectStorageAdapter({
    config: options?.config ?? getCloudflareR2S3Config(),
    publicCdnUrl:
      options?.publicCdnUrl ?? getEnv().NEXT_PUBLIC_R2_MEDIA_CDN_URL,
    fetchImpl: options?.fetchImpl,
  });
  return {
    async uploadWebp(input) {
      const res = await baseAdapter.uploadWebp(input);
      return { ...res, provider: 'cf_r2' };
    },
    async deleteByStorageKeys(storageKeys) {
      const res = await baseAdapter.deleteByStorageKeys(storageKeys);
      return { ...res, mode: 'cf_r2_live' };
    },
  };
}

/**
 * Dual-S3 Smart Storage Router (OCI Object Storage 20GB + Cloudflare R2 10GB / 1M PUTs Free, Q12):
 * - Mặc định ưu tiên đẩy PUT lên Cloudflare R2 (1.000.000 Class A PUTs/tháng miễn phí, bảo toàn tuyệt đối
 *   hạn mức 50.000 API requests/tháng của OCI Object Storage Always Free) hoặc chia tải theo khóa,
 *   và tự động Failover sang OCI S3 trong 0ms nếu R2 gặp sự cố tạm thời!
 * - Khi xóa (deleteByStorageKeys), dọn sạch đồng thời trên cả 2 bucket để 0% tệp mồ côi.
 */
export function createDualS3SmartRouterAdapter(options?: {
  ociConfig?: OciS3Config;
  ociPublicCdnUrl?: string;
  r2Config?: OciS3Config;
  r2PublicCdnUrl?: string;
  preferPrimary?: 'cf_r2' | 'oci_s3';
  fetchImpl?: typeof fetch;
}): MediaStorageAdapter {
  const ociAdapter = createOciObjectStorageAdapter({
    config: options?.ociConfig,
    publicCdnUrl: options?.ociPublicCdnUrl,
    fetchImpl: options?.fetchImpl,
  });
  const r2Adapter = createCloudflareR2StorageAdapter({
    config: options?.r2Config,
    publicCdnUrl: options?.r2PublicCdnUrl,
    fetchImpl: options?.fetchImpl,
  });
  const primary =
    (options?.preferPrimary ?? 'cf_r2') === 'cf_r2' ? r2Adapter : ociAdapter;
  const secondary = primary === r2Adapter ? ociAdapter : r2Adapter;

  return {
    async uploadWebp(input) {
      try {
        return await primary.uploadWebp(input);
      } catch {
        return secondary.uploadWebp(input);
      }
    },
    async deleteByStorageKeys(storageKeys) {
      const [r1, r2] = await Promise.all([
        ociAdapter.deleteByStorageKeys(storageKeys).catch(() => ({
          deletedCount: 0,
        })),
        r2Adapter.deleteByStorageKeys(storageKeys).catch(() => ({
          deletedCount: 0,
        })),
      ]);
      return {
        deletedCount: Math.max(r1.deletedCount, r2.deletedCount),
        mode: 'dual_s3_live',
      };
    },
  };
}

export const defaultMediaStorageAdapter: MediaStorageAdapter = {
  async uploadWebp(
    input: MediaStorageUploadInput
  ): Promise<MediaStorageUploadResult> {
    const env = getEnv();
    if (
      env.MEDIA_STORAGE_PROVIDER === 'dual_s3' &&
      isOciObjectStorageEnabled() &&
      isCloudflareR2StorageEnabled()
    ) {
      return createDualS3SmartRouterAdapter().uploadWebp(input);
    }
    if (
      env.MEDIA_STORAGE_PROVIDER === 'cf_r2' &&
      isCloudflareR2StorageEnabled()
    ) {
      return createCloudflareR2StorageAdapter().uploadWebp(input);
    }
    if (isOciObjectStorageEnabled()) {
      return createOciObjectStorageAdapter().uploadWebp(input);
    }

    if (isLocalMediaStubMode()) {
      const base64 = Buffer.from(
        input.buffer.buffer,
        input.buffer.byteOffset,
        input.buffer.byteLength
      ).toString('base64');

      return {
        provider: 'imagekit_stub',
        url: `data:image/webp;base64,${base64}`,
        storageKey: input.storageKey,
      };
    }

    const formData = new FormData();
    const webpBlob = new Blob([Buffer.from(input.buffer)], {
      type: 'image/webp',
    });
    formData.append('file', webpBlob, `${input.assetId}.webp`);
    formData.append('fileName', `${input.assetId}.webp`);
    formData.append('folder', `/users/${input.ownerId}`);
    formData.append('useUniqueFileName', 'false');

    const response = await fetch(
      'https://upload.imagekit.io/api/v1/files/upload',
      {
        method: 'POST',
        headers: {
          Authorization: buildImageKitBasicAuthHeader(env.IMAGEKIT_PRIVATE_KEY),
        },
        body: formData,
        signal: AbortSignal.timeout(8000),
      }
    );

    if (!response.ok) {
      const errorText = await response.text().catch(() => '');
      throw new Error(
        `[Media Storage Upload Failed] HTTP ${response.status}: ${errorText}`
      );
    }

    const payload = (await response.json()) as {
      url?: string;
      filePath?: string;
    };

    const fallbackUrl = `${env.NEXT_PUBLIC_IMAGEKIT_URL_ENDPOINT.replace(/\/+$/, '')}/${input.storageKey}`;
    const resolvedUrl =
      typeof payload.url === 'string' && payload.url.startsWith('https://')
        ? payload.url
        : fallbackUrl;

    return {
      provider: 'imagekit',
      url: resolvedUrl,
      storageKey: input.storageKey,
    };
  },

  async deleteByStorageKeys(
    storageKeys: string[]
  ): Promise<MediaStorageDeleteResult> {
    const uniqueKeys = Array.from(
      new Set(storageKeys.map((k) => k.trim()).filter((k) => k.length > 0))
    );

    if (uniqueKeys.length === 0) {
      return { deletedCount: 0, mode: 'local_stub' };
    }

    deletedStorageKeyAuditLog.push(...uniqueKeys);

    const env = getEnv();
    if (
      env.MEDIA_STORAGE_PROVIDER === 'dual_s3' &&
      isOciObjectStorageEnabled() &&
      isCloudflareR2StorageEnabled()
    ) {
      return createDualS3SmartRouterAdapter().deleteByStorageKeys(uniqueKeys);
    }
    if (
      env.MEDIA_STORAGE_PROVIDER === 'cf_r2' &&
      isCloudflareR2StorageEnabled()
    ) {
      return createCloudflareR2StorageAdapter().deleteByStorageKeys(uniqueKeys);
    }
    if (isOciObjectStorageEnabled()) {
      return createOciObjectStorageAdapter().deleteByStorageKeys(uniqueKeys);
    }

    if (isLocalMediaStubMode()) {
      await deleteImageKitFiles(uniqueKeys);
      return { deletedCount: uniqueKeys.length, mode: 'local_stub' };
    }

    const resolvedFileIds = await resolveImageKitFileIdsByStorageKeys(
      uniqueKeys,
      env.IMAGEKIT_PRIVATE_KEY
    );

    if (resolvedFileIds.length === 0) {
      return { deletedCount: 0, mode: 'imagekit_live' };
    }

    return deleteImageKitFiles(resolvedFileIds);
  },
};
