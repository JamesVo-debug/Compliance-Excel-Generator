import React, { memo, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Eye,
  GitMerge,
  GripVertical,
  ImagePlus,
  Navigation,
  Pencil,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import { FindingRow, InspectionReportDraft, StagingPhoto } from '../../types/report';
import { findSimilarPhotos } from '../../utils/imageHelpers';
import { toDdMmYyyy } from '../../utils/notePrep';
import { getBoardZoneVisual, ZoneShapeId } from '../../utils/reportColors';
import { ReviewFlag, ReviewSummary } from '../../utils/reviewFlags';
import { QUICK_ROW_IMAGE_MIME, QUICK_STAGING_MIME, ReviewRowHandlers } from './ReviewRow';
import { BigButton, fieldClass, useDelayedCommit } from './ui';

export const QUICK_CARD_MERGE_MIME = 'application/x-quick-card-merge';

type BasketFilter = 'unused' | 'all' | 'colleague' | 'self';

interface SplitBoardViewProps {
  draft: InspectionReportDraft;
  review: ReviewSummary;
  unused: StagingPhoto[];
  areas: string[];
  categories: string[];
  areaFilter: string;
  onChangeAreaFilter: (area: string) => void;
  highlightedRowId: string | null;
  rowMatchesFilters: (row: FindingRow) => boolean;
  handlers: ReviewRowHandlers;
  onUploadMorePhotos: (files: File[]) => void;
  onPhotosToRows: () => void;
  onAddRow: () => void;
  onSpawnRowFromPhoto: (photoId: string) => void;
  onQuickAttachStagingPhoto: (rowId: string, photo: StagingPhoto) => void;
  showEmptyFilterReset: boolean;
  onResetFilters: () => void;
  showAddRowButton: boolean;
}

const toIsoDate = (text: string) => {
  const ok = toDdMmYyyy(text);
  return ok ? ok.split('.').reverse().join('-') : '';
};

export const ZoneShapeGlyph: React.FC<{
  shape: ZoneShapeId;
  className?: string;
}> = ({ shape, className = 'h-3.5 w-3.5 shrink-0' }) => {
  switch (shape) {
    case 'circle':
      return (
        <svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true" className={className}>
          <circle cx="8" cy="8" r="6" />
        </svg>
      );
    case 'diamond':
      return (
        <svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true" className={className}>
          <polygon points="8,1.5 14.5,8 8,14.5 1.5,8" />
        </svg>
      );
    case 'triangle':
      return (
        <svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true" className={className}>
          <polygon points="8,2 14.5,13.5 1.5,13.5" />
        </svg>
      );
    case 'square':
      return (
        <svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true" className={className}>
          <rect x="2.5" y="2.5" width="11" height="11" rx="2" />
        </svg>
      );
    case 'hexagon':
      return (
        <svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true" className={className}>
          <polygon points="8,1.5 13.8,4.8 13.8,11.2 8,14.5 2.2,11.2 2.2,4.8" />
        </svg>
      );
    case 'octagon':
      return (
        <svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true" className={className}>
          <polygon points="5.5,1.5 10.5,1.5 14.5,5.5 14.5,10.5 10.5,14.5 5.5,14.5 1.5,10.5 1.5,5.5" />
        </svg>
      );
  }
};

export const SplitBoardView: React.FC<SplitBoardViewProps> = ({
  draft,
  review,
  unused,
  areas,
  categories,
  areaFilter,
  onChangeAreaFilter,
  highlightedRowId,
  rowMatchesFilters,
  handlers,
  onUploadMorePhotos,
  onPhotosToRows,
  onAddRow,
  onSpawnRowFromPhoto,
  onQuickAttachStagingPhoto,
  showEmptyFilterReset,
  onResetFilters,
  showAddRowButton,
}) => {
  const [basketFilter, setBasketFilter] = useState<BasketFilter>('unused');
  const [basketCollapsed, setBasketCollapsed] = useState(false);
  const [isBasketDragOver, setIsBasketDragOver] = useState(false);
  const [isSpawnDragOver, setIsSpawnDragOver] = useState(false);
  const [pickedPhotoId, setPickedPhotoId] = useState<string | null>(null);
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const [editingRowId, setEditingRowId] = useState<string | null>(null);
  const uploadRef = useRef<HTMLInputElement>(null);

  const allRows = useMemo(() => draft.sections.flatMap((s) => s.rows), [draft.sections]);

  const flatIndexedRows = useMemo(() => {
    let idx = 0;
    return draft.sections.flatMap((section) =>
      section.rows.map((row) => {
        idx += 1;
        return { row, number: idx, sectionTitle: section.title };
      }),
    );
  }, [draft.sections]);

  const visibleRows = useMemo(
    () => flatIndexedRows.filter((item) => rowMatchesFilters(item.row)),
    [flatIndexedRows, rowMatchesFilters],
  );

  // Build unique visual zone legend entries from all rows so colors/shapes double as instant filters
  const zoneLegend = useMemo(() => {
    const map = new Map<
      string,
      {
        rawNames: string[];
        visual: ReturnType<typeof getBoardZoneVisual>;
        count: number;
        unmatchedCount: number;
      }
    >();

    for (const row of allRows) {
      const visual = getBoardZoneVisual(row.area, draft.factoryId);
      const key = row.area.trim() ? visual.canonicalArea.toLowerCase() : '__empty__';
      const existing = map.get(key);
      if (existing) {
        existing.count += 1;
        if (row.images.length === 0) existing.unmatchedCount += 1;
        if (row.area.trim() && !existing.rawNames.includes(row.area.trim())) {
          existing.rawNames.push(row.area.trim());
        }
      } else {
        map.set(key, {
          rawNames: row.area.trim() ? [row.area.trim()] : [],
          visual,
          count: 1,
          unmatchedCount: row.images.length === 0 ? 1 : 0,
        });
      }
    }
    return Array.from(map.entries()).map(([key, val]) => ({ key, ...val }));
  }, [allRows, draft.factoryId]);

  const unusedIds = useMemo(() => new Set(unused.map((p) => p.id)), [unused]);
  const stagingIndexMap = useMemo(
    () => new Map(draft.stagingPhotos.map((p, idx) => [p.id, idx])),
    [draft.stagingPhotos],
  );
  const similarPhotoMap = useMemo(
    () => findSimilarPhotos(draft.stagingPhotos, 8),
    [draft.stagingPhotos],
  );

  const colleagueCount = useMemo(
    () => draft.stagingPhotos.filter((p) => p.contributor === 'colleague').length,
    [draft.stagingPhotos],
  );
  const selfCount = draft.stagingPhotos.length - colleagueCount;

  const basketPhotos = useMemo(() => {
    switch (basketFilter) {
      case 'unused':
        return unused;
      case 'colleague':
        return draft.stagingPhotos.filter((p) => p.contributor === 'colleague');
      case 'self':
        return draft.stagingPhotos.filter((p) => p.contributor !== 'colleague');
      default:
        return draft.stagingPhotos;
    }
  }, [basketFilter, draft.stagingPhotos, unused]);

  const pickedPhoto = useMemo(
    () => (pickedPhotoId ? draft.stagingPhotos.find((p) => p.id === pickedPhotoId) ?? null : null),
    [draft.stagingPhotos, pickedPhotoId],
  );

  const editingRowItem = useMemo(
    () => (editingRowId ? flatIndexedRows.find((item) => item.row.id === editingRowId) ?? null : null),
    [editingRowId, flatIndexedRows],
  );

  const lightboxPhoto =
    lightboxIndex !== null && lightboxIndex >= 0 && lightboxIndex < basketPhotos.length
      ? basketPhotos[lightboxIndex]
      : null;

  const handleTapAttach = (rowId: string) => {
    if (!pickedPhoto) return false;
    onQuickAttachStagingPhoto(rowId, pickedPhoto);
    // Advance cleanly to next unused photo for game-like streak sorting!
    if (unusedIds.has(pickedPhoto.id)) {
      const curIdx = unused.findIndex((p) => p.id === pickedPhoto.id);
      const nextUnused = unused[curIdx + 1] ?? unused.find((p) => p.id !== pickedPhoto.id);
      setPickedPhotoId(nextUnused?.id ?? null);
    }
    return true;
  };

  return (
    <div
      className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(300px,33%)_1fr] xl:grid-cols-[minmax(340px,31%)_1fr]"
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          if (lightboxIndex !== null) setLightboxIndex(null);
          else if (editingRowId) setEditingRowId(null);
          else if (pickedPhotoId) setPickedPhotoId(null);
        }
      }}
    >
      {/* LEFT PANE: Sticky Image Basket */}
      <aside
        aria-label="Giỏ ảnh hiện trường"
        onDragOver={(e) => {
          if (e.dataTransfer.types.includes(QUICK_ROW_IMAGE_MIME)) {
            e.preventDefault();
            setIsBasketDragOver(true);
          }
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
            setIsBasketDragOver(false);
          }
        }}
        onDrop={(e) => {
          const raw = e.dataTransfer.getData(QUICK_ROW_IMAGE_MIME);
          setIsBasketDragOver(false);
          if (!raw) return;
          e.preventDefault();
          try {
            const payload = JSON.parse(raw) as { rowId: string; imageId: string };
            if (payload.rowId && payload.imageId) {
              handlers.onRemovePhoto(payload.rowId, payload.imageId);
            }
          } catch {
            // ignore
          }
        }}
        className={`flex flex-col overflow-hidden rounded-2xl border bg-white transition-colors lg:sticky lg:top-16 lg:h-[calc(100dvh-7.5rem)] dark:bg-slate-900 ${
          isBasketDragOver
            ? 'border-emerald-600 ring-3 ring-emerald-600/30 dark:border-emerald-400'
            : 'border-slate-200 dark:border-slate-800'
        }`}
      >
        <input
          ref={uploadRef}
          type="file"
          multiple
          accept="image/*,.heic,.heif"
          className="hidden"
          onChange={(e) => {
            const files = Array.from(e.target.files ?? []);
            e.target.value = '';
            if (files.length > 0) onUploadMorePhotos(files);
          }}
        />

        {/* Basket Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-3.5 py-2.5 dark:border-slate-800">
          <button
            type="button"
            onClick={() => setBasketCollapsed((v) => !v)}
            className="flex items-center gap-2 text-left text-base font-bold text-slate-900 lg:pointer-events-none dark:text-slate-100"
          >
            <span className="lg:hidden">
              {basketCollapsed ? (
                <ChevronDown className="h-4 w-4" />
              ) : (
                <ChevronUp className="h-4 w-4" />
              )}
            </span>
            <span>Giỏ ảnh</span>
            <span className="font-mono-tabular text-xs font-semibold text-emerald-700 dark:text-emerald-400">
              {unused.length} chưa ghép · {draft.stagingPhotos.length} tổng
            </span>
          </button>

          <button
            type="button"
            onClick={() => uploadRef.current?.click()}
            className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold whitespace-nowrap text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
          >
            <ImagePlus className="h-3.5 w-3.5" />
            Thêm ảnh
          </button>
        </div>

        {/* Basket Filter Bar */}
        {!basketCollapsed && (
          <>
            <div className="flex flex-wrap items-center gap-1 border-b border-slate-100 bg-slate-50/80 px-3 py-2 dark:border-slate-800 dark:bg-slate-950/60">
              {[
                { id: 'unused' as const, label: `Chưa ghép (${unused.length})`, show: true },
                { id: 'all' as const, label: `Tất cả (${draft.stagingPhotos.length})`, show: true },
                {
                  id: 'colleague' as const,
                  label: `NV A (${colleagueCount})`,
                  show: colleagueCount > 0,
                },
                {
                  id: 'self' as const,
                  label: `Tôi (${selfCount})`,
                  show: colleagueCount > 0 && selfCount > 0,
                },
              ]
                .filter((t) => t.show)
                .map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setBasketFilter(tab.id)}
                    className={`font-mono-tabular min-h-8 rounded-md px-2.5 text-xs font-semibold whitespace-nowrap transition-colors ${
                      basketFilter === tab.id
                        ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                        : 'text-slate-600 hover:bg-slate-200/70 dark:text-slate-300 dark:hover:bg-slate-800'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
            </div>

            {/* Active Tap-to-Pair Banner */}
            {pickedPhoto && (
              <div className="flex items-center justify-between gap-2 border-b border-emerald-200 bg-emerald-50 px-3 py-2 text-xs dark:border-emerald-900 dark:bg-emerald-950/50">
                <div className="flex min-w-0 items-center gap-2">
                  <img
                    src={pickedPhoto.dataUrl}
                    alt=""
                    className="h-8 w-8 shrink-0 rounded-md border border-emerald-500 object-cover"
                  />
                  <span className="truncate font-semibold text-emerald-950 dark:text-emerald-100">
                    Đang cầm ảnh #{(stagingIndexMap.get(pickedPhoto.id) ?? 0) + 1} — chạm thẻ lỗi để thả vào
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setPickedPhotoId(null)}
                  aria-label="Bỏ chọn ảnh"
                  className="shrink-0 rounded p-1 text-emerald-800 hover:bg-emerald-200/70 dark:text-emerald-200 dark:hover:bg-emerald-900"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            )}

            {/* Scrollable Photo Grid */}
            <div className="flex-1 overflow-y-auto p-3">
              {basketPhotos.length === 0 ? (
                <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 px-4 py-8 text-center dark:border-slate-700">
                  <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
                    {isBasketDragOver
                      ? 'Thả ảnh vào đây để gỡ khỏi thẻ'
                      : basketFilter === 'unused'
                        ? 'Tất cả ảnh đã được ghép!'
                        : 'Chưa có ảnh nào trong mục này.'}
                  </p>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    Kéo ảnh từ thẻ bên phải thả ngược về đây nếu muốn gỡ ra.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-2 xl:grid-cols-3">
                  {basketPhotos.map((p, listIdx) => {
                    const origIdx = stagingIndexMap.get(p.id) ?? listIdx;
                    const isPicked = pickedPhotoId === p.id;
                    const isUsed = !unusedIds.has(p.id);
                    const similar = similarPhotoMap.get(p.id)?.[0];

                    return (
                      <div
                        key={p.id}
                        draggable
                        onDragStart={(e) => {
                          e.dataTransfer.setData(
                            QUICK_STAGING_MIME,
                            JSON.stringify({ photoId: p.id }),
                          );
                          e.dataTransfer.effectAllowed = 'copyMove';
                          setPickedPhotoId(p.id);
                        }}
                        className={`group relative aspect-square cursor-grab overflow-hidden rounded-xl border-2 bg-slate-100 transition-transform active:cursor-grabbing dark:bg-slate-800 ${
                          isPicked
                            ? 'scale-[0.98] border-emerald-600 ring-3 ring-emerald-500/30 dark:border-emerald-400'
                            : 'border-slate-200 hover:border-slate-400 dark:border-slate-700 dark:hover:border-slate-500'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => setPickedPhotoId(isPicked ? null : p.id)}
                          aria-pressed={isPicked}
                          aria-label={`Chọn hoặc kéo ảnh ${origIdx + 1}`}
                          className="block h-full w-full"
                        >
                          <img
                            src={p.dataUrl}
                            alt={`Ảnh ${origIdx + 1}`}
                            loading="lazy"
                            className={`h-full w-full object-cover transition-opacity ${
                              isUsed && basketFilter === 'all' ? 'opacity-65' : ''
                            }`}
                          />
                        </button>

                        {/* Index */}
                        <span className="font-mono-tabular pointer-events-none absolute top-1 left-1 rounded bg-slate-900/80 px-1.5 py-0.5 text-[11px] font-bold text-white">
                          #{origIdx + 1}
                        </span>

                        {/* Zoom button */}
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setLightboxIndex(listIdx);
                          }}
                          aria-label={`Phóng to ảnh ${origIdx + 1}`}
                          className="absolute top-1 right-1 flex h-7 w-7 items-center justify-center rounded-full bg-slate-900/80 text-white opacity-90 transition-opacity hover:bg-slate-950 lg:opacity-0 lg:group-hover:opacity-100 focus:opacity-100"
                        >
                          <Eye className="h-3.5 w-3.5" />
                        </button>

                        {/* Selected check */}
                        {isPicked && (
                          <span className="pointer-events-none absolute inset-0 flex items-center justify-center bg-emerald-700/20">
                            <span className="flex h-7 w-7 items-center justify-center rounded-full bg-emerald-700 text-white shadow">
                              <Check className="h-4 w-4" />
                            </span>
                          </span>
                        )}

                        {/* Contributor & similarity indicators */}
                        {p.contributor === 'colleague' && (
                          <span className="pointer-events-none absolute bottom-1 left-1 rounded bg-sky-700 px-1.5 py-0.5 text-[10px] font-bold text-white">
                            NV A
                          </span>
                        )}
                        {similar && (
                          <span
                            title={`Ảnh có góc chụp giống ảnh #${similar.index + 1}`}
                            className="font-mono-tabular pointer-events-none absolute right-1 bottom-1 rounded bg-amber-400 px-1 py-0.5 text-[10px] font-bold text-slate-950"
                          >
                            ~#{similar.index + 1}
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Footer Spawn Drop Zone */}
            <div
              onDragOver={(e) => {
                if (e.dataTransfer.types.includes(QUICK_STAGING_MIME)) {
                  e.preventDefault();
                  setIsSpawnDragOver(true);
                }
              }}
              onDragLeave={() => setIsSpawnDragOver(false)}
              onDrop={(e) => {
                const raw = e.dataTransfer.getData(QUICK_STAGING_MIME);
                setIsSpawnDragOver(false);
                if (!raw) return;
                e.preventDefault();
                try {
                  const payload = JSON.parse(raw) as { photoId?: string };
                  if (payload.photoId) {
                    onSpawnRowFromPhoto(payload.photoId);
                    setPickedPhotoId(null);
                  }
                } catch {
                  // ignore
                }
              }}
              className={`border-t px-3 py-2.5 text-center transition-colors dark:border-slate-800 ${
                isSpawnDragOver
                  ? 'border-emerald-600 bg-emerald-50 text-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-100'
                  : 'border-slate-200 bg-slate-50/70 text-slate-600 dark:bg-slate-950/50 dark:text-slate-300'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-medium">
                  {isSpawnDragOver
                    ? 'Thả vào đây để tạo thẻ lỗi mới'
                    : 'Thả ảnh xuống đây để tách thẻ mới'}
                </span>
                {unused.length > 0 && (
                  <button
                    type="button"
                    onClick={onPhotosToRows}
                    className="rounded-lg border border-emerald-600 bg-white px-2.5 py-1 font-semibold whitespace-nowrap text-emerald-800 hover:bg-emerald-50 dark:border-emerald-500 dark:bg-slate-900 dark:text-emerald-300"
                  >
                    Tách hết ({unused.length})
                  </button>
                )}
              </div>
            </div>
          </>
        )}
      </aside>

      {/* RIGHT PANE: Zone Color Legend + 2-Column Color-Coded Issue Cards */}
      <div className="min-w-0 space-y-3">
        {/* Visual Zone Legend ("Show, Don't Tell" Color & Shape Key + Instant Filter) */}
        {zoneLegend.length > 1 && (
          <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 dark:border-slate-800 dark:bg-slate-900">
            <span className="mr-1 text-xs font-semibold text-slate-500 dark:text-slate-400">
              Màu khu vực:
            </span>
            <button
              type="button"
              onClick={() => onChangeAreaFilter('ALL')}
              className={`font-mono-tabular inline-flex min-h-8 items-center rounded-lg border px-2.5 text-xs font-semibold whitespace-nowrap transition-colors ${
                areaFilter === 'ALL'
                  ? 'border-slate-900 bg-slate-900 text-white dark:border-slate-100 dark:bg-slate-100 dark:text-slate-900'
                  : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
              }`}
            >
              Tất cả ({allRows.length})
            </button>
            {zoneLegend.map((item) => {
              const targetFilterValue = item.key === '__empty__' ? '__empty__' : item.rawNames[0] ?? item.visual.canonicalArea;
              const isSelected =
                areaFilter === targetFilterValue ||
                (item.key !== '__empty__' &&
                  item.rawNames.some((n) => n.toLowerCase() === areaFilter.toLowerCase()));
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => onChangeAreaFilter(isSelected ? 'ALL' : targetFilterValue)}
                  className={`inline-flex min-h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold whitespace-nowrap transition-colors ${
                    isSelected ? item.visual.legendActiveClass : item.visual.legendIdleClass
                  }`}
                >
                  <ZoneShapeGlyph
                    shape={item.visual.shape}
                    className={`h-3 w-3 shrink-0 ${isSelected ? 'text-current' : item.visual.glyphClass}`}
                  />
                  <span className="max-w-36 truncate">{item.visual.canonicalArea}</span>
                  <span className="font-mono-tabular opacity-75">{item.count}</span>
                </button>
              );
            })}
          </div>
        )}

        {/* 2-Column Slim Color-Coded Cards Grid */}
        {visibleRows.length > 0 ? (
          <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
            {visibleRows.map(({ row, number }) => (
              <BoardIssueCard
                key={row.id}
                row={row}
                number={number}
                factoryId={draft.factoryId}
                flags={review.byRow.get(row.id) ?? []}
                isHighlighted={highlightedRowId === row.id}
                hasPickedPhoto={Boolean(pickedPhoto)}
                pickedPhotoIndex={
                  pickedPhoto ? (stagingIndexMap.get(pickedPhoto.id) ?? 0) + 1 : null
                }
                onTapAttach={() => handleTapAttach(row.id)}
                onOpenEditDrawer={() => setEditingRowId(row.id)}
                handlers={handlers}
              />
            ))}

            {showAddRowButton && (
              <button
                type="button"
                onClick={onAddRow}
                onDragOver={(e) => {
                  if (e.dataTransfer.types.includes(QUICK_STAGING_MIME)) {
                    e.preventDefault();
                    setIsSpawnDragOver(true);
                  }
                }}
                onDragLeave={() => setIsSpawnDragOver(false)}
                onDrop={(e) => {
                  const raw = e.dataTransfer.getData(QUICK_STAGING_MIME);
                  setIsSpawnDragOver(false);
                  if (!raw) return;
                  e.preventDefault();
                  try {
                    const { photoId } = JSON.parse(raw) as { photoId?: string };
                    if (photoId) {
                      onSpawnRowFromPhoto(photoId);
                      setPickedPhotoId(null);
                    }
                  } catch {
                    // ignore
                  }
                }}
                className={`flex min-h-44 flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed p-6 transition-colors ${
                  isSpawnDragOver
                    ? 'border-emerald-600 bg-emerald-50/70 text-emerald-900 dark:border-emerald-400 dark:bg-emerald-950/40 dark:text-emerald-100'
                    : 'border-slate-300 bg-white/60 text-slate-600 hover:border-emerald-600 hover:bg-emerald-50/40 hover:text-emerald-900 dark:border-slate-700 dark:bg-slate-900/40 dark:text-slate-300 dark:hover:border-emerald-500 dark:hover:text-emerald-200'
                }`}
              >
                <Plus className="h-6 w-6" />
                <span className="text-sm font-semibold">
                  {isSpawnDragOver ? 'Thả ảnh để tạo thẻ mới' : 'Thêm thẻ lỗi mới (hoặc thả ảnh)'}
                </span>
              </button>
            )}
          </div>
        ) : (
          showEmptyFilterReset && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
              <p className="text-base font-semibold">Không có thẻ lỗi nào khớp bộ lọc hiện tại.</p>
              <BigButton onClick={onResetFilters}>Hiện tất cả lỗi</BigButton>
            </div>
          )
        )}
      </div>

      {/* Basket Lightbox */}
      {lightboxPhoto && lightboxIndex !== null && (
        <div
          className="fixed inset-0 z-50 flex flex-col bg-slate-950/92 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Xem lớn ảnh trong giỏ"
          onClick={() => setLightboxIndex(null)}
        >
          <div
            className="mb-3 flex items-center justify-between text-white"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-2 text-sm">
              <span className="font-mono-tabular font-bold">
                Ảnh #{(stagingIndexMap.get(lightboxPhoto.id) ?? lightboxIndex) + 1}
              </span>
              {lightboxPhoto.contributor === 'colleague' && (
                <span className="rounded bg-sky-600 px-2 py-0.5 text-xs font-bold">Zalo NV A</span>
              )}
              <span className="truncate text-slate-300">{lightboxPhoto.name}</span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setPickedPhotoId(lightboxPhoto.id);
                  setLightboxIndex(null);
                }}
                className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500"
              >
                Cầm ảnh này để ghép
              </button>
              <button
                type="button"
                aria-label="Đóng"
                onClick={() => setLightboxIndex(null)}
                className="rounded-lg p-1.5 text-slate-300 hover:bg-white/15 hover:text-white"
              >
                <X className="h-6 w-6" />
              </button>
            </div>
          </div>

          <div
            className="relative flex flex-1 items-center justify-center overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            {lightboxIndex > 0 && (
              <button
                type="button"
                aria-label="Ảnh trước"
                onClick={() => setLightboxIndex((i) => (i !== null && i > 0 ? i - 1 : i))}
                className="absolute left-2 rounded-full bg-slate-900/75 p-2.5 text-white hover:bg-slate-800"
              >
                <ChevronLeft className="h-6 w-6" />
              </button>
            )}
            <img
              src={lightboxPhoto.dataUrl}
              alt={lightboxPhoto.name}
              className="max-h-[82dvh] max-w-[90vw] rounded-lg object-contain shadow-2xl"
            />
            {lightboxIndex < basketPhotos.length - 1 && (
              <button
                type="button"
                aria-label="Ảnh sau"
                onClick={() =>
                  setLightboxIndex((i) =>
                    i !== null && i < basketPhotos.length - 1 ? i + 1 : i,
                  )
                }
                className="absolute right-2 rounded-full bg-slate-900/75 p-2.5 text-white hover:bg-slate-800"
              >
                <ChevronRight className="h-6 w-6" />
              </button>
            )}
          </div>
        </div>
      )}

      {/* Lightweight Detail Edit Modal for Secondary Fields */}
      {editingRowItem && (
        <CardDetailDrawer
          row={editingRowItem.row}
          number={editingRowItem.number}
          areas={areas}
          categories={categories}
          onClose={() => setEditingRowId(null)}
          onEdit={handlers.onEdit}
          onTogglePreAudit={handlers.onTogglePreAudit}
          onDelete={() => {
            handlers.onAction(editingRowItem.row.id, 'remove');
            setEditingRowId(null);
          }}
        />
      )}
    </div>
  );
};

/* ---------- Slim Color- & Shape-Coded Board Card ---------- */

interface BoardIssueCardProps {
  row: FindingRow;
  number: number;
  factoryId?: string;
  flags: ReviewFlag[];
  isHighlighted: boolean;
  hasPickedPhoto: boolean;
  pickedPhotoIndex: number | null;
  onTapAttach: () => boolean;
  onOpenEditDrawer: () => void;
  handlers: ReviewRowHandlers;
}

const BoardIssueCard = memo<BoardIssueCardProps>(function BoardIssueCard({
  row,
  number,
  factoryId,
  flags,
  isHighlighted,
  hasPickedPhoto,
  pickedPhotoIndex,
  onTapAttach,
  onOpenEditDrawer,
  handlers,
}) {
  const [isCardDropOver, setIsCardDropOver] = useState(false);
  const [dragSwapOverSlot, setDragSwapOverSlot] = useState<number | null>(null);
  const [cardMergeTarget, setCardMergeTarget] = useState(false);
  const [pendingCardMerge, setPendingCardMerge] = useState<{
    sourceRowId: string;
    sourceNumber?: number;
  } | null>(null);

  const zone = useMemo(() => getBoardZoneVisual(row.area, factoryId), [row.area, factoryId]);
  const descField = useDelayedCommit(row.details, (next) =>
    handlers.onEdit(row.id, { details: next }, 'Sửa mô tả'),
  );

  const dupFlags = flags.filter((f) => f.code === 'duplicate');
  const questionFlags = flags.filter((f) => f.code === 'question');
  const slots = [0, 1, 2];

  const handleSlotDrop = (e: React.DragEvent, targetSlotIdx: number) => {
    e.preventDefault();
    e.stopPropagation();
    setIsCardDropOver(false);
    setDragSwapOverSlot(null);
    setCardMergeTarget(false);

    const existingImg = row.images[targetSlotIdx];

    if (e.dataTransfer.types.includes(QUICK_STAGING_MIME)) {
      const raw = e.dataTransfer.getData(QUICK_STAGING_MIME);
      if (!raw) return;
      try {
        const { photoId } = JSON.parse(raw) as { photoId: string };
        if (photoId) {
          handlers.onDropStagingPhoto(row.id, photoId, existingImg?.id);
        }
      } catch {
        // ignore
      }
      return;
    }

    if (e.dataTransfer.types.includes(QUICK_ROW_IMAGE_MIME)) {
      const raw = e.dataTransfer.getData(QUICK_ROW_IMAGE_MIME);
      if (!raw) return;
      try {
        const payload = JSON.parse(raw) as {
          rowId: string;
          imageId: string;
          index: number;
        };
        if (payload.rowId === row.id) {
          const toIdx = Math.min(targetSlotIdx, Math.max(0, row.images.length - 1));
          if (payload.index !== toIdx) {
            handlers.onReorderPhoto(row.id, payload.index, toIdx);
          }
        } else if (existingImg) {
          handlers.onTransferPhoto(payload.rowId, payload.imageId, row.id, 'swap', existingImg.id);
        } else if (row.images.length < 3) {
          handlers.onTransferPhoto(payload.rowId, payload.imageId, row.id, 'move');
        }
      } catch {
        // ignore
      }
      return;
    }

    const files = Array.from(e.dataTransfer.files ?? []).filter(
      (f) => f.type.startsWith('image/') || /\.(heic|heif)$/i.test(f.name),
    );
    if (files.length > 0) {
      handlers.onDropLocalFiles(row.id, files);
    }
  };

  return (
    <article
      id={`review-row-${row.id}`}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes(QUICK_CARD_MERGE_MIME)) {
          e.preventDefault();
          setCardMergeTarget(true);
          return;
        }
        if (
          e.dataTransfer.types.includes(QUICK_STAGING_MIME) ||
          e.dataTransfer.types.includes(QUICK_ROW_IMAGE_MIME) ||
          e.dataTransfer.types.includes('Files')
        ) {
          e.preventDefault();
          setIsCardDropOver(true);
        }
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
          setIsCardDropOver(false);
          setDragSwapOverSlot(null);
          setCardMergeTarget(false);
        }
      }}
      onDrop={(e) => {
        if (e.dataTransfer.types.includes(QUICK_CARD_MERGE_MIME)) {
          e.preventDefault();
          setCardMergeTarget(false);
          const raw = e.dataTransfer.getData(QUICK_CARD_MERGE_MIME);
          try {
            const { sourceRowId, sourceNumber } = JSON.parse(raw) as {
              sourceRowId: string;
              sourceNumber?: number;
            };
            if (sourceRowId && sourceRowId !== row.id) {
              setPendingCardMerge({ sourceRowId, sourceNumber });
            }
          } catch {
            // ignore
          }
          return;
        }
        // Dropping on the card body appends to next open slot
        const targetIdx = Math.min(row.images.length, 2);
        handleSlotDrop(e, targetIdx);
      }}
      onClick={(e) => {
        if (!hasPickedPhoto || row.images.length >= 3) return;
        const target = e.target as HTMLElement;
        if (target.closest('button, textarea, input')) return;
        onTapAttach();
      }}
      className={`group/card relative flex flex-col justify-between rounded-2xl border p-3.5 transition-all duration-150 ${zone.cardClass} ${
        cardMergeTarget
          ? 'ring-3 ring-amber-500 scale-[1.01]'
          : isCardDropOver
            ? 'ring-3 ring-emerald-600 shadow-sm'
            : isHighlighted
              ? 'ring-3 ring-amber-500 shadow-sm'
              : hasPickedPhoto && row.images.length < 3
                ? 'cursor-pointer hover:ring-2 hover:ring-emerald-600/70'
                : ''
      }`}
    >
      {/* Slim Header: Zone Shape + #Index + Zone Name (clean text) + Quick Icons */}
      <div>
        <div
          className={`mb-2.5 flex items-center justify-between gap-2 border-b pb-2 ${zone.headerBorderClass}`}
        >
          <div className="flex min-w-0 items-center gap-1.5">
            <span
              draggable
              onDragStart={(e) => {
                e.stopPropagation();
                e.dataTransfer.setData(
                  QUICK_CARD_MERGE_MIME,
                  JSON.stringify({ sourceRowId: row.id, sourceNumber: number }),
                );
                e.dataTransfer.effectAllowed = 'move';
              }}
              title="Kéo thẻ này thả sang thẻ khác để gộp trùng lặp"
              className="cursor-grab text-slate-400 hover:text-slate-700 active:cursor-grabbing dark:text-slate-500 dark:hover:text-slate-200"
            >
              <GripVertical className="h-3.5 w-3.5" />
            </span>
            <ZoneShapeGlyph shape={zone.shape} className={`h-3.5 w-3.5 shrink-0 ${zone.glyphClass}`} />
            <span className="font-mono-tabular text-xs font-bold opacity-80">#{number}</span>
            <span className="opacity-35" aria-hidden="true">
              ·
            </span>
            <span
              title={row.area || 'Chưa rõ khu vực'}
              className={`truncate text-xs font-semibold ${zone.areaTextClass}`}
            >
              {row.area.trim() || 'Chưa rõ khu vực'}
            </span>
            {row.contributor === 'colleague' && (
              <>
                <span className="opacity-35" aria-hidden="true">
                  ·
                </span>
                <span className="shrink-0 text-[11px] font-semibold text-sky-700 dark:text-sky-300">
                  NV A
                </span>
              </>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              onClick={() => handlers.onTogglePreAudit(row.id)}
              aria-pressed={Boolean(row.isPreAuditPriority)}
              title={
                row.isPreAuditPriority
                  ? 'Đang ghim @ Trước Audit (vào cả Bảng lỗi & Danh mục)'
                  : 'Đánh dấu @ Trước Audit'
              }
              className={`min-h-7 rounded-md px-2 text-xs font-bold whitespace-nowrap transition-colors ${
                row.isPreAuditPriority
                  ? 'bg-emerald-700 text-white dark:bg-emerald-500 dark:text-slate-950'
                  : 'text-slate-600 hover:bg-black/5 dark:text-slate-300 dark:hover:bg-white/10'
              }`}
            >
              @{row.isPreAuditPriority ? ' Audit' : ''}
            </button>

            <button
              type="button"
              onClick={onOpenEditDrawer}
              aria-label={`Chỉnh chi tiết thẻ #${number}`}
              title="Sửa khu vực, PIC, hạn hoàn thành, phân loại..."
              className="flex h-7 w-7 items-center justify-center rounded-md text-slate-600 hover:bg-black/5 dark:text-slate-300 dark:hover:bg-white/10"
            >
              <Pencil className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Description ONLY — primary readable focus (auto-grows when merged) */}
        <textarea
          aria-label={`Mô tả thẻ #${number}`}
          rows={Math.min(5, Math.max(2, descField.text.split('\n').length))}
          value={descField.text}
          onChange={(e) => descField.change(e.target.value)}
          onBlur={descField.commit}
          placeholder="Nhập mô tả lỗi hiện trường..."
          className="w-full resize-none rounded-lg border border-transparent bg-transparent px-1.5 py-1 text-[15px] leading-snug font-medium text-slate-900 placeholder:text-slate-400 hover:bg-white/50 focus:border-slate-300 focus:bg-white focus:outline-none dark:text-slate-100 dark:placeholder:text-slate-500 dark:hover:bg-slate-900/40 dark:focus:border-slate-600 dark:focus:bg-slate-900"
        />

        {/* Inline Choice Bar when another card is dragged onto this card */}
        {pendingCardMerge && (
          <div className="mt-1.5 flex flex-wrap items-center justify-between gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 py-1.5 text-xs font-semibold text-emerald-950 dark:border-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-100">
            <span>
              Gộp từ thẻ {pendingCardMerge.sourceNumber ? `#${pendingCardMerge.sourceNumber}` : 'khác'}:
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  handlers.onMergeDuplicate(row.id, pendingCardMerge.sourceRowId);
                  setPendingCardMerge(null);
                }}
                className="min-h-7 rounded bg-emerald-700 px-2 text-xs font-semibold text-white hover:bg-emerald-800 dark:bg-emerald-600"
              >
                Gộp ảnh + mô tả
              </button>
              <button
                type="button"
                onClick={() => {
                  handlers.onMergeDuplicate(row.id, pendingCardMerge.sourceRowId, {
                    keepEmptyShell: true,
                  });
                  setPendingCardMerge(null);
                }}
                className="min-h-7 rounded border border-emerald-700 bg-white px-2 text-xs font-semibold text-emerald-900 hover:bg-emerald-100 dark:border-emerald-500 dark:bg-slate-900 dark:text-emerald-200"
              >
                Chuyển ảnh, giữ vỏ thẻ
              </button>
              <button
                type="button"
                onClick={() => setPendingCardMerge(null)}
                className="min-h-7 px-1.5 text-slate-600 hover:underline dark:text-slate-300"
              >
                Hủy
              </button>
            </div>
          </div>
        )}

        {/* Duplicate Alert Strip (only if flagged duplicate) */}
        {dupFlags.map((flag) => (
          <div
            key={flag.key}
            className="mt-1.5 flex flex-wrap items-center justify-between gap-1.5 rounded-lg bg-amber-100/90 px-2.5 py-1.5 text-xs font-semibold text-amber-950 dark:bg-amber-950/60 dark:text-amber-200"
          >
            <span>{flag.message}</span>
            <div className="flex flex-wrap items-center gap-1.5">
              {flag.relatedRowId && flag.relatedRowNumber && (
                <>
                  <button
                    type="button"
                    onClick={() => handlers.onJumpToRow(flag.relatedRowId!)}
                    className="inline-flex min-h-7 items-center gap-1 rounded border border-amber-300 bg-white px-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 dark:border-amber-700 dark:bg-slate-800 dark:text-slate-100"
                  >
                    <Navigation className="h-3 w-3" />
                    #{flag.relatedRowNumber}
                  </button>
                  <button
                    type="button"
                    onClick={() => handlers.onMergeDuplicate(flag.relatedRowId!, row.id)}
                    title={`Gộp ảnh & giữ cả 2 mô tả vào thẻ #${flag.relatedRowNumber}`}
                    className="inline-flex min-h-7 items-center gap-1 rounded bg-emerald-700 px-2 text-xs font-semibold text-white hover:bg-emerald-800 dark:bg-emerald-600"
                  >
                    <GitMerge className="h-3 w-3" />
                    Gộp
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      handlers.onMergeDuplicate(flag.relatedRowId!, row.id, {
                        keepEmptyShell: true,
                      })
                    }
                    title={`Chuyển ảnh sang thẻ #${flag.relatedRowNumber} và giữ lại vỏ thẻ trống này để gắn ảnh khác`}
                    className="inline-flex min-h-7 items-center gap-1 rounded border border-emerald-700 bg-white px-2 text-xs font-semibold text-emerald-900 hover:bg-emerald-50 dark:border-emerald-500 dark:bg-slate-800 dark:text-emerald-200"
                  >
                    Giữ vỏ
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => handlers.onConfirmFlag(flag.key)}
                className="min-h-7 px-1 text-emerald-900 underline-offset-2 hover:underline dark:text-emerald-300"
              >
                Không trùng
              </button>
            </div>
          </div>
        ))}

        {/* Question Flag Strip */}
        {questionFlags.map((flag) => (
          <div
            key={flag.key}
            className="mt-1.5 flex flex-wrap items-center justify-between gap-1.5 rounded-lg bg-sky-100/90 px-2.5 py-1.5 text-xs font-semibold text-sky-950 dark:bg-sky-950/60 dark:text-sky-200"
          >
            <span>? {flag.message}</span>
            <button
              type="button"
              onClick={() => handlers.onConfirmFlag(flag.key)}
              className="min-h-7 px-1.5 text-emerald-900 underline-offset-2 hover:underline dark:text-emerald-300"
            >
              Đã kiểm tra
            </button>
          </div>
        ))}
      </div>

      {/* 3-Slot Photo Drop Tray */}
      <div className="mt-3">
        <div className="grid grid-cols-3 gap-2">
          {slots.map((slotIdx) => {
            const img = row.images[slotIdx];
            const isSlotOver = dragSwapOverSlot === slotIdx;

            if (img) {
              return (
                <div
                  key={img.id}
                  draggable
                  onDragStart={(e) => {
                    e.stopPropagation();
                    e.dataTransfer.setData(
                      QUICK_ROW_IMAGE_MIME,
                      JSON.stringify({ rowId: row.id, imageId: img.id, index: slotIdx }),
                    );
                    e.dataTransfer.effectAllowed = 'move';
                  }}
                  onDragOver={(e) => {
                    if (
                      e.dataTransfer.types.includes(QUICK_STAGING_MIME) ||
                      e.dataTransfer.types.includes(QUICK_ROW_IMAGE_MIME)
                    ) {
                      e.preventDefault();
                      e.stopPropagation();
                      setDragSwapOverSlot(slotIdx);
                    }
                  }}
                  onDragLeave={() => setDragSwapOverSlot((cur) => (cur === slotIdx ? null : cur))}
                  onDrop={(e) => handleSlotDrop(e, slotIdx)}
                  className={`group/slot relative aspect-[4/3] cursor-grab overflow-hidden rounded-xl border bg-slate-200 transition-all active:cursor-grabbing dark:bg-slate-800 ${
                    isSlotOver
                      ? 'border-amber-500 ring-2 ring-amber-400'
                      : 'border-black/10 dark:border-white/10'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => handlers.onOpenPhoto(row.id, slotIdx)}
                    aria-label={`Phóng to ảnh ${slotIdx + 1} của thẻ #${number}`}
                    className="block h-full w-full"
                  >
                    <img
                      src={img.dataUrl}
                      alt={`Góc ${slotIdx + 1}`}
                      className="h-full w-full object-cover"
                    />
                  </button>
                  {img.contributor === 'colleague' && (
                    <span className="pointer-events-none absolute bottom-1 left-1 rounded bg-sky-700/90 px-1 text-[10px] font-bold text-white">
                      NV A
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handlers.onRemovePhoto(row.id, img.id);
                    }}
                    aria-label={`Gỡ ảnh ${slotIdx + 1}`}
                    className="absolute top-1 right-1 flex h-6 w-6 items-center justify-center rounded-full bg-slate-950/75 text-white opacity-90 transition-opacity hover:bg-rose-700 lg:opacity-0 lg:group-hover/slot:opacity-100 focus:opacity-100"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              );
            }

            return (
              <button
                key={`empty-${slotIdx}`}
                type="button"
                onClick={() => {
                  if (!onTapAttach()) {
                    handlers.onAddPhoto(row.id);
                  }
                }}
                onDragOver={(e) => {
                  if (
                    e.dataTransfer.types.includes(QUICK_STAGING_MIME) ||
                    e.dataTransfer.types.includes(QUICK_ROW_IMAGE_MIME) ||
                    e.dataTransfer.types.includes('Files')
                  ) {
                    e.preventDefault();
                    e.stopPropagation();
                    setDragSwapOverSlot(slotIdx);
                  }
                }}
                onDragLeave={() => setDragSwapOverSlot((cur) => (cur === slotIdx ? null : cur))}
                onDrop={(e) => handleSlotDrop(e, slotIdx)}
                aria-label={`Gắn ảnh góc ${slotIdx + 1} vào thẻ #${number}`}
                className={`flex aspect-[4/3] flex-col items-center justify-center rounded-xl border border-dashed text-xs font-medium transition-colors ${zone.slotClass} ${
                  isSlotOver
                    ? 'border-emerald-600 bg-emerald-100/70 text-emerald-900 ring-2 ring-emerald-500 dark:bg-emerald-950/60 dark:text-emerald-100'
                    : 'text-slate-400 dark:text-slate-500'
                }`}
              >
                {hasPickedPhoto ? (
                  <span className="font-mono-tabular font-semibold text-emerald-700 dark:text-emerald-300">
                    + #{pickedPhotoIndex}
                  </span>
                ) : (
                  <Plus className="h-4 w-4" />
                )}
              </button>
            );
          })}
        </div>

        {/* Quiet status hint only if card merge drag hovers */}
        {cardMergeTarget && (
          <p className="mt-1.5 text-center text-xs font-bold text-amber-800 dark:text-amber-300">
            Thả để gộp ảnh & nội dung vào thẻ #{number}
          </p>
        )}
      </div>
    </article>
  );
});

