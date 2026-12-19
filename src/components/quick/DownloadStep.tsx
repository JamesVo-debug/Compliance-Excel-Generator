import React, { useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  ClipboardCopy,
  Download,
  Eye,
  FilePlus2,
  Share2,
  ShieldCheck,
} from 'lucide-react';
import {
  getEffectiveReportLayoutMode,
  isDt2LayoutMode,
  REPORT_LAYOUT_OPTIONS,
} from '../../data/presets';
import { InspectionReportDraft, ReportLayoutMode } from '../../types/report';
import { getInspectionExcelFilename } from '../../utils/excelExport';
import { logTechnical } from '../../utils/techLog';
import { ExportNotice } from '../../utils/workbookSafety';
import { BigButton, cardClass, fieldClass } from './ui';

export interface ExportResult {
  filename: string;
  buffer: ArrayBuffer;
  notices: ExportNotice[];
}

interface DownloadStepProps {
  draft: InspectionReportDraft;
  rowsToCheck: number;
  unusedCount: number;
  isCopying: boolean;
  onExport: (
    customName: string,
    onProgress: (message: string) => void,
  ) => Promise<ExportResult | null>;
  onChangeLayout: (mode: ReportLayoutMode) => void;
  onToggleSummary: (on: boolean) => void;
  onBack: () => void;
  onOpenPreview: () => void;
  onCopyForEmail: () => void;
  onNewReport: () => void;
  complianceMatchCount?: number;
  onOpenCompliance?: () => void;
}

const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/** Phones can hand the file straight to Zalo or email; returns null where that is not offered. */
function shareableFile(result: ExportResult): File | null {
  try {
    const file = new File([result.buffer], result.filename, { type: XLSX_TYPE });
    return navigator.canShare?.({ files: [file] }) ? file : null;
  } catch {
    return null;
  }
}

