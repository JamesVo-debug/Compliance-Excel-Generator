import { repairDraft } from './draftRepair';
import { logTechnical } from './techLog';
import { createId } from '../data/presets';
import {
  CroppedImage,
  FindingRow,
  InspectionReportDraft,
  ReportSection,
} from '../types/report';
import { parseFindingsFromExcelFile } from './excelImport';
import {
  blobToDataUrl,
  convertDataUrlToJpegBlob,
  dataUrlToBlob,
} from './imageHelpers';
import { SavedExcelLibraryItem } from './libraryStorage';
import { groupRowsByCategoryAndArea } from './mergeHelpers';
import {
  parseClipboardBackupJson,
  savePhotoBlobToIndexedDB,
} from './storage';

export interface IncomingColleagueFinding {
  id: string;
  sectionTitle: string;
  row: FindingRow;
}

export interface ColleagueReportSource {
  sourceName: string;
  sourceType: 'excel' | 'memory_card' | 'library' | 'clipboard';
  findings: IncomingColleagueFinding[];
}

export type DuplicateResolution = 'merge_photos' | 'keep_both' | 'skip';

export interface MatchedExistingRow {
  sectionId: string;
  sectionTitle: string;
  row: FindingRow;
  rowIndex: number;
}

export interface ColleagueMergeCandidate {
  id: string;
  incoming: IncomingColleagueFinding;
  match: {
    target: MatchedExistingRow;
    score: number;
    isExact: boolean;
    reason: string;
  } | null;
  resolution: DuplicateResolution | 'add_new';
  includeNew: boolean;
}

function normalizeViText(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/đ/g, 'd')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const STOP_WORDS = new Set([
  'va',
  'la',
  'bi',
  'chua',
  'khong',
  'co',
  'tai',
  'khu',
  'vuc',
  'trong',
  'ngoai',
  'can',
  'de',
  'nghi',
  'hoac',
  'cho',
  'nhieu',
  'bi',
  'cac',
  'nhung',
]);

function tokenizeMeaningful(norm: string): string[] {
  return norm
    .split(' ')
    .map((w) => w.trim())
    .filter((w) => w.length > 0 && !STOP_WORDS.has(w));
}

function extractKeyedNumbers(norm: string): Map<string, Set<string>> {
  const map = new Map<string, Set<string>>();
  const regex = /\b(to|may|binh|chuyen|cua|tang|kho|xe|tu|phong)\s*(?:so\s*)?(\d+)\b/g;
  let m: RegExpExecArray | null = regex.exec(norm);
  while (m) {
    const key = m[1];
    const val = m[2];
    const set = map.get(key) ?? new Set<string>();
    set.add(val);
    map.set(key, set);
    m = regex.exec(norm);
  }
  return map;
}

function hasConflictingEntityNumbers(normA: string, normB: string): boolean {
  const mapA = extractKeyedNumbers(normA);
  const mapB = extractKeyedNumbers(normB);
  for (const [key, valsA] of mapA.entries()) {
    const valsB = mapB.get(key);
    if (!valsB || valsB.size === 0 || valsA.size === 0) continue;
    let anyShared = false;
    for (const v of valsA) {
      if (valsB.has(v)) {
        anyShared = true;
        break;
      }
    }
    if (!anyShared) {
      return true;
    }
  }
  return false;
}

function diceBigrams(a: string, b: string): number {
  if (!a || !b) return 0;
  if (a === b) return 1;
  if (a.length < 2 || b.length < 2) return 0;
  const bigramsA = new Map<string, number>();
  for (let i = 0; i < a.length - 1; i += 1) {
    const bg = a.slice(i, i + 2);
    bigramsA.set(bg, (bigramsA.get(bg) ?? 0) + 1);
  }
  let matches = 0;
  for (let i = 0; i < b.length - 1; i += 1) {
    const bg = b.slice(i, i + 2);
    const count = bigramsA.get(bg) ?? 0;
    if (count > 0) {
      matches += 1;
      bigramsA.set(bg, count - 1);
    }
  }
  return (2 * matches) / (a.length - 1 + (b.length - 1));
}

