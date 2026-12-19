import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, Undo2 } from 'lucide-react';
import { getAreaPresetsForFactory, getFactoryOption } from '../../data/presets';
import { isTightenedFactoryZones } from '../../data/factoryZones';
import { ComplianceDictionary } from '../../types/dictionary';
import {
  InspectionReportDraft,
  PhotoContributor,
  ReportLayoutMode,
  StagingPhoto,
} from '../../types/report';
import {
  PhotoSortMode,
  sortStagingPhotos,
  stagingPhotoToCroppedImage,
} from '../../utils/imageHelpers';
import {
  appendRows,
  attachImages,
  blankRow,
  buildQuickRows,
  detachPhoto,
  duplicateRow,
  editRow,
  fillBlanks,
  groupDraftRowsByArea,
  mergeDuplicateRows,
  moveRow,
  planTeamQuickReport,
  removeRow,
  reorderRowImage,
  replaceRowImage,
  splitRow,
  swapPhotos,
  togglePreAuditPriority,
  transferPhotoBetweenRows,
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
  onStageFiles: (
    files: FileList | File[],
    options?: { contributor?: PhotoContributor; preserveOrder?: boolean },
  ) => Promise<StagingPhoto[]>;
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
  complianceMatchCount?: number;
  onOpenCompliance?: () => void;
}

const STEPS: { id: Step; label: string }[] = [
  { id: 1, label: 'Ảnh và ghi chú' },
  { id: 2, label: 'Xem lại' },
  { id: 3, label: 'Tải Excel' },
];

