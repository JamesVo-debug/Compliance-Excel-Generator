import { cleanText } from './textSafety';

/**
 * Turns whatever was pasted (Zalo chat, Notepad, voice text) into one clean line per finding,
 * before any wording is rewritten.
 */
export interface PreparedNoteLine {
  /** What the person typed, for "Ghi chú gốc". */
  raw: string;
  text: string;
  /** True for the 2nd, 3rd… finding split out of one line: they all belong to the same photo. */
  sharesPhoto: boolean;
}

const CHAT_STAMP =
  /^\[?\s*\d{1,2}:\d{2}(?::\d{2})?\s*(?:[ap]m)?\s*,?\s*\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}\s*\]?\s*[^:\n]{1,40}:\s*/i;
const CHAT_NOISE =
  /^(?:\[?\d{1,2}:\d{2}(?::\d{2})?(?:\s*[ap]m)?\]?|\[(?:hình ảnh|ảnh|photo|image|video|sticker|nhãn dán)\]|[-–—_=*~.·•]{2,}|đã (?:nhận|xem))$/i;
const SYMBOL_BULLET = /^(?:[•●○▪▫◦·►▶➤❖✓✔✗✘☐☑☒✅❌⚠📌👉🔴🟠🟡🟢]️?\s*)+/u;
const ARROW_BULLET = /^(?:=>|->|→|⇒)\s*/;
/** "- dây điện" and "-dây điện" are bullets; "-5 độ", "+84…", and "+ quy trình" keep their leading sign. */
const DASH_BULLET = /^[-–—*]\s*(?=[\p{L}("'])|^[-–—*]\s+/u;

function stripBullets(line: string): string {
  let out = line;
  for (let i = 0; i < 4; i += 1) {
    const next = out
      .replace(SYMBOL_BULLET, '')
      .replace(ARROW_BULLET, '')
      .replace(DASH_BULLET, '')
      .trimStart();
    if (next === out || !next) break;
    out = next;
  }
  return out;
}

/** A piece must read like a finding by itself, so "Bình số 1; 2; 3 thiếu phiếu" is never cut up. */
function isStandalone(piece: string): boolean {
  const words = piece.match(/\p{L}{2,}/gu) ?? [];
  return words.length >= 2 && piece.replace(/[^\p{L}]/gu, '').length >= 6;
}

/** "1. … 2. … 3. …" pasted as one line. Numbers must run in order to count as a list. */
function splitNumberedList(line: string): string[] | null {
  const first = line.match(/^(\d{1,3})\s*[.)]\s*(?=\D)/);
  if (!first) return null;
  const pieces: string[] = [];
  let expected = Number(first[1]) + 1;
  let start = 0;
  const marker = /(?:^|\s)(\d{1,3})\s*[.)]\s*(?=[^\d\s])/g;
  marker.lastIndex = first[0].length;
  let m: RegExpExecArray | null;
  while ((m = marker.exec(line)) !== null) {
    if (Number(m[1]) !== expected) continue;
    pieces.push(line.slice(start, m.index).trim());
    start = m.index + m[0].search(/\d/);
    expected += 1;
  }
  if (pieces.length === 0) return null;
  pieces.push(line.slice(start).trim());
  return pieces.every((p) => isStandalone(p.replace(/^\d+\s*[.)]\s*/, ''))) ? pieces : null;
}

function splitOutsideQuotes(line: string, isBreak: (ch: string) => boolean): string[] {
  const out: string[] = [];
  let current = '';
  let depth = 0;
  let quoted = false;
  for (const ch of line) {
    if (ch === '"') quoted = !quoted;
    else if (ch === '(') depth += 1;
    else if (ch === ')') depth = Math.max(0, depth - 1);
    if (!quoted && depth === 0 && isBreak(ch)) {
      out.push(current);
      current = '';
    } else {
      current += ch;
    }
  }
  out.push(current);
  return out.map((p) => p.trim()).filter(Boolean);
}

/** Splits one line that clearly holds several findings; returns a single piece when unsure. */
export function splitRunOnLine(line: string): string[] {
  const pieces = splitOutsideQuotes(line, (ch) => ch === ';' || ch === '•' || ch === '●');
  return pieces.length > 1 && pieces.every(isStandalone) ? pieces : [line];
}

