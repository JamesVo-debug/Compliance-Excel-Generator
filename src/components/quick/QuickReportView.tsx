import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, Undo2 } from 'lucide-react';
import { getAreaPresetsForFactory, getFactoryOption } from '../../data/presets';
import { isTightenedFactoryZones } from '../../data/factoryZones';
import { ComplianceDictionary } from '../../types/dictionary';
import { InspectionReportDraft, ReportLayoutMode, StagingPhoto } from '../../types/report';
import { stagingPhotoToCroppedImage } from '../../utils/imageHelpers';
import {
  appendRows,
  attachImages,
  blankRow,
  buildQuickRows,
  detachPhoto,
  duplicateRow,
  editRow,
  fillBlanks,
  moveRow,
  planQuickReport,
  removeRow,
  splitRow,
  swapPhotos,
  unusedPhotos,
} from '../../utils/quickReport';
import { reviewDraft } from '../../utils/reviewFlags';
import { friendlyError } from '../../utils/techLog';
import { AddStep } from './AddStep';
import { DownloadStep, ExportResult } from './DownloadStep';
import { ReviewRowHandlers } from './ReviewRow';
import { ReviewStep } from './ReviewStep';
import { BigButton } from './ui';

type Step = 1 | 2 | 3;

interface QuickReportViewProps {
  draft: InspectionReportDraft;
  dictionary: ComplianceDictionary;
  uploadProgress: { done: number; total: number } | null;
  failedPhotos: File[];
  isCopying: boolean;
  /** What "Hoàn tác" would take back, or null when there is nothing. */
  undoLabel: string | null;
  /** A null label means the change needs no undo step (date, layout, notes while typing). */
  onApply: (
    label: string | null,
    update: (draft: InspectionReportDraft) => InspectionReportDraft,
  ) => void;
  onUndo: () => void;
  onNotify: (message: string, options?: { canUndo?: boolean }) => void;
  onStageFiles: (files: FileList | File[]) => Promise<StagingPhoto[]>;
  onDismissFailed: () => void;
  onChangeFactory: (id: string) => void;
  onChangeLayout: (mode: ReportLayoutMode) => void;
  onOpenPhoto: (rowId: string, index: number) => void;
  onExport: (
    customName: string,
    onProgress: (message: string) => void,
  ) => Promise<ExportResult | null>;
  onOpenPreview: () => void;
  onCopyForEmail: () => void;
  onNewReport: () => void;
}

const STEPS: { id: Step; label: string }[] = [
  { id: 1, label: 'Ảnh và ghi chú' },
  { id: 2, label: 'Xem lại' },
  { id: 3, label: 'Tải Excel' },
];

