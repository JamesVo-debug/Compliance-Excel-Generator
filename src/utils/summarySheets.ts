import ExcelJS from 'exceljs';
import { getFactoryOption } from '../data/presets';
import { FindingRow, InspectionReportDraft } from '../types/report';
import { formatIsoToDdMmYyyy } from './dateHelpers';
import { getCategoryColorStyle } from './reportColors';

const LINE: Partial<ExcelJS.Border> = { style: 'thin', color: { argb: 'FFCBD5E1' } };
const BORDER: Partial<ExcelJS.Borders> = { top: LINE, left: LINE, bottom: LINE, right: LINE };
const FONT: Partial<ExcelJS.Font> = {
  name: 'Times New Roman',
  size: 12,
  color: { argb: 'FF000000' },
};
const BOLD: Partial<ExcelJS.Font> = { ...FONT, bold: true };

const solid = (argb: string): ExcelJS.Fill => ({
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb },
});
const HEADER_FILL = solid('FFE2E8F0');
const TOTAL_FILL = solid('FFF1F5F9');

const NO_AREA = 'Chưa ghi khu vực';
const NO_CATEGORY = 'Chưa phân loại';

interface ListedFinding {
  section: string;
  row: FindingRow;
}

function listFindings(draft: InspectionReportDraft): ListedFinding[] {
  return draft.sections.flatMap((s) =>
    s.rows.map((row) => ({ section: s.title.trim() || 'LỖI MỚI', row })),
  );
}

/** Real dates sort and filter properly in Excel; anything else stays as typed. */
function toCellDate(text: string): Date | string {
  const m = text.trim().match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/);
  if (!m) return text;
  const [day, month, year] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCDate() === day && date.getUTCMonth() === month - 1 ? date : text;
}

/** Most frequent first, so the areas that matter most are at the top. */
function countBy(items: ListedFinding[], pick: (f: ListedFinding) => string): [string, number][] {
  const counts = new Map<string, number>();
  for (const item of items) counts.set(pick(item), (counts.get(pick(item)) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'vi'));
}

const areaOf = (f: ListedFinding) => f.row.area.trim() || NO_AREA;
const categoryOf = (f: ListedFinding) => f.row.category.trim() || NO_CATEGORY;

function addOverviewSheet(
  wb: ExcelJS.Workbook,
  draft: InspectionReportDraft,
  findings: ListedFinding[],
): void {
  const areas = countBy(findings, areaOf);
  const categories = countBy(findings, categoryOf);
  const lastCol = categories.length + 2;

  const ws = wb.addWorksheet('Tổng hợp', {
    pageSetup: {
      paperSize: 9,
      orientation: categories.length > 4 ? 'landscape' : 'portrait',
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
    },
  });
  ws.getColumn(1).width = 34;
  for (let c = 2; c <= lastCol; c += 1) ws.getColumn(c).width = 16;

  const title = ws.getCell('A1');
  title.value = 'TỔNG HỢP KIỂM TRA';
  title.font = { ...BOLD, size: 16 };
  ws.getRow(1).height = 28;
  ws.getCell('A2').value =
    `${getFactoryOption(draft.factoryId).label} · Ngày ${formatIsoToDdMmYyyy(draft.inspectionDateIso)}`;
  ws.getCell('A2').font = FONT;

  const facts: [string, number][] = [
    ['Tổng số lỗi', findings.length],
    ['Số khu vực có lỗi', areas.filter(([name]) => name !== NO_AREA).length],
    ['Số ảnh', findings.reduce((sum, f) => sum + f.row.images.length, 0)],
    ['Đã có người thực hiện', findings.filter((f) => f.row.owner.trim()).length],
    ['Đã có ngày hoàn thành', findings.filter((f) => f.row.dueDate.trim()).length],
  ];
  facts.forEach(([label, value], i) => {
    const row = ws.getRow(4 + i);
    row.height = 20;
    row.getCell(1).value = label;
    row.getCell(2).value = value;
    row.getCell(1).font = FONT;
    row.getCell(2).font = { ...BOLD, size: 14 };
    for (const c of [1, 2]) {
      row.getCell(c).border = BORDER;
      row.getCell(c).alignment = { vertical: 'middle', horizontal: c === 1 ? 'left' : 'center' };
    }
  });

  const headerRowNum = 4 + facts.length + 1;
  const header = ws.getRow(headerRowNum);
  header.height = 34;
  ['Khu vực', ...categories.map(([name]) => name), 'Cộng'].forEach((text, i) => {
    const cell = header.getCell(i + 1);
    cell.value = text;
    cell.font = BOLD;
    cell.border = BORDER;
    cell.alignment = { vertical: 'middle', horizontal: i === 0 ? 'left' : 'center', wrapText: true };
    const isCategory = i > 0 && i <= categories.length;
    cell.fill = isCategory ? solid(getCategoryColorStyle(text).argbBg) : HEADER_FILL;
  });

  const matrix = new Map<string, number>();
  for (const f of findings) {
    const key = `${areaOf(f)}\n${categoryOf(f)}`;
    matrix.set(key, (matrix.get(key) ?? 0) + 1);
  }

  areas.forEach(([area, total], i) => {
    const row = ws.getRow(headerRowNum + 1 + i);
    row.height = Math.max(20, Math.ceil(area.length / 30) * 17 + 3);
    row.getCell(1).value = area;
    categories.forEach(([category], c) => {
      row.getCell(c + 2).value = matrix.get(`${area}\n${category}`) ?? null;
    });
    row.getCell(lastCol).value = total;
    for (let c = 1; c <= lastCol; c += 1) {
      const cell = row.getCell(c);
      cell.font = c === lastCol ? BOLD : FONT;
      cell.border = BORDER;
      cell.alignment = { vertical: 'middle', horizontal: c === 1 ? 'left' : 'center', wrapText: c === 1 };
    }
  });

  const totals = ws.getRow(headerRowNum + 1 + areas.length);
  totals.height = 22;
  [ 'Cộng', ...categories.map(([, n]) => n), findings.length].forEach((value, i) => {
    const cell = totals.getCell(i + 1);
    cell.value = value;
    cell.font = BOLD;
    cell.fill = TOTAL_FILL;
    cell.border = BORDER;
    cell.alignment = { vertical: 'middle', horizontal: i === 0 ? 'left' : 'center' };
  });
}

