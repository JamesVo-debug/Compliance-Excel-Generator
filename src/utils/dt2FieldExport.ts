import ExcelJS from 'exceljs';
import { CHECKLIST_HEADER_NOTE, CHECKLIST_HEADER_TITLE } from '../data/checklistDefaults';
import { getFactoryOption } from '../data/presets';
import { CroppedImage, FindingRow, InspectionReportDraft } from '../types/report';
import { formatIsoToDdMmYyyy, formatIsoToSheetTabName } from './dateHelpers';
import { ensureExcelCompatibleDataUrl } from './imageHelpers';
import { getSectionRowsForRender } from './mergeHelpers';

const EMU_PER_PX = 9525;

const THIN_BLACK_BORDER_SIDE: Partial<ExcelJS.Border> = {
  style: 'thin',
  color: { argb: 'FF000000' },
};

const MEDIUM_BLACK_BORDER_SIDE: Partial<ExcelJS.Border> = {
  style: 'medium',
  color: { argb: 'FF000000' },
};

const THIN_BLACK_BORDER: Partial<ExcelJS.Borders> = {
  top: THIN_BLACK_BORDER_SIDE,
  left: THIN_BLACK_BORDER_SIDE,
  bottom: THIN_BLACK_BORDER_SIDE,
  right: THIN_BLACK_BORDER_SIDE,
};

// Ink-saver monochrome fills (pure white canvas + subtle grayscale headers)
const BW_HEADER_FILL: ExcelJS.Fill = {
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb: 'FFF3F4F6' },
};

const BW_BADGE_FILL: ExcelJS.Fill = {
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb: 'FFE5E7EB' },
};

const BW_WHITE_FILL: ExcelJS.Fill = {
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb: 'FFFFFFFF' },
};

// Sheet 2 A4 Landscape grid: 6 columns summing to ~1080 px (printable A4 landscape width)
const SHEET2_COL_WIDTHS = [14, 24, 36, 24, 24, 28];
const SHEET2_COL_WIDTHS_PX = [103, 173, 257, 173, 173, 201];
const SHEET2_PHOTO_ROW_HEIGHT_PT = 150; // 3 merged rows * 150pt = 450pt (600px, ~80% of A4 page)
const SHEET2_PHOTO_ROW_HEIGHT_PX = (SHEET2_PHOTO_ROW_HEIGHT_PT * 96) / 72; // 200px
export const DT2_PHOTO_CANVAS_WIDTH_PX = 1080;
export const DT2_PHOTO_CANVAS_HEIGHT_PX = Math.round(SHEET2_PHOTO_ROW_HEIGHT_PX * 3); // 600px

export interface Dt2FlattenedFinding {
  index: number; // 1-based
  code: string; // e.g. '#01'
  sectionTitle: string;
  row: FindingRow;
  cardStartRow: number; // 1-based row on Sheet 2
}