/* ---------- Secondary Metadata Drawer (keeps cards ultra-slim) ---------- */

const CardDetailDrawer: React.FC<{
  row: FindingRow;
  number: number;
  areas: string[];
  categories: string[];
  onClose: () => void;
  onEdit: ReviewRowHandlers['onEdit'];
  onTogglePreAudit: (rowId: string) => void;
  onDelete: () => void;
}> = ({ row, number, areas, categories, onClose, onEdit, onTogglePreAudit, onDelete }) => {
  const [area, setArea] = useState(row.area);
  const [details, setDetails] = useState(row.details);
  const [category, setCategory] = useState(row.category);
  const [owner, setOwner] = useState(row.owner);
  const [dueDate, setDueDate] = useState(row.dueDate);
  const [notes, setNotes] = useState(row.notes);

  const saveAndClose = () => {
    onEdit(
      row.id,
      { area, details, category, owner, dueDate, notes },
      `Sửa chi tiết thẻ #${number}`,
    );
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
      role="dialog"
      aria-modal="true"
      aria-label={`Chi tiết thẻ #${number}`}
      onClick={saveAndClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-5 shadow-xl dark:border-slate-700 dark:bg-slate-900"
      >
        <div className="mb-4 flex items-center justify-between border-b border-slate-200 pb-3 dark:border-slate-800">
          <h3 className="text-lg font-bold text-slate-900 dark:text-slate-100">
            Chi tiết thẻ <span className="font-mono-tabular">#{number}</span>
          </h3>
          <button
            type="button"
            onClick={saveAndClose}
            aria-label="Đóng"
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-3">
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
              Khu vực (tự đổi màu & hình của thẻ)
            </span>
            <input
              list="quick-areas"
              value={area}
              onChange={(e) => setArea(e.target.value)}
              className={fieldClass()}
            />
          </label>

          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
              Mô tả lỗi
            </span>
            <textarea
              rows={3}
              value={details}
              onChange={(e) => setDetails(e.target.value)}
              className={fieldClass()}
            />
          </label>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="block">
              <span className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                Phân loại
              </span>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className={fieldClass()}
              >
                <option value="">Chọn phân loại...</option>
                {[...new Set([...categories, ...(category ? [category] : [])])].map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </label>

            <label className="block">
              <span className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                Người thực hiện (PIC)
              </span>
              <input
                list="quick-owners"
                value={owner}
                onChange={(e) => setOwner(e.target.value)}
                className={fieldClass()}
              />
            </label>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="block">
              <span className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                Ngày hoàn thành
              </span>
              <div className="flex gap-1.5">
                <input
                  value={dueDate}
                  onChange={(e) => setDueDate(e.target.value)}
                  placeholder="dd.mm.yyyy"
                  className={fieldClass()}
                />
                <input
                  type="date"
                  value={toIsoDate(dueDate)}
                  onChange={(e) => setDueDate(e.target.value.split('-').reverse().join('.'))}
                  aria-label="Chọn ngày trên lịch"
                  className="w-11 shrink-0 rounded-lg border border-slate-300 bg-white px-2 text-sm dark:border-slate-700 dark:bg-slate-900"
                />
              </div>
            </label>

            <label className="block">
              <span className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                Ghi chú thêm
              </span>
              <input
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className={fieldClass()}
              />
            </label>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
            <button
              type="button"
              onClick={() => onTogglePreAudit(row.id)}
              className={`min-h-9 rounded-lg border px-3 text-xs font-semibold ${
                row.isPreAuditPriority
                  ? 'border-emerald-700 bg-emerald-50 text-emerald-900 dark:border-emerald-500 dark:bg-emerald-950/50 dark:text-emerald-200'
                  : 'border-slate-300 text-slate-700 dark:border-slate-700 dark:text-slate-200'
              }`}
            >
              {row.isPreAuditPriority ? 'Đang gắn @ Trước Audit' : 'Đánh dấu @ Trước Audit'}
            </button>

            <button
              type="button"
              onClick={onDelete}
              className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-rose-200 px-3 text-xs font-semibold text-rose-700 hover:bg-rose-50 dark:border-rose-900 dark:text-rose-300 dark:hover:bg-rose-950/40"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Xóa thẻ
            </button>
          </div>
        </div>

        <div className="mt-5 flex justify-end gap-2 border-t border-slate-200 pt-3 dark:border-slate-800">
          <BigButton kind="quiet" onClick={onClose}>
            Hủy
          </BigButton>
          <BigButton kind="primary" onClick={saveAndClose}>
            Lưu thay đổi
          </BigButton>
        </div>
        {/* Keep areas datalist reference alive cleanly */}
        <span className="sr-only">{areas.length}</span>
      </div>
    </div>
  );
};
