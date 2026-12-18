import { createId } from '../data/presets';
import { ComplianceDictionary } from '../types/dictionary';
import {
  ChecklistItem,
  CroppedImage,
  FindingRow,
  InspectionReportDraft,
  PhotoContributor,
  StagingPhoto,
} from '../types/report';
import { stagingPhotoToCroppedImage } from './imageHelpers';
import { groupRowsByCategoryAndArea } from './mergeHelpers';
import { splitRunOnLine } from './notePrep';
import {
  buildGroupedFindingPreviews,
  GroupedImportPreview,
  inferCategoryWithReason,
  materializeChecklistItemsFromEntries,
  ParsedNotepadEntry,
  parseNotepadText,
} from './notepadParser';
import { hasDescription } from './reviewFlags';
import { logTechnical } from './techLog';

/** The steps behind the quick report: notes + photos → rows, and every edit made in review. */

export interface QuickPlanGroup extends GroupedImportPreview {
  contributor?: PhotoContributor;
}

export interface QuickPlan {
  entries: ParsedNotepadEntry[];
  groups: QuickPlanGroup[];
  checklistCount: number;
}

export function planQuickReport(
  notes: string,
  ctx: { dictionary: ComplianceDictionary; factoryId?: string; inspectionDateIso?: string },
): QuickPlan {
  return planTeamQuickReport(notes, '', ctx);
}

/**
 * Parses self notes and colleague (Zalo) notes separately so factory areas never bleed across people,
 * while including `@` pre-audit issues in BOTH the finding groups and checklist items.
 */
