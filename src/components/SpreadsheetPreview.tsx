import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  AlignCenter,
  ArrowUpDown,
  Check,
  ClipboardCopy,
  Layers,
  Maximize2,
  Minimize2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { CHECKLIST_HEADER_NOTE, CHECKLIST_HEADER_TITLE } from '../data/checklistDefaults';
import { getFactoryOption } from '../data/presets';
import { InspectionReportDraft, ReportLayoutMode } from '../types/report';
import { computeEmailImageBoxDimensions } from '../utils/clipboardExport';
import { formatIsoToDdMmYyyy, formatIsoToSheetTabName } from '../utils/dateHelpers';
import { computeSectionMergeSpans, getSectionRowsForRender } from '../utils/mergeHelpers';
import { getAreaBandColorStyle, getCategoryColorStyle } from '../utils/reportColors';
import { computeSmartRowMetrics, getLayoutDimensionConfig } from '../utils/rowSizing';

interface SpreadsheetPreviewProps {
  draft: InspectionReportDraft;
  isCopyingClipboard?: boolean;
  onCopyHtml?: (sheet: 'sheet1' | 'sheet2') => void;
  onToggleSmartRowSizing?: () => void;
  onToggleReportLayoutMode?: () => void;
  onToggleGroupByAreaInExport?: () => void;
}

