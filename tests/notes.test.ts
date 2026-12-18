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

import { computeEntryPhotoSlotMap } from '../src/utils/notepadParser';
import { reviewDraft } from '../src/utils/reviewFlags';
import { DEFAULT_COMPLIANCE_DICTIONARY } from '../src/data/dictionaryDefaults';
import { blankRow } from '../src/utils/quickReport';

const STAFF_2_DT2_NOTES = `(xưởng may)
Màn chắn gió, đề nghị thay mới
Cửa Exit bị khóa, nên gỡ
(khu giặt tẩy)
Máy sấy, chauw, KT, thiếu tên máy trên giấy KT
Bồn rửa mắt, bổ sung HDSD
(Xưởng 1, trước tổ lập trình)
Gần cửa ra, trên tường có vết nứt, cần trám lại
Vẽ lối thoát hiểm của tổ lập trình
(Tổ cắt phối hàng) (lối thoát hiểm nội bộ)
không được chất thùng lấn lối Exit
Thang máy, bổ sung, "Không mở cửa khi vận hành"
Quy trình giải quyest khiếu nại, cập nhật 2026
không được để đồ dưới máy cắt&trải vải
máy cắt & trải, bổ sung HDSD
máy cắt vòng, k có cover
máy ép nhãn 03 & 04, missing, translated labels + nút dừng khẩn cấp
máy cắt tự động, thiếu HDSD an toàn
(khu hoàn thành)(phòng hút ẩm)
phòng hút ẩm, cập nhật KT + bổ sung B.PCCC
bàn KC vòng 2, nhóm 2, cất các bình hóa chất
bảng thông tin, bs (bổ sung) 12 WRAP, COC CBI
(đóng gói)
đóng gói, phòng 1,2, bs 2x b.PCCC
(kho thành phẩm)
đóng các cửa Exit in compliance to CTPAT
(xưởng SX)
bảng thông tin bên trái, bs 12 WRAP
chuông báo cháy, update, KT 12
máy may, lấn lối Exit route
bảng thông tin bên phải, bs thang bảng lương
máy lập trình, neddle guard bị bể
30-40% máy may, rà soát tất cả các máy may k có bảo hộ kim
nhíp, kéo, kim gãy, k quản lý vật nhọn
(xưởng SX <-> Tổ lập trình)
Đèn exit cần dời lại gần cầu thang (để chỉ đúng hướng)
(phòng mẫu)
missing 2x b.PCCC (for each room)
trước p. mẫu, máy ủi thiếu thảm đứng
(tổ lập trình)(phòng kỹ thuật)
máy cắt laser, bs HDSD, cảnh báo TV
máy cắt thung, bổ sung "ndkc"
(p. lưu trữ hồ sơ - sơ đồ)(tổ lập trình)
bs báo khói
(WC nữ, F2, xưởng may)
Tường nứt
(KV để máy hư)(uống nước)
vẽ vạch đỏ lối thoát hiểm cho khu kệ để nước
(WC Nam&Nữ)
update quy trình khiếu nại
(p. tẩy hàng)
bs báo khói
(p.thay thân)
bs smoke, bpccc
pushbar, tv label
bs exit ->
(kho máy)
"Coi chừng đụng đầu"
bs vạch sọc vàng/đen
bs x3 exit ->
(kv nồi hơi tổ ủi)
+ (bs) ng. vận hành
clean cigarett butts in no smoking area
(kitchen)(kv nấu ăn)
bs smoke detect
gas cylinder, missing chains
gas detector, doesn't work (test by opening lighter near it but no alarm, only red light on/off x5)
(kho rác)
missing, lock
?11, 12 có rác nguy hại k?
+ quy trình thu gom rác nguy hại
(sảnh)(bên hông)(bên ngoài)
dời xe máy khỏi kv cấm để gây cháy
(nhà xe)
k đc đậu xe gần kv máy bơm (chất dễ cháy)
update KT thiết bị pccc
+ quy trình khắc phục sự cố tràn dầu`;

