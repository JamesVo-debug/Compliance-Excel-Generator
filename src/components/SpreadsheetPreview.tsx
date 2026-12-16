import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  AlignCenter,
  ArrowUpDown,
  Check,
  ClipboardCopy,
  Download,
  FileText,
  Layers,
  Maximize2,
  Minimize2,
  Printer,
  Sparkles,
  Sun,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  CHECKLIST_HEADER_NOTE,
  CHECKLIST_HEADER_TITLE,
  PRE_AUDIT_BADGE_TEXT,
  prepareChecklistItemsForExport,
} from '../data/checklistDefaults';
import { ALL_SEMANTIC_ZONE_GROUPS } from '../data/factoryZones';
import {
  getEffectiveDt2PhotoOrientation,
  getEffectiveDt2Sheet2OrderMode,
  getEffectiveReportLayoutMode,
  getFactoryOption,
  isDt2LayoutMode,
  REPORT_LAYOUT_OPTIONS,
} from '../data/presets';
import {
  Dt2Sheet2OrderMode,
  InspectionReportDraft,
  ReportLayoutMode,
} from '../types/report';
import { computeEmailImageBoxDimensions } from '../utils/clipboardExport';
import { formatIsoToDdMmYyyy, formatIsoToSheetTabName } from '../utils/dateHelpers';
import {
  computeDt2AreaMergeSpans,
  computeDt2PhotoPlacements,
  flattenDraftFindingsForDt2,
  getDt2Sheet2Geometry,
  orderDt2FindingsForSheet2,
} from '../utils/dt2FieldExport';
import { computeSectionMergeSpans, getSectionRowsForRender } from '../utils/mergeHelpers';
import {
  getAreaBandColorStyle,
  getCategoryColorStyle,
  getZoneGroupVisualStyle,
} from '../utils/reportColors';
import { computeSmartRowMetrics, getLayoutDimensionConfig } from '../utils/rowSizing';

interface SpreadsheetPreviewProps {
  draft: InspectionReportDraft;
  isCopyingClipboard?: boolean;
  isExporting?: boolean;
  bwPrintPreviewRequestToken?: number;
  onCopyHtml?: (sheet: 'sheet1' | 'sheet2' | 'sheet3') => void;
  onExportExcel?: () => void;
  onOpenBatchBwOptimizer?: () => void;
  onToggleSmartRowSizing?: () => void;
  onSelectReportLayoutMode?: (mode: ReportLayoutMode) => void;
  onToggleGroupByAreaInExport?: () => void;
  onToggleDt2PhotoOrientation?: () => void;
  onSetDt2Sheet2OrderMode?: (mode: Dt2Sheet2OrderMode) => void;
  onToggleDt2InkSaverImages?: () => void;
}

const SHEET1_NATURAL_WIDTH = 1585; // sum of colgroup widths for both ops & classic
const SHEET2_NATURAL_WIDTH = 1285; // sum of colgroup widths (140+165+360+130+130+210+150)
const DT2_SUMMARY_NATURAL_WIDTH = 1180;
const MIN_ZOOM = 0.2;
const MAX_ZOOM = 2.0;

function clampZoom(value: number): number {
  return Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Math.round(value * 100) / 100));
}

function getTouchPairMetrics(t1: Touch, t2: Touch) {
  const dx = t2.clientX - t1.clientX;
  const dy = t2.clientY - t1.clientY;
  return {
    distance: Math.hypot(dx, dy),
    midX: (t1.clientX + t2.clientX) / 2,
    midY: (t1.clientY + t2.clientY) / 2,
  };
}

