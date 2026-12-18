import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  BookOpen,
  Check,
  ChevronDown,
  ChevronRight,
  ClipboardCheck,
  FileText,
  HelpCircle,
  ImagePlus,
  Layers,
  MapPin,
  RotateCcw,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  getFactoryZoneNames,
  isTightenedFactoryZones,
} from '../data/factoryZones';
import { ComplianceDictionary } from '../types/dictionary';
import { ReportSection, StagingPhoto } from '../types/report';
import {
  formatImageBatchFeedback,
  ImageBatchReport,
  PhotoSortMode,
  processImageBatch,
  sortStagingPhotos,
} from '../utils/imageHelpers';
import {
  buildGroupedFindingPreviews,
  computeEntryPhotoSlotMap,
  materializeChecklistItemsFromEntries,
  materializeFindingsFromEntries,
  normalizeAreaName,
  ParsedNotepadEntry,
  parseNotepadText,
} from '../utils/notepadParser';

interface BulkNotepadImportModalProps {
  isOpen: boolean;
  factoryId?: string;
  stagingPhotos: StagingPhoto[];
  sections: ReportSection[];
  dictionary: ComplianceDictionary;
  onOpenDictionary: () => void;
  onAddStagingPhotos: (photos: StagingPhoto[]) => void;
  onSyncStagingPhotosOrder?: (photos: StagingPhoto[]) => void;
  onImportRows: (
    targetSectionId: string,
    rows: Awaited<ReturnType<typeof materializeFindingsFromEntries>>,
    replaceExisting: boolean,
    checklistItems?: ReturnType<typeof materializeChecklistItemsFromEntries>,
  ) => void;
  onClose: () => void;
}

