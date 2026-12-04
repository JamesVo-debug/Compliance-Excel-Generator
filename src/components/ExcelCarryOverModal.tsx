import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  CheckSquare,
  FileSpreadsheet,
  FolderArchive,
  Square,
  Upload,
  X,
} from 'lucide-react';
import { ReportSection } from '../types/report';
import {
  ParsedExcelFinding,
  ParsedExcelWorkbookResult,
  parseFindingsFromExcelFile,
} from '../utils/excelImport';
import {
  listExcelLibraryItems,
  SavedExcelLibraryItem,
  saveExcelFileToLibrary,
} from '../utils/libraryStorage';

interface ExcelCarryOverModalProps {
  isOpen: boolean;
  sections: ReportSection[];
  onImportCarryOver: (
    targetMode: { type: 'existing'; sectionId: string } | { type: 'new_carryover' },
    rows: ParsedExcelFinding['row'][],
  ) => void;
  onLibraryUpdated?: () => void;
  onClose: () => void;
}

export const ExcelCarryOverModal: React.FC<ExcelCarryOverModalProps> = ({
  isOpen,
  sections,
  onImportCarryOver,
  onLibraryUpdated,
  onClose,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [fileName, setFileName] = useState<string>('');
  const [parsedResult, setParsedResult] = useState<ParsedExcelWorkbookResult | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [libraryItems, setLibraryItems] = useState<SavedExcelLibraryItem[]>([]);
  const [targetChoice, setTargetChoice] = useState<string>(() => {
    const existingCarryOver = sections.find((s) =>
      s.title.toLowerCase().includes('tồn đọng'),
    );
    return existingCarryOver ? existingCarryOver.id : '__new_carryover__';
  });
  const [isParsing, setIsParsing] = useState(false);
  const [parseError, setParseError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    void listExcelLibraryItems().then(setLibraryItems);
  }, [isOpen]);

  const applyParsedResult = (name: string, res: ParsedExcelWorkbookResult) => {
    setFileName(name);
    setParsedResult(res);
    setSelectedIds(new Set(res.findings.map((f) => f.id)));
    const existingCarryOver = sections.find((s) =>
      s.title.toLowerCase().includes('tồn đọng'),
    );
    setTargetChoice(existingCarryOver ? existingCarryOver.id : '__new_carryover__');
  };

  const handleSelectFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';
    setIsParsing(true);
    setParseError(null);
    setFileName(file.name);

    try {
      const res = await parseFindingsFromExcelFile(file);
      applyParsedResult(file.name, res);
      // Automatically persist imported Excel file into the Library
      void saveExcelFileToLibrary(file, res).then(() => {
        void listExcelLibraryItems().then(setLibraryItems);
        onLibraryUpdated?.();
      });
    } catch (err) {
      setParsedResult(null);
      setSelectedIds(new Set());
      setParseError(
        err instanceof Error
          ? err.message
          : 'Không thể đọc tệp Excel (.xlsx). Vui lòng kiểm tra định dạng tệp.',
      );
    } finally {
      setIsParsing(false);
    }
  };

  const handlePickLibraryItem = (item: SavedExcelLibraryItem) => {
    setParseError(null);
    applyParsedResult(item.fileName, {
      sheetName: item.sheetName,
      factoryId: item.factoryId,
      factoryLabel: item.factoryLabel,
      inspectionDateText: item.inspectionDateText,
      inspectionDateIso: item.inspectionDateIso,
      findings: item.findings,
      totalImagesImported: item.imageCount,
    });
  };

  const selectedCount = useMemo(() => {
    if (!parsedResult) return 0;
    return parsedResult.findings.filter((f) => selectedIds.has(f.id)).length;
  }, [parsedResult, selectedIds]);

  const toggleAll = () => {
    if (!parsedResult) return;
    if (selectedCount === parsedResult.findings.length) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(parsedResult.findings.map((f) => f.id)));
    }
  };

  const toggleOne = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleConfirm = () => {
    if (!parsedResult || selectedCount === 0) return;
    const pickedRows = parsedResult.findings
      .filter((f) => selectedIds.has(f.id))
      .map((f) => f.row);

    const targetMode =
      targetChoice === '__new_carryover__'
        ? ({ type: 'new_carryover' } as const)
        : ({ type: 'existing', sectionId: targetChoice } as const);

    onImportCarryOver(targetMode, pickedRows);
    onClose();
  };

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-2 backdrop-blur-[2px] sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Nhập lỗi tồn đọng từ file Excel tuần trước"
    >
      <div className="flex max-h-[94dvh] w-full max-w-5xl flex-col overflow-hidden rounded-lg border border-slate-200 bg-white shadow-xl dark:border-slate-800 dark:bg-slate-900">
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-200 px-4 py-3 sm:px-5 dark:border-slate-800">
          <div className="min-w-0">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900 sm:text-base dark:text-slate-100">
              <FileSpreadsheet className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
              <span className="truncate">Nhập Lỗi Tồn Đọng từ file Excel tuần trước (.xlsx)</span>
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Tự động tách Phân loại, Khu vực, Chi tiết, Người thực hiện và ảnh nhúng trong báo cáo cũ để chuyển tiếp
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="shrink-0 rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
            aria-label="Đóng"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* File Picker Bar */}
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-50 px-4 py-3 sm:px-5 dark:border-slate-800 dark:bg-slate-950/60">
          <div className="flex flex-wrap items-center gap-2.5">
            <input
              ref={fileInputRef}
              type="file"
              accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              className="hidden"
              onChange={(e) => void handleSelectFile(e)}
            />
            <button
              type="button"
              disabled={isParsing}
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-md bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60 sm:py-1.5 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white"
            >
              <Upload className="h-3.5 w-3.5" />
              {isParsing ? 'Đang đọc file Excel...' : 'Chọn file báo cáo .xlsx cũ'}
            </button>
            {fileName && (
              <span className="font-mono-tabular text-xs font-medium text-slate-700 dark:text-slate-300">
                {fileName}
              </span>
            )}
          </div>

          {parsedResult && (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <label className="text-slate-600 dark:text-slate-400" htmlFor="carryover-target">
                Đưa vào mục:
              </label>
              <select
                id="carryover-target"
                value={targetChoice}
                onChange={(e) => setTargetChoice(e.target.value)}
                className="rounded border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              >
                <option value="__new_carryover__">+ Tạo mục mới: LỖI TỒN ĐỌNG</option>
                {sections.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.title || 'Mục không tên'} ({s.rows.length} dòng)
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        {/* Content Area */}
        <div className="flex-1 overflow-y-auto p-3 sm:p-5">
          {parseError && (
            <div className="rounded-md border border-red-200 bg-red-50 p-3 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
              {parseError}
            </div>
          )}

          {!parsedResult && !parseError && (
            <div className="space-y-4">
              <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-slate-300 px-4 py-10 text-center dark:border-slate-700">
                <FileSpreadsheet className="mb-2 h-8 w-8 text-slate-400 dark:text-slate-500" />
                <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                  Chọn file Excel báo cáo tuần trước (.xlsx) để lấy nhanh các lỗi chưa khắc phục
                </p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Hệ thống đọc trực tiếp trên máy bạn, tự lưu vào Thư viện và nén ảnh JPEG tương thích Outlook/Zalo.
                </p>
              </div>

              {libraryItems.length > 0 && (
                <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/50">
                  <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300">
                    <FolderArchive className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                    <span>Hoặc mở nhanh từ Thư viện đã lưu ({libraryItems.length})</span>
                  </div>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {libraryItems.slice(0, 6).map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => handlePickLibraryItem(item)}
                        className="flex items-start justify-between gap-2 rounded-md border border-slate-200 bg-white px-3 py-2 text-left transition-colors hover:border-slate-400 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-slate-600 dark:hover:bg-slate-800"
                      >
                        <div className="min-w-0">
                          <div className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                            {item.fileName}
                          </div>
                          <div className="font-mono-tabular mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                            {item.findingCount} lỗi · {item.imageCount} ảnh · Sheet {item.sheetName}
                          </div>
                        </div>
                        <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                          Chọn
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {parsedResult && parsedResult.findings.length === 0 && (
            <div className="rounded-lg border border-dashed border-slate-300 px-4 py-10 text-center text-sm text-slate-600 dark:border-slate-700 dark:text-slate-300">
              Không tìm thấy dòng lỗi nào trong trang tính &quot;{parsedResult.sheetName}&quot;.
            </div>
          )}

          {parsedResult && parsedResult.findings.length > 0 && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-300">
                <span>
                  Trang tính: <strong className="text-slate-900 dark:text-slate-100">{parsedResult.sheetName}</strong>
                  {' · '}
                  Tìm thấy <strong>{parsedResult.findings.length}</strong> dòng ({parsedResult.totalImagesImported} ảnh)
                </span>
                <button
                  type="button"
                  onClick={toggleAll}
                  className="inline-flex items-center gap-1.5 rounded border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                >
                  {selectedCount === parsedResult.findings.length ? (
                    <>
                      <CheckSquare className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                      Bỏ chọn tất cả
                    </>
                  ) : (
                    <>
                      <Square className="h-3.5 w-3.5" />
                      Chọn tất cả ({parsedResult.findings.length})
                    </>
                  )}
                </button>
              </div>

              <div className="divide-y divide-slate-200 overflow-hidden rounded-lg border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
                {parsedResult.findings.map((item) => {
                  const isChecked = selectedIds.has(item.id);
                  return (
                    <label
                      key={item.id}
                      className={`flex cursor-pointer items-start gap-3 p-3 transition-colors ${
                        isChecked
                          ? 'bg-white hover:bg-slate-50 dark:bg-slate-900 dark:hover:bg-slate-800/60'
                          : 'bg-slate-50/70 opacity-60 hover:opacity-90 dark:bg-slate-950/60'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={isChecked}
                        onChange={() => toggleOne(item.id)}
                        className="mt-1 h-4 w-4 rounded accent-slate-900 dark:accent-slate-100"
                      />
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5 text-xs">
                          <span className="font-mono-tabular rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                            {item.sectionTitle}
                          </span>
                          {item.row.category && (
                            <span className="font-semibold text-slate-900 dark:text-slate-100">
                              {item.row.category}
                            </span>
                          )}
                          {item.row.area && (
                            <span className="text-slate-600 dark:text-slate-300">
                              · {item.row.area}
                            </span>
                          )}
                          {(item.row.owner || item.row.dueDate) && (
                            <span className="text-[11px] text-slate-500 dark:text-slate-400">
                              · {[item.row.owner, item.row.dueDate].filter(Boolean).join(' · ')}
                            </span>
                          )}
                        </div>
                        <p className="text-xs leading-relaxed text-slate-800 dark:text-slate-200">
                          {item.row.details || '(Không có mô tả chi tiết)'}
                        </p>
                        {item.row.notes && (
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">
                            Ghi chú: {item.row.notes}
                          </p>
                        )}
                      </div>

                      {item.row.images.length > 0 && (
                        <div className="flex shrink-0 items-center gap-1">
                          {item.row.images.map((im, idx) => (
                            <img
                              key={im.id}
                              src={im.dataUrl}
                              alt={`Ảnh ${idx + 1}`}
                              className="h-12 w-12 rounded border border-slate-200 object-cover dark:border-slate-700"
                            />
                          ))}
                        </div>
                      )}
                    </label>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2.5 border-t border-slate-200 bg-slate-50 px-4 py-3 sm:px-5 dark:border-slate-800 dark:bg-slate-950/60">
          <span className="text-xs text-slate-500 dark:text-slate-400">
            Mẹo: Chỉ tích chọn các lỗi chưa khắc phục xong để đưa vào mục LỖI TỒN ĐỌNG tuần này.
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
              disabled={selectedCount === 0}
              onClick={handleConfirm}
              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-md bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 sm:flex-initial dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white"
            >
              <Check className="h-3.5 w-3.5" />
              Đưa {selectedCount} lỗi vào biên bản
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
