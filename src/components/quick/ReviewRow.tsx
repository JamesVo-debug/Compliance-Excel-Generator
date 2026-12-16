import React, { memo, useState } from 'react';
import { Check, ImagePlus, MoreHorizontal, X } from 'lucide-react';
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
}

/** Shared by the header and every row, so columns line up on large screens. */
export const REVIEW_GRID =
  'xl:grid-cols-[2rem_9rem_minmax(8rem,1.1fr)_minmax(13rem,2.4fr)_8rem_minmax(7rem,0.9fr)_10rem_minmax(6.5rem,1fr)_3rem] xl:gap-x-2.5';

const toIsoDate = (text: string) => {
  const ok = toDdMmYyyy(text);
  return ok ? ok.split('.').reverse().join('-') : '';
};

const Flags: React.FC<{ flags: ReviewFlag[]; onConfirm: (key: string) => void }> = ({
  flags,
  onConfirm,
}) => (
  <>
    {flags.map((flag) => (
      <div
        key={flag.key}
        className="mt-1 flex flex-wrap items-center justify-between gap-x-2 text-sm font-semibold text-amber-800 dark:text-amber-300"
      >
        <span>{flag.message}</span>
        {flag.level === 'check' && (
          <button
            type="button"
            onClick={() => onConfirm(flag.key)}
            className="inline-flex min-h-9 items-center gap-1 rounded-md px-2 text-emerald-800 underline-offset-2 hover:underline dark:text-emerald-300"
          >
            <Check className="h-4 w-4" />
            Đúng rồi
          </button>
        )}
      </div>
    ))}
  </>
);

const Cell: React.FC<{
  label: string;
  flags: ReviewFlag[];
  onConfirm: (key: string) => void;
  children: React.ReactNode;
}> = ({ label, flags, onConfirm, children }) => (
  <div role="cell" className="min-w-0">
    <span className="mb-1 block text-sm font-semibold text-slate-600 xl:sr-only dark:text-slate-300">
      {label}
    </span>
    {children}
    <Flags flags={flags} onConfirm={onConfirm} />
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
  flags: ReviewFlag[] | undefined;
  categories: string[];
  handlers: ReviewRowHandlers;
}

const NO_FLAGS: ReviewFlag[] = [];

export const ReviewRow = memo(function ReviewRow({
  row,
  number,
  isFirst,
  isLast,
  flags = NO_FLAGS,
  categories,
  handlers,
}: ReviewRowProps) {
  const [showActions, setShowActions] = useState(false);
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

  return (
    <div
      role="row"
      aria-label={`Lỗi ${number}`}
      style={{ contentVisibility: 'auto', containIntrinsicSize: 'auto 8.5rem' }}
      className={`grid gap-3 border-l-4 px-3 py-4 sm:grid-cols-2 xl:py-2.5 ${REVIEW_GRID} ${
        flags.length > 0
          ? 'border-l-amber-500 bg-amber-50/60 dark:bg-amber-950/20'
          : 'border-l-transparent'
      }`}
    >
      <div role="cell" className="col-span-full text-base font-bold xl:col-span-1 text-slate-700 xl:pt-3 dark:text-slate-200">
        {number}
      </div>

      <Cell label="Ảnh" flags={at('images')} onConfirm={handlers.onConfirmFlag}>
        <div className="flex flex-wrap gap-2">
          {row.images.map((im, i) => (
            <div key={im.id} className="relative">
              <button
                type="button"
                aria-label={`Xem ảnh ${i + 1} của lỗi ${number}`}
                onClick={() => handlers.onOpenPhoto(row.id, i)}
                className="block"
              >
                <img
                  src={im.dataUrl}
                  alt=""
                  loading="lazy"
                  decoding="async"
                  className={`rounded-lg bg-slate-100 object-cover dark:bg-slate-800 ${
                    row.images.length === 1 ? 'h-40 w-56 xl:h-24 xl:w-34' : 'h-24 w-24 xl:h-16 xl:w-16'
                  }`}
                />
              </button>
              <button
                type="button"
                aria-label={`Gỡ ảnh ${i + 1} khỏi lỗi ${number}`}
                onClick={() => handlers.onRemovePhoto(row.id, im.id)}
                className="absolute top-0 right-0 flex h-10 w-10 items-start justify-end p-1"
              >
                <span className="flex h-6 w-6 items-center justify-center rounded-full bg-slate-900/80 text-white">
                  <X className="h-4 w-4" />
                </span>
              </button>
            </div>
          ))}
          {row.images.length < 3 && (
            <button
              type="button"
              onClick={() => handlers.onAddPhoto(row.id)}
              aria-label={`Thêm ảnh cho lỗi ${number}`}
              className={`flex items-center justify-center gap-2 rounded-lg border-2 border-dashed border-slate-300 text-slate-600 hover:border-emerald-700 hover:text-emerald-800 dark:border-slate-600 dark:text-slate-300 ${
                row.images.length === 0 ? 'h-16 w-34 text-base font-medium' : 'h-11 w-11'
              }`}
            >
              <ImagePlus className="h-5 w-5" />
              {row.images.length === 0 && 'Thêm ảnh'}
            </button>
          )}
        </div>
      </Cell>

      <Cell label="Khu vực" flags={at('area')} onConfirm={handlers.onConfirmFlag}>
        <TextCell
          label={`Khu vực của lỗi ${number}`}
          value={row.area}
          marked={marked('area')}
          list="quick-areas"
          onCommit={(area) => edit({ area: area.trim() }, 'Sửa khu vực')}
        />
      </Cell>

      <Cell label="Mô tả" flags={at('details')} onConfirm={handlers.onConfirmFlag}>
        <TextCell
          label={`Mô tả lỗi ${number}`}
          value={row.details}
          marked={marked('details')}
          onCommit={(details) => edit({ details }, 'Sửa mô tả')}
        />
      </Cell>

      <Cell label="Phân loại" flags={at('category')} onConfirm={handlers.onConfirmFlag}>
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

      <Cell label="Người thực hiện" flags={NO_FLAGS} onConfirm={handlers.onConfirmFlag}>
        <TextCell
          label={`Người thực hiện lỗi ${number}`}
          value={row.owner}
          list="quick-owners"
          onCommit={(owner) => edit({ owner: owner.trim() }, 'Sửa người thực hiện')}
        />
      </Cell>

      <Cell label="Ngày hoàn thành" flags={at('dueDate')} onConfirm={handlers.onConfirmFlag}>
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

      <Cell label="Ghi chú" flags={NO_FLAGS} onConfirm={handlers.onConfirmFlag}>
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
