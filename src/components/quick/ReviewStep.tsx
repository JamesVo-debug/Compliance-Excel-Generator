import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Eye,
  ImagePlus,
  Layers,
  LayoutGrid,
  Plus,
  Search,
  Table2,
  X,
} from 'lucide-react';
import { InspectionReportDraft, StagingPhoto } from '../../types/report';
import { findSimilarPhotos } from '../../utils/imageHelpers';
import { ReviewSummary } from '../../utils/reviewFlags';
import {
  QUICK_ROW_IMAGE_MIME,
  QUICK_STAGING_MIME,
  REVIEW_GRID,
  ReviewRow,
  ReviewRowHandlers,
} from './ReviewRow';
import { SplitBoardView } from './SplitBoardView';
import { BigButton, cardClass, fieldClass } from './ui';

type FilterMode = 'all' | 'needs_check' | 'duplicates' | 'no_photo' | 'pre_audit';
type ReviewViewMode = 'board' | 'table';

interface ReviewStepProps {
  draft: InspectionReportDraft;
  review: ReviewSummary;
  unused: StagingPhoto[];
  areas: string[];
  categories: string[];
  handlers: Omit<ReviewRowHandlers, 'onAddPhoto' | 'onJumpToRow'>;
  onAttachPhotos: (rowId: string, photos: StagingPhoto[]) => void;
  onUploadForRow: (rowId: string, files: File[]) => void;
  onUploadMorePhotos: (files: File[]) => void;
  onPhotosToRows: () => void;
  onSpawnRowFromPhoto: (photoId: string) => void;
  onQuickAttachStagingPhoto: (rowId: string, photo: StagingPhoto) => void;
  onAddRow: () => void;
  onGroupByArea: () => void;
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
  const [viewMode, setViewMode] = useState<ReviewViewMode>('board');
  const [filterMode, setFilterMode] = useState<FilterMode>('all');
  const [areaFilter, setAreaFilter] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [pickingFor, setPickingFor] = useState<string | null>(null);
  const [dockMode, setDockMode] = useState<'unused' | 'all'>('unused');
  const [isDockCollapsed, setIsDockCollapsed] = useState(false);
  const [isDockDragOver, setIsDockDragOver] = useState(false);
  const [dockPreviewPhoto, setDockPreviewPhoto] = useState<{
    photo: StagingPhoto;
    index: number;
    total: number;
  } | null>(null);
  const [highlightedRowId, setHighlightedRowId] = useState<string | null>(null);
  const [owner, setOwner] = useState('');
  const [due, setDue] = useState('');
  const dockUploadRef = useRef<HTMLInputElement>(null);

  const allRows = useMemo(() => draft.sections.flatMap((s) => s.rows), [draft.sections]);
  const owners = useMemo(
    () => [...new Set(allRows.map((r) => r.owner.trim()))].filter(Boolean),
    [allRows],
  );
  const rowAreas = useMemo(() => {
    const counts = new Map<string, number>();
    let empty = 0;
    for (const r of allRows) {
      const a = r.area.trim();
      if (!a) empty += 1;
      else counts.set(a, (counts.get(a) ?? 0) + 1);
    }
    return {
      list: Array.from(counts.entries()).map(([name, count]) => ({ name, count })),
      empty,
    };
  }, [allRows]);

  const noPhotoCount = useMemo(() => allRows.filter((r) => r.images.length === 0).length, [allRows]);
  const preAuditCount = useMemo(
    () => allRows.filter((r) => Boolean(r.isPreAuditPriority)).length,
    [allRows],
  );
  const duplicateCount = review.duplicateParticipantIds.size;

  const hasBlanks = allRows.some((r) => !r.owner.trim() || !r.dueDate.trim());
  const showSectionTitles = draft.sections.filter((s) => s.rows.length > 0).length > 1;

  const dockPhotos = dockMode === 'unused' ? unused : draft.stagingPhotos;
  const similarDockMap = useMemo(() => findSimilarPhotos(draft.stagingPhotos, 8), [draft.stagingPhotos]);
  const stagingIndexMap = useMemo(
    () => new Map(draft.stagingPhotos.map((p, idx) => [p.id, idx])),
    [draft.stagingPhotos],
  );

