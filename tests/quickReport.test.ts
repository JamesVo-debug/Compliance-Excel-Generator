import { describe, expect, it, vi } from 'vitest';

vi.mock('../src/utils/imageHelpers', async (load) => ({
  ...(await load<object>()),
  stagingPhotoToCroppedImage: async (p: { id: string; dataUrl: string }) => {
    if (p.dataUrl === 'broken') throw new Error('unreadable');
    return { id: `img-${p.id}`, sourceId: p.id, dataUrl: p.dataUrl, width: 800, height: 600 };
  },
}));

import { DEFAULT_COMPLIANCE_DICTIONARY as dictionary } from '../src/data/dictionaryDefaults';
import { StagingPhoto } from '../src/types/report';
import * as q from '../src/utils/quickReport';
import { draftOf, JPEG, photo, row } from './helpers';

const staged = (id: string, dataUrl = JPEG): StagingPhoto => ({
  id,
  name: `${id}.jpg`,
  dataUrl,
  width: 800,
  height: 600,
  addedAt: 1,
});
const rowsOf = (d: ReturnType<typeof draftOf>) => d.sections.flatMap((s) => s.rows);

describe('from notes and photos to rows', () => {
  it('makes one row per photo when there are no notes, skipping an unreadable photo', async () => {
    const plan = q.planQuickReport('', { dictionary });
    const { rows } = await q.buildQuickRows(plan, [staged('a'), staged('x', 'broken'), staged('b')]);
    expect(rows.map((r) => r.images[0].sourceId)).toEqual(['a', 'b']);
  });

  it('works with notes alone', async () => {
    const plan = q.planQuickReport('dây điện hở ở kho vải\nbình pccc hết hạn', { dictionary });
    const { rows } = await q.buildQuickRows(plan, []);
    expect(rows).toHaveLength(2);
    expect(rows.every((r) => r.images.length === 0 && r.details)).toBe(true);
  });

  it('pairs photos with notes in order and reports the ones left over', async () => {
    const photos = [staged('a'), staged('b'), staged('c')];
    const plan = q.planQuickReport('dây điện hở ở kho vải\nbình pccc hết hạn', { dictionary });
    const { rows } = await q.buildQuickRows(plan, photos);
    expect(rows.map((r) => r.images.map((i) => i.sourceId))).toEqual([['a'], ['b']]);
    const draft = { ...q.appendRows(draftOf([]), rows), stagingPhotos: photos };
    expect(q.unusedPhotos(draft).map((p) => p.id)).toEqual(['c']);
  });
});

describe('edits made while reviewing', () => {
  it('duplicates and splits without sharing ids', () => {
    const base = draftOf([row({ details: 'dây điện hở\nthiếu bình pccc', images: [photo('i1')] })]);
    const copied = rowsOf(q.duplicateRow('r1')(base));
    expect(new Set(copied.map((r) => r.id)).size).toBe(2);
    expect(copied[0].images[0].id).not.toBe(copied[1].images[0].id);
    expect(rowsOf(q.splitRow('r1')(base)).map((r) => r.details)).toEqual([
      'Dây điện hở',
      'Thiếu bình pccc',
    ]);
  });

  it('fills only empty cells', () => {
    const base = draftOf([row({ owner: 'Lan' }), row({ id: 'r2' })]);
    const out = rowsOf(q.fillBlanks({ owner: 'Hùng', dueDate: '2026-12-20' })(base));
    expect(out.map((r) => r.owner)).toEqual(['Lan', 'Hùng']);
    expect(out.map((r) => r.dueDate)).toEqual(['2026-12-20', '2026-12-20']);
  });

  it('keeps a photo taken off a row', () => {
    const out = q.detachPhoto('r1', 'i1')(draftOf([row({ images: [photo('i1')] })]));
    expect(rowsOf(out)[0].images).toEqual([]);
    expect(out.stagingPhotos).toHaveLength(1);
  });

  it('never attaches more than three photos', () => {
    const imgs = ['1', '2', '3', '4'].map((i) => photo(i));
    expect(rowsOf(q.attachImages('r1', imgs)(draftOf([row()])))[0].images).toHaveLength(3);
  });

  it('drops only rows that are completely empty', () => {
    const out = q.withoutBlankRows(
      draftOf([q.blankRow({ id: 'e' }), q.blankRow({ id: 'p', images: [photo('i')] }), row()]),
    );
    expect(rowsOf(out).map((r) => r.id)).toEqual(['p', 'r1']);
  });

  it('moving past either end changes nothing', () => {
    const base = draftOf([row(), row({ id: 'r2' })]);
    expect(rowsOf(q.moveRow('r1', -1)(base)).map((r) => r.id)).toEqual(['r1', 'r2']);
    expect(rowsOf(q.moveRow('r1', 1)(base)).map((r) => r.id)).toEqual(['r2', 'r1']);
  });
});

