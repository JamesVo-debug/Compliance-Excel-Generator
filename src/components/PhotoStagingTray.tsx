import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronUp,
  ImagePlus,
  Maximize2,
  Minimize2,
  Paperclip,
  Plus,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { StagingPhoto } from '../types/report';
import { PhotoSortMode } from '../utils/imageHelpers';

interface PhotoStagingTrayProps {
  photos: StagingPhoto[];
  usageCounts: Record<string, number>;
  hasSelectedRow: boolean;
  uploadProgress: { done: number; total: number } | null;
  onUploadFiles: (files: FileList | File[]) => void;
  onSortPhotos: (mode: PhotoSortMode) => void;
  onMovePhoto: (index: number, dir: -1 | 1) => void;
  onReorderPhoto: (fromIndex: number, toIndex: number, mode: 'insert' | 'swap') => void;
  onAttachPhotoToSelected: (photo: StagingPhoto) => void;
  onRemovePhoto: (photoId: string) => void;
  onClearAllPhotos: () => void;
}

const PhotoStagingTrayComponent: React.FC<PhotoStagingTrayProps> = ({
  photos,
  usageCounts,
  hasSelectedRow,
  uploadProgress,
  onUploadFiles,
  onSortPhotos,
  onMovePhoto,
  onReorderPhoto,
  onAttachPhotoToSelected,
  onRemovePhoto,
  onClearAllPhotos,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [isDragOverFiles, setIsDragOverFiles] = useState(false);
  const [sortMode, setSortMode] = useState<PhotoSortMode>('custom');
  const [dragMode, setDragMode] = useState<'insert' | 'swap'>('insert');
  const [dragOverPhotoIdx, setDragOverPhotoIdx] = useState<number | null>(null);
  const [isExpandedWidth, setIsExpandedWidth] = useState(false);
  const [isCollapsed, setIsCollapsed] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth < 1024 : false,
  );
  const userToggledCollapseRef = useRef(false);
  const [previewPhoto, setPreviewPhoto] = useState<{ photo: StagingPhoto; index: number } | null>(
    null,
  );

  // Auto-collapse on narrow/resized viewports (< 1024px) unless user manually toggled
  useEffect(() => {
    const handleResize = () => {
      if (userToggledCollapseRef.current) return;
      setIsCollapsed(window.innerWidth < 1024);
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  const handleToggleCollapse = () => {
    userToggledCollapseRef.current = true;
    setIsCollapsed((v) => !v);
  };

  const handleDragOverUpload = (e: React.DragEvent) => {
    if (e.dataTransfer.types.includes('Files')) {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
      setIsDragOverFiles(true);
    }
  };

  const handleDragLeaveUpload = () => {
    setIsDragOverFiles(false);
  };

  const handleDropUpload = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOverFiles(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      onUploadFiles(e.dataTransfer.files);
      if (isCollapsed) {
        setIsCollapsed(false);
      }
    }
  };

  return (
    <>
      <aside
        className={`flex w-full shrink-0 flex-col rounded-lg border border-slate-200 bg-white transition-[width] duration-150 lg:sticky lg:top-4 dark:border-slate-800 dark:bg-slate-900 ${
          isCollapsed ? '' : 'lg:max-h-[calc(100vh-110px)]'
        } ${isExpandedWidth && !isCollapsed ? 'lg:w-[540px]' : 'lg:w-[304px]'}`}
      >
        {/* Tray Header */}
        <div className="flex items-center justify-between gap-2 border-b border-slate-200 px-3.5 py-2.5 dark:border-slate-800">
          <button
            type="button"
            onClick={handleToggleCollapse}
            className="flex min-w-0 flex-1 items-center gap-2 text-left"
            title={isCollapsed ? 'Mở rộng Khay ảnh' : 'Thu gọn Khay ảnh'}
          >
            <span className="rounded p-0.5 text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800">
              {isCollapsed ? (
                <ChevronDown className="h-4 w-4" />
              ) : (
                <ChevronUp className="h-4 w-4" />
              )}
            </span>
            <div className="min-w-0">
              <h2 className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                Khay ảnh hiện trường
              </h2>
              <p className="font-mono-tabular text-xs text-slate-500 dark:text-slate-400">
                {photos.length} ảnh sẵn sàng
                {isCollapsed ? ' · Bấm để mở rộng' : ''}
              </p>
            </div>
          </button>

          <div className="flex shrink-0 items-center gap-1.5">
            {!isCollapsed && (
              <button
                type="button"
                onClick={() => setIsExpandedWidth((v) => !v)}
                className="hidden items-center gap-1 rounded border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-medium whitespace-nowrap text-slate-700 hover:bg-slate-100 lg:inline-flex dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                title={
                  isExpandedWidth
                    ? 'Thu hẹp khay ảnh về 2 cột'
                    : 'Mở rộng khay ảnh (4 cột) để dễ kéo thả sắp xếp'
                }
              >
                {isExpandedWidth ? (
                  <>
                    <Minimize2 className="h-3 w-3" />
                    Thu hẹp
                  </>
                ) : (
                  <>
                    <Maximize2 className="h-3 w-3" />
                    Mở rộng
                  </>
                )}
              </button>
            )}
            {photos.length > 0 && (
              <button
                type="button"
                onClick={onClearAllPhotos}
                className="rounded px-1.5 py-1 text-xs font-medium whitespace-nowrap text-slate-500 transition-colors hover:bg-red-50 hover:text-red-600 dark:text-slate-400 dark:hover:bg-red-950/50 dark:hover:text-red-400"
              >
                Xóa hết
              </button>
            )}
          </div>
        </div>

        {/* Collapsible Body */}
        {!isCollapsed && (
          <>
            {/* Upload / Drop Zone & Sort Controls */}
            <div className="space-y-2 border-b border-slate-200 p-3 dark:border-slate-800">
              <div
                onDragOver={handleDragOverUpload}
                onDragLeave={handleDragLeaveUpload}
                onDrop={handleDropUpload}
                onClick={() => fileInputRef.current?.click()}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    fileInputRef.current?.click();
                  }
                }}
                className={`flex cursor-pointer flex-col items-center justify-center rounded-md border border-dashed px-3 py-3 text-center transition-colors ${
                  isDragOverFiles
                    ? 'border-slate-900 bg-slate-100 dark:border-slate-300 dark:bg-slate-800'
                    : 'border-slate-300 bg-slate-50 hover:border-slate-400 hover:bg-slate-100/70 dark:border-slate-700 dark:bg-slate-800/60 dark:hover:border-slate-500 dark:hover:bg-slate-800'
                }`}
              >
                <span className="mb-1.5 inline-flex items-center gap-1.5 rounded-md bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white shadow-2xs dark:bg-slate-100 dark:text-slate-900">
                  {uploadProgress ? (
                    <Upload className="h-3.5 w-3.5 animate-pulse" />
                  ) : (
                    <Plus className="h-3.5 w-3.5" />
                  )}
                  {uploadProgress
                    ? `Đang nạp ${uploadProgress.done}/${uploadProgress.total} ảnh...`
                    : 'Tải ảnh hiện trường lên trước'}
                </span>
                <p className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
                  Chạm để chọn hoặc kéo thả hàng loạt ảnh vào đây
                </p>
                <p className="mt-0.5 text-[10px] text-slate-500 dark:text-slate-400">
                  Hỗ trợ .HEIC (iPhone), .JPG, .PNG, .WEBP · Ctrl+V dán ảnh
                </p>
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  accept="image/*,.webp,.heic,.heif"
                  className="hidden"
                  onChange={(e) => {
                    if (e.target.files && e.target.files.length > 0) {
                      onUploadFiles(e.target.files);
                      e.target.value = '';
                    }
                  }}
                />
              </div>

              {/* Bulk Sort & Drag Mode Controls */}
              {photos.length > 1 && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="tray-sort"
                      className="text-[11px] font-medium text-slate-500 dark:text-slate-400"
                    >
                      Sắp xếp:
                    </label>
                    <select
                      id="tray-sort"
                      value={sortMode}
                      onChange={(e) => {
                        const mode = e.target.value as PhotoSortMode;
                        setSortMode(mode);
                        onSortPhotos(mode);
                      }}
                      className="flex-1 rounded border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 focus:border-slate-900 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:focus:border-slate-400"
                    >
                      <option value="custom">Thứ tự hiện tại / Thủ công</option>
                      <option value="name-asc">Tên tệp (A → Z)</option>
                      <option value="name-desc">Tên tệp (Z → A)</option>
                      <option value="time-asc">Thời gian (Cũ → Mới)</option>
                      <option value="time-desc">Thời gian (Mới → Cũ)</option>
                    </select>
                  </div>

                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="text-slate-500 dark:text-slate-400">Khi kéo thả trong khay:</span>
                    <div className="inline-flex rounded border border-slate-200 bg-slate-100 p-0.5 dark:border-slate-700 dark:bg-slate-800">
                      <button
                        type="button"
                        onClick={() => setDragMode('insert')}
                        className={`rounded px-2 py-0.5 font-medium transition-colors ${
                          dragMode === 'insert'
                            ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-slate-100'
                            : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                        }`}
                      >
                        Chèn đẩy
                      </button>
                      <button
                        type="button"
                        onClick={() => setDragMode('swap')}
                        className={`rounded px-2 py-0.5 font-medium transition-colors ${
                          dragMode === 'swap'
                            ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-slate-100'
                            : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                        }`}
                      >
                        Hoán đổi
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Photo Grid (bounded scroll on narrow viewports so issues stay reachable) */}
            <div className="max-h-[42vh] flex-1 overflow-y-auto p-3 lg:max-h-none">
              {photos.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-8 text-center">
                  <ImagePlus className="mb-2 h-7 w-7 text-slate-300 dark:text-slate-600" />
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Nạp toàn bộ ảnh đi kiểm tra lên đây trước, kéo thả sắp xếp thứ tự rồi gắn vào từng dòng hoặc dùng Nhập từ ghi chú / Zalo.
                  </p>
                </div>
              ) : (
                <div
                  className={`grid gap-2 ${
                    isExpandedWidth
                      ? 'grid-cols-3 sm:grid-cols-4 lg:grid-cols-4'
                      : 'grid-cols-2 sm:grid-cols-4 lg:grid-cols-2'
                  }`}
                >
                  {photos.map((photo, idx) => {
                    const count = usageCounts[photo.id] ?? 0;
                    const isDropTarget = dragOverPhotoIdx === idx;
                    return (
                      <div
                        key={photo.id}
                        draggable
                        onDragStart={(e) => {
                          e.dataTransfer.setData('application/x-staging-photo-id', photo.id);
                          e.dataTransfer.setData('application/x-tray-photo-index', String(idx));
                          e.dataTransfer.effectAllowed = 'copyMove';
                        }}
                        onDragOver={(e) => {
                          if (e.dataTransfer.types.includes('application/x-tray-photo-index')) {
                            e.preventDefault();
                            e.dataTransfer.dropEffect = 'move';
                            if (dragOverPhotoIdx !== idx) {
                              setDragOverPhotoIdx(idx);
                            }
                          }
                        }}
                        onDragLeave={() => {
                          setDragOverPhotoIdx((cur) => (cur === idx ? null : cur));
                        }}
                        onDrop={(e) => {
                          const rawIdx = e.dataTransfer.getData('application/x-tray-photo-index');
                          setDragOverPhotoIdx(null);
                          if (!rawIdx) return;
                          e.preventDefault();
                          e.stopPropagation();
                          const fromIdx = Number(rawIdx);
                          if (!Number.isNaN(fromIdx) && fromIdx !== idx) {
                            setSortMode('custom');
                            onReorderPhoto(fromIdx, idx, dragMode);
                          }
                        }}
                        className={`group relative flex cursor-grab flex-col overflow-hidden rounded-md border bg-slate-50 transition-colors active:cursor-grabbing dark:bg-slate-800/70 ${
                          isDropTarget
                            ? 'border-slate-900 ring-2 ring-slate-900/25 dark:border-slate-300 dark:ring-slate-300/25'
                            : 'border-slate-200 hover:border-slate-400 dark:border-slate-700 dark:hover:border-slate-500'
                        }`}
                      >
                        <div
                          onClick={() => setPreviewPhoto({ photo, index: idx })}
                          className="relative aspect-[4/3] w-full cursor-zoom-in overflow-hidden bg-slate-100 dark:bg-slate-950"
                          title="Bấm xem ảnh lớn · Kéo thả để đổi vị trí hoặc kéo vào dòng lỗi"
                        >
                          <img
                            src={photo.dataUrl}
                            alt={photo.name}
                            loading="lazy"
                            decoding="async"
                            className="h-full w-full object-cover"
                            draggable={false}
                          />
                          <span className="font-mono-tabular absolute top-1 left-1 rounded bg-slate-900/75 px-1.5 py-0.5 text-[10px] font-semibold text-white">
                            #{idx + 1}
                          </span>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onRemovePhoto(photo.id);
                            }}
                            className="absolute top-1 right-1 rounded bg-slate-900/75 p-1.5 text-white opacity-100 transition-opacity hover:bg-red-600 sm:p-1 sm:opacity-0 sm:group-hover:opacity-100"
                            title="Xóa khỏi khay"
                            aria-label={`Xóa ${photo.name}`}
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>

                        <div className="flex flex-col gap-1 p-1.5">
                          <p
                            className="truncate text-[11px] font-medium text-slate-700 dark:text-slate-200"
                            title={photo.name}
                          >
                            {photo.name}
                          </p>
                          <div className="flex items-center justify-between gap-1">
                            <div className="flex items-center gap-0.5">
                              <button
                                type="button"
                                disabled={idx === 0}
                                onClick={() => {
                                  setSortMode('custom');
                                  onMovePhoto(idx, -1);
                                }}
                                className="rounded p-1.5 text-slate-500 hover:bg-slate-200 hover:text-slate-700 disabled:opacity-30 sm:p-0.5 dark:text-slate-400 dark:hover:bg-slate-700 dark:hover:text-slate-200"
                                title="Đưa lên trước"
                              >
                                <ArrowUp className="h-3.5 w-3.5 sm:h-3 sm:w-3" />
                              </button>
                              <button
                                type="button"
                                disabled={idx === photos.length - 1}
                                onClick={() => {
                                  setSortMode('custom');
                                  onMovePhoto(idx, 1);
                                }}
                                className="rounded p-1.5 text-slate-500 hover:bg-slate-200 hover:text-slate-700 disabled:opacity-30 sm:p-0.5 dark:text-slate-400 dark:hover:bg-slate-700 dark:hover:text-slate-200"
                                title="Đưa xuống sau"
                              >
                                <ArrowDown className="h-3.5 w-3.5 sm:h-3 sm:w-3" />
                              </button>
                              <span className="font-mono-tabular ml-0.5 text-[10px] text-slate-500 dark:text-slate-400">
                                {count > 0 ? `×${count}` : ''}
                              </span>
                            </div>

                            <button
                              type="button"
                              disabled={!hasSelectedRow}
                              onClick={() => onAttachPhotoToSelected(photo)}
                              className="inline-flex items-center gap-0.5 rounded bg-slate-100 px-2 py-1 text-[11px] font-semibold text-slate-900 hover:bg-slate-200 disabled:cursor-not-allowed disabled:opacity-40 sm:bg-transparent sm:px-0 sm:py-0 sm:hover:bg-transparent sm:hover:underline dark:bg-slate-700/80 dark:text-slate-100 dark:hover:bg-slate-700 sm:dark:bg-transparent"
                              title="Cắt & gắn vào dòng đang chọn"
                            >
                              <Paperclip className="h-2.5 w-2.5" />
                              Gắn
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </>
        )}
      </aside>

      {/* Quick Lightbox for Tray Thumbnail Inspection */}
      {previewPhoto && (
        <div
          className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-slate-950/90 p-3 sm:p-6"
          onClick={() => setPreviewPhoto(null)}
        >
          <div
            className="mb-3 flex w-full max-w-4xl items-center justify-between gap-3 text-xs text-white"
            onClick={(e) => e.stopPropagation()}
          >
            <span className="font-mono-tabular truncate">
              Khay ảnh #{previewPhoto.index + 1} · {previewPhoto.photo.name}
            </span>
            <button
              type="button"
              onClick={() => setPreviewPhoto(null)}
              className="shrink-0 rounded p-1.5 text-slate-300 hover:bg-white/15 hover:text-white"
              aria-label="Đóng xem ảnh"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
          <img
            src={previewPhoto.photo.dataUrl}
            alt={previewPhoto.photo.name}
            onClick={(e) => e.stopPropagation()}
            className="max-h-[82dvh] max-w-[94vw] rounded object-contain shadow-2xl sm:max-w-[90vw]"
          />
        </div>
      )}
    </>
  );
};

export const PhotoStagingTray = React.memo(
  PhotoStagingTrayComponent,
  (prev, next) =>
    prev.photos === next.photos &&
    prev.usageCounts === next.usageCounts &&
    prev.hasSelectedRow === next.hasSelectedRow &&
    prev.uploadProgress === next.uploadProgress,
);