export const BulkNotepadImportModal: React.FC<BulkNotepadImportModalProps> = ({
  isOpen,
  factoryId,
  stagingPhotos,
  sections,
  dictionary,
  onOpenDictionary,
  onAddStagingPhotos,
  onSyncStagingPhotosOrder,
  onImportRows,
  onClose,
}) => {
  const [rawText, setRawText] = useState('');
  const [stripLeadingNumbers, setStripLeadingNumbers] = useState(true);
  const [rewriteToFormal, setRewriteToFormal] = useState(true);
  const [mergeDuplicates, setMergeDuplicates] = useState(true);
  const [checklistConsumesPhoto, setChecklistConsumesPhoto] = useState(true);
  const [includeChecklistInFindings, setIncludeChecklistInFindings] = useState(true);
  const [replaceExisting, setReplaceExisting] = useState(false);
  const [targetSectionId, setTargetSectionId] = useState<string>(sections[0]?.id ?? '');
  const [entries, setEntries] = useState<ParsedNotepadEntry[]>([]);
  const [localPhotos, setLocalPhotos] = useState<(StagingPhoto | null)[]>([]);
  const [sortMode, setSortMode] = useState<PhotoSortMode>('name-asc');
  const [uploadProgress, setUploadProgress] = useState<{ done: number; total: number } | null>(
    null,
  );
  const [photoUploadNotice, setPhotoUploadNotice] = useState<{
    message: string;
    hasIssues: boolean;
  } | null>(null);
  const [showSkippedDrawer, setShowSkippedDrawer] = useState(false);
  const [isApplying, setIsApplying] = useState(false);
  const [dragReorderMode, setDragReorderMode] = useState<'insert' | 'swap'>('insert');
  const [dragOverPhotoIdx, setDragOverPhotoIdx] = useState<number | null>(null);
  const [photoUndoStack, setPhotoUndoStack] = useState<(StagingPhoto | null)[][]>([]);
  const [previewPhoto, setPreviewPhoto] = useState<{ photo: StagingPhoto; rowNum: number } | null>(
    null,
  );

  const txtInputRef = useRef<HTMLInputElement | null>(null);
  const photoInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setLocalPhotos(stagingPhotos);
    setPhotoUndoStack([]);
    setSortMode('custom');
    setPhotoUploadNotice(null);
    if (sections[0]?.id) {
      setTargetSectionId((prev) =>
        sections.some((s) => s.id === prev) ? prev : sections[0].id,
      );
    }
    // Only when the window opens: adding a photo must not undo the order arranged so far
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  const useTightenedDt1 = isTightenedFactoryZones(factoryId);
  const areaOptionNames = useMemo(
    () => (useTightenedDt1 ? getFactoryZoneNames(factoryId) : dictionary.areas),
    [useTightenedDt1, factoryId, dictionary.areas],
  );

  useEffect(() => {
    setEntries(
      parseNotepadText(rawText, {
        stripLeadingNumbers,
        rewriteToFormal,
        dictionary,
        factoryId,
      }),
    );
  }, [rawText, stripLeadingNumbers, rewriteToFormal, dictionary, factoryId]);

  const photoSlotMap = useMemo(
    () => computeEntryPhotoSlotMap(entries, checklistConsumesPhoto),
    [entries, checklistConsumesPhoto],
  );

  const areaHeaderCount = useMemo(
    () => entries.filter((e) => e.isAreaHeader).length,
    [entries],
  );
  const activeEntries = useMemo(() => entries.filter((e) => !e.skip), [entries]);
  const visibleTableEntries = useMemo(
    () => entries.filter((e) => !e.skip || e.isAreaHeader),
    [entries],
  );
  const findingEntriesCount = useMemo(
    () =>
      activeEntries.filter(
        (e) => includeChecklistInFindings || e.targetType !== 'checklist',
      ).length,
    [activeEntries, includeChecklistInFindings],
  );
  const checklistEntriesCount = useMemo(
    () => activeEntries.filter((e) => e.targetType === 'checklist').length,
    [activeEntries],
  );
  const skippedEntries = useMemo(
    () => entries.filter((e) => e.skip && !e.isAreaHeader),
    [entries],
  );

  const groupedPreviews = useMemo(
    () =>
      buildGroupedFindingPreviews(
        entries,
        mergeDuplicates,
        checklistConsumesPhoto,
        true,
        includeChecklistInFindings,
      ),
    [entries, mergeDuplicates, checklistConsumesPhoto, includeChecklistInFindings],
  );

  const consolidatedCount = findingEntriesCount - groupedPreviews.length;

  const photoConsumingCount = useMemo(() => {
    let count = 0;
    photoSlotMap.forEach((slot) => {
      if (slot !== null) count += 1;
    });
    return count;
  }, [photoSlotMap]);

  const nonNullPhotosCount = useMemo(
    () => localPhotos.filter((p): p is StagingPhoto => Boolean(p)).length,
    [localPhotos],
  );

  const commitLocalPhotos = (
    updater: (prev: (StagingPhoto | null)[]) => (StagingPhoto | null)[],
  ) => {
    setLocalPhotos((prev) => {
      const next = updater(prev);
      if (next === prev) return prev;
      setPhotoUndoStack((stack) => [...stack.slice(-19), prev]);
      return next;
    });
  };

  const handleUndoPhotoChange = () => {
    setSortMode('custom');
    setPhotoUndoStack((stack) => {
      if (stack.length === 0) return stack;
      const previous = stack[stack.length - 1];
      setLocalPhotos(previous);
      return stack.slice(0, -1);
    });
  };

  const handleSortPhotos = (mode: PhotoSortMode) => {
    setSortMode(mode);
    commitLocalPhotos((prev) =>
      sortStagingPhotos(
        prev.filter((p): p is StagingPhoto => Boolean(p)),
        mode,
      ),
    );
  };

  const handleMoveLocalPhoto = (idx: number, dir: -1 | 1) => {
    setSortMode('custom');
    commitLocalPhotos((prev) => {
      const next = [...prev];
      const target = idx + dir;
      if (target < 0 || target >= next.length) return prev;
      const [moved] = next.splice(idx, 1);
      next.splice(target, 0, moved);
      return next;
    });
  };

  const handleInsertBlankPhotoSlot = (atIdx: number) => {
    setSortMode('custom');
    commitLocalPhotos((prev) => {
      const next = [...prev];
      while (next.length < atIdx) next.push(null);
      next.splice(atIdx, 0, null);
      return next;
    });
  };

  const handlePullPhotosUpFrom = (atIdx: number) => {
    if (atIdx <= 0) return;
    setSortMode('custom');
    commitLocalPhotos((prev) => {
      if (atIdx - 1 >= prev.length) return prev;
      const next = [...prev];
      next.splice(atIdx - 1, 1);
      return next;
    });
  };

  const handleRemovePhotoSlotAt = (atIdx: number) => {
    setSortMode('custom');
    commitLocalPhotos((prev) => {
      if (atIdx < 0 || atIdx >= prev.length) return prev;
      const next = [...prev];
      next.splice(atIdx, 1);
      return next;
    });
  };

  const handleReorderLocalPhoto = (fromIdx: number, toIdx: number, mode: 'insert' | 'swap') => {
    if (fromIdx === toIdx) return;
    setSortMode('custom');
    commitLocalPhotos((prev) => {
      if (
        fromIdx < 0 ||
        fromIdx >= prev.length ||
        toIdx < 0 ||
        toIdx >= prev.length
      ) {
        return prev;
      }
      const next = [...prev];
      if (mode === 'swap') {
        const temp = next[fromIdx];
        next[fromIdx] = next[toIdx];
        next[toIdx] = temp;
      } else {
        const [moved] = next.splice(fromIdx, 1);
        next.splice(toIdx, 0, moved);
      }
      return next;
    });
  };

  const handleUploadTxt = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';
    const content = await file.text();
    setRawText(content);
  };

  const handleUploadPhotos = async (files: FileList | File[]) => {
    setPhotoUploadNotice(null);
    setUploadProgress({ done: 0, total: files.length });
    let batchReport: ImageBatchReport | null = null;
    const processed = await processImageBatch(
      files,
      (done, total) => {
        setUploadProgress({ done, total });
      },
      (report) => {
        batchReport = report;
      },
    );
    setUploadProgress(null);
    const feedback = batchReport
      ? formatImageBatchFeedback(batchReport, 'danh sách ghép ảnh')
      : null;
    if (feedback && (feedback.hasIssues || processed.length === 0)) {
      setPhotoUploadNotice(feedback);
    }
    if (processed.length > 0) {
      onAddStagingPhotos(processed);
      setLocalPhotos((prev) => {
        if (sortMode === 'custom') return [...prev, ...processed];
        const cleanPrev = prev.filter((p): p is StagingPhoto => Boolean(p));
        return sortStagingPhotos([...cleanPrev, ...processed], sortMode);
      });
    }
  };

  const handleUpdateEntry = (entryIndex: number, patch: Partial<ParsedNotepadEntry>) => {
    setEntries((prev) =>
      prev.map((e) => (e.index === entryIndex ? { ...e, ...patch } : e)),
    );
  };

  const handleRestoreSkippedEntry = (entry: ParsedNotepadEntry) => {
    const restoredDetails =
      entry.rawDetails && !/^bỏ$/i.test(entry.rawDetails.trim())
        ? entry.rawDetails
        : 'Bổ sung mô tả lỗi hiện trường';
    handleUpdateEntry(entry.index, {
      skip: false,
      details: restoredDetails,
      category: entry.category || dictionary.categories[0] || 'An toàn',
    });
  };

  const handleConfirmImport = async () => {
    if (groupedPreviews.length === 0 && checklistEntriesCount === 0) return;
    setIsApplying(true);
    try {
      const rows = await materializeFindingsFromEntries(
        entries,
        localPhotos,
        mergeDuplicates,
        checklistConsumesPhoto,
        true,
        includeChecklistInFindings,
      );
      const linkedRowsByEntryIndex = new Map<number, (typeof rows)[number]>();
      if (includeChecklistInFindings) {
        groupedPreviews.forEach((grp, idx) => {
          const row = rows[idx];
          if (!row) return;
          for (const entryIdx of grp.entryIndices ?? []) {
            linkedRowsByEntryIndex.set(entryIdx, row);
          }
        });
      }
      const checklistItems = materializeChecklistItemsFromEntries(
        entries,
        linkedRowsByEntryIndex,
      );
      if (onSyncStagingPhotosOrder) {
        onSyncStagingPhotosOrder(
          localPhotos.filter((p): p is StagingPhoto => Boolean(p)),
        );
      }
      onImportRows(
        targetSectionId || sections[0]?.id || '',
        rows,
        replaceExisting,
        checklistItems,
      );
      onClose();
    } finally {
      setIsApplying(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-2 backdrop-blur-[2px] sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Nhập ghi chú và ảnh"
    >
      <div className="flex max-h-[94dvh] w-full max-w-7xl flex-col overflow-hidden rounded-lg border border-slate-200 bg-white shadow-xl dark:border-slate-800 dark:bg-slate-900">
        {/* Modal Header */}
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2.5 border-b border-slate-200 px-3.5 py-2.5 sm:gap-3 sm:px-5 sm:py-3.5 dark:border-slate-800">
          <div className="min-w-0 flex-1">
            <h2 className="text-sm font-semibold text-slate-900 sm:text-base dark:text-slate-100">
              Nhập ghi chú và ảnh
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Mỗi lỗi một dòng. Ảnh được ghép theo thứ tự.
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={onOpenDictionary}
              className="inline-flex items-center gap-1.5 rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              <BookOpen className="h-3.5 w-3.5" />
              Từ ngữ thường dùng
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
              aria-label="Đóng"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Scrollable Middle Workspace */}
        <div className="flex-1 overflow-y-auto">
          {/* Inputs Row */}
          <div className="grid grid-cols-1 gap-3 border-b border-slate-200 bg-slate-50 p-3 sm:gap-4 sm:p-4 lg:grid-cols-12 dark:border-slate-800 dark:bg-slate-950/60">
            {/* Notepad Input */}
            <div className="flex flex-col lg:col-span-7">
              <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200">
                  <FileText className="h-3.5 w-3.5 text-slate-600 dark:text-slate-400" />
                  Ghi chú, mỗi dòng một ảnh
                </label>
              <div className="flex items-center gap-2">
                <input
                  ref={txtInputRef}
                  type="file"
                  accept=".txt,text/plain"
                  className="hidden"
                  onChange={(e) => void handleUploadTxt(e)}
                />
                <button
                  type="button"
                  onClick={() => txtInputRef.current?.click()}
                  className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                >
                  <Upload className="h-3 w-3" />
                  Mở tệp ghi chú
                </button>
              </div>
            </div>
            <textarea
              rows={5}
              value={rawText}
              onChange={(e) => setRawText(e.target.value)}
              placeholder={`Dán ghi chú vào đây, ví dụ:\n1. Cảnh báo cần dịch bảng TV\n(tổ cắt) vệ sinh bình PCCC\nlấn lối exit (tổ cắt)\nbỏ\nnhà vệ sinh (nữ) trần nhà bị thấm nước`}
              className="font-mono-tabular w-full rounded-md border border-slate-300 bg-white p-2.5 text-sm leading-relaxed text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none sm:text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-slate-400"
            />
          </div>

          {/* Photo Batch & Smart Rules Controls */}
          <div className="flex flex-col justify-between rounded-md border border-slate-200 bg-white p-3 lg:col-span-5 dark:border-slate-800 dark:bg-slate-900">
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200">
                  <ImagePlus className="h-3.5 w-3.5 text-slate-600 dark:text-slate-400" />
                  Ảnh khớp theo thứ tự ({nonNullPhotosCount} ảnh)
                </span>
                <select
                  value={sortMode}
                  onChange={(e) => handleSortPhotos(e.target.value as PhotoSortMode)}
                  className="rounded border border-slate-300 bg-white px-2 py-1 text-xs text-slate-700 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
                >
                  <option value="custom">Theo thứ tự Khay ảnh</option>
                  <option value="name-asc">Tên tệp (A → Z)</option>
                  <option value="name-desc">Tên tệp (Z → A)</option>
                  <option value="time-asc">Chụp cũ → mới</option>
                  <option value="time-desc">Chụp mới → cũ</option>
                </select>
              </div>

              <input
                ref={photoInputRef}
                type="file"
                multiple
                accept="image/*,.webp,.heic,.heif"
                className="hidden"
                onChange={(e) => {
                  if (e.target.files && e.target.files.length > 0) {
                    void handleUploadPhotos(e.target.files);
                    e.target.value = '';
                  }
                }}
              />

              <button
                type="button"
                onClick={() => photoInputRef.current?.click()}
                className="flex w-full items-center justify-center gap-2 rounded-md border border-dashed border-slate-300 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-700 hover:border-slate-400 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-200 dark:hover:border-slate-500 dark:hover:bg-slate-800"
              >
                <Upload className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />
                {uploadProgress
                  ? `Đang xử lý ${uploadProgress.done}/${uploadProgress.total} ảnh...`
                  : 'Thêm ảnh'}
              </button>

              {photoUploadNotice && (
                <p
                  className={`mt-1.5 rounded border px-2.5 py-1.5 text-xs ${
                    photoUploadNotice.hasIssues
                      ? 'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-700/70 dark:bg-amber-950/50 dark:text-amber-200'
                      : 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800/70 dark:bg-emerald-950/40 dark:text-emerald-200'
                  }`}
                >
                  {photoUploadNotice.message}
                </p>
              )}
            </div>

            {/* Smart Parsing Options */}
            <div className="mt-2.5 space-y-1.5 border-t border-slate-100 pt-2 text-xs text-slate-700 dark:border-slate-800 dark:text-slate-300">
              <label className="flex cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  checked={rewriteToFormal}
                  onChange={(e) => setRewriteToFormal(e.target.checked)}
                  className="rounded accent-slate-900 dark:accent-slate-100"
                />
                <span>Viết lại thành câu đầy đủ</span>
              </label>
              <label className="flex cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  checked={mergeDuplicates}
                  onChange={(e) => setMergeDuplicates(e.target.checked)}
                  className="rounded accent-slate-900 dark:accent-slate-100"
                />
                <span>
                  Gộp các dòng giống nhau liên tiếp (tối đa 3 ảnh/dòng)
                </span>
              </label>
              <label className="flex cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  checked={stripLeadingNumbers}
                  onChange={(e) => setStripLeadingNumbers(e.target.checked)}
                  className="rounded accent-slate-900 dark:accent-slate-100"
                />
                <span>Tự bỏ số thứ tự đầu dòng (1., 2., ...)</span>
              </label>
              <label className="flex cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  checked={includeChecklistInFindings}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setIncludeChecklistInFindings(checked);
                    setChecklistConsumesPhoto(checked);
                  }}
                  className="rounded accent-slate-900 dark:accent-slate-100"
                />
                <span>Dòng có dấu @ vào cả Bảng lỗi (gắn ảnh) &amp; Danh mục kiểm tra</span>
              </label>
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <div className="flex items-center gap-1.5">
                  <span className="text-slate-500 dark:text-slate-400">Vào mục:</span>
                  <select
                    value={targetSectionId}
                    onChange={(e) => setTargetSectionId(e.target.value)}
                    className="rounded border border-slate-300 bg-white px-2 py-1 text-xs font-semibold text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  >
                    {sections.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.title || 'LỖI MỚI'}
                      </option>
                    ))}
                  </select>
                </div>
                <label className="flex cursor-pointer items-center gap-1.5 text-slate-600 dark:text-slate-300">
                  <input
                    type="checkbox"
                    checked={replaceExisting}
                    onChange={(e) => setReplaceExisting(e.target.checked)}
                    className="rounded accent-slate-900 dark:accent-slate-100"
                  />
                  <span>Thay thế dòng cũ</span>
                </label>
              </div>
            </div>
          </div>
        </div>

        {/* Status Bar + Quick 1-click Group Toggle */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-white px-3 py-2 text-xs sm:px-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="font-mono-tabular flex flex-wrap items-center gap-2 text-slate-600 dark:text-slate-300">
            <span>
              Lỗi báo cáo: <strong className="text-emerald-700 dark:text-emerald-400">{findingEntriesCount}</strong>
            </span>
            {checklistEntriesCount > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-400">
                  <ClipboardCheck className="h-3.5 w-3.5" />
                  Danh mục kiểm tra: <strong>{checklistEntriesCount}</strong>
                </span>
              </>
            )}
            {areaHeaderCount > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="inline-flex items-center gap-1 text-slate-500 dark:text-slate-400">
                  <MapPin className="h-3.5 w-3.5" />
                  Nhóm (Khu vực): <strong>{areaHeaderCount}</strong>
                </span>
              </>
            )}
            <span aria-hidden="true">·</span>
            <span>
              Đã bỏ (&quot;bỏ&quot;): <strong className="text-slate-600 dark:text-slate-300">{skippedEntries.length}</strong>
            </span>
            <span aria-hidden="true">·</span>
            <span className="inline-flex items-center gap-1">
              <Layers className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />
              Sẽ tạo: <strong className="text-slate-900 dark:text-slate-100">{groupedPreviews.length}</strong> lỗi
              {consolidatedCount > 0 && (
                <span className="text-emerald-700 dark:text-emerald-400">
                  (đã gộp {consolidatedCount} ảnh trùng)
                </span>
              )}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {localPhotos.length > 0 && (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => handleRemovePhotoSlotAt(0)}
                  className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-0.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                  title="Bỏ ô ảnh #1 và kéo toàn bộ ảnh từ #2 trở xuống lên 1 dòng"
                >
                  <ArrowUp className="h-3 w-3" />
                  Kéo tất cả lên 1
                </button>
                {photoUndoStack.length > 0 && (
                  <button
                    type="button"
                    onClick={handleUndoPhotoChange}
                    className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-0.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                    title="Hoàn tác thao tác sắp xếp ảnh vừa rồi"
                  >
                    <RotateCcw className="h-3 w-3" />
                    Hoàn tác
                  </button>
                )}
              </div>
            )}
            <div className="flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300">
              <span>Kéo thả ảnh:</span>
              <div className="inline-flex rounded border border-slate-200 bg-slate-100 p-0.5 dark:border-slate-700 dark:bg-slate-800">
                <button
                  type="button"
                  onClick={() => setDragReorderMode('insert')}
                  className={`rounded px-2 py-0.5 text-xs font-medium transition-colors ${
                    dragReorderMode === 'insert'
                      ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-slate-100'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                  }`}
                >
                  Chèn &amp; đẩy thứ tự
                </button>
                <button
                  type="button"
                  onClick={() => setDragReorderMode('swap')}
                  className={`rounded px-2 py-0.5 text-xs font-medium transition-colors ${
                    dragReorderMode === 'swap'
                      ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-slate-100'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                  }`}
                >
                  Hoán đổi 2 ảnh
                </button>
              </div>
            </div>
            {skippedEntries.length > 0 && (
              <button
                type="button"
                onClick={() => setShowSkippedDrawer((v) => !v)}
                className="inline-flex items-center gap-1 text-xs font-medium text-slate-700 hover:text-slate-900 dark:text-slate-300 dark:hover:text-slate-100"
              >
                {showSkippedDrawer ? (
                  <ChevronDown className="h-3.5 w-3.5" />
                ) : (
                  <ChevronRight className="h-3.5 w-3.5" />
                )}
                Xem ảnh đã bỏ qua ({skippedEntries.length})
              </button>
            )}
            {photoConsumingCount > 0 && photoConsumingCount !== nonNullPhotosCount && (
              <span className="text-xs font-medium text-amber-700 dark:text-amber-400">
                Dòng ghép ảnh ({photoConsumingCount}) ≠ Số ảnh ({nonNullPhotosCount}) — dùng &quot;+ Chèn trống&quot; hoặc &quot;↑ Kéo lên&quot; để căn thẳng hàng
              </span>
            )}
          </div>
        </div>

        {/* Skipped Photos Drawer */}
        {showSkippedDrawer && skippedEntries.length > 0 && (
          <div className="border-b border-slate-200 bg-slate-100/80 px-5 py-3 dark:border-slate-800 dark:bg-slate-950/70">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                Danh sách ảnh đã loại bỏ (từ khóa &quot;bỏ&quot;) — bấm Khôi phục nếu muốn đưa lại vào báo cáo
              </span>
              <button
                type="button"
                onClick={() => setShowSkippedDrawer(false)}
                className="text-xs text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
              >
                Thu gọn
              </button>
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
              {skippedEntries.map((entry) => {
                const photoIdx = photoSlotMap.get(entry.index) ?? null;
                const photo = photoIdx !== null ? localPhotos[photoIdx] : null;
                return (
                  <div
                    key={entry.index}
                    className="flex items-center justify-between gap-2 rounded border border-slate-200 bg-white p-2 dark:border-slate-700 dark:bg-slate-900"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      {photo ? (
                        <img
                          src={photo.dataUrl}
                          alt={photo.name}
                          className="h-14 w-16 shrink-0 rounded border border-slate-200 object-cover opacity-70 dark:border-slate-700"
                        />
                      ) : (
                        <div className="flex h-14 w-16 shrink-0 items-center justify-center rounded border border-dashed border-slate-200 text-xs text-slate-400 dark:border-slate-700 dark:text-slate-500">
                          #{entry.index + 1}
                        </div>
                      )}
                      <div className="min-w-0">
                        <p className="font-mono-tabular truncate text-xs font-medium text-slate-700 dark:text-slate-200">
                          #{entry.index + 1} · {photo ? photo.name : 'Không ảnh'}
                        </p>
                        <p className="truncate text-xs text-slate-400 dark:text-slate-500">
                          {entry.rawLine || 'Trống'}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleRestoreSkippedEntry(entry)}
                      className="inline-flex shrink-0 items-center gap-1 rounded border border-slate-300 bg-white px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-900 hover:text-white dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-100 dark:hover:text-slate-900"
                    >
                      <RotateCcw className="h-3 w-3" />
                      Khôi phục
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Live 1-to-1 Pairing Table (Active Items) */}
        <div className="p-3 sm:p-4">
          {entries.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-slate-300 px-3 py-10 text-center sm:py-12 dark:border-slate-700">
              <p className="text-sm font-medium text-slate-600 dark:text-slate-300">
                Dán ghi chú ở trên để xem trước.
              </p>
            </div>
          ) : activeEntries.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-slate-300 px-3 py-10 text-center sm:py-12 dark:border-slate-700">
              <p className="text-sm font-medium text-slate-600 dark:text-slate-300">
                Tất cả các dòng đang được bỏ qua. Bấm &quot;Xem ảnh đã bỏ qua&quot; để lấy lại.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto rounded-md border border-slate-200 dark:border-slate-800">
              <table className="w-full min-w-[680px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-100 text-slate-700 dark:border-slate-800 dark:bg-slate-800/80 dark:text-slate-200">
                  <th className="w-10 px-2.5 py-2 text-center font-semibold">#</th>
                  <th className="w-64 px-2.5 py-2 font-semibold sm:w-72">Ảnh khớp</th>
                  <th className="w-32 px-2.5 py-2 font-semibold">Phân loại</th>
                  <th className="w-40 px-2.5 py-2 font-semibold">Khu vực</th>
                  <th className="px-2.5 py-2 font-semibold">Mô tả</th>
                  <th className="w-12 px-2.5 py-2 text-center font-semibold">Bỏ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {visibleTableEntries.map((entry) => {
                  if (entry.isAreaHeader) {
                    return (
                      <tr
                        key={entry.index}
                        className="bg-slate-100/80 dark:bg-slate-800/60"
                      >
                        <td
                          colSpan={6}
                          className="px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200"
                        >
                          <div className="flex items-center gap-2">
                            <MapPin className="h-3.5 w-3.5 shrink-0 text-slate-500 dark:text-slate-400" />
                            <span>Khu vực: {entry.area}</span>
                            <span className="font-normal text-slate-400 dark:text-slate-500">
                              (từ tiêu đề {entry.rawLine.trim()} · không chiếm lượt ảnh)
                            </span>
                          </div>
                        </td>
                      </tr>
                    );
                  }

                  const photoIdx = photoSlotMap.get(entry.index) ?? null;
                  const photo = photoIdx !== null ? localPhotos[photoIdx] : null;
                  const isChecklist = entry.targetType === 'checklist';

                  return (
                    <tr
                      key={entry.index}
                      className={`align-top transition-colors ${
                        isChecklist
                          ? 'bg-amber-50/50 hover:bg-amber-50/80 dark:bg-amber-950/20 dark:hover:bg-amber-950/35'
                          : 'hover:bg-slate-50/70 dark:hover:bg-slate-800/40'
                      }`}
                    >
                      <td className="font-mono-tabular px-2.5 py-2 text-center text-slate-500 dark:text-slate-400">
                        <div>{entry.index + 1}</div>
                        {entry.isQuestion && (
                          <div
                            title="Câu hỏi cần kiểm tra lại (không chiếm lượt ảnh)"
                            className="mt-1 inline-flex items-center rounded bg-sky-100 px-1.5 py-0.5 text-xs font-semibold text-sky-900 dark:bg-sky-950/70 dark:text-sky-200"
                          >
                            ? Hỏi
                          </div>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            handleUpdateEntry(entry.index, {
                              targetType: isChecklist ? 'finding' : 'checklist',
                            })
                          }
                          title={
                            isChecklist
                              ? 'Đang ở Danh mục kiểm tra. Bấm để chuyển thành lỗi'
                              : 'Đang là lỗi. Bấm để chuyển vào Danh mục kiểm tra'
                          }
                          className={`mt-1 inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-xs font-semibold transition-colors ${
                            isChecklist
                              ? 'bg-amber-200/80 text-amber-900 hover:bg-amber-300 dark:bg-amber-900/70 dark:text-amber-200'
                              : 'bg-slate-200/70 text-slate-700 hover:bg-slate-300 dark:bg-slate-800 dark:text-slate-300'
                          }`}
                        >
                          {isChecklist ? 'Danh mục' : 'Lỗi'}
                        </button>
                      </td>
                      <td
                        onDragOver={(e) => {
                          if (
                            photoIdx !== null &&
                            e.dataTransfer.types.includes('application/x-bulk-photo-index')
                          ) {
                            e.preventDefault();
                            setDragOverPhotoIdx(photoIdx);
                          }
                        }}
                        onDragLeave={() =>
                          setDragOverPhotoIdx((cur) => (cur === photoIdx ? null : cur))
                        }
                        onDrop={(e) => {
                          if (photoIdx === null) return;
                          const raw = e.dataTransfer.getData('application/x-bulk-photo-index');
                          setDragOverPhotoIdx(null);
                          if (!raw) return;
                          e.preventDefault();
                          const fromIdx = Number(raw);
                          if (!Number.isNaN(fromIdx)) {
                            handleReorderLocalPhoto(fromIdx, photoIdx, dragReorderMode);
                          }
                        }}
                        className={`px-2.5 py-1.5 transition-colors ${
                          photoIdx !== null && dragOverPhotoIdx === photoIdx
                            ? 'bg-slate-200/70 dark:bg-slate-700/60'
                            : ''
                        }`}
                      >
                        {photoIdx === null ? (
                          entry.isQuestion ? (
                            <div className="flex items-center gap-1 text-xs font-medium text-sky-700 dark:text-sky-300">
                              <HelpCircle className="h-3.5 w-3.5 shrink-0" />
                              <span>Câu hỏi · không chiếm lượt ảnh</span>
                            </div>
                          ) : (
                            <div className="flex items-center gap-1 text-xs font-medium text-amber-700 dark:text-amber-300">
                              <ClipboardCheck className="h-3.5 w-3.5 shrink-0" />
                              <span>Danh mục kiểm tra</span>
                            </div>
                          )
                        ) : photo ? (
                          <div
                            draggable
                            onDragStart={(e) => {
                              e.dataTransfer.effectAllowed = 'move';
                              e.dataTransfer.setData(
                                'application/x-bulk-photo-index',
                                String(photoIdx),
                              );
                            }}
                            className="flex cursor-grab items-start gap-2.5 active:cursor-grabbing"
                            title="Kéo ảnh này sang dòng khác để chèn hoặc hoán đổi"
                          >
                            <img
                              src={photo.dataUrl}
                              alt={photo.name}
                              onClick={() => setPreviewPhoto({ photo, rowNum: entry.index + 1 })}
                              className="h-20 w-24 shrink-0 cursor-zoom-in rounded border border-slate-200 object-cover shadow-xs transition-transform hover:scale-[1.03] sm:h-24 sm:w-28 dark:border-slate-700"
                            />
                            <div className="min-w-0 flex-1 space-y-1">
                              <p
                                className="truncate text-xs font-medium text-slate-700 dark:text-slate-200"
                                title={photo.name}
                              >
                                #{photoIdx + 1} · {photo.name}
                              </p>
                              <div className="flex flex-wrap items-center gap-1">
                                <button
                                  type="button"
                                  disabled={photoIdx === 0}
                                  onClick={() => handleMoveLocalPhoto(photoIdx, -1)}
                                  className="rounded p-0.5 text-slate-400 hover:bg-slate-200 hover:text-slate-700 disabled:opacity-30 dark:hover:bg-slate-700 dark:hover:text-slate-200"
                                  title="Đổi ảnh này lên 1 vị trí"
                                >
                                  <ArrowUp className="h-3 w-3" />
                                </button>
                                <button
                                  type="button"
                                  disabled={photoIdx >= localPhotos.length - 1}
                                  onClick={() => handleMoveLocalPhoto(photoIdx, 1)}
                                  className="rounded p-0.5 text-slate-400 hover:bg-slate-200 hover:text-slate-700 disabled:opacity-30 dark:hover:bg-slate-700 dark:hover:text-slate-200"
                                  title="Đổi ảnh này xuống 1 vị trí"
                                >
                                  <ArrowDown className="h-3 w-3" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleRemovePhotoSlotAt(photoIdx)}
                                  className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-xs font-medium text-red-600 hover:bg-red-50 dark:border-slate-700 dark:bg-slate-800 dark:text-red-400 dark:hover:bg-red-950/50"
                                  title="Bỏ ảnh này và kéo ảnh phía dưới lên 1 dòng"
                                >
                                  − Bỏ ảnh
                                </button>
                              </div>
                              <div className="flex flex-wrap items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => handleInsertBlankPhotoSlot(photoIdx)}
                                  className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-xs font-medium text-slate-600 hover:bg-slate-200 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
                                  title="Chèn ô trống tại dòng này và đẩy ảnh từ đây xuống 1 dòng"
                                >
                                  + Chèn trống
                                </button>
                                <button
                                  type="button"
                                  disabled={photoIdx === 0}
                                  onClick={() => handlePullPhotosUpFrom(photoIdx)}
                                  className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-xs font-medium text-slate-700 hover:bg-slate-200 disabled:opacity-35 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                                  title={
                                    photoIdx === 0
                                      ? 'Ảnh đang ở vị trí đầu tiên — dùng "− Bỏ ảnh" hoặc "Kéo tất cả lên 1" ở thanh trên'
                                      : 'Kéo ảnh này và toàn bộ ảnh bên dưới lên 1 dòng (xóa ô ngay phía trên)'
                                  }
                                >
                                  ↑ Kéo lên
                                </button>
                              </div>
                            </div>
                          </div>
                        ) : (
                          <div className="flex flex-wrap items-center justify-between gap-1">
                            <span className="text-xs italic text-slate-400 dark:text-slate-500">
                              (Không có ảnh)
                            </span>
                            {photoIdx < localPhotos.length && (
                              <button
                                type="button"
                                onClick={() => handleRemovePhotoSlotAt(photoIdx)}
                                className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-xs font-medium text-slate-600 hover:bg-slate-200 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
                                title="Xóa ô trống này để kéo ảnh bên dưới lên"
                              >
                                − Bỏ trống
                              </button>
                            )}
                          </div>
                        )}
                      </td>
                      <td className="px-2 py-1.5">
                        <select
                          value={
                            dictionary.categories.includes(entry.category)
                              ? entry.category
                              : '__custom__'
                          }
                          onChange={(e) => {
                            if (e.target.value !== '__custom__') {
                              handleUpdateEntry(entry.index, { category: e.target.value });
                            }
                          }}
                          className="w-full rounded border border-slate-200 bg-white px-2 py-1 text-xs font-medium text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                        >
                          {!dictionary.categories.includes(entry.category) && (
                            <option value="__custom__">{entry.category}</option>
                          )}
                          {dictionary.categories.map((cat) => (
                            <option key={cat} value={cat}>
                              {cat}
                            </option>
                          ))}
                        </select>
                        {entry.matchedCategoryKeyword && (
                          <p className="mt-0.5 truncate text-xs text-slate-400 dark:text-slate-500">
                            Khớp: {entry.matchedCategoryKeyword}
                          </p>
                        )}
                      </td>
                      <td className="px-2 py-1.5">
                        <input
                          type="text"
                          list="bulk-import-area-options"
                          value={entry.area}
                          onChange={(e) =>
                            handleUpdateEntry(entry.index, { area: e.target.value })
                          }
                          onBlur={() => {
                            const normalized = normalizeAreaName(
                              entry.area,
                              dictionary,
                              factoryId,
                            );
                            if (normalized !== entry.area) {
                              handleUpdateEntry(entry.index, { area: normalized });
                            }
                          }}
                          placeholder={useTightenedDt1 ? 'Khu vực ĐT1 (X3 → Cắt Phối Hàng)' : 'Khu vực'}
                          className="w-full rounded border border-slate-200 bg-white px-2 py-1 text-xs text-slate-900 placeholder:text-slate-400 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500"
                        />
                      </td>
                      <td className="px-2 py-1.5">
                        <input
                          type="text"
                          value={entry.details}
                          onChange={(e) =>
                            handleUpdateEntry(entry.index, { details: e.target.value })
                          }
                          className="w-full rounded border border-slate-200 bg-white px-2 py-1 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                        />
                        <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-slate-400 dark:text-slate-500">
                          <span className="truncate">Gốc: {entry.rawLine}</span>
                          {entry.matchedRuleName && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="text-emerald-700 dark:text-emerald-400">
                                Câu mẫu: {entry.matchedRuleName}
                              </span>
                            </>
                          )}
                        </div>
                      </td>
                      <td className="px-2 py-2 text-center">
                        <button
                          type="button"
                          onClick={() => handleUpdateEntry(entry.index, { skip: true })}
                          className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600 dark:text-slate-500 dark:hover:bg-red-950/50 dark:hover:text-red-400"
                          title="Chuyển sang danh sách bỏ qua"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            </div>
          )}
        </div>
        </div>

        <datalist id="bulk-import-area-options">
          {areaOptionNames.map((name) => (
            <option key={name} value={name} />
          ))}
        </datalist>

        {/* Footer Actions */}
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2.5 border-t border-slate-200 bg-slate-50 px-3.5 py-2.5 sm:px-5 sm:py-3 dark:border-slate-800 dark:bg-slate-950/60">
          <span className="text-xs text-slate-500 sm:text-xs dark:text-slate-400">
            Dòng có tiền tố <code className="font-mono-tabular font-semibold">@</code> tự động tick vào báo cáo &amp; ghim <span className="font-semibold text-red-600 dark:text-red-400">[TRƯỚC NGÀY AUDIT]</span>; sau khi tạo lỗi bạn có thể bấm Cắt trên từng ảnh để khoanh đỏ.
          </span>
          <div className="flex w-full items-center gap-2 sm:w-auto">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 rounded-md border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 sm:flex-initial dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              Hủy
            </button>
            <button
              type="button"
              disabled={(groupedPreviews.length === 0 && checklistEntriesCount === 0) || isApplying}
              onClick={() => void handleConfirmImport()}
              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-md bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 sm:flex-initial dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white"
            >
              <Check className="h-3.5 w-3.5" />
              {isApplying
                ? 'Đang xử lý ảnh...'
                : groupedPreviews.length > 0 && checklistEntriesCount > 0
                  ? `Tạo ${groupedPreviews.length} lỗi và ${checklistEntriesCount} mục kiểm tra`
                  : checklistEntriesCount > 0
                    ? `Thêm ${checklistEntriesCount} mục vào Danh mục kiểm tra`
                    : `Tạo ${groupedPreviews.length} lỗi`}
            </button>
          </div>
        </div>
      </div>

      {/* Quick Lightbox for inspecting bulk-import thumbnails */}
      {previewPhoto && (
        <div
          className="fixed inset-0 z-[60] flex flex-col items-center justify-center bg-slate-950/90 p-6"
          onClick={() => setPreviewPhoto(null)}
        >
          <div
            className="mb-3 flex w-full max-w-4xl items-center justify-between text-xs text-white"
            onClick={(e) => e.stopPropagation()}
          >
            <span className="font-mono-tabular">
              Dòng #{previewPhoto.rowNum} · {previewPhoto.photo.name}
            </span>
            <button
              type="button"
              onClick={() => setPreviewPhoto(null)}
              className="rounded p-1 text-slate-300 hover:bg-white/15 hover:text-white"
              aria-label="Đóng xem ảnh"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
          <img
            src={previewPhoto.photo.dataUrl}
            alt={previewPhoto.photo.name}
            onClick={(e) => e.stopPropagation()}
            className="max-h-[82vh] max-w-[90vw] rounded object-contain shadow-2xl"
          />
        </div>
      )}
    </div>
  );
};
