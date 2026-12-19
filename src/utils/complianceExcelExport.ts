import ExcelJS from 'exceljs';
import { COMPLIANCE_EXPORT_THEMES } from '../data/complianceProfiles';
import {
  ComplianceExportTheme,
  ComplianceFactoryProfile,
  CompliancePostingItem,
} from '../types/compliance';
import { formatIsoToDdMmYyyy } from './dateHelpers';
import { patchExcelBufferForMobileViewers, triggerExcelDownload } from './excelExport';
import { safeFileName } from './textSafety';
import { letScreenUpdate, makeWorkbookSafe, WorkbookBuildOptions } from './workbookSafety';

const FONT_NAME = 'Arial';

function solidFill(argb: string): ExcelJS.Fill {
  return { type: 'pattern', pattern: 'solid', fgColor: { argb } };
}

function makeBorders(color: string): Partial<ExcelJS.Borders> {
  const side: Partial<ExcelJS.Border> = { style: 'thin', color: { argb: color } };
  return { top: side, left: side, bottom: side, right: side };
}

interface ThemeSheetStyle {
  sheet1HeaderFill: string;
  sheet1HeaderText: string;
  sheet2HeaderFill: string;
  sheet2HeaderText: string;
  borderColor: string;
  bodyText: string;
  highlightFill: string;
  highlightText: string;
  rowHoverFill?: string;
}

function getSheetStyleForTheme(themeId: ComplianceExportTheme): ThemeSheetStyle {
  if (themeId === 'pastel') {
    return {
      sheet1HeaderFill: 'FFF9A8D4',
      sheet1HeaderText: 'FF5A183B',
      sheet2HeaderFill: 'FFDDD6FE',
      sheet2HeaderText: 'FF3B2473',
      borderColor: 'FFF3CFE0',
      bodyText: 'FF4A2537',
      highlightFill: 'FFFEF08A',
      highlightText: 'FF713F12',
    };
  }
  if (themeId === 'matcha') {
    return {
      sheet1HeaderFill: 'FFA7D7B8',
      sheet1HeaderText: 'FF1B4332',
      sheet2HeaderFill: 'FFD8E8D8',
      sheet2HeaderText: 'FF1E3A2F',
      borderColor: 'FFC7D6C5',
      bodyText: 'FF2F3E34',
      highlightFill: 'FFFAE8B4',
      highlightText: 'FF6B4811',
    };
  }
  // 'classic' — matches the senior's minimalist spreadsheet screenshot
  return {
    sheet1HeaderFill: 'FFFFFFFF',
    sheet1HeaderText: 'FF000000',
    sheet2HeaderFill: 'FFFFFFFF',
    sheet2HeaderText: 'FF000000',
    borderColor: 'FF1E293B',
    bodyText: 'FF000000',
    highlightFill: 'FFFFFF00',
    highlightText: 'FF000000',
  };
}

export interface PolicyCountGroup {
  policyName: string;
  count: number;
  items: CompliancePostingItem[];
  allNeedsCheck: boolean;
  anyNeedsCheck: boolean;
}

export interface AreaPostingGroup {
  location: string;
  items: CompliancePostingItem[];
}

export function groupPostingsByPolicy(postings: CompliancePostingItem[]): PolicyCountGroup[] {
  const order: string[] = [];
  const map = new Map<string, CompliancePostingItem[]>();

  for (const item of postings) {
    const policy = item.policyName.trim();
    const loc = item.location.trim();
    if (!policy || !loc) continue;
    const key = policy.toLocaleLowerCase('vi');
    if (!map.has(key)) {
      order.push(key);
      map.set(key, []);
    }
    map.get(key)!.push(item);
  }

  return order.map((key) => {
    const items = map.get(key)!;
    const policyName = items[0].policyName.trim();
    const allNeedsCheck = items.every((i) => Boolean(i.needsCheck));
    const anyNeedsCheck = items.some((i) => Boolean(i.needsCheck));
    return {
      policyName,
      count: items.length,
      items,
      allNeedsCheck,
      anyNeedsCheck,
    };
  });
}

export function groupPostingsByArea(postings: CompliancePostingItem[]): AreaPostingGroup[] {
  const map = new Map<string, { display: string; items: CompliancePostingItem[] }>();

  for (const item of postings) {
    const policy = item.policyName.trim();
    const loc = item.location.trim();
    if (!policy || !loc) continue;
    const key = loc.toLocaleLowerCase('vi');
    if (!map.has(key)) {
      map.set(key, { display: loc, items: [] });
    }
    map.get(key)!.items.push(item);
  }

  return Array.from(map.values())
    .sort((a, b) => a.display.localeCompare(b.display, 'vi'))
    .map((group) => ({
      location: group.display,
      items: group.items,
    }));
}

export function getComplianceExcelFilename(
  profile: ComplianceFactoryProfile,
  reportDateIso: string,
): string {
  return safeFileName(
    `${profile.filePrefix}_Compliance_BaoCao_${formatIsoToDdMmYyyy(reportDateIso)}`,
    'Bao cao Compliance',
    '.xlsx',
  );
}

