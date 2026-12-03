import React, { useEffect, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Crop,
  Maximize2,
  Minimize2,
  X,
} from 'lucide-react';
import { CroppedImage, StagingPhoto } from '../types/report';

interface ImagePreviewModalProps {
  isOpen: boolean;
  images: CroppedImage[];
  initialIndex: number;
  stagingPhotos: StagingPhoto[];
  issueTitle: string;
  onClose: () => void;
  onEditImage: (img: CroppedImage) => void;
}

export const ImagePreviewModal: React.FC<ImagePreviewModalProps> = ({
  isOpen,
  images,
  initialIndex,
  stagingPhotos,
  issueTitle,
  onClose,
  onEditImage,
}) => {
  const [currentIndex, setCurrentIndex] = useState(initialIndex);
  const [showOriginal, setShowOriginal] = useState(false);
  const [isZoomed, setIsZoomed] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setCurrentIndex(Math.max(0, Math.min(initialIndex, images.length - 1)));
    setShowOriginal(false);
    setIsZoomed(false);
  }, [isOpen, initialIndex, images.length]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      } else if (e.key === 'ArrowLeft') {
        setCurrentIndex((prev) => (prev > 0 ? prev - 1 : prev));
        setShowOriginal(false);
        setIsZoomed(false);
      } else if (e.key === 'ArrowRight') {
        setCurrentIndex((prev) => (prev < images.length - 1 ? prev + 1 : prev));
        setShowOriginal(false);
        setIsZoomed(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, images.length, onClose]);

  if (!isOpen || images.length === 0) return null;

  const activeImage = images[currentIndex] ?? images[0];
  const originalPhoto = activeImage.sourceId
    ? stagingPhotos.find((p) => p.id === activeImage.sourceId)
    : undefined;
  const displaySrc =
    showOriginal && originalPhoto ? originalPhoto.dataUrl : activeImage.dataUrl;

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col bg-slate-950/92 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label="Xem ảnh kích thước đầy đủ"
      onClick={onClose}
    >
      {/* Top Bar */}
      <div
        className="flex flex-wrap items-center justify-between gap-4 border-b border-white/10 bg-slate-950/70 px-5 py-3 text-white"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 text-xs text-slate-300">
            <span className="font-mono-tabular font-semibold text-white">
              Ảnh {currentIndex + 1}/{images.length}
            </span>
            {issueTitle && (
              <>
                <span aria-hidden="true">·</span>
                <span className="truncate">{issueTitle}</span>
              </>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2">
          {originalPhoto && (
            <button
              type="button"
              onClick={() => setShowOriginal((v) => !v)}
              className={`rounded border px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors ${
                showOriginal
                  ? 'border-white bg-white text-slate-900'
                  : 'border-white/25 bg-white/10 text-white hover:bg-white/20'
              }`}
            >
              {showOriginal ? 'Đang xem ảnh gốc' : 'Xem ảnh gốc'}
            </button>
          )}
          <button
            type="button"
            onClick={() => setIsZoomed((z) => !z)}
            className="inline-flex items-center gap-1 rounded border border-white/25 bg-white/10 px-2.5 py-1 text-xs font-medium whitespace-nowrap text-white hover:bg-white/20"
            title={isZoomed ? 'Thu vừa màn hình' : 'Phóng to'}
          >
            {isZoomed ? (
              <>
                <Minimize2 className="h-3.5 w-3.5" />
                Vừa khung
              </>
            ) : (
              <>
                <Maximize2 className="h-3.5 w-3.5" />
                Phóng to
              </>
            )}
          </button>
          <button
            type="button"
            onClick={() => {
              onClose();
              onEditImage(activeImage);
            }}
            className="inline-flex items-center gap-1 rounded border border-white/25 bg-white/10 px-2.5 py-1 text-xs font-medium whitespace-nowrap text-white hover:bg-white/20"
          >
            <Crop className="h-3.5 w-3.5" />
            Cắt &amp; Đánh dấu
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1.5 text-slate-300 hover:bg-white/15 hover:text-white"
            aria-label="Đóng xem ảnh"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
      </div>

      {/* Main Image Viewport */}
      <div className="relative flex flex-1 items-center justify-center overflow-auto p-4">
        {images.length > 1 && (
          <button
            type="button"
            disabled={currentIndex === 0}
            onClick={(e) => {
              e.stopPropagation();
              setCurrentIndex((i) => Math.max(0, i - 1));
              setShowOriginal(false);
              setIsZoomed(false);
            }}
            className="fixed top-1/2 left-4 z-10 -translate-y-1/2 rounded-full border border-white/20 bg-slate-900/80 p-2.5 text-white transition-colors hover:bg-slate-800 disabled:opacity-25"
            aria-label="Ảnh trước"
          >
            <ChevronLeft className="h-5 w-5" />
          </button>
        )}

        <img
          src={displaySrc}
          alt={`Xem chi tiết ảnh ${currentIndex + 1}`}
          onClick={(e) => {
            e.stopPropagation();
            setIsZoomed((z) => !z);
          }}
          className={`rounded shadow-2xl transition-transform duration-150 select-none ${
            isZoomed
              ? 'max-h-none max-w-none cursor-zoom-out'
              : 'max-h-[84vh] max-w-[90vw] cursor-zoom-in object-contain'
          }`}
        />

        {images.length > 1 && (
          <button
            type="button"
            disabled={currentIndex === images.length - 1}
            onClick={(e) => {
              e.stopPropagation();
              setCurrentIndex((i) => Math.min(images.length - 1, i + 1));
              setShowOriginal(false);
              setIsZoomed(false);
            }}
            className="fixed top-1/2 right-4 z-10 -translate-y-1/2 rounded-full border border-white/20 bg-slate-900/80 p-2.5 text-white transition-colors hover:bg-slate-800 disabled:opacity-25"
            aria-label="Ảnh tiếp theo"
          >
            <ChevronRight className="h-5 w-5" />
          </button>
        )}
      </div>
    </div>
  );
};
