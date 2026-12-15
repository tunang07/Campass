import 'server-only';

import crypto from 'node:crypto';
import { getEnv } from '@/lib/env';

export interface ImageKitClientAuthParams {
  token: string;
  expire: number;
  signature: string;
  publicKey: string;
  urlEndpoint: string;
}

const deletedFileAuditLog: string[] = [];

export function getDeletedImageKitFileIdsForTesting(): readonly string[] {
  return deletedFileAuditLog;
}

export function clearDeletedImageKitAuditForTesting(): void {
  deletedFileAuditLog.length = 0;
}

/**
 * @deprecated Đã khóa khỏi mọi endpoint trình duyệt trong Giai đoạn 1B (Zero-Trust Media Pipeline).
 * Mọi luồng upload mới bắt buộc đi qua `POST /api/media/upload` (lọc nhị phân WebP RIFF ở Server
 * và đẩy qua `src/modules/media/storage.ts`). Giữ lại chỉ để tương thích unit test kế thừa.
 */
export function createImageKitUploadSignature(params?: {
  token?: string;
  expireUnixSeconds?: number;
}): ImageKitClientAuthParams {
  const env = getEnv();
  const token = params?.token ?? crypto.randomUUID();
  const expire =
    params?.expireUnixSeconds ?? Math.floor(Date.now() / 1000) + 15 * 60;

  const signature = crypto
    .createHmac('sha1', env.IMAGEKIT_PRIVATE_KEY)
    .update(`${token}${expire}`, 'utf8')
    .digest('hex');

  return {
    token,
    expire,
    signature,
    publicKey: env.NEXT_PUBLIC_IMAGEKIT_PUBLIC_KEY,
    urlEndpoint: env.NEXT_PUBLIC_IMAGEKIT_URL_ENDPOINT,
  };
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
  deletedFileAuditLog.push(...uniqueIds);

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

  const basicAuth = Buffer.from(`${env.IMAGEKIT_PRIVATE_KEY}:`, 'utf8').toString(
    'base64'
  );

  const response = await fetch(
    'https://api.imagekit.io/v1/files/batch/deleteByFileIds',
    {
      method: 'POST',
      headers: {
        Authorization: `Basic ${basicAuth}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ fileIds: remoteFileIds }),
      signal: AbortSignal.timeout(3500),
    }
  );

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(
      `[ImageKit Cleanup Failed] HTTP ${response.status}: ${errText}`
    );
  }

  return { deletedCount: uniqueIds.length, mode: 'imagekit_live' };
}
