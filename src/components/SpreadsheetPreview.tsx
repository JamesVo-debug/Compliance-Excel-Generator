import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ClipboardCopy,
  Maximize2,
  Minimize2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { CHECKLIST_HEADER_NOTE, CHECKLIST_HEADER_TITLE } from '../data/checklistDefaults';
import { getFactoryOption } from '../data/presets';
import { InspectionReportDraft } from '../types/report';
import { computeEmailImageBoxDimensions } from '../utils/clipboardExport';
import { formatIsoToDdMmYyyy, formatIsoToSheetTabName } from '../utils/dateHelpers';
import { computeSectionMergeSpans } from '../utils/mergeHelpers';

interface SpreadsheetPreviewProps {
  draft: InspectionReportDraft;
  isCopyingClipboard?: boolean;
  onCopyHtml?: (sheet: 'sheet1' | 'sheet2') => void;
}

const SHEET1_NATURAL_WIDTH = 1585; // sum of colgroup widths (125+160+280+130+135+580+175)
const SHEET2_NATURAL_WIDTH = 1285; // sum of colgroup widths (140+165+360+130+130+210+150)

export const SpreadsheetPreview: React.FC<SpreadsheetPreviewProps> = ({
  draft,
  isCopyingClipboard = false,
  onCopyHtml,
}) => {
  const [previewSheet, setPreviewSheet] = useState<'sheet1' | 'sheet2'>('sheet1');
  const [zoomMode, setZoomMode] = useState<'fit' | number>('fit');
  const [isFullscreen, setIsFullscreen] = useState(false);

  const viewportRef = useRef<HTMLDivElement | null>(null);
  const tableMeasureRef = useRef<HTMLDivElement | null>(null);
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

  useEffect(() => {
    if (!isFullscreen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsFullscreen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isFullscreen]);

  const effectiveScale = useMemo(() => {
    if (zoomMode === 'fit') {
      const fitScale = viewportWidth / naturalTableWidth;
      return Math.max(0.2, Math.min(1, fitScale));
    }
    return zoomMode;
  }, [zoomMode, viewportWidth, naturalTableWidth]);

  const zoomPercent = Math.round(effectiveScale * 100);

  const handleStepZoom = (delta: number) => {
    const base = zoomMode === 'fit' ? effectiveScale : zoomMode;
    const next = Math.max(0.25, Math.min(1.5, Math.round((base + delta) * 20) / 20));
    setZoomMode(next);
  };

  const scaledW = Math.ceil(contentSize.width * effectiveScale);
  const scaledH = Math.ceil(contentSize.height * effectiveScale);

  return (
    <div
      className={
        isFullscreen
          ? 'fixed inset-0 z-50 flex flex-col bg-white dark:bg-slate-900'
          : 'flex flex-col overflow-hidden rounded-lg border border-slate-300 bg-white shadow-xs dark:border-slate-800 dark:bg-slate-900'
      }
    >
      {/* Top Preview Toolbar: Zoom + Fullscreen + Copy HTML */}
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

          {[0.5, 0.75, 1].map((preset) => (
            <button
              key={preset}
              type="button"
              onClick={() => setZoomMode(preset)}
              className={`font-mono-tabular rounded border px-2 py-1 text-xs font-medium transition-colors ${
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
              onClick={() => handleStepZoom(-0.1)}
              className="p-1 text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
              title="Thu nhỏ"
              aria-label="Thu nhỏ"
            >
              <ZoomOut className="h-3.5 w-3.5" />
            </button>
            <span className="font-mono-tabular min-w-[44px] px-1 text-center text-[11px] font-semibold text-slate-700 dark:text-slate-200">
              {zoomPercent}%
            </span>
            <button
              type="button"
              onClick={() => handleStepZoom(0.1)}
              className="p-1 text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
              title="Phóng to"
              aria-label="Phóng to"
            >
              <ZoomIn className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Right Actions: Fullscreen + Copy for Email */}
        <div className="flex items-center gap-1.5 sm:gap-2">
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
              className="inline-flex items-center gap-1.5 rounded bg-slate-900 px-3 py-1.5 text-xs font-semibold whitespace-nowrap text-white hover:bg-slate-800 disabled:opacity-60 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white"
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
              <table className="font-excel w-[1585px] table-fixed border-collapse text-[13px] text-black">
                <colgroup>
                  <col style={{ width: '125px' }} />
                  <col style={{ width: '160px' }} />
                  <col style={{ width: '280px' }} />
                  <col style={{ width: '130px' }} />
                  <col style={{ width: '135px' }} />
                  <col style={{ width: '580px' }} />
                  <col style={{ width: '175px' }} />
                </colgroup>
                <thead>
                  {/* Row 1: Title */}
                  <tr>
                    <th
                      colSpan={7}
                      className="border border-black py-1.5 text-center text-[15px] font-bold tracking-wide"
                    >
                      BÁO CÁO KIỂM TRA NHÀ XƯỞNG
                    </th>
                  </tr>
                  {/* Row 2: Date + vertical Ghi chú */}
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
                  {/* Row 3: Headers */}
                  <tr>
                    <th className="border border-black px-2 py-1 text-center font-bold">
                      Phân loại
                    </th>
                    <th className="border border-black px-2 py-1 text-center font-bold">
                      Khu vực
                    </th>
                    <th className="border border-black px-2 py-1 text-center font-bold">
                      Chi tiết
                    </th>
                    <th className="border border-black px-2 py-1 text-center font-bold">
                      Người thực hiện
                    </th>
                    <th className="border border-black px-2 py-1 text-center font-bold">
                      Ngày hoàn thành
                    </th>
                    <th className="border border-black px-2 py-1 text-center font-bold">
                      Hình ảnh
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {draft.sections.map((section) => {
                    const mergeSpans = computeSectionMergeSpans(section.rows);
                    return (
                      <React.Fragment key={section.id}>
                        <tr>
                          <td
                            colSpan={7}
                            className="border border-black px-2 py-0.5 text-left font-bold"
                          >
                            {section.title.trim() || 'LỖI MỚI'}
                          </td>
                        </tr>
                        {section.rows.length === 0 ? (
                          <tr>
                            <td
                              colSpan={7}
                              className="border border-black px-3 py-6 text-center italic text-slate-500"
                            >
                              (Chưa có dòng lỗi nào trong mục này)
                            </td>
                          </tr>
                        ) : (
                          section.rows.map((row, idx) => {
                            const meta = mergeSpans[idx];
                            return (
                              <tr key={row.id} style={{ height: '215px' }}>
                                {meta.categorySpan > 0 && (
                                  <td
                                    rowSpan={meta.categorySpan}
                                    className="border border-black px-2 py-2 text-center align-middle font-bold whitespace-pre-wrap"
                                  >
                                    {row.category}
                                  </td>
                                )}
                                {meta.areaSpan > 0 && (
                                  <td
                                    rowSpan={meta.areaSpan}
                                    className="border border-black px-2 py-2 text-center align-middle font-bold whitespace-pre-wrap"
                                  >
                                    {row.area}
                                  </td>
                                )}
                                <td className="border border-black px-2 py-2 text-left align-top whitespace-pre-wrap">
                                  {row.details}
                                </td>
                                <td className="border border-black px-2 py-2 text-left align-top whitespace-pre-wrap">
                                  {row.owner}
                                </td>
                                <td className="border border-black px-2 py-2 text-left align-top whitespace-pre-wrap">
                                  {row.dueDate}
                                </td>
                                <td className="border border-black p-1.5 align-middle">
                                  {row.images.length > 0 && (
                                    <table className="border-collapse border-0">
                                      <tbody>
                                        <tr>
                                          {row.images.slice(0, 3).map((img, i, arr) => {
                                            const slotMaxW = Math.floor(
                                              (540 - 6 * (arr.length - 1)) / arr.length,
                                            );
                                            const box = computeEmailImageBoxDimensions(
                                              img,
                                              slotMaxW,
                                              190,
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
                                <td className="border border-black px-2 py-2 text-left align-top whitespace-pre-wrap">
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
              <table className="font-excel w-[1285px] table-fixed border-collapse text-[13px] text-black">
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
                    <th className="border border-black px-2 py-1 text-center font-bold">
                      Phân loại
                    </th>
                    <th className="border border-black px-2 py-1 text-center font-bold">
                      Khu vực
                    </th>
                    <th className="border border-black px-2 py-1 text-center font-bold">
                      Chi tiết
                    </th>
                    <th className="border border-black px-2 py-1 text-center font-bold">
                      Người thực hiện
                    </th>
                    <th className="border border-black px-2 py-1 text-center font-bold">
                      Ngày hoàn thành
                    </th>
                    <th className="border border-black px-2 py-1 text-center font-bold">
                      Hình ảnh
                    </th>
                    <th className="border border-black px-2 py-1 text-center font-bold">
                      Ghi chú
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {draft.checklist.map((item) => (
                    <tr key={item.id}>
                      <td className="border border-black px-2 py-1.5 text-left align-top font-bold whitespace-pre-wrap">
                        {item.category}
                      </td>
                      <td className="border border-black px-2 py-1.5 text-left align-top whitespace-pre-wrap">
                        {item.area}
                      </td>
                      <td className="border border-black px-2 py-1.5 text-left align-top whitespace-pre-wrap">
                        {item.details}
                      </td>
                      <td className="border border-black px-2 py-1.5 text-left align-top whitespace-pre-wrap">
                        {item.owner}
                      </td>
                      <td className="border border-black px-2 py-1.5 text-left align-top whitespace-pre-wrap">
                        {item.dueDate}
                      </td>
                      <td className="border border-black px-2 py-1.5 text-left align-top whitespace-pre-wrap">
                        {item.imageNote}
                      </td>
                      <td className="border border-black px-2 py-1.5 text-left align-top whitespace-pre-wrap">
                        {item.notes}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      </div>

      {/* Bottom Excel-style Worksheet Tabs */}
      <div className="no-scrollbar flex shrink-0 items-center gap-1 overflow-x-auto border-t border-slate-300 bg-slate-100 px-3 pt-1.5 pb-0 sm:px-4 dark:border-slate-800 dark:bg-slate-950">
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
    </div>
  );
};
