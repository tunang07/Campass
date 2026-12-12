'use client';

import React, { useCallback, useEffect, useState } from 'react';
import useEmblaCarousel from 'embla-carousel-react';
import {
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Expand,
  MapPin,
} from 'lucide-react';
import type { ListingImageItem } from '@/db/schema';
import { getOptimizedImageKitUrl } from '@/lib/imagekit-url';
import { cn } from '@/lib/utils';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog';

export function ListingGallery({
  images,
  title,
  categoryName,
  landmarkShortName,
}: {
  images: ListingImageItem[];
  title: string;
  categoryName: string;
  landmarkShortName: string;
}): React.JSX.Element {
  const [emblaRef, emblaApi] = useEmblaCarousel({ loop: images.length > 1 });
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [lightboxOpen, setLightboxOpen] = useState(false);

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
      <div className="surface-card overflow-hidden rounded-2xl">
        <div className="flex aspect-[4/3] w-full flex-col items-center justify-center gap-3 bg-gradient-to-br from-emerald-50/70 via-[#F6F8FA] to-indigo-50/60 p-8 text-center">
          <span className="flex h-16 w-16 items-center justify-center rounded-2xl bg-white text-[#059669] shadow-sm">
            <BookOpen className="h-8 w-8" strokeWidth={1.75} />
          </span>
          <div className="space-y-1">
            <p className="text-sm font-bold text-slate-800">{categoryName}</p>
            <p className="inline-flex items-center gap-1 text-xs text-slate-500">
              <MapPin className="h-3.5 w-3.5 text-[#059669]" />
              Kiểm tra trực tiếp tình trạng thực tế tại {landmarkShortName}
            </p>
          </div>
        </div>
      </div>
    );
  }

  const activeImage = images[selectedIndex] ?? images[0]!;

  return (
    <div className="space-y-3">
      {/* Main Carousel Container */}
      <div className="surface-card group relative overflow-hidden rounded-2xl bg-[#EEF2F6]">
        <div className="overflow-hidden" ref={emblaRef}>
          <div className="flex">
            {images.map((img, idx) => (
              <div key={img.fileId || idx} className="min-w-0 flex-[0_0_100%]">
                <button
                  type="button"
                  onClick={() => setLightboxOpen(true)}
                  aria-label={`Phóng to ảnh ${idx + 1} của ${title}`}
                  className="relative block aspect-[4/3] w-full cursor-zoom-in bg-[#EEF2F6]"
                >
                  <img
                    src={getOptimizedImageKitUrl(img.url, 'detail1080')}
                    alt={`${title} - ảnh ${idx + 1}`}
                    loading={idx === 0 ? 'eager' : 'lazy'}
                    className="h-full w-full object-cover"
                  />
                </button>
              </div>
            ))}
          </div>
        </div>

        {/* Counter Badge 1/5 */}
        <div className="pointer-events-none absolute bottom-3 right-3 rounded-full bg-slate-900/75 px-3 py-1 text-xs font-bold text-white backdrop-blur-md tabular-nums">
          {selectedIndex + 1}/{images.length}
        </div>

        {/* Zoom hint pill */}
        <button
          type="button"
          onClick={() => setLightboxOpen(true)}
          aria-label="Xem ảnh toàn màn hình"
          className="absolute right-3 top-3 inline-flex h-9 w-9 items-center justify-center rounded-full bg-white/85 text-slate-800 shadow-xs backdrop-blur-md transition-opacity hover:bg-white cursor-pointer"
        >
          <Expand className="h-4 w-4" />
        </button>

        {/* Desktop Arrows */}
        {images.length > 1 ? (
          <>
            <button
              type="button"
              onClick={() => emblaApi?.scrollPrev()}
              aria-label="Ảnh trước"
              className="absolute left-3 top-1/2 hidden h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full border border-white/60 bg-white/90 text-slate-800 shadow-md transition-opacity hover:bg-white sm:flex cursor-pointer"
            >
              <ChevronLeft className="h-5 w-5" />
            </button>
            <button
              type="button"
              onClick={() => emblaApi?.scrollNext()}
              aria-label="Ảnh tiếp theo"
              className="absolute right-3 top-1/2 hidden h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full border border-white/60 bg-white/90 text-slate-800 shadow-md transition-opacity hover:bg-white sm:flex cursor-pointer"
            >
              <ChevronRight className="h-5 w-5" />
            </button>
          </>
        ) : null}

        {/* Mobile Dot Indicators */}
        {images.length > 1 ? (
          <div className="absolute bottom-3 left-1/2 flex -translate-x-1/2 items-center gap-1.5 sm:hidden">
            {images.map((_, idx) => (
              <span
                key={idx}
                className={cn(
                  'h-1.5 rounded-full transition-all',
                  idx === selectedIndex ? 'w-4 bg-white' : 'w-1.5 bg-white/55'
                )}
              />
            ))}
          </div>
        ) : null}
      </div>

      {/* Thumbnail Strip */}
      {images.length > 1 ? (
        <div className="no-scrollbar flex gap-2 overflow-x-auto pb-1">
          {images.map((img, idx) => (
            <button
              key={img.fileId || idx}
              type="button"
              onClick={() => scrollTo(idx)}
              aria-label={`Xem ảnh số ${idx + 1}`}
              className={cn(
                'relative h-16 w-20 shrink-0 overflow-hidden rounded-xl border-2 bg-[#EEF2F6] transition-all cursor-pointer',
                idx === selectedIndex
                  ? 'border-[#059669] ring-2 ring-[#059669]/20'
                  : 'border-transparent opacity-70 hover:opacity-100'
              )}
            >
              <img
                src={getOptimizedImageKitUrl(img.url, 'thumb')}
                alt={`${title} thu nhỏ ${idx + 1}`}
                loading="lazy"
                className="h-full w-full object-cover"
              />
            </button>
          ))}
        </div>
      ) : null}

      {/* Clean Full-Screen Lightbox */}
      <Dialog open={lightboxOpen} onOpenChange={setLightboxOpen}>
        <DialogContent className="max-w-4xl border-slate-800 bg-slate-950 p-3 text-white sm:p-4">
          <DialogTitle className="sr-only">Xem ảnh phóng to: {title}</DialogTitle>
          <DialogDescription className="sr-only">
            Ảnh {selectedIndex + 1} trên {images.length}
          </DialogDescription>
          <div className="relative flex flex-col items-center justify-center gap-3">
            <img
              src={getOptimizedImageKitUrl(activeImage.url, 'detail')}
              alt={title}
              className="max-h-[76dvh] w-auto rounded-xl object-contain"
            />
            {images.length > 1 ? (
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() =>
                    scrollTo((selectedIndex - 1 + images.length) % images.length)
                  }
                  className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20 cursor-pointer"
                  aria-label="Ảnh trước"
                >
                  <ChevronLeft className="h-5 w-5" />
                </button>
                <span className="text-xs font-semibold text-slate-300 tabular-nums">
                  {selectedIndex + 1} / {images.length}
                </span>
                <button
                  type="button"
                  onClick={() => scrollTo((selectedIndex + 1) % images.length)}
                  className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20 cursor-pointer"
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
