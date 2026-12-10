import ExcelJS from 'exceljs';
import { CHECKLIST_HEADER_NOTE, CHECKLIST_HEADER_TITLE } from '../data/checklistDefaults';
import { getFactoryOption } from '../data/presets';
import { CroppedImage, InspectionReportDraft, ReportLayoutMode } from '../types/report';
import { formatIsoToDdMmYyyy, formatIsoToSheetTabName } from './dateHelpers';
import { ensureExcelCompatibleDataUrl } from './imageHelpers';
import { computeSectionMergeSpans } from './mergeHelpers';
import {
  CLASSIC_EXCEL_ROW_HEIGHT_PX,
  computeSmartRowMetrics,
  getLayoutDimensionConfig,
} from './rowSizing';

const THIN_BORDER: Partial<ExcelJS.Borders> = {
  top: { style: 'thin', color: { argb: 'FF000000' } },
  left: { style: 'thin', color: { argb: 'FF000000' } },
  bottom: { style: 'thin', color: { argb: 'FF000000' } },
  right: { style: 'thin', color: { argb: 'FF000000' } },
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
  fgColor: { argb: 'FFF1F5F9' },
};

const EMU_PER_PX = 9525;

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

    // Use twoCellAnchor (tl + br inside Col F) with native EMU offsets so Desktop Excel,
    // Classic Outlook Attachment Previewer, WPS, and Zalo viewers all render exact dimensions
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
  const layoutMode: ReportLayoutMode = draft.reportLayoutMode === 'classic' ? 'classic' : 'ops';
  const isOps = layoutMode === 'ops';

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
    secRow.height = isOps ? 22 : 17;
    for (let c = 1; c <= 7; c += 1) {
      const cell = secRow.getCell(c);
      cell.font = boldFont;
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

    const sectionStartRow = currentRowNum;
    const mergeSpans = computeSectionMergeSpans(section.rows);
    const useSmartSizing = Boolean(draft.smartRowSizing);

    for (let idx = 0; idx < section.rows.length; idx += 1) {
      const finding = section.rows[idx];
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

      for (let c = 1; c <= 7; c += 1) {
        const cell = excelRow.getCell(c);
        cell.border = THIN_BORDER;
        if (c === 1 || c === 2) {
          cell.font = boldFont;
          cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
        } else {
          cell.font = baseFont;
          cell.alignment = isOps
            ? { horizontal: 'center', vertical: 'middle', wrapText: true }
            : { horizontal: 'left', vertical: 'top', wrapText: true };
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
    for (let idx = 0; idx < section.rows.length; idx += 1) {
      const meta = mergeSpans[idx];
      const rStart = sectionStartRow + idx;
      if (meta.categorySpan > 1) {
        ws1.mergeCells(`A${rStart}:A${rStart + meta.categorySpan - 1}`);
      }
      if (meta.areaSpan > 1) {
        ws1.mergeCells(`B${rStart}:B${rStart + meta.areaSpan - 1}`);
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

  // Row 3+: Checklist rows
  let ws2RowIdx = 3;
  for (const item of draft.checklist) {
    const row = ws2.getRow(ws2RowIdx);
    row.getCell(1).value = item.category;
    row.getCell(2).value = item.area;
    row.getCell(3).value = item.details;
    row.getCell(4).value = item.owner;
    row.getCell(5).value = item.dueDate;
    row.getCell(6).value = item.imageNote;
    row.getCell(7).value = item.notes;

    // Estimate comfortable height for long wrapped lines
    const maxChars = Math.max(item.details.length, item.area.length);
    const estLines = Math.max(1, Math.ceil(maxChars / (isOps ? 40 : 44)));
    row.height = Math.max(isOps ? 24 : 22, estLines * 18 + 6);

    for (let c = 1; c <= 7; c += 1) {
      const cell = row.getCell(c);
      cell.font = c === 1 ? boldFont : baseFont;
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

  const buffer = await wb.xlsx.writeBuffer();
  return buffer as ArrayBuffer;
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