describe('DT2 (KL_A) staff 2 field note habits & DT1 isolation', () => {
  it('separates Khu giặt tẩy from Tổ thay thân for DT2 (KL_A) while keeping them combined for DT1 (TI)', () => {
    const dt2Entries = parseNotepadText('(khu giặt tẩy)\nlỗi 1\n(p. tẩy hàng)\nlỗi 2\n(p.thay thân)\nlỗi 3\n(xưởng SX)\nlỗi 4', {
      factoryId: 'KL_A',
    }).filter((e) => !e.skip);
    expect(dt2Entries.map((e) => e.area)).toEqual([
      'Khu giặt tẩy',
      'Khu giặt tẩy',
      'Tổ thay thân',
      'Xưởng may',
    ]);

    const dt1Entries = parseNotepadText('(khu giặt tẩy)\nlỗi 1\n(p. tẩy hàng)\nlỗi 2\n(p.thay thân)\nlỗi 3\n(xưởng SX)\nlỗi 4', {
      factoryId: 'TI',
    }).filter((e) => !e.skip);
    expect(dt1Entries.map((e) => e.area)).toEqual([
      'Tổ Thay Thân',
      'Tổ Thay Thân',
      'Tổ Thay Thân',
      'Xưởng Sản Xuất 1',
    ]);
  });

  it('parses the full DT2 (KL_A) staff 2 inspection notes accurately', () => {
    const entries = parseNotepadText(STAFF_2_DT2_NOTES, { factoryId: 'KL_A' });
    const active = entries.filter((e) => !e.skip);
    const headers = entries.filter((e) => e.isAreaHeader);

    // Stacked headers combine cleanly and deduplicate synonyms like (kitchen)(kv nấu ăn)
    expect(headers.some((h) => h.area === 'Cắt Phối Hàng - Lối thoát hiểm nội bộ')).toBe(true);
    expect(headers.some((h) => h.area === 'Khu hoàn thành - Phòng hút ẩm')).toBe(true);
    expect(headers.some((h) => h.area === 'Tổ lập trình - Phòng kỹ thuật')).toBe(true);
    expect(headers.some((h) => h.area === 'Phòng lưu trữ hồ sơ - sơ đồ - Tổ lập trình')).toBe(true);
    expect(headers.some((h) => h.area === 'Xưởng may <-> Tổ lập trình')).toBe(true);
    expect(headers.some((h) => h.area === 'Bếp ăn')).toBe(true);
    expect(headers.some((h) => h.area === 'Sảnh - Bên hông - Bên ngoài')).toBe(true);

    const bySource = (needle: string) => {
      const hit = active.find((e) => e.rawLine.includes(needle));
      expect(hit, `Missing parsed entry for: ${needle}`).toBeDefined();
      return hit!;
    };

    // Specific translations & clarifications
    expect(bySource('Cửa Exit bị khóa, nên gỡ').category).toBe('PCCC');
    expect(bySource('Máy sấy, chauw, KT').details).toContain('chưa kiểm tra định kỳ');
    expect(bySource('Thang máy, bổ sung').category).toBe('An toàn');
    expect(bySource('Quy trình giải quyest khiếu nại').details).toContain('giải quyết');
    expect(bySource('Quy trình giải quyest khiếu nại').category).toBe('Hành Chánh');
    expect(bySource('update quy trình khiếu nại').category).toBe('Hành Chánh');
    expect(bySource('máy cắt vòng, k có cover').details).toContain('không có nắp che');
    expect(bySource('máy cắt vòng, k có cover').category).toBe('An toàn');
    expect(bySource('máy ép nhãn 03 & 04').details).toContain('nút dừng khẩn cấp');
    expect(bySource('bàn KC vòng 2').details).toContain('Bàn KC');
    expect(bySource('12 WRAP, COC CBI').details).toContain('12 nguyên tắc WRAP');
    expect(bySource('12 WRAP, COC CBI').details).toContain('quy tắc ứng xử COC CBI');
    expect(bySource('12 WRAP, COC CBI').category).toBe('Hành Chánh');
    expect(bySource('đóng gói, phòng 1,2').details).toContain('2 bình PCCC');
    expect(bySource('in compliance to CTPAT').category).toBe('PCCC');
    expect(bySource('in compliance to CTPAT').details).toContain('C-TPAT');
    expect(bySource('chuông báo cháy, update, KT 12').details).toContain('phiếu kiểm tra định kỳ tháng 12');
    expect(bySource('máy may, lấn lối Exit route').details).not.toContain('lối lối');
    expect(bySource('30-40% máy may').details).not.toMatch(/tháng 5/i);
    expect(bySource('30-40% máy may').details).toContain('không có bảo hộ kim');
    expect(bySource('trước p. mẫu, máy ủi thiếu thảm đứng').details).toContain('thảm đứng chống mỏi');
    expect(bySource('máy cắt thung').details).toContain('Máy cắt thun');
    expect(bySource('máy cắt thung').details).toContain('"Nút dừng khẩn cấp"');
    expect(bySource('bs x3 exit ->').details).toContain('3 biển mũi tên');
    expect(bySource('+ (bs) ng. vận hành').details).toMatch(/^Bổ sung người vận hành/i);
    expect(bySource('clean cigarett butts').category).toBe('PCCC');
    expect(bySource('bs smoke detect').details).not.toContain('đầu đầu');
    expect(bySource('gas cylinder, missing chains').category).toBe('PCCC');
    expect(bySource('gas detector, doesn\'t work').category).toBe('PCCC');
    expect(bySource('+ quy trình thu gom rác nguy hại').details).toMatch(/^Bổ sung quy trình thu gom rác nguy hại/i);

    // Question handling (?11, 12 có rác nguy hại k?)
    const qEntry = bySource('?11, 12 có rác nguy hại k?');
    expect(qEntry.isQuestion).toBe(true);
    expect(qEntry.targetType).toBe('finding');
    expect(qEntry.details).toBe('Tháng 11, 12 có rác nguy hại không?');

    // Photo slot map: question consumes null, subsequent entry gets the next consecutive photo slot
    const slots = computeEntryPhotoSlotMap(entries, false, true);
    expect(slots.get(qEntry.index)).toBeNull();
    const lockEntry = bySource('missing, lock');
    const hazRuleEntry = bySource('+ quy trình thu gom rác nguy hại');
    expect(slots.get(hazRuleEntry.index)).toBe((slots.get(lockEntry.index) ?? -1) + 1);

    // Review flags: question row gets 'question' flag and NO 'no-photo' warning
    const qRow = blankRow({
      area: qEntry.area,
      category: qEntry.category,
      details: qEntry.details,
      isQuestion: true,
    });
    const photoRow = blankRow({
      area: 'Kho máy',
      category: 'PCCC',
      details: 'Bổ sung vạch sọc vàng/đen',
      images: [{ id: 'i1', dataUrl: 'data:image/jpeg;base64,/9j/', width: 10, height: 10 }],
    });
    const summary = reviewDraft(
      { sections: [{ id: 's1', title: 'S1', rows: [photoRow, qRow] }], factoryId: 'KL_A' },
      DEFAULT_COMPLIANCE_DICTIONARY,
    );
    const qFlags = summary.byRow.get(qRow.id) ?? [];
    expect(qFlags.some((f) => f.code === 'question')).toBe(true);
    expect(qFlags.some((f) => f.code === 'no-photo')).toBe(false);
  });
});



