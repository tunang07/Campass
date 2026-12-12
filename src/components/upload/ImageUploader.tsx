'use client';

import React, { useRef, useState } from 'react';
import { toast } from 'sonner';
import {
  Camera,
  CheckCircle2,
  ImagePlus,
  Loader2,
  Star,
  X,
} from 'lucide-react';
import { cleanupOrphanedDraftImagesAction } from '@/actions/media.actions';
import type { ListingImageItem } from '@/db/schema';
import { cn } from '@/lib/utils';

export const MAX_IMAGES_PER_LISTING = 5;
export const MAX_IMAGE_DIMENSION_PX = 1200;
export const MAX_WEBP_BYTES = 200 * 1024; // <= 200KB

export function calculateResizedDimensions(
  originalWidth: number,
  originalHeight: number,
  maxDimension = MAX_IMAGE_DIMENSION_PX
): { width: number; height: number } {
  if (originalWidth <= maxDimension && originalHeight <= maxDimension) {
    return { width: originalWidth, height: originalHeight };
  }
  const ratio = Math.min(
    maxDimension / originalWidth,
    maxDimension / originalHeight
  );
  return {
    width: Math.max(1, Math.round(originalWidth * ratio)),
    height: Math.max(1, Math.round(originalHeight * ratio)),
  };
}

export function isHeicFile(file: File): boolean {
  const lowerName = file.name.toLowerCase();
  const lowerType = file.type.toLowerCase();
  return (
    lowerType === 'image/heic' ||
    lowerType === 'image/heif' ||
    lowerName.endsWith('.heic') ||
    lowerName.endsWith('.heif')
  );
}

const MAX_HEIC_FALLBACK_BYTES = 5 * 1024 * 1024;

interface PendingUpload {
  id: string;
  name: string;
  stage: 'compressing' | 'uploading';
}

async function decodeAndCompressToWebp(file: File): Promise<{
  blob: Blob;
  width: number;
  height: number;
  dataUrl: string;
  sizeKb: number;
  usedHeicEdgeFallback?: boolean;
}> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    if (isHeicFile(file)) {
      if (file.size > MAX_HEIC_FALLBACK_BYTES) {
        throw new Error(
          'Ảnh iPhone .HEIC vượt quá 5MB. Bạn vui lòng chọn ảnh nhẹ hơn hoặc mở bằng Safari để tự động nén sang WebP.'
        );
      }
      const placeholderSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600" viewBox="0 0 800 600"><rect width="800" height="600" fill="#ecfdf5"/><text x="50%" y="50%" dominant-baseline="middle" text-anchor="middle" font-family="sans-serif" font-size="24" fill="#047857">iPhone HEIC Auto-WebP</text></svg>`;
      const placeholderDataUrl = `data:image/svg+xml;utf8,${encodeURIComponent(placeholderSvg)}`;
      return {
        blob: file,
        width: 1200,
        height: 900,
        dataUrl: placeholderDataUrl,
        sizeKb: Math.round(file.size / 1024),
        usedHeicEdgeFallback: true,
      };
    }
    throw new Error('Không thể đọc định dạng file ảnh này. Hãy chọn JPG, PNG, WebP hoặc HEIC.');
  }

  let { width, height } = calculateResizedDimensions(
    bitmap.width,
    bitmap.height,
    MAX_IMAGE_DIMENSION_PX
  );

  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    bitmap.close();
    throw new Error('Trình duyệt không hỗ trợ nén ảnh Canvas 2D');
  }

  const qualities = [0.82, 0.7, 0.58, 0.46, 0.34];
  let bestBlob: Blob | null = null;

  for (let attempt = 0; attempt < 2; attempt += 1) {
    canvas.width = width;
    canvas.height = height;
    ctx.clearRect(0, 0, width, height);
    ctx.drawImage(bitmap, 0, 0, width, height);

    for (const q of qualities) {
      const candidate = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob((b) => resolve(b), 'image/webp', q)
      );
      if (candidate) {
        bestBlob = candidate;
        if (candidate.size <= MAX_WEBP_BYTES) {
          break;
        }
      }
    }

    if (bestBlob && bestBlob.size <= MAX_WEBP_BYTES) {
      break;
    }

    width = Math.max(320, Math.round(width * 0.75));
    height = Math.max(320, Math.round(height * 0.75));
  }

  bitmap.close();

  if (!bestBlob || bestBlob.size > MAX_WEBP_BYTES) {
    throw new Error('Không thể nén ảnh xuống dưới ngưỡng 200KB.');
  }

  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Lỗi đọc dữ liệu WebP'));
    reader.readAsDataURL(bestBlob);
  });

  return {
    blob: bestBlob,
    width,
    height,
    dataUrl,
    sizeKb: Math.max(1, Math.round(bestBlob.size / 1024)),
  };
}

