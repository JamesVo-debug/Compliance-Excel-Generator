import { describe, expect, it } from 'vitest';
import { extractOwnerAndDue, prepareNoteLines, splitRunOnLine, toDdMmYyyy } from '../src/utils/notePrep';
import {
  buildGroupedFindingPreviews,
  materializeFindingsFromEntries,
  parseNotepadText,
} from '../src/utils/notepadParser';

const findings = (text: string) => parseNotepadText(text).filter((e) => !e.skip);
const texts = (text: string) => prepareNoteLines(text).map((l) => l.text);

describe('messy notes', () => {
  it('splits one long line of numbered findings', () => {
    expect(texts('1. Kho vải dây điện hở 2. Chuyền 3 thiếu bao tay 3. Nhà ăn nền ướt')).toHaveLength(3);
  });

  it('splits on semicolons only when every piece reads as a finding', () => {
    expect(splitRunOnLine('dây điện hở; nền nhà bị ướt')).toHaveLength(2);
    expect(splitRunOnLine('Bình số 1; 2; 3 thiếu phiếu')).toHaveLength(1);
    expect(splitRunOnLine('bảng "cấm lửa; cấm hút" bị mờ')).toHaveLength(1);
  });

  it('removes bullets and chat stamps but keeps values', () => {
    expect(texts('• Kho vải dây điện hở')).toEqual(['Kho vải dây điện hở']);
    expect(texts('☐ - Kho vải dây điện hở')).toEqual(['Kho vải dây điện hở']);
    expect(texts('[08:15, 15/12/2026] An: Kho vải dây điện hở')).toEqual(['Kho vải dây điện hở']);
    expect(texts('-5 độ trong kho lạnh')).toEqual(['-5 độ trong kho lạnh']);
    expect(texts('[Hình ảnh]\n08:15\nNhà ăn nền ướt')).toEqual(['Nhà ăn nền ướt']);
  });

  it('joins iPhone-style split accents', () => {
    expect(texts('Kho vải dây điện hở'.normalize('NFD'))).toEqual(['Kho vải dây điện hở']);
  });

  it('never turns the machine word "may" into the month of May', () => {
    for (const note of ['chuyen 3, may may thieu bao ve kim', 'Chuyền 3: máy may thiếu bảo vệ kim']) {
      const out = findings(note).map((e) => `${e.area} ${e.details}`).join(' ');
      expect(out).not.toMatch(/tháng 5/i);
    }
  });

  it('reads "May" as sewing unless the note is plainly about a date', () => {
    const out = (t: string) => findings(t).map((e) => `${e.area} ${e.details}`).join(' ');
    for (const note of ['Máy May', 'MÁY MAY hỏng', 'Cắt & May', 'Cắt/May', 'Khu Cắt, May', 'Công đoạn: Cắt, May, Ủi', 'KT May', 'Thiếu May']) {
      expect(out(note)).not.toMatch(/tháng/i);
    }
    expect(out('sep nhac don dep')).not.toMatch(/tháng/i);
    for (const note of ['maint. sheet, missing, for May', 'KT May 2025', 'KT tháng 4, May', 'maint. sheet, missing, for Apr & May']) {
      expect(out(note)).toMatch(/tháng 5/i);
    }
  });

  it('keeps measurements, times and phone numbers', () => {
    const out = (t: string) => findings(t).map((e) => `${e.area} ${e.details}`).join(' ');
    expect(out('3.5m dây điện hở ở kho vải')).toContain('3.5m');
    expect(out('Kho vải: gọi +84 912 345 678 để sửa cửa')).toContain('+84 912 345 678');
  });

  it('reads the owner and the due date into their own fields', () => {
    expect(extractOwnerAndDue('Dây điện hở, PIC: An, hạn: 20/12', '2026-12-16')).toEqual({
      text: 'Dây điện hở',
      owner: 'An',
      dueDate: '20.12.2026',
    });
    expect(extractOwnerAndDue('Bình chữa cháy hết hạn 15/11', '2026-12-16').dueDate).toBe('');
  });

  it('puts a January date written in December into next year and refuses impossible dates', () => {
    expect(toDdMmYyyy('05/01', '2026-12-16')).toBe('05.01.2027');
    expect(toDdMmYyyy('31/02', '2026-12-16')).toBeNull();
  });

  it('survives empty, symbol-only and hostile input', () => {
    for (const t of ['', '   \n\n ', '----\n***\n???', '\u0000\u0007', '😀😀', '((((((', '"', ':::', '=1+1'.repeat(500)]) {
      expect(() => parseNotepadText(t)).not.toThrow();
    }
  });

  it('keeps a note that looks like a formula word for word', () => {
    const [entry] = parseNotepadText('=HYPERLINK("http://x","bấm")', { rewriteToFormal: false });
    expect(`${entry.area}${entry.details}`).toContain('HYPERLINK');
  });

  it('handles 2,000 lines without freezing', () => {
    const big = Array.from({ length: 2000 }, (_, i) => `Kho vải: dây điện hở ở tủ số ${i}, thieu nap che`).join('\n');
    const started = performance.now();
    expect(findings(big)).toHaveLength(2000);
    expect(performance.now() - started).toBeLessThan(8000);
  }, 20000);
});

