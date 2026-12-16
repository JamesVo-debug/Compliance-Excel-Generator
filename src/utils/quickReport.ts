import { createId } from '../data/presets';
import { ComplianceDictionary } from '../types/dictionary';
import {
  ChecklistItem,
  CroppedImage,
  FindingRow,
  InspectionReportDraft,
  StagingPhoto,
} from '../types/report';
import { stagingPhotoToCroppedImage } from './imageHelpers';
import { splitRunOnLine } from './notePrep';
import {
  buildGroupedFindingPreviews,
  GroupedImportPreview,
  inferCategoryWithReason,
  materializeChecklistItemsFromEntries,
  materializeFindingsFromEntries,
  ParsedNotepadEntry,
  parseNotepadText,
} from './notepadParser';
import { hasDescription } from './reviewFlags';
import { logTechnical } from './techLog';

/** The steps behind the quick report: notes + photos → rows, and every edit made in review. */

export interface QuickPlan {
  entries: ParsedNotepadEntry[];
  groups: GroupedImportPreview[];
  checklistCount: number;
}

export function planQuickReport(
  notes: string,
  ctx: { dictionary: ComplianceDictionary; factoryId?: string; inspectionDateIso?: string },
): QuickPlan {
  const entries = parseNotepadText(notes, ctx);
  return {
    entries,
    groups: buildGroupedFindingPreviews(entries, true, false, false),
    checklistCount: entries.filter((e) => !e.skip && e.targetType === 'checklist').length,
  };
}

export function blankRow(over: Partial<FindingRow> = {}): FindingRow {
  return {
    id: createId('row'),
    category: '',
    area: '',
    details: '',
    owner: '',
    dueDate: '',
    images: [],
    notes: '',
    ...over,
  };
}

/** Notes become rows, each with its photo; with no notes, every photo becomes a row to describe. */
export async function buildQuickRows(
  plan: QuickPlan,
  photos: StagingPhoto[],
): Promise<{ rows: FindingRow[]; checklistItems: ChecklistItem[] }> {
  const checklistItems = materializeChecklistItemsFromEntries(plan.entries);
  if (plan.groups.length > 0 || checklistItems.length > 0) {
    const rows = await materializeFindingsFromEntries(plan.entries, photos, true, false, false);
    return { rows, checklistItems };
  }
  const rows: FindingRow[] = [];
  for (const photo of photos) {
    try {
      rows.push(blankRow({ images: [await stagingPhotoToCroppedImage(photo)] }));
    } catch (err) {
      logTechnical('Ghép ảnh vào dòng', err, photo.name);
    }
  }
  return { rows, checklistItems };
}

export function unusedPhotos(
  draft: Pick<InspectionReportDraft, 'sections' | 'stagingPhotos'>,
): StagingPhoto[] {
  const used = new Set(
    draft.sections.flatMap((s) => s.rows.flatMap((r) => r.images.map((im) => im.sourceId))),
  );
  return draft.stagingPhotos.filter((p) => !used.has(p.id));
}

type Update = (draft: InspectionReportDraft) => InspectionReportDraft;

const mapRows =
  (fn: (rows: FindingRow[]) => FindingRow[]): Update =>
  (draft) => ({
    ...draft,
    sections: draft.sections.map((s) => {
      const rows = fn(s.rows);
      return rows === s.rows ? s : { ...s, rows };
    }),
  });

const onRow = (rowId: string, fn: (row: FindingRow) => FindingRow[]): Update =>
  mapRows((rows) =>
    rows.some((r) => r.id === rowId) ? rows.flatMap((r) => (r.id === rowId ? fn(r) : [r])) : rows,
  );

export function appendRows(
  draft: InspectionReportDraft,
  rows: FindingRow[],
  checklistItems: ChecklistItem[] = [],
): InspectionReportDraft {
  const sections =
    draft.sections.length > 0
      ? draft.sections
      : [{ id: createId('sec'), title: 'LỖI MỚI', rows: [] }];
  return {
    ...draft,
    sections: sections.map((s, i) => (i === 0 ? { ...s, rows: [...s.rows, ...rows] } : s)),
    checklist:
      checklistItems.length > 0 ? [...checklistItems, ...draft.checklist] : draft.checklist,
  };
}