export function prepareNoteLines(text: string): PreparedNoteLine[] {
  const lines = cleanText(text)
    .replace(/[“”„‟«»]/g, '"')
    .replace(/[‘’‚‛]/g, "'")
    .split('\n');
  const out: PreparedNoteLine[] = [];

  for (const original of lines) {
    const raw = original.trim();
    if (!raw) {
      out.push({ raw: '', text: '', sharesPhoto: false });
      continue;
    }
    if (CHAT_NOISE.test(raw)) continue;
    const body = raw.replace(CHAT_STAMP, '').trim();
    if (!body || CHAT_NOISE.test(body)) continue;

    for (const item of splitNumberedList(body) ?? [body]) {
      const hasLeadingAt =
        item.startsWith('@') && !/^@(?:SUM|AVERAGE|COUNT|MIN|MAX|IF)\b/i.test(item);
      const hasTrailingAt = /(?:^|\s)@$/.test(item);
      splitRunOnLine(stripBullets(item)).forEach((piece, i) => {
        const clean = i === 0 ? piece : stripBullets(piece);
        let textOut = clean;
        if (hasLeadingAt && !textOut.startsWith('@')) textOut = `@${textOut}`;
        if (hasTrailingAt && !/(?:^|\s)@$/.test(textOut)) textOut = `${textOut} @`;
        out.push({
          raw: item,
          text: textOut,
          sharesPhoto: i > 0,
        });
      });
    }
  }

  while (out.length > 0 && !out[out.length - 1].text) out.pop();
  return out;
}

export function toDdMmYyyy(raw: string, referenceIso?: string): string | null {
  const m = raw.trim().match(/^(\d{1,2})[./-](\d{1,2})(?:[./-](\d{2}|\d{4}))?$/);
  if (!m) return null;
  const day = Number(m[1]);
  const month = Number(m[2]);
  const ref = /^\d{4}-\d{2}-\d{2}$/.test(referenceIso ?? '')
    ? new Date(`${referenceIso}T00:00:00`)
    : new Date();
  let year: number;
  if (m[3]) {
    year = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
  } else {
    year = ref.getFullYear();
    // "hạn: 05/01" written in December means next January.
    if (ref.getTime() - new Date(year, month - 1, day).getTime() > 180 * 86_400_000) year += 1;
  }
  const date = new Date(year, month - 1, day);
  if (date.getMonth() !== month - 1 || date.getDate() !== day) return null;
  return `${String(day).padStart(2, '0')}.${String(month).padStart(2, '0')}.${year}`;
}

const OWNER_PATTERN =
  /(?:^|[\s,;(\-|])(?:PIC|phụ trách|người (?:phụ trách|thực hiện|làm))\s*:\s*([\p{L}\d .&/]{2,40}?)(?=\s*(?:[,;()|]|-\s|$|\bhạn\b|\bdeadline\b))/iu;
/** Needs a colon or an explicit "hạn xử lý", so "hết hạn 15/11" on an extinguisher stays a note. */
const DUE_PATTERN =
  /(?:^|[\s,;(\-|])(?:(?<!(?:hết|quá|gia|thời)\s)(?:hạn(?: chót)?|deadline)\s*:|hạn (?:xử lý|hoàn thành|khắc phục|HT)\s*:?|xong trước(?: ngày)?)\s*(\d{1,2}[./-]\d{1,2}(?:[./-]\d{2,4})?)(?!\d)/iu;

/** Pulls "PIC: An" and "hạn: 15/12" out of a note into their own columns. */
export function extractOwnerAndDue(
  line: string,
  referenceIso?: string,
): { text: string; owner: string; dueDate: string } {
  let text = line;
  let owner = '';
  let dueDate = '';
  const due = text.match(DUE_PATTERN);
  if (due) {
    const parsed = toDdMmYyyy(due[1], referenceIso);
    if (parsed) {
      dueDate = parsed;
      text = text.replace(due[0], ' ');
    }
  }
  const who = text.match(OWNER_PATTERN);
  if (who) {
    owner = who[1].trim();
    text = text.replace(who[0], ' ');
  }
  if (!owner && !dueDate) return { text: line, owner, dueDate };
  text = text
    .replace(/\(\s*\)/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .replace(/^[\s,;|-]+|[\s,;|(-]+$/g, '')
    .trim();
  return { text, owner, dueDate };
}
