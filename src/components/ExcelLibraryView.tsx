import React, { useMemo, useRef, useState } from 'react';
import {
  CheckSquare,
  ChevronDown,
  ChevronUp,
  Download,
  FilePlus2,
  FileSpreadsheet,
  FolderArchive,
  FolderInput,
  Save,
  Search,
  Square,
  Trash2,
  Upload,
} from 'lucide-react';
import { formatTimestampTime } from '../utils/dateHelpers';
import { ParsedExcelFinding } from '../utils/excelImport';
import {
  downloadLibraryExcelItem,
  ExcelLibrarySource,
  SavedExcelLibraryItem,
} from '../utils/libraryStorage';

interface ExcelLibraryViewProps {
  items: SavedExcelLibraryItem[];
  isLoading: boolean;
  isSavingCurrent: boolean;
  currentReportFindingCount: number;
  onUploadExcelFiles: (files: FileList) => Promise<void>;
  onSaveCurrentToLibrary: () => Promise<void>;
  onImportFindingsAsCarryOver: (
    item: SavedExcelLibraryItem,
    selectedRows: ParsedExcelFinding['row'][],
  ) => void;
  onOpenAsDraft: (item: SavedExcelLibraryItem) => void;
  onDeleteItem: (item: SavedExcelLibraryItem) => void;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatSavedDate(ts: number): string {
  const d = new Date(ts);
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yyyy = d.getFullYear();
  return `${dd}.${mm}.${yyyy} ${formatTimestampTime(ts)}`;
}

export const ExcelLibraryView: React.FC<ExcelLibraryViewProps> = ({
  items,
  isLoading,
  isSavingCurrent,
  currentReportFindingCount,
  onUploadExcelFiles,
  onSaveCurrentToLibrary,
  onImportFindingsAsCarryOver,
  onOpenAsDraft,
  onDeleteItem,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [sourceFilter, setSourceFilter] = useState<'all' | ExcelLibrarySource>('all');
  const [expandedItemId, setExpandedItemId] = useState<string | null>(null);
  const [selectedFindingMap, setSelectedFindingMap] = useState<Record<string, Set<string>>>({});
  const [isUploading, setIsUploading] = useState(false);

  const totalBytes = useMemo(
    () => items.reduce((acc, item) => acc + item.fileSizeBytes, 0),
    [items],
  );

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return items.filter((item) => {
      if (sourceFilter !== 'all' && item.source !== sourceFilter) return false;
      if (!q) return true;
      const inMeta =
        item.fileName.toLowerCase().includes(q) ||
        (item.factoryLabel ?? '').toLowerCase().includes(q) ||
        (item.inspectionDateText ?? '').toLowerCase().includes(q) ||
        item.sheetName.toLowerCase().includes(q);
      if (inMeta) return true;
      return item.findings.some(
        (f) =>
          f.row.details.toLowerCase().includes(q) ||
          f.row.area.toLowerCase().includes(q) ||
          f.row.category.toLowerCase().includes(q),
      );
    });
  }, [items, searchQuery, sourceFilter]);

