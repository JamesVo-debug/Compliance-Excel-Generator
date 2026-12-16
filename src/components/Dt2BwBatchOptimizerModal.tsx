import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckSquare,
  Contrast,
  Printer,
  RotateCcw,
  Sparkles,
  Square,
  Sun,
  X,
} from 'lucide-react';
import { InspectionReportDraft } from '../types/report';
import { flattenDraftFindingsForDt2 } from '../utils/dt2FieldExport';
import { applyInkSaverFilterToDataUrl, dataUrlToBlob, loadImageElement } from '../utils/imageHelpers';

export interface BatchOptimizedImageResult {
  dataUrl: string;
  width: number;
  height: number;
  blob: Blob;
}

interface Dt2BwBatchOptimizerModalProps {
  isOpen: boolean;
  draft: InspectionReportDraft;
  onClose: () => void;
  onApplyBatch: (
    updates: Map<string, BatchOptimizedImageResult>,
    options: { disableDuplicateExportFilter: boolean },
  ) => void;
}

interface PhotoBatchItem {
  imageId: string;
  dataUrl: string;
  width: number;
  height: number;
  findingCode: string;
  area: string;
  details: string;
  photoIndex: number;
  photoCount: number;
}

const PRESETS = [
  { id: 'balanced', label: 'Chuẩn in ĐT (120% / 130%)', brightness: 120, contrast: 130 },
  { id: 'dark_floor', label: 'Xưởng thiếu sáng (134% / 142%)', brightness: 134, contrast: 142 },
  { id: 'gentle', label: 'Tăng nhẹ (112% / 118%)', brightness: 112, contrast: 118 },
] as const;

