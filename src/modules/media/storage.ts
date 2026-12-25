import 'server-only';

import { getEnv, isLocalDemoAuthEnabled } from '@/lib/env';
import {
  buildS3PublicMediaUrl,
  deleteObjectFromS3,
  putObjectToS3,
  type S3StorageConfig,
} from '@/lib/storage/s3-sigv4';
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
  provider: 'imagekit' | 'imagekit_stub' | 'cf_r2';
  url: string;
  storageKey: string;
}

export interface MediaStorageDeleteResult {
  deletedCount: number;
  mode: 'local_stub' | 'imagekit_live' | 'cf_r2_live';
}

export interface MediaStorageAdapter {
  uploadWebp(input: MediaStorageUploadInput): Promise<MediaStorageUploadResult>;
  deleteByStorageKeys(storageKeys: string[]): Promise<MediaStorageDeleteResult>;
}

const MAX_TEST_AUDIT_ENTRIES = 500;
const deletedStorageKeyAuditLog: string[] = [];
const deletedImageKitFileAuditLog: string[] = [];

function recordTestAuditKeys(target: string[], keys: string[]): void {
  if (process.env.NODE_ENV !== 'test') {
    return;
  }
  target.push(...keys);
  if (target.length > MAX_TEST_AUDIT_ENTRIES) {
    target.splice(0, target.length - MAX_TEST_AUDIT_ENTRIES);
  }
}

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
  recordTestAuditKeys(deletedImageKitFileAuditLog, uniqueIds);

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

export function isCloudflareR2StorageEnabled(): boolean {
  const env = getEnv();
  return (
    env.MEDIA_STORAGE_PROVIDER === 'cf_r2' &&
    env.R2_S3_ENDPOINT.trim().length > 0 &&
    env.R2_S3_BUCKET.trim().length > 0 &&
    env.R2_S3_ACCESS_KEY_ID.trim().length > 0 &&
    env.R2_S3_SECRET_ACCESS_KEY.trim().length > 0 &&
    env.NEXT_PUBLIC_R2_MEDIA_CDN_URL.trim().length > 0
  );
}

export function isLocalMediaStubMode(): boolean {
  if (isCloudflareR2StorageEnabled()) {
    return false;
  }
  const env = getEnv();
  if (env.NODE_ENV === 'production' && !isLocalDemoAuthEnabled(env)) {
    return false;
  }
  return (
    env.IMAGEKIT_PRIVATE_KEY === 'private_local_dev_key' ||
    env.IMAGEKIT_PRIVATE_KEY === 'private_example_key'
  );
}

function getCloudflareR2S3Config(): S3StorageConfig {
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

export function createCloudflareR2StorageAdapter(options?: {
  config?: S3StorageConfig;
  publicCdnUrl?: string;
  fetchImpl?: typeof fetch;
}): MediaStorageAdapter {
  return {
    async uploadWebp(
      input: MediaStorageUploadInput
    ): Promise<MediaStorageUploadResult> {
      const env = getEnv();
      const config = options?.config ?? getCloudflareR2S3Config();
      const publicCdnUrl =
        options?.publicCdnUrl ?? env.NEXT_PUBLIC_R2_MEDIA_CDN_URL;

      const hasCardVariant = Boolean(
        input.cardVariantBuffer && input.cardVariantBuffer.byteLength > 0
      );
      const effectiveFullKey = hasCardVariant
        ? toDualVariantFullStorageKey(input.storageKey)
        : input.storageKey;
      const pairedCardKey = hasCardVariant
        ? getPairedCardVariantStorageKey(effectiveFullKey)
        : null;

      if (hasCardVariant && pairedCardKey && input.cardVariantBuffer) {
        await Promise.all([
          putObjectToS3({
            config,
            objectKey: effectiveFullKey,
            body: input.buffer,
            contentType: 'image/webp',
            cacheControl: 'public, max-age=31536000, immutable',
            fetchImpl: options?.fetchImpl,
          }),
          putObjectToS3({
            config,
            objectKey: pairedCardKey,
            body: input.cardVariantBuffer,
            contentType: 'image/webp',
            cacheControl: 'public, max-age=31536000, immutable',
            fetchImpl: options?.fetchImpl,
          }),
        ]);
      } else {
        await putObjectToS3({
          config,
          objectKey: effectiveFullKey,
          body: input.buffer,
          contentType: 'image/webp',
          cacheControl: 'public, max-age=31536000, immutable',
          fetchImpl: options?.fetchImpl,
        });
      }

      return {
        provider: 'cf_r2',
        url: buildS3PublicMediaUrl(publicCdnUrl, effectiveFullKey),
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
        return { deletedCount: 0, mode: 'cf_r2_live' };
      }

      const config = options?.config ?? getCloudflareR2S3Config();
      let deletedCount = 0;

      for (const key of uniqueKeys) {
        const pairedCardKey = getPairedCardVariantStorageKey(key);
        if (pairedCardKey) {
          const [fullRes] = await Promise.all([
            deleteObjectFromS3({
              config,
              objectKey: key,
              fetchImpl: options?.fetchImpl,
            }),
            deleteObjectFromS3({
              config,
              objectKey: pairedCardKey,
              fetchImpl: options?.fetchImpl,
            }),
          ]);
          if (fullRes.deleted) {
            deletedCount += 1;
          }
        } else {
          const res = await deleteObjectFromS3({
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
        mode: 'cf_r2_live',
      };
    },
  };
}

export const defaultMediaStorageAdapter: MediaStorageAdapter = {
  async uploadWebp(
    input: MediaStorageUploadInput
  ): Promise<MediaStorageUploadResult> {
    const env = getEnv();
    if (isCloudflareR2StorageEnabled()) {
      return createCloudflareR2StorageAdapter().uploadWebp(input);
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

    if (
      !env.IMAGEKIT_PRIVATE_KEY ||
      env.IMAGEKIT_PRIVATE_KEY === 'private_local_dev_key' ||
      env.IMAGEKIT_PRIVATE_KEY === 'private_example_key'
    ) {
      throw new Error(
        '[Media Storage Misconfigured] Thiếu cấu hình Cloudflare R2 hoặc IMAGEKIT_PRIVATE_KEY hợp lệ.'
      );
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

    recordTestAuditKeys(deletedStorageKeyAuditLog, uniqueKeys);

    const env = getEnv();
    if (isCloudflareR2StorageEnabled()) {
      return createCloudflareR2StorageAdapter().deleteByStorageKeys(uniqueKeys);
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
