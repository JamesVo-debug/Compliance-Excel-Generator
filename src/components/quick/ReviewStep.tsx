import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, CheckCircle2, ImagePlus, Plus, X } from 'lucide-react';
import { InspectionReportDraft, StagingPhoto } from '../../types/report';
import { ReviewSummary } from '../../utils/reviewFlags';
import { REVIEW_GRID, ReviewRow, ReviewRowHandlers } from './ReviewRow';
import { BigButton, cardClass, fieldClass } from './ui';

interface ReviewStepProps {
  draft: InspectionReportDraft;
  review: ReviewSummary;
  unused: StagingPhoto[];
  areas: string[];
  categories: string[];
  handlers: Omit<ReviewRowHandlers, 'onAddPhoto'>;
  onAttachPhotos: (rowId: string, photos: StagingPhoto[]) => void;
  onUploadForRow: (rowId: string, files: File[]) => void;
  onPhotosToRows: () => void;
  onAddRow: () => void;
  onFillBlanks: (values: { owner: string; dueDate: string }) => void;
  onBack: () => void;
  onContinue: () => void;
}

const COLUMNS = [
  '#',
  'Ảnh',
  'Khu vực',
  'Mô tả',
  'Phân loại',
  'Người thực hiện',
  'Ngày hoàn thành',
  'Ghi chú',
  '',
];

