import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckSquare,
  ClipboardPaste,
  FileSpreadsheet,
  FolderArchive,
  GitMerge,
  Layers,
  Square,
  Upload,
  Users,
  X,
} from 'lucide-react';
import { InspectionReportDraft } from '../types/report';
import {
  listExcelLibraryItems,
  SavedExcelLibraryItem,
} from '../utils/libraryStorage';
import {
  analyzeColleagueMerge,
  applyColleagueMergeToDraft,
  ColleagueMergeCandidate,
  ColleagueReportSource,
  colleagueSourceFromLibraryItem,
  DuplicateResolution,
  parseColleagueClipboardText,
  parseColleagueReportFile,
} from '../utils/reportMerge';

interface ColleagueMergeModalProps {
  isOpen: boolean;
  currentDraft: InspectionReportDraft;
  onApplyMerge: (result: {
    nextDraft: InspectionReportDraft;
    summaryMessage: string;
  }) => void;
  onClose: () => void;
}

export const ColleagueMergeModal: React.FC<ColleagueMergeModalProps> = ({
  isOpen,
  currentDraft,
  onApplyMerge,
  onClose,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [sources, setSources] = useState<ColleagueReportSource[]>([]);
  const [candidates, setCandidates] = useState<ColleagueMergeCandidate[]>([]);
  const [libraryItems, setLibraryItems] = useState<SavedExcelLibraryItem[]>([]);
  const [targetSectionId, setTargetSectionId] = useState<string>(
    () => currentDraft.sections[0]?.id ?? '',
  );
  const [autoGroupAfterMerge, setAutoGroupAfterMerge] = useState(true);
  const [showPasteBox, setShowPasteBox] = useState(false);
  const [pasteText, setPasteText] = useState('');
  const [isParsing, setIsParsing] = useState(false);
  const [isApplying, setIsApplying] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setTargetSectionId((prev) =>
      currentDraft.sections.some((s) => s.id === prev)
        ? prev
        : (currentDraft.sections[0]?.id ?? ''),
    );
    void listExcelLibraryItems().then(setLibraryItems);
  }, [isOpen, currentDraft.sections]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isApplying) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, isApplying, onClose]);

  const rebuildCandidates = (nextSources: ColleagueReportSource[]) => {
    const allFindings = nextSources.flatMap((s) => s.findings);
    setCandidates(analyzeColleagueMerge(currentDraft, allFindings));
  };

  const handleFilesSelected = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setIsParsing(true);
    setErrorMsg(null);
    try {
      const parsedList: ColleagueReportSource[] = [];
      for (const file of Array.from(files)) {
        const res = await parseColleagueReportFile(file);
        parsedList.push(res);
      }
      const nextSources = [...sources, ...parsedList];
      setSources(nextSources);
      rebuildCandidates(nextSources);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Không thể đọc tệp từ đồng nghiệp. Hãy thử file Excel (.xlsx) hoặc file Save (.json).',
      );
    } finally {
      setIsParsing(false);
    }
  };

  const handleParseClipboard = () => {
    setErrorMsg(null);
    const parsed = parseColleagueClipboardText(pasteText);
    if (!parsed) {
      setErrorMsg(
        'Dữ liệu dán không đúng định dạng Memory Card hoặc không có dòng lỗi nào.',
      );
      return;
    }
    const nextSources = [...sources, parsed];
    setSources(nextSources);
    rebuildCandidates(nextSources);
    setPasteText('');
    setShowPasteBox(false);
  };

  const handlePickLibraryItem = (item: SavedExcelLibraryItem) => {
    setErrorMsg(null);
    const src = colleagueSourceFromLibraryItem(item);
    if (src.findings.length === 0) {
      setErrorMsg(`"${item.fileName}" không có dòng lỗi nào.`);
      return;
    }
    const nextSources = [...sources, src];
    setSources(nextSources);
    rebuildCandidates(nextSources);
  };

  const handleResetSources = () => {
    setSources([]);
    setCandidates([]);
    setErrorMsg(null);
  };

  const setDuplicateResolution = (id: string, res: DuplicateResolution) => {
    setCandidates((prev) =>
      prev.map((c) => (c.id === id ? { ...c, resolution: res } : c)),
    );
  };

  const setAllDuplicatesResolution = (res: DuplicateResolution) => {
    setCandidates((prev) =>
      prev.map((c) => (c.match ? { ...c, resolution: res } : c)),
    );
  };

  const toggleNewCandidate = (id: string) => {
    setCandidates((prev) =>
      prev.map((c) =>
        c.id === id && !c.match ? { ...c, includeNew: !c.includeNew } : c,
      ),
    );
  };

  const toggleAllNewCandidates = () => {
    const newItems = candidates.filter((c) => !c.match);
    const allChecked = newItems.length > 0 && newItems.every((c) => c.includeNew);
    setCandidates((prev) =>
      prev.map((c) => (!c.match ? { ...c, includeNew: !allChecked } : c)),
    );
  };

  const duplicateItems = useMemo(
    () => candidates.filter((c) => c.match !== null),
    [candidates],
  );
  const newItems = useMemo(
    () => candidates.filter((c) => c.match === null),
    [candidates],
  );

  const actionableCount = useMemo(() => {
    return candidates.reduce((acc, c) => {
      if (!c.match) return acc + (c.includeNew ? 1 : 0);
      return acc + (c.resolution === 'skip' ? 0 : 1);
    }, 0);
  }, [candidates]);

  const handleConfirmMerge = async () => {
    if (candidates.length === 0 || actionableCount === 0 || isApplying) return;
    setIsApplying(true);
    setErrorMsg(null);
    try {
      const result = await applyColleagueMergeToDraft(currentDraft, candidates, {
        targetSectionId,
        autoGroupAfterMerge,
      });
      const parts: string[] = [];
      if (result.addedCount > 0) parts.push(`+${result.addedCount} lỗi mới`);
      if (result.mergedCount > 0) parts.push(`gộp ${result.mergedCount} lỗi trùng`);
      if (result.addedImagesCount > 0) parts.push(`+${result.addedImagesCount} ảnh`);
      if (result.skippedCount > 0) parts.push(`bỏ qua ${result.skippedCount} trùng lặp`);

      onApplyMerge({
        nextDraft: result.nextDraft,
        summaryMessage:
          parts.length > 0
            ? `Đã gộp báo cáo đồng nghiệp: ${parts.join(', ')}`
            : 'Không có thay đổi nào được áp dụng',
      });
      setSources([]);
      setCandidates([]);
      onClose();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Không thể gộp dữ liệu lúc này',
      );
    } finally {
      setIsApplying(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-2 sm:p-4 backdrop-blur-[1px]">
      <div className="flex max-h-[92dvh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-4 py-3 sm:px-5 dark:border-slate-800">
          <div className="flex items-start gap-2.5">
            <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
              <GitMerge className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-slate-900 sm:text-base dark:text-slate-100">
                Gộp báo cáo từ đồng nghiệp
              </h2>
              <p className="text-[11px] text-slate-500 sm:text-xs dark:text-slate-400">
                Khi 2 người đi xưởng bằng tài khoản Google riêng, chọn file Excel (.xlsx) hoặc file Save (.json) từ máy đồng nghiệp để tự động lọc trùng &amp; gộp ảnh.
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={isApplying}
            onClick={onClose}
            className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
            aria-label="Đóng"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-4 overflow-y-auto p-4 sm:p-5">
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept=".xlsx,.xls,.json,application/json,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            className="hidden"
            onChange={(e) => {
              void handleFilesSelected(e.target.files);
              e.target.value = '';
            }}
          />

          {/* Source Picker Bar */}
          <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50/70 p-3.5 dark:border-slate-700 dark:bg-slate-950/50">
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={isParsing}
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 rounded-md bg-slate-900 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white"
                >
                  <Upload className="h-3.5 w-3.5" />
                  <span>
                    {isParsing
                      ? 'Đang đọc file...'
                      : 'Chọn file Excel (.xlsx) / Save (.json)'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setShowPasteBox((prev) => !prev)}
                  className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                >
                  <ClipboardPaste className="h-3.5 w-3.5" />
                  <span>Dán từ Zalo / Clipboard</span>
                </button>
              </div>

              {sources.length > 0 && (
                <button
                  type="button"
                  onClick={handleResetSources}
                  className="text-xs font-medium text-red-600 hover:underline dark:text-red-400"
                >
                  Xóa danh sách đã chọn
                </button>
              )}
            </div>

            {showPasteBox && (
              <div className="mt-3 space-y-2 border-t border-slate-200 pt-3 dark:border-slate-800">
                <textarea
                  rows={3}
                  value={pasteText}
                  onChange={(e) => setPasteText(e.target.value)}
                  placeholder="Dán nội dung Memory Card (JSON) mà đồng nghiệp đã copy gửi qua Zalo vào đây..."
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-slate-900 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={!pasteText.trim()}
                    onClick={handleParseClipboard}
                    className="rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                  >
                    Đọc dữ liệu đã dán
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowPasteBox(false)}
                    className="rounded-md px-2.5 py-1.5 text-xs text-slate-500 hover:bg-slate-200/70 dark:text-slate-400 dark:hover:bg-slate-800"
                  >
                    Đóng
                  </button>
                </div>
              </div>
            )}

            {sources.length === 0 && libraryItems.length > 0 && (
              <div className="mt-3 border-t border-slate-200 pt-2.5 dark:border-slate-800">
                <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                  <FolderArchive className="h-3.5 w-3.5" />
                  <span>Hoặc lấy nhanh từ Thư viện đã lưu:</span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {libraryItems.slice(0, 6).map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handlePickLibraryItem(item)}
                      className="inline-flex items-center gap-1.5 rounded border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                    >
                      <FileSpreadsheet className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />
                      <span className="max-w-[180px] truncate">{item.fileName}</span>
                      <span className="font-mono-tabular text-slate-400">
                        ({item.findingCount})
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {sources.length > 0 && (
              <div className="mt-2.5 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-600 dark:text-slate-300">
                <span className="font-semibold">Nguồn đã nạp:</span>
                {sources.map((src, idx) => (
                  <span
                    key={`${src.sourceName}_${idx}`}
                    className="inline-flex items-center gap-1 rounded bg-white px-2 py-0.5 font-medium ring-1 ring-slate-200 dark:bg-slate-800 dark:ring-slate-700"
                  >
                    <Users className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />
                    <span>{src.sourceName}</span>
                    <span className="font-mono-tabular text-slate-400">
                      ({src.findings.length} lỗi)
                    </span>
                  </span>
                ))}
              </div>
            )}
          </div>

          {errorMsg && (
            <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {candidates.length > 0 && (
            <>
              {/* Summary Row */}
              <div className="grid grid-cols-3 gap-2 text-center sm:gap-3">
                <div className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-2 dark:border-slate-800 dark:bg-slate-950/50">
                  <div className="font-mono-tabular text-base font-bold text-slate-900 dark:text-slate-100">
                    {candidates.length}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    Lỗi đồng nghiệp
                  </div>
                </div>
                <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 px-2 py-2 dark:border-emerald-900/50 dark:bg-emerald-950/30">
                  <div className="font-mono-tabular text-base font-bold text-emerald-700 dark:text-emerald-300">
                    {newItems.length}
                  </div>
                  <div className="text-[11px] text-emerald-700 dark:text-emerald-400">
                    Lỗi mới hoàn toàn
                  </div>
                </div>
                <div className="rounded-lg border border-amber-200 bg-amber-50/70 px-2 py-2 dark:border-amber-900/50 dark:bg-amber-950/30">
                  <div className="font-mono-tabular text-base font-bold text-amber-700 dark:text-amber-300">
                    {duplicateItems.length}
                  </div>
                  <div className="text-[11px] text-amber-700 dark:text-amber-400">
                    Nghi trùng lặp
                  </div>
                </div>
              </div>

              {/* Suspected Duplicates Section */}
              {duplicateItems.length > 0 && (
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-xs font-bold tracking-wide text-amber-800 uppercase dark:text-amber-300">
                      Cần xem xét: Nghi trùng lặp ({duplicateItems.length})
                    </h3>
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                      <span className="text-slate-500 dark:text-slate-400">Áp dụng nhanh:</span>
                      <button
                        type="button"
                        onClick={() => setAllDuplicatesResolution('merge_photos')}
                        className="rounded border border-emerald-300 bg-emerald-50 px-2 py-0.5 font-medium text-emerald-800 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300"
                      >
                        Gộp dòng &amp; ảnh
                      </button>
                      <button
                        type="button"
                        onClick={() => setAllDuplicatesResolution('keep_both')}
                        className="rounded border border-slate-300 bg-white px-2 py-0.5 font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                      >
                        Giữ cả 2
                      </button>
                      <button
                        type="button"
                        onClick={() => setAllDuplicatesResolution('skip')}
                        className="rounded border border-slate-300 bg-white px-2 py-0.5 font-medium text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                      >
                        Bỏ qua hết
                      </button>
                    </div>
                  </div>

                  <div className="space-y-2.5">
                    {duplicateItems.map((item) => {
                      const match = item.match!;
                      return (
                        <div
                          key={item.id}
                          className="rounded-lg border border-amber-300/80 bg-amber-50/40 p-3 dark:border-amber-800/60 dark:bg-amber-950/15"
                        >
                          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                            <span className="inline-flex items-center gap-1 rounded bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-900 dark:bg-amber-900/50 dark:text-amber-200">
                              {match.reason}
                            </span>

                            <div className="flex flex-wrap items-center gap-1">
                              {(
                                [
                                  { id: 'merge_photos', label: 'Gộp dòng & gom ảnh' },
                                  { id: 'keep_both', label: 'Giữ cả 2 dòng' },
                                  { id: 'skip', label: 'Bỏ qua' },
                                ] as const
                              ).map((opt) => (
                                <button
                                  key={opt.id}
                                  type="button"
                                  onClick={() => setDuplicateResolution(item.id, opt.id)}
                                  className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                                    item.resolution === opt.id
                                      ? opt.id === 'merge_photos'
                                        ? 'bg-emerald-600 text-white'
                                        : opt.id === 'skip'
                                          ? 'bg-slate-700 text-white dark:bg-slate-600'
                                          : 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                                      : 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                                  }`}
                                >
                                  {opt.label}
                                </button>
                              ))}
                            </div>
                          </div>

                          <div className="grid gap-2 sm:grid-cols-2">
                            {/* Existing */}
                            <div className="rounded-md border border-slate-200 bg-white p-2.5 dark:border-slate-800 dark:bg-slate-900">
                              <div className="mb-1 flex items-center justify-between text-[10px] font-bold tracking-wide text-slate-400 uppercase">
                                <span>Biên bản hiện tại (#{match.target.rowIndex + 1})</span>
                                <span>{match.target.row.images.length} ảnh</span>
                              </div>
                              <div className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                                {[match.target.row.category, match.target.row.area]
                                  .filter(Boolean)
                                  .join(' · ') || 'Chưa phân loại'}
                              </div>
                              <div className="mt-0.5 text-xs text-slate-800 dark:text-slate-100">
                                {match.target.row.details || '(Không có mô tả)'}
                              </div>
                              {match.target.row.images.length > 0 && (
                                <div className="mt-2 flex gap-1.5">
                                  {match.target.row.images.map((im) => (
                                    <img
                                      key={im.id}
                                      src={im.dataUrl}
                                      alt=""
                                      className="h-11 w-14 rounded border border-slate-200 object-cover dark:border-slate-700"
                                    />
                                  ))}
                                </div>
                              )}
                            </div>

                            {/* Incoming */}
                            <div className="rounded-md border border-slate-200 bg-white p-2.5 dark:border-slate-800 dark:bg-slate-900">
                              <div className="mb-1 flex items-center justify-between text-[10px] font-bold tracking-wide text-emerald-600 uppercase dark:text-emerald-400">
                                <span>Từ đồng nghiệp</span>
                                <span>{item.incoming.row.images.length} ảnh</span>
                              </div>
                              <div className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                                {[item.incoming.row.category, item.incoming.row.area]
                                  .filter(Boolean)
                                  .join(' · ') || 'Chưa phân loại'}
                              </div>
                              <div className="mt-0.5 text-xs text-slate-800 dark:text-slate-100">
                                {item.incoming.row.details || '(Không có mô tả)'}
                              </div>
                              {item.incoming.row.images.length > 0 && (
                                <div className="mt-2 flex gap-1.5">
                                  {item.incoming.row.images.map((im) => (
                                    <img
                                      key={im.id}
                                      src={im.dataUrl}
                                      alt=""
                                      className="h-11 w-14 rounded border border-slate-200 object-cover dark:border-slate-700"
                                    />
                                  ))}
                                </div>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Distinct New Findings Section */}
              {newItems.length > 0 && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-bold tracking-wide text-emerald-700 uppercase dark:text-emerald-400">
                      Lỗi mới từ đồng nghiệp ({newItems.length})
                    </h3>
                    <button
                      type="button"
                      onClick={toggleAllNewCandidates}
                      className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white"
                    >
                      {newItems.every((c) => c.includeNew) ? (
                        <>
                          <CheckSquare className="h-3.5 w-3.5 text-emerald-600" />
                          <span>Bỏ chọn tất cả</span>
                        </>
                      ) : (
                        <>
                          <Square className="h-3.5 w-3.5" />
                          <span>Chọn tất cả</span>
                        </>
                      )}
                    </button>
                  </div>

                  <div className="divide-y divide-slate-200 overflow-hidden rounded-lg border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
                    {newItems.map((item) => (
                      <label
                        key={item.id}
                        className="flex cursor-pointer items-start gap-2.5 bg-white p-2.5 hover:bg-slate-50 dark:bg-slate-900 dark:hover:bg-slate-800/70"
                      >
                        <input
                          type="checkbox"
                          checked={item.includeNew}
                          onChange={() => toggleNewCandidate(item.id)}
                          className="mt-1 rounded accent-emerald-600"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                            {item.incoming.row.category && (
                              <span className="rounded bg-slate-100 px-1.5 py-0.5 text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                                {item.incoming.row.category}
                              </span>
                            )}
                            {item.incoming.row.area && (
                              <span>{item.incoming.row.area}</span>
                            )}
                          </div>
                          <div className="mt-0.5 text-xs font-medium text-slate-900 dark:text-slate-100">
                            {item.incoming.row.details || '(Chưa nhập mô tả)'}
                          </div>
                        </div>
                        {item.incoming.row.images.length > 0 && (
                          <div className="flex shrink-0 gap-1">
                            {item.incoming.row.images.slice(0, 3).map((im) => (
                              <img
                                key={im.id}
                                src={im.dataUrl}
                                alt=""
                                className="h-10 w-12 rounded border border-slate-200 object-cover dark:border-slate-700"
                              />
                            ))}
                          </div>
                        )}
                      </label>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50 px-4 py-3 sm:px-5 dark:border-slate-800 dark:bg-slate-950/60">
          <div className="flex flex-wrap items-center gap-3 text-xs">
            {currentDraft.sections.length > 0 && (
              <div className="flex items-center gap-1.5">
                <span className="text-slate-500 dark:text-slate-400">Thêm vào nhóm:</span>
                <select
                  value={targetSectionId}
                  onChange={(e) => setTargetSectionId(e.target.value)}
                  className="rounded border border-slate-300 bg-white px-2 py-1 text-xs font-medium text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                >
                  {currentDraft.sections.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.title || 'Chưa đặt tên'}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <label className="flex cursor-pointer items-center gap-1.5 text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                checked={autoGroupAfterMerge}
                onChange={(e) => setAutoGroupAfterMerge(e.target.checked)}
                className="rounded accent-emerald-600"
              />
              <Layers className="h-3.5 w-3.5 text-slate-500" />
              <span>Tự động gộp nhóm trùng Phân loại &amp; Khu vực</span>
            </label>
          </div>

          <div className="flex w-full items-center justify-end gap-2 sm:w-auto">
            <button
              type="button"
              disabled={isApplying}
              onClick={onClose}
              className="rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              Đóng
            </button>
            <button
              type="button"
              disabled={actionableCount === 0 || isApplying}
              onClick={() => void handleConfirmMerge()}
              className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              <Check className="h-3.5 w-3.5" />
              <span>
                {isApplying
                  ? 'Đang gộp báo cáo...'
                  : `Gộp vào biên bản (${actionableCount} mục)`}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
