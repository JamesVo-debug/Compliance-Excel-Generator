import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ClipboardCopy,
  ClipboardPaste,
  Save,
  Share2,
  Upload,
  X,
} from 'lucide-react';
import { getFactoryOption } from '../data/presets';
import { InspectionReportDraft } from '../types/report';
import { formatIsoToDdMmYyyy } from '../utils/dateHelpers';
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
  const [copyFeedback, setCopyFeedback] = useState<string | null>(null);
  const [copyWarning, setCopyWarning] = useState<string | null>(null);
  const [pasteInput, setPasteInput] = useState('');
  const [pasteError, setPasteError] = useState<string | null>(null);
  const [parsedRestore, setParsedRestore] = useState<{
    draft: InspectionReportDraft;
    issueCount: number;
    imageCount: number;
  } | null>(null);
  const [isReadingClipboard, setIsReadingClipboard] = useState(false);

  const stats = useMemo(() => {
    const full = buildClipboardBackupJson(draft, { textOnly: false });
    const lite = buildClipboardBackupJson(draft, { textOnly: true });
    return { full, lite };
  }, [draft]);

  if (!isOpen) return null;

  const handleCopy = async (textOnly: boolean) => {
    setCopyFeedback(null);
    setCopyWarning(null);
    const payload = textOnly ? stats.lite : stats.full;
    try {
      await navigator.clipboard.writeText(payload.json);
      const sizeStr = formatBytesLabel(payload.sizeBytes);
      setCopyFeedback(
        textOnly
          ? `Đã Quick Save bản nhẹ chỉ chữ (${sizeStr} · ${payload.issueCount} lỗi) vào bộ nhớ tạm (Clipboard).`
          : `Đã Quick Save toàn bộ (${sizeStr} · ${payload.issueCount} lỗi, ${payload.imageCount} ảnh) vào bộ nhớ tạm (Clipboard).`,
      );
      if (!textOnly && payload.sizeBytes > 4 * 1024 * 1024) {
        setCopyWarning(
          'File Save khá nặng (>4 MB): trên iPhone pin yếu/RAM thấp, bạn nên bấm thêm "Save ra File lưu trữ" vào Tệp để tránh iOS xóa bộ nhớ tạm.',
        );
      }
    } catch {
      setCopyWarning(
        'iPhone chặn chép thẳng vào bộ nhớ tạm. Hãy bấm "Save ra File lưu trữ (Tệp / Files)" ở dưới để cất an toàn nhé.',
      );
    }
  };

  const handleShareJsonFile = async () => {
    setCopyFeedback(null);
    setCopyWarning(null);
    try {
      const mode = await shareOrDownloadJsonDraft(draft);
      setCopyFeedback(
        mode === 'shared'
          ? 'Đã mở menu Chia sẻ — chọn "Lưu vào Tệp" (Save to Files) để cất File Save.'
          : 'Đã tải File Save về máy.',
      );
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') return;
      setCopyWarning('Không thể tạo File Save lúc này.');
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

  const handlePickJsonFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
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
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/70 p-0 backdrop-blur-[1px] sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Save và Load tiến độ"
      onClick={onClose}
    >
      <div
        className="flex max-h-[90dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-2xl border border-slate-200 bg-white shadow-2xl sm:rounded-2xl dark:border-slate-700 dark:bg-slate-900"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between border-b border-slate-200 px-4 py-3.5 dark:border-slate-800">
          <div>
            <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-slate-100">
              <Save className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
              <span>Save &amp; Load Tiến Độ</span>
            </h3>
            <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
              Memory Card chống mất dữ liệu khi iPhone khóa màn hình / pin yếu
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
            aria-label="Đóng"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 space-y-4 overflow-y-auto p-4">
          {/* Section 1: Save / Copy */}
          <div className="space-y-2.5 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-950/50">
            <div className="flex items-center justify-between text-xs">
              <span className="font-bold text-slate-900 dark:text-slate-100">
                1. Save Game (Lưu tiến độ hiện tại)
              </span>
              <span className="font-mono-tabular text-[11px] text-slate-500 dark:text-slate-400">
                {stats.full.issueCount} lỗi · {stats.full.imageCount} ảnh ·{' '}
                {formatBytesLabel(stats.full.sizeBytes)}
              </span>
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => void handleCopy(false)}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-3 py-2.5 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white"
              >
                <Save className="h-3.5 w-3.5" />
                Quick Save · Full ảnh ({formatBytesLabel(stats.full.sizeBytes)})
              </button>

              <button
                type="button"
                onClick={() => void handleCopy(true)}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <ClipboardCopy className="h-3.5 w-3.5" />
                Save nhẹ · Chỉ chữ ({formatBytesLabel(stats.lite.sizeBytes)})
              </button>
            </div>

            <button
              type="button"
              onClick={() => void handleShareJsonFile()}
              className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-300 dark:hover:bg-emerald-950"
            >
              <Share2 className="h-3.5 w-3.5" />
              Save ra File lưu trữ (Tệp / Files — An toàn nhất)
            </button>

            {copyFeedback && (
              <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/50 dark:text-emerald-300">
                {copyFeedback}
              </div>
            )}
            {copyWarning && (
              <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/50 dark:text-amber-200">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>{copyWarning}</span>
              </div>
            )}
          </div>

          {/* Section 2: Paste / Restore */}
          <div className="space-y-2.5 rounded-xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900">
            <div className="text-xs font-bold text-slate-900 dark:text-slate-100">
              2. Load Game (Khôi phục tiến độ đã Save)
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={isReadingClipboard}
                onClick={() => void handleReadFromClipboard()}
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
              >
                <ClipboardPaste className="h-3.5 w-3.5" />
                {isReadingClipboard ? 'Đang đọc...' : 'Load từ Clipboard'}
              </button>

              <input
                ref={fileInputRef}
                type="file"
                accept=".json,application/json"
                className="hidden"
                onChange={(e) => void handlePickJsonFile(e)}
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
              >
                <Upload className="h-3.5 w-3.5" />
                Mở File Save
              </button>
            </div>

            <textarea
              rows={3}
              value={pasteInput}
              onChange={(e) => tryParseText(e.target.value)}
              placeholder='Hoặc chạm vào đây rồi bấm "Dán" (Paste) đoạn mã Save bạn vừa copy...'
              className="font-mono-tabular w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-xs text-slate-800 placeholder:font-sans placeholder:text-slate-400 focus:border-slate-900 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
            />

            {pasteError && (
              <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-300">
                {pasteError}
              </div>
            )}

            {parsedRestore && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-300 bg-emerald-50 p-3 text-xs dark:border-emerald-900 dark:bg-emerald-950/50">
                <div className="text-emerald-900 dark:text-emerald-200">
                  <div className="font-bold">
                    Tìm thấy dữ liệu Save: {parsedRestore.issueCount} lỗi ·{' '}
                    {parsedRestore.imageCount} ảnh
                  </div>
                  <div className="text-[11px] opacity-85">
                    {getFactoryOption(parsedRestore.draft.factoryId).label} · Ngày{' '}
                    {formatIsoToDdMmYyyy(parsedRestore.draft.inspectionDateIso)}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleConfirmRestore}
                  className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-emerald-700"
                >
                  <Check className="h-3.5 w-3.5" />
                  Load ngay
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
