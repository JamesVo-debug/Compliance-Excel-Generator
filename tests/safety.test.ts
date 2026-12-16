import { describe, expect, it } from 'vitest';
import { cloneDefaultDictionary } from '../src/utils/dictionaryStorage';
import { repairDraft } from '../src/utils/draftRepair';
import { assessPhoto, sniffImageDataUrl } from '../src/utils/photoChecks';
import { reviewDraft } from '../src/utils/reviewFlags';
import { friendlyError } from '../src/utils/techLog';
import { cleanText, limitCellText, looksLikeFormula, safeFileName, safeSheetName } from '../src/utils/textSafety';
import { draftOf, JPEG, row } from './helpers';

describe('text', () => {
  it('drops characters that break Excel, keeps Vietnamese and emoji', () => {
    expect(cleanText('Kho\u0000 vải\u0007 ⚠️ 😀')).toBe('Kho vải ⚠️ 😀');
    expect(cleanText('hỏng \uD800 cửa')).toBe('hỏng  cửa');
  });
  it('spots text a spreadsheet could run', () => {
    for (const t of ['=1+1', '+84', '-5', '@SUM(A1)', ' =x', '＝1']) expect(looksLikeFormula(t)).toBe(true);
    expect(looksLikeFormula('dây điện = hở')).toBe(false);
  });
  it('shortens only beyond the Excel limit', () => {
    expect(limitCellText('a'.repeat(32767)).shortened).toBe(false);
    expect(limitCellText('a'.repeat(50000)).text.length).toBeLessThanOrEqual(32767);
  });
  it('makes usable file and tab names', () => {
    expect(safeFileName('Báo cáo 16/12: kho*', 'x')).toBe('Báo cáo 16-12- kho.xlsx');
    expect(safeFileName('a.xlsx', 'x')).toBe('a.xlsx');
    expect(safeFileName('///', 'Báo cáo')).toBe('Báo cáo.xlsx');
    expect(safeFileName('CON', 'x')).not.toBe('CON.xlsx');
    expect(safeSheetName('a/b?c*[d]:' + 'x'.repeat(60)).length).toBeLessThanOrEqual(31);
  });
  it('never shows technical errors', () => {
    expect(friendlyError('t', new Error('QuotaExceededError: IndexedDB'), 'Chưa lưu được')).toBe('Chưa lưu được');
    expect(friendlyError('t', new Error('Tệp này không phải bản sao lưu báo cáo'), 'x')).toBe('Tệp này không phải bản sao lưu báo cáo');
  });
});

describe('opening saved reports', () => {
  it('rejects things that are not reports', () => {
    for (const bad of [null, 5, 'x', [], {}, { sections: 'x' }]) expect(repairDraft(bad)).toBeNull();
  });
  it('fills the gaps in a half-complete one', () => {
    const d = repairDraft({ sections: [{ rows: [{ details: 5, images: [{ dataUrl: 'http://x' }, null] }, null] }, null] });
    expect(d?.sections[0].rows[0]).toMatchObject({ details: '5', area: '', owner: '', images: [] });
    expect(d?.checklist).toEqual([]);
    expect(d?.inspectionDateIso).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
  it('gives duplicated ids new ones', () => {
    const d = repairDraft({ sections: [{ id: 's', rows: [{ id: 'a' }, { id: 'a' }] }] });
    const ids = d!.sections[0].rows.map((r) => r.id);
    expect(new Set(ids).size).toBe(2);
  });
});

describe('review flags', () => {
  const dict = cloneDefaultDictionary();
  const codes = (d: ReturnType<typeof draftOf>, id: string) =>
    (reviewDraft(d, dict).byRow.get(id) ?? []).map((f) => f.code);

  it('points at the exact cells that are missing', () => {
    const bad = row({ id: 'bad', area: '', details: '', category: '' });
    const good = row({ id: 'good' });
    const d = draftOf([good, bad]);
    expect(codes(d, 'bad')).toEqual(expect.arrayContaining(['no-details', 'no-area', 'no-category']));
    expect(codes(d, 'good')).toEqual([]);
  });
  it('forgets a confirmed question until the text changes', () => {
    const r = row({ id: 'r', details: 'dây điện hở; nền nhà bị ướt' });
    const d = draftOf([r]);
    const [flag] = reviewDraft(d, dict).flags;
    expect(flag.code).toBe('several');
    expect(reviewDraft({ ...d, reviewedFlags: [flag.key] }, dict).flags).toEqual([]);
    const changed = draftOf([{ ...r, details: 'dây điện hở; cửa kho bị kẹt' }]);
    expect(reviewDraft({ ...changed, reviewedFlags: [flag.key] }, dict).flags).toHaveLength(1);
  });
  it('flags duplicates, odd dates and unreadable photos', () => {
    const d = draftOf([
      row({ id: 'a' }),
      row({ id: 'b' }),
      row({ id: 'c', details: 'Cửa kho bị kẹt, khó mở', dueDate: '31.02.2026' }),
      row({ id: 'd', details: 'Nền nhà bị ướt, dễ trượt', images: [{ id: 'x', dataUrl: 'data:image/jpeg;base64,', width: 1, height: 1 }] }),
    ]);
    expect(codes(d, 'b')).toContain('duplicate');
    expect(codes(d, 'c')).toContain('bad-date');
    expect(codes(d, 'd')).toContain('photo-broken');
  });
});

describe('photos', () => {
  it('reads the real type, not the label', () => {
    expect(sniffImageDataUrl(JPEG)).toBe('jpeg');
    expect(sniffImageDataUrl(JPEG.replace('jpeg', 'png'))).toBe('jpeg');
    expect(sniffImageDataUrl('data:image/jpeg;base64,')).toBe('invalid');
    expect(sniffImageDataUrl(undefined)).toBe('invalid');
  });
  it('notices dark, bright, blurry and tiny photos, and stays quiet otherwise', () => {
    const w = 64; const h = 64;
    const fill = (fn: (i: number) => number) => Array.from({ length: w * h }, (_, i) => fn(i));
    expect(assessPhoto(fill(() => 10), w, h, 800, 600)).toBe('dark');
    expect(assessPhoto(fill(() => 252), w, h, 800, 600)).toBe('bright');
    expect(assessPhoto(fill((i) => 100 + (i % w) * 0.5), w, h, 800, 600)).toBe('blurry');
    expect(assessPhoto(fill((i) => (i % 3) * 80 + 20), w, h, 800, 600)).toBeUndefined();
    expect(assessPhoto(fill((i) => (i % 3) * 80), w, h, 100, 90)).toBe('small');
  });
});
