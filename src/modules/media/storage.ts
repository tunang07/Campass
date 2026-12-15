import 'server-only';

import { getEnv } from '@/lib/env';
import { deleteImageKitFiles } from '@/services/imagekit.service';

export interface MediaStorageUploadInput {
  buffer: Uint8Array;
  storageKey: string;
  assetId: string;
  ownerId: string;
}

export interface MediaStorageUploadResult {
  provider: 'imagekit' | 'imagekit_stub';
  url: string;
  storageKey: string;
}

export interface MediaStorageDeleteResult {
  deletedCount: number;
  mode: 'local_stub' | 'imagekit_live';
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

export function isLocalMediaStubMode(): boolean {
  const env = getEnv();
  return (
    env.IMAGEKIT_PRIVATE_KEY === 'private_local_dev_key' ||
    env.IMAGEKIT_PRIVATE_KEY === 'private_example_key'
  );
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

export const defaultMediaStorageAdapter: MediaStorageAdapter = {
  async uploadWebp(
    input: MediaStorageUploadInput
  ): Promise<MediaStorageUploadResult> {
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