export const Dt2BwBatchOptimizerModal: React.FC<Dt2BwBatchOptimizerModalProps> = ({
  isOpen,
  draft,
  onClose,
  onApplyBatch,
}) => {
  const [brightness, setBrightness] = useState(120);
  const [contrast, setContrast] = useState(130);
  const [simulateBw, setSimulateBw] = useState(true);
  const [disableDuplicateExportFilter, setDisableDuplicateExportFilter] = useState(true);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [isProcessing, setIsProcessing] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const photoItems = useMemo<PhotoBatchItem[]>(() => {
    const flattened = flattenDraftFindingsForDt2(draft, 6);
    const list: PhotoBatchItem[] = [];
    for (const item of flattened) {
      const imgs = item.row.images;
      imgs.forEach((img, idx) => {
        list.push({
          imageId: img.id,
          dataUrl: img.dataUrl,
          width: img.width,
          height: img.height,
          findingCode: item.code,
          area: item.row.area.trim() || '(Chưa phân khu vực)',
          details: item.row.details.trim() || '(Chưa có nội dung)',
          photoIndex: idx + 1,
          photoCount: imgs.length,
        });
      });
    }
    return list;
  }, [draft]);

  useEffect(() => {
    if (!isOpen) return;
    setSelectedIds(new Set(photoItems.map((p) => p.imageId)));
    setErrorMsg(null);
    setProgress(null);
  }, [isOpen, photoItems]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isProcessing) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, isProcessing, onClose]);

  if (!isOpen) return null;

  const selectedCount = photoItems.filter((p) => selectedIds.has(p.imageId)).length;
  const allSelected = photoItems.length > 0 && selectedCount === photoItems.length;

  const toggleSelectAll = () => {
    if (allSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(photoItems.map((p) => p.imageId)));
    }
  };

  const toggleItem = (imageId: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(imageId)) {
        next.delete(imageId);
      } else {
        next.add(imageId);
      }
      return next;
    });
  };

  const handleApply = async () => {
    const targets = photoItems.filter((p) => selectedIds.has(p.imageId));
    if (targets.length === 0 || isProcessing) return;

    setIsProcessing(true);
    setErrorMsg(null);
    setProgress({ done: 0, total: targets.length });

    try {
      const updates = new Map<string, BatchOptimizedImageResult>();
      for (let i = 0; i < targets.length; i += 1) {
        const target = targets[i];
        const processed = await applyInkSaverFilterToDataUrl(
          target.dataUrl,
          brightness,
          contrast,
        );
        let width = target.width;
        let height = target.height;
        try {
          const el = await loadImageElement(processed.dataUrl);
          width = el.naturalWidth || width;
          height = el.naturalHeight || height;
        } catch {
          // keep original dimensions if load check fails
        }
        const blob = dataUrlToBlob(processed.dataUrl);
        updates.set(target.imageId, {
          dataUrl: processed.dataUrl,
          width,
          height,
          blob,
        });
        setProgress({ done: i + 1, total: targets.length });
        if (i % 3 === 2) {
          await new Promise((r) => setTimeout(r, 0));
        }
      }

      onApplyBatch(updates, { disableDuplicateExportFilter });
      onClose();
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Không thể xử lý hàng loạt ảnh. Vui lòng thử lại.',
      );
    } finally {
      setIsProcessing(false);
    }
  };

  const previewFilterCss = `${simulateBw ? 'grayscale(100%) ' : ''}brightness(${brightness / 100}) contrast(${contrast / 100})`;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-2 backdrop-blur-xs sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Tối ưu ảnh hiện trường cho in đen–trắng"
      onClick={() => {
        if (!isProcessing) onClose();
      }}
    >
      <div
        className="flex max-h-[92dvh] w-full max-w-5xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex shrink-0 items-start justify-between gap-3 border-b border-slate-200 px-4 py-3 sm:px-5 dark:border-slate-800">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Printer className="h-4 w-4 shrink-0 text-slate-700 dark:text-slate-300" />
              <h2 className="truncate text-sm font-bold text-slate-900 sm:text-base dark:text-slate-100">
                Tối ưu ảnh hàng loạt cho in Đen–Trắng (ĐT2)
              </h2>
            </div>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Mở sáng vùng tối và tăng độ nét đường viền để máy in laser đen–trắng không bị bệt mực · Có thể Hoàn tác (Undo) sau khi áp dụng
            </p>
          </div>
          <button
            type="button"
            disabled={isProcessing}
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-40 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
            aria-label="Đóng"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Sliders & Presets Toolbar */}
        <div className="shrink-0 space-y-3 border-b border-slate-200 bg-slate-50 px-4 py-3 sm:px-5 dark:border-slate-800 dark:bg-slate-950/60">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {PRESETS.map((preset) => {
                const active =
                  brightness === preset.brightness && contrast === preset.contrast;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    disabled={isProcessing}
                    onClick={() => {
                      setBrightness(preset.brightness);
                      setContrast(preset.contrast);
                    }}
                    className={`rounded-md border px-2.5 py-1 text-xs font-semibold whitespace-nowrap transition-colors ${
                      active
                        ? 'border-slate-900 bg-slate-900 text-white dark:border-slate-100 dark:bg-slate-100 dark:text-slate-900'
                        : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800'
                    }`}
                  >
                    {preset.label}
                  </button>
                );
              })}
              <button
                type="button"
                disabled={isProcessing}
                onClick={() => {
                  setBrightness(100);
                  setContrast(100);
                }}
                className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium whitespace-nowrap text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Gốc (100%)
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-200">
                <input
                  type="checkbox"
                  checked={simulateBw}
                  onChange={(e) => setSimulateBw(e.target.checked)}
                  className="rounded accent-slate-900 dark:accent-slate-200"
                />
                <span>Mô phỏng mực Đen–Trắng</span>
              </label>

              {photoItems.length > 0 && (
                <button
                  type="button"
                  disabled={isProcessing}
                  onClick={toggleSelectAll}
                  className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold whitespace-nowrap text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  {allSelected ? (
                    <CheckSquare className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                  ) : (
                    <Square className="h-3.5 w-3.5" />
                  )}
                  <span className="font-mono-tabular">
                    {allSelected ? 'Bỏ chọn tất cả' : 'Chọn tất cả'} ({selectedCount}/{photoItems.length})
                  </span>
                </button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="flex items-center gap-3 rounded-lg border border-slate-200 bg-white px-3 py-2 dark:border-slate-800 dark:bg-slate-900">
              <Sun className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-700 dark:text-slate-200">
                    Độ sáng (Mở vùng tối)
                  </span>
                  <span className="font-mono-tabular font-bold text-slate-900 dark:text-slate-100">
                    {brightness}%
                  </span>
                </div>
                <input
                  type="range"
                  min={80}
                  max={160}
                  step={2}
                  disabled={isProcessing}
                  value={brightness}
                  onChange={(e) => setBrightness(Number(e.target.value))}
                  className="mt-1 w-full accent-slate-900 dark:accent-slate-200"
                />
              </div>
            </div>

            <div className="flex items-center gap-3 rounded-lg border border-slate-200 bg-white px-3 py-2 dark:border-slate-800 dark:bg-slate-900">
              <Contrast className="h-4 w-4 shrink-0 text-sky-600 dark:text-sky-400" />
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-700 dark:text-slate-200">
                    Tương phản (Rõ viền lỗi)
                  </span>
                  <span className="font-mono-tabular font-bold text-slate-900 dark:text-slate-100">
                    {contrast}%
                  </span>
                </div>
                <input
                  type="range"
                  min={80}
                  max={160}
                  step={2}
                  disabled={isProcessing}
                  value={contrast}
                  onChange={(e) => setContrast(Number(e.target.value))}
                  className="mt-1 w-full accent-slate-900 dark:accent-slate-200"
                />
              </div>
            </div>
          </div>
        </div>

        {/* Comparison Grid */}
        <div className="flex-1 overflow-y-auto bg-slate-100/70 p-3 sm:p-4 dark:bg-slate-950/40">
          {photoItems.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-slate-300 bg-white py-14 text-center dark:border-slate-700 dark:bg-slate-900">
              <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
                Chưa có ảnh hiện trường nào được gắn vào các dòng lỗi.
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Hãy gắn ảnh vào dòng lỗi trước khi chạy Tối ưu ảnh hàng loạt cho in Đen–Trắng.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {photoItems.map((item) => {
                const isSelected = selectedIds.has(item.imageId);
                return (
                  <div
                    key={item.imageId}
                    className={`overflow-hidden rounded-lg border bg-white transition-colors dark:bg-slate-900 ${
                      isSelected
                        ? 'border-slate-400 dark:border-slate-600'
                        : 'border-slate-200 opacity-60 dark:border-slate-800'
                    }`}
                  >
                    <label className="flex cursor-pointer items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-3 py-2 dark:border-slate-800 dark:bg-slate-800/50">
                      <div className="flex min-w-0 items-center gap-2">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          disabled={isProcessing}
                          onChange={() => toggleItem(item.imageId)}
                          className="rounded accent-slate-900 dark:accent-slate-200"
                        />
                        <div className="min-w-0 truncate text-xs">
                          <span className="font-mono-tabular font-bold text-slate-900 dark:text-slate-100">
                            Mã {item.findingCode}
                          </span>
                          <span className="mx-1 text-slate-400">·</span>
                          <span className="font-semibold text-slate-700 dark:text-slate-200">
                            {item.area}
                          </span>
                          <span className="mx-1 text-slate-400">·</span>
                          <span className="font-mono-tabular text-slate-500 dark:text-slate-400">
                            Ảnh {item.photoIndex}/{item.photoCount}
                          </span>
                        </div>
                      </div>
                    </label>

                    <div className="p-2.5">
                      <p className="mb-2 truncate text-[11px] text-slate-600 dark:text-slate-300">
                        {item.details}
                      </p>
                      <div className="grid grid-cols-2 gap-2">
                        <div className="space-y-1">
                          <div className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                            Ảnh hiện tại
                          </div>
                          <div className="flex h-36 items-center justify-center overflow-hidden rounded border border-slate-200 bg-white dark:border-slate-800">
                            <img
                              src={item.dataUrl}
                              alt={`Ảnh gốc ${item.findingCode}`}
                              className="max-h-full max-w-full object-contain"
                            />
                          </div>
                        </div>

                        <div className="space-y-1">
                          <div className="text-[10px] font-semibold text-slate-700 dark:text-slate-200">
                            {simulateBw ? 'Bản in Đen–Trắng' : 'Sau tối ưu'} ({brightness}% / {contrast}%)
                          </div>
                          <div className="flex h-36 items-center justify-center overflow-hidden rounded border border-slate-300 bg-white dark:border-slate-700">
                            <img
                              src={item.dataUrl}
                              alt={`Xem trước in ĐT ${item.findingCode}`}
                              style={{ filter: previewFilterCss }}
                              className="max-h-full max-w-full object-contain"
                            />
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-white px-4 py-3 sm:px-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="min-w-0 flex-1 space-y-1">
            {errorMsg ? (
              <p className="text-xs font-medium text-red-600 dark:text-red-400">{errorMsg}</p>
            ) : progress && isProcessing ? (
              <p className="font-mono-tabular text-xs font-semibold text-slate-700 dark:text-slate-200">
                Đang xử lý ảnh {progress.done}/{progress.total}...
              </p>
            ) : (
              <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={disableDuplicateExportFilter}
                  disabled={isProcessing}
                  onChange={(e) => setDisableDuplicateExportFilter(e.target.checked)}
                  className="rounded accent-slate-900 dark:accent-slate-200"
                />
                <span>
                  Tắt bộ lọc tăng sáng tự động khi xuất Excel (tránh làm ảnh bị cháy sáng 2 lần)
                </span>
              </label>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={isProcessing}
              onClick={onClose}
              className="rounded-md border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold whitespace-nowrap text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              Đóng
            </button>
            <button
              type="button"
              disabled={isProcessing || selectedCount === 0}
              onClick={() => void handleApply()}
              className="inline-flex items-center gap-1.5 rounded-md bg-slate-900 px-4 py-2 text-xs font-semibold whitespace-nowrap text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white"
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>
                {isProcessing
                  ? 'Đang tối ưu...'
                  : `Áp dụng cho ${selectedCount} ảnh`}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
