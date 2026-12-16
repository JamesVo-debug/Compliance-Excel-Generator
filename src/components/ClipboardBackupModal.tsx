import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ClipboardCopy,
  ClipboardPaste,
  Download,
  FileText,
  FolderOpen,
  HardDriveDownload,
  Images,
  Save,
  Upload,
  X,
} from 'lucide-react';
import { getFactoryOption } from '../data/presets';
import { InspectionReportDraft } from '../types/report';
import { formatIsoToDdMmYyyy } from '../utils/dateHelpers';
import { markPhotosSavedToAlbum } from '../utils/albumReminder';
import { saveImagesBatchToAlbum } from '../utils/imageHelpers';
import {
  buildClipboardBackupJson,
  parseClipboardBackupJson,
  shareOrDownloadJsonDraft,
} from '../utils/storage';

interface ClipboardBackupModalProps {
  isOpen: boolean;
  draft: InspectionReportDraft;
  onRestoreDraft: (restored: InspectionReportDraft) => void;
  onClose: () => void;
}

function formatBytesLabel(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const ClipboardBackupModal: React.FC<ClipboardBackupModalProps> = ({
  isOpen,
  draft,
  onRestoreDraft,
  onClose,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [activeTab, setActiveTab] = useState<'save' | 'load'>('save');
  const [feedback, setFeedback] = useState<string | null>(null);
  const [warning, setWarning] = useState<string | null>(null);
  const [isSavingAlbum, setIsSavingAlbum] = useState(false);

  const [pasteInput, setPasteInput] = useState('');
  const [pasteError, setPasteError] = useState<string | null>(null);
  const [parsedRestore, setParsedRestore] = useState<{
    draft: InspectionReportDraft;
    issueCount: number;
    imageCount: number;
  } | null>(null);
  const [isReadingClipboard, setIsReadingClipboard] = useState(false);

  const stats = useMemo(() => {
    if (!isOpen) return null;
    const full = buildClipboardBackupJson(draft, { textOnly: false });
    const lite = buildClipboardBackupJson(draft, { textOnly: true });
    return { full, lite };
  }, [isOpen, draft]);

  const allExportableImages = useMemo(() => {
    if (!isOpen) return [];
    const items: Array<{ dataUrl: string; filenameBase: string }> = [];
    let rowCounter = 0;
    for (const sec of draft.sections) {
      for (const row of sec.rows) {
        rowCounter += 1;
        row.images.forEach((im, idx) => {
          items.push({
            dataUrl: im.dataUrl,
            filenameBase: `Loi_${rowCounter}_${row.area || 'KiemTra'}_${idx + 1}`,
          });
        });
      }
    }
    if (draft.tourComposer && draft.tourComposer.images.length > 0) {
      draft.tourComposer.images.forEach((im, idx) => {
        items.push({
          dataUrl: im.dataUrl,
          filenameBase: `DangNhap_${draft.tourComposer?.area || 'HienTruong'}_${idx + 1}`,
        });
      });
    }
    return items;
  }, [isOpen, draft]);

  if (!isOpen || !stats) return null;

  const factoryLabel = getFactoryOption(draft.factoryId).label;
  const formattedDate = formatIsoToDdMmYyyy(draft.inspectionDateIso);

  const handleCopy = async (textOnly: boolean) => {
    setFeedback(null);
    setWarning(null);
    const payload = textOnly ? stats.lite : stats.full;
    try {
      await navigator.clipboard.writeText(payload.json);
      const sizeStr = formatBytesLabel(payload.sizeBytes);
      setFeedback(
        textOnly
          ? `Đã Quick Save bản nhẹ chỉ chữ (${sizeStr} · ${payload.issueCount} lỗi) vào Clipboard.`
          : `Đã Quick Save toàn bộ (${sizeStr} · ${payload.issueCount} lỗi, ${payload.imageCount} ảnh) vào Clipboard.`,
      );
      if (!textOnly && payload.sizeBytes > 4 * 1024 * 1024) {
        setWarning(
          'File Save khá nặng (>4 MB): trên iPhone pin yếu/RAM thấp, bạn nên bấm thêm "Save ra File lưu trữ" vào Tệp để tránh iOS xóa bộ nhớ tạm.',
        );
      }
    } catch {
      setWarning(
        'iPhone chặn chép thẳng vào bộ nhớ tạm. Hãy bấm "Save ra File lưu trữ" ở dưới để cất vào Tệp (Files) nhé.',
      );
    }
  };

  const handleShareSaveFile = async () => {
    setFeedback(null);
    setWarning(null);
    try {
      const mode = await shareOrDownloadJsonDraft(draft);
      setFeedback(
        mode === 'shared'
          ? 'Đã mở menu Chia sẻ — chọn "Lưu vào Tệp" (Save to Files) để cất File Save.'
          : 'Đã tải File Save về máy.',
      );
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') return;
      setWarning('Không thể tạo File Save lúc này.');
    }
  };

  const handleSaveAllToAlbum = async () => {
    if (allExportableImages.length === 0 || isSavingAlbum) return;
    setFeedback(null);
    setWarning(null);
    setIsSavingAlbum(true);
    try {
      const result = await saveImagesBatchToAlbum(allExportableImages);
      markPhotosSavedToAlbum();
      setFeedback(
        result.mode === 'shared'
          ? `Đã mở menu Chia sẻ cho ${result.count} ảnh — chọn "Lưu hình ảnh" để cất thẳng vào Album.`
          : `Đã tải ${result.count} ảnh (.jpg) vào thư mục Tải về trên máy.`,
      );
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') return;
      setWarning('Không thể xuất ảnh vào Album lúc này.');
    } finally {
      setIsSavingAlbum(false);
    }
  };

  const tryParseText = (raw: string) => {
    setPasteInput(raw);
    setPasteError(null);
    if (!raw.trim()) {
      setParsedRestore(null);
      return;
    }
    const res = parseClipboardBackupJson(raw);
    if (!res) {
      setParsedRestore(null);
      setPasteError(
        'Đoạn mã hoặc File Save chưa hợp lệ (hoặc bị cắt bớt do quá dài khi dán).',
      );
    } else {
      setParsedRestore(res);
    }
  };

  const handleReadFromClipboard = async () => {
    setIsReadingClipboard(true);
    setPasteError(null);
    try {
      const text = await navigator.clipboard.readText();
      if (!text.trim()) {
        setPasteError('Bộ nhớ tạm (Clipboard) hiện đang trống.');
        return;
      }
      tryParseText(text);
    } catch {
      setPasteError(
        'iPhone không cho đọc tự động. Hãy chạm vào ô bên dưới rồi chọn "Dán" (Paste) thủ công.',
      );
    } finally {
      setIsReadingClipboard(false);
    }
  };

  const handlePickSaveFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';
    try {
      const text = await file.text();
      tryParseText(text);
    } catch {
      setPasteError('Không thể đọc File Save đã chọn.');
    }
  };

  const handleConfirmRestore = () => {
    if (!parsedRestore) return;
    onRestoreDraft(parsedRestore.draft);
    setPasteInput('');
    setParsedRestore(null);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/75 p-0 backdrop-blur-xs sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Save và Load tiến độ"
      onClick={onClose}
    >
      <div
        className="flex max-h-[90dvh] w-full max-w-md flex-col overflow-hidden rounded-t-3xl border border-slate-200/80 bg-white shadow-2xl sm:rounded-2xl dark:border-slate-800 dark:bg-slate-900"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Sleek Header + Segmented Switcher */}
        <div className="shrink-0 border-b border-slate-200/80 px-5 pt-4 pb-3.5 dark:border-slate-800">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-900 text-white shadow-xs dark:bg-emerald-600">
                <Save className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-base font-bold tracking-tight text-slate-900 dark:text-slate-100">
                  Memory Card
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {factoryLabel} · {formattedDate}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={onClose}
              className="rounded-xl p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
              aria-label="Đóng"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {/* Segmented Mode Control */}
          <div className="mt-3.5 grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1 dark:bg-slate-950">
            <button
              type="button"
              onClick={() => {
                setActiveTab('save');
                setPasteError(null);
              }}
              className={`rounded-lg py-1.5 text-xs font-semibold transition-all ${
                activeTab === 'save'
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white'
                  : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              Save Game
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveTab('load');
                setFeedback(null);
                setWarning(null);
              }}
              className={`rounded-lg py-1.5 text-xs font-semibold transition-all ${
                activeTab === 'load'
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white'
                  : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              Load Game
            </button>
          </div>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          {activeTab === 'save' ? (
            <>
              {/* Compact Live Telemetry Strip */}
              <div className="grid grid-cols-3 divide-x divide-slate-200 rounded-2xl border border-slate-200/80 bg-slate-50/80 py-2.5 text-center dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-950/60">
                <div>
                  <div className="font-mono-tabular text-sm font-bold text-slate-900 dark:text-slate-100">
                    {stats.full.issueCount}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    Lỗi đã ghi
                  </div>
                </div>
                <div>
                  <div className="font-mono-tabular text-sm font-bold text-slate-900 dark:text-slate-100">
                    {allExportableImages.length}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    Ảnh hiện trường
                  </div>
                </div>
                <div>
                  <div className="font-mono-tabular text-sm font-bold text-slate-900 dark:text-slate-100">
                    {formatBytesLabel(stats.full.sizeBytes)}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    Dung lượng
                  </div>
                </div>
              </div>

              {/* Group 1: Save Progress (Text + Images / File Save) */}
              <div className="space-y-2">
                <div className="px-0.5 text-[11px] font-semibold tracking-wider text-slate-400 uppercase dark:text-slate-500">
                  Sao lưu tiến độ
                </div>

                {/* Primary Hero Action: Quick Save Full */}
                <button
                  type="button"
                  onClick={() => void handleCopy(false)}
                  className="group flex w-full items-center justify-between gap-3 rounded-2xl bg-slate-900 p-3.5 text-left text-white shadow-sm transition-all hover:bg-slate-800 active:scale-[0.99] dark:bg-emerald-600 dark:hover:bg-emerald-500"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/15">
                      <ClipboardCopy className="h-4 w-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-sm font-semibold">
                        Quick Save vào Clipboard
                      </div>
                      <div className="truncate text-[11px] text-slate-300 dark:text-emerald-100">
                        Chép toàn bộ chữ &amp; ảnh để dán lại khi cần
                      </div>
                    </div>
                  </div>
                  <span className="font-mono-tabular shrink-0 rounded-lg bg-white/15 px-2 py-1 text-[11px] font-semibold">
                    {formatBytesLabel(stats.full.sizeBytes)}
                  </span>
                </button>

                {/* Secondary Action: Save File to Files / Downloads */}
                <button
                  type="button"
                  onClick={() => void handleShareSaveFile()}
                  className="flex w-full items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-3.5 text-left transition-colors hover:bg-slate-50 active:scale-[0.99] dark:border-slate-800 dark:bg-slate-950/60 dark:hover:bg-slate-800/70"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600 dark:bg-emerald-950/80 dark:text-emerald-400">
                      <HardDriveDownload className="h-4 w-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        Save ra File lưu trữ
                      </div>
                      <div className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                        Lưu vào Tệp / Files (an toàn nhất trên iPhone)
                      </div>
                    </div>
                  </div>
                  <span className="shrink-0 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                    Tệp
                  </span>
                </button>

                {/* Tertiary Action: Lite Text-Only Quick Save */}
                <button
                  type="button"
                  onClick={() => void handleCopy(true)}
                  className="flex w-full items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-3.5 text-left transition-colors hover:bg-slate-50 active:scale-[0.99] dark:border-slate-800 dark:bg-slate-950/60 dark:hover:bg-slate-800/70"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                      <FileText className="h-4 w-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        Save nhẹ (Chỉ chữ)
                      </div>
                      <div className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                        Siêu nhẹ khi iPhone pin yếu / đầy RAM
                      </div>
                    </div>
                  </div>
                  <span className="font-mono-tabular shrink-0 rounded-lg bg-slate-100 px-2 py-1 text-[11px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                    {formatBytesLabel(stats.lite.sizeBytes)}
                  </span>
                </button>
              </div>

              {/* Group 2: Save Photos to Phone Album */}
              <div className="space-y-2">
                <div className="px-0.5 text-[11px] font-semibold tracking-wider text-slate-400 uppercase dark:text-slate-500">
                  Ảnh hiện trường
                </div>

                <button
                  type="button"
                  disabled={allExportableImages.length === 0 || isSavingAlbum}
                  onClick={() => void handleSaveAllToAlbum()}
                  className="flex w-full items-center justify-between gap-3 rounded-2xl border border-emerald-200 bg-emerald-50/70 p-3.5 text-left transition-colors hover:bg-emerald-100/70 disabled:cursor-not-allowed disabled:opacity-50 dark:border-emerald-900/70 dark:bg-emerald-950/40 dark:hover:bg-emerald-950/70"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-600 text-white">
                      <Images className="h-4 w-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-emerald-950 dark:text-emerald-100">
                        {isSavingAlbum
                          ? 'Đang chuẩn bị ảnh...'
                          : 'Lưu tất cả ảnh vào Album'}
                      </div>
                      <div className="truncate text-[11px] text-emerald-700 dark:text-emerald-300">
                        {allExportableImages.length > 0
                          ? `Cất ${allExportableImages.length} ảnh vào Photos / Thư viện để phòng sập nguồn`
                          : 'Chưa có ảnh nào để lưu vào Album'}
                      </div>
                    </div>
                  </div>
                  <Download className="h-4 w-4 shrink-0 text-emerald-700 dark:text-emerald-400" />
                </button>
              </div>

              {feedback && (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/50 dark:text-emerald-300">
                  {feedback}
                </div>
              )}
              {warning && (
                <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/50 dark:text-amber-200">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span>{warning}</span>
                </div>
              )}
            </>
          ) : (
            <>
              {/* Load Game Tab */}
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    disabled={isReadingClipboard}
                    onClick={() => void handleReadFromClipboard()}
                    className="flex flex-col items-center justify-center gap-1.5 rounded-2xl bg-slate-900 px-3 py-3.5 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-slate-800 disabled:opacity-60 dark:bg-emerald-600 dark:hover:bg-emerald-500"
                  >
                    <ClipboardPaste className="h-5 w-5" />
                    <span>
                      {isReadingClipboard ? 'Đang đọc...' : 'Load từ Clipboard'}
                    </span>
                  </button>

                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".json,application/json"
                    className="hidden"
                    onChange={(e) => void handlePickSaveFile(e)}
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="flex flex-col items-center justify-center gap-1.5 rounded-2xl border border-slate-200 bg-white px-3 py-3.5 text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-100 dark:hover:bg-slate-800"
                  >
                    <FolderOpen className="h-5 w-5 text-slate-600 dark:text-slate-300" />
                    <span>Mở File Save</span>
                  </button>
                </div>

                <div>
                  <label className="mb-1.5 block text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                    Hoặc dán thủ công (khi iPhone hỏi quyền Dán)
                  </label>
                  <textarea
                    rows={4}
                    value={pasteInput}
                    onChange={(e) => tryParseText(e.target.value)}
                    placeholder='Chạm vào đây rồi chọn "Dán" (Paste) đoạn mã Save...'
                    className="font-mono-tabular w-full rounded-2xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-800 placeholder:font-sans placeholder:text-slate-400 focus:border-slate-900 focus:bg-white focus:outline-none dark:border-slate-800 dark:bg-slate-950 dark:text-slate-200"
                  />
                </div>

                {pasteError && (
                  <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-300">
                    {pasteError}
                  </div>
                )}

                {parsedRestore && (
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-300 bg-emerald-50 p-3.5 text-xs dark:border-emerald-900 dark:bg-emerald-950/50">
                    <div className="text-emerald-900 dark:text-emerald-200">
                      <div className="text-sm font-bold">
                        Tìm thấy: {parsedRestore.issueCount} lỗi ·{' '}
                        {parsedRestore.imageCount} ảnh
                      </div>
                      <div className="mt-0.5 text-[11px] opacity-85">
                        {getFactoryOption(parsedRestore.draft.factoryId).label} ·{' '}
                        {formatIsoToDdMmYyyy(parsedRestore.draft.inspectionDateIso)}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={handleConfirmRestore}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white shadow-xs hover:bg-emerald-700"
                    >
                      <Check className="h-3.5 w-3.5" />
                      Load ngay
                    </button>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