/**
 * Concise, neutral-tone Zalo summary matching the simplified 2-sheet report.
 */
export function buildComplianceClipboardText(
  profile: ComplianceFactoryProfile,
  postings: CompliancePostingItem[],
  reportDateIso: string,
): string {
  const themeId: ComplianceExportTheme = profile.exportTheme ?? 'classic';
  const theme = COMPLIANCE_EXPORT_THEMES[themeId];
  const dateText = formatIsoToDdMmYyyy(reportDateIso);
  const policyGroups = groupPostingsByPolicy(postings);
  const checkItems = postings.filter((p) => p.needsCheck);
  const autoItems = postings.filter((p) => p.origin === 'auto');

  const lines: string[] = [
    `${theme.excelTitlePrefix}COMPLIANCE ${profile.shortLabel} — ${dateText}${theme.zaloHeaderSuffix}`,
    `Tổng cộng: ${policyGroups.length} đầu mục chính sách (${postings.length} vị trí dán).`,
    '',
    '1. Số lượng theo chính sách:',
  ];

  policyGroups.forEach((g) => {
    const tag = g.anyNeedsCheck ? ' [cần kiểm tra lại]' : '';
    lines.push(`- ${g.policyName}: ${g.count}${tag}`);
  });

  if (checkItems.length > 0) {
    lines.push('');
    lines.push(`2. Mục cần kiểm tra lại (${checkItems.length}):`);
    const groupedCheck = groupPostingsByPolicy(checkItems);
    groupedCheck.forEach((g) => {
      const locs = g.items.map((i) => i.location).join(', ');
      lines.push(`- ${g.policyName} (${g.count}): ${locs}`);
    });
  }

  if (autoItems.length > 0) {
    lines.push('');
    lines.push(`3. Ghi nhận phát sinh từ báo cáo kiểm tra (${autoItems.length}):`);
    autoItems.forEach((item) => {
      lines.push(`- ${item.policyName} (${item.location})`);
    });
  }

  return lines.join('\n');
}

