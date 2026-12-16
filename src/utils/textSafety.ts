/** Text rules shared by note reading, the review table and the Excel writer. No DOM access. */

/** Excel refuses (or "repairs") files whose cells hold more than 32,767 characters. */
export const EXCEL_MAX_CELL_CHARS = 32767;
/** Excel's hard limit for a row height, in points. */
export const EXCEL_MAX_ROW_HEIGHT_PT = 409;

const TRUNCATION_MARK = ' … (đã rút gọn vì quá dài)';

/* eslint-disable no-control-regex */
const CONTROL_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\uFFFE\uFFFF]/g;
const INVISIBLE_CHARS = /[\u200B\u2060\uFEFF\u00AD\u200E\u200F\u202A-\u202E\u2066-\u2069]/g;
const LONE_SURROGATES = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;

/**
 * Removes characters that break spreadsheets or keyword matching, and joins split Vietnamese
 * accents (iPhone/Mac text often stores "ệ" as three characters). Never changes the wording.
 */
export function cleanText(raw: unknown): string {
  if (raw === null || raw === undefined) return '';
  return String(raw)
    .replace(LONE_SURROGATES, '')
    .replace(/\r\n?|\u2028|\u2029/g, '\n')
    .replace(CONTROL_CHARS, '')
    .replace(INVISIBLE_CHARS, '')
    .replace(/[\u00A0\u2007\u202F]/g, ' ')
    .normalize('NFC');
}

export function limitCellText(text: string): { text: string; shortened: boolean } {
  if (text.length <= EXCEL_MAX_CELL_CHARS) return { text, shortened: false };
  const cut = text
    .slice(0, EXCEL_MAX_CELL_CHARS - TRUNCATION_MARK.length)
    .replace(/[\uD800-\uDBFF]$/, '');
  return { text: cut + TRUNCATION_MARK, shortened: true };
}

/** True when a spreadsheet could run this text as a formula if it is re-typed or pasted. */
export function looksLikeFormula(text: string): boolean {
  return /^[\s]*[=+\-@＝＋－＠]/.test(text) || /^[\t\r\n]/.test(text);
}

const RESERVED_WINDOWS_NAMES = /^(con|prn|aux|nul|com\d|lpt\d)$/i;

/** Makes a file name that Windows, macOS, iPhone, Zalo and Google Drive all accept. */
export function safeFileName(raw: string, fallback: string, extension = '.xlsx'): string {
  const ext = extension.toLowerCase();
  const strip = (value: string) => {
    let name = cleanText(value).replace(/[\n\t]+/g, ' ').trim();
    if (name.toLowerCase().endsWith(ext)) name = name.slice(0, -ext.length);
    return Array.from(name.replace(/[\\/:*?"<>|]+/g, '-').replace(/\s{2,}/g, ' '))
      .slice(0, 120)
      .join('')
      .replace(/^[.\s-]+|[.\s-]+$/g, '');
  };
  let name = strip(raw) || strip(fallback) || 'Bao cao';
  if (RESERVED_WINDOWS_NAMES.test(name)) name = `${name}_bao cao`;
  return `${name}${ext}`;
}

/** Excel tab names: 31 characters at most, no \ / ? * [ ] : and no leading/trailing apostrophe. */
export function safeSheetName(raw: string, fallback = 'Báo cáo'): string {
  const name = cleanText(raw)
    .replace(/[\\/?*[\]:\n\t]+/g, '-')
    .trim()
    .slice(0, 31)
    .replace(/^'+|'+$/g, '')
    .trim();
  return name || fallback;
}
