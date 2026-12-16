import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { ReportLayoutMode } from '../src/types/report';
import { buildInspectionWorkbook, getInspectionExcelFilename } from '../src/utils/excelExport';
import { cleanAreaLabel, cleanSectionBanner, parseFindingsFromExcelBuffer } from '../src/utils/excelImport';
import { ExportNotice } from '../src/utils/workbookSafety';
import { draftOf, photo, row } from './helpers';

const LAYOUTS: ReportLayoutMode[] = ['ops', 'classic', 'dt2_field', 'dt2_modern'];
const open = async (buffer: ArrayBuffer) => {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer);
  return wb;
};

describe.each(LAYOUTS)('%s report', (layout) => {
  it('copes with everything messy at once', async () => {
    const notices: ExportNotice[] = [];
    const buffer = await buildInspectionWorkbook(
      draftOf(
        [
          row({ id: 'a', details: '=HYPERLINK("http://x","y")', owner: '+84 912', notes: '@SUM(A1)', dueDate: '-5' }),
          row({ id: 'b', details: 'x'.repeat(40000), images: [photo('p1')] }),
          row({ id: 'c', area: 'Nhà ăn', details: 'Nền ướt \u0000\u0007 \uD800 😀 <b>&"', images: [photo('p2', 'data:image/jpeg;base64,'), photo('p3')] }),
          row({ id: 'd', category: '', area: '', details: '' }),
        ],
        layout,
      ),
      { onNotice: (n) => notices.push(n) },
    );
    const wb = await open(buffer);
    let locked = 0;
    for (const ws of wb.worksheets) {
      expect(ws.name.length).toBeLessThanOrEqual(31);
      ws.eachRow((r) => {
        expect(r.height ?? 0).toBeLessThanOrEqual(409);
        r.eachCell((cell) => {
          if (cell.master !== cell) return;
          expect(cell.formula).toBeFalsy();
          const text = cell.text ?? '';
          expect(text.length).toBeLessThanOrEqual(32767);
          expect(text).not.toMatch(/[\u0000-\u0008]/);
          if (text.startsWith('=HYPERLINK')) {
            expect(cell.numFmt).toBe('@');
            locked += 1;
          }
        });
      });
    }
    expect(locked).toBeGreaterThan(0);
    expect(notices.map((n) => n.kind)).toEqual(expect.arrayContaining(['photo-skipped', 'text-shortened']));

    const zip = await JSZip.loadAsync(buffer);
    expect(await zip.file('xl/styles.xml')!.async('string')).toContain('quotePrefix="1"');
    expect(Object.keys(zip.files).filter((f) => /^xl\/media\/.+/.test(f)).length).toBe(2);
  });

  it('opens with no findings, no photos, or an odd date', async () => {
    await expect(buildInspectionWorkbook(draftOf([], layout))).resolves.toBeTruthy();
    await expect(buildInspectionWorkbook({ ...draftOf([row()], layout), inspectionDateIso: 'x/y' })).resolves.toBeTruthy();
  });

  it('reads back the same sections, areas and wording', async () => {
    const rows = [
      row({ id: '1', area: 'Kho vải', details: 'Dây điện hở trong kho' }),
      row({ id: '2', area: 'Nhà ăn', details: 'Nền nhà ăn bị ướt' }),
    ];
    const back = await parseFindingsFromExcelBuffer(await buildInspectionWorkbook(draftOf(rows, layout)));
    expect(back.findings.map((f) => f.sectionTitle)).toEqual(['LỖI MỚI', 'LỖI MỚI']);
    expect(new Set(back.findings.map((f) => `${f.row.area}|${f.row.details}`))).toEqual(
      new Set(rows.map((r) => `${r.area}|${r.details}`)),
    );
    expect(back.inspectionDateIso).toBe('2026-12-16');
  });
});

describe('summary pages', () => {
  it('adds figures and a filterable list after the report', async () => {
    const d = draftOf([
      row({ id: '1', dueDate: '20.12.2026', owner: 'An' }),
      row({ id: '2', area: 'Nhà ăn', category: '5S', details: 'Nền ướt' }),
    ]);
    const wb = await open(await buildInspectionWorkbook(d));
    expect(wb.worksheets.map((w) => w.name)).toEqual(['16.12', 'Lỗi khắc phục khi kiểm tra', 'Tổng hợp', 'Danh sách (lọc)']);
    expect(wb.getWorksheet('Tổng hợp')!.getCell('B4').value).toBe(2);
    const list = wb.getWorksheet('Danh sách (lọc)')!;
    expect(list.autoFilter).toBeTruthy();
    expect(list.getCell('G2').value).toBeInstanceOf(Date);
    const without = await open(await buildInspectionWorkbook({ ...d, includeSummarySheets: false }));
    expect(without.worksheets).toHaveLength(2);
  });

  it('freezes headers, repeats them in print, and sizes the photo column to fit', async () => {
    const none = (await open(await buildInspectionWorkbook(draftOf([row()])))).worksheets[0];
    const three = (await open(await buildInspectionWorkbook(draftOf([row({ images: [photo('a'), photo('b'), photo('c')] })])))).worksheets[0];
    expect(none.views[0]).toMatchObject({ state: 'frozen', ySplit: 3 });
    expect(none.pageSetup.printTitlesRow).toBe('1:3');
    expect(none.getColumn(6).width!).toBeLessThan(40);
    expect(three.getColumn(6).width!).toBeGreaterThan(100);
  });
});

it('builds a 300-finding report with photos', async () => {
  const rows = Array.from({ length: 300 }, (_, i) =>
    row({ id: `r${i}`, area: `Khu ${i % 12}`, details: `Lỗi số ${i}`, images: [photo(`p${i}`)] }),
  );
  const wb = await open(await buildInspectionWorkbook(draftOf(rows)));
  expect(wb.worksheets[0].getImages()).toHaveLength(300);
}, 60000);

it('cleans labels when re-opening a report', () => {
  expect(cleanSectionBanner('▸ LỖI MỚI (2)')).toBe('LỖI MỚI');
  expect(cleanSectionBanner('LỖI MỚI (2 lỗi)')).toBe('LỖI MỚI');
  expect(cleanAreaLabel('Kho vải\nKho hàng')).toBe('Kho vải');
  expect(cleanAreaLabel('Kho hàng')).toBe('Kho hàng');
});

it('keeps the usual file name', () => {
  expect(getInspectionExcelFilename(draftOf([]))).toMatch(/_Factory Tour_16\.12\.2026\.xlsx$/);
});
