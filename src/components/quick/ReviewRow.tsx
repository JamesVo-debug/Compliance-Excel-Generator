import React, { memo, useState } from 'react';
import {
  Check,
  Eye,
  GitMerge,
  GripVertical,
  ImagePlus,
  MoreHorizontal,
  Navigation,
  X,
} from 'lucide-react';
import { FindingRow } from '../../types/report';
import { toDdMmYyyy } from '../../utils/notePrep';
import { splitPieces } from '../../utils/quickReport';
import { ReviewField, ReviewFlag } from '../../utils/reviewFlags';
import { BigButton, fieldClass, GrowingText, useDelayedCommit } from './ui';

export type RowAction = 'duplicate' | 'split' | 'up' | 'down' | 'remove' | 'original';

export interface ReviewRowHandlers {
  onEdit: (rowId: string, patch: Partial<FindingRow>, label: string) => void;
  onAction: (rowId: string, action: RowAction) => void;
  onConfirmFlag: (key: string) => void;
  onAddPhoto: (rowId: string) => void;
  onRemovePhoto: (rowId: string, imageId: string) => void;
  onOpenPhoto: (rowId: string, index: number) => void;
  onDropStagingPhoto: (rowId: string, photoId: string, replaceImageId?: string) => void;
  onDropLocalFiles: (rowId: string, files: File[]) => void;
  onReorderPhoto: (rowId: string, fromIndex: number, toIndex: number) => void;
  onTransferPhoto: (
    sourceRowId: string,
    imageId: string,
    targetRowId: string,
    mode: 'move' | 'swap' | 'replace',
    targetImageId?: string,
  ) => void;
  onTogglePreAudit: (rowId: string) => void;
  onMergeDuplicate: (
    targetRowId: string,
    duplicateRowId: string,
    options?: { keepEmptyShell?: boolean },
  ) => void;
  onJumpToRow: (rowId: string) => void;
}

/** Shared by the header and every row, so columns line up on large screens. */
export const REVIEW_GRID =
  'xl:grid-cols-[3.5rem_10rem_minmax(8rem,1.1fr)_minmax(13rem,2.3fr)_8rem_minmax(7rem,0.9fr)_9.5rem_minmax(6.5rem,1fr)_3rem] xl:gap-x-2.5';

export const QUICK_STAGING_MIME = 'application/x-quick-staging-photo';
export const QUICK_ROW_IMAGE_MIME = 'application/x-quick-row-image';

const toIsoDate = (text: string) => {
  const ok = toDdMmYyyy(text);
  return ok ? ok.split('.').reverse().join('-') : '';
};

const Flags: React.FC<{
  rowId: string;
  flags: ReviewFlag[];
  onConfirm: (key: string) => void;
  onJumpToRow: (rowId: string) => void;
  onMergeDuplicate: ReviewRowHandlers['onMergeDuplicate'];
}> = ({ rowId, flags, onConfirm, onJumpToRow, onMergeDuplicate }) => (
  <>
    {flags.map((flag) => (
      <div
        key={flag.key}
        className="mt-1.5 flex flex-wrap items-center justify-between gap-x-2 gap-y-1 rounded-md bg-amber-100/80 px-2 py-1 text-xs font-semibold text-amber-950 dark:bg-amber-950/50 dark:text-amber-200"
      >
        <span>{flag.message}</span>
        <div className="flex flex-wrap items-center gap-1.5">
          {flag.code === 'duplicate' && flag.relatedRowId && flag.relatedRowNumber && (
            <>
              <button
                type="button"
                onClick={() => onJumpToRow(flag.relatedRowId!)}
                className="inline-flex min-h-7 items-center gap-1 rounded border border-slate-300 bg-white px-2 text-xs font-semibold text-slate-800 hover:bg-slate-100 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100"
              >
                <Navigation className="h-3 w-3" />
                Xem #{flag.relatedRowNumber}
              </button>
              <button
                type="button"
                onClick={() => onMergeDuplicate(flag.relatedRowId!, rowId)}
                className="inline-flex min-h-7 items-center gap-1 rounded bg-emerald-700 px-2 text-xs font-semibold text-white hover:bg-emerald-800 dark:bg-emerald-600"
                title={`Gộp ảnh (tối đa 3 góc) & giữ cả 2 mô tả vào dòng #${flag.relatedRowNumber}`}
              >
                <GitMerge className="h-3 w-3" />
                Gộp vào #{flag.relatedRowNumber}
              </button>
              <button
                type="button"
                onClick={() => onMergeDuplicate(flag.relatedRowId!, rowId, { keepEmptyShell: true })}
                className="inline-flex min-h-7 items-center gap-1 rounded border border-emerald-700 bg-white px-2 text-xs font-semibold text-emerald-900 hover:bg-emerald-50 dark:border-emerald-500 dark:bg-slate-800 dark:text-emerald-200"
                title={`Chuyển ảnh sang #${flag.relatedRowNumber} nhưng giữ lại thẻ trống ảnh này để gắn ảnh khác`}
              >
                Giữ vỏ thẻ
              </button>
            </>
          )}
          {flag.level === 'check' && (
            <button
              type="button"
              onClick={() => onConfirm(flag.key)}
              className="inline-flex min-h-7 items-center gap-1 rounded px-1.5 text-emerald-900 underline-offset-2 hover:underline dark:text-emerald-300"
            >
              <Check className="h-3.5 w-3.5" />
              {flag.code === 'duplicate' ? 'Không trùng' : 'Đúng rồi'}
            </button>
          )}
        </div>
      </div>
    ))}
  </>
);