  const onAddPhoto = useCallback((rowId: string) => setPickingFor(rowId), []);
  const onJumpToRow = useCallback((targetRowId: string) => {
    setFilterMode('all');
    setAreaFilter('ALL');
    setSearchQuery('');
    setHighlightedRowId(targetRowId);
    window.setTimeout(() => {
      document
        .getElementById(`review-row-${targetRowId}`)
        ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 60);
    window.setTimeout(() => {
      setHighlightedRowId((cur) => (cur === targetRowId ? null : cur));
    }, 2400);
  }, []);

  const rowHandlers = useMemo<ReviewRowHandlers>(
    () => ({ ...handlers, onAddPhoto, onJumpToRow }),
    [handlers, onAddPhoto, onJumpToRow],
  );

  const normalizedSearch = searchQuery.trim().toLowerCase();
  const rowMatchesFilters = (row: (typeof allRows)[number]) => {
    if (filterMode === 'needs_check' && !review.byRow.has(row.id)) return false;
    if (filterMode === 'duplicates' && !review.duplicateParticipantIds.has(row.id)) return false;
    if (filterMode === 'no_photo' && row.images.length > 0) return false;
    if (filterMode === 'pre_audit' && !row.isPreAuditPriority) return false;

    if (areaFilter === '__empty__' && row.area.trim()) return false;
    if (
      areaFilter !== 'ALL' &&
      areaFilter !== '__empty__' &&
      row.area.trim().toLowerCase() !== areaFilter.toLowerCase()
    ) {
      return false;
    }

    if (normalizedSearch) {
      const hay = `${row.area} ${row.details} ${row.category} ${row.owner} ${row.notes}`.toLowerCase();
      if (!hay.includes(normalizedSearch)) return false;
    }
    return true;
  };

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

      {/* Summary + Filter Pills + Area Grouping */}
      <div className={`${cardClass} space-y-3 p-3.5 sm:p-4`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          {review.rowsToCheck === 0 ? (
            <p
              role="status"
              className="flex items-center gap-2 text-lg font-bold text-emerald-800 sm:text-xl dark:text-emerald-300"
            >
              <CheckCircle2 className="h-6 w-6" />
              <span className="font-mono-tabular">{allRows.length}</span> lỗi, đã đầy đủ
            </p>
          ) : (
            <p role="status" className="text-lg font-bold sm:text-xl">
              <span className="font-mono-tabular">{allRows.length}</span> lỗi ·{' '}
              <span className="font-mono-tabular text-amber-700 dark:text-amber-400">
                {review.rowsToCheck}
              </span>{' '}
              dòng cần xem
            </p>
          )}

          <div className="flex flex-wrap items-center gap-2">
            {/* View Mode Toggle: Split Board vs Detail Table */}
            <div
              role="group"
              aria-label="Chế độ hiển thị"
              className="flex rounded-xl border border-slate-300 bg-slate-50 p-1 dark:border-slate-600 dark:bg-slate-950"
            >
              <button
                type="button"
                aria-pressed={viewMode === 'board'}
                onClick={() => setViewMode('board')}
                className={`inline-flex min-h-9 items-center gap-1.5 rounded-lg px-3 text-sm font-semibold whitespace-nowrap transition-colors ${
                  viewMode === 'board'
                    ? 'bg-emerald-700 text-white dark:bg-emerald-500 dark:text-slate-950'
                    : 'text-slate-700 hover:bg-slate-200/70 dark:text-slate-200 dark:hover:bg-slate-800'
                }`}
              >
                <LayoutGrid className="h-4 w-4" />
                Bàn ghép ảnh
              </button>
              <button
                type="button"
                aria-pressed={viewMode === 'table'}
                onClick={() => setViewMode('table')}
                className={`inline-flex min-h-9 items-center gap-1.5 rounded-lg px-3 text-sm font-semibold whitespace-nowrap transition-colors ${
                  viewMode === 'table'
                    ? 'bg-emerald-700 text-white dark:bg-emerald-500 dark:text-slate-950'
                    : 'text-slate-700 hover:bg-slate-200/70 dark:text-slate-200 dark:hover:bg-slate-800'
                }`}
              >
                <Table2 className="h-4 w-4" />
                Bảng chi tiết
              </button>
            </div>

            {allRows.length > 1 && (
              <button
                type="button"
                onClick={props.onGroupByArea}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-sm font-semibold whitespace-nowrap text-slate-700 hover:bg-slate-100 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                title="Xếp các lỗi cùng khu vực đứng cạnh nhau để dễ kiểm tra trùng lặp"
              >
                <Layers className="h-4 w-4 text-emerald-700 dark:text-emerald-400" />
                Gom theo khu vực
              </button>
            )}
          </div>
        </div>

        {/* Navigation Filter Toolbar */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-48 flex-1 sm:max-w-72">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Tìm mô tả, khu vực, PIC..."
              aria-label="Tìm lỗi trong bảng"
              className="min-h-10 w-full rounded-lg border border-slate-300 bg-white py-1.5 pr-8 pl-9 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-700 focus:outline-none dark:border-slate-600 dark:bg-slate-950 dark:text-slate-100"
            />
            {searchQuery && (
              <button
                type="button"
                aria-label="Xóa tìm kiếm"
                onClick={() => setSearchQuery('')}
                className="absolute top-1/2 right-2 -translate-y-1/2 rounded p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <select
            aria-label="Lọc theo khu vực"
            value={areaFilter}
            onChange={(e) => setAreaFilter(e.target.value)}
            className="min-h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm font-medium text-slate-800 dark:border-slate-600 dark:bg-slate-950 dark:text-slate-100"
          >
            <option value="ALL">Tất cả khu vực ({allRows.length})</option>
            {rowAreas.empty > 0 && (
              <option value="__empty__">Chưa có khu vực ({rowAreas.empty})</option>
            )}
            {rowAreas.list.map((a) => (
              <option key={a.name} value={a.name}>
                {a.name} ({a.count})
              </option>
            ))}
          </select>

          <div className="flex flex-wrap rounded-xl border border-slate-300 bg-slate-50 p-1 dark:border-slate-600 dark:bg-slate-950">
            {[
              { id: 'all' as const, label: `Tất cả (${allRows.length})`, show: true },
              {
                id: 'needs_check' as const,
                label: `Cần xem (${review.rowsToCheck})`,
                show: review.rowsToCheck > 0 || filterMode === 'needs_check',
              },
              {
                id: 'duplicates' as const,
                label: `Trùng lặp (${duplicateCount})`,
                show: duplicateCount > 0 || filterMode === 'duplicates',
              },
              {
                id: 'no_photo' as const,
                label: `Chưa có ảnh (${noPhotoCount})`,
                show: noPhotoCount > 0 || filterMode === 'no_photo',
              },
              {
                id: 'pre_audit' as const,
                label: `@ Trước Audit (${preAuditCount})`,
                show: preAuditCount > 0 || filterMode === 'pre_audit',
              },
            ]
              .filter((t) => t.show)
              .map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  aria-pressed={filterMode === tab.id}
                  onClick={() => setFilterMode(tab.id)}
                  className={`font-mono-tabular min-h-9 rounded-lg px-3 text-sm font-semibold transition-colors ${
                    filterMode === tab.id
                      ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                      : 'text-slate-700 hover:bg-slate-200/70 dark:text-slate-200 dark:hover:bg-slate-800'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
          </div>
        </div>
      </div>

      {/* Bulk Quick Fill Blanks */}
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

      {/* Split Board View (Sticky Left Image Basket + Color-Coded 2-Col Cards Right) */}
      {viewMode === 'board' && (
        <SplitBoardView
          draft={draft}
          review={review}
          unused={unused}
          areas={props.areas}
          categories={props.categories}
          areaFilter={areaFilter}
          onChangeAreaFilter={setAreaFilter}
          highlightedRowId={highlightedRowId}
          rowMatchesFilters={rowMatchesFilters}
          handlers={rowHandlers}
          onUploadMorePhotos={props.onUploadMorePhotos}
          onPhotosToRows={props.onPhotosToRows}
          onAddRow={props.onAddRow}
          onSpawnRowFromPhoto={props.onSpawnRowFromPhoto}
          onQuickAttachStagingPhoto={props.onQuickAttachStagingPhoto}
          showEmptyFilterReset={
            allRows.length > 0 &&
            draft.sections.every((sec) => sec.rows.every((r) => !rowMatchesFilters(r)))
          }
          onResetFilters={() => {
            setFilterMode('all');
            setAreaFilter('ALL');
            setSearchQuery('');
          }}
          showAddRowButton={filterMode === 'all' && areaFilter === 'ALL' && !normalizedSearch}
        />
      )}

      {/* Table View Mode: Sticky Inline Photo Dock + Full 9-Column Table */}
      {viewMode === 'table' && (draft.stagingPhotos.length > 0 || allRows.length > 0) && (
        <section
          aria-label="Khay ảnh kéo thả"
          onDragOver={(e) => {
            if (e.dataTransfer.types.includes(QUICK_ROW_IMAGE_MIME)) {
              e.preventDefault();
              setIsDockDragOver(true);
            }
          }}
          onDragLeave={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
              setIsDockDragOver(false);
            }
          }}
          onDrop={(e) => {
            const raw = e.dataTransfer.getData(QUICK_ROW_IMAGE_MIME);
            setIsDockDragOver(false);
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
          className={`${cardClass} transition-colors ${
            isDockDragOver
              ? 'ring-3 ring-emerald-600 bg-emerald-50/50 dark:bg-emerald-950/30'
              : ''
          }`}
        >
          <input
            ref={dockUploadRef}
            type="file"
            multiple
            accept="image/*,.heic,.heif"
            className="hidden"
            onChange={(e) => {
              const files = Array.from(e.target.files ?? []);
              e.target.value = '';
              if (files.length > 0) props.onUploadMorePhotos(files);
            }}
          />
          <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5">
            <button
              type="button"
              onClick={() => setIsDockCollapsed((v) => !v)}
              className="flex min-w-0 items-center gap-2 text-left text-base font-bold text-slate-900 dark:text-slate-100"
            >
              {isDockCollapsed ? (
                <ChevronDown className="h-4 w-4 shrink-0" />
              ) : (
                <ChevronUp className="h-4 w-4 shrink-0" />
              )}
              <span>Khay ảnh kéo thả</span>
              <span className="font-mono-tabular text-sm font-semibold text-emerald-700 dark:text-emerald-400">
                {unused.length} chưa dùng
              </span>
              {draft.stagingPhotos.length > unused.length && (
                <span className="font-mono-tabular hidden text-xs font-medium text-slate-500 sm:inline dark:text-slate-400">
                  · tổng {draft.stagingPhotos.length} ảnh
                </span>
              )}
            </button>

            <div className="flex flex-wrap items-center gap-2">
              {draft.stagingPhotos.length > 0 && (
                <div className="flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-xs dark:border-slate-700 dark:bg-slate-950">
                  <button
                    type="button"
                    onClick={() => setDockMode('unused')}
                    className={`rounded-md px-2.5 py-1 font-semibold ${
                      dockMode === 'unused'
                        ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                        : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    Chưa dùng ({unused.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setDockMode('all')}
                    className={`rounded-md px-2.5 py-1 font-semibold ${
                      dockMode === 'all'
                        ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                        : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    Tất cả ({draft.stagingPhotos.length})
                  </button>
                </div>
              )}
              <button
                type="button"
                onClick={() => dockUploadRef.current?.click()}
                className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-800 hover:bg-slate-100 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100"
              >
                <ImagePlus className="h-3.5 w-3.5" />
                Thêm ảnh
              </button>
              {unused.length > 0 && (
                <button
                  type="button"
                  onClick={props.onPhotosToRows}
                  className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-emerald-600 bg-emerald-50 px-2.5 text-xs font-semibold text-emerald-900 hover:bg-emerald-100 dark:border-emerald-500 dark:bg-emerald-950/60 dark:text-emerald-200"
                >
                  Tách {unused.length} ảnh thành dòng mới
                </button>
              )}
            </div>
          </div>

          {!isDockCollapsed && (
            <div className="border-t border-slate-200 px-4 py-3 dark:border-slate-800">
              {dockPhotos.length === 0 ? (
                <p className="text-sm text-slate-500 dark:text-slate-400">
                  {isDockDragOver
                    ? 'Thả ảnh vào đây để gỡ khỏi dòng lỗi.'
                    : 'Tất cả ảnh đã được gắn vào báo cáo. Kéo ảnh từ bất kỳ dòng nào thả lên đây để gỡ, hoặc kéo giữa các dòng để gộp góc ảnh.'}
                </p>
              ) : (
                <>
                  <p className="mb-2 text-xs text-slate-600 dark:text-slate-300">
                    Kéo thả ảnh từ đây xuống bất kỳ dòng lỗi nào bên dưới (tối đa 3 ảnh/lỗi). Bấm vào ảnh để phóng to xem chi tiết.
                  </p>
                  <div className="no-scrollbar flex gap-2.5 overflow-x-auto pb-1">
                    {dockPhotos.map((p) => {
                      const origIdx = stagingIndexMap.get(p.id) ?? 0;
                      const similar = similarDockMap.get(p.id)?.[0];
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
                          }}
                          className="group relative h-20 w-20 shrink-0 cursor-grab overflow-hidden rounded-xl border border-slate-300 bg-slate-100 active:cursor-grabbing dark:border-slate-600 dark:bg-slate-800"
                        >
                          <button
                            type="button"
                            onClick={() =>
                              setDockPreviewPhoto({
                                photo: p,
                                index: origIdx,
                                total: draft.stagingPhotos.length,
                              })
                            }
                            aria-label={`Xem lớn ảnh ${origIdx + 1}`}
                            className="block h-full w-full"
                          >
                            <img
                              src={p.dataUrl}
                              alt={`Ảnh ${origIdx + 1}`}
                              loading="lazy"
                              className="h-full w-full object-cover transition-transform group-hover:scale-105"
                            />
                          </button>
                          <span className="font-mono-tabular pointer-events-none absolute top-1 left-1 rounded bg-slate-900/80 px-1 text-[10px] font-bold text-white">
                            #{origIdx + 1}
                          </span>
                          {p.contributor === 'colleague' && (
                            <span className="pointer-events-none absolute bottom-1 left-1 rounded bg-sky-700 px-1 text-[10px] font-bold text-white">
                              NV A
                            </span>
                          )}
                          {similar && (
                            <span
                              title={`Giống ảnh #${similar.index + 1}`}
                              className="pointer-events-none absolute right-1 bottom-1 rounded bg-amber-400 px-1 text-[10px] font-bold text-slate-950"
                            >
                              ~#{similar.index + 1}
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </>
              )}
            </div>
          )}
        </section>
      )}

      {/* Main Table (only in Table View mode) */}
      {viewMode === 'table' && (
        <>
          <div role="table" aria-label="Danh sách lỗi" className={`${cardClass} overflow-clip`}>
            <div
              role="row"
              className={`sticky top-14 z-10 hidden border-b xl:grid border-slate-200 bg-slate-100 px-3 py-2.5 text-sm font-bold text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 ${REVIEW_GRID}`}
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
                .filter(({ row }) => rowMatchesFilters(row));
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
                        isHighlighted={highlightedRowId === row.id}
                        flags={review.byRow.get(row.id)}
                        categories={props.categories}
                        handlers={rowHandlers}
                      />
                    ))}
                  </div>
                </div>
              );
            })}

            {allRows.length > 0 &&
              draft.sections.every((sec) => sec.rows.every((r) => !rowMatchesFilters(r))) && (
                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 p-4 dark:border-slate-800">
                  <p className="text-base font-semibold">Không có lỗi nào khớp bộ lọc hiện tại.</p>
                  <BigButton
                    onClick={() => {
                      setFilterMode('all');
                      setAreaFilter('ALL');
                      setSearchQuery('');
                    }}
                  >
                    Hiện tất cả lỗi
                  </BigButton>
                </div>
              )}
          </div>

          {filterMode === 'all' && areaFilter === 'ALL' && !normalizedSearch && (
            <BigButton onClick={props.onAddRow} icon={<Plus className="h-5 w-5" />}>
              Thêm dòng
            </BigButton>
          )}
        </>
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
          similarPhotoMap={similarDockMap}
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

      {/* Lightbox for inspecting photos inside the Dock */}
      {dockPreviewPhoto && (
        <div
          className="fixed inset-0 z-50 flex flex-col bg-slate-950/92 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Xem trước ảnh trong khay"
          onClick={() => setDockPreviewPhoto(null)}
        >
          <div
            className="mb-3 flex items-center justify-between text-white"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-2 text-sm">
              <span className="font-mono-tabular font-bold">
                Ảnh #{dockPreviewPhoto.index + 1}/{dockPreviewPhoto.total}
              </span>
              {dockPreviewPhoto.photo.contributor === 'colleague' && (
                <span className="rounded bg-sky-600 px-2 py-0.5 text-xs font-bold">Zalo NV A</span>
              )}
              <span className="truncate text-slate-300">{dockPreviewPhoto.photo.name}</span>
            </div>
            <button
              type="button"
              aria-label="Đóng"
              onClick={() => setDockPreviewPhoto(null)}
              className="rounded-lg p-1.5 text-slate-300 hover:bg-white/15 hover:text-white"
            >
              <X className="h-6 w-6" />
            </button>
          </div>
          <div
            className="flex flex-1 items-center justify-center overflow-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <img
              src={dockPreviewPhoto.photo.dataUrl}
              alt={dockPreviewPhoto.photo.name}
              className="max-h-[82dvh] max-w-[92vw] rounded-lg object-contain shadow-2xl"
            />
          </div>
        </div>
      )}
    </div>
  );
};

