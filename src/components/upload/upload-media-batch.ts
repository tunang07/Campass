import type { ListingImageItem } from '@/db/schema';
import {
  CLIENT_COMPRESS_TARGET_MAX_BYTES,
  compressImageOnClient,
} from '@/lib/media/client-compress';

export const MAX_IMAGES_PER_LISTING = 5;
export const MAX_WEBP_BYTES = CLIENT_COMPRESS_TARGET_MAX_BYTES; // < 300KB
export const MAX_RAW_IMAGE_BYTES = 15 * 1024 * 1024; // 15MB

export interface CompressedPhotoCallbackPayload {
  blob: Blob;
  mimeType: string;
  sizeKb: number;
  exifStripped: boolean;
}

export interface PendingUploadItem {
  id: string;
  name: string;
  stage: 'compressing' | 'uploading';
}

export interface UploadedBatchResult {
  uploadedItems: ListingImageItem[];
  sizeByFileId: Record<string, number>;
  firstCompressedBlob: CompressedPhotoCallbackPayload | null;
  newlyStrippedExif: number;
  turnstileConsumed: boolean;
  errorMessage: string | null;
}

interface UploadBatchCallbacks {
  onPendingAdd?: (item: PendingUploadItem) => void;
  onPendingStage?: (id: string, stage: 'compressing' | 'uploading') => void;
  onPendingRemove?: (id: string) => void;
  onFileError?: (message: string) => void;
  onTurnstileConsumed?: () => void;
}

/**
 * Pipeline nén WebP (< 300KB, xóa 100% EXIF GPS) và tải lô lên `/api/media/upload` dùng chung
 * cho cả Đăng tin lẻ (`ImageUploader`) và Tạo Combo (`CreateBundleForm`).
 * Bảo toàn 100% cơ chế cookie `campass_media_upload_pass` và vòng đời 1 lần của Turnstile token (Prompt 02).
 */
export async function uploadCompressedMediaBatch(
  files: readonly File[],
  options: {
    initialTurnstileToken?: string;
    captureFirstBlob?: boolean;
    callbacks?: UploadBatchCallbacks;
  } = {}
): Promise<UploadedBatchResult> {
  const uploadedItems: ListingImageItem[] = [];
  const sizeByFileId: Record<string, number> = {};
  let firstCompressedBlob: CompressedPhotoCallbackPayload | null = null;
  let newlyStrippedExif = 0;
  let activeTurnstileToken = (options.initialTurnstileToken ?? '').trim();
  let turnstileWasConsumed = false;
  let fatalError: string | null = null;
  const cb = options.callbacks;

  for (const rawFile of files) {
    if (rawFile.size > MAX_RAW_IMAGE_BYTES) {
      cb?.onFileError?.(`Ảnh "${rawFile.name}" vượt quá giới hạn 15MB gốc.`);
      continue;
    }

    const tempId = `${rawFile.name}-${Date.now()}-${Math.random()}`;
    cb?.onPendingAdd?.({ id: tempId, name: rawFile.name, stage: 'compressing' });

    const compressed = await compressImageOnClient(rawFile);
    if (!compressed.exifStripped || compressed.mimeType !== 'image/webp') {
      cb?.onPendingRemove?.(tempId);
      throw new Error(
        'Không thể xác minh ảnh đã xóa tọa độ GPS sang chuẩn WebP. Vui lòng chọn tệp JPG, PNG hoặc WebP.'
      );
    }
    newlyStrippedExif += 1;

    if (options.captureFirstBlob && !firstCompressedBlob && uploadedItems.length === 0) {
      firstCompressedBlob = {
        blob: compressed.blob,
        mimeType: compressed.mimeType,
        sizeKb: compressed.sizeKb,
        exifStripped: compressed.exifStripped,
      };
    }

    cb?.onPendingStage?.(tempId, 'uploading');

    const formData = new FormData();
    const baseName = rawFile.name.replace(/\.[^.]+$/, '') || 'campass';
    formData.append('file', compressed.blob, `${baseName}.webp`);
    const sentTokenOnThisRequest = Boolean(activeTurnstileToken);
    if (activeTurnstileToken) {
      formData.append('turnstileToken', activeTurnstileToken);
    }

    const uploadResp = await fetch('/api/media/upload', {
      method: 'POST',
      body: formData,
      credentials: 'same-origin',
    });

    const uploadJson = (await uploadResp.json()) as
      | {
          assetId: string;
          url: string;
          storageKey: string;
          byteSize: number;
          width: number | null;
          height: number | null;
          turnstileConsumed?: boolean;
        }
      | { ok?: false; code?: string; message?: string };

    if (!uploadResp.ok || !('assetId' in uploadJson)) {
      if (uploadResp.status === 403 || sentTokenOnThisRequest) {
        activeTurnstileToken = '';
        turnstileWasConsumed = true;
        cb?.onTurnstileConsumed?.();
      }
      fatalError =
        uploadResp.status === 403
          ? 'Phiên xác thực tải ảnh đã hết hạn hoặc không hợp lệ. Hệ thống vừa làm mới mã bảo vệ, vui lòng chọn tải lại.'
          : 'message' in uploadJson && typeof uploadJson.message === 'string'
            ? uploadJson.message
            : 'Không thể tải ảnh lên máy chủ.';
      cb?.onPendingRemove?.(tempId);
      break;
    }

    if (uploadJson.turnstileConsumed || sentTokenOnThisRequest) {
      activeTurnstileToken = '';
      turnstileWasConsumed = true;
      cb?.onTurnstileConsumed?.();
    }

    uploadedItems.push({
      url: uploadJson.url,
      fileId: uploadJson.assetId,
      assetId: uploadJson.assetId,
      storageKey: uploadJson.storageKey,
      width: uploadJson.width ?? compressed.width,
      height: uploadJson.height ?? compressed.height,
    });
    sizeByFileId[uploadJson.assetId] = Math.max(
      1,
      Math.round(uploadJson.byteSize / 1024)
    );
    cb?.onPendingRemove?.(tempId);
  }

  return {
    uploadedItems,
    sizeByFileId,
    firstCompressedBlob,
    newlyStrippedExif,
    turnstileConsumed: turnstileWasConsumed,
    errorMessage: fatalError,
  };
}