export const QuickReportView: React.FC<QuickReportViewProps> = (props) => {
  const { draft, dictionary, onApply, onNotify, onOpenPhoto } = props;
  const rowCount = draft.sections.reduce((n, s) => n + s.rows.length, 0);
  const [step, setStep] = useState<Step>(() =>
    rowCount > 0 && !draft.quickNotes?.trim() && !draft.colleagueNotes?.trim() ? 2 : 1,
  );
  const [isBuilding, setIsBuilding] = useState(false);
  const factoryId = getFactoryOption(draft.factoryId).id;

  const unused = useMemo(() => unusedPhotos(draft), [draft.sections, draft.stagingPhotos]);
  const review = useMemo(
    () => reviewDraft(draft, dictionary),
    [draft.sections, draft.factoryId, draft.reviewedFlags, dictionary],
  );
  const planFor = useCallback(
    (selfNotes: string, colleagueNotes = '') =>
      planTeamQuickReport(selfNotes, colleagueNotes, {
        dictionary,
        factoryId,
        inspectionDateIso: draft.inspectionDateIso,
      }),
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

  const handleContinue = async (
    selfNotes: string,
    colleagueNotes: string,
    customAssignments?: Record<number, string[]>,
  ) => {
    const hasTypedNotes = Boolean(selfNotes.trim() || colleagueNotes.trim());
    if (!hasTypedNotes && unused.length === 0) {
      setStep(2);
      return;
    }
    const plan = planFor(selfNotes, colleagueNotes);
    const hasNotes = plan.groups.length > 0 || plan.checklistCount > 0;
    // Photos left over from an earlier round are offered in step 2 instead of becoming rows again
    if (!hasNotes && rowCount > 0) {
      setStep(2);
      return;
    }
    setIsBuilding(true);
    try {
      const { rows, checklistItems } = await buildQuickRows(plan, unused, customAssignments);
      if (rows.length === 0 && checklistItems.length === 0) {
        onNotify('Chưa tìm thấy lỗi nào trong ghi chú');
        return;
      }
      onApply('Thêm ảnh và ghi chú', (d) => ({
        ...appendRows(d, rows, checklistItems),
        quickNotes: undefined,
        colleagueNotes: undefined,
      }));
      if (checklistItems.length > 0) {
        onNotify(
          `Đã đưa ${checklistItems.length} lỗi @ vào cả Bảng lỗi & Danh mục kiểm tra`,
          { canUndo: true },
        );
      }
      if (rows.length > 0) setStep(2);
    } catch (err) {
      onNotify(friendlyError('Xếp báo cáo', err, 'Chưa xếp được báo cáo, vui lòng thử lại'));
    } finally {
      setIsBuilding(false);
    }
  };

  const attach = async (rowId: string, photos: StagingPhoto[], replaceImageId?: string) => {
    if (photos.length === 0) return;
    try {
      const images = await Promise.all(photos.map(stagingPhotoToCroppedImage));
      if (replaceImageId && images[0]) {
        onApply('Thay ảnh', replaceRowImage(rowId, replaceImageId, images[0]));
      } else {
        onApply('Thêm ảnh', attachImages(rowId, images));
      }
    } catch (err) {
      onNotify(friendlyError('Thêm ảnh vào dòng', err, 'Chưa thêm được ảnh, vui lòng thử lại'));
    }
  };

  const handleSortPhotos = (mode: PhotoSortMode) => {
    onApply('Sắp xếp ảnh', (d) => ({
      ...d,
      stagingPhotos: sortStagingPhotos(d.stagingPhotos, mode),
    }));
  };

  const handlers = useMemo<Omit<ReviewRowHandlers, 'onAddPhoto' | 'onJumpToRow'>>(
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
      onDropStagingPhoto: (rowId, photoId, replaceImageId) => {
        const photo = draft.stagingPhotos.find((p) => p.id === photoId);
        if (photo) void attach(rowId, [photo], replaceImageId);
      },
      onDropLocalFiles: (rowId, files) => {
        const targetRow = draft.sections.flatMap((s) => s.rows).find((r) => r.id === rowId);
        const room = Math.max(0, 3 - (targetRow?.images.length ?? 0));
        if (room === 0) {
          onNotify('Dòng này đã đủ tối đa 3 ảnh');
          return;
        }
        void props.onStageFiles(files.slice(0, room)).then((staged) => attach(rowId, staged));
      },
      onReorderPhoto: (rowId, fromIndex, toIndex) =>
        onApply('Đổi thứ tự ảnh', reorderRowImage(rowId, fromIndex, toIndex)),
      onTransferPhoto: (sourceRowId, imageId, targetRowId, mode, targetImageId) => {
        onApply(
          mode === 'swap' ? 'Hoán đổi ảnh' : mode === 'replace' ? 'Thay ảnh' : 'Chuyển ảnh giữa dòng',
          transferPhotoBetweenRows(sourceRowId, imageId, targetRowId, mode, targetImageId),
        );
        onNotify(
          mode === 'swap' ? 'Đã hoán đổi ảnh giữa 2 dòng' : 'Đã chuyển ảnh sang dòng mới',
          { canUndo: true },
        );
      },
      onTogglePreAudit: (rowId) => {
        const row = draft.sections.flatMap((s) => s.rows).find((r) => r.id === rowId);
        const willBeOn = !row?.isPreAuditPriority;
        onApply(
          willBeOn ? 'Đánh dấu @ Trước Audit' : 'Bỏ @ Trước Audit',
          togglePreAuditPriority(rowId),
        );
        onNotify(
          willBeOn
            ? 'Đã ghim @ Trước Audit và đồng bộ sang Danh mục kiểm tra'
            : 'Đã bỏ đánh dấu @ Trước Audit',
          { canUndo: true },
        );
      },
      onMergeDuplicate: (targetRowId, duplicateRowId, options) => {
        onApply(
          options?.keepEmptyShell ? 'Chuyển ảnh & giữ vỏ thẻ' : 'Gộp lỗi trùng',
          mergeDuplicateRows(targetRowId, duplicateRowId, options),
        );
        onNotify(
          options?.keepEmptyShell
            ? 'Đã chuyển ảnh sang thẻ đích và giữ lại vỏ thẻ để gắn ảnh khác'
            : 'Đã gộp ảnh (tối đa 3) & giữ cả 2 mô tả',
          { canUndo: true },
        );
      },
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [dictionary, draft.stagingPhotos, draft.sections, onApply, onNotify, onOpenPhoto],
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
          colleagueNotes={draft.colleagueNotes ?? ''}
          photos={unused}
          existingCount={rowCount}
          uploadProgress={props.uploadProgress}
          failedPhotos={props.failedPhotos}
          isBuilding={isBuilding}
          planFor={planFor}
          onChangeDate={(inspectionDateIso) => onApply(null, (d) => ({ ...d, inspectionDateIso }))}
          onChangeFactory={props.onChangeFactory}
          onChangeNotes={(quickNotes) => onApply(null, (d) => ({ ...d, quickNotes }))}
          onChangeColleagueNotes={(colleagueNotes) =>
            onApply(null, (d) => ({ ...d, colleagueNotes }))
          }
          onAddPhotos={(files, options) => void props.onStageFiles(files, options)}
          onSortPhotos={handleSortPhotos}
          onRetryPhotos={() => void props.onStageFiles(props.failedPhotos)}
          onDismissFailed={props.onDismissFailed}
          onRemovePhoto={(id) => {
            onApply('Bỏ ảnh', (d) => ({
              ...d,
              stagingPhotos: d.stagingPhotos.filter((p) => p.id !== id),
            }));
            onNotify('Đã bỏ ảnh', { canUndo: true });
          }}
          onSetPhotoContributor={(id, contributor) =>
            onApply('Đổi nhãn ảnh', (d) => ({
              ...d,
              stagingPhotos: d.stagingPhotos.map((p) =>
                p.id === id ? { ...p, contributor } : p,
              ),
            }))
          }
          onSwapPhotos={(idA, idB) => onApply('Đổi thứ tự ảnh', swapPhotos(idA, idB))}
          onContinue={(selfNotes, colNotes, customAssignments) =>
            void handleContinue(selfNotes, colNotes, customAssignments)
          }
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
          onUploadMorePhotos={(files) => void props.onStageFiles(files)}
          onPhotosToRows={() =>
            void buildQuickRows(planFor(''), unused).then(({ rows }) =>
              onApply('Thêm ảnh thành dòng', (d) => appendRows(d, rows)),
            )
          }
          onSpawnRowFromPhoto={(photoId) => {
            const targetPhoto = draft.stagingPhotos.find((p) => p.id === photoId);
            if (!targetPhoto) return;
            void buildQuickRows(planFor(''), [targetPhoto]).then(({ rows }) => {
              if (rows.length > 0) {
                onApply('Tạo thẻ mới từ ảnh', (d) => appendRows(d, rows));
                onNotify('Đã tạo 1 thẻ lỗi mới từ ảnh', { canUndo: true });
              }
            });
          }}
          onQuickAttachStagingPhoto={(rowId, photo) => void attach(rowId, [photo])}
          onAddRow={() => onApply('Thêm dòng', (d) => appendRows(d, [blankRow()]))}
          onGroupByArea={() => {
            onApply('Gom theo khu vực', groupDraftRowsByArea);
            onNotify('Đã xếp các lỗi cùng khu vực đứng cạnh nhau', { canUndo: true });
          }}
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
          complianceMatchCount={props.complianceMatchCount}
          onOpenCompliance={props.onOpenCompliance}
        />
      )}
    </div>
  );
};
