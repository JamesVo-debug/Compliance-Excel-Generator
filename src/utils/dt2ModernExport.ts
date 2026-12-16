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
} from '../data/factoryZones';
import {
  getEffectiveDt2PhotoOrientation,
  getFactoryOption,
} from '../data/presets';
import { InspectionReportDraft } from '../types/report';
import { formatIsoToDdMmYyyy, formatIsoToSheetTabName } from './dateHelpers';
import {
  computeDt2AreaMergeSpans,
  computeDt2PhotoPlacements,
  flattenDraftFindingsForDt2,
  getDt2Sheet2Geometry,
  orderDt2FindingsForSheet2,
  resolveDt2Sheet2Anchor,
} from './dt2FieldExport';
import { tryExcelImage } from './imageHelpers';
import {
  letScreenUpdate,
  makeWorkbookSafe,
  photoSkippedNotice,
  unreadablePhotoText,
  WorkbookBuildOptions,
} from './workbookSafety';
import { getSectionRowsForRender } from './mergeHelpers';
import { getCategoryColorStyle, getZoneGroupVisualStyle } from './reportColors';

const SLATE_HAIRLINE_BORDER_SIDE: Partial<ExcelJS.Border> = {
  style: 'thin',
  color: { argb: 'FFCBD5E1' },
};

const SLATE_MEDIUM_BORDER_SIDE: Partial<ExcelJS.Border> = {
  style: 'medium',
  color: { argb: 'FF334155' },
};

const MODERN_CARD_BORDER: Partial<ExcelJS.Borders> = {
  top: SLATE_HAIRLINE_BORDER_SIDE,
  left: SLATE_HAIRLINE_BORDER_SIDE,
  bottom: SLATE_HAIRLINE_BORDER_SIDE,
  right: SLATE_HAIRLINE_BORDER_SIDE,
};

const DARK_NAVY_FILL: ExcelJS.Fill = {
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb: 'FF0F172A' },
};

const SLATE_800_FILL: ExcelJS.Fill = {
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb: 'FF1E293B' },
};

const SLATE_700_FILL: ExcelJS.Fill = {
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb: 'FF334155' },
};

const SLATE_100_FILL: ExcelJS.Fill = {
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb: 'FFF1F5F9' },
};

const SLATE_50_FILL: ExcelJS.Fill = {
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb: 'FFF8FAFC' },
};

const WHITE_FILL: ExcelJS.Fill = {
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb: 'FFFFFFFF' },
};

const PRIORITY_FILL: ExcelJS.Fill = {
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb: 'FFFFF1F2' },
};

function estimateModernIssueHeightPt(details: string, isPortrait: boolean): number {
  const trimmed = details.trim();
  if (!trimmed) return 36;
  const charsPerLine = isPortrait ? 72 : 102;
  const lines = trimmed
    .split(/\r?\n/)
    .reduce((sum, p) => sum + Math.max(1, Math.ceil(p.trim().length / charsPerLine)), 0);
  return Math.min(92, Math.max(36, lines * 18 + 16));
}