export const DownloadStep: React.FC<DownloadStepProps> = (props) => {
  const { draft, rowsToCheck, unusedCount } = props;
  const defaultName = getInspectionExcelFilename(draft).replace(/\.xlsx$/, '');
  const [customName, setCustomName] = useState<string | null>(null);
  const [progress, setProgress] = useState<string | null>(null);
  const [result, setResult] = useState<ExportResult | null>(null);
  const [failed, setFailed] = useState(false);
  const layout = getEffectiveReportLayoutMode(draft);
  const rows = draft.sections.flatMap((s) => s.rows);
  const photoCount = rows.reduce((n, r) => n + r.images.length, 0);

  const run = async () => {
    setFailed(false);
    setResult(null);
    setProgress('Đang tạo báo cáo');
    const done = await props.onExport(customName ?? defaultName, setProgress);
    setProgress(null);
    setResult(done);
    setFailed(!done);
  };

  const file = result ? shareableFile(result) : null;
  const reminders = [
    rowsToCheck > 0 && `${rowsToCheck} dòng cần xem`,
    unusedCount > 0 && `${unusedCount} ảnh chưa dùng`,
  ].filter(Boolean);

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <div className={`${cardClass} space-y-6 p-5 sm:p-7`}>
        <p className="text-xl font-bold">
          {rows.length} lỗi, {photoCount} ảnh
        </p>

        {reminders.length > 0 && !result && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-400 bg-amber-50 px-4 py-3 text-amber-950 dark:bg-amber-950/40 dark:text-amber-100">
            <p className="text-base font-semibold">Còn {reminders.join(' và ')}</p>
            <BigButton onClick={props.onBack}>Xem lại</BigButton>
          </div>
        )}

        {(props.complianceMatchCount ?? 0) > 0 && props.onOpenCompliance && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-blue-300 bg-blue-50 px-4 py-3 text-blue-950 dark:border-blue-800 dark:bg-blue-950/40 dark:text-blue-100">
            <div className="flex items-center gap-2.5">
              <ShieldCheck className="h-5 w-5 shrink-0 text-blue-700 dark:text-blue-300" />
              <p className="text-sm font-semibold sm:text-base">
                Phát hiện {props.complianceMatchCount} việc giấy tờ / in ấn cho đội Compliance
              </p>
            </div>
            <BigButton onClick={props.onOpenCompliance}>Mở báo cáo Compliance</BigButton>
          </div>
        )}

        <label className="block">
          <span className="mb-1.5 block text-base font-semibold">Tên file</span>
          <input
            value={customName ?? defaultName}
            onChange={(e) => {
              setCustomName(e.target.value);
              setResult(null);
            }}
            onBlur={() => {
              if (!customName?.trim()) setCustomName(null);
            }}
            className={fieldClass()}
          />
        </label>

        <fieldset>
          <legend className="mb-2 text-base font-semibold">Kiểu trình bày</legend>
          <div className="grid gap-2.5 sm:grid-cols-2">
            {REPORT_LAYOUT_OPTIONS.map((opt) => (
              <label
                key={opt.id}
                className={`flex cursor-pointer gap-3 rounded-xl border-2 p-3.5 ${
                  layout === opt.id
                    ? 'border-emerald-700 bg-emerald-50 dark:border-emerald-500 dark:bg-emerald-950/40'
                    : 'border-slate-200 hover:border-slate-400 dark:border-slate-700'
                }`}
              >
                <input
                  type="radio"
                  name="quick-layout"
                  checked={layout === opt.id}
                  onChange={() => {
                    props.onChangeLayout(opt.id);
                    setResult(null);
                  }}
                  className="mt-1 h-5 w-5 shrink-0 accent-emerald-700"
                />
                <span>
                  <span className="block text-base font-semibold">{opt.label}</span>
                  <span className="block text-base text-slate-600 dark:text-slate-300">
                    {opt.description}
                  </span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>

        {!isDt2LayoutMode(layout) && (
          <label className="flex cursor-pointer items-center gap-3">
            <input
              type="checkbox"
              checked={draft.includeSummarySheets !== false}
              onChange={(e) => {
                props.onToggleSummary(e.target.checked);
                setResult(null);
              }}
              className="h-6 w-6 shrink-0 accent-emerald-700"
            />
            <span className="text-base">Kèm trang tổng hợp và danh sách để lọc</span>
          </label>
        )}

        {result ? (
          <div className="space-y-4 border-t border-slate-200 pt-5 dark:border-slate-800">
            <p
              role="status"
              className="flex items-start gap-2 text-xl font-bold text-emerald-800 dark:text-emerald-300"
            >
              <CheckCircle2 className="mt-0.5 h-6 w-6 shrink-0" />
              <span className="min-w-0 break-words">Đã tải {result.filename}</span>
            </p>
            {result.notices.length > 0 && (
              <ul className="space-y-1 rounded-xl border border-amber-400 bg-amber-50 px-4 py-3 text-base text-amber-950 dark:bg-amber-950/40 dark:text-amber-100">
                {result.notices.slice(0, 6).map((n, i) => (
                  <li key={i}>{n.message}</li>
                ))}
                {result.notices.length > 6 && <li>Và {result.notices.length - 6} mục khác.</li>}
              </ul>
            )}
            <div className="flex flex-wrap gap-3">
              {file && (
                <BigButton
                  kind="primary"
                  icon={<Share2 className="h-5 w-5" />}
                  onClick={() =>
                    void navigator
                      .share({ files: [file] })
                      .catch((err) => logTechnical('Chia sẻ file', err))
                  }
                >
                  Gửi file
                </BigButton>
              )}
              <BigButton onClick={() => void run()} icon={<Download className="h-5 w-5" />}>
                Tải lại
              </BigButton>
              <BigButton onClick={props.onNewReport} icon={<FilePlus2 className="h-5 w-5" />}>
                Báo cáo mới
              </BigButton>
            </div>
          </div>
        ) : (
          <div>
            <BigButton
              kind="primary"
              large
              disabled={progress !== null}
              onClick={() => void run()}
              icon={<Download className="h-6 w-6" />}
              className="w-full"
            >
              {progress ?? 'Tải báo cáo Excel'}
            </BigButton>
            {failed && (
              <p role="alert" className="mt-3 text-base font-semibold text-red-700 dark:text-red-300">
                Chưa tạo được file. Dữ liệu vẫn còn nguyên, vui lòng thử lại.
              </p>
            )}
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <BigButton kind="quiet" onClick={props.onBack} icon={<ArrowLeft className="h-5 w-5" />}>
          Quay lại
        </BigButton>
        <BigButton kind="quiet" onClick={props.onOpenPreview} icon={<Eye className="h-5 w-5" />}>
          Xem bản in
        </BigButton>
        <BigButton
          kind="quiet"
          disabled={props.isCopying}
          onClick={props.onCopyForEmail}
          icon={<ClipboardCopy className="h-5 w-5" />}
        >
          Chép bảng để dán vào email
        </BigButton>
      </div>
    </div>
  );
};