  const handleFilesChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    setIsUploading(true);
    try {
      await onUploadExcelFiles(files);
    } finally {
      setIsUploading(false);
      e.target.value = '';
    }
  };

  const getSelectedSet = (item: SavedExcelLibraryItem): Set<string> => {
    if (selectedFindingMap[item.id]) return selectedFindingMap[item.id];
    return new Set(item.findings.map((f) => f.id));
  };

  const toggleFindingSelection = (item: SavedExcelLibraryItem, findingId: string) => {
    setSelectedFindingMap((prev) => {
      const current = new Set(prev[item.id] ?? item.findings.map((f) => f.id));
      if (current.has(findingId)) current.delete(findingId);
      else current.add(findingId);
      return { ...prev, [item.id]: current };
    });
  };

  const toggleSelectAllForItem = (item: SavedExcelLibraryItem) => {
    const current = getSelectedSet(item);
    setSelectedFindingMap((prev) => ({
      ...prev,
      [item.id]:
        current.size === item.findings.length
          ? new Set()
          : new Set(item.findings.map((f) => f.id)),
    }));
  };

  return (
    <div className="space-y-4">
      {/* Header & Actions */}
      <div className="flex flex-col gap-3 rounded-lg border border-slate-200 bg-white p-3.5 sm:p-4 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="flex items-center gap-2 text-base font-bold text-slate-900 dark:text-slate-100">
              <FolderArchive className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />
              <span>Thư viện file Excel (.xlsx)</span>
              <span className="font-mono-tabular rounded bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                {items.length} file · {formatBytes(totalBytes)}
              </span>
            </h1>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Lưu trữ ngoại tuyến (IndexedDB) các file Excel đã nhập hoặc đã xuất để xem lại, tải về hoặc chuyển tiếp lỗi tồn đọng sang tuần sau.
            </p>
          </div>

          <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              className="hidden"
              onChange={(e) => void handleFilesChange(e)}
            />
            <button
              type="button"
              disabled={isUploading}
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-md bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60 sm:flex-initial dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white"
            >
              <Upload className="h-3.5 w-3.5" />
              {isUploading ? 'Đang lưu file...' : 'Tải lên file .xlsx cũ'}
            </button>
            <button
              type="button"
              disabled={isSavingCurrent}
              onClick={() => void onSaveCurrentToLibrary()}
              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-md border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-60 sm:flex-initial dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
              title="Lưu bản Excel của biên bản đang soạn hiện tại vào Thư viện"
            >
              <Save className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
              {isSavingCurrent
                ? 'Đang lưu...'
                : `Lưu biên bản hiện tại (${currentReportFindingCount} lỗi)`}
            </button>
          </div>
        </div>

        {/* Search & Filter Row */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 border-t border-slate-100 pt-3 dark:border-slate-800">
          <div className="relative min-w-[220px] flex-1 sm:max-w-sm">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Tìm tên file, nhà máy, ngày, nội dung lỗi..."
              className="w-full rounded-md border border-slate-300 bg-white py-1.5 pr-3 pl-8 text-xs text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:border-slate-400"
            />
          </div>

          <div className="flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 p-0.5 text-xs dark:border-slate-800 dark:bg-slate-950">
            {[
              { id: 'all' as const, label: `Tất cả (${items.length})` },
              {
                id: 'imported' as const,
                label: `Đã nhập (${items.filter((i) => i.source === 'imported').length})`,
              },
              {
                id: 'exported' as const,
                label: `Đã xuất (${items.filter((i) => i.source === 'exported').length})`,
              },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSourceFilter(tab.id)}
                className={`rounded px-2.5 py-1 font-medium transition-colors ${
                  sourceFilter === tab.id
                    ? 'bg-white text-slate-900 shadow-2xs dark:bg-slate-800 dark:text-slate-100'
                    : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Empty or Loading State */}
      {isLoading ? (
        <div className="rounded-lg border border-slate-200 bg-white py-14 text-center text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
          Đang tải thư viện file Excel...
        </div>
      ) : filteredItems.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-slate-300 bg-white px-4 py-14 text-center dark:border-slate-700 dark:bg-slate-900">
          <FileSpreadsheet className="mb-2.5 h-10 w-10 text-slate-400 dark:text-slate-500" />
          <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
            {items.length === 0
              ? 'Thư viện chưa có file Excel nào'
              : 'Không tìm thấy file phù hợp với bộ lọc'}
          </p>
          <p className="mt-1 max-w-md text-xs text-slate-500 dark:text-slate-400">
            {items.length === 0
              ? 'Hãy tải lên các file báo cáo .xlsx cũ từ máy tính/điện thoại hoặc lưu trực tiếp biên bản hiện tại để sử dụng ngoại tuyến bất cứ lúc nào.'
              : 'Thử xóa từ khóa tìm kiếm hoặc chuyển sang tab "Tất cả".'}
          </p>
          {items.length === 0 && (
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="mt-4 inline-flex items-center gap-1.5 rounded-md bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white"
            >
              <Upload className="h-3.5 w-3.5" />
              Chọn file .xlsx để lưu ngay
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          {filteredItems.map((item) => {
            const isExpanded = expandedItemId === item.id;
            const selectedSet = getSelectedSet(item);
            const selectedRows = item.findings
              .filter((f) => selectedSet.has(f.id))
              .map((f) => f.row);

            return (
              <div
                key={item.id}
                className="overflow-hidden rounded-lg border border-slate-200 bg-white shadow-2xs dark:border-slate-800 dark:bg-slate-900"
              >
                {/* Item Header Row */}
                <div className="flex flex-col gap-3 p-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-4">
                  <div className="flex min-w-0 items-start gap-3">
                    <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-400">
                      <FileSpreadsheet className="h-5 w-5" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="truncate text-sm font-bold text-slate-900 dark:text-slate-100">
                          {item.fileName}
                        </span>
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                            item.source === 'exported'
                              ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300'
                              : 'bg-sky-100 text-sky-800 dark:bg-sky-950/70 dark:text-sky-300'
                          }`}
                        >
                          {item.source === 'exported' ? 'Đã xuất' : 'File cũ đã nhập'}
                        </span>
                      </div>

                      <div className="font-mono-tabular mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                        {item.factoryLabel && (
                          <span className="font-sans font-medium text-slate-700 dark:text-slate-300">
                            {item.factoryLabel}
                          </span>
                        )}
                        {item.inspectionDateText && <span>Ngày: {item.inspectionDateText}</span>}
                        <span>Sheet: {item.sheetName}</span>
                        <span>{item.findingCount} lỗi</span>
                        <span>{item.imageCount} ảnh</span>
                        <span>{formatBytes(item.fileSizeBytes)}</span>
                        <span>Lưu: {formatSavedDate(item.savedAt)}</span>
                      </div>
                    </div>
                  </div>

                  {/* Card Actions */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedItemId((prev) => (prev === item.id ? null : item.id))
                      }
                      className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                    >
                      {isExpanded ? (
                        <>
                          <ChevronUp className="h-3.5 w-3.5" />
                          Thu gọn
                        </>
                      ) : (
                        <>
                          <ChevronDown className="h-3.5 w-3.5" />
                          Xem ({item.findingCount})
                        </>
                      )}
                    </button>

                    {item.findingCount > 0 && (
                      <button
                        type="button"
                        onClick={() =>
                          onImportFindingsAsCarryOver(
                            item,
                            selectedRows.length > 0
                              ? selectedRows
                              : item.findings.map((f) => f.row),
                          )
                        }
                        className="inline-flex items-center gap-1 rounded border border-emerald-300 bg-emerald-50 px-2.5 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-300 dark:hover:bg-emerald-950"
                        title="Đưa các lỗi trong file này vào mục LỖI TỒN ĐỌNG của biên bản hiện tại"
                      >
                        <FolderInput className="h-3.5 w-3.5" />
                        Nhập tồn đọng (
                        {isExpanded && selectedRows.length > 0
                          ? selectedRows.length
                          : item.findingCount}
                        )
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => onOpenAsDraft(item)}
                      className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
                      title="Mở toàn bộ nội dung file này vào trình soạn thảo biên bản"
                    >
                      <FilePlus2 className="h-3.5 w-3.5" />
                      Mở thành biên bản
                    </button>

                    <button
                      type="button"
                      onClick={() => downloadLibraryExcelItem(item)}
                      className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                      title="Tải xuống file .xlsx gốc"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Tải .xlsx
                    </button>

                    <button
                      type="button"
                      onClick={() => onDeleteItem(item)}
                      className="inline-flex items-center justify-center rounded border border-slate-200 p-1.5 text-slate-400 hover:border-red-200 hover:bg-red-50 hover:text-red-600 dark:border-slate-800 dark:hover:border-red-900 dark:hover:bg-red-950/40 dark:hover:text-red-400"
                      title="Xóa file khỏi Thư viện"
                      aria-label="Xóa file khỏi Thư viện"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                {/* Expanded Findings Preview & Selection */}
                {isExpanded && (
                  <div className="border-t border-slate-200 bg-slate-50/70 p-3 sm:px-4 dark:border-slate-800 dark:bg-slate-950/50">
                    {item.findings.length === 0 ? (
                      <p className="py-4 text-center text-xs text-slate-500 dark:text-slate-400">
                        File Excel này không chứa dòng lỗi nào trong Sheet chính.
                      </p>
                    ) : (
                      <div className="space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <span className="text-slate-600 dark:text-slate-300">
                            Đã chọn <strong>{selectedSet.size}</strong> / {item.findings.length} lỗi
                          </span>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => toggleSelectAllForItem(item)}
                              className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                            >
                              {selectedSet.size === item.findings.length ? (
                                <>
                                  <CheckSquare className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />
                                  Bỏ chọn tất cả
                                </>
                              ) : (
                                <>
                                  <Square className="h-3 w-3" />
                                  Chọn tất cả
                                </>
                              )}
                            </button>
                            <button
                              type="button"
                              disabled={selectedRows.length === 0}
                              onClick={() => onImportFindingsAsCarryOver(item, selectedRows)}
                              className="inline-flex items-center gap-1 rounded bg-slate-900 px-3 py-1 text-[11px] font-semibold text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white"
                            >
                              <FolderInput className="h-3 w-3" />
                              Đưa {selectedRows.length} lỗi vào Lỗi tồn đọng
                            </button>
                          </div>
                        </div>

                        <div className="max-h-96 divide-y divide-slate-200 overflow-y-auto rounded-md border border-slate-200 bg-white dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900">
                          {item.findings.map((f) => {
                            const checked = selectedSet.has(f.id);
                            return (
                              <label
                                key={f.id}
                                className={`flex cursor-pointer items-start gap-2.5 p-2.5 transition-colors ${
                                  checked
                                    ? 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                                    : 'opacity-55 hover:opacity-85'
                                }`}
                              >
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() => toggleFindingSelection(item, f.id)}
                                  className="mt-1 h-4 w-4 rounded accent-slate-900 dark:accent-slate-100"
                                />
                                <div className="min-w-0 flex-1 space-y-0.5">
                                  <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                                    <span className="font-mono-tabular rounded bg-slate-100 px-1.5 py-0.5 font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                                      {f.sectionTitle}
                                    </span>
                                    {f.row.category && (
                                      <span className="font-semibold text-slate-900 dark:text-slate-100">
                                        {f.row.category}
                                      </span>
                                    )}
                                    {f.row.area && (
                                      <span className="text-slate-600 dark:text-slate-300">
                                        · {f.row.area}
                                      </span>
                                    )}
                                    {(f.row.owner || f.row.dueDate) && (
                                      <span className="text-slate-500 dark:text-slate-400">
                                        · {[f.row.owner, f.row.dueDate].filter(Boolean).join(' · ')}
                                      </span>
                                    )}
                                  </div>
                                  <p className="text-xs leading-relaxed text-slate-800 dark:text-slate-200">
                                    {f.row.details || '(Không có mô tả chi tiết)'}
                                  </p>
                                </div>
                                {f.row.images.length > 0 && (
                                  <div className="flex shrink-0 items-center gap-1">
                                    {f.row.images.map((im, idx) => (
                                      <img
                                        key={im.id}
                                        src={im.dataUrl}
                                        alt={`Ảnh ${idx + 1}`}
                                        className="h-11 w-11 rounded border border-slate-200 object-cover dark:border-slate-700"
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
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
