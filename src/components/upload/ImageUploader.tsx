'use client';

import React, { useRef, useState } from 'react';
import { toast } from 'sonner';
import {
  Camera,
  CheckCircle2,
  ImagePlus,
  Loader2,
  ShieldCheck,
  Star,
  X,
} from 'lucide-react';
import { cleanupOrphanedDraftImagesAction } from '@/actions/media.actions';
import { TurnstileWidget } from '@/components/security/TurnstileWidget';
import {
  MAX_IMAGES_PER_LISTING,
  MAX_WEBP_BYTES,
  uploadCompressedMediaBatch,
  type CompressedPhotoCallbackPayload,
  type PendingUploadItem,
} from '@/components/upload/upload-media-batch';
import type { ListingImageItem } from '@/db/schema';
import { cn } from '@/lib/utils';

export { MAX_IMAGES_PER_LISTING, MAX_WEBP_BYTES };
export type { CompressedPhotoCallbackPayload };

export function ImageUploader({
  images,
  onChange,
  onFirstCompressedBlob,
  onTurnstileConsumed,
  turnstileResetKey = 0,
  maxImages = MAX_IMAGES_PER_LISTING,
  hideTurnstile = false,
  externalTurnstileToken,
  coverBadgeLabel = 'Ảnh bìa 4:3',
  helperText = 'Ảnh đầu tiên được hiển thị theo khung ngang 4:3 làm ảnh bìa trên bảng tin.',
}: {
  images: ListingImageItem[];
  onChange: (nextImages: ListingImageItem[]) => void;
  onFirstCompressedBlob?: (payload: CompressedPhotoCallbackPayload) => void;
  onTurnstileConsumed?: () => void;
  turnstileResetKey?: number;
  maxImages?: number;
  hideTurnstile?: boolean;
  externalTurnstileToken?: string;
  coverBadgeLabel?: string;
  helperText?: string;
}): React.JSX.Element {
  const galleryInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const [pendingUploads, setPendingUploads] = useState<PendingUploadItem[]>([]);
  const [sizeByFileId, setSizeByFileId] = useState<Record<string, number>>({});
  const [isDragging, setIsDragging] = useState(false);
  const [exifStrippedCount, setExifStrippedCount] = useState(0);
  const [turnstileToken, setTurnstileToken] = useState<string>('');
  const [localResetKey, setLocalResetKey] = useState(0);

  const resetUploaderTurnstile = () => {
    setTurnstileToken('');
    setLocalResetKey((k) => k + 1);
  };

  const isUploading = pendingUploads.length > 0;

  const processFiles = async (selected: File[]) => {
    if (selected.length === 0) return;

    const availableSlots = maxImages - images.length;
    if (availableSlots <= 0) {
      toast.error(`Tối đa ${maxImages} ảnh cho mỗi mục.`);
      return;
    }

    const batch = selected.slice(0, availableSlots);
    const activeToken = hideTurnstile
      ? (externalTurnstileToken ?? '')
      : turnstileToken;

    try {
      const result = await uploadCompressedMediaBatch(batch, {
        initialTurnstileToken: activeToken,
        captureFirstBlob: images.length === 0 && Boolean(onFirstCompressedBlob),
        callbacks: {
          onPendingAdd: (item) =>
            setPendingUploads((prev) => [...prev, item]),
          onPendingStage: (id, stage) =>
            setPendingUploads((prev) =>
              prev.map((p) => (p.id === id ? { ...p, stage } : p))
            ),
          onPendingRemove: (id) =>
            setPendingUploads((prev) => prev.filter((p) => p.id !== id)),
          onFileError: (msg) => toast.error(msg),
          onTurnstileConsumed: () => {
            if (!hideTurnstile) {
              resetUploaderTurnstile();
            }
            onTurnstileConsumed?.();
          },
        },
      });

      if (result.errorMessage) {
        toast.error(result.errorMessage);
      }

      if (result.uploadedItems.length > 0) {
        setSizeByFileId((prev) => ({ ...prev, ...result.sizeByFileId }));
        if (result.newlyStrippedExif > 0) {
          setExifStrippedCount((c) => c + result.newlyStrippedExif);
        }
        onChange([...images, ...result.uploadedItems]);
        toast.success(
          `Đã tối ưu và xóa vị trí chụp cho ${result.uploadedItems.length} ảnh!`
        );
        if (result.firstCompressedBlob && onFirstCompressedBlob) {
          onFirstCompressedBlob(result.firstCompressedBlob);
        }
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

    const targetRef = target?.assetId ?? target?.fileId;
    if (targetRef) {
      await cleanupOrphanedDraftImagesAction([targetRef]);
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
      {images.length < maxImages ? (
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
            'rounded-xl border-2 border-dashed p-4 transition-colors',
            isDragging
              ? 'border-[#047857] bg-[#ECFDF5]/80'
              : 'border-zinc-300 bg-[#F8F9FA]'
          )}
        >
          <div className="flex flex-col gap-3.5">
            <div className="flex items-start gap-3 text-left">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#ECFDF5] text-[#047857]">
                <ImagePlus className="h-5 w-5" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-slate-900 tabular-nums">
                  Thêm ảnh thật ({images.length}/{maxImages})
                </p>
                <p className="mt-0.5 text-xs leading-relaxed text-slate-600">
                  Khuyến nghị chụp ngang tỷ lệ <strong>4:3</strong>. Tự động nén ảnh nhẹ và xóa vị
                  trí chụp để bảo mật (hỗ trợ ảnh iPhone).
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                disabled={isUploading}
                onClick={() => cameraInputRef.current?.click()}
                className="inline-flex min-h-10 flex-1 items-center justify-center gap-1.5 rounded-lg border border-emerald-200 bg-[#ECFDF5] px-4 text-xs font-semibold text-[#047857] transition-colors hover:bg-emerald-100 sm:flex-none cursor-pointer"
              >
                <Camera className="h-4 w-4 shrink-0" />
                <span>Chụp ảnh</span>
              </button>
              <button
                type="button"
                disabled={isUploading}
                onClick={() => galleryInputRef.current?.click()}
                className="inline-flex min-h-10 flex-1 items-center justify-center gap-1.5 rounded-lg bg-[#047857] px-4 text-xs font-semibold text-white transition-colors hover:bg-[#065F46] sm:flex-none cursor-pointer"
              >
                <ImagePlus className="h-4 w-4 shrink-0" />
                <span>Chọn từ máy</span>
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {exifStrippedCount > 0 ? (
        <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-[#ECFDF5]/80 px-3 py-2 text-xs font-medium text-[#065F46]">
          <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-[#047857]" />
          <span>
            Đã tự động nén ảnh nhẹ và xóa thông tin vị trí chụp để bảo vệ riêng tư.
          </span>
        </div>
      ) : null}

      {images.length > 0 || pendingUploads.length > 0 ? (
        <div className="space-y-2">
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            {images.map((img, idx) => {
              const sizeKb = sizeByFileId[img.fileId];
              return (
                <div
                  key={img.fileId}
                  className={cn(
                    'group relative aspect-[4/3] overflow-hidden rounded-xl border-2 bg-slate-100',
                    idx === 0 ? 'border-[#047857]' : 'border-slate-200'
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
                    <span className="absolute bottom-1.5 left-1.5 inline-flex items-center gap-1 rounded-full bg-[#047857] px-2 py-0.5 text-[10px] font-semibold text-white">
                      <Star className="h-2.5 w-2.5 fill-current" />
                      {coverBadgeLabel}
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => handleSetAsCover(idx)}
                      className="absolute inset-x-1.5 bottom-1.5 rounded-lg bg-slate-900/75 px-1.5 py-1 text-[10px] font-semibold text-white backdrop-blur-xs hover:bg-[#047857] cursor-pointer"
                    >
                      Đặt ảnh bìa
                    </button>
                  )}

                  {sizeKb ? (
                    <span className="absolute left-1.5 top-1.5 inline-flex items-center gap-0.5 rounded-full bg-white/95 px-1.5 py-0.5 text-[9px] font-semibold text-[#047857] tabular-nums">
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
                className="flex aspect-[4/3] flex-col items-center justify-center gap-1.5 rounded-xl border border-emerald-200 bg-[#ECFDF5]/60 p-2 text-center"
              >
                <Loader2 className="h-6 w-6 animate-spin text-[#047857]" />
                <span className="text-[10px] font-semibold text-[#047857]">
                  {item.stage === 'compressing' ? 'Đang tối ưu ảnh...' : 'Đang tải lên...'}
                </span>
              </div>
            ))}
          </div>
          {images.length > 0 ? (
            <p className="text-[11px] text-slate-600">{helperText}</p>
          ) : null}
        </div>
      ) : null}

      {!hideTurnstile ? (
        <TurnstileWidget
          onTokenChange={setTurnstileToken}
          resetKey={localResetKey + turnstileResetKey}
        />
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
