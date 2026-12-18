import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Camera,
  Check,
  Eye,
  ImagePlus,
  Link2,
  RotateCcw,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import { FACTORY_OPTIONS } from '../../data/presets';
import { PhotoContributor, StagingPhoto } from '../../types/report';
import { findSimilarPhotos, PhotoSortMode } from '../../utils/imageHelpers';
import { PHOTO_CONCERN_TEXT } from '../../utils/photoChecks';
import { QuickPlan } from '../../utils/quickReport';
import { BigButton, cardClass, fieldClass, useDelayedCommit } from './ui';

interface AddStepProps {
  dateIso: string;
  factoryId: string;
  notes: string;
  colleagueNotes: string;
  photos: StagingPhoto[];
  existingCount: number;
  uploadProgress: { done: number; total: number } | null;
  failedPhotos: File[];
  isBuilding: boolean;
  planFor: (notes: string, colleagueNotes?: string) => QuickPlan;
  onChangeDate: (iso: string) => void;
  onChangeFactory: (id: string) => void;
  onChangeNotes: (notes: string) => void;
  onChangeColleagueNotes: (notes: string) => void;
  onAddPhotos: (
    files: File[],
    options?: { contributor?: PhotoContributor; preserveOrder?: boolean },
  ) => void;
  onSortPhotos: (mode: PhotoSortMode) => void;
  onRetryPhotos: () => void;
  onDismissFailed: () => void;
  onRemovePhoto: (id: string) => void;
  onSetPhotoContributor: (id: string, contributor: PhotoContributor) => void;
  onSwapPhotos: (idA: string, idB: string) => void;
  onContinue: (
    notes: string,
    colleagueNotes: string,
    customAssignments?: Record<number, string[]>,
  ) => void;
}

const NOTE_EXAMPLE = `Kho vải: dây điện hở gần cửa
Chuyền 3: máy 12 thiếu bảo vệ kim
Nhà ăn: nền ướt @ (cần xử lý trước ngày Audit)`;

const COLLEAGUE_EXAMPLE = `Dán ghi chú bạn nhận qua Zalo từ đồng nghiệp...
VD:
Kho thành phẩm thiếu bảng nội quy
Cửa thoát hiểm khu cắt bị che khuất @`;

const PHOTOS_SHOWN = 24;