describe('pairing photos with notes', () => {
  const photo = (n: number) => ({
    id: `p${n}`, name: `${n}.jpg`, dataUrl: 'data:image/jpeg;base64,/9j/', width: 10, height: 10, addedAt: n,
  });

  it('lets blank lines be skipped without using up a photo', () => {
    const entries = parseNotepadText('Kho vải: dây điện hở\n\nNhà ăn: nền ướt');
    const groups = buildGroupedFindingPreviews(entries, false, false, false);
    expect(groups.map((g) => g.photoIndices)).toEqual([[0], [1]]);
  });

  it('gives findings split from one line the same photo', () => {
    const entries = parseNotepadText('Kho vải: dây điện hở; lối đi bị chặn\nNhà ăn: nền ướt');
    const groups = buildGroupedFindingPreviews(entries, false, false, false);
    expect(groups.map((g) => g.photoIndices[0])).toEqual([0, 0, 1]);
  });

  it('works with more notes than photos', async () => {
    const entries = parseNotepadText('Kho vải: dây điện hở\nNhà ăn: nền ướt');
    const rows = await materializeFindingsFromEntries(entries, [null], false, false, false);
    expect(rows).toHaveLength(2);
    expect(rows.every((r) => r.images.length === 0)).toBe(true);
    void photo;
  });
});

describe('areas named inside a sentence', () => {
  const areas = (text: string, factoryId = 'TI') =>
    parseNotepadText(text, { factoryId }).map((e) => e.area);

  it('reads them without changing the wording', () => {
    const [a] = parseNotepadText('kho vải dây điện hở', { factoryId: 'TI' });
    expect([a.area, a.details]).toEqual(['Kho Vải', 'Kho vải dây điện hở']);
    expect(areas('nền ướt ở nhà ăn')).toEqual(['Căn Tin & May Mẫu']);
    expect(areas('nền ướt ở nhà ăn', 'EB')).toEqual(['Nhà ăn']);
    expect(areas('day dien ho o kho vai')).toEqual(['Kho Vải']);
  });

  it('does not choose between two areas or match part of a word', () => {
    expect(areas('dây điện nối từ kho vải sang nhà ăn, hở')[0]).toBe('');
    expect(areas('máy số 12 ở xưởng 20 kêu to')[0]).not.toBe('Xưởng 2 · Tầng 2');
  });

  it('marks an area carried over from the line above, but not one from a heading', () => {
    expect(
      parseNotepadText('kho vải: dây điện hở\nbình chữa cháy hết hạn').map((e) => e.areaCarriedOver),
    ).toEqual([false, true]);
    expect(
      parseNotepadText('(kho vải)\nbình chữa cháy hết hạn').at(-1)?.areaCarriedOver,
    ).toBe(false);
  });
});

describe('@ pre-audit priority marker (prefix & suffix)', () => {
  it('recognizes @ as both prefix and suffix while keeping emails and @SUM formulas intact', () => {
    const entries = parseNotepadText(
      [
        '@ Kho vải: dây điện hở, cần bọc lại',
        'Nhà ăn: nền ướt trơn trượt @',
        'Chuyền 2: thiếu bảo vệ kim, PIC: An, hạn: 20/12 @',
        'Liên hệ audit@company.com để lấy biểu mẫu',
        '@SUM(A1:A5)',
      ].join('\n'),
    );

    expect(entries[0].targetType).toBe('checklist');
    expect(entries[0].isPreAuditPriority).toBe(true);
    expect(entries[0].details).not.toContain('@');

    expect(entries[1].targetType).toBe('checklist');
    expect(entries[1].isPreAuditPriority).toBe(true);
    expect(entries[1].details).not.toMatch(/@$/);

    expect(entries[2].targetType).toBe('checklist');
    expect(entries[2].owner).toBe('An');
    expect(entries[2].dueDate).toBe('20.12.2026');
    expect(entries[2].details).not.toContain('@');

    expect(entries[3].targetType).toBe('finding');
    expect(entries[3].details).toContain('audit@company.com');

    expect(entries[4].targetType).toBe('finding');
    expect(entries[4].details).toContain('@SUM(A1:A5)');
  });

  it('propagates trailing @ suffix across semicolon-split pieces', () => {
    const prepared = prepareNoteLines('Kho vải: dây điện hở; lối đi bị chặn @');
    expect(prepared).toHaveLength(2);
    expect(prepared.every((p) => p.text.includes('@'))).toBe(true);
  });

  it('routes @ items into both findings and checklist when includeChecklistInFindings is enabled', () => {
    const entries = parseNotepadText('Kho vải: dây điện hở @\nNhà ăn: thiếu bảng nội quy');
    const withoutDual = buildGroupedFindingPreviews(entries, false, false, false, false);
    const withDual = buildGroupedFindingPreviews(entries, false, false, false, true);

    expect(withoutDual).toHaveLength(1);
    expect(withDual).toHaveLength(2);
    expect(withDual[0].isPreAuditPriority).toBe(true);
  });
});


