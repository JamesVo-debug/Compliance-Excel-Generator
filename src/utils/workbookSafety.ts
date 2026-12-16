import ExcelJS from 'exceljs';
import {
  cleanText,
  EXCEL_MAX_CELL_CHARS,
  EXCEL_MAX_ROW_HEIGHT_PT,
  limitCellText,
  looksLikeFormula,
} from './textSafety';

export interface ExportNotice {
  kind: 'photo-skipped' | 'text-shortened';
  /** Plain sentence for the download screen. */
  message: string;
}

export interface WorkbookBuildOptions {
  onNotice?: (notice: ExportNotice) => void;
  onProgress?: (message: string) => void;
}

/** Lets the progress text appear while a large report is being put together. */
export const letScreenUpdate = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

/** Text shown in the report itself where a photo could not be opened. */
export const unreadablePhotoText = (count: number) => `(${count} ảnh không mở được)`;

export function photoSkippedNotice(count: number, details: string): ExportNotice {
  const name = details.trim().slice(0, 60);
  return {
    kind: 'photo-skipped',
    message: `${count} ảnh không mở được${name ? ` ở lỗi "${name}"` : ''}. Phần còn lại vẫn đầy đủ.`,
  };
}

/** Marker format; {@link applyTextLockToStyles} turns it into Excel's "treat as text" attribute. */
const TEXT_LOCK_FORMAT = '@';

/**
 * Last pass over every sheet, shared by all report layouts: cleans text, keeps cells within
 * Excel's limits, and locks anything that looks like a formula as plain text. Wording is never
 * altered, so a note that starts with "-" or "=" still reads exactly as typed.
 */
export function makeWorkbookSafe(wb: ExcelJS.Workbook, options: WorkbookBuildOptions = {}): void {
  for (const ws of wb.worksheets) {
    ws.eachRow({ includeEmpty: false }, (row) => {
      if (row.height && row.height > EXCEL_MAX_ROW_HEIGHT_PT) row.height = EXCEL_MAX_ROW_HEIGHT_PT;

      row.eachCell({ includeEmpty: false }, (cell) => {
        if (cell.isMerged && cell.master !== cell) return;
        const value = cell.value;
        let shown = '';
        let shortened = false;

        if (typeof value === 'string') {
          const limited = limitCellText(cleanText(value));
          shown = limited.text;
          shortened = limited.shortened;
          if (shown !== value) cell.value = shown;
        } else if (value && typeof value === 'object' && 'richText' in value) {
          let room = EXCEL_MAX_CELL_CHARS;
          const parts = value.richText.map((part) => {
            const clean = cleanText(part.text);
            const text = clean.slice(0, Math.max(0, room));
            if (text.length < clean.length) shortened = true;
            room -= text.length;
            return { ...part, text };
          });
          shown = parts.map((p) => p.text).join('');
          cell.value = { richText: parts };
        } else {
          return;
        }

        if (looksLikeFormula(shown)) cell.numFmt = TEXT_LOCK_FORMAT;
        if (shortened) {
          options.onNotice?.({
            kind: 'text-shortened',
            message: `Trang "${ws.name}", dòng ${row.number}: nội dung quá dài nên đã được rút gọn.`,
          });
        }
      });
    });
  }
}

/**
 * ExcelJS cannot write `quotePrefix`, the attribute behind Excel's leading-apostrophe behaviour.
 * It keeps the cell as text even after someone double-clicks it and presses Enter.
 */
export function applyTextLockToStyles(stylesXml: string): string {
  return stylesXml.replace(/<xf\b[^>]*\bnumFmtId="49"[^>]*>/g, (tag) =>
    tag.includes('quotePrefix') ? tag : tag.replace('<xf', '<xf quotePrefix="1"'),
  );
}