const Cell: React.FC<{
  label: string;
  rowId: string;
  flags: ReviewFlag[];
  onConfirm: (key: string) => void;
  onJumpToRow: (rowId: string) => void;
  onMergeDuplicate: (targetRowId: string, duplicateRowId: string) => void;
  children: React.ReactNode;
}> = ({ label, rowId, flags, onConfirm, onJumpToRow, onMergeDuplicate, children }) => (
  <div role="cell" className="min-w-0">
    <span className="mb-1 block text-sm font-semibold text-slate-600 xl:sr-only dark:text-slate-300">
      {label}
    </span>
    {children}
    <Flags
      rowId={rowId}
      flags={flags}
      onConfirm={onConfirm}
      onJumpToRow={onJumpToRow}
      onMergeDuplicate={onMergeDuplicate}
    />
  </div>
);

const TextCell: React.FC<{
  label: string;
  value: string;
  marked?: boolean;
  list?: string;
  onCommit: (next: string) => void;
}> = ({ label, value, marked = false, list, onCommit }) => {
  const field = useDelayedCommit(value, onCommit);
  const shared = {
    'aria-label': label,
    value: field.text,
    onBlur: field.commit,
    className: fieldClass(marked),
  };
  return list ? (
    <input
      {...shared}
      list={list}
      title={field.text}
      onFocus={(e) => e.target.select()}
      onChange={(e) => field.change(e.target.value)}
    />
  ) : (
    <GrowingText {...shared} onChange={(e) => field.change(e.target.value)} />
  );
};

interface ReviewRowProps {
  row: FindingRow;
  number: number;
  isFirst: boolean;
  isLast: boolean;
  isHighlighted?: boolean;
  flags: ReviewFlag[] | undefined;
  categories: string[];
  handlers: ReviewRowHandlers;
}

const NO_FLAGS: ReviewFlag[] = [];

type PendingDropPrompt =
  | { kind: 'staging'; photoId: string; targetImageId?: string }
  | { kind: 'row'; sourceRowId: string; sourceRowNumber: number; imageId: string; targetImageId?: string };

