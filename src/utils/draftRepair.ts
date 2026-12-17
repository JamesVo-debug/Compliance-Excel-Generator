import { createId } from '../data/presets';
import {
  ChecklistItem,
  CroppedImage,
  FindingRow,
  InspectionReportDraft,
  StagingPhoto,
} from '../types/report';
import { getTodayIsoDate } from './dateHelpers';
import { cleanText } from './textSafety';

type Loose = Record<string, unknown>;
const isObject = (v: unknown): v is Loose => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
const list = (v: unknown): Loose[] => (Array.isArray(v) ? v.filter(isObject) : []);
const text = (v: unknown): string =>
  typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '';
const size = (v: unknown): number => (typeof v === 'number' && v > 0 && Number.isFinite(v) ? v : 0);

function uniqueIds(prefix: string) {
  const seen = new Set<string>();
  return (raw: unknown): string => {
    const id = typeof raw === 'string' && raw && !seen.has(raw) ? raw : createId(prefix);
    seen.add(id);
    return id;
  };
}

/**
 * Accepts a saved report from any source (file, clipboard, colleague, older version) and fills in
 * whatever is missing, so a half-complete file opens with gaps instead of a blank screen.
 * Returns null only when it is not a report at all.
 */
export function repairDraft(raw: unknown): InspectionReportDraft | null {
  if (!isObject(raw) || !Array.isArray(raw.sections)) return null;

  const rowId = uniqueIds('row');
  const secId = uniqueIds('sec');
  const imgId = uniqueIds('img');
  const photoId = uniqueIds('photo');
  const chkId = uniqueIds('chk');

  const images = (v: unknown): CroppedImage[] =>
    list(v)
      .filter((im) => typeof im.dataUrl === 'string' && im.dataUrl.startsWith('data:image/'))
      .map(
        (im) =>
          ({
            ...im,
            id: imgId(im.id),
            width: size(im.width),
            height: size(im.height),
          }) as CroppedImage,
      );

  const iso = text(raw.inspectionDateIso);
  return {
    ...(raw as unknown as InspectionReportDraft),
    version: 1,
    inspectionDateIso:
      /^\d{4}-\d{2}-\d{2}$/.test(iso) && !Number.isNaN(Date.parse(iso)) ? iso : getTodayIsoDate(),
    sections: list(raw.sections).map((s) => ({
      ...s,
      id: secId(s.id),
      title: cleanText(text(s.title)),
      rows: list(s.rows).map(
        (r) =>
          ({
            ...r,
            id: rowId(r.id),
            category: cleanText(text(r.category)),
            area: cleanText(text(r.area)),
            details: cleanText(text(r.details)),
            owner: cleanText(text(r.owner)),
            dueDate: cleanText(text(r.dueDate)),
            notes: cleanText(text(r.notes)),
            images: images(r.images),
          }) as FindingRow,
      ),
    })),
    checklist: list(raw.checklist).map(
      (c) =>
        ({
          ...c,
          id: chkId(c.id),
          category: text(c.category),
          area: text(c.area),
          details: text(c.details),
          owner: text(c.owner),
          dueDate: text(c.dueDate),
          imageNote: text(c.imageNote),
          notes: text(c.notes),
        }) as ChecklistItem,
    ),
    stagingPhotos: list(raw.stagingPhotos)
      .filter((p) => typeof p.dataUrl === 'string' && p.dataUrl.startsWith('data:image/'))
      .map(
        (p) =>
          ({
            ...p,
            id: photoId(p.id),
            name: text(p.name) || 'ảnh',
            width: size(p.width),
            height: size(p.height),
            addedAt: size(p.addedAt) || Date.now(),
          }) as StagingPhoto,
      ),
    tourComposer: isObject(raw.tourComposer)
      ? ({
          autoRewrite: true,
          ...raw.tourComposer,
          sectionId: text(raw.tourComposer.sectionId),
          category: text(raw.tourComposer.category),
          area: text(raw.tourComposer.area),
          details: text(raw.tourComposer.details),
          notes: text(raw.tourComposer.notes),
          images: images(raw.tourComposer.images),
          updatedAt: size(raw.tourComposer.updatedAt) || Date.now(),
        } as InspectionReportDraft['tourComposer'])
      : undefined,
    quickNotes: typeof raw.quickNotes === 'string' ? raw.quickNotes : undefined,
    colleagueNotes: typeof raw.colleagueNotes === 'string' ? raw.colleagueNotes : undefined,
    reviewedFlags: Array.isArray(raw.reviewedFlags)
      ? raw.reviewedFlags.filter((f): f is string => typeof f === 'string')
      : undefined,
    updatedAt: size(raw.updatedAt) || Date.now(),
  };
}