/** Saves one cell; also suggests a category the first time a row gets a description. */
export function editRow(
  rowId: string,
  patch: Partial<FindingRow>,
  dictionary: ComplianceDictionary,
): Update {
  return onRow(rowId, (row) => {
    const next = { ...row, ...patch };
    if (!next.category.trim() && !('category' in patch) && hasDescription(next)) {
      next.category = inferCategoryWithReason(next.area, next.details, dictionary).category;
    }
    return [next];
  });
}

const copyImages = (images: CroppedImage[]): CroppedImage[] =>
  images.map((im) => ({
    ...im,
    id: createId('img'),
    driveFileId: undefined,
    driveUploadedAt: undefined,
  }));

export const duplicateRow = (rowId: string): Update =>
  onRow(rowId, (row) => [row, { ...row, id: createId('row'), images: copyImages(row.images) }]);

export const removeRow = (rowId: string): Update => onRow(rowId, () => []);

export const moveRow = (rowId: string, dir: -1 | 1): Update =>
  mapRows((rows) => {
    const from = rows.findIndex((r) => r.id === rowId);
    const to = from + dir;
    if (from < 0 || to < 0 || to >= rows.length) return rows;
    const next = [...rows];
    [next[from], next[to]] = [next[to], next[from]];
    return next;
  });

/** Lines, or parts joined by ";", when each part reads as its own finding. */
export function splitPieces(details: string): string[] {
  const lines = details
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  return lines.length > 1 ? lines : splitRunOnLine(details.trim());
}

export const splitRow = (rowId: string): Update =>
  onRow(rowId, (row) =>
    splitPieces(row.details).map((piece, i) => ({
      ...row,
      id: i === 0 ? row.id : createId('row'),
      details: piece.charAt(0).toLocaleUpperCase('vi') + piece.slice(1),
      images: i === 0 ? row.images : copyImages(row.images),
    })),
  );

export function fillBlanks(values: { owner: string; dueDate: string }): Update {
  return mapRows((rows) =>
    rows.map((row) => {
      const owner = row.owner.trim() ? row.owner : values.owner.trim();
      const dueDate = row.dueDate.trim() ? row.dueDate : values.dueDate;
      return owner === row.owner && dueDate === row.dueDate ? row : { ...row, owner, dueDate };
    }),
  );
}

/** Takes a photo off a row and keeps it available among the unused photos. */
export function detachPhoto(rowId: string, imageId: string): Update {
  return (draft) => {
    const image = draft.sections
      .flatMap((s) => s.rows)
      .find((r) => r.id === rowId)
      ?.images.find((im) => im.id === imageId);
    if (!image) return draft;
    const next = onRow(rowId, (row) => [
      { ...row, images: row.images.filter((im) => im.id !== imageId) },
    ])(draft);
    if (image.sourceId && draft.stagingPhotos.some((p) => p.id === image.sourceId)) return next;
    const photo: StagingPhoto = {
      id: image.sourceId ?? createId('photo'),
      name: 'Ảnh đã gỡ',
      dataUrl: image.dataUrl,
      width: image.width,
      height: image.height,
      addedAt: Date.now(),
      driveFileId: image.driveFileId,
      driveUploadedAt: image.driveUploadedAt,
      concern: image.concern,
    };
    return { ...next, stagingPhotos: [...next.stagingPhotos, photo] };
  };
}

export const attachImages = (rowId: string, images: CroppedImage[]): Update =>
  onRow(rowId, (row) => [{ ...row, images: [...row.images, ...images].slice(0, 3) }]);

export const swapPhotos =
  (idA: string, idB: string): Update =>
  (draft) => {
    const a = draft.stagingPhotos.findIndex((p) => p.id === idA);
    const b = draft.stagingPhotos.findIndex((p) => p.id === idB);
    if (a < 0 || b < 0) return draft;
    const next = [...draft.stagingPhotos];
    [next[a], next[b]] = [next[b], next[a]];
    return { ...draft, stagingPhotos: next };
  };

/** Rows with nothing in them would only print as blank lines. */
export const withoutBlankRows: Update = mapRows((rows) =>
  rows.filter(
    (r) =>
      r.images.length > 0 ||
      [r.category, r.area, r.details, r.owner, r.dueDate, r.notes].some((v) => v.trim()),
  ),
);