export async function buildComplianceWorkbook(
  profile: ComplianceFactoryProfile,
  postings: CompliancePostingItem[],
  reportDateIso: string,
  options: WorkbookBuildOptions & { themeOverride?: ComplianceExportTheme } = {},
): Promise<ArrayBuffer> {
  const themeId: ComplianceExportTheme = options.themeOverride ?? profile.exportTheme ?? 'classic';
  const themeStyle = getSheetStyleForTheme(themeId);
  const thinBorder = makeBorders(themeStyle.borderColor);

  const wb = new ExcelJS.Workbook();
  wb.creator = 'Báo Cáo Kiểm Tra Nhà Xưởng — Compliance';
  wb.created = new Date();
  void reportDateIso;

  const policyGroups = groupPostingsByPolicy(postings);
  const areaGroups = groupPostingsByArea(postings);

  options.onProgress?.('Đang tạo sheet So luong');
  await letScreenUpdate();

  // =========================================================================
  // SHEET 1: So luong (3 columns: Tên chính sách | Số lượng | Khu vực dán)
  // =========================================================================
  const wsQty = wb.addWorksheet('So luong', {
    views: [{ state: 'frozen', ySplit: 1 }],
    pageSetup: {
      paperSize: 9,
      orientation: 'portrait',
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      margins: { left: 0.35, right: 0.35, top: 0.4, bottom: 0.4, header: 0.2, footer: 0.2 },
    },
  });
  wsQty.columns = [
    { width: 36 },
    { width: 12 },
    { width: 46 },
  ];

  const qtyHeader = wsQty.addRow(['Tên chính sách', 'Số lượng', 'Khu vực dán']);
  qtyHeader.height = 24;
  qtyHeader.eachCell((cell) => {
    cell.font = {
      name: FONT_NAME,
      size: 11,
      bold: true,
      color: { argb: themeStyle.sheet1HeaderText },
    };
    cell.fill = solidFill(themeStyle.sheet1HeaderFill);
    cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    cell.border = thinBorder;
  });

  let currentQtyRow = 2;
  for (const group of policyGroups) {
    const startRow = currentQtyRow;
    const endRow = startRow + group.items.length - 1;

    group.items.forEach((item, idx) => {
      const r = wsQty.addRow([
        idx === 0 ? group.policyName : '',
        idx === 0 ? group.count : '',
        item.location,
      ]);
      r.height = Math.max(21, Math.min(48, Math.ceil(item.location.length / 44) * 14 + 7));

      const isRowCheck = Boolean(item.needsCheck);
      for (let col = 1; col <= 3; col += 1) {
        const cell = r.getCell(col);
        const shouldHighlight =
          (col === 3 && isRowCheck) || ((col === 1 || col === 2) && group.allNeedsCheck);

        cell.font = {
          name: FONT_NAME,
          size: 10.5,
          color: { argb: shouldHighlight ? themeStyle.highlightText : themeStyle.bodyText },
        };
        if (shouldHighlight) {
          cell.fill = solidFill(themeStyle.highlightFill);
        }
        cell.alignment = {
          horizontal: col === 2 ? 'center' : 'left',
          vertical: 'middle',
          wrapText: true,
        };
        cell.border = thinBorder;
      }
      currentQtyRow += 1;
    });

    if (endRow > startRow) {
      wsQty.mergeCells(startRow, 1, endRow, 1);
      wsQty.mergeCells(startRow, 2, endRow, 2);
    }

    const policyCell = wsQty.getCell(startRow, 1);
    const countCell = wsQty.getCell(startRow, 2);
    policyCell.alignment = { horizontal: 'left', vertical: 'middle', wrapText: true };
    countCell.alignment = { horizontal: 'center', vertical: 'middle' };
    if (group.allNeedsCheck) {
      policyCell.fill = solidFill(themeStyle.highlightFill);
      policyCell.font = {
        name: FONT_NAME,
        size: 10.5,
        color: { argb: themeStyle.highlightText },
      };
      countCell.fill = solidFill(themeStyle.highlightFill);
      countCell.font = {
        name: FONT_NAME,
        size: 10.5,
        color: { argb: themeStyle.highlightText },
      };
    }
  }

  options.onProgress?.('Đang tạo sheet Phan loai theo khu vuc');
  await letScreenUpdate();

  // =========================================================================
  // SHEET 2: Phan loai theo khu vuc (Khu vực dán | Tên chính sách | Ghi chú)
  // =========================================================================
  const wsArea = wb.addWorksheet('Phan loai theo khu vuc', {
    views: [{ state: 'frozen', ySplit: 1 }],
    pageSetup: {
      paperSize: 9,
      orientation: 'landscape',
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      margins: { left: 0.35, right: 0.35, top: 0.4, bottom: 0.4, header: 0.2, footer: 0.2 },
    },
  });
  wsArea.columns = [
    { width: 42 },
    { width: 36 },
    { width: 34 },
  ];

  const areaHeader = wsArea.addRow(['Khu vực dán', 'Tên chính sách', 'Ghi chú']);
  areaHeader.height = 24;
  areaHeader.eachCell((cell) => {
    cell.font = {
      name: FONT_NAME,
      size: 11,
      bold: true,
      color: { argb: themeStyle.sheet2HeaderText },
    };
    cell.fill = solidFill(themeStyle.sheet2HeaderFill);
    cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    cell.border = thinBorder;
  });

  let currentAreaRow = 2;
  for (const group of areaGroups) {
    const startRow = currentAreaRow;
    const endRow = startRow + group.items.length - 1;

    group.items.forEach((item, idx) => {
      const noteText = item.note?.trim() ?? '';
      const r = wsArea.addRow([
        idx === 0 ? group.location : '',
        item.policyName,
        noteText,
      ]);
      const longest = Math.max(item.policyName.length, noteText.length);
      r.height = Math.max(21, Math.min(48, Math.ceil(longest / 36) * 14 + 7));

      const isYellow = Boolean(item.needsCheck);
      for (let col = 1; col <= 3; col += 1) {
        const cell = r.getCell(col);
        const highlightPolicy = col === 2 && isYellow;
        cell.font = {
          name: FONT_NAME,
          size: 10.5,
          color: { argb: highlightPolicy ? themeStyle.highlightText : themeStyle.bodyText },
        };
        if (highlightPolicy) {
          cell.fill = solidFill(themeStyle.highlightFill);
        }
        cell.alignment = {
          horizontal: 'left',
          vertical: 'middle',
          wrapText: true,
        };
        cell.border = thinBorder;
      }
      currentAreaRow += 1;
    });

    if (endRow > startRow) {
      wsArea.mergeCells(startRow, 1, endRow, 1);
    }
    const locCell = wsArea.getCell(startRow, 1);
    locCell.alignment = { horizontal: 'left', vertical: 'middle', wrapText: true };
  }

  const lastAreaRow = Math.max(1, currentAreaRow - 1);
  wsArea.autoFilter = {
    from: { row: 1, column: 1 },
    to: { row: lastAreaRow, column: 3 },
  };

  options.onProgress?.('Đang hoàn tất file Excel Compliance');
  await letScreenUpdate();
  makeWorkbookSafe(wb, options);
  const rawBuffer = (await wb.xlsx.writeBuffer()) as ArrayBuffer;
  return patchExcelBufferForMobileViewers(rawBuffer);
}

export async function downloadComplianceExcel(
  profile: ComplianceFactoryProfile,
  postings: CompliancePostingItem[],
  reportDateIso: string,
  options: WorkbookBuildOptions & { customName?: string; themeOverride?: ComplianceExportTheme } = {},
): Promise<{ filename: string; buffer: ArrayBuffer }> {
  const buffer = await buildComplianceWorkbook(profile, postings, reportDateIso, options);
  const defaultName = getComplianceExcelFilename(profile, reportDateIso);
  const filename = options.customName?.trim()
    ? safeFileName(options.customName, defaultName.replace(/\.xlsx$/, ''), '.xlsx')
    : defaultName;
  triggerExcelDownload(buffer, filename);
  return { filename, buffer };
}