export async function buildDt2ModernWorkbook(
  draft: InspectionReportDraft,
  patchBuffer: (raw: ArrayBuffer) => Promise<ArrayBuffer>,
  options: WorkbookBuildOptions = {},
): Promise<ArrayBuffer> {
  const baseFont: Partial<ExcelJS.Font> = {
    name: 'Calibri',
    size: 11,
    color: { argb: 'FF0F172A' },
  };
  const boldFont: Partial<ExcelJS.Font> = { ...baseFont, bold: true };
  const whiteBoldFont: Partial<ExcelJS.Font> = {
    name: 'Calibri',
    size: 11,
    bold: true,
    color: { argb: 'FFFFFFFF' },
  };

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

  // 7 rows per dossier card in dt2_modern
  const flattened = flattenDraftFindingsForDt2(draft, 7);
  const sheet2Items = orderDt2FindingsForSheet2(flattened);
  const totalIssues = flattened.length;
  const totalPhotos = flattened.reduce((acc, item) => acc + item.row.images.length, 0);

  // =========================================================================
  // SHEET 1: Executive Modern Audit Dashboard & Ledger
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
      fitToHeight: totalIssues <= 20 ? 1 : 0,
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
  ws1.getColumn(2).width = 23.0; // B: Khu vực (merged + Zone color pill)
  ws1.getColumn(3).width = 14.5; // C: Phân loại (Semantic color)
  ws1.getColumn(4).width = 44.0; // D: Miêu tả
  ws1.getColumn(5).width = 10.0; // E: Ảnh (Trang 1, Trang 2...)
  ws1.getColumn(6).width = 56.0; // F: Ghi chú & trạng thái hoàn thành

  // Row 1: Deep Slate Hero Header
  ws1.mergeCells('A1:F1');
  const r1 = ws1.getRow(1);
  r1.height = 34;
  for (let c = 1; c <= 6; c += 1) {
    const cell = r1.getCell(c);
    cell.fill = DARK_NAVY_FILL;
    cell.border = MODERN_CARD_BORDER;
    cell.font = { name: 'Calibri', size: 15, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.alignment = { horizontal: 'left', vertical: 'middle', indent: 1 };
  }
  r1.getCell(1).value = `HỒ SƠ KIỂM TRA TUÂN THỦ NHÀ XƯỞNG · ${factoryLabel.toUpperCase()}`;

  // Row 2: Executive KPI Ribbon
  const r2 = ws1.getRow(2);
  r2.height = 24;
  ws1.mergeCells('A2:B2');
  ws1.mergeCells('C2:D2');
  ws1.mergeCells('E2:F2');
  r2.getCell(1).value = `NGÀY: ${formattedDate}`;
  r2.getCell(3).value = `TỔNG HỢP: ${totalIssues} hạng mục  ·  ${totalPhotos} ảnh`;
  r2.getCell(5).value = `KHỔ IN ẢNH: ${orientation === 'portrait' ? 'A4 Dọc' : 'A4 Ngang'}`;
  for (let c = 1; c <= 6; c += 1) {
    const cell = r2.getCell(c);
    cell.fill = SLATE_800_FILL;
    cell.font = { name: 'Calibri', size: 10.5, bold: true, color: { argb: 'FFE2E8F0' } };
    cell.border = MODERN_CARD_BORDER;
    cell.alignment = { horizontal: c <= 2 ? 'center' : 'left', vertical: 'middle', indent: c > 2 ? 1 : 0 };
  }

  // Row 3: Color-coded Zone Group Breakdown Bar
  const zoneGroupCounts = new Map<string, number>();
  for (const item of flattened) {
    zoneGroupCounts.set(item.zoneGroup.id, (zoneGroupCounts.get(item.zoneGroup.id) ?? 0) + 1);
  }
  const r3 = ws1.getRow(3);
  r3.height = 25;
  for (let i = 0; i < ALL_SEMANTIC_ZONE_GROUPS.length; i += 1) {
    const grp = ALL_SEMANTIC_ZONE_GROUPS[i];
    const zStyle = getZoneGroupVisualStyle(grp.id);
    const cnt = zoneGroupCounts.get(grp.id) ?? 0;
    const cell = r3.getCell(i + 1);
    cell.value = `${grp.shortLabel}: ${cnt}`;
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: zStyle.argbBg } };
    cell.font = { ...boldFont, size: 10, color: { argb: zStyle.argbText } };
    cell.border = MODERN_CARD_BORDER;
    cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
  }
  const areaNames = Array.from(
    new Set(flattened.map((f) => f.row.area.trim()).filter(Boolean)),
  );
  const f3Cell = r3.getCell(6);
  f3Cell.fill = SLATE_50_FILL;
  f3Cell.font = { ...baseFont, size: 9.5, italic: true, color: { argb: 'FF475569' } };
  f3Cell.border = MODERN_CARD_BORDER;
  f3Cell.alignment = { horizontal: 'left', vertical: 'middle', wrapText: true, indent: 1 };
  f3Cell.value =
    areaNames.length > 0
      ? `${areaNames.length} khu vực: ${areaNames.join(' · ')}`
      : 'Phân nhóm tự động theo Khu vực';

  // Row 4: Modern Slate-700 Table Header
  const ws1Headers = [
    'MÃ',
    'KHU VỰC',
    'PHÂN LOẠI',
    'MIÊU TẢ',
    'ẢNH',
    'GHI CHÚ',
  ];
  const r4 = ws1.getRow(4);
  r4.height = 26;
  for (let c = 1; c <= 6; c += 1) {
    const cell = r4.getCell(c);
    cell.value = ws1Headers[c - 1];
    cell.fill = SLATE_700_FILL;
    cell.font = { ...whiteBoldFont, size: 10 };
    cell.border = MODERN_CARD_BORDER;
    cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
  }

  let ws1RowNum = 5;
  let globalIdx = 0;
  const useGroupByArea = draft.groupByAreaInExport ?? true;

  for (const section of draft.sections) {
    const secTitle = section.title.trim() || 'LỖI MỚI';
    ws1.mergeCells(`A${ws1RowNum}:F${ws1RowNum}`);
    const secRow = ws1.getRow(ws1RowNum);
    secRow.height = 23;
    for (let c = 1; c <= 6; c += 1) {
      const cell = secRow.getCell(c);
      cell.fill = SLATE_100_FILL;
      cell.border = {
        top: SLATE_MEDIUM_BORDER_SIDE,
        bottom: SLATE_HAIRLINE_BORDER_SIDE,
        left: SLATE_HAIRLINE_BORDER_SIDE,
        right: SLATE_HAIRLINE_BORDER_SIDE,
      };
      cell.font = { ...boldFont, size: 10.5, color: { argb: 'FF0F172A' } };
      cell.alignment = { horizontal: 'left', vertical: 'middle', indent: 1 };
    }
    secRow.getCell(1).value = `▸ ${secTitle.toUpperCase()} (${section.rows.length})`;
    ws1RowNum += 1;

    const renderRows = getSectionRowsForRender(section.rows, useGroupByArea);
    if (renderRows.length === 0) {
      ws1.mergeCells(`A${ws1RowNum}:F${ws1RowNum}`);
      const emptyRow = ws1.getRow(ws1RowNum);
      emptyRow.height = 24;
      for (let c = 1; c <= 6; c += 1) {
        const cell = emptyRow.getCell(c);
        cell.fill = WHITE_FILL;
        cell.border = MODERN_CARD_BORDER;
        cell.font = { ...baseFont, italic: true, color: { argb: 'FF64748B' } };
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
      row.height = Math.max(52, Math.max(detailLines, noteLines + 1) * 16 + 14);

      const zoneStyle = getZoneGroupVisualStyle(item.zoneGroup.id);
      const catStyle = getCategoryColorStyle(r.category);
      const hasArea = Boolean(r.area.trim());
      const hasCat = Boolean(r.category.trim());

      row.getCell(1).value = item.code;
      row.getCell(2).value = hasArea
        ? {
            richText: [
              { font: { ...boldFont, size: 10.5, color: { argb: zoneStyle.argbText } }, text: r.area.trim() },
              {
                font: { name: 'Calibri', size: 9, color: { argb: zoneStyle.argbAccent } },
                text: `\n${item.zoneGroup.shortLabel}`,
              },
            ],
          }
        : '';
      row.getCell(3).value = r.category;
      row.getCell(4).value = r.details;
      row.getCell(5).value = {
        text: `Trang ${item.sheet2Page}`,
        hyperlink: `#'${photoSheetName}'!A${item.cardStartRow}`,
      };
      const modernRichNotes: ExcelJS.RichText[] = [
        { font: { name: 'Segoe UI Symbol', size: 15, bold: true, color: { argb: 'FF0F172A' } }, text: '☐' },
        { font: { ...boldFont, size: 10.5, color: { argb: 'FF0F172A' } }, text: ' Đã hoàn thành      ' },
        { font: { name: 'Segoe UI Symbol', size: 15, bold: true, color: { argb: 'FF0F172A' } }, text: '☐' },
        { font: { ...boldFont, size: 10.5, color: { argb: 'FF0F172A' } }, text: ' Chưa hoàn thành' },
      ];
      if (r.notes.trim()) {
        modernRichNotes.push({
          font: baseFont,
          text: `\nGhi chú: ${r.notes.trim()}`,
        });
      }
      row.getCell(6).value = { richText: modernRichNotes };

      for (let c = 1; c <= 6; c += 1) {
        const cell = row.getCell(c);
        cell.border = MODERN_CARD_BORDER;
        if (c === 1) {
          cell.fill = SLATE_50_FILL;
          cell.font = { name: 'Consolas', size: 10.5, bold: true, color: { argb: 'FF0F172A' } };
        } else if (c === 2 && hasArea) {
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: zoneStyle.argbBg } };
        } else if (c === 3 && hasCat) {
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: catStyle.argbBg } };
          cell.font = { ...boldFont, size: 10, color: { argb: catStyle.argbText } };
        } else if (c === 5) {
          cell.fill = WHITE_FILL;
          cell.font = { ...boldFont, size: 10, underline: true, color: { argb: 'FF1D4ED8' } };
        } else {
          cell.fill = WHITE_FILL;
          cell.font = c === 6 && !r.notes.trim()
            ? { ...boldFont, size: 10, color: { argb: 'FF334155' } }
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

    for (let rIdx = 0; rIdx < renderRows.length; rIdx += 1) {
      const span = areaMergeSpans[rIdx].areaSpan;
      if (span > 1) {
        const topRow = sectionStartRowNum + rIdx;
        ws1.mergeCells(`B${topRow}:B${topRow + span - 1}`);
      }
    }
  }

  // =========================================================================
  // SHEET 2: Ảnh hiện trường — Modern Dossier A4 Card Layout (7 rows/card)
  // =========================================================================
  const ws2 = wb.addWorksheet(photoSheetName, {
    views: [{ showGridLines: true }],
    pageSetup: {
      paperSize: 9,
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
    ws2.mergeCells('A1:F7');
    const emptyCell = ws2.getCell('A1');
    emptyCell.value = 'Chưa có lỗi nào để hiển thị hồ sơ ảnh hiện trường.';
    emptyCell.font = { ...boldFont, size: 13, color: { argb: 'FF475569' } };
    emptyCell.alignment = { horizontal: 'center', vertical: 'middle' };
    emptyCell.border = MODERN_CARD_BORDER;
  } else {
    for (let i = 0; i < sheet2Items.length; i += 1) {
      if (i > 0 && i % 10 === 0) {
        options.onProgress?.(`Đang tạo trang ảnh: ${i}/${sheet2Items.length}`);
        await letScreenUpdate();
      }
      const item = sheet2Items[i];
      const zoneStyle = getZoneGroupVisualStyle(item.zoneGroup.id);
      const catStyle = getCategoryColorStyle(item.row.category);
      const rStart = item.cardStartRow;
      const rHero = rStart;
      const rSubMeta = rStart + 1;
      const rIssue = rStart + 2;
      const rPhoto1 = rStart + 3;
      const rPhoto2 = rStart + 4;
      const rPhoto3 = rStart + 5;
      const rFooter = rStart + 6;

      // Row 1: Rich Zone-Colored Accent Hero Strip — Mã on top-left, Page Number on top-right flip corner
      ws2.mergeCells(`B${rHero}:D${rHero}`);
      const heroRow = ws2.getRow(rHero);
      heroRow.height = orientation === 'portrait' ? 32 : 30;
      heroRow.getCell(1).value = `MÃ ${item.code}`;
      heroRow.getCell(2).value = `KHU VỰC: ${(item.row.area.trim() || '—').toUpperCase()}  ·  ${item.zoneGroup.label}`;
      heroRow.getCell(5).value = item.sectionTitle.toUpperCase();
      heroRow.getCell(6).value = `TRANG ${item.sheet2Page} / ${totalIssues}`;

      for (let c = 1; c <= 6; c += 1) {
        const cell = heroRow.getCell(c);
        cell.fill =
          c === 1 || c === 6
            ? DARK_NAVY_FILL
            : { type: 'pattern', pattern: 'solid', fgColor: { argb: zoneStyle.argbAccent } };
        cell.font = {
          ...whiteBoldFont,
          size: c === 6 ? 12.5 : c === 2 ? 11.5 : 10.5,
        };
        cell.border = {
          top: SLATE_MEDIUM_BORDER_SIDE,
          left: SLATE_HAIRLINE_BORDER_SIDE,
          bottom: SLATE_HAIRLINE_BORDER_SIDE,
          right: SLATE_HAIRLINE_BORDER_SIDE,
        };
        cell.alignment = {
          horizontal: c === 1 || c === 5 || c === 6 ? 'center' : 'left',
          vertical: 'middle',
          wrapText: true,
        };
      }

      // Row 2: Clean Metadata Strip (Phụ trách & Hạn removed)
      ws2.mergeCells(`A${rSubMeta}:B${rSubMeta}`);
      ws2.mergeCells(`C${rSubMeta}:D${rSubMeta}`);
      ws2.mergeCells(`E${rSubMeta}:F${rSubMeta}`);
      const subMetaRow = ws2.getRow(rSubMeta);
      subMetaRow.height = 23;
      subMetaRow.getCell(1).value = `Phân loại: ${item.row.category.trim() || '—'}`;
      subMetaRow.getCell(3).value = `Mục: ${item.sectionTitle}`;
      subMetaRow.getCell(5).value = `Ngày: ${formattedDate}`;

      for (let c = 1; c <= 6; c += 1) {
        const cell = subMetaRow.getCell(c);
        if (c <= 2 && item.row.category.trim()) {
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: catStyle.argbBg } };
          cell.font = { ...boldFont, size: 10.5, color: { argb: catStyle.argbText } };
        } else {
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: zoneStyle.argbSoftTint } };
          cell.font = { ...boldFont, size: 10.5, color: { argb: 'FF1E293B' } };
        }
        cell.border = MODERN_CARD_BORDER;
        cell.alignment = {
          horizontal: c >= 5 ? 'center' : 'left',
          vertical: 'middle',
          indent: c < 5 ? 1 : 0,
        };
      }

      // Row 3: Description Callout
      ws2.mergeCells(`A${rIssue}:F${rIssue}`);
      const issueRow = ws2.getRow(rIssue);
      issueRow.height = estimateModernIssueHeightPt(
        item.row.details,
        orientation === 'portrait',
      );
      for (let c = 1; c <= 6; c += 1) {
        const cell = issueRow.getCell(c);
        cell.fill = SLATE_50_FILL;
        cell.border = MODERN_CARD_BORDER;
        cell.alignment = { horizontal: 'left', vertical: 'middle', wrapText: true, indent: 1 };
      }
      issueRow.getCell(1).value = {
        richText: [
          {
            font: { ...boldFont, size: 11, color: { argb: zoneStyle.argbAccent } },
            text: 'MIÊU TẢ:  ',
          },
          {
            font: { ...boldFont, size: 12, color: { argb: 'FF0F172A' } },
            text: item.row.details.trim() || '—',
          },
        ],
      };

      // Rows 4-6: Spacious Gallery Photo Frame
      for (const rNum of [rPhoto1, rPhoto2, rPhoto3]) {
        const pRow = ws2.getRow(rNum);
        pRow.height = geometry.photoRowHeightPt;
        for (let c = 1; c <= 6; c += 1) {
          const cell = pRow.getCell(c);
          cell.fill = WHITE_FILL;
          cell.border = MODERN_CARD_BORDER;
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

      // Row 7: Full-Width Notes Footer with oversized easy-to-tick checkboxes
      ws2.mergeCells(`A${rFooter}:F${rFooter}`);
      const footerRow = ws2.getRow(rFooter);
      footerRow.height = orientation === 'portrait' ? 74 : 66;

      for (let c = 1; c <= 6; c += 1) {
        const cell = footerRow.getCell(c);
        cell.fill = SLATE_50_FILL;
        cell.border = {
          top: SLATE_HAIRLINE_BORDER_SIDE,
          left: SLATE_HAIRLINE_BORDER_SIDE,
          bottom: SLATE_MEDIUM_BORDER_SIDE,
          right: SLATE_HAIRLINE_BORDER_SIDE,
        };
      }

      const notesCell = footerRow.getCell(1);
      notesCell.alignment = { horizontal: 'left', vertical: 'top', wrapText: true };
      notesCell.value = {
        richText: [
          {
            font: { name: 'Segoe UI Symbol', size: 17, bold: true, color: { argb: 'FF0F172A' } },
            text: '☐',
          },
          {
            font: { ...boldFont, size: 11, color: { argb: 'FF0F172A' } },
            text: ' Đã hoàn thành       ',
          },
          {
            font: { name: 'Segoe UI Symbol', size: 17, bold: true, color: { argb: 'FF0F172A' } },
            text: '☐',
          },
          {
            font: { ...boldFont, size: 11, color: { argb: 'FF0F172A' } },
            text: ' Chưa hoàn thành       |       Ghi chú: ',
          },
          { font: baseFont, text: item.row.notes.trim() || '' },
        ],
      };

      if (i < sheet2Items.length - 1) {
        footerRow.addPageBreak();
      }
    }
  }

  // =========================================================================
  // SHEET 3: Lỗi khắc phục khi kiểm tra (Modern Priority-Pinned Checklist)
  // =========================================================================
  const ws3 = wb.addWorksheet('Lỗi khắc phục khi kiểm tra', {
    views: [{ state: 'frozen', ySplit: 3, showGridLines: true }],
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
  ws3.getColumn(2).width = 20.0;
  ws3.getColumn(3).width = 44.0;
  ws3.getColumn(4).width = 16.0;
  ws3.getColumn(5).width = 15.0;
  ws3.getColumn(6).width = 25.0;
  ws3.getColumn(7).width = 22.0;

  ws3.mergeCells('A1:G1');
  const ws3Hero = ws3.getRow(1);
  ws3Hero.height = 28;
  for (let c = 1; c <= 7; c += 1) {
    const cell = ws3Hero.getCell(c);
    cell.fill = DARK_NAVY_FILL;
    cell.font = { ...whiteBoldFont, size: 13 };
    cell.border = MODERN_CARD_BORDER;
    cell.alignment = { horizontal: 'left', vertical: 'middle', indent: 1 };
  }
  ws3Hero.getCell(1).value = CHECKLIST_HEADER_TITLE.toUpperCase();

  ws3.mergeCells('A2:G2');
  const ws3Note = ws3.getRow(2);
  ws3Note.height = 28;
  for (let c = 1; c <= 7; c += 1) {
    const cell = ws3Note.getCell(c);
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEF3C7' } };
    cell.font = { ...baseFont, size: 10.5, color: { argb: 'FF78350F' } };
    cell.border = MODERN_CARD_BORDER;
    cell.alignment = { horizontal: 'left', vertical: 'middle', wrapText: true, indent: 1 };
  }
  ws3Note.getCell(1).value = CHECKLIST_HEADER_NOTE;

  const ws3Headers = [
    'PHÂN LOẠI',
    'KHU VỰC',
    'CHI TIẾT',
    'NGƯỜI THỰC HIỆN',
    'NGÀY HOÀN THÀNH',
    'HÌNH ẢNH / XỬ LÝ',
    'GHI CHÚ',
  ];
  const ws3Header = ws3.getRow(3);
  ws3Header.height = 25;
  for (let c = 1; c <= 7; c += 1) {
    const cell = ws3Header.getCell(c);
    cell.value = ws3Headers[c - 1];
    cell.font = { ...whiteBoldFont, size: 10 };
    cell.fill = SLATE_700_FILL;
    cell.border = MODERN_CARD_BORDER;
    cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
  }

  const exportChecklist = prepareChecklistItemsForExport(draft.checklist);
  let ws3RowIdx = 4;

  if (exportChecklist.length === 0) {
    ws3.mergeCells('A4:G4');
    const emptyRow = ws3.getRow(4);
    emptyRow.height = 28;
    for (let c = 1; c <= 7; c += 1) {
      const cell = emptyRow.getCell(c);
      cell.border = MODERN_CARD_BORDER;
      cell.fill = WHITE_FILL;
      cell.font = { ...baseFont, italic: true, color: { argb: 'FF64748B' } };
      cell.alignment = { horizontal: 'center', vertical: 'middle' };
    }
    emptyRow.getCell(1).value =
      '(Chưa chọn mục nào trong danh sách "Lỗi khắc phục khi kiểm tra" để đưa vào báo cáo)';
  } else {
    for (const entry of exportChecklist) {
      const { item, resolvedCategory, isPreAuditPriority } = entry;
      const row = ws3.getRow(ws3RowIdx);
      const catStyle = getCategoryColorStyle(resolvedCategory || item.category);
      const zoneGrp = classifyAreaZoneGroup(item.area, draft.factoryId);
      const zoneStyle = getZoneGroupVisualStyle(zoneGrp.id);

      row.getCell(1).value = resolvedCategory || item.category;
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
      const estLines = Math.max(1, Math.ceil(maxChars / 42));
      row.height = Math.max(25, estLines * 17 + 8);

      for (let c = 1; c <= 7; c += 1) {
        const cell = row.getCell(c);
        cell.border = MODERN_CARD_BORDER;
        if (c === 1 && (resolvedCategory || item.category).trim()) {
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: catStyle.argbBg } };
          cell.font = { ...boldFont, size: 10, color: { argb: catStyle.argbText } };
        } else if (c === 2 && item.area.trim()) {
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: zoneStyle.argbBg } };
          cell.font = { ...boldFont, size: 10, color: { argb: zoneStyle.argbText } };
        } else {
          cell.fill = isPreAuditPriority ? PRIORITY_FILL : WHITE_FILL;
          cell.font = isPreAuditPriority ? boldFont : baseFont;
        }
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
