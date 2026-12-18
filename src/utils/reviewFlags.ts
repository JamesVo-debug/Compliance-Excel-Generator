import { isTightenedFactoryZones, resolveFactoryZoneMatch } from '../data/factoryZones';
import { ComplianceDictionary } from '../types/dictionary';
import { FindingRow, InspectionReportDraft } from '../types/report';
import { splitRunOnLine, toDdMmYyyy } from './notePrep';
import { inferCategoryWithReason } from './notepadParser';
import { PHOTO_CONCERN_TEXT, sniffImageDataUrl } from './photoChecks';
import { computeFindingSimilarity } from './reportMerge';

export type ReviewField = 'category' | 'area' | 'details' | 'dueDate' | 'images';

export interface ReviewFlag {
  /** Changes when the cell changes, so a confirmed answer only covers the text that was confirmed. */
  key: string;
  rowId: string;
  field: ReviewField;
  code: string;
  message: string;
  /** 'fix' = something is missing; 'check' = probably fine, worth a glance (can be confirmed). */
  level: 'fix' | 'check';
  /** When code === 'duplicate', points to the earlier matching row for 1-click jump & merge. */
  relatedRowId?: string;
  relatedRowNumber?: number;
  similarityPct?: number;
}

interface DuplicateMatchInfo {
  targetRowId: string;
  targetRowNumber: number;
  similarityPct: number;
  isExact: boolean;
}

const PLACEHOLDER_DETAILS = new Set([
  '(chờ bổ sung mô tả khi về bàn)',
  'bổ sung mô tả lỗi hiện trường',
]);

const ENGLISH_LEFTOVER =
  /(?<![\p{L}"])(?:the|with|without|needs?|missing|broken|under|near|not|check|clean|update|install|replace|remove|from|and|are|was|has|have|door|wall|floor|light|sign|cable|wires?|box|room|area|behind|blocked|loose|dirty)(?![\p{L}"])/giu;

export function hasDescription(row: FindingRow): boolean {
  const text = row.details.trim();
  return /\p{L}/u.test(text) && !PLACEHOLDER_DETAILS.has(text.toLowerCase());
}

export function isEmptyRow(row: FindingRow): boolean {
  return !hasDescription(row) && row.images.length === 0 && !row.notes.trim();
}

const normalizedKey = (row: FindingRow) =>
  `${row.area}|${row.details}`.toLowerCase().replace(/\s+/g, ' ').trim();

function flagsForRow(
  row: FindingRow,
  ctx: {
    factoryId?: string;
    dictionary: ComplianceDictionary;
    mostRowsHavePhotos: boolean;
    duplicateMatch: DuplicateMatchInfo | null;
  },
): ReviewFlag[] {
  const flags: ReviewFlag[] = [];
  const add = (
    field: ReviewField,
    code: string,
    level: ReviewFlag['level'],
    message: string,
    value: string,
    extra?: Pick<ReviewFlag, 'relatedRowId' | 'relatedRowNumber' | 'similarityPct'>,
  ) =>
    flags.push({
      key: `${row.id}|${code}|${value.slice(0, 60)}`,
      rowId: row.id,
      field,
      code,
      level,
      message,
      ...extra,
    });

  const details = row.details.trim();
  const area = row.area.trim();
  const category = row.category.trim();
  const described = hasDescription(row);
  const isQuestion = Boolean(row.isQuestion) || details.endsWith('?');

  if (!described) {
    add('details', 'no-details', 'fix', 'Cần mô tả', '');
  } else {
    if (isQuestion) {
      add('details', 'question', 'check', 'Câu hỏi cần kiểm tra lại', details);
    }
    if (splitRunOnLine(details).length > 1 || /\n\s*\S/.test(details)) {
      add('details', 'several', 'check', 'Có thể gồm nhiều lỗi', details);
    } else if (details.length > 320) {
      add('details', 'long', 'check', 'Mô tả khá dài', details);
    }
    if ((details.match(ENGLISH_LEFTOVER) ?? []).length >= 2) {
      add('details', 'english', 'check', 'Còn chữ tiếng Anh', details);
    }
    if (ctx.duplicateMatch) {
      const { targetRowId, targetRowNumber, similarityPct, isExact } = ctx.duplicateMatch;
      add(
        'details',
        'duplicate',
        'check',
        isExact
          ? `Giống dòng #${targetRowNumber}`
          : `Có thể trùng dòng #${targetRowNumber} (~${similarityPct}%)`,
        `${targetRowId}|${details}`,
        {
          relatedRowId: targetRowId,
          relatedRowNumber: targetRowNumber,
          similarityPct,
        },
      );
    }
  }

  if (!area) {
    add('area', 'no-area', 'fix', 'Cần khu vực', '');
  } else if (
    isTightenedFactoryZones(ctx.factoryId) &&
    !resolveFactoryZoneMatch(area, ctx.factoryId)
  ) {
    add('area', 'area-unknown', 'check', 'Tên chưa có trên sơ đồ', area);
  } else if (row.areaFromAbove === row.area) {
    add('area', 'area-above', 'check', 'Theo dòng trên', area);
  }

  if (!category) {
    add('category', 'no-category', 'fix', 'Cần phân loại', '');
  } else if (
    described &&
    category === 'An toàn' &&
    !inferCategoryWithReason(area, details, ctx.dictionary).matchedKeyword
  ) {
    add('category', 'category-guess', 'check', 'Phân loại gợi ý', `${category}${details}`);
  }

  if (row.dueDate.trim() && /\d/.test(row.dueDate) && /^[\d./\s-]+$/.test(row.dueDate)) {
    if (!toDdMmYyyy(row.dueDate)) {
      add('dueDate', 'bad-date', 'check', 'Xem lại ngày', row.dueDate);
    }
  }

  if (row.images.some((im) => sniffImageDataUrl(im.dataUrl) === 'invalid')) {
    add('images', 'photo-broken', 'fix', 'Ảnh không mở được', '');
  }
  const concern = row.images.find((im) => im.concern);
  if (concern?.concern) {
    add('images', 'photo-unclear', 'check', PHOTO_CONCERN_TEXT[concern.concern], concern.id);
  }
  if (!isQuestion && row.images.length === 0 && described && ctx.mostRowsHavePhotos) {
    add('images', 'no-photo', 'check', 'Chưa có ảnh', '');
  }
  return flags;
}