function jaccardTokens(a: string[], b: string[]): number {
  if (a.length === 0 || b.length === 0) return 0;
  const setA = new Set(a);
  const setB = new Set(b);
  let intersection = 0;
  setA.forEach((tok) => {
    if (setB.has(tok)) intersection += 1;
  });
  const union = setA.size + setB.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

export function computeFindingSimilarity(
  a: FindingRow,
  b: FindingRow,
): { score: number; isExact: boolean; reason: string } {
  const areaA = normalizeViText(a.area);
  const areaB = normalizeViText(b.area);
  const catA = normalizeViText(a.category);
  const catB = normalizeViText(b.category);
  const detA = normalizeViText(a.details);
  const detB = normalizeViText(b.details);

  if (!detA || !detB) {
    return { score: 0, isExact: false, reason: '' };
  }

  if (hasConflictingEntityNumbers(detA, detB)) {
    return { score: 0, isExact: false, reason: '' };
  }

  const sameArea = Boolean(areaA && areaB && areaA === areaB);
  const similarArea =
    sameArea ||
    Boolean(areaA && areaB && (areaA.includes(areaB) || areaB.includes(areaA)));

  if (detA === detB && (sameArea || !areaA || !areaB)) {
    return {
      score: 1,
      isExact: true,
      reason: sameArea ? 'Trùng y hệt Khu vực & Nội dung lỗi' : 'Trùng y hệt Nội dung lỗi',
    };
  }

  const tokensA = tokenizeMeaningful(detA);
  const tokensB = tokenizeMeaningful(detB);
  const jaccard = jaccardTokens(tokensA, tokensB);
  const dice = diceBigrams(detA, detB);
  const textScore = Math.max(jaccard, dice * 0.92);

  let score = textScore * 0.68;
  if (sameArea) score += 0.25;
  else if (similarArea) score += 0.16;
  else if (areaA && areaB) score -= 0.22;

  if (catA && catB && catA === catB) score += 0.08;

  const clamped = Math.max(0, Math.min(1, score));
  if (clamped < 0.58) {
    return { score: clamped, isExact: false, reason: '' };
  }

  const reasons: string[] = [];
  if (sameArea) reasons.push('Cùng khu vực');
  else if (similarArea) reasons.push('Gần giống khu vực');
  if (catA && catB && catA === catB) reasons.push('cùng phân loại');
  reasons.push(`nội dung giống ~${Math.round(textScore * 100)}%`);

  return {
    score: clamped,
    isExact: false,
    reason: reasons.join(' · '),
  };
}

function stripPersonalDriveMetadata(images: CroppedImage[]): CroppedImage[] {
  return images.map((im) => ({
    id: createId('img'),
    dataUrl: im.dataUrl,
    width: im.width,
    height: im.height,
  }));
}

function sanitizeIncomingRow(row: FindingRow): FindingRow {
  return {
    ...row,
    id: createId('row'),
    images: stripPersonalDriveMetadata(row.images ?? []),
  };
}

export async function parseColleagueReportFile(
  file: File,
): Promise<ColleagueReportSource> {
  const lower = file.name.toLowerCase();
  if (lower.endsWith('.json')) {
    const raw = await file.text();
    let parsed: ReturnType<typeof repairDraft> = null;
    try {
      parsed = repairDraft(JSON.parse(raw));
    } catch (err) {
      logTechnical('Đọc bản sao lưu', err, file.name);
    }
    if (!parsed) {
      throw new Error('Tệp này không phải bản sao lưu báo cáo');
    }
    const findings: IncomingColleagueFinding[] = [];
    for (const sec of parsed.sections) {
      for (const r of sec.rows) {
        if (!r.details.trim() && r.images.length === 0) continue;
        findings.push({
          id: createId('mrg'),
          sectionTitle: sec.title || 'LỖI MỚI',
          row: sanitizeIncomingRow(r),
        });
      }
    }
    if (findings.length === 0) {
      throw new Error('Bản sao lưu này chưa có dòng lỗi nào');
    }
    return {
      sourceName: file.name,
      sourceType: 'memory_card',
      findings,
    };
  }

  const excelRes = await parseFindingsFromExcelFile(file);
  if (excelRes.findings.length === 0) {
    throw new Error('Chưa tìm thấy dòng lỗi nào trong file Excel này');
  }
  return {
    sourceName: file.name,
    sourceType: 'excel',
    findings: excelRes.findings.map((f) => ({
      id: createId('mrg'),
      sectionTitle: f.sectionTitle || 'LỖI MỚI',
      row: sanitizeIncomingRow(f.row),
    })),
  };
}

export function parseColleagueClipboardText(
  rawText: string,
): ColleagueReportSource | null {
  const parsed = parseClipboardBackupJson(rawText);
  if (!parsed) return null;
  const findings: IncomingColleagueFinding[] = [];
  for (const sec of parsed.draft.sections) {
    for (const r of sec.rows) {
      if (!r.details.trim() && r.images.length === 0) continue;
      findings.push({
        id: createId('mrg'),
        sectionTitle: sec.title || 'LỖI MỚI',
        row: sanitizeIncomingRow(r),
      });
    }
  }
  if (findings.length === 0) return null;
  return {
    sourceName: 'Nội dung đã dán',
    sourceType: 'clipboard',
    findings,
  };
}

export function colleagueSourceFromLibraryItem(
  item: SavedExcelLibraryItem,
): ColleagueReportSource {
  return {
    sourceName: item.fileName,
    sourceType: 'library',
    findings: item.findings.map((f) => ({
      id: createId('mrg'),
      sectionTitle: f.sectionTitle || 'LỖI MỚI',
      row: sanitizeIncomingRow(f.row),
    })),
  };
}

function isSameImageContent(a: CroppedImage, b: CroppedImage): boolean {
  if (a.dataUrl === b.dataUrl) return true;
  return (
    a.width === b.width &&
    a.height === b.height &&
    a.dataUrl.length === b.dataUrl.length &&
    a.dataUrl.slice(0, 120) === b.dataUrl.slice(0, 120)
  );
}

export function analyzeColleagueMerge(
  currentDraft: InspectionReportDraft,
  incomingFindings: IncomingColleagueFinding[],
): ColleagueMergeCandidate[] {
  const existingRows: MatchedExistingRow[] = [];
  for (const sec of currentDraft.sections) {
    sec.rows.forEach((row, rowIndex) => {
      existingRows.push({
        sectionId: sec.id,
        sectionTitle: sec.title,
        row,
        rowIndex,
      });
    });
  }

  return incomingFindings.map((incoming) => {
    let bestTarget: MatchedExistingRow | null = null;
    let bestMatch = { score: 0, isExact: false, reason: '' };

    for (const candidate of existingRows) {
      const sim = computeFindingSimilarity(candidate.row, incoming.row);
      if (sim.score > bestMatch.score) {
        bestMatch = sim;
        bestTarget = candidate;
      }
    }

    if (bestTarget && bestMatch.score >= 0.58) {
      const newPhotosCount = incoming.row.images.filter(
        (im) => !bestTarget!.row.images.some((ex) => isSameImageContent(ex, im)),
      ).length;
      const defaultResolution: DuplicateResolution =
        bestMatch.isExact && newPhotosCount === 0 ? 'skip' : 'merge_photos';

      return {
        id: incoming.id,
        incoming,
        match: {
          target: bestTarget,
          score: bestMatch.score,
          isExact: bestMatch.isExact,
          reason: bestMatch.reason,
        },
        resolution: defaultResolution,
        includeNew: false,
      };
    }

    return {
      id: incoming.id,
      incoming,
      match: null,
      resolution: 'add_new',
      includeNew: true,
    };
  });
}

async function normalizeMergedImageForSinglePassJpeg(
  img: CroppedImage,
): Promise<CroppedImage> {
  const freshId = createId('img');
  try {
    let jpegDataUrl = img.dataUrl;
    let blob: Blob;
    if (
      img.dataUrl.startsWith('data:image/jpeg') ||
      img.dataUrl.startsWith('data:image/jpg')
    ) {
      blob = dataUrlToBlob(img.dataUrl);
    } else {
      blob = await convertDataUrlToJpegBlob(img.dataUrl, 0.8);
      jpegDataUrl = await blobToDataUrl(blob);
    }
    if (blob.size > 0) {
      await savePhotoBlobToIndexedDB(freshId, blob, img.width, img.height);
    }
    return {
      id: freshId,
      dataUrl: jpegDataUrl,
      width: img.width,
      height: img.height,
    };
  } catch {
    return {
      id: freshId,
      dataUrl: img.dataUrl,
      width: img.width,
      height: img.height,
    };
  }
}

export async function applyColleagueMergeToDraft(
  currentDraft: InspectionReportDraft,
  candidates: ColleagueMergeCandidate[],
  options: {
    targetSectionId: string;
    autoGroupAfterMerge: boolean;
  },
): Promise<{
  nextDraft: InspectionReportDraft;
  addedCount: number;
  mergedCount: number;
  skippedCount: number;
  addedImagesCount: number;
}> {
  const sections: ReportSection[] = currentDraft.sections.map((sec) => ({
    ...sec,
    rows: sec.rows.map((r) => ({ ...r, images: [...r.images] })),
  }));

  let addedCount = 0;
  let mergedCount = 0;
  let skippedCount = 0;
  let addedImagesCount = 0;

  for (const item of candidates) {
    if (!item.match) {
      if (!item.includeNew) {
        skippedCount += 1;
        continue;
      }
      const normalizedImages: CroppedImage[] = [];
      for (const im of item.incoming.row.images.slice(0, 3)) {
        normalizedImages.push(await normalizeMergedImageForSinglePassJpeg(im));
      }
      addedImagesCount += normalizedImages.length;

      const newRow: FindingRow = {
        ...item.incoming.row,
        id: createId('row'),
        images: normalizedImages,
      };

      const targetSec =
        sections.find((s) => s.id === options.targetSectionId) ?? sections[0];
      if (targetSec) {
        targetSec.rows.push(newRow);
      } else {
        sections.push({
          id: createId('sec'),
          title: item.incoming.sectionTitle || 'LỖI MỚI',
          rows: [newRow],
        });
      }
      addedCount += 1;
      continue;
    }

    if (item.resolution === 'skip') {
      skippedCount += 1;
      continue;
    }

    if (item.resolution === 'keep_both') {
      const normalizedImages: CroppedImage[] = [];
      for (const im of item.incoming.row.images.slice(0, 3)) {
        normalizedImages.push(await normalizeMergedImageForSinglePassJpeg(im));
      }
      addedImagesCount += normalizedImages.length;

      const newRow: FindingRow = {
        ...item.incoming.row,
        id: createId('row'),
        images: normalizedImages,
      };
      const targetSec =
        sections.find((s) => s.id === options.targetSectionId) ??
        sections.find((s) => s.id === item.match!.target.sectionId) ??
        sections[0];
      if (targetSec) {
        targetSec.rows.push(newRow);
      }
      addedCount += 1;
      continue;
    }

    // merge_photos: enrich existing matching row with unique photos & missing details/notes
    const sec = sections.find((s) => s.id === item.match!.target.sectionId);
    const targetRow = sec?.rows.find((r) => r.id === item.match!.target.row.id);
    if (!targetRow) {
      skippedCount += 1;
      continue;
    }

    for (const incomingImg of item.incoming.row.images) {
      if (targetRow.images.length >= 3) break;
      const alreadyHas = targetRow.images.some((ex) =>
        isSameImageContent(ex, incomingImg),
      );
      if (alreadyHas) continue;
      const normalized = await normalizeMergedImageForSinglePassJpeg(incomingImg);
      targetRow.images.push(normalized);
      addedImagesCount += 1;
    }

    if (
      item.incoming.row.details.trim().length > targetRow.details.trim().length + 8 &&
      !targetRow.details.includes(item.incoming.row.details.trim())
    ) {
      targetRow.details = item.incoming.row.details.trim();
    }

    const incomingNote = item.incoming.row.notes.trim();
    if (
      incomingNote &&
      !normalizeViText(targetRow.notes).includes(normalizeViText(incomingNote))
    ) {
      targetRow.notes = targetRow.notes.trim()
        ? `${targetRow.notes.trim()}; ${incomingNote}`
        : incomingNote;
    }

    if (!targetRow.owner.trim() && item.incoming.row.owner.trim()) {
      targetRow.owner = item.incoming.row.owner.trim();
    }
    if (!targetRow.dueDate.trim() && item.incoming.row.dueDate.trim()) {
      targetRow.dueDate = item.incoming.row.dueDate.trim();
    }
    if (!targetRow.category.trim() && item.incoming.row.category.trim()) {
      targetRow.category = item.incoming.row.category.trim();
    }

    mergedCount += 1;
  }

  const finalSections = options.autoGroupAfterMerge
    ? sections.map((sec) => ({
        ...sec,
        rows: groupRowsByCategoryAndArea(sec.rows),
      }))
    : sections;

  return {
    nextDraft: {
      ...currentDraft,
      sections: finalSections,
      updatedAt: Date.now(),
    },
    addedCount,
    mergedCount,
    skippedCount,
    addedImagesCount,
  };
}