export function planTeamQuickReport(
  selfNotes: string,
  colleagueNotes: string,
  ctx: { dictionary: ComplianceDictionary; factoryId?: string; inspectionDateIso?: string },
): QuickPlan {
  const selfEntries = selfNotes.trim() ? parseNotepadText(selfNotes, ctx) : [];
  const rawColleague = colleagueNotes.trim() ? parseNotepadText(colleagueNotes, ctx) : [];
  const offset = selfEntries.length;
  const contributorByEntry = new Map<number, PhotoContributor>();

  for (const e of selfEntries) contributorByEntry.set(e.index, 'self');
  const colleagueEntries = rawColleague.map((e) => {
    const shifted = e.index + offset;
    contributorByEntry.set(shifted, 'colleague');
    return { ...e, index: shifted };
  });

  const entries = [...selfEntries, ...colleagueEntries];
  const rawGroups = buildGroupedFindingPreviews(entries, true, true, false, true);
  const groups: QuickPlanGroup[] = rawGroups.map((grp) => {
    const contributors = (grp.entryIndices ?? [])
      .map((idx) => contributorByEntry.get(idx))
      .filter((c): c is PhotoContributor => Boolean(c));
    const contributor: PhotoContributor | undefined = contributors.includes('colleague')
      ? 'colleague'
      : contributors[0];
    return {
      ...grp,
      ...(contributor ? { contributor } : {}),
    };
  });

  return {
    entries,
    groups,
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

/**
 * Notes become rows, each with its photo (or custom manual photo assignments from Step 1);
 * with no notes, every photo becomes a row to describe.
 * `@` entries materialize in BOTH `rows` (with images + isPreAuditPriority) and `checklistItems`.
 */
export async function buildQuickRows(
  plan: QuickPlan,
  photos: StagingPhoto[],
  customPhotoIdsByGroup?: Record<number, string[]>,
): Promise<{ rows: FindingRow[]; checklistItems: ChecklistItem[] }> {
  const hasCustomAssignments = Boolean(
    customPhotoIdsByGroup && Object.keys(customPhotoIdsByGroup).length > 0,
  );
  const photoById = new Map(photos.map((p) => [p.id, p]));

  if (plan.groups.length > 0) {
    const rows: FindingRow[] = [];
    const linkedRowsByEntryIndex = new Map<number, FindingRow>();

    for (let groupIdx = 0; groupIdx < plan.groups.length; groupIdx += 1) {
      const grp = plan.groups[groupIdx];
      let targetPhotos: StagingPhoto[];
      if (hasCustomAssignments) {
        const ids = customPhotoIdsByGroup?.[groupIdx] ?? [];
        targetPhotos = ids
          .slice(0, 3)
          .map((id) => photoById.get(id))
          .filter((p): p is StagingPhoto => Boolean(p));
      } else {
        targetPhotos = grp.photoIndices
          .slice(0, 3)
          .map((idx) => photos[idx])
          .filter((p): p is StagingPhoto => Boolean(p));
      }

      const croppedImages: CroppedImage[] = [];
      for (const sourcePhoto of targetPhotos) {
        try {
          croppedImages.push(await stagingPhotoToCroppedImage(sourcePhoto));
        } catch (err) {
          logTechnical('Ghép ảnh vào dòng', err, sourcePhoto.name);
        }
      }

      const rowContributor =
        grp.contributor ??
        (croppedImages.some((im) => im.contributor === 'colleague') ? 'colleague' : undefined);

      const createdRow: FindingRow = {
        id: createId('row'),
        category: grp.category,
        area: grp.area,
        details: grp.details,
        owner: grp.owner,
        dueDate: grp.dueDate,
        images: croppedImages,
        notes: '',
        sourceNote: grp.sourceNote,
        ...(grp.areaCarriedOver && grp.area ? { areaFromAbove: grp.area } : {}),
        ...(grp.isPreAuditPriority ? { isPreAuditPriority: true } : {}),
        ...(grp.isQuestion ? { isQuestion: true } : {}),
        ...(rowContributor ? { contributor: rowContributor } : {}),
      };
      rows.push(createdRow);
      for (const entryIdx of grp.entryIndices ?? []) {
        linkedRowsByEntryIndex.set(entryIdx, createdRow);
      }
    }

    const checklistItems = materializeChecklistItemsFromEntries(
      plan.entries,
      linkedRowsByEntryIndex,
    );
    return { rows, checklistItems };
  }

  const checklistItems = materializeChecklistItemsFromEntries(plan.entries);
  const rows: FindingRow[] = [];
  for (const photo of photos) {
    try {
      rows.push(
        blankRow({
          images: [await stagingPhotoToCroppedImage(photo)],
          ...(photo.contributor ? { contributor: photo.contributor } : {}),
        }),
      );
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
  return (draft) => {
    const nextDraft = onRow(rowId, (row) => {
      const next = { ...row, ...patch };
      if (!next.category.trim() && !('category' in patch) && hasDescription(next)) {
        next.category = inferCategoryWithReason(next.area, next.details, dictionary).category;
      }
      return [next];
    })(draft);

    const updatedRow = nextDraft.sections.flatMap((s) => s.rows).find((r) => r.id === rowId);
    if (!updatedRow || !updatedRow.isPreAuditPriority) return nextDraft;

    const hasLinkedChecklist = nextDraft.checklist.some((c) => c.linkedRowId === rowId);
    if (!hasLinkedChecklist) return nextDraft;

    return {
      ...nextDraft,
      checklist: nextDraft.checklist.map((item) =>
        item.linkedRowId === rowId
          ? {
              ...item,
              category: updatedRow.category || item.category,
              area: updatedRow.area || item.area,
              details: updatedRow.details || item.details,
              owner: updatedRow.owner,
              dueDate: updatedRow.dueDate,
              imageNote:
                updatedRow.images.length > 0
                  ? `Đã đính kèm ${updatedRow.images.length} ảnh ở bảng lỗi`
                  : item.imageNote,
            }
          : item,
      ),
    };
  };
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

function syncLinkedChecklistImageNote(draft: InspectionReportDraft, rowId: string): InspectionReportDraft {
  const row = draft.sections.flatMap((s) => s.rows).find((r) => r.id === rowId);
  if (!row || !draft.checklist.some((c) => c.linkedRowId === rowId)) return draft;
  return {
    ...draft,
    checklist: draft.checklist.map((item) =>
      item.linkedRowId === rowId
        ? {
            ...item,
            imageNote:
              row.images.length > 0 ? `Đã đính kèm ${row.images.length} ảnh ở bảng lỗi` : '',
          }
        : item,
    ),
  };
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
    const synced = syncLinkedChecklistImageNote(next, rowId);
    if (image.sourceId && draft.stagingPhotos.some((p) => p.id === image.sourceId)) return synced;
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
      ...(image.contributor ? { contributor: image.contributor } : {}),
      ...(image.dHash ? { dHash: image.dHash } : {}),
    };
    return { ...synced, stagingPhotos: [...synced.stagingPhotos, photo] };
  };
}

export const attachImages = (rowId: string, images: CroppedImage[]): Update => (draft) => {
  const next = onRow(rowId, (row) => [{ ...row, images: [...row.images, ...images].slice(0, 3) }])(
    draft,
  );
  return syncLinkedChecklistImageNote(next, rowId);
};

export const replaceRowImage = (
  rowId: string,
  targetImageId: string,
  newImage: CroppedImage,
): Update => (draft) => {
  const next = onRow(rowId, (row) => {
    const replaced = row.images.find((im) => im.id === targetImageId);
    const images = row.images.map((im) => (im.id === targetImageId ? newImage : im));
    return [{ ...row, images, ...(replaced ? {} : {}) }];
  })(draft);
  return syncLinkedChecklistImageNote(next, rowId);
};

export const reorderRowImage = (rowId: string, fromIndex: number, toIndex: number): Update =>
  onRow(rowId, (row) => {
    if (
      fromIndex === toIndex ||
      fromIndex < 0 ||
      toIndex < 0 ||
      fromIndex >= row.images.length ||
      toIndex >= row.images.length
    ) {
      return [row];
    }
    const next = [...row.images];
    const [moved] = next.splice(fromIndex, 1);
    next.splice(toIndex, 0, moved);
    return [{ ...row, images: next }];
  });

export function transferPhotoBetweenRows(
  sourceRowId: string,
  imageId: string,
  targetRowId: string,
  mode: 'move' | 'swap' | 'replace',
  targetImageId?: string,
): Update {
  return (draft) => {
    if (sourceRowId === targetRowId) return draft;
    const allRows = draft.sections.flatMap((s) => s.rows);
    const sourceRow = allRows.find((r) => r.id === sourceRowId);
    const targetRow = allRows.find((r) => r.id === targetRowId);
    if (!sourceRow || !targetRow) return draft;
    const sourceImg = sourceRow.images.find((im) => im.id === imageId);
    if (!sourceImg) return draft;

    if (mode === 'move') {
      if (targetRow.images.length >= 3) return draft;
      let next = onRow(sourceRowId, (r) => [
        { ...r, images: r.images.filter((im) => im.id !== imageId) },
      ])(draft);
      next = onRow(targetRowId, (r) => [{ ...r, images: [...r.images, sourceImg].slice(0, 3) }])(
        next,
      );
      next = syncLinkedChecklistImageNote(next, sourceRowId);
      return syncLinkedChecklistImageNote(next, targetRowId);
    }

    const swapTarget =
      (targetImageId && targetRow.images.find((im) => im.id === targetImageId)) ||
      targetRow.images[0];
    if (!swapTarget) return draft;

    if (mode === 'replace') {
      let next = onRow(sourceRowId, (r) => [
        { ...r, images: r.images.filter((im) => im.id !== imageId) },
      ])(draft);
      next = onRow(targetRowId, (r) => [
        { ...r, images: r.images.map((im) => (im.id === swapTarget.id ? sourceImg : im)) },
      ])(next);
      next = syncLinkedChecklistImageNote(next, sourceRowId);
      return syncLinkedChecklistImageNote(next, targetRowId);
    }

    // swap
    let next = onRow(sourceRowId, (r) => [
      { ...r, images: r.images.map((im) => (im.id === imageId ? swapTarget : im)) },
    ])(draft);
    next = onRow(targetRowId, (r) => [
      { ...r, images: r.images.map((im) => (im.id === swapTarget.id ? sourceImg : im)) },
    ])(next);
    return next;
  };
}

/**
 * Merges duplicateRowId into targetRowId, combining up to 3 distinct photo angles.
 * - Default (`keepEmptyShell: false`): merges both descriptions into `target.details` and removes `duplicateRowId`.
 * - `keepEmptyShell: true`: transfers photos into `target`, keeps `duplicateRowId` as an image-free card shell
 *   ready to attach other photos, and marks the duplicate flag acknowledged.
 */
export function mergeDuplicateRows(
  targetRowId: string,
  duplicateRowId: string,
  options?: { keepEmptyShell?: boolean },
): Update {
  return (draft) => {
    if (targetRowId === duplicateRowId) return draft;
    const allRows = draft.sections.flatMap((s) => s.rows);
    const target = allRows.find((r) => r.id === targetRowId);
    const dup = allRows.find((r) => r.id === duplicateRowId);
    if (!target || !dup) return draft;

    const keepEmptyShell = Boolean(options?.keepEmptyShell);

    const mergedImages = [...target.images];
    for (const im of dup.images) {
      if (mergedImages.length >= 3) break;
      const alreadyExists = mergedImages.some(
        (ex) => (im.sourceId && ex.sourceId === im.sourceId) || ex.dataUrl === im.dataUrl,
      );
      if (!alreadyExists) {
        mergedImages.push(im);
      }
    }

    const tDet = target.details.trim();
    const dDet = dup.details.trim();
    let mergedDetails = target.details;
    if (!keepEmptyShell) {
      if (!tDet && dDet) {
        mergedDetails = dup.details;
      } else if (dDet && dDet.toLowerCase() !== tDet.toLowerCase()) {
        if (tDet.toLowerCase().includes(dDet.toLowerCase())) {
          mergedDetails = target.details;
        } else if (dDet.toLowerCase().includes(tDet.toLowerCase())) {
          mergedDetails = dup.details;
        } else {
          mergedDetails = `${tDet}\n${dDet}`;
        }
      }
    }

    const noteParts = keepEmptyShell
      ? [target.notes.trim()]
      : [target.notes.trim(), dup.notes.trim()];
    const cleanNotes = noteParts
      .filter(Boolean)
      .filter((part, idx, arr) => arr.findIndex((p) => p.toLowerCase() === part.toLowerCase()) === idx)
      .join('; ');

    const mergedRow: FindingRow = {
      ...target,
      area: target.area.trim() || dup.area.trim(),
      category: target.category.trim() || dup.category.trim(),
      details: mergedDetails,
      owner: target.owner.trim() || dup.owner.trim(),
      dueDate: target.dueDate.trim() || dup.dueDate.trim(),
      notes: cleanNotes,
      images: mergedImages,
      ...(!keepEmptyShell && (target.isPreAuditPriority || dup.isPreAuditPriority)
        ? { isPreAuditPriority: true }
        : {}),
    };

    const nextSections = draft.sections.map((s) => ({
      ...s,
      rows: keepEmptyShell
        ? s.rows.map((r) => {
            if (r.id === targetRowId) return mergedRow;
            if (r.id === duplicateRowId) return { ...dup, images: [] };
            return r;
          })
        : s.rows
            .filter((r) => r.id !== duplicateRowId)
            .map((r) => (r.id === targetRowId ? mergedRow : r)),
    }));

    const nextChecklist = keepEmptyShell
      ? draft.checklist.map((item) => {
          if (item.linkedRowId === targetRowId) {
            return {
              ...item,
              imageNote:
                mergedRow.images.length > 0
                  ? `Đã đính kèm ${mergedRow.images.length} ảnh ở bảng lỗi`
                  : '',
            };
          }
          if (item.linkedRowId === duplicateRowId) {
            return { ...item, imageNote: '' };
          }
          return item;
        })
      : draft.checklist.map((item) => {
          if (item.linkedRowId !== duplicateRowId && item.linkedRowId !== targetRowId) return item;
          return {
            ...item,
            linkedRowId: targetRowId,
            imageNote:
              mergedRow.images.length > 0
                ? `Đã đính kèm ${mergedRow.images.length} ảnh ở bảng lỗi`
                : item.imageNote,
          };
        });

    let nextReviewedFlags = draft.reviewedFlags;
    if (keepEmptyShell && dDet) {
      const dupFlagKey = `${dup.id}|duplicate|${`${targetRowId}|${dDet}`.slice(0, 60)}`;
      const existingSet = new Set(draft.reviewedFlags ?? []);
      if (!existingSet.has(dupFlagKey)) {
        nextReviewedFlags = [...(draft.reviewedFlags ?? []), dupFlagKey];
      }
    }

    return {
      ...draft,
      sections: nextSections,
      checklist: nextChecklist,
      ...(nextReviewedFlags !== draft.reviewedFlags ? { reviewedFlags: nextReviewedFlags } : {}),
    };
  };
}

/** Toggles `@ Trước Audit` on a FindingRow and keeps Danh mục kiểm tra (checklist) synced. */
export function togglePreAuditPriority(rowId: string): Update {
  return (draft) => {
    const row = draft.sections.flatMap((s) => s.rows).find((r) => r.id === rowId);
    if (!row) return draft;
    const nextPriority = !row.isPreAuditPriority;

    const nextSections = draft.sections.map((s) => ({
      ...s,
      rows: s.rows.map((r) => (r.id === rowId ? { ...r, isPreAuditPriority: nextPriority } : r)),
    }));

    let nextChecklist = [...draft.checklist];
    const cleanDet = row.details.trim().toLowerCase();
    const existingIdx = nextChecklist.findIndex(
      (c) =>
        c.linkedRowId === rowId ||
        (cleanDet.length > 0 && c.details.trim().toLowerCase() === cleanDet),
    );

    if (nextPriority) {
      const imageNote =
        row.images.length > 0 ? `Đã đính kèm ${row.images.length} ảnh ở bảng lỗi` : '';
      if (existingIdx >= 0) {
        const cur = nextChecklist[existingIdx];
        nextChecklist[existingIdx] = {
          ...cur,
          included: true,
          isPreAuditPriority: true,
          linkedRowId: rowId,
          area: row.area || cur.area,
          owner: row.owner || cur.owner,
          dueDate: row.dueDate || cur.dueDate,
          imageNote: imageNote || cur.imageNote,
        };
      } else {
        nextChecklist = [
          {
            id: createId('chk'),
            category: row.category,
            area: row.area,
            details: row.details,
            owner: row.owner,
            dueDate: row.dueDate,
            imageNote,
            notes: row.notes,
            included: true,
            isPreAuditPriority: true,
            linkedRowId: rowId,
          },
          ...nextChecklist,
        ];
      }
    } else if (existingIdx >= 0) {
      const cur = nextChecklist[existingIdx];
      nextChecklist[existingIdx] = {
        ...cur,
        isPreAuditPriority: false,
        ...(cur.linkedRowId === rowId ? { included: false } : {}),
      };
    }

    return {
      ...draft,
      sections: nextSections,
      checklist: nextChecklist,
    };
  };
}

export const groupDraftRowsByArea: Update = mapRows((rows) => groupRowsByCategoryAndArea(rows));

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
