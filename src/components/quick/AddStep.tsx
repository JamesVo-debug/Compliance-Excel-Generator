import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, ArrowRight, ArrowUp, Camera, ImagePlus, X } from 'lucide-react';
import { FACTORY_OPTIONS } from '../../data/presets';
import { StagingPhoto } from '../../types/report';
import { PHOTO_CONCERN_TEXT } from '../../utils/photoChecks';
import { QuickPlan } from '../../utils/quickReport';
import { BigButton, cardClass, fieldClass, useDelayedCommit } from './ui';

interface AddStepProps {
  dateIso: string;
  factoryId: string;
  notes: string;
  photos: StagingPhoto[];
  existingCount: number;
  uploadProgress: { done: number; total: number } | null;
  failedPhotos: File[];
  isBuilding: boolean;
  planFor: (notes: string) => QuickPlan;
  onChangeDate: (iso: string) => void;
  onChangeFactory: (id: string) => void;
  onChangeNotes: (notes: string) => void;
  onAddPhotos: (files: File[]) => void;
  onRetryPhotos: () => void;
  onDismissFailed: () => void;
  onRemovePhoto: (id: string) => void;
  onSwapPhotos: (idA: string, idB: string) => void;
  onContinue: (notes: string) => void;
}

const NOTE_EXAMPLE = `Kho vải: dây điện hở gần cửa
Chuyền 3: máy 12 thiếu bảo vệ kim
Nhà ăn: nền ướt, phụ trách: An, hạn: 20/12`;

const PHOTOS_SHOWN = 24;

