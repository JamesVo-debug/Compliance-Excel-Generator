import React, { useState, useSyncExternalStore } from 'react';
import { InspectionReportDraft } from '../types/report';
import { formatTimestampTime } from '../utils/dateHelpers';
import { getTechLog, subscribeTechLog } from '../utils/techLog';

interface TechnicalDetailsProps {
  draft: InspectionReportDraft;
  onExportSave: () => void;
  onImportSave: () => void;
  onZaloTest: () => void;
}

const ACTION =
  'min-h-10 rounded-lg border border-slate-300 px-3 text-sm font-medium hover:bg-slate-100 dark:border-slate-600 dark:hover:bg-slate-800';

/** The one place where raw errors, original notes and support tools live. Collapsed by default. */
export const TechnicalDetails: React.FC<TechnicalDetailsProps> = ({
  draft,
  onExportSave,
  onImportSave,
  onZaloTest,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const log = useSyncExternalStore(subscribeTechLog, getTechLog);

  const buildText = () => {
    const rows = draft.sections.flatMap((s) => s.rows);
    const photos = rows.flatMap((r) => r.images);
    const notes = rows.flatMap((r) => (r.sourceNote ? [r.sourceNote] : []));
    return [
      `Layout: ${draft.reportLayoutMode ?? 'default'} · Factory: ${draft.factoryId ?? '-'} · Date: ${draft.inspectionDateIso}`,
      `Rows: ${rows.length} · Photos: ${photos.length} · Photo tray: ${draft.stagingPhotos.length}`,
      `Photo data: ${(photos.reduce((n, p) => n + p.dataUrl.length * 0.75, 0) / 1_048_576).toFixed(1)} MB`,
      `Browser: ${navigator.userAgent}`,
      '',
      `--- Log (${log.length}) ---`,
      ...log.map((e) => `${formatTimestampTime(e.at)} ${e.source}: ${e.message}`),
      '',
      `--- Ghi chú gốc (${notes.length}) ---`,
      ...notes,
    ].join('\n');
  };

  return (
    <details
      className="mt-8 rounded-xl border border-slate-200 bg-white px-4 py-3 text-slate-700 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300"
      onToggle={(e) => setIsOpen(e.currentTarget.open)}
    >
      <summary className="cursor-pointer text-sm font-medium">Chi tiết kỹ thuật</summary>
      {isOpen && (
        <div className="mt-3 space-y-3">
          <pre className="max-h-80 overflow-auto rounded-lg bg-slate-100 p-3 text-xs whitespace-pre-wrap dark:bg-slate-950">
            {buildText()}
          </pre>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className={ACTION}
              onClick={() =>
                void navigator.clipboard.writeText(buildText()).then(
                  () => setCopied(true),
                  () => setCopied(false),
                )
              }
            >
              {copied ? 'Đã chép' : 'Chép để gửi người hỗ trợ'}
            </button>
            <button type="button" className={ACTION} onClick={onExportSave}>
              Tải dữ liệu thô (JSON)
            </button>
            <button type="button" className={ACTION} onClick={onImportSave}>
              Mở dữ liệu thô (JSON)
            </button>
            <button type="button" className={ACTION} onClick={onZaloTest}>
              Tạo file thử cho Zalo
            </button>
          </div>
        </div>
      )}
    </details>
  );
};