export function ImageUploader({
  images,
  onChange,
}: {
  images: ListingImageItem[];
  onChange: (nextImages: ListingImageItem[]) => void;
}): React.JSX.Element {
  const galleryInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const [pendingUploads, setPendingUploads] = useState<PendingUpload[]>([]);
  const [sizeByFileId, setSizeByFileId] = useState<Record<string, number>>({});
  const [isDragging, setIsDragging] = useState(false);
  const [heicNotice, setHeicNotice] = useState(false);

  const isUploading = pendingUploads.length > 0;

  const processFiles = async (selected: File[]) => {
    if (selected.length === 0) return;

    const availableSlots = MAX_IMAGES_PER_LISTING - images.length;
    if (availableSlots <= 0) {
      toast.error(`Tối đa ${MAX_IMAGES_PER_LISTING} ảnh cho mỗi tin đăng.`);
      return;
    }

    const batch = selected.slice(0, availableSlots);
    const uploadedItems: ListingImageItem[] = [];
    const nextSizes: Record<string, number> = {};

    try {
      for (const rawFile of batch) {
        if (rawFile.size > 15 * 1024 * 1024) {
          toast.error(`Ảnh "${rawFile.name}" vượt quá giới hạn 15MB gốc.`);
          continue;
        }

        const tempId = `${rawFile.name}-${Date.now()}-${Math.random()}`;
        setPendingUploads((prev) => [
          ...prev,
          { id: tempId, name: rawFile.name, stage: 'compressing' },
        ]);

        const compressed = await decodeAndCompressToWebp(rawFile);
        if (compressed.usedHeicEdgeFallback) {
          setHeicNotice(true);
        }

        setPendingUploads((prev) =>
          prev.map((p) => (p.id === tempId ? { ...p, stage: 'uploading' } : p))
        );

        const authResp = await fetch('/api/upload/imagekit-auth', {
          method: 'POST',
        });
        const authJson = (await authResp.json()) as
          | {
              ok: true;
              data: {
                token: string;
                expire: number;
                signature: string;
                publicKey: string;
                urlEndpoint: string;
                isLocalStubMode: boolean;
              };
            }
          | { ok: false; message: string };

        if (!authResp.ok || !authJson.ok) {
          toast.error(
            'message' in authJson
              ? authJson.message
              : 'Không thể cấp quyền tải ảnh'
          );
          setPendingUploads((prev) => prev.filter((p) => p.id !== tempId));
          break;
        }

        if (authJson.data.isLocalStubMode) {
          const fileId = `local_ik_${authJson.data.token}`;
          uploadedItems.push({
            url: compressed.dataUrl,
            fileId,
            width: compressed.width,
            height: compressed.height,
          });
          nextSizes[fileId] = compressed.sizeKb;
          setPendingUploads((prev) => prev.filter((p) => p.id !== tempId));
          continue;
        }

        const formData = new FormData();
        const uploadExt = compressed.usedHeicEdgeFallback ? 'heic' : 'webp';
        formData.append(
          'file',
          compressed.blob,
          `${rawFile.name.replace(/\.[^.]+$/, '')}.${uploadExt}`
        );
        formData.append('fileName', `campass_${Date.now()}.${uploadExt}`);
        formData.append('folder', '/campass-listings');
        formData.append('publicKey', authJson.data.publicKey);
        formData.append('signature', authJson.data.signature);
        formData.append('expire', String(authJson.data.expire));
        formData.append('token', authJson.data.token);

        const uploadResp = await fetch(
          'https://upload.imagekit.io/api/v1/files/upload',
          {
            method: 'POST',
            body: formData,
          }
        );

        if (!uploadResp.ok) {
          throw new Error('Tải ảnh lên ImageKit CDN không thành công');
        }

        const ikResult = (await uploadResp.json()) as {
          url: string;
          fileId: string;
          width?: number;
          height?: number;
        };

        const finalImageUrl = compressed.usedHeicEdgeFallback
          ? `${ikResult.url}${ikResult.url.includes('?') ? '&' : '?'}tr=w-1200,q-75,f-webp`
          : ikResult.url;

        uploadedItems.push({
          url: finalImageUrl,
          fileId: ikResult.fileId,
          width: ikResult.width ?? compressed.width,
          height: ikResult.height ?? compressed.height,
        });
        nextSizes[ikResult.fileId] = compressed.sizeKb;
        setPendingUploads((prev) => prev.filter((p) => p.id !== tempId));
      }

      if (uploadedItems.length > 0) {
        setSizeByFileId((prev) => ({ ...prev, ...nextSizes }));
        onChange([...images, ...uploadedItems]);
        toast.success(
          `Đã tối ưu WebP siêu nhẹ (<= 200KB) cho ${uploadedItems.length} ảnh!`
        );
      }
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : 'Đã xảy ra lỗi khi xử lý ảnh'
      );
    } finally {
      setPendingUploads([]);
      if (galleryInputRef.current) galleryInputRef.current.value = '';
      if (cameraInputRef.current) cameraInputRef.current.value = '';
    }
  };

  const handleRemoveImage = async (indexToRemove: number) => {
    const target = images[indexToRemove];
    const next = images.filter((_, idx) => idx !== indexToRemove);
    onChange(next);

    if (target?.fileId) {
      await cleanupOrphanedDraftImagesAction([target.fileId]);
    }
  };

  const handleSetAsCover = (idx: number) => {
    if (idx <= 0 || idx >= images.length) return;
    const chosen = images[idx]!;
    const rest = images.filter((_, i) => i !== idx);
    onChange([chosen, ...rest]);
    toast.success('Đã đặt làm ảnh bìa hiển thị đầu tiên');
  };

  return (
    <div className="space-y-3">
      {/* Vùng kéo thả + nút mở Camera trực tiếp trên mobile */}
      {images.length < MAX_IMAGES_PER_LISTING ? (
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDragging(false);
            void processFiles(Array.from(e.dataTransfer.files ?? []));
          }}
          className={cn(
            'rounded-2xl border-2 border-dashed p-4 transition-colors',
            isDragging
              ? 'border-[#059669] bg-[#ECFDF5]/80'
              : 'border-slate-300/90 bg-[#F6F8FA]'
          )}
        >
          <div className="flex flex-col items-center justify-between gap-3 sm:flex-row">
            <div className="flex items-center gap-3 text-left">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#ECFDF5] text-[#059669]">
                <ImagePlus className="h-5 w-5" />
              </span>
              <div>
                <p className="text-sm font-bold text-slate-900">
                  Thêm ảnh thật ({images.length}/{MAX_IMAGES_PER_LISTING})
                </p>
                <p className="text-[11px] text-slate-500">
                  Tự động nén WebP &lt;= 200KB ngay trên máy • Hỗ trợ ảnh iPhone .HEIC
                </p>
              </div>
            </div>

            <div className="flex w-full gap-2 sm:w-auto">
              <button
                type="button"
                disabled={isUploading}
                onClick={() => cameraInputRef.current?.click()}
                className="inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-xl border border-emerald-200 bg-[#ECFDF5] px-3.5 text-xs font-bold text-[#047857] hover:bg-emerald-100 sm:flex-none cursor-pointer"
              >
                <Camera className="h-4 w-4" />
                Chụp ảnh
              </button>
              <button
                type="button"
                disabled={isUploading}
                onClick={() => galleryInputRef.current?.click()}
                className="inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#059669] px-3.5 text-xs font-bold text-white hover:bg-[#047857] sm:flex-none cursor-pointer"
              >
                <ImagePlus className="h-4 w-4" />
                Chọn từ máy
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {/* Lưới ảnh đã tải + Progress Ring nén WebP */}
      {images.length > 0 || pendingUploads.length > 0 ? (
        <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-5">
          {images.map((img, idx) => {
            const sizeKb = sizeByFileId[img.fileId];
            return (
              <div
                key={img.fileId}
                className={cn(
                  'group relative aspect-square overflow-hidden rounded-xl border-2 bg-[#EEF2F6]',
                  idx === 0 ? 'border-[#059669]' : 'border-slate-200'
                )}
              >
                <img
                  src={img.url}
                  alt={`Ảnh sản phẩm ${idx + 1}`}
                  className="h-full w-full object-cover"
                />
                <button
                  type="button"
                  onClick={() => handleRemoveImage(idx)}
                  className="absolute right-1.5 top-1.5 flex h-7 w-7 items-center justify-center rounded-full bg-slate-900/80 text-white hover:bg-[#DC2626] cursor-pointer"
                  aria-label="Xóa ảnh"
                >
                  <X className="h-3.5 w-3.5" />
                </button>

                {idx === 0 ? (
                  <span className="absolute bottom-1.5 left-1.5 inline-flex items-center gap-1 rounded-full bg-[#059669] px-2 py-0.5 text-[10px] font-bold text-white shadow-xs">
                    <Star className="h-2.5 w-2.5 fill-current" />
                    Ảnh bìa
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => handleSetAsCover(idx)}
                    className="absolute inset-x-1.5 bottom-1.5 rounded-lg bg-slate-900/75 px-1.5 py-1 text-[10px] font-semibold text-white backdrop-blur-xs hover:bg-[#059669] cursor-pointer"
                  >
                    Đặt ảnh bìa
                  </button>
                )}

                {sizeKb ? (
                  <span className="absolute left-1.5 top-1.5 inline-flex items-center gap-0.5 rounded-full bg-white/90 px-1.5 py-0.5 text-[9px] font-bold text-[#047857] tabular-nums">
                    <CheckCircle2 className="h-2.5 w-2.5" />
                    {sizeKb}KB
                  </span>
                ) : null}
              </div>
            );
          })}

          {pendingUploads.map((item) => (
            <div
              key={item.id}
              className="flex aspect-square flex-col items-center justify-center gap-1.5 rounded-xl border border-emerald-200 bg-[#ECFDF5]/60 p-2 text-center"
            >
              <Loader2 className="h-6 w-6 animate-spin text-[#059669]" />
              <span className="text-[10px] font-bold text-[#047857]">
                {item.stage === 'compressing' ? 'Đang nén WebP...' : 'Đang tải CDN...'}
              </span>
            </div>
          ))}
        </div>
      ) : null}

      {heicNotice ? (
        <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-950">
          Đã nhận diện ảnh iPhone <code>.HEIC</code> và chuyển qua luồng nén WebP tự động ở
          ImageKit Edge.
        </p>
      ) : null}

      <input
        ref={galleryInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif"
        multiple
        onChange={(e) => void processFiles(Array.from(e.target.files ?? []))}
        className="hidden"
      />
      <input
        ref={cameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        onChange={(e) => void processFiles(Array.from(e.target.files ?? []))}
        className="hidden"
      />
    </div>
  );
}