const SHEET1_NATURAL_WIDTH = 1585; // sum of colgroup widths for both ops & classic
const SHEET2_NATURAL_WIDTH = 1285; // sum of colgroup widths (140+165+360+130+130+210+150)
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
  onCopyHtml,
  onToggleSmartRowSizing,
  onToggleReportLayoutMode,
  onToggleGroupByAreaInExport,
}) => {
  const smartRowSizing = Boolean(draft.smartRowSizing);
  const layoutMode: ReportLayoutMode = draft.reportLayoutMode === 'classic' ? 'classic' : 'ops';
  const isOps = layoutMode === 'ops';
  const useGroupByArea = draft.groupByAreaInExport ?? isOps;
  const dims = getLayoutDimensionConfig(layoutMode);

  const [previewSheet, setPreviewSheet] = useState<'sheet1' | 'sheet2'>('sheet1');
  const [zoomMode, setZoomMode] = useState<'fit' | number>('fit');
  const [isFullscreen, setIsFullscreen] = useState(false);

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

  const sheet1TabName = formatIsoToSheetTabName(draft.inspectionDateIso);
  const formattedDate = formatIsoToDdMmYyyy(draft.inspectionDateIso);
  const factoryLabel = getFactoryOption(draft.factoryId).label;
  const naturalTableWidth =
    previewSheet === 'sheet1' ? SHEET1_NATURAL_WIDTH : SHEET2_NATURAL_WIDTH;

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

        {/* Right Actions: Ops Layout + Area Group + Smart Resize + Fullscreen + Copy for Email */}
        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
          {onToggleReportLayoutMode && (
            <button
              type="button"
              onClick={onToggleReportLayoutMode}
              aria-pressed={isOps}
              className={`inline-flex items-center gap-1.5 rounded border px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                isOps
                  ? 'border-sky-600 bg-sky-50 text-sky-800 hover:bg-sky-100 dark:border-sky-500/70 dark:bg-sky-950/60 dark:text-sky-300 dark:hover:bg-sky-900/60'
                  : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800'
              }`}
              title={
                isOps
                  ? 'Đang bật Bố cục Vận hành: Căn giữa chữ, tô màu phân biệt Phân loại & Khu vực, mở rộng & căn giữa ảnh. Bấm để chuyển về Chuẩn cũ.'
                  : 'Đang dùng Bố cục Chuẩn cũ. Bấm để bật Bố cục Vận hành (phân màu, căn giữa & ảnh lớn).'
              }
            >
              <AlignCenter className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">
                {isOps ? 'Bố cục Vận hành' : 'Bố cục Chuẩn cũ'}
              </span>
              <span className="sm:hidden">{isOps ? 'Vận hành' : 'Chuẩn cũ'}</span>
            </button>
          )}

          {onToggleGroupByAreaInExport && previewSheet === 'sheet1' && (
            <button
              type="button"
              onClick={onToggleGroupByAreaInExport}
              aria-pressed={useGroupByArea}
              className={`inline-flex items-center gap-1.5 rounded border px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                useGroupByArea
                  ? 'border-violet-600 bg-violet-50 text-violet-800 hover:bg-violet-100 dark:border-violet-500/70 dark:bg-violet-950/60 dark:text-violet-300 dark:hover:bg-violet-900/60'
                  : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800'
              }`}
              title="Tự động xếp các lỗi cùng Khu vực đứng cạnh nhau để gộp ô Khu vực & tô màu theo từng cụm khu vực khi Xem trước / Xuất Excel"
            >
              <Layers className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Gom theo Khu vực</span>
              <span className="sm:hidden">Gom Khu vực</span>
            </button>
          )}

          {onToggleSmartRowSizing && previewSheet === 'sheet1' && (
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

          <button
            type="button"
            onClick={() => setIsFullscreen((prev) => !prev)}
            className="inline-flex items-center gap-1.5 rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800"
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
        </div>
      </div>

      {/* Large Excel Preview Viewport */}
      <div
        ref={viewportRef}
        style={{ touchAction: 'pan-x pan-y' }}
        className={`overflow-auto bg-white p-2 sm:p-4 ${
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
            style={{
              width: `${naturalTableWidth}px`,
              transform: `scale(${effectiveScale})`,
              transformOrigin: 'top left',
            }}
          >
            {previewSheet === 'sheet1' ? (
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
                className={`font-excel w-[1285px] table-fixed border-collapse text-black ${
                  isOps ? 'text-[12.5px]' : 'text-[13px]'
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
                      className="border border-black bg-[#FFF200] px-2 py-2 text-left"
                    >
                      <div className="font-bold">{CHECKLIST_HEADER_TITLE}</div>
                      <div>{CHECKLIST_HEADER_NOTE}</div>
                    </td>
                  </tr>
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
                    <th
                      className={`border border-black px-2 py-1.5 text-center font-bold ${
                        isOps ? 'bg-[#E2E8F0]' : ''
                      }`}
                    >
                      Ghi chú
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {draft.checklist.map((item) => {
                    const catColor = getCategoryColorStyle(item.category);
                    const catHasColor = isOps && Boolean(item.category.trim());
                    return (
                      <tr key={item.id}>
                        <td
                          style={
                            catHasColor
                              ? { backgroundColor: catColor.bgHex, color: catColor.textHex }
                              : undefined
                          }
                          className={`border border-black px-2 py-1.5 font-bold whitespace-pre-wrap ${
                            isOps ? 'text-center align-middle' : 'text-left align-top'
                          }`}
                        >
                          {item.category}
                        </td>
                        <td
                          className={`border border-black px-2 py-1.5 whitespace-pre-wrap ${
                            isOps ? 'text-center align-middle' : 'text-left align-top'
                          }`}
                        >
                          {item.area}
                        </td>
                        <td
                          className={`border border-black px-2 py-1.5 text-left whitespace-pre-wrap ${
                            isOps ? 'align-middle' : 'align-top'
                          }`}
                        >
                          {item.details}
                        </td>
                        <td
                          className={`border border-black px-2 py-1.5 whitespace-pre-wrap ${
                            isOps ? 'text-center align-middle' : 'text-left align-top'
                          }`}
                        >
                          {item.owner}
                        </td>
                        <td
                          className={`border border-black px-2 py-1.5 whitespace-pre-wrap ${
                            isOps ? 'text-center align-middle' : 'text-left align-top'
                          }`}
                        >
                          {item.dueDate}
                        </td>
                        <td
                          className={`border border-black px-2 py-1.5 text-left whitespace-pre-wrap ${
                            isOps ? 'align-middle' : 'align-top'
                          }`}
                        >
                          {item.imageNote}
                        </td>
                        <td
                          className={`border border-black px-2 py-1.5 whitespace-pre-wrap ${
                            isOps ? 'text-center align-middle' : 'text-left align-top'
                          }`}
                        >
                          {item.notes}
                        </td>
                      </tr>
                    );
                  })}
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
            {sheet1TabName}
          </button>
          <button
            type="button"
            onClick={() => setPreviewSheet('sheet2')}
            className={`shrink-0 rounded-t border border-b-0 px-3.5 py-1.5 text-xs font-semibold whitespace-nowrap transition-colors sm:px-4 ${
              previewSheet === 'sheet2'
                ? 'border-slate-300 bg-white text-emerald-700 dark:border-slate-700 dark:bg-slate-900 dark:text-emerald-400'
                : 'border-transparent bg-slate-200/70 text-slate-600 hover:bg-slate-200 dark:bg-slate-900/50 dark:text-slate-400 dark:hover:bg-slate-800'
            }`}
          >
            Lỗi khắc phục khi kiểm tra
          </button>
        </div>

        <span className="hidden pb-1 text-[11px] text-slate-500 sm:inline xl:hidden dark:text-slate-400">
          Ctrl + lăn chuột / chụm 2 ngón để thu phóng
        </span>
      </div>
    </div>
  );
};