export const AddStep: React.FC<AddStepProps> = (props) => {
  const { photos, failedPhotos, uploadProgress, existingCount, planFor } = props;
  const pickRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [showAllPhotos, setShowAllPhotos] = useState(false);
  const notes = useDelayedCommit(props.notes, props.onChangeNotes, 500);

  // Reading long notes is quick but not free, so wait for a short pause in typing
  const [settledNotes, setSettledNotes] = useState(props.notes);
  useEffect(() => {
    const t = window.setTimeout(() => setSettledNotes(notes.text), 250);
    return () => window.clearTimeout(t);
  }, [notes.text]);
  const plan = useMemo(() => planFor(settledNotes), [planFor, settledNotes]);

  const noteCount = plan.groups.length;
  const hasContent = photos.length > 0 || notes.text.trim().length > 0;
  const busy = Boolean(uploadProgress) || props.isBuilding;

  const acceptFiles = async (files: File[]) => {
    const texts = files.filter((f) => /\.txt$/i.test(f.name) || f.type === 'text/plain');
    const images = files.filter((f) => !texts.includes(f));
    if (texts.length > 0) {
      const added = (await Promise.all(texts.map((f) => f.text()))).join('\n');
      notes.change(notes.text.trim() ? `${notes.text.trimEnd()}\n${added}` : added);
    }
    if (images.length > 0) props.onAddPhotos(images);
  };

  const onPicked = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (files.length > 0) props.onAddPhotos(files);
  };

  const shownPhotos = showAllPhotos ? photos : photos.slice(0, PHOTOS_SHOWN);

  return (
    <div
      className="space-y-5"
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes('Files')) return;
        e.preventDefault();
        setIsDragging(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setIsDragging(false);
      }}
      onDrop={(e) => {
        if (e.dataTransfer.files.length === 0) return;
        e.preventDefault();
        setIsDragging(false);
        void acceptFiles(Array.from(e.dataTransfer.files));
      }}
      onPaste={(e) => {
        const files = Array.from(e.clipboardData.files);
        if (files.length === 0) return;
        e.preventDefault();
        void acceptFiles(files);
      }}
    >
      <div className={`${cardClass} grid gap-4 p-4 sm:grid-cols-2 sm:p-5`}>
        <label className="block">
          <span className="mb-1.5 block text-base font-semibold">Nhà máy</span>
          <select
            value={props.factoryId}
            onChange={(e) => props.onChangeFactory(e.target.value)}
            className={fieldClass()}
          >
            {FACTORY_OPTIONS.map((f) => (
              <option key={f.id} value={f.id}>
                {f.label}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="mb-1.5 block text-base font-semibold">Ngày kiểm tra</span>
          <input
            type="date"
            value={props.dateIso}
            onChange={(e) => e.target.value && props.onChangeDate(e.target.value)}
            className={fieldClass()}
          />
        </label>
      </div>

      <div className="grid items-stretch gap-5 lg:grid-cols-2">
        <section
          aria-labelledby="quick-photos"
          className={`${cardClass} flex flex-col p-4 sm:p-5 ${isDragging ? 'ring-3 ring-emerald-600' : ''}`}
        >
          <h2 id="quick-photos" className="mb-3 flex items-baseline gap-2 text-xl font-bold">
            Ảnh
            {photos.length > 0 && (
              <span className="text-base font-semibold text-emerald-700 dark:text-emerald-400">
                {photos.length} ảnh
              </span>
            )}
          </h2>
          <input
            ref={pickRef}
            type="file"
            multiple
            accept="image/*,.heic,.heif"
            className="hidden"
            aria-label="Chọn ảnh"
            onChange={onPicked}
          />
          <input
            ref={cameraRef}
            type="file"
            accept="image/*"
            capture="environment"
            className="hidden"
            aria-label="Chụp ảnh"
            onChange={onPicked}
          />
          <div
            className={`flex flex-col items-center justify-center gap-3 rounded-xl border-2 border-dashed border-slate-300 p-5 dark:border-slate-600 ${
              photos.length === 0 ? 'flex-1 py-10' : ''
            }`}
          >
            <div className="flex flex-wrap justify-center gap-3">
              <BigButton
                disabled={busy}
                onClick={() => pickRef.current?.click()}
                icon={<ImagePlus className="h-5 w-5" />}
              >
                {photos.length === 0 ? 'Chọn ảnh' : 'Thêm ảnh'}
              </BigButton>
              <BigButton
                disabled={busy}
                onClick={() => cameraRef.current?.click()}
                icon={<Camera className="h-5 w-5" />}
                className="lg:hidden"
              >
                Chụp ảnh
              </BigButton>
            </div>
            {photos.length === 0 && (
              <p className="hidden text-base text-slate-600 lg:block dark:text-slate-300">
                hoặc kéo ảnh vào đây
              </p>
            )}
          </div>

          {uploadProgress && (
            <div className="mt-4" role="status">
              <p className="mb-1.5 text-base font-medium">
                Đang thêm ảnh {uploadProgress.done}/{uploadProgress.total}
              </p>
              <div className="h-3 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
                <div
                  className="h-full rounded-full bg-emerald-600 transition-[width]"
                  style={{
                    width: `${(uploadProgress.done / Math.max(1, uploadProgress.total)) * 100}%`,
                  }}
                />
              </div>
            </div>
          )}

          {failedPhotos.length > 0 && !uploadProgress && (
            <div
              role="alert"
              className="mt-4 rounded-xl border border-amber-400 bg-amber-50 p-4 text-amber-950 dark:bg-amber-950/40 dark:text-amber-100"
            >
              <p className="text-base font-semibold">{failedPhotos.length} ảnh chưa mở được</p>
              <p className="mt-0.5 text-base break-words">
                {failedPhotos
                  .slice(0, 5)
                  .map((f) => f.name)
                  .join(', ')}
                {failedPhotos.length > 5 && '…'}
              </p>
              <div className="mt-3 flex gap-2">
                <BigButton onClick={props.onRetryPhotos}>Thử lại</BigButton>
                <BigButton kind="quiet" onClick={props.onDismissFailed}>
                  Bỏ qua
                </BigButton>
              </div>
            </div>
          )}

          {photos.length > 0 && (
            <ul className="mt-4 grid grid-cols-3 gap-2.5 sm:grid-cols-4">
              {shownPhotos.map((photo, i) => (
                <li key={photo.id} className="relative">
                  <img
                    src={photo.dataUrl}
                    alt={`Ảnh ${i + 1}`}
                    title={photo.name}
                    loading="lazy"
                    decoding="async"
                    className="aspect-square w-full rounded-lg bg-slate-100 object-cover dark:bg-slate-800"
                  />
                  <span className="absolute top-1 left-1 rounded-md bg-slate-900/80 px-1.5 text-sm font-bold text-white">
                    {i + 1}
                  </span>
                  <button
                    type="button"
                    aria-label={`Bỏ ảnh ${i + 1}`}
                    onClick={() => props.onRemovePhoto(photo.id)}
                    className="absolute top-0 right-0 flex h-10 w-10 items-center justify-center"
                  >
                    <span className="flex h-7 w-7 items-center justify-center rounded-full bg-slate-900/80 text-white">
                      <X className="h-4 w-4" />
                    </span>
                  </button>
                  {photo.concern && (
                    <span className="absolute inset-x-0 bottom-0 rounded-b-lg bg-amber-100 px-1 py-0.5 text-center text-sm font-medium text-amber-950">
                      {PHOTO_CONCERN_TEXT[photo.concern]}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          )}
          {photos.length > PHOTOS_SHOWN && (
            <BigButton kind="quiet" className="mt-2" onClick={() => setShowAllPhotos((v) => !v)}>
              {showAllPhotos ? 'Thu gọn' : `Xem cả ${photos.length} ảnh`}
            </BigButton>
          )}
        </section>

        <section aria-labelledby="quick-notes" className={`${cardClass} flex flex-col p-4 sm:p-5`}>
          <h2 id="quick-notes" className="mb-3 flex items-baseline gap-2 text-xl font-bold">
            Ghi chú
            {noteCount > 0 && (
              <span className="text-base font-semibold text-emerald-700 dark:text-emerald-400">
                {noteCount} lỗi
              </span>
            )}
          </h2>
          <textarea
            aria-labelledby="quick-notes"
            value={notes.text}
            onChange={(e) => notes.change(e.target.value)}
            onBlur={notes.commit}
            placeholder={NOTE_EXAMPLE}
            spellCheck={false}
            className={`${fieldClass()} min-h-64 flex-1 resize-y leading-relaxed`}
          />
          <p className="mt-2 text-base text-slate-600 dark:text-slate-300">
            Mỗi lỗi một dòng. Có thể dán thẳng từ Zalo.
          </p>
          {plan.checklistCount > 0 && (
            <p className="mt-1 text-base text-slate-600 dark:text-slate-300">
              {plan.checklistCount} dòng có dấu @ sẽ vào Danh mục kiểm tra.
            </p>
          )}
        </section>
      </div>

      {photos.length > 0 && noteCount > 0 && (
        <PairingPreview photos={photos} plan={plan} onSwap={props.onSwapPhotos} />
      )}

      <div className="sticky bottom-0 z-10 -mx-3 flex flex-wrap items-center justify-end gap-3 border-t border-slate-200 bg-slate-50 px-3 py-3 sm:mx-0 sm:px-0 dark:border-slate-800 dark:bg-slate-950">
        {existingCount > 0 && (
          <span className="mr-auto text-base text-slate-600 dark:text-slate-300">
            Báo cáo đang có {existingCount} lỗi
          </span>
        )}
        <BigButton
          kind="primary"
          large
          disabled={(!hasContent && existingCount === 0) || busy}
          onClick={() => {
            notes.commit();
            props.onContinue(notes.text);
          }}
          className="w-full sm:w-auto"
        >
          {props.isBuilding ? 'Đang xếp báo cáo' : 'Tiếp tục'}
          <ArrowRight className="h-5 w-5" />
        </BigButton>
      </div>
    </div>
  );
};

const PairingPreview: React.FC<{
  photos: StagingPhoto[];
  plan: QuickPlan;
  onSwap: (idA: string, idB: string) => void;
}> = ({ photos, plan, onSwap }) => {
  const [isOpen, setIsOpen] = useState(false);
  const paired = new Set(plan.groups.flatMap((g) => g.photoIndices).filter((i) => i < photos.length));
  const leftover = photos.length - paired.size;
  return (
    <details
      className={`${cardClass} p-4 sm:p-5`}
      onToggle={(e) => setIsOpen(e.currentTarget.open)}
    >
      <summary className="cursor-pointer text-base font-semibold">
        Ảnh nào đi với ghi chú nào?
        {leftover > 0 && (
          <span className="ml-2 font-normal text-slate-600 dark:text-slate-300">
            {leftover} ảnh chưa có ghi chú
          </span>
        )}
      </summary>
      {isOpen && (
        <ol className="mt-4 divide-y divide-slate-200 dark:divide-slate-800">
          {plan.groups.map((group, i) => (
            <li key={i} className="flex items-center gap-3 py-2.5">
              {group.photoIndices.map((index) => {
                const photo = photos[index];
                if (!photo) {
                  return (
                    <div
                      key={index}
                      className="mr-12 flex h-20 w-20 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-center text-sm text-slate-600 dark:bg-slate-800 dark:text-slate-300"
                    >
                      Chưa có ảnh
                    </div>
                  );
                }
                return (
                  <div key={index} className="flex shrink-0 items-center gap-1">
                    <img
                      src={photo.dataUrl}
                      alt={`Ảnh ${index + 1}`}
                      className="h-20 w-20 rounded-lg object-cover"
                    />
                    <div className="flex flex-col">
                      <BigButton
                        kind="quiet"
                        aria-label={`Chuyển ảnh ${index + 1} lên`}
                        disabled={index === 0}
                        onClick={() => onSwap(photo.id, photos[index - 1].id)}
                        className="!min-h-10 !px-2.5"
                      >
                        <ArrowUp className="h-5 w-5" />
                      </BigButton>
                      <BigButton
                        kind="quiet"
                        aria-label={`Chuyển ảnh ${index + 1} xuống`}
                        disabled={index >= photos.length - 1}
                        onClick={() => onSwap(photo.id, photos[index + 1].id)}
                        className="!min-h-10 !px-2.5"
                      >
                        <ArrowDown className="h-5 w-5" />
                      </BigButton>
                    </div>
                  </div>
                );
              })}
              <p className="min-w-0 text-base">
                {group.area && <strong>{group.area}: </strong>}
                {group.details}
              </p>
            </li>
          ))}
        </ol>
      )}
    </details>
  );
};
