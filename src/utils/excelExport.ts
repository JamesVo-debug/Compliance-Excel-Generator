import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import {
  CHECKLIST_HEADER_NOTE,
  CHECKLIST_HEADER_TITLE,
  PRE_AUDIT_BADGE_TEXT,
  prepareChecklistItemsForExport,
} from '../data/checklistDefaults';
import { getEffectiveReportLayoutMode, getFactoryOption } from '../data/presets';
import { CroppedImage, InspectionReportDraft, ReportLayoutMode } from '../types/report';
import { formatIsoToDdMmYyyy, formatIsoToSheetTabName } from './dateHelpers';
import { buildDt2FieldWorkbook } from './dt2FieldExport';
import { buildDt2ModernWorkbook } from './dt2ModernExport';
import { ensureExcelCompatibleDataUrl } from './imageHelpers';
import { computeSectionMergeSpans, getSectionRowsForRender } from './mergeHelpers';
import { getAreaBandColorStyle, getCategoryColorStyle } from './reportColors';
import {
  CLASSIC_EXCEL_ROW_HEIGHT_PX,
  computeSmartRowMetrics,
  getLayoutDimensionConfig,
} from './rowSizing';

const THIN_BORDER_SIDE: Partial<ExcelJS.Border> = {
  style: 'thin',
  color: { argb: 'FF000000' },
};

const BAND_DIVIDER_BORDER_SIDE: Partial<ExcelJS.Border> = {
  style: 'medium',
  color: { argb: 'FF64748B' },
};

const THIN_BORDER: Partial<ExcelJS.Borders> = {
  top: THIN_BORDER_SIDE,
  left: THIN_BORDER_SIDE,
  bottom: THIN_BORDER_SIDE,
  right: THIN_BORDER_SIDE,
};

const OPS_TITLE_FILL: ExcelJS.Fill = {
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb: 'FFF1F5F9' },
};

const OPS_META_FILL: ExcelJS.Fill = {
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb: 'FFF8FAFC' },
};

const OPS_HEADER_FILL: ExcelJS.Fill = {
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb: 'FFE2E8F0' },
};

const OPS_SECTION_FILL: ExcelJS.Fill = {
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb: 'FFE2E8F0' },
};

const EMU_PER_PX = 9525;
const EMU_PER_PT = 12700;

export interface SheetGridMetrics {
  getColStartEmu: (col0: number) => number;
  getRowStartEmu: (row0: number) => number;
}

export function parseSheetGridMetrics(sheetXml: string): SheetGridMetrics {
  const defaultRowMatch = sheetXml.match(/defaultRowHeight="([\d.]+)"/i);
  const defaultRowPt = defaultRowMatch ? Number(defaultRowMatch[1]) || 15 : 15;
  const defaultColMatch = sheetXml.match(/defaultColWidth="([\d.]+)"/i);
  const defaultColWidthChars = defaultColMatch ? Number(defaultColMatch[1]) || 8.43 : 8.43;

  const colWidths = new Map<number, number>();
  const colRegex = /<col\b([^>]*)\/>/gi;
  let colMatch: RegExpExecArray | null;
  while ((colMatch = colRegex.exec(sheetXml)) !== null) {
    const attrs = colMatch[1];
    const minM = attrs.match(/\bmin="(\d+)"/i);
    const maxM = attrs.match(/\bmax="(\d+)"/i);
    const widthM = attrs.match(/\bwidth="([\d.]+)"/i);
    if (minM && maxM && widthM) {
      const min = Number(minM[1]);
      const max = Number(maxM[1]);
      const w = Number(widthM[1]);
      if (Number.isFinite(w) && w > 0) {
        for (let c = min; c <= max && c <= 200; c += 1) {
          colWidths.set(c - 1, w);
        }
      }
    }
  }

  const rowHeightsPt = new Map<number, number>();
  const rowRegex = /<row\b([^>]*)>/gi;
  let rowMatch: RegExpExecArray | null;
  while ((rowMatch = rowRegex.exec(sheetXml)) !== null) {
    const attrs = rowMatch[1];
    const rM = attrs.match(/\br="(\d+)"/i);
    const htM = attrs.match(/\bht="([\d.]+)"/i);
    if (rM && htM) {
      const r1 = Number(rM[1]);
      const ht = Number(htM[1]);
      if (r1 >= 1 && Number.isFinite(ht) && ht > 0) {
        rowHeightsPt.set(r1 - 1, ht);
      }
    }
  }

  const colWidthCharsToEmu = (w: number): number => {
    // iOS QuickLook (OfficeImport) renders Excel column widths at ~8px per char unit (+ ~2px cell chrome),
    // matching screenshot measurements across narrow and wide columns cleanly.
    const px = w >= 1 ? Math.round(w * 8 + 2) : Math.round(w * 12);
    return Math.max(EMU_PER_PX, px * EMU_PER_PX);
  };

  return {
    getColStartEmu(col0: number): number {
      let total = 0;
      for (let c = 0; c < col0; c += 1) {
        const w = colWidths.get(c) ?? defaultColWidthChars;
        total += colWidthCharsToEmu(w);
      }
      return total;
    },
    getRowStartEmu(row0: number): number {
      let total = 0;
      for (let r = 0; r < row0; r += 1) {
        const pt = rowHeightsPt.get(r) ?? defaultRowPt;
        total += Math.round(pt * EMU_PER_PT);
      }
      return total;
    },
  };
}