export const ReviewRow = memo(function ReviewRow({
  row,
  number,
  isFirst,
  isLast,
  isHighlighted = false,
  flags = NO_FLAGS,
  categories,
  handlers,
}: ReviewRowProps) {
  const [showActions, setShowActions] = useState(false);
  const [isDragOverPhotoZone, setIsDragOverPhotoZone] = useState(false);
  const [dragOverSlotIdx, setDragOverSlotIdx] = useState<number | null>(null);
  const [pendingDrop, setPendingDrop] = useState<PendingDropPrompt | null>(null);

  const at = (field: ReviewField) => flags.filter((f) => f.field === field);
  const marked = (field: ReviewField) => flags.some((f) => f.field === field);
  const edit = (patch: Partial<FindingRow>, label: string) => handlers.onEdit(row.id, patch, label);
  const act = (action: RowAction) => {
    setShowActions(false);
    handlers.onAction(row.id, action);
  };
  const isoDate = toIsoDate(row.dueDate);
  const useDatePicker = !row.dueDate.trim() || Boolean(isoDate);
  const original = row.sourceNote?.trim();

  const canAcceptQuickDrag = (dt: DataTransfer) =>
    dt.types.includes(QUICK_STAGING_MIME) ||
    dt.types.includes(QUICK_ROW_IMAGE_MIME) ||
    dt.types.includes('Files');

  const handlePhotoZoneDrop = (e: React.DragEvent, targetSlotIdx?: number) => {
    const stagingRaw = e.dataTransfer.getData(QUICK_STAGING_MIME);
    const rowImgRaw = e.dataTransfer.getData(QUICK_ROW_IMAGE_MIME);
    const hasFiles = e.dataTransfer.files && e.dataTransfer.files.length > 0;
    if (!stagingRaw && !rowImgRaw && !hasFiles) return;

    e.preventDefault();
    e.stopPropagation();
    setIsDragOverPhotoZone(false);
    setDragOverSlotIdx(null);

    if (rowImgRaw) {
      try {
        const payload = JSON.parse(rowImgRaw) as {
          rowId: string;
          imageId: string;
          index: number;
          rowNumber: number;
        };
        if (payload.rowId === row.id) {
          if (targetSlotIdx !== undefined && targetSlotIdx !== payload.index) {
            handlers.onReorderPhoto(row.id, payload.index, targetSlotIdx);
          }
          return;
        }
        const targetImg = targetSlotIdx !== undefined ? row.images[targetSlotIdx] : undefined;
        if (row.images.length < 3 && !targetImg) {
          handlers.onTransferPhoto(payload.rowId, payload.imageId, row.id, 'move');
          return;
        }
        if (row.images.length < 3) {
          // Dropped while < 3 photos: append right away so multi-angle merging is 1 motion
          handlers.onTransferPhoto(payload.rowId, payload.imageId, row.id, 'move');
          return;
        }
        setPendingDrop({
          kind: 'row',
          sourceRowId: payload.rowId,
          sourceRowNumber: payload.rowNumber,
          imageId: payload.imageId,
          targetImageId: targetImg?.id,
        });
      } catch {
        // ignore invalid payload
      }
      return;
    }

    if (stagingRaw) {
      try {
        const payload = JSON.parse(stagingRaw) as { photoId: string };
        if (!payload.photoId) return;
        const targetImg = targetSlotIdx !== undefined ? row.images[targetSlotIdx] : undefined;
        if (row.images.length < 3) {
          handlers.onDropStagingPhoto(row.id, payload.photoId);
        } else {
          setPendingDrop({
            kind: 'staging',
            photoId: payload.photoId,
            targetImageId: targetImg?.id ?? row.images[0]?.id,
          });
        }
      } catch {
        // ignore invalid payload
      }
      return;
    }

    if (hasFiles) {
      handlers.onDropLocalFiles(row.id, Array.from(e.dataTransfer.files));
    }
  };

  return (
    <div
      id={`review-row-${row.id}`}
      role="row"
      aria-label={`Lỗi ${number}`}
      style={{ contentVisibility: 'auto', containIntrinsicSize: 'auto 8.5rem' }}
      onDragOver={(e) => {
        if (!canAcceptQuickDrag(e.dataTransfer)) return;
        e.preventDefault();
        setIsDragOverPhotoZone(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
          setIsDragOverPhotoZone(false);
          setDragOverSlotIdx(null);
        }
      }}
      onDrop={(e) => handlePhotoZoneDrop(e)}
      className={`grid gap-3 border-l-4 px-3 py-4 transition-colors sm:grid-cols-2 xl:py-2.5 ${REVIEW_GRID} ${
        isDragOverPhotoZone
          ? 'border-l-emerald-600 bg-emerald-50/70 ring-2 ring-inset ring-emerald-500 dark:bg-emerald-950/35'
          : isHighlighted
            ? 'border-l-emerald-600 bg-emerald-50/80 ring-2 ring-inset ring-emerald-600 dark:bg-emerald-950/40'
            : row.isPreAuditPriority
              ? 'border-l-red-500 bg-red-50/25 dark:bg-red-950/15'
              : flags.length > 0
                ? 'border-l-amber-500 bg-amber-50/60 dark:bg-amber-950/20'
                : 'border-l-transparent'
      }`}
    >
      {/* Row # + Pre-Audit @ badge + Contributor pill */}
      <div
        role="cell"
        className="col-span-full flex flex-wrap items-center gap-1.5 text-base font-bold text-slate-700 xl:col-span-1 xl:flex-col xl:items-start xl:pt-2 dark:text-slate-200"
      >
        <span className="font-mono-tabular">{number}</span>
        <button
          type="button"
          onClick={() => handlers.onTogglePreAudit(row.id)}
          aria-pressed={Boolean(row.isPreAuditPriority)}
          title="Đánh dấu @ Trước ngày Audit (hiện cả trong Bảng lỗi lẫn Danh mục kiểm tra)"
          className={`rounded border px-1.5 py-0.5 text-[11px] font-bold transition-colors ${
            row.isPreAuditPriority
              ? 'border-red-400 bg-red-600 text-white dark:border-red-500 dark:bg-red-600'
              : 'border-slate-300 bg-white text-slate-500 hover:border-slate-400 hover:text-slate-800 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-400'
          }`}
        >
          @
        </button>
        {row.contributor === 'colleague' && (
          <span
            title="Từ ghi chú / ảnh Zalo đồng nghiệp (NV A)"
            className="rounded bg-sky-100 px-1.5 py-0.5 text-[10px] font-bold text-sky-900 dark:bg-sky-950/70 dark:text-sky-200"
          >
            NV A
          </span>
        )}
      </div>

      {/* Photos Cell (Drag & drop target + intra-row reorder + preview zoom) */}
      <Cell
        label="Ảnh"
        rowId={row.id}
        flags={at('images')}
        onConfirm={handlers.onConfirmFlag}
        onJumpToRow={handlers.onJumpToRow}
        onMergeDuplicate={handlers.onMergeDuplicate}
      >
        <div
          className={`flex flex-wrap gap-2 rounded-lg transition-colors ${
            isDragOverPhotoZone ? 'p-1 ring-2 ring-dashed ring-emerald-600' : ''
          }`}
        >
          {row.images.map((im, i) => (
            <div
              key={im.id}
              draggable
              onDragStart={(e) => {
                e.dataTransfer.setData(
                  QUICK_ROW_IMAGE_MIME,
                  JSON.stringify({
                    rowId: row.id,
                    imageId: im.id,
                    index: i,
                    rowNumber: number,
                  }),
                );
                e.dataTransfer.effectAllowed = 'move';
              }}
              onDragOver={(e) => {
                if (!canAcceptQuickDrag(e.dataTransfer)) return;
                e.preventDefault();
                e.stopPropagation();
                setDragOverSlotIdx(i);
              }}
              onDrop={(e) => handlePhotoZoneDrop(e, i)}
              className={`group/thumb relative cursor-grab active:cursor-grabbing ${
                dragOverSlotIdx === i ? 'rounded-lg ring-2 ring-emerald-600' : ''
              }`}
            >
              <button
                type="button"
                aria-label={`Xem ảnh ${i + 1} của lỗi ${number}`}
                onClick={() => handlers.onOpenPhoto(row.id, i)}
                className="block overflow-hidden rounded-lg"
              >
                <img
                  src={im.dataUrl}
                  alt=""
                  loading="lazy"
                  decoding="async"
                  className={`bg-slate-100 object-cover transition-transform group-hover/thumb:scale-[1.03] dark:bg-slate-800 ${
                    row.images.length === 1 ? 'h-36 w-52 xl:h-24 xl:w-36' : 'h-22 w-22 xl:h-16 xl:w-16'
                  }`}
                />
              </button>
              <span className="font-mono-tabular pointer-events-none absolute top-1 left-1 inline-flex items-center gap-0.5 rounded bg-slate-900/75 px-1 text-[10px] font-bold text-white">
                <GripVertical className="h-2.5 w-2.5" />
                {i + 1}/{row.images.length}
              </span>
              {im.contributor === 'colleague' && (
                <span className="pointer-events-none absolute bottom-1 left-1 rounded bg-sky-700/90 px-1 text-[10px] font-bold text-white">
                  NV A
                </span>
              )}
              <button
                type="button"
                aria-label={`Phóng to ảnh ${i + 1}`}
                onClick={() => handlers.onOpenPhoto(row.id, i)}
                className="pointer-events-none absolute right-1 bottom-1 flex h-6 w-6 items-center justify-center rounded-full bg-slate-900/70 text-white opacity-0 transition-opacity group-hover/thumb:opacity-100"
              >
                <Eye className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                aria-label={`Gỡ ảnh ${i + 1} khỏi lỗi ${number}`}
                onClick={() => handlers.onRemovePhoto(row.id, im.id)}
                className="absolute top-0 right-0 flex h-8 w-8 items-start justify-end p-0.5"
              >
                <span className="flex h-5 w-5 items-center justify-center rounded-full bg-slate-900/80 text-white hover:bg-red-600">
                  <X className="h-3.5 w-3.5" />
                </span>
              </button>
            </div>
          ))}
          {row.images.length < 3 && (
            <button
              type="button"
              onClick={() => handlers.onAddPhoto(row.id)}
              aria-label={`Thêm ảnh cho lỗi ${number}`}
              className={`flex flex-col items-center justify-center gap-0.5 rounded-lg border-2 border-dashed border-slate-300 text-slate-600 hover:border-emerald-700 hover:text-emerald-800 dark:border-slate-600 dark:text-slate-300 ${
                row.images.length === 0 ? 'h-16 w-36 text-sm font-medium' : 'h-16 w-12 text-[11px]'
              }`}
              title="Bấm để chọn ảnh hoặc kéo ảnh từ Khay / dòng khác thả vào đây"
            >
              <ImagePlus className="h-4 w-4" />
              <span>{row.images.length === 0 ? 'Kéo / Chọn ảnh' : `${row.images.length}/3`}</span>
            </button>
          )}
        </div>

        {/* Inline Drop Resolution when row already has 3/3 images */}
        {pendingDrop && (
          <div className="mt-2 rounded-lg border border-slate-300 bg-white p-2 text-xs shadow-sm dark:border-slate-600 dark:bg-slate-900">
            <p className="mb-1.5 font-semibold text-slate-800 dark:text-slate-200">
              {pendingDrop.kind === 'row'
                ? `Dòng #${number} đã đủ 3/3 ảnh. Chọn cách xử lý ảnh từ #${pendingDrop.sourceRowNumber}:`
                : `Dòng #${number} đã đủ 3/3 ảnh. Chọn ảnh cần thay:`}
            </p>
            <div className="flex flex-wrap gap-1.5">
              {pendingDrop.kind === 'row' ? (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      handlers.onTransferPhoto(
                        pendingDrop.sourceRowId,
                        pendingDrop.imageId,
                        row.id,
                        'swap',
                        pendingDrop.targetImageId,
                      );
                      setPendingDrop(null);
                    }}
                    className="rounded bg-slate-900 px-2 py-1 font-semibold text-white dark:bg-slate-100 dark:text-slate-900"
                  >
                    Hoán đổi 2 ảnh
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      handlers.onTransferPhoto(
                        pendingDrop.sourceRowId,
                        pendingDrop.imageId,
                        row.id,
                        'replace',
                        pendingDrop.targetImageId,
                      );
                      setPendingDrop(null);
                    }}
                    className="rounded border border-slate-300 px-2 py-1 font-medium text-slate-800 dark:border-slate-600 dark:text-slate-200"
                  >
                    Thay ảnh này
                  </button>
                </>
              ) : (
                row.images.map((im, idx) => (
                  <button
                    key={im.id}
                    type="button"
                    onClick={() => {
                      handlers.onDropStagingPhoto(row.id, pendingDrop.photoId, im.id);
                      setPendingDrop(null);
                    }}
                    className="rounded border border-slate-300 px-2 py-1 font-semibold text-slate-800 hover:bg-slate-100 dark:border-slate-600 dark:text-slate-200"
                  >
                    Thay ảnh {idx + 1}
                  </button>
                ))
              )}
              <button
                type="button"
                onClick={() => setPendingDrop(null)}
                className="ml-auto px-1.5 py-1 text-slate-500 hover:text-slate-800 dark:text-slate-400"
              >
                Hủy
              </button>
            </div>
          </div>
        )}
      </Cell>

      <Cell
        label="Khu vực"
        rowId={row.id}
        flags={at('area')}
        onConfirm={handlers.onConfirmFlag}
        onJumpToRow={handlers.onJumpToRow}
        onMergeDuplicate={handlers.onMergeDuplicate}
      >
        <TextCell
          label={`Khu vực của lỗi ${number}`}
          value={row.area}
          marked={marked('area')}
          list="quick-areas"
          onCommit={(area) => edit({ area: area.trim() }, 'Sửa khu vực')}
        />
      </Cell>

      <Cell
        label="Mô tả"
        rowId={row.id}
        flags={at('details')}
        onConfirm={handlers.onConfirmFlag}
        onJumpToRow={handlers.onJumpToRow}
        onMergeDuplicate={handlers.onMergeDuplicate}
      >
        <TextCell
          label={`Mô tả lỗi ${number}`}
          value={row.details}
          marked={marked('details')}
          onCommit={(details) => edit({ details }, 'Sửa mô tả')}
        />
      </Cell>

      <Cell
        label="Phân loại"
        rowId={row.id}
        flags={at('category')}
        onConfirm={handlers.onConfirmFlag}
        onJumpToRow={handlers.onJumpToRow}
        onMergeDuplicate={handlers.onMergeDuplicate}
      >
        <select
          aria-label={`Phân loại lỗi ${number}`}
          value={row.category}
          onChange={(e) => edit({ category: e.target.value }, 'Đổi phân loại')}
          className={`${fieldClass(marked('category'))} !px-2`}
        >
          <option value="">Chọn</option>
          {(row.category && !categories.includes(row.category)
            ? [row.category, ...categories]
            : categories
          ).map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
      </Cell>

      <Cell
        label="Người thực hiện"
        rowId={row.id}
        flags={NO_FLAGS}
        onConfirm={handlers.onConfirmFlag}
        onJumpToRow={handlers.onJumpToRow}
        onMergeDuplicate={handlers.onMergeDuplicate}
      >
        <TextCell
          label={`Người thực hiện lỗi ${number}`}
          value={row.owner}
          list="quick-owners"
          onCommit={(owner) => edit({ owner: owner.trim() }, 'Sửa người thực hiện')}
        />
      </Cell>

      <Cell
        label="Ngày hoàn thành"
        rowId={row.id}
        flags={at('dueDate')}
        onConfirm={handlers.onConfirmFlag}
        onJumpToRow={handlers.onJumpToRow}
        onMergeDuplicate={handlers.onMergeDuplicate}
      >
        {useDatePicker ? (
          <input
            type="date"
            aria-label={`Ngày hoàn thành lỗi ${number}`}
            defaultValue={isoDate}
            key={isoDate}
            onBlur={(e) => {
              if (e.target.value === isoDate) return;
              edit({ dueDate: e.target.value.split('-').reverse().join('.') }, 'Sửa ngày hoàn thành');
            }}
            className={`${fieldClass(marked('dueDate'))} !px-2`}
          />
        ) : (
          <TextCell
            label={`Ngày hoàn thành lỗi ${number}`}
            value={row.dueDate}
            marked={marked('dueDate')}
            onCommit={(dueDate) => edit({ dueDate: dueDate.trim() }, 'Sửa ngày hoàn thành')}
          />
        )}
      </Cell>

      <Cell
        label="Ghi chú"
        rowId={row.id}
        flags={NO_FLAGS}
        onConfirm={handlers.onConfirmFlag}
        onJumpToRow={handlers.onJumpToRow}
        onMergeDuplicate={handlers.onMergeDuplicate}
      >
        <TextCell
          label={`Ghi chú lỗi ${number}`}
          value={row.notes}
          onCommit={(notes) => edit({ notes }, 'Sửa ghi chú')}
        />
      </Cell>

      <div role="cell" className="self-end xl:self-start">
        <BigButton
          kind="quiet"
          aria-label={`Thao tác khác cho lỗi ${number}`}
          aria-expanded={showActions}
          onClick={() => setShowActions((v) => !v)}
          className="w-full xl:w-12 xl:!px-0"
        >
          <MoreHorizontal className="h-6 w-6" />
          <span className="xl:hidden">Thao tác khác</span>
        </BigButton>
      </div>

      {showActions && (
        <div role="cell" className="col-span-full flex flex-wrap items-center gap-2 pt-2 xl:justify-end">
          <BigButton onClick={() => handlers.onTogglePreAudit(row.id)}>
            {row.isPreAuditPriority ? 'Bỏ @ Trước Audit' : 'Đánh dấu @ Trước Audit'}
          </BigButton>
          {original && original !== row.details && (
            <BigButton onClick={() => act('original')} className="text-left">
              <span>
                Dùng ghi chú gốc
                <span className="block font-normal text-slate-600 dark:text-slate-300">{original}</span>
              </span>
            </BigButton>
          )}
          {splitPieces(row.details).length > 1 && (
            <BigButton onClick={() => act('split')}>Tách thành nhiều lỗi</BigButton>
          )}
          <BigButton onClick={() => act('duplicate')}>Nhân đôi</BigButton>
          <BigButton disabled={isFirst} onClick={() => act('up')}>
            Lên trên
          </BigButton>
          <BigButton disabled={isLast} onClick={() => act('down')}>
            Xuống dưới
          </BigButton>
          <BigButton kind="danger" onClick={() => act('remove')}>
            Xóa dòng
          </BigButton>
        </div>
      )}
    </div>
  );
});