export const AddStep: React.FC<AddStepProps> = (props) => {
  const { photos, failedPhotos, uploadProgress, existingCount, planFor } = props;
  const pickRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [showAllPhotos, setShowAllPhotos] = useState(false);
  const [activePhotoContributor, setActivePhotoContributor] = useState<PhotoContributor>('self');
  const [activeNoteTab, setActiveNoteTab] = useState<PhotoContributor>('self');
  const [previewPhotoIndex, setPreviewPhotoIndex] = useState<number | null>(null);
  const [customAssignments, setCustomAssignments] = useState<Record<number, string[]>>({});
  const [isMatcherUserToggled, setIsMatcherUserToggled] = useState<boolean | null>(null);

  const notes = useDelayedCommit(props.notes, props.onChangeNotes, 500);
  const colleagueNotes = useDelayedCommit(
    props.colleagueNotes,
    props.onChangeColleagueNotes,
    500,
  );

  // Reading long notes is quick but not free, so wait for a short pause in typing
  const [settledSelf, setSettledSelf] = useState(props.notes);
  const [settledColleague, setSettledColleague] = useState(props.colleagueNotes);
  useEffect(() => {
    const t = window.setTimeout(() => {
      setSettledSelf(notes.text);
      setSettledColleague(colleagueNotes.text);
    }, 250);
    return () => window.clearTimeout(t);
  }, [notes.text, colleagueNotes.text]);

  const plan = useMemo(
    () => planFor(settledSelf, settledColleague),
    [planFor, settledSelf, settledColleague],
  );

  const similarPhotoMap = useMemo(() => findSimilarPhotos(photos, 8), [photos]);
  const photoIndexById = useMemo(
    () => new Map(photos.map((p, i) => [p.id, i])),
    [photos],
  );
  const photoById = useMemo(() => new Map(photos.map((p) => [p.id, p])), [photos]);

  const selfPhotosCount = useMemo(
    () => photos.filter((p) => p.contributor !== 'colleague').length,
    [photos],
  );
  const colleaguePhotosCount = photos.length - selfPhotosCount;

  // Prune custom assignments whenever photos or groups shrink/disappear
  useEffect(() => {
    setCustomAssignments((prev) => {
      let changed = false;
      const next: Record<number, string[]> = {};
      for (const [k, ids] of Object.entries(prev)) {
        const idx = Number(k);
        if (idx >= plan.groups.length) {
          changed = true;
          continue;
        }
        const filtered = ids.filter((id) => photoById.has(id));
        if (filtered.length !== ids.length) changed = true;
        if (filtered.length > 0) next[idx] = filtered;
      }
      return changed ? next : prev;
    });
  }, [plan.groups.length, photoById]);

  const noteCount = plan.groups.length;
  const hasContent =
    photos.length > 0 ||
    notes.text.trim().length > 0 ||
    colleagueNotes.text.trim().length > 0;
  const busy = Boolean(uploadProgress) || props.isBuilding;

  const hasCustomMatcherEdits = Object.keys(customAssignments).length > 0;
  const isMatcherOpen =
    isMatcherUserToggled !== null
      ? isMatcherUserToggled
      : photos.length > 0 && noteCount > 0;

  const uploadOptions =
    activePhotoContributor === 'colleague'
      ? { contributor: 'colleague' as const, preserveOrder: true }
      : { contributor: 'self' as const };

  const acceptFiles = async (files: File[]) => {
    const texts = files.filter((f) => /\.txt$/i.test(f.name) || f.type === 'text/plain');
    const images = files.filter((f) => !texts.includes(f));
    if (texts.length > 0) {
      const added = (await Promise.all(texts.map((f) => f.text()))).join('\n');
      if (activeNoteTab === 'colleague') {
        colleagueNotes.change(
          colleagueNotes.text.trim() ? `${colleagueNotes.text.trimEnd()}\n${added}` : added,
        );
      } else {
        notes.change(notes.text.trim() ? `${notes.text.trimEnd()}\n${added}` : added);
      }
    }
    if (images.length > 0) props.onAddPhotos(images, uploadOptions);
  };

  const onPicked = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (files.length > 0) props.onAddPhotos(files, uploadOptions);
  };

  const shownPhotos = showAllPhotos ? photos : photos.slice(0, PHOTOS_SHOWN);
  const previewPhoto =
    previewPhotoIndex !== null && photos[previewPhotoIndex] ? photos[previewPhotoIndex] : null;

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
        {/* Photos Panel with Self / Colleague Zalo contributor tag */}
        <section
          aria-labelledby="quick-photos"
          className={`${cardClass} flex flex-col p-4 sm:p-5 ${isDragging ? 'ring-3 ring-emerald-600' : ''}`}
        >
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 id="quick-photos" className="flex items-baseline gap-2 text-xl font-bold">
              Ảnh
              {photos.length > 0 && (
                <span className="font-mono-tabular text-base font-semibold text-emerald-700 dark:text-emerald-400">
                  {photos.length} ảnh
                </span>
              )}
              {colleaguePhotosCount > 0 && (
                <span className="font-mono-tabular text-sm font-medium text-sky-700 dark:text-sky-300">
                  ({selfPhotosCount} của tôi · {colleaguePhotosCount} Zalo NV A)
                </span>
              )}
            </h2>
            {photos.length > 1 && (
              <select
                aria-label="Sắp xếp ảnh"
                defaultValue="custom"
                onChange={(e) => props.onSortPhotos(e.target.value as PhotoSortMode)}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm font-medium text-slate-700 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200"
              >
                <option value="custom">Thứ tự hiện tại</option>
                <option value="time-asc">Chụp cũ → mới</option>
                <option value="time-desc">Chụp mới → cũ</option>
                <option value="name-asc">Tên tệp A → Z</option>
                <option value="contributor">Của tôi trước · NV A sau</option>
              </select>
            )}
          </div>

          {/* Contributor Mode Selector for uploading photos */}
          <div className="mb-3 flex flex-wrap items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 p-1 dark:border-slate-700 dark:bg-slate-950/60">
            <button
              type="button"
              aria-pressed={activePhotoContributor === 'self'}
              onClick={() => setActivePhotoContributor('self')}
              className={`min-h-10 flex-1 rounded-lg px-3 text-sm font-semibold transition-colors ${
                activePhotoContributor === 'self'
                  ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                  : 'text-slate-600 hover:bg-slate-200/70 dark:text-slate-300 dark:hover:bg-slate-800'
              }`}
            >
              Ảnh của tôi
            </button>
            <button
              type="button"
              aria-pressed={activePhotoContributor === 'colleague'}
              onClick={() => setActivePhotoContributor('colleague')}
              className={`inline-flex min-h-10 flex-1 items-center justify-center gap-1.5 rounded-lg px-3 text-sm font-semibold transition-colors ${
                activePhotoContributor === 'colleague'
                  ? 'bg-sky-700 text-white dark:bg-sky-500 dark:text-slate-950'
                  : 'text-slate-600 hover:bg-slate-200/70 dark:text-slate-300 dark:hover:bg-slate-800'
              }`}
            >
              <Users className="h-4 w-4" />
              Ảnh Zalo đồng nghiệp (NV A)
            </button>
          </div>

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
            className={`flex flex-col items-center justify-center gap-3 rounded-xl border-2 border-dashed p-4 ${
              activePhotoContributor === 'colleague'
                ? 'border-sky-300 bg-sky-50/40 dark:border-sky-700 dark:bg-sky-950/20'
                : 'border-slate-300 dark:border-slate-600'
            } ${photos.length === 0 ? 'flex-1 py-8' : ''}`}
          >
            <div className="flex flex-wrap justify-center gap-3">
              <BigButton
                disabled={busy}
                onClick={() => pickRef.current?.click()}
                icon={<ImagePlus className="h-5 w-5" />}
              >
                {activePhotoContributor === 'colleague'
                  ? 'Chọn ảnh Zalo từ NV A'
                  : photos.length === 0
                    ? 'Chọn ảnh'
                    : 'Thêm ảnh'}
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
            <p className="text-center text-sm text-slate-600 dark:text-slate-300">
              {activePhotoContributor === 'colleague'
                ? 'Ảnh Zalo bị đổi tên ngẫu nhiên vẫn giữ nguyên thứ tự bạn chọn và gắn nhãn NV A'
                : 'Hoặc kéo thả ảnh vào đây · Bấm vào ảnh để phóng to kiểm tra'}
            </p>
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
              {shownPhotos.map((photo, i) => {
                const similar = similarPhotoMap.get(photo.id)?.[0];
                const isColleague = photo.contributor === 'colleague';
                return (
                  <li key={photo.id} className="group relative">
                    <button
                      type="button"
                      onClick={() => setPreviewPhotoIndex(i)}
                      aria-label={`Xem lớn ảnh ${i + 1}`}
                      className="block w-full overflow-hidden rounded-lg focus-visible:outline-3 focus-visible:outline-emerald-600"
                    >
                      <img
                        src={photo.dataUrl}
                        alt={`Ảnh ${i + 1}`}
                        title={photo.name}
                        loading="lazy"
                        decoding="async"
                        className="aspect-square w-full bg-slate-100 object-cover transition-transform group-hover:scale-[1.03] dark:bg-slate-800"
                      />
                    </button>
                    <span className="font-mono-tabular pointer-events-none absolute top-1 left-1 rounded-md bg-slate-900/80 px-1.5 text-xs font-bold text-white">
                      {i + 1}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        props.onSetPhotoContributor(
                          photo.id,
                          isColleague ? 'self' : 'colleague',
                        )
                      }
                      title="Bấm để đổi nhãn Tôi / NV A"
                      className={`absolute bottom-1 left-1 rounded px-1.5 py-0.5 text-[11px] font-bold shadow-xs ${
                        isColleague
                          ? 'bg-sky-700 text-white'
                          : 'bg-slate-900/75 text-slate-100'
                      }`}
                    >
                      {isColleague ? 'NV A' : 'Tôi'}
                    </button>
                    {similar && (
                      <span
                        title={`Ảnh này rất giống ảnh #${similar.index + 1} (có thể trùng góc chụp)`}
                        className="pointer-events-none absolute right-1 bottom-1 rounded bg-amber-500 px-1.5 py-0.5 text-[11px] font-bold text-slate-950"
                      >
                        Giống #{similar.index + 1}
                      </span>
                    )}
                    <button
                      type="button"
                      aria-label={`Bỏ ảnh ${i + 1}`}
                      onClick={() => props.onRemovePhoto(photo.id)}
                      className="absolute top-0 right-0 flex h-9 w-9 items-start justify-end p-1"
                    >
                      <span className="flex h-6 w-6 items-center justify-center rounded-full bg-slate-900/80 text-white hover:bg-red-600">
                        <X className="h-3.5 w-3.5" />
                      </span>
                    </button>
                    {photo.concern && !similar && (
                      <span className="pointer-events-none absolute inset-x-0 bottom-7 mx-1 rounded bg-amber-100/95 px-1 py-0.5 text-center text-[11px] font-semibold text-amber-950">
                        {PHOTO_CONCERN_TEXT[photo.concern]}
                      </span>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
          {photos.length > PHOTOS_SHOWN && (
            <BigButton kind="quiet" className="mt-2" onClick={() => setShowAllPhotos((v) => !v)}>
              {showAllPhotos ? 'Thu gọn' : `Xem cả ${photos.length} ảnh`}
            </BigButton>
          )}
        </section>

        {/* Notes Panel with Self vs Colleague Zalo Tabs */}
        <section aria-labelledby="quick-notes" className={`${cardClass} flex flex-col p-4 sm:p-5`}>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 id="quick-notes" className="flex items-baseline gap-2 text-xl font-bold">
              Ghi chú
              {noteCount > 0 && (
                <span className="font-mono-tabular text-base font-semibold text-emerald-700 dark:text-emerald-400">
                  {noteCount} lỗi
                </span>
              )}
            </h2>
            {plan.checklistCount > 0 && (
              <span className="font-mono-tabular rounded-md border border-red-300 bg-red-50 px-2 py-0.5 text-xs font-bold text-red-800 dark:border-red-700/70 dark:bg-red-950/60 dark:text-red-300">
                @ {plan.checklistCount} lỗi trước Audit (có cả ảnh + Danh mục kiểm tra)
              </span>
            )}
          </div>

          <div className="mb-3 flex flex-wrap items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 p-1 dark:border-slate-700 dark:bg-slate-950/60">
            <button
              type="button"
              aria-pressed={activeNoteTab === 'self'}
              onClick={() => setActiveNoteTab('self')}
              className={`min-h-10 flex-1 rounded-lg px-3 text-sm font-semibold transition-colors ${
                activeNoteTab === 'self'
                  ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                  : 'text-slate-600 hover:bg-slate-200/70 dark:text-slate-300 dark:hover:bg-slate-800'
              }`}
            >
              Ghi chú của tôi
              {notes.text.trim() ? ` (${notes.text.trim().split('\n').filter(Boolean).length})` : ''}
            </button>
            <button
              type="button"
              aria-pressed={activeNoteTab === 'colleague'}
              onClick={() => setActiveNoteTab('colleague')}
              className={`inline-flex min-h-10 flex-1 items-center justify-center gap-1.5 rounded-lg px-3 text-sm font-semibold transition-colors ${
                activeNoteTab === 'colleague'
                  ? 'bg-sky-700 text-white dark:bg-sky-500 dark:text-slate-950'
                  : 'text-slate-600 hover:bg-slate-200/70 dark:text-slate-300 dark:hover:bg-slate-800'
              }`}
            >
              <Users className="h-4 w-4" />
              Ghi chú Zalo NV A
              {colleagueNotes.text.trim()
                ? ` (${colleagueNotes.text.trim().split('\n').filter(Boolean).length})`
                : ''}
            </button>
          </div>

          {activeNoteTab === 'self' ? (
            <textarea
              aria-label="Ghi chú của tôi"
              value={notes.text}
              onChange={(e) => notes.change(e.target.value)}
              onBlur={notes.commit}
              placeholder={NOTE_EXAMPLE}
              spellCheck={false}
              className={`${fieldClass()} min-h-64 flex-1 resize-y leading-relaxed`}
            />
          ) : (
            <textarea
              aria-label="Ghi chú Zalo từ đồng nghiệp"
              value={colleagueNotes.text}
              onChange={(e) => colleagueNotes.change(e.target.value)}
              onBlur={colleagueNotes.commit}
              placeholder={COLLEAGUE_EXAMPLE}
              spellCheck={false}
              className={`${fieldClass()} min-h-64 flex-1 resize-y border-sky-300 leading-relaxed dark:border-sky-700`}
            />
          )}

          <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
            Mỗi lỗi một dòng. Dán trực tiếp từ Zalo; thêm dấu <code className="font-mono-tabular font-bold">@</code> ở đầu hoặc cuối dòng để đánh dấu lỗi quan trọng cần xử lý trước Audit (vẫn gắn ảnh được).
          </p>
        </section>
      </div>

      {/* Interactive Visual Zalo Note-to-Photo Matcher */}
      {photos.length > 0 && noteCount > 0 && (
        <VisualPairingWorkbench
          isOpen={isMatcherOpen}
          onToggleOpen={() => setIsMatcherUserToggled(!isMatcherOpen)}
          photos={photos}
          photoById={photoById}
          photoIndexById={photoIndexById}
          similarPhotoMap={similarPhotoMap}
          plan={plan}
          customAssignments={customAssignments}
          hasCustomEdits={hasCustomMatcherEdits}
          onChangeAssignments={setCustomAssignments}
          onPreviewPhoto={(photoId) => {
            const idx = photoIndexById.get(photoId);
            if (idx !== undefined) setPreviewPhotoIndex(idx);
          }}
        />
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
            colleagueNotes.commit();
            props.onContinue(
              notes.text,
              colleagueNotes.text,
              hasCustomMatcherEdits ? customAssignments : undefined,
            );
          }}
          className="w-full sm:w-auto"
        >
          {props.isBuilding ? 'Đang xếp báo cáo' : 'Tiếp tục'}
          <ArrowRight className="h-5 w-5" />
        </BigButton>
      </div>

      {/* Lightbox for inspecting Zalo/site photos clearly before assigning */}
      {previewPhoto && previewPhotoIndex !== null && (
        <div
          className="fixed inset-0 z-50 flex flex-col bg-slate-950/92 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Xem trước ảnh"
          onClick={() => setPreviewPhotoIndex(null)}
        >
          <div
            className="mb-3 flex flex-wrap items-center justify-between gap-2 text-white"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-2 text-sm">
              <span className="font-mono-tabular font-bold">
                Ảnh #{previewPhotoIndex + 1}/{photos.length}
              </span>
              <span
                className={`rounded px-2 py-0.5 text-xs font-bold ${
                  previewPhoto.contributor === 'colleague' ? 'bg-sky-600' : 'bg-slate-700'
                }`}
              >
                {previewPhoto.contributor === 'colleague' ? 'Zalo NV A' : 'Ảnh của tôi'}
              </span>
              <span className="truncate text-slate-300">{previewPhoto.name}</span>
            </div>
            <div className="flex items-center gap-2">
              <BigButton
                kind="secondary"
                className="!min-h-9 !px-3 !text-sm"
                disabled={previewPhotoIndex === 0}
                onClick={() => setPreviewPhotoIndex((i) => (i !== null && i > 0 ? i - 1 : i))}
              >
                Ảnh trước
              </BigButton>
              <BigButton
                kind="secondary"
                className="!min-h-9 !px-3 !text-sm"
                disabled={previewPhotoIndex >= photos.length - 1}
                onClick={() =>
                  setPreviewPhotoIndex((i) =>
                    i !== null && i < photos.length - 1 ? i + 1 : i,
                  )
                }
              >
                Ảnh sau
              </BigButton>
              <button
                type="button"
                aria-label="Đóng xem ảnh"
                onClick={() => setPreviewPhotoIndex(null)}
                className="rounded-lg p-1.5 text-slate-300 hover:bg-white/15 hover:text-white"
              >
                <X className="h-6 w-6" />
              </button>
            </div>
          </div>
          <div
            className="flex flex-1 items-center justify-center overflow-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <img
              src={previewPhoto.dataUrl}
              alt={previewPhoto.name}
              className="max-h-[82dvh] max-w-[92vw] rounded-lg object-contain shadow-2xl"
            />
          </div>
        </div>
      )}
    </div>
  );
};

interface VisualPairingWorkbenchProps {
  isOpen: boolean;
  onToggleOpen: () => void;
  photos: StagingPhoto[];
  photoById: Map<string, StagingPhoto>;
  photoIndexById: Map<string, number>;
  similarPhotoMap: Map<string, { id: string; index: number; distance: number }[]>;
  plan: QuickPlan;
  customAssignments: Record<number, string[]>;
  hasCustomEdits: boolean;
  onChangeAssignments: React.Dispatch<React.SetStateAction<Record<number, string[]>>>;
  onPreviewPhoto: (photoId: string) => void;
}

const VisualPairingWorkbench: React.FC<VisualPairingWorkbenchProps> = ({
  isOpen,
  onToggleOpen,
  photos,
  photoById,
  photoIndexById,
  similarPhotoMap,
  plan,
  customAssignments,
  hasCustomEdits,
  onChangeAssignments,
  onPreviewPhoto,
}) => {
  const [selectedGroupIdx, setSelectedGroupIdx] = useState<number | null>(0);
  const [dragOverGroupIdx, setDragOverGroupIdx] = useState<number | null>(null);
  const [poolFilter, setPoolFilter] = useState<'all' | 'self' | 'colleague'>('all');

  // Effective mapping per group: custom edits if active, else plan's positional indices
  const effectiveMap = useMemo(() => {
    const map = new Map<number, string[]>();
    plan.groups.forEach((grp, idx) => {
      if (hasCustomEdits) {
        map.set(idx, customAssignments[idx] ?? []);
      } else {
        const ids = grp.photoIndices
          .slice(0, 3)
          .map((pIdx) => photos[pIdx]?.id)
          .filter((id): id is string => Boolean(id));
        map.set(idx, ids);
      }
    });
    return map;
  }, [plan.groups, photos, hasCustomEdits, customAssignments]);

  const materializeBaselineIfNeeded = (
    prev: Record<number, string[]>,
  ): Record<number, string[]> => {
    if (Object.keys(prev).length > 0 || hasCustomEdits) return prev;
    const base: Record<number, string[]> = {};
    effectiveMap.forEach((ids, idx) => {
      if (ids.length > 0) base[idx] = [...ids];
    });
    return base;
  };

  const assignedPhotoIds = useMemo(() => {
    const set = new Set<string>();
    effectiveMap.forEach((ids) => ids.forEach((id) => set.add(id)));
    return set;
  }, [effectiveMap]);

  const unassignedPhotos = useMemo(
    () =>
      photos.filter((p) => {
        if (assignedPhotoIds.has(p.id)) return false;
        if (poolFilter === 'self') return p.contributor !== 'colleague';
        if (poolFilter === 'colleague') return p.contributor === 'colleague';
        return true;
      }),
    [photos, assignedPhotoIds, poolFilter],
  );

  const assignPhotoToGroup = (
    photoId: string,
    targetGroupIdx: number,
    sourceGroupIdx?: number,
  ) => {
    onChangeAssignments((prev) => {
      const next = { ...materializeBaselineIfNeeded(prev) };
      if (sourceGroupIdx !== undefined) {
        next[sourceGroupIdx] = (next[sourceGroupIdx] ?? []).filter((id) => id !== photoId);
        if (next[sourceGroupIdx].length === 0) delete next[sourceGroupIdx];
      }
      const targetList = [...(next[targetGroupIdx] ?? [])];
      if (!targetList.includes(photoId) && targetList.length < 3) {
        targetList.push(photoId);
        next[targetGroupIdx] = targetList;
      }
      return next;
    });
  };

  const removePhotoFromGroup = (groupIdx: number, photoId: string) => {
    onChangeAssignments((prev) => {
      const next = { ...materializeBaselineIfNeeded(prev) };
      const filtered = (next[groupIdx] ?? []).filter((id) => id !== photoId);
      if (filtered.length > 0) next[groupIdx] = filtered;
      else delete next[groupIdx];
      return next;
    });
  };

  const handleSmartAutoPair = () => {
    const usedIds = new Set<string>();
    const next: Record<number, string[]> = {};
    // Keep any already assigned first
    effectiveMap.forEach((ids, idx) => {
      if (ids.length > 0) {
        next[idx] = [...ids];
        ids.forEach((id) => usedIds.add(id));
      }
    });
    // Match unmapped notes with unassigned photos matching contributor first
    const remainingPool = photos.filter((p) => !usedIds.has(p.id));
    plan.groups.forEach((grp, idx) => {
      if ((next[idx]?.length ?? 0) > 0) return;
      const wantColleague = grp.contributor === 'colleague';
      let matchIdx = remainingPool.findIndex((p) =>
        wantColleague ? p.contributor === 'colleague' : p.contributor !== 'colleague',
      );
      if (matchIdx < 0) matchIdx = 0;
      const picked = remainingPool.splice(matchIdx, 1)[0];
      if (picked) {
        next[idx] = [picked.id];
      }
    });
    onChangeAssignments(next);
  };

  const matchedCount = Array.from(effectiveMap.values()).filter((ids) => ids.length > 0).length;
  const leftoverCount = photos.length - assignedPhotoIds.size;

  return (
    <section className={`${cardClass} overflow-hidden`}>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-4 py-3 dark:border-slate-800 dark:bg-slate-950/60">
        <button
          type="button"
          onClick={onToggleOpen}
          className="flex min-w-0 items-center gap-2 text-left text-base font-bold text-slate-900 dark:text-slate-100"
        >
          <Link2 className="h-5 w-5 shrink-0 text-emerald-700 dark:text-emerald-400" />
          <span>Ghép ghi chú với ảnh (tối đa 3 góc ảnh / lỗi)</span>
          <span className="font-mono-tabular text-sm font-semibold text-slate-600 dark:text-slate-300">
            · {matchedCount}/{plan.groups.length} lỗi đã có ảnh · {leftoverCount} ảnh chờ ghép
          </span>
        </button>

        <div className="flex flex-wrap items-center gap-2">
          {isOpen && (
            <>
              <button
                type="button"
                onClick={handleSmartAutoPair}
                className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-emerald-600 bg-emerald-50 px-3 text-sm font-semibold text-emerald-900 hover:bg-emerald-100 dark:border-emerald-500 dark:bg-emerald-950/60 dark:text-emerald-200"
              >
                <Sparkles className="h-4 w-4" />
                Tự ghép theo người &amp; thứ tự
              </button>
              <button
                type="button"
                onClick={() => {
                  const empty: Record<number, string[]> = {};
                  plan.groups.forEach((_, idx) => {
                    empty[idx] = [];
                  });
                  onChangeAssignments(empty);
                }}
                className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-sm font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200"
              >
                <RotateCcw className="h-4 w-4" />
                Gỡ hết để tự ghép
              </button>
            </>
          )}
          <button
            type="button"
            onClick={onToggleOpen}
            className="min-h-9 rounded-lg border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200"
          >
            {isOpen ? 'Thu gọn' : 'Mở bàn ghép ảnh'}
          </button>
        </div>
      </div>

      {isOpen && (
        <div className="grid gap-4 p-4 lg:grid-cols-12">
          {/* Left: Parsed Notes accepting up to 3 photos */}
          <div className="space-y-2 lg:col-span-7">
            <p className="text-sm text-slate-600 dark:text-slate-300">
              Chọn một dòng ghi chú bên dưới rồi bấm vào ảnh bên phải, hoặc <strong>kéo thả ảnh</strong> trực tiếp vào dòng lỗi.
            </p>
            <ol className="space-y-2">
              {plan.groups.map((grp, idx) => {
                const assignedIds = effectiveMap.get(idx) ?? [];
                const isSelected = selectedGroupIdx === idx;
                const isDropTarget = dragOverGroupIdx === idx;
                return (
                  <li
                    key={idx}
                    onClick={() => setSelectedGroupIdx(idx)}
                    onDragOver={(e) => {
                      if (
                        e.dataTransfer.types.includes('application/x-addstep-photo') &&
                        assignedIds.length < 3
                      ) {
                        e.preventDefault();
                        e.dataTransfer.dropEffect = 'move';
                        setDragOverGroupIdx(idx);
                      }
                    }}
                    onDragLeave={() => {
                      if (dragOverGroupIdx === idx) setDragOverGroupIdx(null);
                    }}
                    onDrop={(e) => {
                      const raw = e.dataTransfer.getData('application/x-addstep-photo');
                      setDragOverGroupIdx(null);
                      if (!raw) return;
                      e.preventDefault();
                      try {
                        const payload = JSON.parse(raw) as {
                          photoId: string;
                          sourceGroupIdx?: number;
                        };
                        if (payload.photoId) {
                          assignPhotoToGroup(payload.photoId, idx, payload.sourceGroupIdx);
                        }
                      } catch {
                        // ignore
                      }
                    }}
                    className={`cursor-pointer rounded-xl border-2 p-2.5 transition-colors ${
                      isDropTarget
                        ? 'border-emerald-600 bg-emerald-50/70 dark:bg-emerald-950/40'
                        : isSelected
                          ? 'border-emerald-700 bg-emerald-50/40 dark:border-emerald-500 dark:bg-emerald-950/20'
                          : 'border-slate-200 bg-white hover:border-slate-300 dark:border-slate-700 dark:bg-slate-900'
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="mb-1 flex flex-wrap items-center gap-1.5 text-xs font-bold">
                          <span className="font-mono-tabular text-slate-500 dark:text-slate-400">
                            #{idx + 1}
                          </span>
                          {grp.contributor === 'colleague' && (
                            <span className="rounded bg-sky-100 px-1.5 py-0.5 text-sky-900 dark:bg-sky-950/70 dark:text-sky-200">
                              Zalo NV A
                            </span>
                          )}
                          {grp.isPreAuditPriority && (
                            <span className="rounded bg-red-100 px-1.5 py-0.5 text-red-800 dark:bg-red-950/70 dark:text-red-300">
                              @ Trước Audit
                            </span>
                          )}
                          {grp.isQuestion && (
                            <span className="rounded bg-sky-100 px-1.5 py-0.5 text-sky-900 dark:bg-sky-950/70 dark:text-sky-200">
                              ? Câu hỏi
                            </span>
                          )}
                          {grp.area && (
                            <span className="text-slate-900 dark:text-slate-100">
                              {grp.area}
                            </span>
                          )}
                        </div>
                        <p className="text-sm text-slate-800 dark:text-slate-200">{grp.details}</p>
                      </div>

                      <div className="flex shrink-0 items-center gap-1.5">
                        {assignedIds.map((pid) => {
                          const p = photoById.get(pid);
                          const pIdx = photoIndexById.get(pid);
                          if (!p) return null;
                          return (
                            <div
                              key={pid}
                              draggable
                              onDragStart={(e) => {
                                e.dataTransfer.setData(
                                  'application/x-addstep-photo',
                                  JSON.stringify({ photoId: pid, sourceGroupIdx: idx }),
                                );
                                e.dataTransfer.effectAllowed = 'move';
                              }}
                              onClick={(e) => e.stopPropagation()}
                              className="relative h-16 w-16 shrink-0 cursor-grab overflow-hidden rounded-lg border border-slate-300 bg-slate-100 active:cursor-grabbing dark:border-slate-600"
                            >
                              <img
                                src={p.dataUrl}
                                alt=""
                                onClick={() => onPreviewPhoto(pid)}
                                className="h-full w-full object-cover"
                              />
                              <span className="font-mono-tabular pointer-events-none absolute top-0.5 left-0.5 rounded bg-slate-900/80 px-1 text-[10px] font-bold text-white">
                                #{(pIdx ?? 0) + 1}
                              </span>
                              <button
                                type="button"
                                aria-label="Gỡ ảnh khỏi ghi chú"
                                onClick={() => removePhotoFromGroup(idx, pid)}
                                className="absolute top-0.5 right-0.5 flex h-5 w-5 items-center justify-center rounded-full bg-slate-900/85 text-white hover:bg-red-600"
                              >
                                <X className="h-3 w-3" />
                              </button>
                            </div>
                          );
                        })}
                        {assignedIds.length < 3 && (
                          <div className="flex h-16 w-16 flex-col items-center justify-center rounded-lg border border-dashed border-slate-300 text-center text-[11px] font-medium text-slate-500 dark:border-slate-600 dark:text-slate-400">
                            <span>{assignedIds.length}/3</span>
                            <span>{isSelected ? 'Chọn ảnh →' : 'Thả ảnh'}</span>
                          </div>
                        )}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ol>
          </div>

          {/* Right: Sticky Unassigned Photo Pool */}
          <div className="lg:col-span-5">
            <div className="sticky top-4 rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-700 dark:bg-slate-950/60">
              <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                <span className="font-mono-tabular text-sm font-bold text-slate-800 dark:text-slate-200">
                  Kho ảnh chưa ghép ({leftoverCount})
                </span>
                <div className="flex rounded-lg border border-slate-200 bg-white p-0.5 text-xs dark:border-slate-700 dark:bg-slate-900">
                  {[
                    { id: 'all' as const, label: 'Tất cả' },
                    { id: 'self' as const, label: 'Của tôi' },
                    { id: 'colleague' as const, label: 'NV A' },
                  ].map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setPoolFilter(tab.id)}
                      className={`rounded-md px-2 py-1 font-semibold ${
                        poolFilter === tab.id
                          ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                          : 'text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
              </div>

              {unassignedPhotos.length === 0 ? (
                <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-slate-300 py-8 text-center text-sm text-slate-500 dark:border-slate-700 dark:text-slate-400">
                  <Check className="mb-1 h-5 w-5 text-emerald-600" />
                  <span>Không còn ảnh nào chưa ghép trong mục này</span>
                </div>
              ) : (
                <ul className="grid max-h-[60dvh] grid-cols-3 gap-2 overflow-y-auto pr-0.5 sm:grid-cols-4 lg:grid-cols-3">
                  {unassignedPhotos.map((p) => {
                    const origIdx = photoIndexById.get(p.id) ?? 0;
                    const similar = similarPhotoMap.get(p.id)?.[0];
                    const canClickAssign =
                      selectedGroupIdx !== null &&
                      (effectiveMap.get(selectedGroupIdx)?.length ?? 0) < 3;
                    return (
                      <li
                        key={p.id}
                        draggable
                        onDragStart={(e) => {
                          e.dataTransfer.setData(
                            'application/x-addstep-photo',
                            JSON.stringify({ photoId: p.id }),
                          );
                          e.dataTransfer.effectAllowed = 'move';
                        }}
                        className="group relative cursor-grab overflow-hidden rounded-lg border border-slate-200 bg-white active:cursor-grabbing dark:border-slate-700 dark:bg-slate-900"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            if (canClickAssign && selectedGroupIdx !== null) {
                              assignPhotoToGroup(p.id, selectedGroupIdx);
                            } else {
                              onPreviewPhoto(p.id);
                            }
                          }}
                          className="block w-full"
                          title={
                            canClickAssign && selectedGroupIdx !== null
                              ? `Bấm để ghép vào lỗi #${selectedGroupIdx + 1}, hoặc kéo thả`
                              : 'Bấm để xem lớn hoặc kéo thả vào lỗi'
                          }
                        >
                          <img
                            src={p.dataUrl}
                            alt={`Ảnh ${origIdx + 1}`}
                            loading="lazy"
                            className="aspect-square w-full object-cover"
                          />
                        </button>
                        <span className="font-mono-tabular pointer-events-none absolute top-1 left-1 rounded bg-slate-900/80 px-1 text-[11px] font-bold text-white">
                          #{origIdx + 1}
                        </span>
                        <button
                          type="button"
                          aria-label={`Phóng to ảnh ${origIdx + 1}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            onPreviewPhoto(p.id);
                          }}
                          className="absolute top-1 right-1 flex h-6 w-6 items-center justify-center rounded-full bg-slate-900/75 text-white opacity-90 hover:bg-slate-900"
                        >
                          <Eye className="h-3.5 w-3.5" />
                        </button>
                        <span
                          className={`pointer-events-none absolute bottom-1 left-1 rounded px-1 text-[10px] font-bold text-white ${
                            p.contributor === 'colleague' ? 'bg-sky-700' : 'bg-slate-800/80'
                          }`}
                        >
                          {p.contributor === 'colleague' ? 'NV A' : 'Tôi'}
                        </span>
                        {similar && (
                          <span className="pointer-events-none absolute right-1 bottom-1 rounded bg-amber-400 px-1 text-[10px] font-bold text-slate-950">
                            ~#{similar.index + 1}
                          </span>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