describe('team Zalo workflow, @ dual routing, and duplicate tools', () => {
  it('keeps Staff A and Staff B areas isolated, links @ entries to both table & checklist, and supports 3 manual angles', async () => {
    const photos: StagingPhoto[] = [
      { ...staged('s1'), contributor: 'self' },
      { ...staged('c1'), contributor: 'colleague' },
      { ...staged('c2'), contributor: 'colleague' },
    ];
    const plan = q.planTeamQuickReport(
      'Kho vải: dây điện hở @',
      'Thùng rác không nắp',
      { dictionary },
    );

    const colleagueGroups = plan.groups.filter((g) => g.contributor === 'colleague');
    // Staff A's line must NOT inherit Staff B's last area ("Kho Vải")
    expect(colleagueGroups).toHaveLength(1);
    expect(colleagueGroups[0].area).not.toBe('Kho Vải');
    expect(plan.checklistCount).toBe(1);
    expect(plan.groups.filter((g) => g.isPreAuditPriority)).toHaveLength(1);

    const { rows, checklistItems } = await q.buildQuickRows(plan, photos, {
      0: ['s1', 'c1', 'c2'],
    });
    expect(rows).toHaveLength(2);
    expect(rows[0].isPreAuditPriority).toBe(true);
    expect(rows[0].images.map((img) => img.sourceId)).toEqual(['s1', 'c1', 'c2']);
    expect(checklistItems).toHaveLength(1);
    expect(checklistItems[0].linkedRowId).toBe(rows[0].id);
    expect(checklistItems[0].imageNote).toContain('3 ảnh');
  });

  it('reorders images, transfers between rows, merges duplicates, and syncs @ priority toggle', async () => {
    const { reviewDraft } = await import('../src/utils/reviewFlags');
    const r1 = row({
      id: 'r1',
      area: 'Kho vải',
      details: 'Dây điện bị hở ở tủ điện số 1',
      images: [photo('a', `${JPEG}#a`), photo('b', `${JPEG}#b`)],
      owner: 'An',
    });
    const r2 = row({
      id: 'r2',
      area: 'Kho vải',
      details: 'Dây điện bị hở gần tủ điện số 1',
      images: [photo('c', `${JPEG}#c`), photo('d', `${JPEG}#d`)],
      isPreAuditPriority: true,
    });
    const draft = draftOf([r1, r2]);
    draft.checklist = [
      {
        id: 'chk-2',
        category: 'An toàn',
        area: r2.area,
        details: r2.details,
        owner: '',
        dueDate: '',
        imageNote: '',
        notes: '',
        included: true,
        isPreAuditPriority: true,
        linkedRowId: 'r2',
      },
    ];

    // Fuzzy duplicate detection marks both rows
    const summary = reviewDraft(draft, dictionary);
    expect(summary.duplicateParticipantIds.has('r1')).toBe(true);
    expect(summary.duplicateParticipantIds.has('r2')).toBe(true);
    expect(summary.byRow.get('r2')?.some((f) => f.code === 'duplicate' && f.relatedRowId === 'r1')).toBe(true);

    // Reorder images within row (move index 1 -> index 0)
    const reordered = q.reorderRowImage('r1', 1, 0)(draft);
    expect(rowsOf(reordered)[0].images.map((i) => i.id)).toEqual(['b', 'a']);

    // Transfer image between rows
    const transferred = q.transferPhotoBetweenRows('r1', 'a', 'r2', 'move')(draft);
    expect(rowsOf(transferred)[0].images.map((i) => i.id)).toEqual(['b']);
    expect(rowsOf(transferred)[1].images.map((i) => i.id)).toEqual(['c', 'd', 'a']);

    // Merge r2 into r1 (capped at 3 images, preserves BOTH descriptions, keeps @ priority and updates checklist link)
    const merged = q.mergeDuplicateRows('r1', 'r2')(draft);
    const mergedRows = rowsOf(merged);
    expect(mergedRows).toHaveLength(1);
    expect(mergedRows[0].id).toBe('r1');
    expect(mergedRows[0].images).toHaveLength(3);
    expect(mergedRows[0].details).toContain(r1.details);
    expect(mergedRows[0].details).toContain(r2.details);
    expect(mergedRows[0].isPreAuditPriority).toBe(true);
    expect(merged.checklist[0].linkedRowId).toBe('r1');

    // Merge photos into r1 while keeping r2 as an empty-image card shell ready for other images
    const keptShell = q.mergeDuplicateRows('r1', 'r2', { keepEmptyShell: true })(draft);
    const shellRows = rowsOf(keptShell);
    expect(shellRows).toHaveLength(2);
    expect(shellRows[0].images).toHaveLength(3);
    expect(shellRows[1].id).toBe('r2');
    expect(shellRows[1].images).toEqual([]);
    expect(shellRows[1].details).toBe(r2.details);
    expect(reviewDraft(keptShell, dictionary).duplicateParticipantIds.has('r2')).toBe(false);

    // Toggle @ pre-audit priority off & back on for a fresh row
    const toggledOn = q.togglePreAuditPriority('r1')(draftOf([row({ id: 'r1' })]));
    expect(rowsOf(toggledOn)[0].isPreAuditPriority).toBe(true);
    expect(toggledOn.checklist).toHaveLength(1);
    expect(toggledOn.checklist[0].linkedRowId).toBe('r1');

    const toggledOff = q.togglePreAuditPriority('r1')(toggledOn);
    expect(rowsOf(toggledOff)[0].isPreAuditPriority).toBe(false);
    expect(toggledOff.checklist[0].included).toBe(false);
  });

  it('assigns identical zone colors & shapes across factory zone aliases and neutral for blank areas', async () => {
    const { getBoardZoneVisual } = await import('../src/utils/reportColors');
    const a1 = getBoardZoneVisual('Kho vải', 'TI');
    const a2 = getBoardZoneVisual('Kho Vải', 'TI');
    expect(a1.tone).toBe(a2.tone);
    expect(a1.shape).toBe(a2.shape);
    expect(a1.canonicalArea).toBe('Kho Vải');

    const cuttingAlias = getBoardZoneVisual('Xưởng 3', 'TI');
    const cuttingCanonical = getBoardZoneVisual('Cắt Phối Hàng', 'TI');
    expect(cuttingAlias.tone).toBe(cuttingCanonical.tone);
    expect(cuttingAlias.shape).toBe(cuttingCanonical.shape);

    const blank = getBoardZoneVisual('   ', 'TI');
    expect(blank.tone).toBe('neutral');
  });
});