export const SpreadsheetPreview: React.FC<SpreadsheetPreviewProps> = ({
  draft,
  isCopyingClipboard = false,
  isExporting = false,
  bwPrintPreviewRequestToken = 0,
  onCopyHtml,
  onExportExcel,
  onOpenBatchBwOptimizer,
  onToggleSmartRowSizing,
  onSelectReportLayoutMode,
  onToggleGroupByAreaInExport,
  onToggleDt2PhotoOrientation,
  onSetDt2Sheet2OrderMode,
  onToggleDt2InkSaverImages,
}) => {
  const smartRowSizing = Boolean(draft.smartRowSizing);
  const layoutMode: ReportLayoutMode = getEffectiveReportLayoutMode(draft);
  const isDt2 = isDt2LayoutMode(layoutMode);
  const isDt2Field = layoutMode === 'dt2_field';
  const isDt2Modern = layoutMode === 'dt2_modern';
  const isDt2BFactory = draft.factoryId === 'KL_B' || isDt2;
  const isOps = layoutMode === 'ops';
  const useGroupByArea = draft.groupByAreaInExport ?? layoutMode !== 'classic';
  const dt2Orientation = getEffectiveDt2PhotoOrientation(draft);
  const dt2Sheet2OrderMode = getEffectiveDt2Sheet2OrderMode(draft);
  const isDt2Portrait = dt2Orientation === 'portrait';
  const useDt2InkSaver = Boolean(draft.dt2InkSaverImages);
  const dt2Geometry = useMemo(
    () => getDt2Sheet2Geometry(dt2Orientation),
    [dt2Orientation],
  );
  const dims = getLayoutDimensionConfig(isOps ? 'ops' : 'classic');

  const [previewSheet, setPreviewSheet] = useState<'sheet1' | 'sheet2' | 'sheet3'>('sheet1');
  const [zoomMode, setZoomMode] = useState<'fit' | number>('fit');
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [bwPrintPreview, setBwPrintPreview] = useState(false);

  useEffect(() => {
    if (bwPrintPreviewRequestToken > 0) {
      setBwPrintPreview(true);
    }
  }, [bwPrintPreviewRequestToken]);

  const viewportRef = useRef<HTMLDivElement | null>(null);
  const tableMeasureRef = useRef<HTMLDivElement | null>(null);
  const effectiveScaleRef = useRef<number>(1);
  const pinchStateRef = useRef<{
    startDist: number;
    startScale: number;
  } | null>(null);
  const pendingScrollAnchorRef = useRef<{
    contentX: number;
    contentY: number;
    offsetX: number;
    offsetY: number;
  } | null>(null);

  const [viewportWidth, setViewportWidth] = useState<number>(800);
  const [contentSize, setContentSize] = useState<{ width: number; height: number }>({
    width: SHEET1_NATURAL_WIDTH,
    height: 600,
  });

  useEffect(() => {
    if (!isDt2 && previewSheet === 'sheet3') {
      setPreviewSheet('sheet1');
    }
  }, [isDt2, previewSheet]);

  const sheet1TabName = formatIsoToSheetTabName(draft.inspectionDateIso);
  const formattedDate = formatIsoToDdMmYyyy(draft.inspectionDateIso);
  const factoryLabel = getFactoryOption(draft.factoryId).label;
  const naturalTableWidth = isDt2
    ? previewSheet === 'sheet1'
      ? DT2_SUMMARY_NATURAL_WIDTH
      : previewSheet === 'sheet2'
        ? dt2Geometry.canvasWidthPx
        : SHEET2_NATURAL_WIDTH
    : previewSheet === 'sheet1'
      ? SHEET1_NATURAL_WIDTH
      : SHEET2_NATURAL_WIDTH;

  const dt2Flattened = useMemo(
    () => (isDt2 ? flattenDraftFindingsForDt2(draft, isDt2Modern ? 7 : 6) : []),
    [isDt2, isDt2Modern, draft],
  );

  const dt2Sheet2Ordered = useMemo(
    () => orderDt2FindingsForSheet2(dt2Flattened),
    [dt2Flattened],
  );

  const preparedChecklist = useMemo(
    () => prepareChecklistItemsForExport(draft.checklist),
    [draft.checklist],
  );

  const { totalIssues, totalPhotos } = useMemo(() => {
    let issues = 0;
    let photos = 0;
    for (const s of draft.sections) {
      issues += s.rows.length;
      for (const r of s.rows) {
        photos += r.images.length;
      }
    }
    return { totalIssues: issues, totalPhotos: photos };
  }, [draft.sections]);

  useEffect(() => {
    const vp = viewportRef.current;
    if (!vp) return;
    const updateVp = () => {
      const style = window.getComputedStyle(vp);
      const padX = parseFloat(style.paddingLeft || '0') + parseFloat(style.paddingRight || '0');
      setViewportWidth(Math.max(240, vp.clientWidth - padX));
    };
    updateVp();
    const ro = new ResizeObserver(updateVp);
    ro.observe(vp);
    return () => ro.disconnect();
  }, [isFullscreen]);

  useEffect(() => {
    const el = tableMeasureRef.current;
    if (!el) return;
    const updateSize = () => {
      setContentSize({
        width: el.scrollWidth || naturalTableWidth,
        height: el.scrollHeight || 400,
      });
    };
    updateSize();
    const ro = new ResizeObserver(updateSize);
    ro.observe(el);
    return () => ro.disconnect();
  }, [naturalTableWidth, previewSheet, draft]);

  const effectiveScale = useMemo(() => {
    if (zoomMode === 'fit') {
      const fitScale = viewportWidth / naturalTableWidth;
      return Math.max(MIN_ZOOM, Math.min(1, fitScale));
    }
    return clampZoom(zoomMode);
  }, [zoomMode, viewportWidth, naturalTableWidth]);

  effectiveScaleRef.current = effectiveScale;

  const zoomPercent = Math.round(effectiveScale * 100);

  const applyAnchoredZoom = useCallback(
    (nextScale: number, clientX?: number, clientY?: number) => {
      const clamped = clampZoom(nextScale);
      const vp = viewportRef.current;
      const oldScale = effectiveScaleRef.current;

      if (vp && oldScale > 0 && clamped !== oldScale) {
        const rect = vp.getBoundingClientRect();
        const offsetX =
          clientX !== undefined ? clientX - rect.left : vp.clientWidth / 2;
        const offsetY =
          clientY !== undefined ? clientY - rect.top : vp.clientHeight / 2;

        pendingScrollAnchorRef.current = {
          contentX: (vp.scrollLeft + offsetX) / oldScale,
          contentY: (vp.scrollTop + offsetY) / oldScale,
          offsetX,
          offsetY,
        };
      }

      setZoomMode(clamped);
    },
    [],
  );

  useLayoutEffect(() => {
    const anchor = pendingScrollAnchorRef.current;
    const vp = viewportRef.current;
    if (!anchor || !vp) return;
    pendingScrollAnchorRef.current = null;
    vp.scrollLeft = Math.max(0, anchor.contentX * effectiveScale - anchor.offsetX);
    vp.scrollTop = Math.max(0, anchor.contentY * effectiveScale - anchor.offsetY);
  }, [effectiveScale]);

  const handleStepZoom = useCallback(
    (delta: number) => {
      const base = effectiveScaleRef.current;
      const next = clampZoom(Math.round((base + delta) * 20) / 20);
      applyAnchoredZoom(next);
    },
    [applyAnchoredZoom],
  );

  // Two-finger pinch-to-zoom (touch) + Desktop Ctrl/Cmd + Wheel & Trackpad pinch zoom
  useEffect(() => {
    const vp = viewportRef.current;
    if (!vp) return;

    const handleTouchStart = (e: TouchEvent) => {
      if (e.touches.length === 2) {
        e.preventDefault();
        const { distance } = getTouchPairMetrics(e.touches[0], e.touches[1]);
        if (distance > 10) {
          pinchStateRef.current = {
            startDist: distance,
            startScale: effectiveScaleRef.current,
          };
        }
      } else if (e.touches.length > 2) {
        pinchStateRef.current = null;
      }
    };

    const handleTouchMove = (e: TouchEvent) => {
      if (e.touches.length === 2 && pinchStateRef.current) {
        e.preventDefault();
        const { distance, midX, midY } = getTouchPairMetrics(
          e.touches[0],
          e.touches[1],
        );
        const { startDist, startScale } = pinchStateRef.current;
        if (startDist > 10) {
          const nextScale = startScale * (distance / startDist);
          applyAnchoredZoom(nextScale, midX, midY);
        }
      }
    };

    const handleTouchEndOrCancel = (e: TouchEvent) => {
      if (e.touches.length < 2) {
        pinchStateRef.current = null;
      }
    };

    const handleWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const deltaUnit = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
      const factor = Math.exp(-deltaUnit * 0.0045);
      const nextScale = effectiveScaleRef.current * factor;
      applyAnchoredZoom(nextScale, e.clientX, e.clientY);
    };

    vp.addEventListener('touchstart', handleTouchStart, { passive: false });
    vp.addEventListener('touchmove', handleTouchMove, { passive: false });
    vp.addEventListener('touchend', handleTouchEndOrCancel);
    vp.addEventListener('touchcancel', handleTouchEndOrCancel);
    vp.addEventListener('wheel', handleWheel, { passive: false });

    return () => {
      vp.removeEventListener('touchstart', handleTouchStart);
      vp.removeEventListener('touchmove', handleTouchMove);
      vp.removeEventListener('touchend', handleTouchEndOrCancel);
      vp.removeEventListener('touchcancel', handleTouchEndOrCancel);
      vp.removeEventListener('wheel', handleWheel);
    };
  }, [applyAnchoredZoom]);

  // Desktop keyboard shortcuts (Escape fullscreen, Ctrl/Cmd + +/-/0 zoom)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isFullscreen) {
        setIsFullscreen(false);
        return;
      }
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.ctrlKey || e.metaKey) {
        if (e.key === '=' || e.key === '+') {
          e.preventDefault();
          handleStepZoom(0.15);
        } else if (e.key === '-' || e.key === '_') {
          e.preventDefault();
          handleStepZoom(-0.15);
        } else if (e.key === '0') {
          e.preventDefault();
          setZoomMode('fit');
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isFullscreen, handleStepZoom]);

  const scaledW = Math.ceil(contentSize.width * effectiveScale);
  const scaledH = Math.ceil(contentSize.height * effectiveScale);

  const sheet1ColWidths = isOps
    ? ['110px', '135px', '245px', '115px', '110px', '720px', '150px']
    : ['125px', '160px', '280px', '130px', '135px', '580px', '175px'];

  return (
    <div
      className={
        isFullscreen
          ? 'fixed inset-0 z-50 flex flex-col bg-white dark:bg-slate-900'
          : 'flex flex-col overflow-hidden rounded-lg border border-slate-300 bg-white shadow-xs dark:border-slate-800 dark:bg-slate-900'
      }
    >
      {/* Top Preview Toolbar: Zoom + Layout Mode + Area Group + Smart Resize + Fullscreen + Copy HTML */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-2.5 py-2 sm:px-4 dark:border-slate-800 dark:bg-slate-800/70">
        {/* Zoom Controls */}
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setZoomMode('fit')}
            className={`rounded border px-2.5 py-1 text-xs font-semibold transition-colors ${
              zoomMode === 'fit'
                ? 'border-slate-900 bg-slate-900 text-white dark:border-slate-100 dark:bg-slate-100 dark:text-slate-900'
                : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800'
            }`}
            title="Co bảng tự động vừa chiều ngang màn hình"
          >
            Vừa khung
          </button>

          {[0.5, 0.75, 1, 1.25, 1.5].map((preset) => (
            <button
              key={preset}
              type="button"
              onClick={() => applyAnchoredZoom(preset)}
              className={`font-mono-tabular rounded border px-2 py-1 text-xs font-medium transition-colors ${
                preset > 1 ? 'hidden sm:inline-block' : ''
              } ${
                zoomMode === preset
                  ? 'border-slate-900 bg-slate-900 text-white dark:border-slate-100 dark:bg-slate-100 dark:text-slate-900'
                  : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800'
              }`}
            >
              {Math.round(preset * 100)}%
            </button>
          ))}

          <div className="flex items-center rounded border border-slate-300 bg-white dark:border-slate-700 dark:bg-slate-900">
            <button
              type="button"
              disabled={effectiveScale <= MIN_ZOOM + 0.001}
              onClick={() => handleStepZoom(-0.1)}
              className="p-1 text-slate-600 hover:bg-slate-100 disabled:opacity-35 dark:text-slate-300 dark:hover:bg-slate-800"
              title="Thu nhỏ (Ctrl + -)"
              aria-label="Thu nhỏ"
            >
              <ZoomOut className="h-3.5 w-3.5" />
            </button>
            <span className="font-mono-tabular min-w-[44px] px-1 text-center text-[11px] font-semibold text-slate-700 dark:text-slate-200">
              {zoomPercent}%
            </span>
            <button
              type="button"
              disabled={effectiveScale >= MAX_ZOOM - 0.001}
              onClick={() => handleStepZoom(0.1)}
              className="p-1 text-slate-600 hover:bg-slate-100 disabled:opacity-35 dark:text-slate-300 dark:hover:bg-slate-800"
              title="Phóng to (Ctrl + +)"
              aria-label="Phóng to"
            >
              <ZoomIn className="h-3.5 w-3.5" />
            </button>
          </div>

          <span className="hidden text-[11px] text-slate-500 xl:inline dark:text-slate-400">
            Ctrl + lăn chuột / chụm 2 ngón để thu phóng
          </span>
        </div>

        {/* Right Actions: Template Mode + Area Group + Smart Resize + Fullscreen + Copy for Email */}
        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
          {onSelectReportLayoutMode && (
            <div className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-1 dark:border-slate-700 dark:bg-slate-900">
              <AlignCenter className="h-3.5 w-3.5 shrink-0 text-slate-500 dark:text-slate-400" />
              <select
                aria-label="Chọn mẫu bố cục báo cáo"
                value={layoutMode}
                onChange={(e) => onSelectReportLayoutMode(e.target.value as ReportLayoutMode)}
                className="bg-transparent text-xs font-semibold text-slate-800 focus:outline-none dark:text-slate-100"
              >
                {REPORT_LAYOUT_OPTIONS.map((opt) => (
                  <option
                    key={opt.id}
                    value={opt.id}
                    className="bg-white text-slate-900 dark:bg-slate-900 dark:text-slate-100"
                  >
                    {opt.shortLabel}
                  </option>
                ))}
              </select>
            </div>
          )}

          {onToggleGroupByAreaInExport && (previewSheet === 'sheet1' || (isDt2 && previewSheet === 'sheet2')) && (
            <button
              type="button"
              onClick={onToggleGroupByAreaInExport}
              aria-pressed={useGroupByArea}
              className={`inline-flex items-center gap-1.5 rounded border px-2.5 py-1.5 text-xs font-semibold whitespace-nowrap transition-colors ${
                useGroupByArea
                  ? 'border-violet-600 bg-violet-50 text-violet-800 hover:bg-violet-100 dark:border-violet-500/70 dark:bg-violet-950/60 dark:text-violet-300 dark:hover:bg-violet-900/60'
                  : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800'
              }`}
              title="Tự động xếp các mục cùng Khu vực đứng cạnh nhau trong từng phần khi Xem trước / Xuất Excel"
            >
              <Layers className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Gom theo Khu vực</span>
              <span className="sm:hidden">Gom Khu vực</span>
            </button>
          )}

          {isDt2 && (previewSheet === 'sheet1' || previewSheet === 'sheet2') && onSetDt2Sheet2OrderMode && (
            <div
              role="group"
              aria-label="Thứ tự trang Ảnh hiện trường"
              className="inline-flex items-center rounded border border-slate-300 bg-white p-0.5 dark:border-slate-700 dark:bg-slate-900"
            >
              <span className="hidden px-1.5 text-[11px] font-medium whitespace-nowrap text-slate-500 lg:inline dark:text-slate-400">
                Thứ tự ảnh:
              </span>
              <button
                type="button"
                onClick={() => onSetDt2Sheet2OrderMode('auto_area')}
                aria-pressed={dt2Sheet2OrderMode === 'auto_area'}
                className={`rounded-xs px-2 py-1 text-xs font-semibold whitespace-nowrap transition-colors ${
                  dt2Sheet2OrderMode === 'auto_area'
                    ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                    : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
                }`}
                title="Tự động gom các trang ảnh cùng Khu vực (xuyên suốt các mục) đứng cạnh nhau để dễ chia phát từng tổ"
              >
                Tự động
              </button>
              <button
                type="button"
                onClick={() => onSetDt2Sheet2OrderMode('sequential')}
                aria-pressed={dt2Sheet2OrderMode === 'sequential'}
                className={`font-mono-tabular rounded-xs px-2 py-1 text-xs font-semibold whitespace-nowrap transition-colors ${
                  dt2Sheet2OrderMode === 'sequential'
                    ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                    : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
                }`}
                title="Xếp trang Ảnh hiện trường theo đúng thứ tự Mã 01 → N của Bảng tóm tắt"
              >
                1 → N
              </button>
            </div>
          )}

          {isDt2 && previewSheet === 'sheet2' && onToggleDt2PhotoOrientation && (
            <button
              type="button"
              onClick={onToggleDt2PhotoOrientation}
              className={`inline-flex items-center gap-1.5 rounded border px-2.5 py-1.5 text-xs font-semibold whitespace-nowrap transition-colors ${
                isDt2Portrait
                  ? 'border-sky-600 bg-sky-50 text-sky-800 hover:bg-sky-100 dark:border-sky-500/70 dark:bg-sky-950/60 dark:text-sky-300 dark:hover:bg-sky-900/60'
                  : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800'
              }`}
              title="Đổi hướng giấy A4 cho Sheet Ảnh hiện trường (mặc định: Dọc / Portrait)"
            >
              <FileText className="h-3.5 w-3.5" />
              <span>{isDt2Portrait ? 'A4 Dọc' : 'A4 Ngang'}</span>
            </button>
          )}

          {isDt2 && previewSheet === 'sheet2' && onToggleDt2InkSaverImages && (
            <button
              type="button"
              onClick={onToggleDt2InkSaverImages}
              aria-pressed={useDt2InkSaver}
              className={`inline-flex items-center gap-1.5 rounded border px-2.5 py-1.5 text-xs font-semibold whitespace-nowrap transition-colors ${
                useDt2InkSaver
                  ? 'border-amber-600 bg-amber-50 text-amber-800 hover:bg-amber-100 dark:border-amber-500/70 dark:bg-amber-950/60 dark:text-amber-300 dark:hover:bg-amber-900/60'
                  : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800'
              }`}
              title="Tự động tăng sáng & tương phản ảnh khi xuất Excel / Email mẫu ĐT2 để in laser đen-trắng không bị bệt tối"
            >
              <Sun className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Sáng rõ in ĐT</span>
              <span className="sm:hidden">Sáng in ĐT</span>
            </button>
          )}

          {onToggleSmartRowSizing && !isDt2 && previewSheet === 'sheet1' && (
            <button
              type="button"
              onClick={onToggleSmartRowSizing}
              aria-pressed={smartRowSizing}
              className={`inline-flex items-center gap-1.5 rounded border px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                smartRowSizing
                  ? 'border-emerald-600 bg-emerald-50 text-emerald-800 hover:bg-emerald-100 dark:border-emerald-500/70 dark:bg-emerald-950/60 dark:text-emerald-300 dark:hover:bg-emerald-900/60'
                  : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800'
              }`}
              title="Tự động thu gọn dòng không có ảnh và giãn vừa khít với nội dung/ảnh (áp dụng cho cả Xem trước và file Excel xuất ra)"
            >
              {smartRowSizing ? (
                <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
              ) : (
                <ArrowUpDown className="h-3.5 w-3.5" />
              )}
              <span className="hidden sm:inline">Tự giãn cỡ dòng</span>
              <span className="sm:hidden">Giãn dòng</span>
            </button>
          )}

          {isDt2BFactory && (
            <button
              type="button"
              onClick={() => setBwPrintPreview((prev) => !prev)}
              aria-pressed={bwPrintPreview}
              className={`inline-flex items-center gap-1.5 rounded border px-2.5 py-1.5 text-xs font-semibold whitespace-nowrap transition-colors ${
                bwPrintPreview
                  ? 'border-slate-900 bg-slate-900 text-white hover:bg-slate-800 dark:border-slate-100 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white'
                  : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800'
              }`}
              title="Xem trước toàn bộ bảng & ảnh ở chế độ mô phỏng máy in laser Đen–Trắng"
            >
              <Printer className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Xem bản in Đen–Trắng</span>
              <span className="sm:hidden">Bản in ĐT</span>
            </button>
          )}

          {isDt2BFactory && onOpenBatchBwOptimizer && (
            <button
              type="button"
              onClick={onOpenBatchBwOptimizer}
              className="inline-flex items-center gap-1.5 rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold whitespace-nowrap text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800"
              title="Tăng sáng & tương phản hàng loạt toàn bộ ảnh để in laser đen–trắng không bị tối"
            >
              <Sparkles className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />
              <span className="hidden sm:inline">Tối ưu ảnh ĐT</span>
              <span className="sm:hidden">Tối ưu ảnh</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setIsFullscreen((prev) => !prev)}
            className="inline-flex items-center gap-1.5 rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold whitespace-nowrap text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800"
            title={isFullscreen ? 'Thu gọn khỏi toàn màn hình' : 'Mở rộng toàn màn hình'}
          >
            {isFullscreen ? (
              <>
                <Minimize2 className="h-3.5 w-3.5" />
                <span>Thu nhỏ</span>
              </>
            ) : (
              <>
                <Maximize2 className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Toàn màn hình</span>
                <span className="sm:hidden">Mở rộng</span>
              </>
            )}
          </button>

          {onCopyHtml && (
            <button
              type="button"
              disabled={isCopyingClipboard}
              onClick={() => onCopyHtml(previewSheet)}
              className="inline-flex items-center gap-1.5 rounded border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold whitespace-nowrap text-slate-800 hover:bg-slate-100 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800"
            >
              <ClipboardCopy className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">
                {isCopyingClipboard ? 'Đang copy...' : 'Copy để paste vào Email'}
              </span>
              <span className="sm:hidden">
                {isCopyingClipboard ? 'Đang copy...' : 'Copy Email'}
              </span>
            </button>
          )}

          {onExportExcel && (
            <button
              type="button"
              disabled={isExporting}
              onClick={onExportExcel}
              className="inline-flex items-center gap-1.5 rounded bg-slate-900 px-3 py-1.5 text-xs font-semibold whitespace-nowrap text-white hover:bg-slate-800 disabled:opacity-60 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white"
            >
              <Download className="h-3.5 w-3.5" />
              <span>{isExporting ? 'Đang xuất...' : 'Xuất Excel'}</span>
            </button>
          )}
        </div>
      </div>

      {/* B&W Print Preview Sub-bar */}
      {bwPrintPreview && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-100 px-3 py-2 text-xs text-slate-700 sm:px-4 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200">
          <div className="flex flex-wrap items-center gap-2">
            <Printer className="h-3.5 w-3.5 shrink-0 text-slate-700 dark:text-slate-300" />
            <span className="font-semibold text-slate-900 dark:text-slate-100">
              Mô phỏng bản in laser Đen–Trắng
            </span>
            <span className="hidden text-slate-500 sm:inline dark:text-slate-400">
              · Kiểm tra độ rõ ảnh hiện trường &amp; khoảng trống ghi tay trước khi xuất Excel
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {onOpenBatchBwOptimizer && (
              <button
                type="button"
                onClick={onOpenBatchBwOptimizer}
                className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold whitespace-nowrap text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
              >
                <Sparkles className="h-3 w-3 text-amber-600 dark:text-amber-400" />
                Chỉnh sáng ảnh hàng loạt
              </button>
            )}
            <button
              type="button"
              onClick={() => setBwPrintPreview(false)}
              className="rounded border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium whitespace-nowrap text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              Xem màu gốc
            </button>
          </div>
        </div>
      )}

      {/* Large Excel Preview Viewport */}
      <div
        ref={viewportRef}
        style={{ touchAction: 'pan-x pan-y' }}
        className={`overflow-auto p-2 sm:p-4 ${
          bwPrintPreview
            ? 'bg-slate-200/80 dark:bg-slate-950'
            : 'bg-white'
        } ${
          isFullscreen
            ? 'flex-1'
            : 'h-[72dvh] min-h-[460px] sm:h-[78dvh]'
        }`}
      >
        <div
          className="relative"
          style={{
            width: `${scaledW}px`,
            height: `${scaledH}px`,
          }}
        >
          <div
            ref={tableMeasureRef}
            className={bwPrintPreview ? 'bg-white shadow-sm' : undefined}
            style={{
              width: `${naturalTableWidth}px`,
              transform: `scale(${effectiveScale})`,
              transformOrigin: 'top left',
              filter: bwPrintPreview ? 'grayscale(100%) contrast(1.06)' : undefined,
            }}
          >
            {isDt2 && previewSheet === 'sheet1' ? (
              (() => {
                const zoneGroupCounts = new Map<string, number>();
                const areaCounts = new Map<string, number>();
                for (const item of dt2Flattened) {
                  zoneGroupCounts.set(
                    item.zoneGroup.id,
                    (zoneGroupCounts.get(item.zoneGroup.id) ?? 0) + 1,
                  );
                  const key = item.row.area.trim() || 'Chưa phân khu vực';
                  areaCounts.set(key, (areaCounts.get(key) ?? 0) + 1);
                }
                let globalIdx = 0;

                if (isDt2Modern) {
                  const areaNames = Array.from(areaCounts.keys());
                  return (
                    <table className="w-[1180px] table-fixed border-collapse bg-white font-sans text-[12px] text-slate-900">
                      <colgroup>
                        <col style={{ width: '58px' }} />
                        <col style={{ width: '152px' }} />
                        <col style={{ width: '105px' }} />
                        <col style={{ width: '355px' }} />
                        <col style={{ width: '70px' }} />
                        <col style={{ width: '440px' }} />
                      </colgroup>
                      <thead>
                        <tr>
                          <th
                            colSpan={6}
                            className="border border-slate-300 bg-[#0F172A] px-3 py-2.5 text-left text-[15px] font-bold tracking-wide text-white"
                          >
                            HỒ SƠ KIỂM TRA TUÂN THỦ NHÀ XƯỞNG · {factoryLabel.toUpperCase()}
                          </th>
                        </tr>
                        <tr>
                          <td
                            colSpan={2}
                            className="border border-slate-300 bg-[#1E293B] px-2.5 py-1.5 text-center font-bold text-slate-100"
                          >
                            NGÀY: {formattedDate}
                          </td>
                          <td
                            colSpan={2}
                            className="border border-slate-300 bg-[#1E293B] px-2.5 py-1.5 text-left font-semibold text-slate-100"
                          >
                            TỔNG HỢP: {totalIssues} hạng mục · {totalPhotos} ảnh
                          </td>
                          <td
                            colSpan={2}
                            className="border border-slate-300 bg-[#1E293B] px-2.5 py-1.5 text-left text-slate-200"
                          >
                            KHỔ IN ẢNH: {isDt2Portrait ? 'A4 Dọc (Mặc định)' : 'A4 Ngang'}
                          </td>
                        </tr>
                        <tr>
                          {ALL_SEMANTIC_ZONE_GROUPS.map((grp) => {
                            const zs = getZoneGroupVisualStyle(grp.id);
                            const cnt = zoneGroupCounts.get(grp.id) ?? 0;
                            return (
                              <td
                                key={grp.id}
                                style={{ backgroundColor: zs.bgHex, color: zs.textHex }}
                                className="border border-slate-300 px-1.5 py-1.5 text-center text-[11px] font-bold"
                              >
                                {grp.shortLabel}: {cnt}
                              </td>
                            );
                          })}
                          <td
                            colSpan={2}
                            className="border border-slate-300 bg-slate-50 px-2.5 py-1.5 text-left text-[11px] italic text-slate-600"
                          >
                            {areaNames.length > 0
                              ? `${areaNames.length} khu vực: ${areaNames.join(' · ')}`
                              : 'Phân nhóm tự động theo Khu vực'}
                          </td>
                        </tr>
                        <tr>
                          <th className="border border-slate-300 bg-[#334155] px-2 py-2 text-center font-bold text-white">
                            MÃ
                          </th>
                          <th className="border border-slate-300 bg-[#334155] px-2 py-2 text-center font-bold text-white">
                            KHU VỰC
                          </th>
                          <th className="border border-slate-300 bg-[#334155] px-2 py-2 text-center font-bold text-white">
                            PHÂN LOẠI
                          </th>
                          <th className="border border-slate-300 bg-[#334155] px-2 py-2 text-center font-bold text-white">
                            MIÊU TẢ
                          </th>
                          <th className="border border-slate-300 bg-[#334155] px-1.5 py-2 text-center font-bold text-white">
                            ẢNH
                          </th>
                          <th className="border border-slate-300 bg-[#334155] px-2.5 py-2 text-center font-bold text-white">
                            GHI CHÚ
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {draft.sections.map((section) => {
                          const renderRows = getSectionRowsForRender(section.rows, useGroupByArea);
                          const areaSpans = computeDt2AreaMergeSpans(renderRows);
                          return (
                            <React.Fragment key={section.id}>
                              <tr>
                                <td
                                  colSpan={6}
                                  className="border border-slate-300 border-t-2 border-t-slate-700 bg-slate-100 px-3 py-1.5 text-left font-bold text-slate-900"
                                >
                                  ▸ {(section.title.trim() || 'HẠNG MỤC MỚI').toUpperCase()} ({section.rows.length})
                                </td>
                              </tr>
                              {renderRows.length === 0 ? (
                                <tr>
                                  <td
                                    colSpan={6}
                                    className="border border-slate-300 bg-white px-3 py-4 text-center italic text-slate-500"
                                  >
                                    (Chưa có hạng mục nào trong mục này)
                                  </td>
                                </tr>
                              ) : (
                                renderRows.map((row, idx) => {
                                  const spanInfo = areaSpans[idx];
                                  const item = dt2Flattened[globalIdx];
                                  globalIdx += 1;
                                  const zs = getZoneGroupVisualStyle(item?.zoneGroup.id ?? 'unassigned');
                                  const cs = getCategoryColorStyle(row.category);
                                  const hasArea = Boolean(row.area.trim());
                                  const hasCat = Boolean(row.category.trim());
                                  return (
                                    <tr key={row.id} style={{ height: '68px' }}>
                                      <td className="font-mono-tabular border border-slate-300 bg-slate-50 px-2 py-2 text-center align-top font-bold text-slate-900">
                                        {item?.code ?? ''}
                                      </td>
                                      {spanInfo.areaSpan > 0 && (
                                        <td
                                          rowSpan={spanInfo.areaSpan}
                                          style={
                                            hasArea
                                              ? { backgroundColor: zs.bgHex, color: zs.textHex }
                                              : undefined
                                          }
                                          className="border border-slate-300 px-2 py-2 text-center align-middle font-bold whitespace-pre-wrap"
                                        >
                                          {hasArea ? (
                                            <>
                                              <div>{row.area.trim()}</div>
                                              <div
                                                style={{ color: zs.accentHex }}
                                                className="text-[10px] font-semibold"
                                              >
                                                {item?.zoneGroup.shortLabel}
                                              </div>
                                            </>
                                          ) : (
                                            ''
                                          )}
                                        </td>
                                      )}
                                      <td
                                        style={
                                          hasCat
                                            ? { backgroundColor: cs.bgHex, color: cs.textHex }
                                            : undefined
                                        }
                                        className="border border-slate-300 px-2 py-2 text-center align-top font-bold whitespace-pre-wrap"
                                      >
                                        {row.category}
                                      </td>
                                      <td className="border border-slate-300 bg-white px-2.5 py-2 text-left align-top whitespace-pre-wrap">
                                        {row.details}
                                      </td>
                                      <td className="border border-slate-300 bg-white px-1 py-2 text-center align-top">
                                        <button
                                          type="button"
                                          onClick={() => setPreviewSheet('sheet2')}
                                          className="font-mono-tabular rounded border border-blue-200 bg-blue-50 px-1.5 py-0.5 text-[11px] font-bold whitespace-nowrap text-blue-700 hover:bg-blue-100"
                                          title={`Mở trang ảnh ${item?.sheet2Page ?? 1} (${row.images.length} ảnh)`}
                                        >
                                          Trang {item?.sheet2Page ?? 1}
                                        </button>
                                      </td>
                                      <td className="border border-slate-300 bg-white px-2.5 py-2 text-left align-top whitespace-pre-wrap">
                                        <div className="flex flex-wrap items-center gap-4 font-semibold text-slate-900">
                                          <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                                            <span className="inline-block h-[18px] w-[18px] shrink-0 border-2 border-slate-900 bg-white" />
                                            <span>Đã hoàn thành</span>
                                          </span>
                                          <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                                            <span className="inline-block h-[18px] w-[18px] shrink-0 border-2 border-slate-900 bg-white" />
                                            <span>Chưa hoàn thành</span>
                                          </span>
                                        </div>
                                        {row.notes.trim() ? (
                                          <div className="mt-1.5 text-slate-800">
                                            Ghi chú: {row.notes.trim()}
                                          </div>
                                        ) : null}
                                      </td>
                                    </tr>
                                  );
                                })
                              )}
                            </React.Fragment>
                          );
                        })}
                      </tbody>
                    </table>
                  );
                }

                return (
                  <table className="font-excel w-[1180px] table-fixed border-collapse bg-white text-[12px] text-black">
                    <colgroup>
                      <col style={{ width: '58px' }} />
                      <col style={{ width: '152px' }} />
                      <col style={{ width: '105px' }} />
                      <col style={{ width: '355px' }} />
                      <col style={{ width: '70px' }} />
                      <col style={{ width: '440px' }} />
                    </colgroup>
                    <thead>
                      <tr>
                        <th
                          colSpan={6}
                          className="border border-black bg-[#F3F4F6] py-2 text-center text-[15px] font-bold tracking-wide"
                        >
                          BÁO CÁO KIỂM TRA NHÀ XƯỞNG — BẢNG TÓM TẮT
                        </th>
                      </tr>
                      <tr>
                        <td className="border border-black bg-white px-2 py-1.5 text-center font-bold">
                          Ngày:
                        </td>
                        <td className="border border-black bg-white px-2 py-1.5 text-center font-bold">
                          {formattedDate}
                        </td>
                        <td
                          colSpan={2}
                          className="border border-black bg-white px-2 py-1.5 text-left font-bold"
                        >
                          Nhà máy: {factoryLabel}
                        </td>
                        <td
                          colSpan={2}
                          className="border border-black bg-white px-2 py-1.5 text-left"
                        >
                          Tổng hợp: {totalIssues} hạng mục · {totalPhotos} ảnh · Khổ ảnh:{' '}
                          {isDt2Portrait ? 'A4 Dọc' : 'A4 Ngang'}
                        </td>
                      </tr>
                      <tr>
                        {ALL_SEMANTIC_ZONE_GROUPS.map((grp) => {
                          const zs = getZoneGroupVisualStyle(grp.id);
                          const cnt = zoneGroupCounts.get(grp.id) ?? 0;
                          return (
                            <td
                              key={grp.id}
                              style={{ backgroundColor: zs.bgHex, color: zs.textHex }}
                              className="border border-black px-1.5 py-1.5 text-center text-[11px] font-bold"
                            >
                              {grp.shortLabel}: {cnt}
                            </td>
                          );
                        })}
                        <td
                          colSpan={2}
                          className="border border-black bg-white px-2.5 py-1.5 text-left text-[11px] italic"
                        >
                          {areaCounts.size > 0
                            ? `Theo khu vực: ${Array.from(areaCounts.entries())
                                .map(([k, v]) => `${k} (${v})`)
                                .join(' · ')}`
                            : 'Phân nhóm tự động theo Khu vực'}
                        </td>
                      </tr>
                      <tr>
                        <th className="border border-black bg-[#F3F4F6] px-2 py-1.5 text-center font-bold">
                          Mã
                        </th>
                        <th className="border border-black bg-[#F3F4F6] px-2 py-1.5 text-center font-bold">
                          Khu vực
                        </th>
                        <th className="border border-black bg-[#F3F4F6] px-2 py-1.5 text-center font-bold">
                          Phân loại
                        </th>
                        <th className="border border-black bg-[#F3F4F6] px-2 py-1.5 text-center font-bold">
                          Miêu tả
                        </th>
                        <th className="border border-black bg-[#F3F4F6] px-1.5 py-1.5 text-center font-bold">
                          Ảnh
                        </th>
                        <th className="border border-black bg-[#F3F4F6] px-2.5 py-1.5 text-center font-bold">
                          Ghi chú
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {draft.sections.map((section) => {
                        const renderRows = getSectionRowsForRender(section.rows, useGroupByArea);
                        const areaSpans = computeDt2AreaMergeSpans(renderRows);
                        return (
                          <React.Fragment key={section.id}>
                            <tr>
                              <td
                                colSpan={6}
                                className="border border-black bg-[#E5E7EB] px-2.5 py-1 text-left font-bold"
                              >
                                {section.title.trim() || 'HẠNG MỤC MỚI'}
                              </td>
                            </tr>
                            {renderRows.length === 0 ? (
                              <tr>
                                <td
                                  colSpan={6}
                                  className="border border-black bg-white px-3 py-4 text-center italic text-slate-500"
                                >
                                  (Chưa có hạng mục nào trong mục này)
                                </td>
                              </tr>
                            ) : (
                              renderRows.map((row, idx) => {
                                const spanInfo = areaSpans[idx];
                                const item = dt2Flattened[globalIdx];
                                globalIdx += 1;
                                const zs = getZoneGroupVisualStyle(item?.zoneGroup.id ?? 'unassigned');
                                const hasArea = Boolean(row.area.trim());
                                return (
                                  <tr key={row.id} style={{ height: '68px' }}>
                                    <td className="border border-black bg-white px-2 py-2 text-center align-top font-bold">
                                      {item?.code ?? ''}
                                    </td>
                                    {spanInfo.areaSpan > 0 && (
                                      <td
                                        rowSpan={spanInfo.areaSpan}
                                        style={
                                          hasArea
                                            ? { backgroundColor: zs.bgHex, color: zs.textHex }
                                            : undefined
                                        }
                                        className="border border-black bg-white px-2 py-2 text-center align-middle font-bold whitespace-pre-wrap"
                                      >
                                        {row.area}
                                      </td>
                                    )}
                                    <td className="border border-black bg-white px-2 py-2 text-center align-top whitespace-pre-wrap">
                                      {row.category}
                                    </td>
                                    <td className="border border-black bg-white px-2 py-2 text-left align-top whitespace-pre-wrap">
                                      {row.details}
                                    </td>
                                    <td className="border border-black bg-white px-1 py-2 text-center align-top">
                                      <button
                                        type="button"
                                        onClick={() => setPreviewSheet('sheet2')}
                                        className="font-mono-tabular font-bold whitespace-nowrap underline hover:text-slate-600"
                                        title={`Mở trang ảnh ${item?.sheet2Page ?? 1} (${row.images.length} ảnh)`}
                                      >
                                        Trang {item?.sheet2Page ?? 1}
                                      </button>
                                    </td>
                                    <td className="border border-black bg-white px-2.5 py-2 text-left align-top whitespace-pre-wrap">
                                      <div className="flex flex-wrap items-center gap-4 font-bold">
                                        <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                                          <span className="inline-block h-[18px] w-[18px] shrink-0 border-2 border-black bg-white" />
                                          <span>Đã hoàn thành</span>
                                        </span>
                                        <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                                          <span className="inline-block h-[18px] w-[18px] shrink-0 border-2 border-black bg-white" />
                                          <span>Chưa hoàn thành</span>
                                        </span>
                                      </div>
                                      {row.notes.trim() ? (
                                        <div className="mt-1.5">Ghi chú: {row.notes.trim()}</div>
                                      ) : null}
                                    </td>
                                  </tr>
                                );
                              })
                            )}
                          </React.Fragment>
                        );
                      })}
                    </tbody>
                  </table>
                );
              })()
            ) : isDt2 && previewSheet === 'sheet2' ? (
              <div
                style={{ width: `${dt2Geometry.canvasWidthPx}px` }}
                className={`${isDt2Modern ? 'font-sans text-slate-900' : 'font-excel text-black'} space-y-6`}
              >
                {dt2Sheet2Ordered.length === 0 ? (
                  <div className="border border-black bg-white p-12 text-center text-[14px] italic text-slate-600">
                    Chưa có hạng mục nào để hiển thị trang ảnh hiện trường.
                  </div>
                ) : (
                  dt2Sheet2Ordered.map((item, idx) => {
                    const placements = computeDt2PhotoPlacements(
                      item.row.images,
                      dt2Geometry.canvasWidthPx,
                      dt2Geometry.canvasHeightPx,
                      14,
                      12,
                    );
                    const zs = getZoneGroupVisualStyle(item.zoneGroup.id);
                    const cs = getCategoryColorStyle(item.row.category);

                    if (isDt2Modern) {
                      return (
                        <div key={item.row.id} className="space-y-3">
                          <table
                            style={{ width: `${dt2Geometry.canvasWidthPx}px` }}
                            className="table-fixed border-collapse bg-white text-[12px] text-slate-900 shadow-xs"
                          >
                            <colgroup>
                              {dt2Geometry.colWidthsPx.map((w, ci) => (
                                <col key={ci} style={{ width: `${w}px` }} />
                              ))}
                            </colgroup>
                            <tbody>
                              <tr style={{ height: '38px' }}>
                                <td className="border border-t-2 border-slate-700 bg-[#0F172A] px-2 text-center text-[12.5px] font-bold whitespace-nowrap text-white">
                                  MÃ {item.code}
                                </td>
                                <td
                                  colSpan={3}
                                  style={{ backgroundColor: zs.accentHex }}
                                  className="border border-t-2 border-slate-700 px-2.5 text-left text-[13px] font-bold text-white"
                                >
                                  KHU VỰC: {(item.row.area.trim() || '—').toUpperCase()} · {item.zoneGroup.label}
                                </td>
                                <td
                                  style={{ backgroundColor: zs.accentHex }}
                                  className="border border-t-2 border-slate-700 px-2 text-center text-[11px] font-bold text-white"
                                >
                                  {item.sectionTitle.toUpperCase()}
                                </td>
                                <td className="border border-t-2 border-slate-700 bg-[#0F172A] px-2 text-center text-[14px] font-bold whitespace-nowrap text-white">
                                  TRANG {item.sheet2Page} / {dt2Sheet2Ordered.length}
                                </td>
                              </tr>
                              <tr style={{ height: '28px' }}>
                                <td
                                  colSpan={2}
                                  style={
                                    item.row.category.trim()
                                      ? { backgroundColor: cs.bgHex, color: cs.textHex }
                                      : { backgroundColor: zs.softTintHex }
                                  }
                                  className="border border-slate-300 px-2.5 text-left text-[11.5px] font-bold"
                                >
                                  Phân loại: {item.row.category.trim() || '—'}
                                </td>
                                <td
                                  colSpan={2}
                                  style={{ backgroundColor: zs.softTintHex }}
                                  className="border border-slate-300 px-2.5 text-left text-[11.5px] font-semibold text-slate-800"
                                >
                                  Mục: {item.sectionTitle}
                                </td>
                                <td
                                  colSpan={2}
                                  style={{ backgroundColor: zs.softTintHex }}
                                  className="border border-slate-300 px-2 text-center text-[11.5px] font-semibold text-slate-800"
                                >
                                  Ngày: {formattedDate}
                                </td>
                              </tr>
                              <tr style={{ minHeight: '46px' }}>
                                <td
                                  colSpan={6}
                                  className="border border-slate-300 bg-slate-50 px-3 py-2 text-left text-[13.5px]"
                                >
                                  <span style={{ color: zs.accentHex }} className="font-bold">
                                    MIÊU TẢ:{' '}
                                  </span>
                                  <span className="font-bold text-slate-900 whitespace-pre-wrap">
                                    {item.row.details.trim() || '—'}
                                  </span>
                                </td>
                              </tr>
                              <tr>
                                <td colSpan={6} className="border border-slate-300 bg-white p-0 align-top">
                                  <div
                                    className="relative bg-white"
                                    style={{
                                      width: `${dt2Geometry.canvasWidthPx}px`,
                                      height: `${dt2Geometry.canvasHeightPx}px`,
                                    }}
                                  >
                                    {placements.length === 0 ? (
                                      <div className="flex h-full w-full items-center justify-center px-8 text-center text-[13px] italic text-slate-500">
                                        (Không có ảnh đính kèm)
                                      </div>
                                    ) : (
                                      placements.map((pl) => (
                                        <img
                                          key={pl.image.id}
                                          src={pl.image.dataUrl}
                                          alt={`Ảnh ${item.code}`}
                                          style={{
                                            position: 'absolute',
                                            left: `${pl.x}px`,
                                            top: `${pl.y}px`,
                                            width: `${pl.width}px`,
                                            height: `${pl.height}px`,
                                            display: 'block',
                                            filter: useDt2InkSaver ? 'brightness(1.2) contrast(1.26)' : undefined,
                                          }}
                                        />
                                      ))
                                    )}
                                  </div>
                                </td>
                              </tr>
                              <tr style={{ height: '92px' }}>
                                <td
                                  colSpan={6}
                                  className="border border-b-2 border-slate-700 bg-slate-50 px-3.5 py-3 text-left align-top text-[13px]"
                                >
                                  <div className="flex flex-wrap items-center gap-5 font-bold text-slate-900">
                                    <span className="inline-flex items-center gap-2 whitespace-nowrap">
                                      <span className="inline-block h-[20px] w-[20px] shrink-0 border-2 border-slate-900 bg-white" />
                                      <span>Đã hoàn thành</span>
                                    </span>
                                    <span className="inline-flex items-center gap-2 whitespace-nowrap">
                                      <span className="inline-block h-[20px] w-[20px] shrink-0 border-2 border-slate-900 bg-white" />
                                      <span>Chưa hoàn thành</span>
                                    </span>
                                    <span className="text-slate-400">|</span>
                                    <span>Ghi chú:</span>
                                  </div>
                                  {item.row.notes.trim() ? (
                                    <div className="mt-1.5 whitespace-pre-wrap text-slate-800">
                                      {item.row.notes.trim()}
                                    </div>
                                  ) : null}
                                </td>
                              </tr>
                            </tbody>
                          </table>
                          {idx < dt2Sheet2Ordered.length - 1 && (
                            <div className="flex items-center gap-3 py-1 font-sans text-[11px] text-slate-400">
                              <div className="h-px flex-1 border-t border-dashed border-slate-300" />
                              <span>
                                Ngắt trang A4 ({isDt2Portrait ? 'Dọc' : 'Ngang'}) · Trang {idx + 2}
                              </span>
                              <div className="h-px flex-1 border-t border-dashed border-slate-300" />
                            </div>
                          )}
                        </div>
                      );
                    }

                    return (
                      <div key={item.row.id} className="space-y-3">
                        <table
                          style={{ width: `${dt2Geometry.canvasWidthPx}px` }}
                          className="table-fixed border-collapse bg-white text-[12px] text-black"
                        >
                          <colgroup>
                            {dt2Geometry.colWidthsPx.map((w, ci) => (
                              <col key={ci} style={{ width: `${w}px` }} />
                            ))}
                          </colgroup>
                          <tbody>
                            <tr style={{ height: '38px' }}>
                              <td className="border-2 border-b border-black bg-[#E5E7EB] px-2 text-center text-[13px] font-bold whitespace-nowrap">
                                Mã {item.code}
                              </td>
                              <td className="border-t-2 border-r border-b border-black bg-[#F3F4F6] px-2 text-left font-bold">
                                Mục: {item.sectionTitle}
                              </td>
                              <td
                                colSpan={2}
                                style={
                                  item.row.area.trim()
                                    ? { backgroundColor: zs.bgHex, color: zs.textHex }
                                    : { backgroundColor: '#F3F4F6' }
                                }
                                className="border-t-2 border-r border-b border-black px-2.5 text-left text-[12.5px] font-bold"
                              >
                                KHU VỰC: {item.row.area.trim() || '—'}
                              </td>
                              <td className="border-t-2 border-r border-b border-black bg-[#F3F4F6] px-2 text-center text-[11.5px] font-semibold">
                                {item.row.category.trim() || '—'} · {formattedDate}
                              </td>
                              <td className="border-t-2 border-r-2 border-b border-black bg-[#E5E7EB] px-2 text-center text-[14px] font-bold whitespace-nowrap">
                                Trang {item.sheet2Page} / {dt2Sheet2Ordered.length}
                              </td>
                            </tr>
                            <tr style={{ minHeight: '44px' }}>
                              <td
                                colSpan={6}
                                className="border border-r-2 border-l-2 border-black bg-white px-3 py-2 text-left text-[13.5px]"
                              >
                                <span className="font-bold">MIÊU TẢ: </span>
                                <span className="font-bold whitespace-pre-wrap">
                                  {item.row.details.trim() || '—'}
                                </span>
                              </td>
                            </tr>
                            <tr>
                              <td
                                colSpan={6}
                                className="border border-r-2 border-l-2 border-black bg-white p-0 align-top"
                              >
                                <div
                                  className="relative bg-white"
                                  style={{
                                    width: `${dt2Geometry.canvasWidthPx}px`,
                                    height: `${dt2Geometry.canvasHeightPx}px`,
                                  }}
                                >
                                  {placements.length === 0 ? (
                                    <div className="flex h-full w-full items-center justify-center px-8 text-center text-[13px] italic text-slate-500">
                                      (Không có ảnh đính kèm)
                                    </div>
                                  ) : (
                                    placements.map((pl) => (
                                      <img
                                        key={pl.image.id}
                                        src={pl.image.dataUrl}
                                        alt={`Ảnh ${item.code}`}
                                        style={{
                                          position: 'absolute',
                                          left: `${pl.x}px`,
                                          top: `${pl.y}px`,
                                          width: `${pl.width}px`,
                                          height: `${pl.height}px`,
                                          display: 'block',
                                          filter: useDt2InkSaver ? 'brightness(1.2) contrast(1.26)' : undefined,
                                        }}
                                      />
                                    ))
                                  )}
                                </div>
                              </td>
                            </tr>
                            <tr style={{ height: '92px' }}>
                              <td
                                colSpan={6}
                                className="border border-r-2 border-b-2 border-l-2 border-black bg-white px-3.5 py-3 text-left align-top text-[13px]"
                              >
                                <div className="flex flex-wrap items-center gap-5 font-bold">
                                  <span className="inline-flex items-center gap-2 whitespace-nowrap">
                                    <span className="inline-block h-[20px] w-[20px] shrink-0 border-2 border-black bg-white" />
                                    <span>Đã hoàn thành</span>
                                  </span>
                                  <span className="inline-flex items-center gap-2 whitespace-nowrap">
                                    <span className="inline-block h-[20px] w-[20px] shrink-0 border-2 border-black bg-white" />
                                    <span>Chưa hoàn thành</span>
                                  </span>
                                  <span>|</span>
                                  <span>Ghi chú:</span>
                                </div>
                                {item.row.notes.trim() ? (
                                  <div className="mt-1.5 whitespace-pre-wrap">
                                    {item.row.notes.trim()}
                                  </div>
                                ) : null}
                              </td>
                            </tr>
                          </tbody>
                        </table>
                        {idx < dt2Sheet2Ordered.length - 1 && (
                          <div className="flex items-center gap-3 py-1 font-sans text-[11px] text-slate-400">
                            <div className="h-px flex-1 border-t border-dashed border-slate-300" />
                            <span>
                              Ngắt trang A4 ({isDt2Portrait ? 'Dọc' : 'Ngang'}) · Trang {idx + 2}
                            </span>
                            <div className="h-px flex-1 border-t border-dashed border-slate-300" />
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            ) : !isDt2 && previewSheet === 'sheet1' ? (
              <table
                className={`font-excel w-[1585px] table-fixed border-collapse text-black ${
                  isOps ? 'text-[12.5px]' : 'text-[13px]'
                }`}
              >
                <colgroup>
                  {sheet1ColWidths.map((w, idx) => (
                    <col key={idx} style={{ width: w }} />
                  ))}
                </colgroup>
                <thead>
                  {/* Row 1: Title */}
                  <tr>
                    <th
                      colSpan={7}
                      className={`border border-black py-1.5 text-center text-[15px] font-bold tracking-wide ${
                        isOps ? 'bg-[#F1F5F9]' : ''
                      }`}
                    >
                      BÁO CÁO KIỂM TRA NHÀ XƯỞNG
                    </th>
                  </tr>
                  {/* Row 2: Date + Factory + Summary + vertical Ghi chú */}
                  {isOps ? (
                    <tr>
                      <td className="border border-black bg-[#F8FAFC] px-2 py-1 text-center align-middle font-bold">
                        Ngày :
                      </td>
                      <td className="border border-black bg-[#F8FAFC] px-2 py-1 text-center align-middle font-bold">
                        {formattedDate}
                      </td>
                      <td
                        colSpan={2}
                        className="border border-black bg-[#F8FAFC] px-2 py-1 text-center align-middle font-bold"
                      >
                        Nhà máy: {factoryLabel}
                      </td>
                      <td
                        colSpan={2}
                        className="border border-black bg-[#F8FAFC] px-2 py-1 text-center align-middle text-[12px] italic text-slate-700"
                      >
                        Tổng hợp: {totalIssues} hạng mục · {totalPhotos} ảnh
                      </td>
                      <th
                        rowSpan={2}
                        className="border border-black bg-[#E2E8F0] px-2 py-1 text-center align-middle font-bold"
                      >
                        Ghi chú
                      </th>
                    </tr>
                  ) : (
                    <tr>
                      <td className="border border-black px-2 py-1 text-center font-bold">
                        Ngày :
                      </td>
                      <td className="border border-black px-2 py-1 text-left font-bold">
                        {formattedDate}
                      </td>
                      <td className="border border-black px-2 py-1 text-left font-bold">
                        Nhà máy: {factoryLabel}
                      </td>
                      <td className="border border-black px-2 py-1" />
                      <td className="border border-black px-2 py-1" />
                      <td className="border border-black px-2 py-1" />
                      <th
                        rowSpan={2}
                        className="border border-black px-2 py-1 text-center align-middle font-bold"
                      >
                        Ghi chú
                      </th>
                    </tr>
                  )}
                  {/* Row 3: Headers */}
                  <tr>
                    <th
                      className={`border border-black px-2 py-1.5 text-center font-bold ${
                        isOps ? 'bg-[#E2E8F0]' : ''
                      }`}
                    >
                      Phân loại
                    </th>
                    <th
                      className={`border border-black px-2 py-1.5 text-center font-bold ${
                        isOps ? 'bg-[#E2E8F0]' : ''
                      }`}
                    >
                      Khu vực
                    </th>
                    <th
                      className={`border border-black px-2 py-1.5 text-center font-bold ${
                        isOps ? 'bg-[#E2E8F0]' : ''
                      }`}
                    >
                      Chi tiết
                    </th>
                    <th
                      className={`border border-black px-2 py-1.5 text-center font-bold ${
                        isOps ? 'bg-[#E2E8F0]' : ''
                      }`}
                    >
                      Người thực hiện
                    </th>
                    <th
                      className={`border border-black px-2 py-1.5 text-center font-bold ${
                        isOps ? 'bg-[#E2E8F0]' : ''
                      }`}
                    >
                      Ngày hoàn thành
                    </th>
                    <th
                      className={`border border-black px-2 py-1.5 text-center font-bold ${
                        isOps ? 'bg-[#E2E8F0]' : ''
                      }`}
                    >
                      Hình ảnh
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {draft.sections.map((section) => {
                    const renderRows = getSectionRowsForRender(section.rows, useGroupByArea);
                    const mergeSpans = computeSectionMergeSpans(renderRows);
                    return (
                      <React.Fragment key={section.id}>
                        <tr>
                          <td
                            colSpan={7}
                            className={`border border-black px-2.5 text-left font-bold ${
                              isOps ? 'bg-[#E2E8F0] py-1 text-slate-900' : 'py-0.5'
                            }`}
                          >
                            {section.title.trim() || 'LỖI MỚI'}
                          </td>
                        </tr>
                        {renderRows.length === 0 ? (
                          <tr>
                            <td
                              colSpan={7}
                              className="border border-black px-3 py-6 text-center italic text-slate-500"
                            >
                              (Chưa có dòng lỗi nào trong mục này)
                            </td>
                          </tr>
                        ) : (
                          renderRows.map((row, idx) => {
                            const meta = mergeSpans[idx];
                            const metrics = computeSmartRowMetrics(
                              row,
                              meta,
                              smartRowSizing,
                              layoutMode,
                            );
                            const cellAlignClass = isOps
                              ? 'text-center align-middle'
                              : 'text-left align-top';

                            const catColor = getCategoryColorStyle(row.category);
                            const areaColor = getAreaBandColorStyle(meta.areaBandIndex, row.area);
                            const catHasColor = isOps && Boolean(row.category.trim());
                            const areaHasColor = isOps && Boolean(row.area.trim());
                            const nextRowMeta = mergeSpans[idx + 1];
                            const colAEndsHere = !nextRowMeta || nextRowMeta.categorySpan > 0;
                            const bandDividerStyle =
                              isOps && meta.isAreaBandEnd
                                ? { borderBottom: '2px solid #64748B' }
                                : undefined;

                            return (
                              <tr
                                key={row.id}
                                style={{ height: `${metrics.previewHeightPx}px` }}
                              >
                                {meta.categorySpan > 0 && (
                                  <td
                                    rowSpan={meta.categorySpan}
                                    style={{
                                      ...(catHasColor
                                        ? {
                                            backgroundColor: catColor.bgHex,
                                            color: catColor.textHex,
                                          }
                                        : {}),
                                      ...(colAEndsHere ? bandDividerStyle : {}),
                                    }}
                                    className="border border-black px-2 py-2 text-center align-middle font-bold whitespace-pre-wrap"
                                  >
                                    {row.category}
                                  </td>
                                )}
                                {meta.areaSpan > 0 && (
                                  <td
                                    rowSpan={meta.areaSpan}
                                    style={{
                                      ...(areaHasColor
                                        ? {
                                            backgroundColor: areaColor.colBBgHex,
                                            color: areaColor.colBTextHex,
                                          }
                                        : {}),
                                      ...(meta.areaSpan === 1 ? bandDividerStyle : {}),
                                    }}
                                    className={`border border-black px-2 text-center font-bold whitespace-pre-wrap ${
                                      isOps && meta.areaSpan >= 3
                                        ? 'pt-3 pb-2 align-top'
                                        : 'py-2 align-middle'
                                    }`}
                                  >
                                    {row.area}
                                  </td>
                                )}
                                <td
                                  style={{
                                    ...(areaHasColor
                                      ? { backgroundColor: areaColor.rowTintHex }
                                      : {}),
                                    ...bandDividerStyle,
                                  }}
                                  className={`border border-black px-2 py-2 whitespace-pre-wrap ${cellAlignClass}`}
                                >
                                  {row.details}
                                </td>
                                <td
                                  style={{
                                    ...(areaHasColor
                                      ? { backgroundColor: areaColor.rowTintHex }
                                      : {}),
                                    ...bandDividerStyle,
                                  }}
                                  className={`border border-black px-2 py-2 whitespace-pre-wrap ${cellAlignClass}`}
                                >
                                  {row.owner}
                                </td>
                                <td
                                  style={{
                                    ...(areaHasColor
                                      ? { backgroundColor: areaColor.rowTintHex }
                                      : {}),
                                    ...bandDividerStyle,
                                  }}
                                  className={`border border-black px-2 py-2 whitespace-pre-wrap ${cellAlignClass}`}
                                >
                                  {row.dueDate}
                                </td>
                                <td
                                  style={{
                                    ...(areaHasColor
                                      ? { backgroundColor: areaColor.rowTintHex }
                                      : {}),
                                    ...bandDividerStyle,
                                  }}
                                  className="border border-black p-1.5 align-middle"
                                >
                                  {row.images.length > 0 && (
                                    <table
                                      className={`border-collapse border-0 ${
                                        isOps ? 'mx-auto' : ''
                                      }`}
                                    >
                                      <tbody>
                                        <tr>
                                          {row.images.slice(0, 3).map((img, i, arr) => {
                                            const slotMaxW = Math.floor(
                                              (dims.previewColFUsableWidthPx -
                                                6 * (arr.length - 1)) /
                                                arr.length,
                                            );
                                            const box = computeEmailImageBoxDimensions(
                                              img,
                                              slotMaxW,
                                              metrics.previewMaxImgH,
                                              isOps,
                                            );
                                            return (
                                              <td
                                                key={img.id}
                                                style={{
                                                  border: 'none',
                                                  padding:
                                                    i < arr.length - 1 ? '0 6px 0 0' : '0',
                                                  verticalAlign: 'middle',
                                                }}
                                              >
                                                <img
                                                  src={img.dataUrl}
                                                  width={box.width}
                                                  height={box.height}
                                                  alt={`Ảnh minh chứng ${i + 1}`}
                                                  style={{
                                                    display: 'block',
                                                    width: `${box.width}px`,
                                                    height: `${box.height}px`,
                                                  }}
                                                />
                                              </td>
                                            );
                                          })}
                                        </tr>
                                      </tbody>
                                    </table>
                                  )}
                                </td>
                                <td
                                  style={{
                                    ...(areaHasColor
                                      ? { backgroundColor: areaColor.rowTintHex }
                                      : {}),
                                    ...bandDividerStyle,
                                  }}
                                  className={`border border-black px-2 py-2 whitespace-pre-wrap ${cellAlignClass}`}
                                >
                                  {row.notes}
                                </td>
                              </tr>
                            );
                          })
                        )}
                      </React.Fragment>
                    );
                  })}
                </tbody>
              </table>
            ) : (
              <table
                className={`${isDt2Modern ? 'font-sans text-slate-900' : 'font-excel text-black'} w-[1285px] table-fixed border-collapse ${
                  isOps || isDt2Modern ? 'text-[12.5px]' : 'text-[13px]'
                }`}
              >
                <colgroup>
                  <col style={{ width: '140px' }} />
                  <col style={{ width: '165px' }} />
                  <col style={{ width: '360px' }} />
                  <col style={{ width: '130px' }} />
                  <col style={{ width: '130px' }} />
                  <col style={{ width: '210px' }} />
                  <col style={{ width: '150px' }} />
                </colgroup>
                <thead>
                  <tr>
                    <td
                      colSpan={7}
                      className={`border px-2.5 py-2 text-left ${
                        isDt2Modern
                          ? 'border-slate-300 bg-[#0F172A] text-white'
                          : isDt2Field
                            ? 'border-black bg-[#F3F4F6] text-black'
                            : 'border-black bg-[#FFF200] text-black'
                      }`}
                    >
                      <div className="font-bold">{CHECKLIST_HEADER_TITLE}</div>
                      <div className="text-[11.5px] opacity-90">{CHECKLIST_HEADER_NOTE}</div>
                    </td>
                  </tr>
                  <tr>
                    {[
                      'Phân loại',
                      'Khu vực',
                      'Chi tiết',
                      'Người thực hiện',
                      'Ngày hoàn thành',
                      'Hình ảnh',
                      'Ghi chú',
                    ].map((colTitle) => (
                      <th
                        key={colTitle}
                        className={`border px-2 py-1.5 text-center font-bold ${
                          isDt2Modern
                            ? 'border-slate-300 bg-[#334155] text-white'
                            : isDt2Field
                              ? 'border-black bg-[#E5E7EB]'
                              : isOps
                                ? 'border-black bg-[#E2E8F0]'
                                : 'border-black'
                        }`}
                      >
                        {colTitle}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {preparedChecklist.length === 0 ? (
                    <tr>
                      <td
                        colSpan={7}
                        className={`border px-4 py-8 text-center italic text-slate-500 ${
                          isDt2Modern ? 'border-slate-300' : 'border-black'
                        }`}
                      >
                        Chưa chọn hạng mục nào trong "Lỗi khắc phục khi kiểm tra" — hãy tích chọn ở tab Checklist hoặc dán ghi chú có @.
                      </td>
                    </tr>
                  ) : (
                    preparedChecklist.map(({ item, resolvedCategory, isPreAuditPriority }) => {
                      const catColor = getCategoryColorStyle(resolvedCategory || item.category);
                      const catHasColor =
                        (isOps || isDt2Modern) &&
                        Boolean((resolvedCategory || item.category).trim());
                      const borderCls = isDt2Modern ? 'border border-slate-300' : 'border border-black';
                      const rowBg = isPreAuditPriority ? 'bg-[#FFF1F2]' : 'bg-white';
                      const alignCls =
                        isOps || isDt2 ? 'text-center align-middle' : 'text-left align-top';

                      return (
                        <tr key={item.id}>
                          <td
                            style={
                              catHasColor
                                ? { backgroundColor: catColor.bgHex, color: catColor.textHex }
                                : undefined
                            }
                            className={`${borderCls} ${!catHasColor ? rowBg : ''} px-2 py-1.5 font-bold whitespace-pre-wrap ${alignCls}`}
                          >
                            {item.category.trim() ? item.category : resolvedCategory}
                          </td>
                          <td className={`${borderCls} ${rowBg} px-2 py-1.5 whitespace-pre-wrap ${alignCls}`}>
                            {item.area}
                          </td>
                          <td
                            className={`${borderCls} ${rowBg} px-2 py-1.5 text-left whitespace-pre-wrap ${
                              isOps || isDt2 ? 'align-middle' : 'align-top'
                            }`}
                          >
                            {isPreAuditPriority && (
                              <span className="mr-1.5 font-bold text-[#B91C1C]">
                                {PRE_AUDIT_BADGE_TEXT}
                              </span>
                            )}
                            <span className={isPreAuditPriority ? 'font-semibold text-slate-900' : ''}>
                              {item.details}
                            </span>
                          </td>
                          <td className={`${borderCls} ${rowBg} px-2 py-1.5 whitespace-pre-wrap ${alignCls}`}>
                            {item.owner}
                          </td>
                          <td className={`${borderCls} ${rowBg} px-2 py-1.5 whitespace-pre-wrap ${alignCls}`}>
                            {item.dueDate}
                          </td>
                          <td
                            className={`${borderCls} ${rowBg} px-2 py-1.5 text-left whitespace-pre-wrap ${
                              isOps || isDt2 ? 'align-middle' : 'align-top'
                            }`}
                          >
                            {item.imageNote}
                          </td>
                          <td className={`${borderCls} ${rowBg} px-2 py-1.5 whitespace-pre-wrap ${alignCls}`}>
                            {item.notes}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            )}
          </div>
        </div>
      </div>

      {/* Bottom Excel-style Worksheet Tabs */}
      <div className="no-scrollbar flex shrink-0 items-center justify-between gap-2 overflow-x-auto border-t border-slate-300 bg-slate-100 px-3 pt-1.5 pb-0 sm:px-4 dark:border-slate-800 dark:bg-slate-950">
        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={() => setPreviewSheet('sheet1')}
            className={`shrink-0 rounded-t border border-b-0 px-3.5 py-1.5 text-xs font-semibold whitespace-nowrap transition-colors sm:px-4 ${
              previewSheet === 'sheet1'
                ? 'border-slate-300 bg-white text-emerald-700 dark:border-slate-700 dark:bg-slate-900 dark:text-emerald-400'
                : 'border-transparent bg-slate-200/70 text-slate-600 hover:bg-slate-200 dark:bg-slate-900/50 dark:text-slate-400 dark:hover:bg-slate-800'
            }`}
          >
            {isDt2 ? `${sheet1TabName} - Tóm tắt` : sheet1TabName}
          </button>
          {isDt2 && (
            <button
              type="button"
              onClick={() => setPreviewSheet('sheet2')}
              className={`shrink-0 rounded-t border border-b-0 px-3.5 py-1.5 text-xs font-semibold whitespace-nowrap transition-colors sm:px-4 ${
                previewSheet === 'sheet2'
                  ? 'border-slate-300 bg-white text-emerald-700 dark:border-slate-700 dark:bg-slate-900 dark:text-emerald-400'
                  : 'border-transparent bg-slate-200/70 text-slate-600 hover:bg-slate-200 dark:bg-slate-900/50 dark:text-slate-400 dark:hover:bg-slate-800'
              }`}
            >
              Ảnh hiện trường ({dt2Flattened.length} trang A4 · {isDt2Portrait ? 'Dọc' : 'Ngang'})
            </button>
          )}
          <button
            type="button"
            onClick={() => setPreviewSheet(isDt2 ? 'sheet3' : 'sheet2')}
            className={`shrink-0 rounded-t border border-b-0 px-3.5 py-1.5 text-xs font-semibold whitespace-nowrap transition-colors sm:px-4 ${
              (isDt2 ? previewSheet === 'sheet3' : previewSheet === 'sheet2')
                ? 'border-slate-300 bg-white text-emerald-700 dark:border-slate-700 dark:bg-slate-900 dark:text-emerald-400'
                : 'border-transparent bg-slate-200/70 text-slate-600 hover:bg-slate-200 dark:bg-slate-900/50 dark:text-slate-400 dark:hover:bg-slate-800'
            }`}
          >
            Lỗi khắc phục khi kiểm tra ({preparedChecklist.length})
          </button>
        </div>

        <span className="hidden pb-1 text-[11px] text-slate-500 sm:inline xl:hidden dark:text-slate-400">
          Ctrl + lăn chuột / chụm 2 ngón để thu phóng
        </span>
      </div>
    </div>
  );
};
