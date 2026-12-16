import ExcelJS from 'exceljs';
import {
  CHECKLIST_HEADER_NOTE,
  CHECKLIST_HEADER_TITLE,
  PRE_AUDIT_BADGE_TEXT,
  prepareChecklistItemsForExport,
} from '../data/checklistDefaults';
import {
  ALL_SEMANTIC_ZONE_GROUPS,
  classifyAreaZoneGroup,
  ZoneGroupClassification,
} from '../data/factoryZones';
import {
  getEffectiveDt2PhotoOrientation,
  getEffectiveDt2Sheet2OrderMode,
  getFactoryOption,
} from '../data/presets';
import {
  CroppedImage,
  Dt2PhotoOrientation,
  FindingRow,
  InspectionReportDraft,
} from '../types/report';
import { formatIsoToDdMmYyyy, formatIsoToSheetTabName } from './dateHelpers';
import { tryExcelImage } from './imageHelpers';
import {
  letScreenUpdate,
  makeWorkbookSafe,
  photoSkippedNotice,
  unreadablePhotoText,
  WorkbookBuildOptions,
} from './workbookSafety';
import { getSectionRowsForRender } from './mergeHelpers';
import { getZoneGroupVisualStyle } from './reportColors';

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

const PRIORITY_ROW_FILL: ExcelJS.Fill = {
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb: 'FFFFF1F2' },
};

export interface Dt2Sheet2Geometry {
  orientation: Dt2PhotoOrientation;
  colWidths: number[];
  colWidthsPx: number[];
  photoRowHeightPt: number;
  photoRowHeightPx: number;
  canvasWidthPx: number;
  canvasHeightPx: number;
}

export function getDt2Sheet2Geometry(
  orientation: Dt2PhotoOrientation = 'portrait',
): Dt2Sheet2Geometry {
  if (orientation === 'landscape') {
    const colWidths = [14, 24, 36, 24, 24, 28];
    const colWidthsPx = [103, 173, 257, 173, 173, 201]; // sum = 1080px
    const photoRowHeightPt = 150;
    const photoRowHeightPx = (photoRowHeightPt * 96) / 72; // 200px
    return {
      orientation: 'landscape',
      colWidths,
      colWidthsPx,
      photoRowHeightPt,
      photoRowHeightPx,
      canvasWidthPx: 1080,
      canvasHeightPx: Math.round(photoRowHeightPx * 3), // 600px
    };
  }

  // Default A4 Portrait: 6 columns summing to 760px, 3 photo rows * 195pt = 780px
  const colWidths = [11.5, 17.5, 24, 16, 16, 20];
  const colWidthsPx = [85, 125, 170, 115, 115, 150]; // sum = 760px
  const photoRowHeightPt = 195;
  const photoRowHeightPx = (photoRowHeightPt * 96) / 72; // 260px
  return {
    orientation: 'portrait',
    colWidths,
    colWidthsPx,
    photoRowHeightPt,
    photoRowHeightPx,
    canvasWidthPx: 760,
    canvasHeightPx: Math.round(photoRowHeightPx * 3), // 780px
  };
}

// Legacy exports kept for backwards compatibility
export const DT2_PHOTO_CANVAS_WIDTH_PX = 1080;
export const DT2_PHOTO_CANVAS_HEIGHT_PX = 600;