export interface Dt2PhotoPlacement {
  image: CroppedImage;
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Computes optimal non-overlapping image placements inside a large A4 canvas
 * so 1, 2, or 3 photos fill as much of the ~80% page frame as possible while
 * preserving exact aspect ratios.
 */
export function computeDt2PhotoPlacements(
  images: CroppedImage[],
  canvasW: number = DT2_PHOTO_CANVAS_WIDTH_PX,
  canvasH: number = DT2_PHOTO_CANVAS_HEIGHT_PX,
  paddingPx = 14,
  gapPx = 12,
): Dt2PhotoPlacement[] {
  const imgs = images.slice(0, 3);
  const count = imgs.length;
  if (count === 0) return [];

  const innerW = Math.max(120, canvasW - paddingPx * 2);
  const innerH = Math.max(120, canvasH - paddingPx * 2);

  const fitBox = (img: CroppedImage, maxW: number, maxH: number) => {
    const natW = img.width > 0 ? img.width : 800;
    const natH = img.height > 0 ? img.height : 600;
    const scale = Math.min(maxW / natW, maxH / natH);
    return {
      width: Math.max(40, Math.round(natW * scale)),
      height: Math.max(40, Math.round(natH * scale)),
    };
  };

  const scorePlacements = (items: Dt2PhotoPlacement[]): number =>
    items.reduce((sum, item) => sum + item.width * item.height, 0);

  if (count === 1) {
    const box = fitBox(imgs[0], innerW, innerH);
    return [
      {
        image: imgs[0],
        x: Math.round((canvasW - box.width) / 2),
        y: Math.round((canvasH - box.height) / 2),
        width: box.width,
        height: box.height,
      },
    ];
  }

  if (count === 2) {
    // Candidate A: 2 side-by-side
    const sideSlotW = (innerW - gapPx) / 2;
    const sideBoxes = imgs.map((im) => fitBox(im, sideSlotW, innerH));
    const sideTotalW = sideBoxes[0].width + gapPx + sideBoxes[1].width;
    let sideX = Math.round((canvasW - sideTotalW) / 2);
    const sidePlacements: Dt2PhotoPlacement[] = sideBoxes.map((b, i) => {
      const p: Dt2PhotoPlacement = {
        image: imgs[i],
        x: sideX,
        y: Math.round((canvasH - b.height) / 2),
        width: b.width,
        height: b.height,
      };
      sideX += b.width + gapPx;
      return p;
    });

    // Candidate B: 2 stacked vertically (better for wide panoramic photos)
    const stackSlotH = (innerH - gapPx) / 2;
    const stackBoxes = imgs.map((im) => fitBox(im, innerW, stackSlotH));
    const stackTotalH = stackBoxes[0].height + gapPx + stackBoxes[1].height;
    let stackY = Math.round((canvasH - stackTotalH) / 2);
    const stackPlacements: Dt2PhotoPlacement[] = stackBoxes.map((b, i) => {
      const p: Dt2PhotoPlacement = {
        image: imgs[i],
        x: Math.round((canvasW - b.width) / 2),
        y: stackY,
        width: b.width,
        height: b.height,
      };
      stackY += b.height + gapPx;
      return p;
    });

    return scorePlacements(stackPlacements) > scorePlacements(sidePlacements)
      ? stackPlacements
      : sidePlacements;
  }

  // Count === 3: compare 3-across vs 2-top + 1-bottom
  const row3SlotW = (innerW - gapPx * 2) / 3;
  const row3Boxes = imgs.map((im) => fitBox(im, row3SlotW, innerH));
  const row3TotalW = row3Boxes.reduce((s, b) => s + b.width, 0) + gapPx * 2;
  let row3X = Math.round((canvasW - row3TotalW) / 2);
  const row3Placements: Dt2PhotoPlacement[] = row3Boxes.map((b, i) => {
    const p: Dt2PhotoPlacement = {
      image: imgs[i],
      x: row3X,
      y: Math.round((canvasH - b.height) / 2),
      width: b.width,
      height: b.height,
    };
    row3X += b.width + gapPx;
    return p;
  });

  // Candidate 2-top + 1-bottom
  const topSlotW = (innerW - gapPx) / 2;
  const halfH = (innerH - gapPx) / 2;
  const topBoxes = [fitBox(imgs[0], topSlotW, halfH), fitBox(imgs[1], topSlotW, halfH)];
  const botBox = fitBox(imgs[2], innerW, halfH);
  const topRowH = Math.max(topBoxes[0].height, topBoxes[1].height);
  const gridTotalH = topRowH + gapPx + botBox.height;
  const startY = Math.round((canvasH - gridTotalH) / 2);
  const topTotalW = topBoxes[0].width + gapPx + topBoxes[1].width;
  let topX = Math.round((canvasW - topTotalW) / 2);

  const gridPlacements: Dt2PhotoPlacement[] = [
    ...topBoxes.map((b, i) => {
      const p: Dt2PhotoPlacement = {
        image: imgs[i],
        x: topX,
        y: startY + Math.round((topRowH - b.height) / 2),
        width: b.width,
        height: b.height,
      };
      topX += b.width + gapPx;
      return p;
    }),
    {
      image: imgs[2],
      x: Math.round((canvasW - botBox.width) / 2),
      y: startY + topRowH + gapPx,
      width: botBox.width,
      height: botBox.height,
    },
  ];

  return scorePlacements(gridPlacements) > scorePlacements(row3Placements)
    ? gridPlacements
    : row3Placements;
}

export function flattenDraftFindingsForDt2(draft: InspectionReportDraft): Dt2FlattenedFinding[] {
  const useGroupByArea = draft.groupByAreaInExport ?? true;
  const result: Dt2FlattenedFinding[] = [];
  let idx = 1;

  for (const section of draft.sections) {
    const sectionTitle = section.title.trim() || 'LỖI MỚI';
    const renderRows = getSectionRowsForRender(section.rows, useGroupByArea);
    for (const row of renderRows) {
      result.push({
        index: idx,
        code: `#${String(idx).padStart(2, '0')}`,
        sectionTitle,
        row,
        cardStartRow: 1 + (idx - 1) * 6,
      });
      idx += 1;
    }
  }

  return result;
}

function resolveSheet2Anchor(xPx: number, yPx: number, photoStartRow1Based: number) {
  let accX = 0;
  let nativeCol = 0;
  let nativeColOffPx = xPx;

  for (let c = 0; c < SHEET2_COL_WIDTHS_PX.length; c += 1) {
    const w = SHEET2_COL_WIDTHS_PX[c];
    if (xPx < accX + w || c === SHEET2_COL_WIDTHS_PX.length - 1) {
      nativeCol = c;
      nativeColOffPx = Math.max(0, xPx - accX);
      break;
    }
    accX += w;
  }

  const rowOffsetIdx = Math.min(2, Math.max(0, Math.floor(yPx / SHEET2_PHOTO_ROW_HEIGHT_PX)));
  const nativeRow = photoStartRow1Based - 1 + rowOffsetIdx;
  const nativeRowOffPx = Math.max(0, yPx - rowOffsetIdx * SHEET2_PHOTO_ROW_HEIGHT_PX);

  return {
    nativeCol,
    nativeColOff: Math.round(nativeColOffPx * EMU_PER_PX),
    nativeRow,
    nativeRowOff: Math.round(nativeRowOffPx * EMU_PER_PX),
  };
}

function estimateIssueTextRowHeightPt(details: string): number {
  const trimmed = details.trim();
  if (!trimmed) return 32;
  const lines = trimmed
    .split(/\r?\n/)
    .reduce((sum, p) => sum + Math.max(1, Math.ceil(p.trim().length / 108)), 0);
  return Math.min(82, Math.max(32, lines * 18 + 12));
}

export async function buildDt2FieldWorkbook(
  draft: InspectionReportDraft,
  patchBuffer: (raw: ArrayBuffer) => Promise<ArrayBuffer>,
): Promise<ArrayBuffer> {
  const baseFont: Partial<ExcelJS.Font> = {
    name: 'Times New Roman',
    size: 11,
    color: { argb: 'FF000000' },
  };
  const boldFont: Partial<ExcelJS.Font> = { ...baseFont, bold: true };

  const wb = new ExcelJS.Workbook();
  wb.creator = 'Tân Võ (James.vo@dtuniforms.com)';
  wb.lastModifiedBy = 'Tân Võ (James.vo@dtuniforms.com)';
  wb.created = new Date();
  wb.modified = new Date();

  const factoryLabel = getFactoryOption(draft.factoryId).label;
  const formattedDate = formatIsoToDdMmYyyy(draft.inspectionDateIso);
  const sheetTabDate = formatIsoToSheetTabName(draft.inspectionDateIso);
  const flattened = flattenDraftFindingsForDt2(draft);
  const totalIssues = flattened.length;
  const totalPhotos = flattened.reduce((acc, item) => acc + item.row.images.length, 0);

  // =========================================================================
  // SHEET 1: Tóm tắt (1-Page B&W Executive Walk-around Summary)
  // =========================================================================
  const summarySheetName = `${sheetTabDate} - Tóm tắt`;
  const photoSheetName = 'Ảnh hiện trường';

  const ws1 = wb.addWorksheet(summarySheetName, {
    views: [{ state: 'frozen', ySplit: 4, showGridLines: true }],
    pageSetup: {
      paperSize: 9, // A4
      orientation: 'landscape',
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: totalIssues <= 22 ? 1 : 0,
      margins: {
        left: 0.3,
        right: 0.3,
        top: 0.35,
        bottom: 0.35,
        header: 0.15,
        footer: 0.15,
      },
    },
    headerFooter: {
      oddFooter: `&L${factoryLabel} · Ngày ${formattedDate}&RTrang &P / &N`,
    },
  });

  ws1.getColumn(1).width = 8.5; // A: Mã (#01)
  ws1.getColumn(2).width = 20.0; // B: Khu vực
  ws1.getColumn(3).width = 14.0; // C: Phân loại
  ws1.getColumn(4).width = 45.0; // D: Chi tiết vấn đề
  ws1.getColumn(5).width = 16.0; // E: Người thực hiện
  ws1.getColumn(6).width = 14.0; // F: Ngày hoàn thành
  ws1.getColumn(7).width = 15.0; // G: Trang ảnh
  ws1.getColumn(8).width = 26.0; // H: Xác nhận tại chỗ / Ghi chú

  // Row 1: Title
  ws1.mergeCells('A1:H1');
  const ws1Title = ws1.getRow(1);
  ws1Title.height = 28;
  for (let c = 1; c <= 8; c += 1) {
    const cell = ws1Title.getCell(c);
    cell.border = THIN_BLACK_BORDER;
    cell.fill = BW_HEADER_FILL;
    cell.font = { ...boldFont, size: 14 };
    cell.alignment = { horizontal: 'center', vertical: 'middle' };
  }
  ws1Title.getCell(1).value = 'BÁO CÁO KIỂM TRA NHÀ XƯỞNG — BẢNG TÓM TẮT HIỆN TRƯỜNG';

  // Row 2: Metadata
  const ws1Meta = ws1.getRow(2);
  ws1Meta.height = 22;
  ws1Meta.getCell(1).value = 'Ngày:';
  ws1Meta.getCell(2).value = formattedDate;
  ws1.mergeCells('C2:D2');
  ws1Meta.getCell(3).value = `Nhà máy: ${factoryLabel}`;
  ws1.mergeCells('E2:F2');
  ws1Meta.getCell(5).value = `Tổng hợp: ${totalIssues} vấn đề · ${totalPhotos} ảnh`;
  ws1.mergeCells('G2:H2');
  ws1Meta.getCell(7).value = 'Người đi kiểm tra: ..........................................';

  for (let c = 1; c <= 8; c += 1) {
    const cell = ws1Meta.getCell(c);
    cell.border = THIN_BLACK_BORDER;
    cell.fill = BW_WHITE_FILL;
    cell.font = c <= 4 ? boldFont : baseFont;
    cell.alignment = { horizontal: c === 1 || c === 2 ? 'center' : 'left', vertical: 'middle' };
  }

  // Row 3: Quick Area Distribution Summary ("Big Picture" at a glance)
  const areaCounts = new Map<string, number>();
  for (const item of flattened) {
    const key = item.row.area.trim() || 'Chưa phân khu vực';
    areaCounts.set(key, (areaCounts.get(key) ?? 0) + 1);
  }
  const areaSummaryText =
    areaCounts.size > 0
      ? `Phân bổ theo khu vực: ${Array.from(areaCounts.entries())
          .map(([k, v]) => `${k} (${v})`)
          .join('  ·  ')}`
      : 'Phân bổ theo khu vực: (Chưa có dữ liệu)';

  ws1.mergeCells('A3:H3');
  const ws1AreaRow = ws1.getRow(3);
  ws1AreaRow.height = areaSummaryText.length > 110 ? 30 : 21;
  for (let c = 1; c <= 8; c += 1) {
    const cell = ws1AreaRow.getCell(c);
    cell.border = THIN_BLACK_BORDER;
    cell.fill = BW_WHITE_FILL;
    cell.font = { ...baseFont, size: 10.5, italic: true };
    cell.alignment = { horizontal: 'left', vertical: 'middle', wrapText: true };
  }
  ws1AreaRow.getCell(1).value = areaSummaryText;

  // Row 4: Table Headers
  const ws1Headers = [
    'Mã',
    'Khu vực',
    'Phân loại',
    'Chi tiết',
    'Người thực hiện',
    'Ngày hoàn thành',
    'Trang ảnh',
    'Kiểm tra tại chỗ / Ghi chú',
  ];
  const ws1HeaderRow = ws1.getRow(4);
  ws1HeaderRow.height = 24;
  for (let c = 1; c <= 8; c += 1) {
    const cell = ws1HeaderRow.getCell(c);
    cell.value = ws1Headers[c - 1];
    cell.border = THIN_BLACK_BORDER;
    cell.fill = BW_HEADER_FILL;
    cell.font = boldFont;
    cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
  }

  // Row 5+: Grouped by section
  let ws1RowNum = 5;
  let globalIdx = 0;
  const useGroupByArea = draft.groupByAreaInExport ?? true;

  for (const section of draft.sections) {
    const secTitle = section.title.trim() || 'LỖI MỚI';
    ws1.mergeCells(`A${ws1RowNum}:H${ws1RowNum}`);
    const secRow = ws1.getRow(ws1RowNum);
    secRow.height = 21;
    for (let c = 1; c <= 8; c += 1) {
      const cell = secRow.getCell(c);
      cell.border = THIN_BLACK_BORDER;
      cell.fill = BW_BADGE_FILL;
      cell.font = boldFont;
      cell.alignment = { horizontal: 'left', vertical: 'middle', indent: 1 };
    }
    secRow.getCell(1).value = secTitle;
    ws1RowNum += 1;

    const renderRows = getSectionRowsForRender(section.rows, useGroupByArea);
    if (renderRows.length === 0) {
      ws1.mergeCells(`A${ws1RowNum}:H${ws1RowNum}`);
      const emptyRow = ws1.getRow(ws1RowNum);
      emptyRow.height = 22;
      for (let c = 1; c <= 8; c += 1) {
        const cell = emptyRow.getCell(c);
        cell.border = THIN_BLACK_BORDER;
        cell.fill = BW_WHITE_FILL;
        cell.font = { ...baseFont, italic: true };
        cell.alignment = { horizontal: 'center', vertical: 'middle' };
      }
      emptyRow.getCell(1).value = '(Chưa có dòng lỗi nào trong mục này)';
      ws1RowNum += 1;
      continue;
    }

    for (const r of renderRows) {
      const item = flattened[globalIdx];
      globalIdx += 1;
      const row = ws1.getRow(ws1RowNum);
      const detailLines = Math.max(1, Math.ceil((r.details.trim().length || 1) / 42));
      const noteLines = Math.max(1, Math.ceil((r.notes.trim().length || 1) / 24));
      row.height = Math.max(24, Math.max(detailLines, noteLines) * 16 + 8);

      row.getCell(1).value = item.code;
      row.getCell(2).value = r.area;
      row.getCell(3).value = r.category;
      row.getCell(4).value = r.details;
      row.getCell(5).value = r.owner;
      row.getCell(6).value = r.dueDate;
      row.getCell(7).value = {
        text: `Trang ${item.index} (${r.images.length} ảnh) →`,
        hyperlink: `#'${photoSheetName}'!A${item.cardStartRow}`,
      };
      row.getCell(8).value = r.notes.trim() ? `[  ] Đạt · ${r.notes.trim()}` : '[  ] Đạt   |   [  ] Chưa';

      for (let c = 1; c <= 8; c += 1) {
        const cell = row.getCell(c);
        cell.border = THIN_BLACK_BORDER;
        cell.fill = BW_WHITE_FILL;
        cell.font =
          c === 1 || c === 2
            ? boldFont
            : c === 7
              ? { ...baseFont, underline: true }
              : baseFont;
        cell.alignment = {
          horizontal: c === 4 || c === 8 ? 'left' : 'center',
          vertical: 'middle',
          wrapText: true,
        };
      }

      ws1RowNum += 1;
    }
  }

  // =========================================================================
  // SHEET 2: Ảnh hiện trường (1 Finding = 1 Dedicated A4 Landscape Page, ~80% Photo)
  // =========================================================================
  const ws2 = wb.addWorksheet(photoSheetName, {
    views: [{ showGridLines: true }],
    pageSetup: {
      paperSize: 9, // A4
      orientation: 'landscape',
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      margins: {
        left: 0.25,
        right: 0.25,
        top: 0.25,
        bottom: 0.25,
        header: 0.12,
        footer: 0.12,
      },
    },
    headerFooter: {
      oddFooter: `&L${factoryLabel} · Ngày ${formattedDate}&RTrang &P / &N`,
    },
  });

  for (let c = 0; c < SHEET2_COL_WIDTHS.length; c += 1) {
    ws2.getColumn(c + 1).width = SHEET2_COL_WIDTHS[c];
  }

  if (flattened.length === 0) {
    ws2.mergeCells('A1:F6');
    const emptyCell = ws2.getCell('A1');
    emptyCell.value = 'Chưa có lỗi nào để hiển thị trang ảnh hiện trường.';
    emptyCell.font = { ...boldFont, size: 13 };
    emptyCell.alignment = { horizontal: 'center', vertical: 'middle' };
    emptyCell.border = THIN_BLACK_BORDER;
  } else {
    for (let i = 0; i < flattened.length; i += 1) {
      const item = flattened[i];
      const rStart = item.cardStartRow;
      const rMeta = rStart;
      const rDetails = rStart + 1;
      const rPhoto1 = rStart + 2;
      const rPhoto2 = rStart + 3;
      const rPhoto3 = rStart + 4;
      const rFooter = rStart + 5;

      // Row 1: Compact Identity Header Strip
      const metaRow = ws2.getRow(rMeta);
      metaRow.height = 25;
      metaRow.getCell(1).value = `${item.code} / ${String(totalIssues).padStart(2, '0')}`;
      metaRow.getCell(2).value = `Mục: ${item.sectionTitle}`;
      metaRow.getCell(3).value = `KHU VỰC: ${item.row.area.trim() || '(Chưa chọn)'}`;
      metaRow.getCell(4).value = `Loại: ${item.row.category.trim() || '—'}`;
      metaRow.getCell(5).value = `Phụ trách: ${item.row.owner.trim() || '............'}`;
      metaRow.getCell(6).value = `Hạn: ${item.row.dueDate.trim() || '.../...'} · ${formattedDate}`;

      for (let c = 1; c <= 6; c += 1) {
        const cell = metaRow.getCell(c);
        cell.fill = c === 1 ? BW_BADGE_FILL : BW_HEADER_FILL;
        cell.border = {
          top: MEDIUM_BLACK_BORDER_SIDE,
          left: THIN_BLACK_BORDER_SIDE,
          bottom: THIN_BLACK_BORDER_SIDE,
          right: THIN_BLACK_BORDER_SIDE,
        };
        cell.font = c === 1 ? { ...boldFont, size: 13 } : c <= 4 ? boldFont : { ...baseFont, size: 10.5 };
        cell.alignment = {
          horizontal: c === 1 || c === 4 || c === 6 ? 'center' : 'left',
          vertical: 'middle',
          wrapText: true,
        };
      }

      // Row 2: Issue Description Strip (A:F merged)
      ws2.mergeCells(`A${rDetails}:F${rDetails}`);
      const detailsRow = ws2.getRow(rDetails);
      detailsRow.height = estimateIssueTextRowHeightPt(item.row.details);
      for (let c = 1; c <= 6; c += 1) {
        const cell = detailsRow.getCell(c);
        cell.fill = BW_WHITE_FILL;
        cell.border = THIN_BLACK_BORDER;
        cell.alignment = { horizontal: 'left', vertical: 'middle', wrapText: true, indent: 1 };
      }
      detailsRow.getCell(1).value = {
        richText: [
          { font: { ...boldFont, size: 12 }, text: 'VẤN ĐỀ: ' },
          {
            font: { ...baseFont, size: 12.5, bold: true },
            text: item.row.details.trim() || '(Chưa nhập mô tả chi tiết)',
          },
        ],
      };

      // Rows 3-5: 80% A4 Hero Photo Zone (3 merged rows * 150pt = 450pt / 600px)
      for (const rNum of [rPhoto1, rPhoto2, rPhoto3]) {
        const pRow = ws2.getRow(rNum);
        pRow.height = SHEET2_PHOTO_ROW_HEIGHT_PT;
        for (let c = 1; c <= 6; c += 1) {
          const cell = pRow.getCell(c);
          cell.fill = BW_WHITE_FILL;
          cell.border = THIN_BLACK_BORDER;
        }
      }
      ws2.mergeCells(`A${rPhoto1}:F${rPhoto3}`);

      const photoCell = ws2.getCell(`A${rPhoto1}`);
      if (item.row.images.length === 0) {
        photoCell.value =
          '(Chưa có ảnh hiện trường — Dùng khung trắng này để vẽ sơ đồ hoặc ghi chú trực tiếp khi đi kiểm tra)';
        photoCell.font = { ...baseFont, size: 12, italic: true, color: { argb: 'FF64748B' } };
        photoCell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
      } else {
        const placements = computeDt2PhotoPlacements(
          item.row.images,
          DT2_PHOTO_CANVAS_WIDTH_PX,
          DT2_PHOTO_CANVAS_HEIGHT_PX,
          14,
          12,
        );
        const compatible = await Promise.all(
          placements.map((p) => ensureExcelCompatibleDataUrl(p.image.dataUrl)),
        );

        for (let pIdx = 0; pIdx < placements.length; pIdx += 1) {
          const pl = placements[pIdx];
          const safe = compatible[pIdx];
          const imageId = wb.addImage({
            base64: safe.dataUrl,
            extension: safe.extension,
          });
          const tl = resolveSheet2Anchor(pl.x, pl.y, rPhoto1);
          ws2.addImage(imageId, {
            tl,
            ext: { width: pl.width, height: pl.height },
            editAs: 'oneCell',
          } as unknown as Parameters<ExcelJS.Worksheet['addImage']>[1]);
        }
      }

      // Row 6: Field Markup & Sign-off Box
      ws2.mergeCells(`A${rFooter}:D${rFooter}`);
      ws2.mergeCells(`E${rFooter}:F${rFooter}`);
      const footerRow = ws2.getRow(rFooter);
      footerRow.height = 44;

      for (let c = 1; c <= 6; c += 1) {
        const cell = footerRow.getCell(c);
        cell.fill = BW_WHITE_FILL;
        cell.border = {
          top: THIN_BLACK_BORDER_SIDE,
          left: THIN_BLACK_BORDER_SIDE,
          bottom: MEDIUM_BLACK_BORDER_SIDE,
          right: THIN_BLACK_BORDER_SIDE,
        };
      }

      const notesCell = footerRow.getCell(1);
      notesCell.alignment = { horizontal: 'left', vertical: 'top', wrapText: true };
      notesCell.value = {
        richText: [
          { font: { ...boldFont, size: 10.5 }, text: 'Ghi chú hiện trường / Khoanh vùng xử lý: ' },
          {
            font: { ...baseFont, size: 11 },
            text: item.row.notes.trim() || '',
          },
        ],
      };

      const signCell = footerRow.getCell(5);
      signCell.alignment = { horizontal: 'left', vertical: 'middle', wrapText: true };
      signCell.font = { ...boldFont, size: 10.5 };
      signCell.value = '[  ] Đạt (Đã xử lý)    [  ] Chưa đạt\nNgười kiểm tra / Ký: .......................';

      // Explicit A4 page break after each finding card (except the last)
      if (i < flattened.length - 1) {
        footerRow.addPageBreak();
      }
    }
  }

  // =========================================================================
  // SHEET 3: Lỗi khắc phục khi kiểm tra (B&W Ink-Saver Edition)
  // =========================================================================
  const ws3 = wb.addWorksheet('Lỗi khắc phục khi kiểm tra', {
    views: [{ state: 'frozen', ySplit: 2, showGridLines: true }],
    pageSetup: {
      paperSize: 9,
      orientation: 'landscape',
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      margins: {
        left: 0.3,
        right: 0.3,
        top: 0.35,
        bottom: 0.35,
        header: 0.15,
        footer: 0.15,
      },
    },
  });

  ws3.getColumn(1).width = 15.0;
  ws3.getColumn(2).width = 19.0;
  ws3.getColumn(3).width = 40.0;
  ws3.getColumn(4).width = 16.0;
  ws3.getColumn(5).width = 15.0;
  ws3.getColumn(6).width = 26.0;
  ws3.getColumn(7).width = 22.0;

  ws3.mergeCells('A1:G1');
  const ws3Banner = ws3.getRow(1);
  ws3Banner.height = 44;
  for (let c = 1; c <= 7; c += 1) {
    const cell = ws3Banner.getCell(c);
    cell.fill = BW_HEADER_FILL;
    cell.border = THIN_BLACK_BORDER;
    cell.alignment = { horizontal: 'left', vertical: 'middle', wrapText: true };
  }
  ws3Banner.getCell(1).value = {
    richText: [
      { font: boldFont, text: `${CHECKLIST_HEADER_TITLE}\n` },
      { font: baseFont, text: CHECKLIST_HEADER_NOTE },
    ],
  };

  const ws3Headers = [
    'Phân loại',
    'Khu vực',
    'Chi tiết',
    'Người thực hiện',
    'Ngày hoàn thành',
    'Hình ảnh',
    'Ghi chú',
  ];
  const ws3Header = ws3.getRow(2);
  ws3Header.height = 24;
  for (let c = 1; c <= 7; c += 1) {
    const cell = ws3Header.getCell(c);
    cell.value = ws3Headers[c - 1];
    cell.font = boldFont;
    cell.fill = BW_BADGE_FILL;
    cell.border = THIN_BLACK_BORDER;
    cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
  }

  let ws3RowIdx = 3;
  for (const item of draft.checklist) {
    const row = ws3.getRow(ws3RowIdx);
    row.getCell(1).value = item.category;
    row.getCell(2).value = item.area;
    row.getCell(3).value = item.details;
    row.getCell(4).value = item.owner;
    row.getCell(5).value = item.dueDate;
    row.getCell(6).value = item.imageNote;
    row.getCell(7).value = item.notes;

    const maxChars = Math.max(item.details.length, item.area.length);
    const estLines = Math.max(1, Math.ceil(maxChars / 40));
    row.height = Math.max(22, estLines * 17 + 6);

    for (let c = 1; c <= 7; c += 1) {
      const cell = row.getCell(c);
      cell.font = c === 1 ? boldFont : baseFont;
      cell.fill = BW_WHITE_FILL;
      cell.border = THIN_BLACK_BORDER;
      cell.alignment = {
        horizontal: c === 3 || c === 6 ? 'left' : 'center',
        vertical: 'middle',
        wrapText: true,
      };
    }

    ws3RowIdx += 1;
  }

  const rawBuffer = (await wb.xlsx.writeBuffer()) as ArrayBuffer;
  return patchBuffer(rawBuffer);
}
