import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';
import { createDefaultComplianceState } from '../src/data/complianceProfiles';
import { CompliancePostingItem } from '../src/types/compliance';
import {
  classifyFindingForCompliance,
  extractComplianceTasksFromDrafts,
} from '../src/utils/complianceClassifier';
import {
  buildComplianceClipboardText,
  buildComplianceWorkbook,
  getComplianceExcelFilename,
  groupPostingsByArea,
  groupPostingsByPolicy,
} from '../src/utils/complianceExcelExport';
import { draftOf, row } from './helpers';

describe('compliance auto-classifier', () => {
  it('captures legal document, translation, printing, and procurement tasks', () => {
    expect(classifyFindingForCompliance({ details: 'Cập nhật SMSD hóa chất tẩy rửa' }).matched).toBe(true);
    expect(classifyFindingForCompliance({ details: 'Thiếu MSDS tiếng Việt ở kho hóa chất' }).taskType).toBe('verify');
    expect(classifyFindingForCompliance({ details: 'Careismatic COC chưa có bản dịch tiếng Việt' }).taskType).toBe('translate');
    expect(classifyFindingForCompliance({ details: 'In lại bảng Quy tắc ứng xử Disney trên bảng tin' }).taskType).toBe('print');
    expect(classifyFindingForCompliance({ details: 'Cần mua sắm thêm bảng thông tin khu Xuất hàng' }).taskType).toBe('procure');
    expect(classifyFindingForCompliance({ details: 'Chính sách môi trường 2026 cần cập nhật bản mới' }).taskType).toBe('update');
    expect(classifyFindingForCompliance({ details: 'Thiếu 12 nguyên tắc WRAP tiếng Việt' }).matched).toBe(true);
    expect(classifyFindingForCompliance({ details: 'Bổ sung Quy trình khiếu nại ở thùng thư góp ý' }).matched).toBe(true);
  });

  it('strictly excludes mechanical and operational tasks', () => {
    const excludedNotes = [
      'nhân viên vận hành máy: chưa ghi tên trên bảng máy',
      'Thiếu lịch kiểm tra định kỳ máy ép nhiệt',
      'Bình PCCC 05 thiếu phiếu kiểm tra định kỳ',
      'KT bPCC khu vực cắt trước ngày 20',
      'Cập nhật maintenance schedule xưởng B',
      'Thiếu machine check note hàng ngày',
    ];
    for (const note of excludedNotes) {
      const res = classifyFindingForCompliance({ details: note });
      expect(res.matched, `Expected excluded: "${note}"`).toBe(false);
      expect(res.excluded, `Expected excluded flag: "${note}"`).toBe(true);
    }
  });
});