function addFilterSheet(wb: ExcelJS.Workbook, findings: ListedFinding[]): void {
  const columns: [string, number][] = [
    ['STT', 6],
    ['Mục', 18],
    ['Phân loại', 16],
    ['Khu vực', 24],
    ['Chi tiết', 56],
    ['Người thực hiện', 18],
    ['Ngày hoàn thành', 17],
    ['Số ảnh', 9],
    ['Ghi chú', 30],
  ];
  const ws = wb.addWorksheet('Danh sách (lọc)', {
    views: [{ state: 'frozen', ySplit: 1 }],
    pageSetup: {
      paperSize: 9,
      orientation: 'landscape',
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      printTitlesRow: '1:1',
    },
  });

  const header = ws.getRow(1);
  header.height = 26;
  columns.forEach(([label, width], i) => {
    ws.getColumn(i + 1).width = width;
    const cell = header.getCell(i + 1);
    cell.value = label;
    cell.font = BOLD;
    cell.fill = HEADER_FILL;
    cell.border = BORDER;
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
  });

  findings.forEach(({ section, row }, i) => {
    const excelRow = ws.getRow(i + 2);
    const values = [
      i + 1,
      section,
      row.category,
      row.area,
      row.details,
      row.owner,
      toCellDate(row.dueDate),
      row.images.length,
      row.notes,
    ];
    let lines = 1;
    values.forEach((value, c) => {
      const cell = excelRow.getCell(c + 1);
      cell.value = value;
      cell.font = FONT;
      cell.border = BORDER;
      cell.alignment = {
        vertical: 'top',
        horizontal: [0, 6, 7].includes(c) ? 'center' : 'left',
        wrapText: true,
      };
      if (value instanceof Date) cell.numFmt = 'dd.mm.yyyy';
      if (typeof value === 'string') {
        const perLine = columns[c][1] - 2;
        const needed = value
          .split('\n')
          .reduce((sum, part) => sum + Math.max(1, Math.ceil(part.length / perLine)), 0);
        lines = Math.max(lines, needed);
      }
    });
    excelRow.height = lines * 17 + 4;
  });

  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: findings.length + 1, column: columns.length } };
}

/**
 * Two extra pages after the report itself: key figures, and a plain list that sorts and filters.
 * They must stay after the main page, because re-importing a report reads the first page.
 */
export function addSummarySheets(wb: ExcelJS.Workbook, draft: InspectionReportDraft): void {
  const findings = listFindings(draft);
  if (findings.length === 0) return;
  addOverviewSheet(wb, draft, findings);
  addFilterSheet(wb, findings);
}