export const QuickReportView: React.FC<QuickReportViewProps> = (props) => {
  const { draft, dictionary, onApply, onNotify, onOpenPhoto } = props;
  const rowCount = draft.sections.reduce((n, s) => n + s.rows.length, 0);
  const [step, setStep] = useState<Step>(() => (rowCount > 0 && !draft.quickNotes?.trim() ? 2 : 1));
  const [isBuilding, setIsBuilding] = useState(false);
  const factoryId = getFactoryOption(draft.factoryId).id;

  const unused = useMemo(() => unusedPhotos(draft), [draft.sections, draft.stagingPhotos]);
  const review = useMemo(
    () => reviewDraft(draft, dictionary),
    [draft.sections, draft.factoryId, draft.reviewedFlags, dictionary],
  );
  const planFor = useCallback(
    (notes: string) =>
      planQuickReport(notes, { dictionary, factoryId, inspectionDateIso: draft.inspectionDateIso }),
    [dictionary, factoryId, draft.inspectionDateIso],
  );
  const areas = useMemo(
    () =>
      isTightenedFactoryZones(factoryId)
        ? getAreaPresetsForFactory(factoryId)
        : [...new Set([...getAreaPresetsForFactory(factoryId), ...dictionary.areas])],
    [factoryId, dictionary.areas],
  );

  // After "Hoàn tác" or "Báo cáo mới" there may be nothing left to review
  useEffect(() => {
    if (rowCount === 0) setStep(1);
  }, [rowCount]);

  const isFirstRender = useRef(true);
  useEffect(() => {
    if (!isFirstRender.current) window.scrollTo({ top: 0 });
    isFirstRender.current = false;
  }, [step]);

  const handleContinue = async (notes: string) => {
    if (!notes.trim() && unused.length === 0) {
      setStep(2);
      return;
    }
    const plan = planFor(notes);
    const hasNotes = plan.groups.length > 0 || plan.checklistCount > 0;
    // Photos left over from an earlier round are offered in step 2 instead of becoming rows again
    if (!hasNotes && rowCount > 0) {
      setStep(2);
      return;
    }
    setIsBuilding(true);
    try {
      const { rows, checklistItems } = await buildQuickRows(plan, unused);
      if (rows.length === 0 && checklistItems.length === 0) {
        onNotify('Chưa tìm thấy lỗi nào trong ghi chú');
        return;
      }
      onApply('Thêm ảnh và ghi chú', (d) => ({
        ...appendRows(d, rows, checklistItems),
        quickNotes: undefined,
      }));
      if (checklistItems.length > 0) {
        onNotify(`Đã thêm ${checklistItems.length} mục vào Danh mục kiểm tra`, { canUndo: true });
      }
      if (rows.length > 0) setStep(2);
    } catch (err) {
      onNotify(friendlyError('Xếp báo cáo', err, 'Chưa xếp được báo cáo, vui lòng thử lại'));
    } finally {
      setIsBuilding(false);
    }
  };

  const attach = async (rowId: string, photos: StagingPhoto[]) => {
    if (photos.length === 0) return;
    try {
      const images = await Promise.all(photos.map(stagingPhotoToCroppedImage));
      onApply('Thêm ảnh', attachImages(rowId, images));
    } catch (err) {
      onNotify(friendlyError('Thêm ảnh vào dòng', err, 'Chưa thêm được ảnh, vui lòng thử lại'));
    }
  };

  const handlers = useMemo<Omit<ReviewRowHandlers, 'onAddPhoto'>>(
    () => ({
      onEdit: (rowId, patch, label) => onApply(label, editRow(rowId, patch, dictionary)),
      onAction: (rowId, action) => {
        if (action === 'duplicate') onApply('Nhân đôi dòng', duplicateRow(rowId));
        else if (action === 'split') onApply('Tách dòng', splitRow(rowId));
        else if (action === 'up') onApply('Chuyển dòng', moveRow(rowId, -1));
        else if (action === 'down') onApply('Chuyển dòng', moveRow(rowId, 1));
        else if (action === 'remove') {
          onApply('Xóa dòng', removeRow(rowId));
          onNotify('Đã xóa dòng', { canUndo: true });
        } else {
          onApply('Dùng ghi chú gốc', (d) => {
            const row = d.sections.flatMap((s) => s.rows).find((r) => r.id === rowId);
            return row?.sourceNote
              ? editRow(rowId, { details: row.sourceNote }, dictionary)(d)
              : d;
          });
        }
      },
      onConfirmFlag: (key) =>
        onApply('Xác nhận', (d) => ({ ...d, reviewedFlags: [...(d.reviewedFlags ?? []), key] })),
      onRemovePhoto: (rowId, imageId) => onApply('Gỡ ảnh', detachPhoto(rowId, imageId)),
      onOpenPhoto,
    }),
    [dictionary, onApply, onNotify, onOpenPhoto],
  );

  return (
    <div className="pb-2 text-slate-900 dark:text-slate-100">
      <div className="mb-5 flex flex-wrap items-center gap-3">
        <nav aria-label="Các bước" className="w-full sm:w-auto sm:flex-1">
          <ol className="flex gap-2">
            {STEPS.map(({ id, label }) => {
              const isCurrent = step === id;
              const isDone = step > id;
              return (
                <li key={id} className="flex-1 sm:max-w-60">
                  <button
                    type="button"
                    aria-current={isCurrent ? 'step' : undefined}
                    disabled={id > 1 && rowCount === 0}
                    onClick={() => setStep(id)}
                    className={`flex min-h-14 w-full flex-col items-center justify-center gap-x-2.5 rounded-xl border-2 px-2 py-1.5 text-center leading-tight font-semibold sm:flex-row sm:justify-start sm:px-3 sm:text-left ${
                      isCurrent
                        ? 'border-emerald-700 bg-emerald-50 text-emerald-950 dark:border-emerald-500 dark:bg-emerald-950/50 dark:text-emerald-50'
                        : 'border-transparent bg-white text-slate-600 disabled:opacity-70 dark:bg-slate-900 dark:text-slate-300'
                    }`}
                  >
                    <span
                      className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-base font-bold ${
                        isCurrent || isDone
                          ? 'bg-emerald-700 text-white'
                          : 'bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-200'
                      }`}
                    >
                      {isDone ? <Check className="h-4 w-4" /> : id}
                    </span>
                    <span className="text-sm sm:text-base">{label}</span>
                  </button>
                </li>
              );
            })}
          </ol>
        </nav>
        <BigButton
          kind="quiet"
          disabled={!props.undoLabel}
          onClick={props.onUndo}
          title={props.undoLabel ?? undefined}
          icon={<Undo2 className="h-5 w-5" />}
        >
          Hoàn tác
        </BigButton>
      </div>

      {step === 1 && (
        <AddStep
          dateIso={draft.inspectionDateIso}
          factoryId={factoryId}
          notes={draft.quickNotes ?? ''}
          photos={unused}
          existingCount={rowCount}
          uploadProgress={props.uploadProgress}
          failedPhotos={props.failedPhotos}
          isBuilding={isBuilding}
          planFor={planFor}
          onChangeDate={(inspectionDateIso) => onApply(null, (d) => ({ ...d, inspectionDateIso }))}
          onChangeFactory={props.onChangeFactory}
          onChangeNotes={(quickNotes) => onApply(null, (d) => ({ ...d, quickNotes }))}
          onAddPhotos={(files) => void props.onStageFiles(files)}
          onRetryPhotos={() => void props.onStageFiles(props.failedPhotos)}
          onDismissFailed={props.onDismissFailed}
          onRemovePhoto={(id) => {
            onApply('Bỏ ảnh', (d) => ({
              ...d,
              stagingPhotos: d.stagingPhotos.filter((p) => p.id !== id),
            }));
            onNotify('Đã bỏ ảnh', { canUndo: true });
          }}
          onSwapPhotos={(idA, idB) => onApply('Đổi thứ tự ảnh', swapPhotos(idA, idB))}
          onContinue={(notes) => void handleContinue(notes)}
        />
      )}

      {step === 2 && (
        <ReviewStep
          draft={draft}
          review={review}
          unused={unused}
          areas={areas}
          categories={dictionary.categories}
          handlers={handlers}
          onAttachPhotos={(rowId, photos) => void attach(rowId, photos)}
          onUploadForRow={(rowId, files) =>
            void props.onStageFiles(files).then((staged) => attach(rowId, staged))
          }
          onPhotosToRows={() =>
            void buildQuickRows(planFor(''), unused).then(({ rows }) =>
              onApply('Thêm ảnh thành dòng', (d) => appendRows(d, rows)),
            )
          }
          onAddRow={() => onApply('Thêm dòng', (d) => appendRows(d, [blankRow()]))}
          onFillBlanks={(values) => {
            onApply('Điền nhanh', fillBlanks(values));
            onNotify('Đã điền vào các ô trống', { canUndo: true });
          }}
          onBack={() => setStep(1)}
          onContinue={() => setStep(3)}
        />
      )}

      {step === 3 && (
        <DownloadStep
          draft={draft}
          rowsToCheck={review.rowsToCheck}
          unusedCount={unused.length}
          isCopying={props.isCopying}
          onExport={props.onExport}
          onChangeLayout={props.onChangeLayout}
          onToggleSummary={(includeSummarySheets) =>
            onApply(null, (d) => ({ ...d, includeSummarySheets }))
          }
          onBack={() => setStep(2)}
          onOpenPreview={props.onOpenPreview}
          onCopyForEmail={props.onCopyForEmail}
          onNewReport={props.onNewReport}
        />
      )}
    </div>
  );
};