export const ReviewStep: React.FC<ReviewStepProps> = (props) => {
  const { draft, review, unused, handlers } = props;
  // Rows stay in view while they are being completed, so nothing jumps away mid-edit
  const [onlyRows, setOnlyRows] = useState<Set<string> | null>(null);
  const [pickingFor, setPickingFor] = useState<string | null>(null);
  const [owner, setOwner] = useState('');
  const [due, setDue] = useState('');

  const allRows = useMemo(() => draft.sections.flatMap((s) => s.rows), [draft.sections]);
  const owners = useMemo(
    () => [...new Set(allRows.map((r) => r.owner.trim()))].filter(Boolean),
    [allRows],
  );
  const hasBlanks = allRows.some((r) => !r.owner.trim() || !r.dueDate.trim());
  const showSectionTitles = draft.sections.filter((s) => s.rows.length > 0).length > 1;

  const onAddPhoto = useCallback((rowId: string) => setPickingFor(rowId), []);
  const rowHandlers = useMemo<ReviewRowHandlers>(
    () => ({ ...handlers, onAddPhoto }),
    [handlers, onAddPhoto],
  );

  let number = 0;

  return (
    <div className="space-y-4">
      <datalist id="quick-areas">
        {props.areas.map((a) => (
          <option key={a} value={a} />
        ))}
      </datalist>
      <datalist id="quick-owners">
        {owners.map((o) => (
          <option key={o} value={o} />
        ))}
      </datalist>

      <div className="flex flex-wrap items-center gap-3">
        {review.rowsToCheck === 0 ? (
          <p
            role="status"
            className="flex items-center gap-2 text-xl font-bold text-emerald-800 dark:text-emerald-300"
          >
            <CheckCircle2 className="h-6 w-6" />
            {allRows.length} lỗi, đã đầy đủ
          </p>
        ) : (
          <p role="status" className="text-xl font-bold">
            {allRows.length} lỗi, {review.rowsToCheck} dòng cần xem
          </p>
        )}
        {(review.rowsToCheck > 0 || onlyRows) && (
          <div className="flex rounded-xl border border-slate-300 bg-white p-1 dark:border-slate-600 dark:bg-slate-900">
            {[
              { label: 'Tất cả', active: !onlyRows, pick: () => setOnlyRows(null) },
              {
                label: 'Cần xem',
                active: Boolean(onlyRows),
                pick: () => setOnlyRows(new Set(review.byRow.keys())),
              },
            ].map((tab) => (
              <button
                key={tab.label}
                type="button"
                aria-pressed={tab.active}
                onClick={tab.pick}
                className={`min-h-10 rounded-lg px-4 text-base font-semibold ${
                  tab.active
                    ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                    : 'text-slate-700 dark:text-slate-200'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        )}
      </div>

      {hasBlanks && (
        <details className={`${cardClass} px-4 py-3`}>
          <summary className="cursor-pointer text-base font-semibold">
            Điền nhanh người thực hiện và ngày hoàn thành
          </summary>
          <div className="mt-3 flex flex-wrap items-end gap-3">
            <label className="min-w-48 flex-1">
              <span className="mb-1 block text-base">Người thực hiện</span>
              <input
                list="quick-owners"
                value={owner}
                onChange={(e) => setOwner(e.target.value)}
                className={fieldClass()}
              />
            </label>
            <label className="min-w-44">
              <span className="mb-1 block text-base">Ngày hoàn thành</span>
              <input
                type="date"
                value={due}
                onChange={(e) => setDue(e.target.value)}
                className={fieldClass()}
              />
            </label>
            <BigButton
              disabled={!owner.trim() && !due}
              onClick={() =>
                props.onFillBlanks({ owner, dueDate: due.split('-').reverse().join('.') })
              }
            >
              Điền vào ô trống
            </BigButton>
          </div>
        </details>
      )}

      {unused.length > 0 && (
        <div className={`${cardClass} flex flex-wrap items-center gap-3 px-4 py-3`}>
          <div className="flex -space-x-3">
            {unused.slice(0, 5).map((p) => (
              <img
                key={p.id}
                src={p.dataUrl}
                alt=""
                className="h-12 w-12 rounded-lg border-2 border-white object-cover dark:border-slate-900"
              />
            ))}
          </div>
          <p className="text-base font-semibold">{unused.length} ảnh chưa dùng</p>
          <BigButton onClick={props.onPhotosToRows}>Thêm mỗi ảnh thành một lỗi</BigButton>
        </div>
      )}

      <div role="table" aria-label="Danh sách lỗi" className={`${cardClass} overflow-clip`}>
        <div
          role="row"
          className={`sticky top-14 z-10 hidden border-b xl:grid border-l-4 border-slate-200 border-l-transparent bg-slate-100 px-3 py-2.5 text-sm font-bold text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 ${REVIEW_GRID}`}
        >
          {COLUMNS.map((c) => (
            <div key={c} role="columnheader">
              {c || <span className="sr-only">Thao tác</span>}
            </div>
          ))}
        </div>
        {draft.sections.map((section) => {
          const start = number;
          number += section.rows.length;
          const rows = section.rows
            .map((row, i) => ({ row, i }))
            .filter(({ row }) => !onlyRows || onlyRows.has(row.id));
          if (rows.length === 0) return null;
          return (
            <div key={section.id} role="rowgroup">
              {showSectionTitles && (
                <h3 className="border-b border-slate-200 bg-slate-50 px-4 py-2.5 text-base font-bold dark:border-slate-800 dark:bg-slate-950/50">
                  {section.title || 'LỖI MỚI'} ({section.rows.length})
                </h3>
              )}
              <div className="divide-y divide-slate-200 dark:divide-slate-800">
                {rows.map(({ row, i }) => (
                  <ReviewRow
                    key={row.id}
                    row={row}
                    number={start + i + 1}
                    isFirst={i === 0}
                    isLast={i === section.rows.length - 1}
                    flags={review.byRow.get(row.id)}
                    categories={props.categories}
                    handlers={rowHandlers}
                  />
                ))}
              </div>
            </div>
          );
        })}
        {onlyRows && review.rowsToCheck === 0 && (
          <div className="flex flex-wrap items-center gap-3 border-t border-slate-200 p-4 dark:border-slate-800">
            <p className="text-base font-semibold">Đã xem xong.</p>
            <BigButton onClick={() => setOnlyRows(null)}>Xem tất cả</BigButton>
          </div>
        )}
      </div>

      {!onlyRows && (
        <BigButton onClick={props.onAddRow} icon={<Plus className="h-5 w-5" />}>
          Thêm dòng
        </BigButton>
      )}

      <div className="sticky bottom-0 z-10 -mx-3 flex items-center justify-between gap-3 border-t border-slate-200 bg-slate-50 px-3 py-3 sm:mx-0 sm:px-0 dark:border-slate-800 dark:bg-slate-950">
        <BigButton kind="quiet" large onClick={props.onBack} icon={<ArrowLeft className="h-5 w-5" />}>
          Quay lại
        </BigButton>
        <BigButton kind="primary" large onClick={props.onContinue}>
          Tiếp tục
          <ArrowRight className="h-5 w-5" />
        </BigButton>
      </div>

      {pickingFor && (
        <PhotoPicker
          photos={unused}
          room={3 - (allRows.find((r) => r.id === pickingFor)?.images.length ?? 0)}
          onClose={() => setPickingFor(null)}
          onPick={(photos) => {
            props.onAttachPhotos(pickingFor, photos);
            setPickingFor(null);
          }}
          onUpload={(files) => {
            props.onUploadForRow(pickingFor, files);
            setPickingFor(null);
          }}
        />
      )}
    </div>
  );
};

const PhotoPicker: React.FC<{
  photos: StagingPhoto[];
  room: number;
  onClose: () => void;
  onPick: (photos: StagingPhoto[]) => void;
  onUpload: (files: File[]) => void;
}> = ({ photos, room, onClose, onPick, onUpload }) => {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [chosen, setChosen] = useState<string[]>([]);

  useEffect(() => {
    dialogRef.current?.showModal();
  }, []);

  return (
    <dialog
      ref={dialogRef}
      onClose={onClose}
      onClick={(e) => e.target === e.currentTarget && onClose()}
      aria-label="Chọn ảnh"
      className="m-auto w-[min(44rem,94vw)] rounded-2xl bg-white p-0 text-slate-900 backdrop:bg-slate-950/60 dark:bg-slate-900 dark:text-slate-100"
    >
      <div className="flex max-h-[85dvh] flex-col">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3 dark:border-slate-800">
          <h2 className="text-xl font-bold">Chọn ảnh</h2>
          <BigButton kind="quiet" aria-label="Đóng" onClick={onClose} className="!px-3">
            <X className="h-6 w-6" />
          </BigButton>
        </div>
        <div className="flex-1 overflow-y-auto p-5">
          <input
            ref={fileRef}
            type="file"
            multiple
            accept="image/*,.heic,.heif"
            aria-label="Chọn ảnh từ máy"
            className="hidden"
            onChange={(e) => {
              if (e.target.files?.length) onUpload(Array.from(e.target.files).slice(0, room));
            }}
          />
          <BigButton onClick={() => fileRef.current?.click()} icon={<ImagePlus className="h-5 w-5" />}>
            Lấy ảnh từ máy
          </BigButton>
          {photos.length > 0 && (
            <>
              <p className="mt-5 mb-2 text-base font-semibold">Ảnh chưa dùng</p>
              <ul className="grid grid-cols-3 gap-3 sm:grid-cols-4">
                {photos.map((p, i) => {
                  const isChosen = chosen.includes(p.id);
                  return (
                    <li key={p.id}>
                      <button
                        type="button"
                        aria-pressed={isChosen}
                        aria-label={`Ảnh ${i + 1}`}
                        disabled={!isChosen && chosen.length >= room}
                        onClick={() =>
                          setChosen((prev) =>
                            isChosen ? prev.filter((id) => id !== p.id) : [...prev, p.id],
                          )
                        }
                        className={`block w-full overflow-hidden rounded-xl border-4 disabled:opacity-40 ${
                          isChosen ? 'border-emerald-600' : 'border-transparent'
                        }`}
                      >
                        <img
                          src={p.dataUrl}
                          alt=""
                          loading="lazy"
                          className="aspect-square w-full object-cover"
                        />
                      </button>
                    </li>
                  );
                })}
              </ul>
            </>
          )}
        </div>
        {photos.length > 0 && (
          <div className="border-t border-slate-200 p-4 text-right dark:border-slate-800">
            <BigButton
              kind="primary"
              large
              disabled={chosen.length === 0}
              onClick={() => onPick(photos.filter((p) => chosen.includes(p.id)))}
            >
              Dùng ảnh này
            </BigButton>
          </div>
        )}
      </div>
    </dialog>
  );
};