export interface ReviewSummary {
  byRow: Map<string, ReviewFlag[]>;
  flags: ReviewFlag[];
  rowsToCheck: number;
  /** Includes both rows of every unconfirmed duplicate pair so filters can show them side by side. */
  duplicateParticipantIds: Set<string>;
}

// Rows are immutable, so unchanged rows can reuse their flags while someone types elsewhere.
const cache = new WeakMap<
  FindingRow,
  { signature: string; dictionary: ComplianceDictionary; flags: ReviewFlag[] }
>();

/** Works out which cells need a human look, including exact & fuzzy duplicate findings. Pure; safe on every edit. */
export function reviewDraft(
  draft: Pick<InspectionReportDraft, 'sections' | 'factoryId' | 'reviewedFlags'>,
  dictionary: ComplianceDictionary,
): ReviewSummary {
  const rows = draft.sections.flatMap((s) => s.rows);
  const withPhotos = rows.filter((r) => r.images.length > 0).length;
  const mostRowsHavePhotos = withPhotos > 0 && withPhotos * 2 >= rows.length;

  const firstSeenAt = new Map<string, { id: string; number: number }>();
  const duplicateMatches = new Map<string, DuplicateMatchInfo>();

  for (let i = 0; i < rows.length; i += 1) {
    const row = rows[i];
    if (!hasDescription(row)) continue;

    const exactKey = normalizedKey(row);
    const exactEarlier = firstSeenAt.get(exactKey);
    if (exactEarlier) {
      duplicateMatches.set(row.id, {
        targetRowId: exactEarlier.id,
        targetRowNumber: exactEarlier.number,
        similarityPct: 100,
        isExact: true,
      });
      continue;
    }
    firstSeenAt.set(exactKey, { id: row.id, number: i + 1 });

    // Check fuzzy similarity against earlier rows (staff A & staff B phrasing the same issue differently)
    let bestScore = 0;
    let bestMatch: DuplicateMatchInfo | null = null;
    for (let j = 0; j < i; j += 1) {
      const earlier = rows[j];
      if (!hasDescription(earlier)) continue;
      const sim = computeFindingSimilarity(earlier, row);
      if (sim.score >= 0.58 && sim.score > bestScore) {
        bestScore = sim.score;
        bestMatch = {
          targetRowId: earlier.id,
          targetRowNumber: j + 1,
          similarityPct: Math.round(sim.score * 100),
          isExact: sim.isExact,
        };
      }
    }
    if (bestMatch) {
      duplicateMatches.set(row.id, bestMatch);
    }
  }

  const confirmed = new Set(draft.reviewedFlags ?? []);
  const byRow = new Map<string, ReviewFlag[]>();
  const flags: ReviewFlag[] = [];
  const duplicateParticipantIds = new Set<string>();

  rows.forEach((row) => {
    const dup = duplicateMatches.get(row.id) ?? null;
    const dupSig = dup
      ? `${dup.targetRowId}:${dup.targetRowNumber}:${dup.similarityPct}:${dup.isExact ? 1 : 0}`
      : '0';
    const signature = `${draft.factoryId}|${mostRowsHavePhotos}|${dupSig}`;
    let hit = cache.get(row);
    if (!hit || hit.signature !== signature || hit.dictionary !== dictionary) {
      hit = {
        signature,
        dictionary,
        flags: flagsForRow(row, {
          factoryId: draft.factoryId,
          dictionary,
          mostRowsHavePhotos,
          duplicateMatch: dup,
        }),
      };
      cache.set(row, hit);
    }
    const open = hit.flags.filter((f) => f.level === 'fix' || !confirmed.has(f.key));
    if (open.length > 0) {
      byRow.set(row.id, open);
      flags.push(...open);
      for (const f of open) {
        if (f.code === 'duplicate') {
          duplicateParticipantIds.add(row.id);
          if (f.relatedRowId) duplicateParticipantIds.add(f.relatedRowId);
        }
      }
    }
  });

  return { byRow, flags, rowsToCheck: byRow.size, duplicateParticipantIds };
}
