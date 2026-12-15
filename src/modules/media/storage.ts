import 'server-only';

import { getEnv } from '@/lib/env';
import {
  buildOciPublicMediaUrl,
  deleteObjectFromOciS3,
  putObjectToOciS3,
  type OciS3Config,
} from '@/lib/oci/s3-sigv4';
import { deleteImageKitFiles } from '@/services/imagekit.service';

export interface MediaStorageUploadInput {
  buffer: Uint8Array;
  storageKey: string;
  assetId: string;
  ownerId: string;
}

export interface MediaStorageUploadResult {
  provider: 'imagekit' | 'imagekit_stub' | 'oci_s3';
  url: string;
  storageKey: string;
}

export interface MediaStorageDeleteResult {
  deletedCount: number;
  mode: 'local_stub' | 'imagekit_live' | 'oci_s3_live';
}

export interface MediaStorageAdapter {
  uploadWebp(input: MediaStorageUploadInput): Promise<MediaStorageUploadResult>;
  deleteByStorageKeys(storageKeys: string[]): Promise<MediaStorageDeleteResult>;
}

const deletedStorageKeyAuditLog: string[] = [];

export function getDeletedMediaStorageKeysForTesting(): readonly string[] {
  return deletedStorageKeyAuditLog;
}

export function clearDeletedMediaStorageKeysForTesting(): void {
  deletedStorageKeyAuditLog.length = 0;
}

export function buildUserMediaStorageKey(
  ownerId: string,
  assetId: string
): string {
  return `users/${ownerId}/${assetId}.webp`;
}

export function isOciObjectStorageEnabled(): boolean {
  const env = getEnv();
  return (
    env.MEDIA_STORAGE_PROVIDER === 'oci_s3' &&
    env.OCI_S3_ENDPOINT.trim().length > 0 &&
    env.OCI_S3_BUCKET.trim().length > 0 &&
    env.OCI_S3_ACCESS_KEY_ID.trim().length > 0 &&
    env.OCI_S3_SECRET_ACCESS_KEY.trim().length > 0 &&
    env.NEXT_PUBLIC_OCI_MEDIA_CDN_URL.trim().length > 0
  );
}

export function isLocalMediaStubMode(): boolean {
  if (isOciObjectStorageEnabled()) {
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

    if (!response.ok) {
      continue;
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

      // Lưu ảnh WebP sạch EXIF với Cache-Control 1 năm (immutable) để Cloudflare CDN
      // cache 99%+ lượt xem, bảo vệ quota 50.000 API requests/tháng của OCI Object Storage Free.
      await putObjectToOciS3({
        config,
        objectKey: input.storageKey,
        body: input.buffer,
        contentType: 'image/webp',
        cacheControl: 'public, max-age=31536000, immutable',
        fetchImpl: options?.fetchImpl,
      });

      return {
        provider: 'oci_s3',
        url: buildOciPublicMediaUrl(publicCdnUrl, input.storageKey),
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
        return { deletedCount: 0, mode: 'oci_s3_live' };
      }

      const config = options?.config ?? getOciMediaS3Config();
      let deletedCount = 0;

      for (const key of uniqueKeys) {
        const res = await deleteObjectFromOciS3({
          config,
          objectKey: key,
          fetchImpl: options?.fetchImpl,
        });
        if (res.deleted) {
          deletedCount += 1;
        }
      }

      return {
        deletedCount,
        mode: 'oci_s3_live',
      };
    },
  };
}

export const defaultMediaStorageAdapter: MediaStorageAdapter = {
  async uploadWebp(
    input: MediaStorageUploadInput
  ): Promise<MediaStorageUploadResult> {
    if (isOciObjectStorageEnabled()) {
      return createOciObjectStorageAdapter().uploadWebp(input);
    }

    const env = getEnv();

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

    if (isOciObjectStorageEnabled()) {
      return createOciObjectStorageAdapter().deleteByStorageKeys(uniqueKeys);
    }

    if (isLocalMediaStubMode()) {
      await deleteImageKitFiles(uniqueKeys);
      return { deletedCount: uniqueKeys.length, mode: 'local_stub' };
    }

    const env = getEnv();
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