/**
 * Patches ExcelJS's generated .xlsx archive so strict mobile viewers (Zalo Mobile Preview,
 * iOS QuickLook, Android document previewers, LibreOffice) render embedded images reliably:
 * 1) Populates true sheet-global <a:off x="..." y="..."/> and non-zero <a:ext cx="..." cy="..."/>
 *    inside <a:xfrm> (ExcelJS leaves 0,0,0,0, causing iOS QuickLook to stack all images at (0,0)).
 * 2) Normalizes xl/media/*.jpeg -> .jpg across media entries, drawing rels, and [Content_Types].xml.
 * 3) Strips redundant a16:creationId extLst blocks inside <xdr:cNvPr>.
 */
async function patchExcelBufferForMobileViewers(rawBuffer: ArrayBuffer): Promise<ArrayBuffer> {
  const zip = await JSZip.loadAsync(rawBuffer);

  // 1. Normalize .jpeg -> .jpg
  const jpegPaths = Object.keys(zip.files).filter((name) =>
    /^xl\/media\/[^/]+\.jpeg$/i.test(name),
  );
  if (jpegPaths.length > 0) {
    for (const oldPath of jpegPaths) {
      const fileObj = zip.file(oldPath);
      if (!fileObj) continue;
      const bytes = await fileObj.async('uint8array');
      const newPath = oldPath.replace(/\.jpeg$/i, '.jpg');
      zip.file(newPath, bytes);
      zip.remove(oldPath);
    }

    const relsPaths = Object.keys(zip.files).filter((name) =>
      /^xl\/drawings\/_rels\/.*\.rels$/i.test(name),
    );
    for (const relsPath of relsPaths) {
      const relsFile = zip.file(relsPath);
      if (!relsFile) continue;
      const xml = await relsFile.async('string');
      zip.file(relsPath, xml.replace(/(\.\.\/media\/[^"]+)\.jpeg"/gi, '$1.jpg"'));
    }

    const ctFile = zip.file('[Content_Types].xml');
    if (ctFile) {
      const ctXml = await ctFile.async('string');
      zip.file('[Content_Types].xml', ctXml.replace(/Extension="jpeg"/gi, 'Extension="jpg"'));
    }
  }

  // 2. Map each xl/drawings/drawingN.xml back to its worksheet's column/row dimensions
  const drawingToSheetMetrics = new Map<string, SheetGridMetrics>();
  const sheetRelsPaths = Object.keys(zip.files).filter((name) =>
    /^xl\/worksheets\/_rels\/sheet\d+\.xml\.rels$/i.test(name),
  );
  for (const relsPath of sheetRelsPaths) {
    const relsFile = zip.file(relsPath);
    if (!relsFile) continue;
    const relsXml = await relsFile.async('string');
    const targetMatch = relsXml.match(/Target="\.\.\/drawings\/(drawing\d+\.xml)"/i);
    if (!targetMatch) continue;
    const drawingZipPath = `xl/drawings/${targetMatch[1]}`;
    const sheetZipPath = relsPath
      .replace(/^xl\/worksheets\/_rels\//, 'xl/worksheets/')
      .replace(/\.rels$/, '');
    const sheetFile = zip.file(sheetZipPath);
    if (!sheetFile) continue;
    const sheetXml = await sheetFile.async('string');
    drawingToSheetMetrics.set(drawingZipPath, parseSheetGridMetrics(sheetXml));
  }

  // 3. Patch <a:xfrm><a:off x="..." y="..."/><a:ext cx="..." cy="..."/></a:xfrm> inside drawing XML
  const drawingPaths = Object.keys(zip.files).filter((name) =>
    /^xl\/drawings\/drawing\d+\.xml$/i.test(name),
  );
  for (const drawingPath of drawingPaths) {
    const drawingFile = zip.file(drawingPath);
    if (!drawingFile) continue;
    const metrics = drawingToSheetMetrics.get(drawingPath);
    let xml = await drawingFile.async('string');

    xml = xml.replace(
      /<xdr:twoCellAnchor([^>]*)>([\s\S]*?)<\/xdr:twoCellAnchor>/g,
      (_full, attrs: string, inner: string) => {
        const fromMatch = inner.match(
          /<xdr:from>[\s\S]*?<xdr:col>(\d+)<\/xdr:col>[\s\S]*?<xdr:colOff>(\d+)<\/xdr:colOff>[\s\S]*?<xdr:row>(\d+)<\/xdr:row>[\s\S]*?<xdr:rowOff>(\d+)<\/xdr:rowOff>[\s\S]*?<\/xdr:from>/,
        );
        const toMatch = inner.match(
          /<xdr:to>[\s\S]*?<xdr:col>(\d+)<\/xdr:col>[\s\S]*?<xdr:colOff>(\d+)<\/xdr:colOff>[\s\S]*?<xdr:row>(\d+)<\/xdr:row>[\s\S]*?<xdr:rowOff>(\d+)<\/xdr:rowOff>[\s\S]*?<\/xdr:to>/,
        );

        let patchedInner = inner;
        if (fromMatch && toMatch) {
          const fromCol = Number(fromMatch[1]);
          const fromColOff = Number(fromMatch[2]);
          const fromRow = Number(fromMatch[3]);
          const fromRowOff = Number(fromMatch[4]);

          const toCol = Number(toMatch[1]);
          const toColOff = Number(toMatch[2]);
          const toRow = Number(toMatch[3]);
          const toRowOff = Number(toMatch[4]);

          const globalFromX = metrics ? metrics.getColStartEmu(fromCol) + fromColOff : fromColOff;
          const globalFromY = metrics ? metrics.getRowStartEmu(fromRow) + fromRowOff : fromRowOff;
          const globalToX = metrics ? metrics.getColStartEmu(toCol) + toColOff : toColOff;
          const globalToY = metrics ? metrics.getRowStartEmu(toRow) + toRowOff : toRowOff;

          const cx = Math.max(EMU_PER_PX, globalToX - globalFromX);
          const cy = Math.max(EMU_PER_PX, globalToY - globalFromY);

          patchedInner = patchedInner.replace(
            /<a:xfrm>\s*<a:off[^>]*\/>\s*<a:ext[^>]*\/>\s*<\/a:xfrm>/,
            `<a:xfrm><a:off x="${globalFromX}" y="${globalFromY}"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm>`,
          );
        }

        patchedInner = patchedInner.replace(
          /<a:extLst>\s*<a:ext uri="\{FF2B5EF4-FFF2-40B4-BE49-F238E27FC236\}">[\s\S]*?<\/a:ext>\s*<\/a:extLst>/g,
          '',
        );

        return `<xdr:twoCellAnchor${attrs}>${patchedInner}</xdr:twoCellAnchor>`;
      },
    );

    xml = xml.replace(
      /<xdr:oneCellAnchor([^>]*)>([\s\S]*?)<\/xdr:oneCellAnchor>/g,
      (_full, attrs: string, inner: string) => {
        const fromMatch = inner.match(
          /<xdr:from>[\s\S]*?<xdr:col>(\d+)<\/xdr:col>[\s\S]*?<xdr:colOff>(\d+)<\/xdr:colOff>[\s\S]*?<xdr:row>(\d+)<\/xdr:row>[\s\S]*?<xdr:rowOff>(\d+)<\/xdr:rowOff>[\s\S]*?<\/xdr:from>/,
        );
        const extMatch = inner.match(/<xdr:ext\s+cx="(\d+)"\s+cy="(\d+)"\s*\/>/);
        let patchedInner = inner;
        if (extMatch) {
          const fromCol = fromMatch ? Number(fromMatch[1]) : 0;
          const fromColOff = fromMatch ? Number(fromMatch[2]) : 0;
          const fromRow = fromMatch ? Number(fromMatch[3]) : 0;
          const fromRowOff = fromMatch ? Number(fromMatch[4]) : 0;
          const globalFromX = metrics ? metrics.getColStartEmu(fromCol) + fromColOff : fromColOff;
          const globalFromY = metrics ? metrics.getRowStartEmu(fromRow) + fromRowOff : fromRowOff;
          const cx = Math.max(EMU_PER_PX, Number(extMatch[1]));
          const cy = Math.max(EMU_PER_PX, Number(extMatch[2]));
          patchedInner = patchedInner.replace(
            /<a:xfrm>\s*<a:off[^>]*\/>\s*<a:ext[^>]*\/>\s*<\/a:xfrm>/,
            `<a:xfrm><a:off x="${globalFromX}" y="${globalFromY}"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm>`,
          );
        }

        patchedInner = patchedInner.replace(
          /<a:extLst>\s*<a:ext uri="\{FF2B5EF4-FFF2-40B4-BE49-F238E27FC236\}">[\s\S]*?<\/a:ext>\s*<\/a:extLst>/g,
          '',
        );

        return `<xdr:oneCellAnchor${attrs}>${patchedInner}</xdr:oneCellAnchor>`;
      },
    );

    zip.file(drawingPath, xml);
  }

  return (await zip.generateAsync({
    type: 'arraybuffer',
    compression: 'DEFLATE',
  })) as ArrayBuffer;
}

function applyColumnWidths(ws: ExcelJS.Worksheet, layoutMode: ReportLayoutMode) {
  if (layoutMode === 'ops') {
    ws.getColumn(1).width = 15.0; // A: Phân loại
    ws.getColumn(2).width = 18.5; // B: Khu vực
    ws.getColumn(3).width = 37.0; // C: Chi tiết
    ws.getColumn(4).width = 15.0; // D: Người thực hiện
    ws.getColumn(5).width = 14.0; // E: Ngày hoàn thành
    ws.getColumn(6).width = 126.0; // F: Hình ảnh (expanded for larger centered photos)
    ws.getColumn(7).width = 23.5; // G: Ghi chú
    return;
  }

  ws.getColumn(1).width = 17.5; // A: Phân loại
  ws.getColumn(2).width = 22.4; // B: Khu vực
  ws.getColumn(3).width = 42.4; // C: Chi tiết
  ws.getColumn(4).width = 19.1; // D: Người thực hiện
  ws.getColumn(5).width = 19.6; // E: Ngày hoàn thành
  ws.getColumn(6).width = 101.0; // F: Hình ảnh
  ws.getColumn(7).width = 27.1; // G: Ghi chú
}

async function placeImagesInCellF(
  wb: ExcelJS.Workbook,
  ws: ExcelJS.Worksheet,
  excelRowNumber: number,
  images: CroppedImage[],
  rowHeightPx: number = CLASSIC_EXCEL_ROW_HEIGHT_PX,
  maxImgHeightPx: number = CLASSIC_EXCEL_ROW_HEIGHT_PX - 16,
  layoutMode: ReportLayoutMode = 'ops',
): Promise<void> {
  const count = Math.min(images.length, 3);
  if (count === 0) return;

  const isOps = layoutMode === 'ops';
  const dims = getLayoutDimensionConfig(layoutMode);
  const padX = isOps ? 6 : 8;
  const padY = isOps ? 6 : 8;
  const gap = 8;
  const maxH = Math.max(24, Math.min(maxImgHeightPx, rowHeightPx - padY * 2));
  const usableW = dims.excelColFSafeWidthPx - padX * 2;
  const slotMaxW = (usableW - gap * (count - 1)) / count;

  const compatibleImages = await Promise.all(
    images.slice(0, count).map((img) => ensureExcelCompatibleDataUrl(img.dataUrl)),
  );

  const preparedDraws: {
    safeImg: { dataUrl: string; extension: 'jpeg' | 'png' | 'gif' };
    drawW: number;
    drawH: number;
  }[] = [];

  for (let i = 0; i < count; i += 1) {
    const img = images[i];
    const safeImg = compatibleImages[i];
    const naturalW = img.width > 0 ? img.width : 800;
    const naturalH = img.height > 0 ? img.height : 600;

    const scale = Math.min(slotMaxW / naturalW, maxH / naturalH);
    const drawW = Math.max(24, Math.round(naturalW * scale));
    const drawH = Math.max(24, Math.round(naturalH * scale));
    preparedDraws.push({ safeImg, drawW, drawH });
  }

  const totalStripW =
    preparedDraws.reduce((sum, item) => sum + item.drawW, 0) + gap * (preparedDraws.length - 1);

  let cursorX = isOps
    ? Math.max(padX, Math.round((dims.excelColFSafeWidthPx - totalStripW) / 2))
    : padX;
  const rowIndex0 = excelRowNumber - 1;

  for (const item of preparedDraws) {
    const yPx = Math.max(padY, Math.round((rowHeightPx - item.drawH) / 2));

    const imageId = wb.addImage({
      base64: item.safeImg.dataUrl,
      extension: item.safeImg.extension,
    });

    // Use twoCellAnchor (tl + br inside Col F) with native EMU offsets;
    // patchExcelBufferForMobileViewers populates non-zero <a:ext cx cy> afterwards.
    ws.addImage(imageId, {
      tl: {
        nativeCol: 5, // 0-indexed Col F
        nativeColOff: Math.round(cursorX * EMU_PER_PX),
        nativeRow: rowIndex0,
        nativeRowOff: Math.round(yPx * EMU_PER_PX),
      },
      br: {
        nativeCol: 5, // 0-indexed Col F
        nativeColOff: Math.round((cursorX + item.drawW) * EMU_PER_PX),
        nativeRow: rowIndex0,
        nativeRowOff: Math.round((yPx + item.drawH) * EMU_PER_PX),
      },
      editAs: 'oneCell',
    } as unknown as Parameters<ExcelJS.Worksheet['addImage']>[1]);

    cursorX += item.drawW + gap;
  }
}

export async function buildInspectionWorkbook(draft: InspectionReportDraft): Promise<ArrayBuffer> {
  const layoutMode: ReportLayoutMode = getEffectiveReportLayoutMode(draft);
  if (layoutMode === 'dt2_field') {
    return buildDt2FieldWorkbook(draft, patchExcelBufferForMobileViewers);
  }
  if (layoutMode === 'dt2_modern') {
    return buildDt2ModernWorkbook(draft, patchExcelBufferForMobileViewers);
  }

  const isOps = layoutMode === 'ops';
  const useGroupByArea = draft.groupByAreaInExport ?? isOps;

  const baseFont: Partial<ExcelJS.Font> = {
    name: 'Times New Roman',
    size: isOps ? 12 : 13,
    color: { argb: 'FF000000' },
  };

  const boldFont: Partial<ExcelJS.Font> = {
    ...baseFont,
    bold: true,
  };

  const wb = new ExcelJS.Workbook();
  wb.creator = 'Tân Võ (James.vo@dtuniforms.com)';
  wb.lastModifiedBy = 'Tân Võ (James.vo@dtuniforms.com)';
  wb.created = new Date();
  wb.modified = new Date();

  // =========================================================================
  // SHEET 1: Dynamic tab named DD.MM (e.g., 09.11)
  // =========================================================================
  const sheet1Name = formatIsoToSheetTabName(draft.inspectionDateIso);
  const ws1 = wb.addWorksheet(sheet1Name, {
    views: [{ state: 'frozen', ySplit: 3 }],
    pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
  });

  applyColumnWidths(ws1, layoutMode);

  // Row 1: Title merged A1:G1
  ws1.mergeCells('A1:G1');
  const titleRow = ws1.getRow(1);
  titleRow.height = isOps ? 30 : 28;
  for (let c = 1; c <= 7; c += 1) {
    const cell = titleRow.getCell(c);
    cell.border = THIN_BORDER;
    cell.font = { ...baseFont, size: 14, bold: true };
    cell.alignment = { horizontal: 'center', vertical: 'middle' };
    if (isOps) cell.fill = OPS_TITLE_FILL;
  }
  titleRow.getCell(1).value = 'BÁO CÁO KIỂM TRA NHÀ XƯỞNG';

  // Row 2: Metadata
  const factoryLabel = getFactoryOption(draft.factoryId).label;
  const totalIssues = draft.sections.reduce((acc, s) => acc + s.rows.length, 0);
  const totalPhotos = draft.sections.reduce(
    (acc, s) => acc + s.rows.reduce((rAcc, r) => rAcc + r.images.length, 0),
    0,
  );

  const row2 = ws1.getRow(2);
  row2.height = isOps ? 22 : 20;
  row2.getCell(1).value = 'Ngày :';
  row2.getCell(2).value = formatIsoToDdMmYyyy(draft.inspectionDateIso);
  row2.getCell(3).value = `Nhà máy: ${factoryLabel}`;

  if (isOps) {
    ws1.mergeCells('C2:D2');
    ws1.mergeCells('E2:F2');
    row2.getCell(5).value = `Tổng hợp: ${totalIssues} hạng mục · ${totalPhotos} ảnh`;
    for (let c = 1; c <= 6; c += 1) {
      const cell = row2.getCell(c);
      cell.fill = OPS_META_FILL;
      cell.border = THIN_BORDER;
      if (c <= 4) {
        cell.font = boldFont;
      } else {
        cell.font = { ...baseFont, size: 11, italic: true, color: { argb: 'FF334155' } };
      }
      cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    }
  } else {
    for (let c = 1; c <= 7; c += 1) {
      const cell = row2.getCell(c);
      cell.font = c <= 3 ? boldFont : baseFont;
      cell.alignment = { horizontal: c === 1 ? 'center' : 'left', vertical: 'middle' };
      cell.border = THIN_BORDER;
    }
  }

  // Row 3: Column headers A3:F3 + G2:G3 merged vertically
  const row3 = ws1.getRow(3);
  row3.height = isOps ? 24 : 20;
  const headers = [
    'Phân loại',
    'Khu vực',
    'Chi tiết',
    'Người thực hiện',
    'Ngày hoàn thành',
    'Hình ảnh',
    'Ghi chú',
  ];
  for (let c = 1; c <= 7; c += 1) {
    const cell = row3.getCell(c);
    if (c < 7) {
      cell.value = headers[c - 1];
    }
    cell.font = boldFont;
    cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    cell.border = THIN_BORDER;
    if (isOps) cell.fill = OPS_HEADER_FILL;
  }

  ws1.mergeCells('G2:G3');
  const g2Cell = ws1.getCell('G2');
  g2Cell.value = 'Ghi chú';
  g2Cell.font = boldFont;
  g2Cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
  g2Cell.border = THIN_BORDER;
  if (isOps) g2Cell.fill = OPS_HEADER_FILL;
  ws1.getCell('G3').border = THIN_BORDER;

  // Row 4+: Sections and finding rows
  let currentRowNum = 4;

  for (const section of draft.sections) {
    // Section banner row (A:G merged)
    ws1.mergeCells(`A${currentRowNum}:G${currentRowNum}`);
    const secRow = ws1.getRow(currentRowNum);
    secRow.height = isOps ? 23 : 17;
    for (let c = 1; c <= 7; c += 1) {
      const cell = secRow.getCell(c);
      cell.font = isOps ? { ...boldFont, color: { argb: 'FF0F172A' } } : boldFont;
      cell.alignment = {
        horizontal: 'left',
        vertical: 'middle',
        ...(isOps ? { indent: 1 } : {}),
      };
      cell.border = THIN_BORDER;
      if (isOps) cell.fill = OPS_SECTION_FILL;
    }
    secRow.getCell(1).value = section.title.trim() || 'LỖI MỚI';
    currentRowNum += 1;

    if (section.rows.length === 0) continue;

    const renderRows = getSectionRowsForRender(section.rows, useGroupByArea);
    const sectionStartRow = currentRowNum;
    const mergeSpans = computeSectionMergeSpans(renderRows);
    const useSmartSizing = Boolean(draft.smartRowSizing);

    for (let idx = 0; idx < renderRows.length; idx += 1) {
      const finding = renderRows[idx];
      const meta = mergeSpans[idx];
      const metrics = computeSmartRowMetrics(finding, meta, useSmartSizing, layoutMode);
      const excelRow = ws1.getRow(currentRowNum);
      excelRow.height = metrics.excelHeightPt;

      // Populate text values (only set merged top cell value if span >= 1)
      excelRow.getCell(1).value = meta.categorySpan > 0 ? finding.category : null;
      excelRow.getCell(2).value = meta.areaSpan > 0 ? finding.area : null;
      excelRow.getCell(3).value = finding.details;
      excelRow.getCell(4).value = finding.owner;
      excelRow.getCell(5).value = finding.dueDate;
      excelRow.getCell(6).value = '';
      excelRow.getCell(7).value = finding.notes;

      const catColor = getCategoryColorStyle(finding.category);
      const areaColor = getAreaBandColorStyle(meta.areaBandIndex, finding.area);

      for (let c = 1; c <= 7; c += 1) {
        const cell = excelRow.getCell(c);
        cell.border = THIN_BORDER;

        if (c === 1) {
          cell.font = isOps && finding.category.trim()
            ? { ...boldFont, color: { argb: catColor.argbText } }
            : boldFont;
          cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
          if (isOps && finding.category.trim()) {
            cell.fill = {
              type: 'pattern',
              pattern: 'solid',
              fgColor: { argb: catColor.argbBg },
            };
          }
        } else if (c === 2) {
          cell.font = isOps && finding.area.trim()
            ? { ...boldFont, color: { argb: areaColor.argbColBText } }
            : boldFont;
          // Anchor long merged area labels (>=3 rows) to top so they are immediately legible at entry
          cell.alignment = {
            horizontal: 'center',
            vertical: isOps && meta.areaSpan >= 3 ? 'top' : 'middle',
            wrapText: true,
          };
          if (isOps && finding.area.trim()) {
            cell.fill = {
              type: 'pattern',
              pattern: 'solid',
              fgColor: { argb: areaColor.argbColBBg },
            };
          }
        } else {
          cell.font = baseFont;
          cell.alignment = isOps
            ? { horizontal: 'center', vertical: 'middle', wrapText: true }
            : { horizontal: 'left', vertical: 'top', wrapText: true };
          if (isOps && finding.area.trim()) {
            cell.fill = {
              type: 'pattern',
              pattern: 'solid',
              fgColor: { argb: areaColor.argbRowTint },
            };
          }
        }
      }

      // Place 1..3 images side-by-side inside Col F
      if (finding.images.length > 0) {
        await placeImagesInCellF(
          wb,
          ws1,
          currentRowNum,
          finding.images,
          metrics.excelHeightPx,
          metrics.excelMaxImgH,
          layoutMode,
        );
      }

      currentRowNum += 1;
    }

    // Apply vertical merges for Col A (category) and Col B (area)
    for (let idx = 0; idx < renderRows.length; idx += 1) {
      const meta = mergeSpans[idx];
      const rStart = sectionStartRow + idx;
      if (meta.categorySpan > 1) {
        ws1.mergeCells(`A${rStart}:A${rStart + meta.categorySpan - 1}`);
      }
      if (meta.areaSpan > 1) {
        ws1.mergeCells(`B${rStart}:B${rStart + meta.areaSpan - 1}`);
      }
    }

    // Apply clean medium bottom divider between Area groups after merges so merged cells keep sharp dividers
    if (isOps) {
      for (let idx = 0; idx < renderRows.length; idx += 1) {
        const meta = mergeSpans[idx];
        if (!meta.isAreaBandEnd) continue;
        const rNum = sectionStartRow + idx;
        const nextRowMeta = mergeSpans[idx + 1];
        const colAEndsHere = !nextRowMeta || nextRowMeta.categorySpan > 0;
        const row = ws1.getRow(rNum);
        for (let c = colAEndsHere ? 1 : 2; c <= 7; c += 1) {
          const cell = row.getCell(c);
          cell.border = {
            ...cell.border,
            top: cell.border?.top ?? THIN_BORDER_SIDE,
            left: cell.border?.left ?? THIN_BORDER_SIDE,
            right: cell.border?.right ?? THIN_BORDER_SIDE,
            bottom: BAND_DIVIDER_BORDER_SIDE,
          };
        }
      }
    }
  }

  // =========================================================================
  // SHEET 2: Lỗi khắc phục khi kiểm tra
  // =========================================================================
  const ws2 = wb.addWorksheet('Lỗi khắc phục khi kiểm tra', {
    views: [{ state: 'frozen', ySplit: 2 }],
    pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
  });

  applyColumnWidths(ws2, layoutMode);

  // Row 1: Yellow highlighted merged instruction banner A1:G1
  ws2.mergeCells('A1:G1');
  const ws2Banner = ws2.getRow(1);
  ws2Banner.height = 46;
  const yellowFill: ExcelJS.Fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FFFFF200' },
  };
  for (let c = 1; c <= 7; c += 1) {
    const cell = ws2Banner.getCell(c);
    cell.fill = yellowFill;
    cell.border = THIN_BORDER;
    cell.alignment = { horizontal: 'left', vertical: 'middle', wrapText: true };
  }
  ws2Banner.getCell(1).value = {
    richText: [
      { font: { ...baseFont, bold: true }, text: `${CHECKLIST_HEADER_TITLE}\n` },
      { font: baseFont, text: CHECKLIST_HEADER_NOTE },
    ],
  };

  // Row 2: Column Headers
  const ws2Header = ws2.getRow(2);
  ws2Header.height = isOps ? 24 : 22;
  for (let c = 1; c <= 7; c += 1) {
    const cell = ws2Header.getCell(c);
    cell.value = headers[c - 1];
    cell.font = boldFont;
    cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    cell.border = THIN_BORDER;
    if (isOps) cell.fill = OPS_HEADER_FILL;
  }

  // Row 3+: Checklist rows (filtered to auditor-checked items, @ priority pinned at top)
  const exportChecklist = prepareChecklistItemsForExport(draft.checklist);
  let ws2RowIdx = 3;

  if (exportChecklist.length === 0) {
    ws2.mergeCells('A3:G3');
    const emptyRow = ws2.getRow(3);
    emptyRow.height = 28;
    for (let c = 1; c <= 7; c += 1) {
      const cell = emptyRow.getCell(c);
      cell.border = THIN_BORDER;
      cell.font = { ...baseFont, italic: true, color: { argb: 'FF64748B' } };
      cell.alignment = { horizontal: 'center', vertical: 'middle' };
    }
    emptyRow.getCell(1).value =
      '(Chưa chọn mục nào trong danh sách "Lỗi khắc phục khi kiểm tra" để đưa vào báo cáo)';
  } else {
    for (const entry of exportChecklist) {
      const { item, resolvedCategory, isPreAuditPriority } = entry;
      const row = ws2.getRow(ws2RowIdx);
      const effectiveCat = resolvedCategory || item.category;
      row.getCell(1).value = effectiveCat;
      row.getCell(2).value = item.area;
      row.getCell(3).value = isPreAuditPriority
        ? {
            richText: [
              {
                font: { ...boldFont, color: { argb: 'FFB91C1C' } },
                text: `${PRE_AUDIT_BADGE_TEXT} `,
              },
              { font: boldFont, text: item.details },
            ],
          }
        : item.details;
      row.getCell(4).value = item.owner;
      row.getCell(5).value = item.dueDate;
      row.getCell(6).value = item.imageNote;
      row.getCell(7).value = item.notes;

      const maxChars = Math.max(
        item.details.length + (isPreAuditPriority ? PRE_AUDIT_BADGE_TEXT.length + 2 : 0),
        item.area.length,
      );
      const estLines = Math.max(1, Math.ceil(maxChars / (isOps ? 40 : 44)));
      row.height = Math.max(isOps ? 24 : 22, estLines * 18 + 6);

      const catColor = getCategoryColorStyle(effectiveCat);

      for (let c = 1; c <= 7; c += 1) {
        const cell = row.getCell(c);
        cell.font =
          c === 1 && isOps && effectiveCat.trim()
            ? { ...boldFont, color: { argb: catColor.argbText } }
            : c === 1 || isPreAuditPriority
              ? boldFont
              : baseFont;
        if (c === 1 && isOps && effectiveCat.trim()) {
          cell.fill = {
            type: 'pattern',
            pattern: 'solid',
            fgColor: { argb: catColor.argbBg },
          };
        } else if (isPreAuditPriority) {
          cell.fill = {
            type: 'pattern',
            pattern: 'solid',
            fgColor: { argb: 'FFFFF1F2' },
          };
        }
        cell.alignment = isOps
          ? {
              horizontal: c === 3 || c === 6 ? 'left' : 'center',
              vertical: 'middle',
              wrapText: true,
            }
          : {
              horizontal: 'left',
              vertical: 'top',
              wrapText: true,
            };
        cell.border = THIN_BORDER;
      }

      ws2RowIdx += 1;
    }
  }

  const rawBuffer = (await wb.xlsx.writeBuffer()) as ArrayBuffer;
  return patchExcelBufferForMobileViewers(rawBuffer);
}

export function getInspectionExcelFilename(draft: InspectionReportDraft): string {
  const factoryPrefix = getFactoryOption(draft.factoryId).filePrefix;
  return `${factoryPrefix}_Factory Tour_${formatIsoToDdMmYyyy(draft.inspectionDateIso)}.xlsx`;
}

export function triggerExcelDownload(buffer: ArrayBuffer, filename: string): void {
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function downloadInspectionExcelWithResult(
  draft: InspectionReportDraft,
): Promise<{ filename: string; buffer: ArrayBuffer }> {
  const buffer = await buildInspectionWorkbook(draft);
  const filename = getInspectionExcelFilename(draft);
  triggerExcelDownload(buffer, filename);
  return { filename, buffer };
}

export async function downloadInspectionExcel(draft: InspectionReportDraft): Promise<string> {
  const { filename } = await downloadInspectionExcelWithResult(draft);
  return filename;
}