describe('DT2 simplified 2-sheet compliance Excel export', () => {
  it('auto-counts exact policy quantities (including fixing MSDS nhớt castrol to 6)', () => {
    const state = createDefaultComplianceState();
    const dt2 = state.DT2;
    const groups = groupPostingsByPolicy(dt2.postings);
    const countMap = new Map(groups.map((g) => [g.policyName, g.count]));

    expect(countMap.get('Chính sách an ninh')).toBe(7);
    expect(countMap.get('Chính sách môi trường')).toBe(2);
    expect(countMap.get('Chính sách trách nhiệm xã hội')).toBe(2);
    expect(countMap.get('Quy trình khiếu nại khiếu kiện')).toBe(3);
    expect(countMap.get('Quy trình xử lý rác thải nguy hại')).toBe(1);
    expect(countMap.get('MSDS dầu diesel')).toBe(3);
    // Senior screenshot listed 6 locations under MSDS nhớt castrol with a manual typo of 5
    expect(countMap.get('MSDS nhớt castrol')).toBe(6);
    expect(countMap.get('MSDS gas')).toBe(1);
    expect(countMap.get('Quy trình khắc phục rò rỉ gas')).toBe(1);
    expect(countMap.get('MSDS Ô Mô')).toBe(3);
    expect(countMap.get('Quy chế tính lương')).toBe(2);
    expect(countMap.get('Quy trình khắc phục sự cố tràn dầu')).toBe(2);

    // Check-again brand items
    expect(countMap.get('COC CBI')).toBe(4);
    expect(countMap.get('COC Disney')).toBe(4);
    expect(countMap.get('12 nguyên tắc WRAP')).toBe(2);
    expect(countMap.get('Chứng chỉ WRAP')).toBe(2);
    expect(countMap.get('Disney FAMA')).toBe(2);
  });

  it('exports exact 2 sheets ("So luong" & "Phan loai theo khu vuc") with vertical merges, auto-filter, yellow highlights, and auto-synced DT2 A&B issues', async () => {
    const state = createDefaultComplianceState();
    const dt2 = state.DT2;
    const draftA = draftOf([
      row({ id: 'rA1', area: 'Bảng thông tin xưởng A', details: 'Dịch Careismatic COC sang tiếng Việt' }),
      row({ id: 'rA2', area: 'Xưởng may', details: 'KT bPCC bình số 3' }),
    ]);
    draftA.factoryId = 'KL_A';

    const draftB = draftOf([
      row({ id: 'rB1', area: 'Kho hóa chất', details: 'Bổ sung phiếu an toàn hóa chất MSDS mới' }),
      row({ id: 'rB2', area: 'Xưởng may', details: 'nhân viên vận hành máy: thiếu tên' }),
    ]);
    draftB.factoryId = 'KL_B';

    const autoTasks = extractComplianceTasksFromDrafts(
      [
        { factoryId: 'KL_A', draft: draftA },
        { factoryId: 'KL_B', draft: draftB },
      ],
      dt2,
    );
    expect(autoTasks).toHaveLength(2);
    expect(autoTasks.map((t) => t.sourceRowId)).toEqual(['rA1', 'rB1']);

    const autoPostings: CompliancePostingItem[] = autoTasks.map((t) => ({
      id: `auto_post_${t.sourceRowId}`,
      policyName: t.details,
      location: t.area,
      note: 'Check lại xem có chưa rồi bổ sung',
      needsCheck: true,
      origin: 'auto',
      sourceRowId: t.sourceRowId,
    }));

    const combined = [...dt2.postings, ...autoPostings];
    const filename = getComplianceExcelFilename(dt2, '2026-12-18');
    expect(filename).toBe('DT2_Compliance_BaoCao_18.12.2026.xlsx');

    const buf = await buildComplianceWorkbook(dt2, combined, '2026-12-18');
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf);

    // Exact 2 sheet names
    expect(wb.worksheets.map((ws) => ws.name)).toEqual([
      'So luong',
      'Phan loai theo khu vuc',
    ]);

    // Sheet 1 assertions
    const wsQty = wb.getWorksheet('So luong')!;
    expect((wsQty.getRow(1).values as unknown[]).slice(1)).toEqual([
      'Tên chính sách',
      'Số lượng',
      'Khu vực dán',
    ]);
    expect(wsQty.getCell('A2').value).toBe('Chính sách an ninh');
    expect(wsQty.getCell('B2').value).toBe(7);

    // Vertical merges exist on Sheet 1
    expect((wsQty.model.merges ?? []).length).toBeGreaterThan(5);
    expect(wsQty.model.merges).toContain('A2:A8');
    expect(wsQty.model.merges).toContain('B2:B8');

    // Verify MSDS nhớt castrol is counted as 6
    let foundCastrolCount: unknown = null;
    wsQty.eachRow((r, rowNum) => {
      if (rowNum > 1 && r.getCell(1).value === 'MSDS nhớt castrol') {
        foundCastrolCount = r.getCell(2).value;
      }
    });
    expect(foundCastrolCount).toBe(6);

    // Verify auto-detected DT2 items are present in Sheet 1
    const qtyPolicies: string[] = [];
    wsQty.eachRow((r, rowNum) => {
      if (rowNum > 1 && r.getCell(1).value) qtyPolicies.push(String(r.getCell(1).value));
    });
    expect(qtyPolicies).toContain('Dịch Careismatic COC sang tiếng Việt');
    expect(qtyPolicies).toContain('Bổ sung phiếu an toàn hóa chất MSDS mới');

    // Sheet 2 assertions
    const wsArea = wb.getWorksheet('Phan loai theo khu vuc')!;
    expect((wsArea.getRow(1).values as unknown[]).slice(1)).toEqual([
      'Khu vực dán',
      'Tên chính sách',
      'Ghi chú',
    ]);
    expect(wsArea.autoFilter).toBeTruthy();
    expect((wsArea.model.merges ?? []).length).toBeGreaterThan(5);

    const areaGroups = groupPostingsByArea(combined);
    const firstArea = areaGroups[0].location;
    expect(wsArea.getCell('A2').value).toBe(firstArea);

    // Verify yellow highlight & exact note on all 5 check-again brand items
    const expectedYellow = new Set([
      'COC CBI',
      'COC Disney',
      '12 nguyên tắc WRAP',
      'Chứng chỉ WRAP',
      'Disney FAMA',
    ]);
    const seenYellow = new Set<string>();
    wsArea.eachRow((r, rowNum) => {
      if (rowNum === 1) return;
      const policy = String(r.getCell(2).value ?? '');
      if (expectedYellow.has(policy)) {
        seenYellow.add(policy);
        expect((r.getCell(2).fill as ExcelJS.FillPattern).fgColor?.argb).toBe('FFFFFF00');
        expect(r.getCell(3).value).toBe('Check lại xem có chưa rồi bổ sung');
      }
    });
    expect(Array.from(seenYellow).sort()).toEqual(Array.from(expectedYellow).sort());
  });

  it('supports pastel and matcha themes with neutral polite tone in both Excel and Zalo summary', async () => {
    const state = createDefaultComplianceState();
    const dt2 = state.DT2;

    for (const theme of ['classic', 'pastel', 'matcha'] as const) {
      const themedProfile = { ...dt2, exportTheme: theme };
      const buf = await buildComplianceWorkbook(themedProfile, dt2.postings, '2026-12-18');
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(buf);
      expect(wb.worksheets.map((ws) => ws.name)).toEqual([
        'So luong',
        'Phan loai theo khu vuc',
      ]);

      wb.worksheets.forEach((ws) => {
        ws.eachRow((r) => {
          r.eachCell((cell) => {
            expect(String(cell.value ?? '')).not.toMatch(/\b(nha|nhé|nè|Cố lên)\b/i);
          });
        });
      });

      const wsQty = wb.getWorksheet('So luong')!;
      if (theme === 'pastel') {
        expect((wsQty.getCell('A1').fill as ExcelJS.FillPattern).fgColor?.argb).toBe('FFF9A8D4');
      } else if (theme === 'matcha') {
        expect((wsQty.getCell('A1').fill as ExcelJS.FillPattern).fgColor?.argb).toBe('FFA7D7B8');
      }

      const zalo = buildComplianceClipboardText(themedProfile, dt2.postings, '2026-12-18');
      expect(zalo).not.toMatch(/\b(nha|nhé|nè|Cố lên)\b/i);
      expect(zalo).toContain('MSDS nhớt castrol: 6');
    }
  });
});
