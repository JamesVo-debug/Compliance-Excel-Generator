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
