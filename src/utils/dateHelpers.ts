export function getTodayIsoDate(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function formatIsoToDdMmYyyy(isoDate: string): string {
  const parts = isoDate.split('-');
  if (parts.length !== 3) return isoDate;
  const [yyyy, mm, dd] = parts;
  return `${dd}.${mm}.${yyyy}`;
}

export function formatIsoToSheetTabName(isoDate: string): string {
  const parts = isoDate.split('-');
  if (parts.length !== 3) return 'BaoCao';
  const [, mm, dd] = parts;
  return `${dd}.${mm}`;
}

export function formatTimestampTime(ts: number): string {
  const d = new Date(ts);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const ss = String(d.getSeconds()).padStart(2, '0');
  return `${hh}:${mm}:${ss}`;
}

/**
 * Helper to increment "Tổ X" / "Máy Y" / "Bình PCCC Z" numbers when duplicating a row.
 */
export function incrementTrailingNumberInText(text: string, target: 'to' | 'may' | 'binh'): string {
  if (target === 'to') {
    return text.replace(/(Tổ\s+)(\d+)/i, (_, prefix, num) => `${prefix}${Number(num) + 1}`);
  }
  if (target === 'may') {
    return text.replace(/(Máy\s+)(\d+)/i, (_, prefix, num) => `${prefix}${Number(num) + 1}`);
  }
  return text.replace(/(Bình\s+PCCC\s+)(\d+)/i, (_, prefix, num) => `${prefix}${Number(num) + 1}`);
}