export interface Dt2FlattenedFinding {
  index: number; // 1-based Sheet 1 order
  code: string; // e.g. '#01'
  sheet2Page: number; // 1-based Sheet 2 printed page order (clustered globally by Area when enabled)
  sectionTitle: string;
  row: FindingRow;
  zoneGroup: ZoneGroupClassification;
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

export function computeDt2AreaMergeSpans(
  rows: FindingRow[],
): Array<{ areaSpan: number }> {
  const spans = rows.map(() => ({ areaSpan: 1 }));
  let i = 0;
  while (i < rows.length) {
    const areaKey = rows[i].area.trim().toLowerCase();
    if (!areaKey) {
      i += 1;
      continue;
    }
    let j = i + 1;
    while (j < rows.length && rows[j].area.trim().toLowerCase() === areaKey) {
      j += 1;
    }
    const span = j - i;
    spans[i] = { areaSpan: span };
    for (let k = i + 1; k < j; k += 1) {
      spans[k] = { areaSpan: 0 };
    }
    i = j;
  }
  return spans;
}

export function flattenDraftFindingsForDt2(
  draft: InspectionReportDraft,
  rowsPerCard = 6,
): Dt2FlattenedFinding[] {
  const useGroupByArea = draft.groupByAreaInExport ?? true;
  const sheet2OrderMode = getEffectiveDt2Sheet2OrderMode(draft);
  const result: Dt2FlattenedFinding[] = [];
  let idx = 1;

  for (const section of draft.sections) {
    const sectionTitle = section.title.trim() || 'LỖI MỚI';
    const renderRows = getSectionRowsForRender(section.rows, useGroupByArea);
    for (const row of renderRows) {
      result.push({
        index: idx,
        code: String(idx).padStart(2, '0'),
        sheet2Page: idx,
        sectionTitle,
        row,
        zoneGroup: classifyAreaZoneGroup(row.area, draft.factoryId),
        cardStartRow: 1 + (idx - 1) * rowsPerCard,
      });
      idx += 1;
    }
  }

  if (sheet2OrderMode === 'auto_area' && result.length > 1) {
    // Cluster all A4 photo pages globally by Area across sections (grouped by Zone Group order)
    // so printed sheets for each Khu vực stay consecutive for easy hand-off to supervisors.
    const areaBuckets = new Map<string, Dt2FlattenedFinding[]>();
    for (const item of result) {
      const key = item.row.area.trim().toLowerCase();
      const bucket = areaBuckets.get(key) ?? [];
      bucket.push(item);
      areaBuckets.set(key, bucket);
    }

    const sortedKeys = Array.from(areaBuckets.keys()).sort((a, b) => {
      if (a === '' && b !== '') return 1;
      if (b === '' && a !== '') return -1;
      const firstA = areaBuckets.get(a)![0];
      const firstB = areaBuckets.get(b)![0];
      if (firstA.zoneGroup.sortOrder !== firstB.zoneGroup.sortOrder) {
        return firstA.zoneGroup.sortOrder - firstB.zoneGroup.sortOrder;
      }
      return firstA.index - firstB.index;
    });

    let pageNum = 1;
    for (const key of sortedKeys) {
      const bucket = areaBuckets.get(key)!;
      for (const item of bucket) {
        item.sheet2Page = pageNum;
        item.cardStartRow = 1 + (pageNum - 1) * rowsPerCard;
        pageNum += 1;
      }
    }
  }

  return result;
}

export function orderDt2FindingsForSheet2(
  flattened: Dt2FlattenedFinding[],
): Dt2FlattenedFinding[] {
  return [...flattened].sort((a, b) => a.sheet2Page - b.sheet2Page);
}

export function resolveDt2Sheet2Anchor(
  xPx: number,
  yPx: number,
  photoStartRow1Based: number,
  geometry: Dt2Sheet2Geometry,
) {
  let accX = 0;
  let nativeCol = 0;
  let nativeColOffPx = xPx;

  for (let c = 0; c < geometry.colWidthsPx.length; c += 1) {
    const w = geometry.colWidthsPx[c];
    if (xPx < accX + w || c === geometry.colWidthsPx.length - 1) {
      nativeCol = c;
      nativeColOffPx = Math.max(0, xPx - accX);
      break;
    }
    accX += w;
  }

  const rowOffsetIdx = Math.min(2, Math.max(0, Math.floor(yPx / geometry.photoRowHeightPx)));
  const nativeRow = photoStartRow1Based - 1 + rowOffsetIdx;
  const nativeRowOffPx = Math.max(0, yPx - rowOffsetIdx * geometry.photoRowHeightPx);

  return {
    nativeCol,
    nativeColOff: Math.round(nativeColOffPx * EMU_PER_PX),
    nativeRow,
    nativeRowOff: Math.round(nativeRowOffPx * EMU_PER_PX),
  };
}

function estimateIssueTextRowHeightPt(details: string, isPortrait: boolean): number {
  const trimmed = details.trim();
  if (!trimmed) return 32;
  const charsPerLine = isPortrait ? 76 : 108;
  const lines = trimmed
    .split(/\r?\n/)
    .reduce((sum, p) => sum + Math.max(1, Math.ceil(p.trim().length / charsPerLine)), 0);
  return Math.min(86, Math.max(32, lines * 18 + 12));
}

export async function buildDt2FieldWorkbook(
  draft: InspectionReportDraft,
  patchBuffer: (raw: ArrayBuffer) => Promise<ArrayBuffer>,
  options: WorkbookBuildOptions = {},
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
  const orientation = getEffectiveDt2PhotoOrientation(draft);
  const geometry = getDt2Sheet2Geometry(orientation);
  const useInkSaver = Boolean(draft.dt2InkSaverImages);

  const flattened = flattenDraftFindingsForDt2(draft, 6);
  const sheet2Items = orderDt2FindingsForSheet2(flattened);
  const totalIssues = flattened.length;
  const totalPhotos = flattened.reduce((acc, item) => acc + item.row.images.length, 0);

  // =========================================================================
  // SHEET 1: Tóm tắt (Walk-around Summary with Zone Group Color Coding)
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

  ws1.getColumn(1).width = 7.5; // A: Mã (01, 02)
  ws1.getColumn(2).width = 22.0; // B: Khu vực (merged + color-coded)
  ws1.getColumn(3).width = 14.0; // C: Phân loại
  ws1.getColumn(4).width = 44.0; // D: Chi tiết
  ws1.getColumn(5).width = 10.0; // E: Ảnh (Trang 1, Trang 2...)
  ws1.getColumn(6).width = 56.0; // F: Ghi chú & trạng thái hoàn thành

  // Row 1: Title
  ws1.mergeCells('A1:F1');
  const ws1Title = ws1.getRow(1);
  ws1Title.height = 28;
  for (let c = 1; c <= 6; c += 1) {
    const cell = ws1Title.getCell(c);
    cell.border = THIN_BLACK_BORDER;
    cell.fill = BW_HEADER_FILL;
    cell.font = { ...boldFont, size: 14 };
    cell.alignment = { horizontal: 'center', vertical: 'middle' };
  }
  ws1Title.getCell(1).value = 'BÁO CÁO KIỂM TRA NHÀ XƯỞNG — BẢNG TÓM TẮT';

  // Row 2: Metadata
  const ws1Meta = ws1.getRow(2);
  ws1Meta.height = 22;
  ws1Meta.getCell(1).value = 'Ngày:';
  ws1Meta.getCell(2).value = formattedDate;
  ws1.mergeCells('C2:D2');
  ws1Meta.getCell(3).value = `Nhà máy: ${factoryLabel}`;
  ws1.mergeCells('E2:F2');
  ws1Meta.getCell(5).value = `Tổng hợp: ${totalIssues} hạng mục · ${totalPhotos} ảnh · Khổ ảnh: ${orientation === 'portrait' ? 'A4 Dọc' : 'A4 Ngang'}`;

  for (let c = 1; c <= 6; c += 1) {
    const cell = ws1Meta.getCell(c);
    cell.border = THIN_BLACK_BORDER;
    cell.fill = BW_WHITE_FILL;
    cell.font = c <= 4 ? boldFont : baseFont;
    cell.alignment = { horizontal: c === 1 || c === 2 ? 'center' : 'left', vertical: 'middle' };
  }

  // Row 3: Zone Group Color Legend & Area Distribution
  const zoneGroupCounts = new Map<string, number>();
  const areaCounts = new Map<string, number>();
  for (const item of flattened) {
    zoneGroupCounts.set(item.zoneGroup.id, (zoneGroupCounts.get(item.zoneGroup.id) ?? 0) + 1);
    const key = item.row.area.trim() || 'Chưa phân khu vực';
    areaCounts.set(key, (areaCounts.get(key) ?? 0) + 1);
  }

  const ws1AreaRow = ws1.getRow(3);
  ws1AreaRow.height = 24;
  for (let idx = 0; idx < ALL_SEMANTIC_ZONE_GROUPS.length; idx += 1) {
    const grp = ALL_SEMANTIC_ZONE_GROUPS[idx];
    const zStyle = getZoneGroupVisualStyle(grp.id);
    const count = zoneGroupCounts.get(grp.id) ?? 0;
    const cell = ws1AreaRow.getCell(idx + 1);
    cell.value = `${grp.shortLabel}${count > 0 ? ` (${count})` : ''}`;
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: zStyle.argbBg } };
    cell.font = { ...boldFont, size: 9.5, color: { argb: zStyle.argbText } };
    cell.border = THIN_BLACK_BORDER;
    cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
  }
  const areaSummaryText =
    areaCounts.size > 0
      ? `Khu vực: ${Array.from(areaCounts.entries())
          .map(([k, v]) => `${k} (${v})`)
          .join(' · ')}`
      : 'Phân bổ theo khu vực: (Chưa có dữ liệu)';
  const areaCellF3 = ws1AreaRow.getCell(6);
  areaCellF3.border = THIN_BLACK_BORDER;
  areaCellF3.fill = BW_WHITE_FILL;
  areaCellF3.font = { ...baseFont, size: 9.5, italic: true };
  areaCellF3.alignment = { horizontal: 'left', vertical: 'middle', wrapText: true };
  areaCellF3.value = areaSummaryText;

  // Row 4: Table Headers
  const ws1Headers = [
    'Mã',
    'Khu vực',
    'Phân loại',
    'Miêu tả',
    'Ảnh',
    'Ghi chú',
  ];
  const ws1HeaderRow = ws1.getRow(4);
  ws1HeaderRow.height = 24;
  for (let c = 1; c <= 6; c += 1) {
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
    ws1.mergeCells(`A${ws1RowNum}:F${ws1RowNum}`);
    const secRow = ws1.getRow(ws1RowNum);
    secRow.height = 21;
    for (let c = 1; c <= 6; c += 1) {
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
      ws1.mergeCells(`A${ws1RowNum}:F${ws1RowNum}`);
      const emptyRow = ws1.getRow(ws1RowNum);
      emptyRow.height = 24;
      for (let c = 1; c <= 6; c += 1) {
        const cell = emptyRow.getCell(c);
        cell.border = THIN_BLACK_BORDER;
        cell.fill = BW_WHITE_FILL;
        cell.font = { ...baseFont, italic: true };
        cell.alignment = { horizontal: 'center', vertical: 'middle' };
      }
      emptyRow.getCell(1).value = '(Chưa có hạng mục nào trong mục này)';
      ws1RowNum += 1;
      continue;
    }

    const areaMergeSpans = computeDt2AreaMergeSpans(renderRows);
    const sectionStartRowNum = ws1RowNum;

    for (let rIdx = 0; rIdx < renderRows.length; rIdx += 1) {
      const r = renderRows[rIdx];
      const item = flattened[globalIdx];
      globalIdx += 1;
      const row = ws1.getRow(ws1RowNum);
      const detailLines = Math.max(1, Math.ceil((r.details.trim().length || 1) / 40));
      const noteLines = Math.max(1, Math.ceil((r.notes.trim().length || 1) / 48));
      // Generous vertical space (>= 50pt) for legible oversized checkboxes and handwritten notes
      row.height = Math.max(50, Math.max(detailLines, noteLines + 1) * 16 + 14);

      const zoneStyle = getZoneGroupVisualStyle(item.zoneGroup.id);
      const hasArea = Boolean(r.area.trim());

      row.getCell(1).value = item.code;
      row.getCell(2).value = r.area;
      row.getCell(3).value = r.category;
      row.getCell(4).value = r.details;
      row.getCell(5).value = {
        text: `Trang ${item.sheet2Page}`,
        hyperlink: `#'${photoSheetName}'!A${item.cardStartRow}`,
      };
      const checkboxRichParts: ExcelJS.RichText[] = [
        { font: { name: 'Segoe UI Symbol', size: 15, bold: true, color: { argb: 'FF000000' } }, text: '☐' },
        { font: { ...boldFont, size: 10.5 }, text: ' Đã hoàn thành      ' },
        { font: { name: 'Segoe UI Symbol', size: 15, bold: true, color: { argb: 'FF000000' } }, text: '☐' },
        { font: { ...boldFont, size: 10.5 }, text: ' Chưa hoàn thành' },
      ];
      if (r.notes.trim()) {
        checkboxRichParts.push({
          font: baseFont,
          text: `\nGhi chú: ${r.notes.trim()}`,
        });
      }
      row.getCell(6).value = { richText: checkboxRichParts };

      for (let c = 1; c <= 6; c += 1) {
        const cell = row.getCell(c);
        cell.border = THIN_BLACK_BORDER;
        if (c === 2 && hasArea) {
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: zoneStyle.argbBg } };
          cell.font = { ...boldFont, color: { argb: zoneStyle.argbText } };
        } else {
          cell.fill = BW_WHITE_FILL;
          cell.font =
            c === 1
              ? boldFont
              : c === 5
                ? { ...baseFont, size: 10, bold: true, underline: true, color: { argb: 'FF1D4ED8' } }
                : baseFont;
        }
        cell.alignment = {
          horizontal: c === 4 || c === 6 ? 'left' : 'center',
          vertical: c === 6 ? 'top' : 'middle',
          wrapText: true,
        };
      }

      ws1RowNum += 1;
    }

    // Merge consecutive Khu vực cells with the same name
    for (let rIdx = 0; rIdx < renderRows.length; rIdx += 1) {
      const span = areaMergeSpans[rIdx].areaSpan;
      if (span > 1) {
        const topRow = sectionStartRowNum + rIdx;
        ws1.mergeCells(`B${topRow}:B${topRow + span - 1}`);
      }
    }
  }

  // =========================================================================
  // SHEET 2: Ảnh hiện trường (1 Finding = 1 Dedicated A4 Page, Portrait default)
  // =========================================================================
  const ws2 = wb.addWorksheet(photoSheetName, {
    views: [{ showGridLines: true }],
    pageSetup: {
      paperSize: 9, // A4
      orientation: geometry.orientation,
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

  for (let c = 0; c < geometry.colWidths.length; c += 1) {
    ws2.getColumn(c + 1).width = geometry.colWidths[c];
  }

  if (sheet2Items.length === 0) {
    ws2.mergeCells('A1:F6');
    const emptyCell = ws2.getCell('A1');
    emptyCell.value = 'Chưa có lỗi nào để hiển thị trang ảnh hiện trường.';
    emptyCell.font = { ...boldFont, size: 13 };
    emptyCell.alignment = { horizontal: 'center', vertical: 'middle' };
    emptyCell.border = THIN_BLACK_BORDER;
  } else {
    for (let i = 0; i < sheet2Items.length; i += 1) {
      if (i > 0 && i % 10 === 0) {
        options.onProgress?.(`Đang tạo trang ảnh: ${i}/${sheet2Items.length}`);
        await letScreenUpdate();
      }
      const item = sheet2Items[i];
      const zoneStyle = getZoneGroupVisualStyle(item.zoneGroup.id);
      const rStart = item.cardStartRow;
      const rMeta = rStart;
      const rDetails = rStart + 1;
      const rPhoto1 = rStart + 2;
      const rPhoto2 = rStart + 3;
      const rPhoto3 = rStart + 4;
      const rFooter = rStart + 5;

      // Row 1: Identity Header Strip — Mã on top-left, Page Number on top-right flip corner
      ws2.mergeCells(`C${rMeta}:D${rMeta}`);
      const metaRow = ws2.getRow(rMeta);
      metaRow.height = orientation === 'portrait' ? 30 : 27;
      metaRow.getCell(1).value = `Mã ${item.code}`;
      metaRow.getCell(2).value = `Mục: ${item.sectionTitle}`;
      metaRow.getCell(3).value = `KHU VỰC: ${item.row.area.trim() || '—'}`;
      metaRow.getCell(5).value = `${item.row.category.trim() || '—'} · ${formattedDate}`;
      metaRow.getCell(6).value = `Trang ${item.sheet2Page} / ${totalIssues}`;

      for (let c = 1; c <= 6; c += 1) {
        const cell = metaRow.getCell(c);
        if ((c === 3 || c === 4) && item.row.area.trim()) {
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: zoneStyle.argbBg } };
          cell.font = { ...boldFont, size: 11, color: { argb: zoneStyle.argbText } };
        } else {
          cell.fill = c === 1 || c === 6 ? BW_BADGE_FILL : BW_HEADER_FILL;
          cell.font =
            c === 6
              ? { ...boldFont, size: orientation === 'portrait' ? 12.5 : 13 }
              : c === 1
                ? { ...boldFont, size: 11.5 }
                : c <= 4
                  ? boldFont
                  : { ...baseFont, size: 10 };
        }
        cell.border = {
          top: MEDIUM_BLACK_BORDER_SIDE,
          left: THIN_BLACK_BORDER_SIDE,
          bottom: THIN_BLACK_BORDER_SIDE,
          right: THIN_BLACK_BORDER_SIDE,
        };
        cell.alignment = {
          horizontal: c === 1 || c === 5 || c === 6 ? 'center' : 'left',
          vertical: 'middle',
          wrapText: true,
        };
      }

      // Row 2: Description Strip (A:F merged)
      ws2.mergeCells(`A${rDetails}:F${rDetails}`);
      const detailsRow = ws2.getRow(rDetails);
      detailsRow.height = estimateIssueTextRowHeightPt(
        item.row.details,
        orientation === 'portrait',
      );
      for (let c = 1; c <= 6; c += 1) {
        const cell = detailsRow.getCell(c);
        cell.fill = BW_WHITE_FILL;
        cell.border = THIN_BLACK_BORDER;
        cell.alignment = { horizontal: 'left', vertical: 'middle', wrapText: true, indent: 1 };
      }
      detailsRow.getCell(1).value = {
        richText: [
          { font: { ...boldFont, size: 11.5 }, text: 'MIÊU TẢ: ' },
          {
            font: { ...baseFont, size: 12, bold: true },
            text: item.row.details.trim() || '—',
          },
        ],
      };

      // Rows 3-5: 80% A4 Hero Photo Zone
      for (const rNum of [rPhoto1, rPhoto2, rPhoto3]) {
        const pRow = ws2.getRow(rNum);
        pRow.height = geometry.photoRowHeightPt;
        for (let c = 1; c <= 6; c += 1) {
          const cell = pRow.getCell(c);
          cell.fill = BW_WHITE_FILL;
          cell.border = THIN_BLACK_BORDER;
        }
      }
      ws2.mergeCells(`A${rPhoto1}:F${rPhoto3}`);

      const photoCell = ws2.getCell(`A${rPhoto1}`);
      if (item.row.images.length === 0) {
        photoCell.value = '(Không có ảnh đính kèm)';
        photoCell.font = { ...baseFont, size: 12, italic: true, color: { argb: 'FF64748B' } };
        photoCell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
      } else {
        const placements = computeDt2PhotoPlacements(
          item.row.images,
          geometry.canvasWidthPx,
          geometry.canvasHeightPx,
          14,
          12,
        );
        const compatible = await Promise.all(
          placements.map((p) => tryExcelImage(p.image, useInkSaver)),
        );
        const unreadable = compatible.filter((file) => !file).length;
        if (unreadable > 0) {
          photoCell.value = unreadablePhotoText(unreadable);
          photoCell.font = { ...baseFont, size: 12, italic: true, color: { argb: 'FF64748B' } };
          photoCell.alignment = { horizontal: 'center', vertical: 'bottom', wrapText: true };
          options.onNotice?.(photoSkippedNotice(unreadable, item.row.details));
        }

        for (let pIdx = 0; pIdx < placements.length; pIdx += 1) {
          const pl = placements[pIdx];
          const safe = compatible[pIdx];
          if (!safe) continue;
          const imageId = wb.addImage({
            base64: safe.dataUrl,
            extension: safe.extension,
          });
          const tl = resolveDt2Sheet2Anchor(pl.x, pl.y, rPhoto1, geometry);
          ws2.addImage(imageId, {
            tl,
            ext: { width: pl.width, height: pl.height },
            editAs: 'oneCell',
          } as unknown as Parameters<ExcelJS.Worksheet['addImage']>[1]);
        }
      }

      // Row 6: Full-width Notes Box with oversized easy-to-tick checkboxes
      ws2.mergeCells(`A${rFooter}:F${rFooter}`);
      const footerRow = ws2.getRow(rFooter);
      footerRow.height = orientation === 'portrait' ? 74 : 66;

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
          {
            font: { name: 'Segoe UI Symbol', size: 17, bold: true, color: { argb: 'FF000000' } },
            text: '☐',
          },
          {
            font: { ...boldFont, size: 11 },
            text: ' Đã hoàn thành       ',
          },
          {
            font: { name: 'Segoe UI Symbol', size: 17, bold: true, color: { argb: 'FF000000' } },
            text: '☐',
          },
          {
            font: { ...boldFont, size: 11 },
            text: ' Chưa hoàn thành       |       Ghi chú: ',
          },
          {
            font: { ...baseFont, size: 11 },
            text: item.row.notes.trim() || '',
          },
        ],
      };

      if (i < sheet2Items.length - 1) {
        footerRow.addPageBreak();
      }
    }
  }

  // =========================================================================
  // SHEET 3: Lỗi khắc phục khi kiểm tra (Filtered + Pinned @ Pre-Audit Priority)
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

  ws3.getColumn(1).width = 16.0;
  ws3.getColumn(2).width = 19.0;
  ws3.getColumn(3).width = 42.0;
  ws3.getColumn(4).width = 16.0;
  ws3.getColumn(5).width = 15.0;
  ws3.getColumn(6).width = 25.0;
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

  const exportChecklist = prepareChecklistItemsForExport(draft.checklist);
  let ws3RowIdx = 3;

  if (exportChecklist.length === 0) {
    ws3.mergeCells('A3:G3');
    const emptyRow = ws3.getRow(3);
    emptyRow.height = 28;
    for (let c = 1; c <= 7; c += 1) {
      const cell = emptyRow.getCell(c);
      cell.border = THIN_BLACK_BORDER;
      cell.fill = BW_WHITE_FILL;
      cell.font = { ...baseFont, italic: true };
      cell.alignment = { horizontal: 'center', vertical: 'middle' };
    }
    emptyRow.getCell(1).value =
      '(Chưa chọn mục nào trong danh sách "Lỗi khắc phục khi kiểm tra" để đưa vào báo cáo)';
  } else {
    for (const entry of exportChecklist) {
      const { item, resolvedCategory, isPreAuditPriority } = entry;
      const row = ws3.getRow(ws3RowIdx);
      row.getCell(1).value = resolvedCategory || item.category;
      row.getCell(2).value = item.area;
      row.getCell(3).value = isPreAuditPriority
        ? {
            richText: [
              {
                font: { ...boldFont, color: { argb: 'FFB91C1C' } },
                text: `${PRE_AUDIT_BADGE_TEXT} `,
              },
              {
                font: boldFont,
                text: item.details,
              },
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
      const estLines = Math.max(1, Math.ceil(maxChars / 40));
      row.height = Math.max(24, estLines * 17 + 8);

      for (let c = 1; c <= 7; c += 1) {
        const cell = row.getCell(c);
        cell.font = c === 1 || isPreAuditPriority ? boldFont : baseFont;
        cell.fill = isPreAuditPriority ? PRIORITY_ROW_FILL : BW_WHITE_FILL;
        cell.border = THIN_BLACK_BORDER;
        cell.alignment = {
          horizontal: c === 3 || c === 6 ? 'left' : 'center',
          vertical: 'middle',
          wrapText: true,
        };
      }

      ws3RowIdx += 1;
    }
  }

  options.onProgress?.('Đang hoàn tất file Excel');
  await letScreenUpdate();
  makeWorkbookSafe(wb, options);
  const rawBuffer = (await wb.xlsx.writeBuffer()) as ArrayBuffer;
  return patchBuffer(rawBuffer);
}
