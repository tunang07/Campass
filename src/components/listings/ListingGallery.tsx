'use client';

import React, { useCallback, useEffect, useState } from 'react';
import useEmblaCarousel from 'embla-carousel-react';
import { ChevronLeft, ChevronRight, Expand, ImageOff, X } from 'lucide-react';
import type { ListingImageItem } from '@/db/schema';
import { SafeImage } from '@/components/shared/SafeImage';
import { getOptimizedImageKitUrl } from '@/lib/imagekit-url';
import { cn } from '@/lib/utils';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog';

const BOOK_LIKE_CATEGORIES = new Set([
  'giao-trinh-dai-hoc',
  'on-thi-thpt-ielts-hsa-tsa',
]);

export function ListingGallery({
  images,
  title,
  categoryName,
  categorySlug,
  landmarkShortName,
}: {
  images: ListingImageItem[];
  title: string;
  categoryName: string;
  categorySlug?: string;
  landmarkShortName: string;
}): React.JSX.Element {
  const [emblaRef, emblaApi] = useEmblaCarousel({ loop: images.length > 1 });
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [lightboxOpen, setLightboxOpen] = useState(false);

  const isBookCategory = categorySlug
    ? BOOK_LIKE_CATEGORIES.has(categorySlug)
    : false;

  const onSelect = useCallback(() => {
    if (!emblaApi) return;
    setSelectedIndex(emblaApi.selectedScrollSnap());
  }, [emblaApi]);

  useEffect(() => {
    if (!emblaApi) return;
    onSelect();
    emblaApi.on('select', onSelect);
    emblaApi.on('reInit', onSelect);
    return () => {
      emblaApi.off('select', onSelect);
      emblaApi.off('reInit', onSelect);
    };
  }, [emblaApi, onSelect]);

  const scrollTo = (idx: number) => {
    emblaApi?.scrollTo(idx);
  };

  if (images.length === 0) {
    return (
      <div className="overflow-hidden rounded-xl border border-zinc-200 bg-[#F4F4F5]">
        <div className="flex aspect-square w-full flex-col items-center justify-center gap-2 p-8 text-center sm:aspect-[4/3]">
          <ImageOff className="h-8 w-8 text-zinc-400" strokeWidth={1.6} />
          <p className="text-sm font-medium text-zinc-700">
            Người đăng chưa tải ảnh lên
          </p>
          <p className="text-xs text-zinc-500">
            {categoryName} • Kiểm tra thực tế khi gặp tại {landmarkShortName}
          </p>
        </div>
      </div>
    );
  }

  const activeImage = images[selectedIndex] ?? images[0]!;

  return (
    <div className="space-y-2.5">
      <div className="group relative overflow-hidden rounded-xl border border-zinc-200 bg-[#F4F4F5]">
        <div className="overflow-hidden" ref={emblaRef}>
          <div className="flex">
            {images.map((img, idx) => (
              <div key={img.fileId || idx} className="min-w-0 flex-[0_0_100%]">
                <button
                  type="button"
                  onClick={() => setLightboxOpen(true)}
                  aria-label={`Phóng to ảnh ${idx + 1} của ${title}`}
                  className={cn(
                    'relative flex aspect-square w-full cursor-zoom-in items-center justify-center bg-[#F4F4F5] sm:aspect-[4/3]',
                    isBookCategory && 'p-4'
                  )}
                >
                  <SafeImage
                    src={getOptimizedImageKitUrl(img.url, 'detail1080')}
                    alt={`${title} - ảnh ${idx + 1}`}
                    fallbackText="Ảnh không tải được"
                    loading={idx === 0 ? 'eager' : 'lazy'}
                    fetchPriority={idx === 0 ? 'high' : 'auto'}
                    decoding={idx === 0 ? 'sync' : 'async'}
                    className={cn(
                      'h-full w-full',
                      isBookCategory
                        ? 'rounded object-contain drop-shadow-sm'
                        : 'object-cover'
                    )}
                  />
                </button>
              </div>
            ))}
          </div>
        </div>

        <div className="pointer-events-none absolute bottom-3 right-3 rounded-md bg-zinc-900/75 px-2.5 py-1 text-[11px] font-semibold text-white tabular-nums">
          {selectedIndex + 1}/{images.length}
        </div>

        <button
          type="button"
          onClick={() => setLightboxOpen(true)}
          aria-label="Xem ảnh phóng to"
          className="absolute right-3 top-3 inline-flex h-9 w-9 items-center justify-center rounded-lg border border-black/10 bg-white/90 text-zinc-800 hover:bg-white cursor-pointer"
        >
          <Expand className="h-4 w-4" />
        </button>

        {images.length > 1 ? (
          <>
            <button
              type="button"
              onClick={() => emblaApi?.scrollPrev()}
              aria-label="Ảnh trước"
              className="absolute left-3 top-1/2 hidden h-9 w-9 -translate-y-1/2 items-center justify-center rounded-lg border border-zinc-200 bg-white/95 text-zinc-800 hover:bg-white sm:flex cursor-pointer"
            >
              <ChevronLeft className="h-5 w-5" />
            </button>
            <button
              type="button"
              onClick={() => emblaApi?.scrollNext()}
              aria-label="Ảnh tiếp theo"
              className="absolute right-3 top-1/2 hidden h-9 w-9 -translate-y-1/2 items-center justify-center rounded-lg border border-zinc-200 bg-white/95 text-zinc-800 hover:bg-white sm:flex cursor-pointer"
            >
              <ChevronRight className="h-5 w-5" />
            </button>
          </>
        ) : null}
      </div>

      {images.length > 1 ? (
        <div className="no-scrollbar flex gap-2 overflow-x-auto pb-1">
          {images.map((img, idx) => (
            <button
              key={img.fileId || idx}
              type="button"
              onClick={() => scrollTo(idx)}
              aria-label={`Xem ảnh số ${idx + 1}`}
              className={cn(
                'relative h-16 w-16 shrink-0 overflow-hidden rounded-lg border-2 bg-[#F4F4F5] transition-opacity cursor-pointer',
                idx === selectedIndex
                  ? 'border-[#047857]'
                  : 'border-zinc-200 opacity-70 hover:opacity-100'
              )}
            >
              <SafeImage
                src={getOptimizedImageKitUrl(img.url, 'thumb')}
                alt={`${title} thu nhỏ ${idx + 1}`}
                fallbackText=""
                loading="lazy"
                className={cn(
                  'h-full w-full',
                  isBookCategory ? 'object-contain p-1' : 'object-cover'
                )}
              />
            </button>
          ))}
        </div>
      ) : null}

      <Dialog open={lightboxOpen} onOpenChange={setLightboxOpen}>
        <DialogContent
          hideCloseButton
          className="max-w-4xl border-[#292524] bg-[#1C1917] p-3 text-white sm:p-4"
        >
          <DialogTitle className="sr-only">Xem ảnh phóng to: {title}</DialogTitle>
          <DialogDescription className="sr-only">
            Ảnh {selectedIndex + 1} trên {images.length}
          </DialogDescription>
          <DialogClose
            aria-label="Đóng ảnh phóng to"
            className="absolute right-3 top-3 z-10 inline-flex h-11 w-11 cursor-pointer items-center justify-center rounded-full bg-white/15 text-white transition-colors hover:bg-white/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
          >
            <X className="h-5 w-5" />
          </DialogClose>
          <div className="relative flex flex-col items-center justify-center gap-3 pt-2">
            <SafeImage
              src={getOptimizedImageKitUrl(activeImage.url, 'detail')}
              alt={title}
              fallbackText="Không tải được ảnh gốc"
              className="max-h-[78dvh] w-auto rounded-lg object-contain"
            />
            {images.length > 1 ? (
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() =>
                    scrollTo((selectedIndex - 1 + images.length) % images.length)
                  }
                  className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-white/10 text-white hover:bg-white/20 cursor-pointer"
                  aria-label="Ảnh trước"
                >
                  <ChevronLeft className="h-5 w-5" />
                </button>
                <span className="text-xs font-medium text-zinc-300 tabular-nums">
                  {selectedIndex + 1} / {images.length}
                </span>
                <button
                  type="button"
                  onClick={() => scrollTo((selectedIndex + 1) % images.length)}
                  className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-white/10 text-white hover:bg-white/20 cursor-pointer"
                  aria-label="Ảnh tiếp"
                >
                  <ChevronRight className="h-5 w-5" />
                </button>
              </div>
            ) : null}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