const PhotoPicker: React.FC<{
  photos: StagingPhoto[];
  room: number;
  similarPhotoMap: Map<string, { id: string; index: number; distance: number }[]>;
  onClose: () => void;
  onPick: (photos: StagingPhoto[]) => void;
  onUpload: (files: File[]) => void;
}> = ({ photos, room, similarPhotoMap, onClose, onPick, onUpload }) => {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [chosen, setChosen] = useState<string[]>([]);
  const [zoomed, setZoomed] = useState<StagingPhoto | null>(null);

  useEffect(() => {
    dialogRef.current?.showModal();
  }, []);

  return (
    <dialog
      ref={dialogRef}
      onClose={onClose}
      onClick={(e) => e.target === e.currentTarget && onClose()}
      aria-label="Chọn ảnh"
      className="m-auto w-[min(48rem,94vw)] rounded-2xl bg-white p-0 text-slate-900 backdrop:bg-slate-950/60 dark:bg-slate-900 dark:text-slate-100"
    >
      <div className="flex max-h-[85dvh] flex-col">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3 dark:border-slate-800">
          <h2 className="text-xl font-bold">Chọn ảnh (còn {room} chỗ trống)</h2>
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
              <p className="mt-5 mb-2 text-base font-semibold">Ảnh chưa dùng (bấm để chọn, kính lúp để xem rõ)</p>
              <ul className="grid grid-cols-3 gap-3 sm:grid-cols-4">
                {photos.map((p, i) => {
                  const isChosen = chosen.includes(p.id);
                  const similar = similarPhotoMap.get(p.id)?.[0];
                  return (
                    <li key={p.id} className="relative">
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
                      {p.contributor === 'colleague' && (
                        <span className="pointer-events-none absolute bottom-2 left-2 rounded bg-sky-700 px-1.5 py-0.5 text-[10px] font-bold text-white">
                          NV A
                        </span>
                      )}
                      {similar && (
                        <span className="pointer-events-none absolute right-2 bottom-2 rounded bg-amber-400 px-1 text-[10px] font-bold text-slate-950">
                          ~#{similar.index + 1}
                        </span>
                      )}
                      <button
                        type="button"
                        aria-label={`Phóng to ảnh ${i + 1}`}
                        onClick={() => setZoomed(p)}
                        className="absolute top-2 right-2 flex h-7 w-7 items-center justify-center rounded-full bg-slate-900/80 text-white hover:bg-slate-900"
                      >
                        <Eye className="h-4 w-4" />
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
              Dùng {chosen.length > 0 ? `${chosen.length} ` : ''}ảnh này
            </BigButton>
          </div>
        )}
      </div>

      {zoomed && (
        <div
          className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-slate-950/92 p-4"
          onClick={() => setZoomed(null)}
        >
          <button
            type="button"
            aria-label="Đóng"
            onClick={() => setZoomed(null)}
            className="mb-3 self-end rounded-lg p-1.5 text-slate-200 hover:bg-white/15"
          >
            <X className="h-6 w-6" />
          </button>
          <img
            src={zoomed.dataUrl}
            alt={zoomed.name}
            onClick={(e) => e.stopPropagation()}
            className="max-h-[80dvh] max-w-[90vw] rounded-lg object-contain"
          />
        </div>
      )}
    </dialog>
  );
};
