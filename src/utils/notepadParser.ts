import { DEFAULT_COMPLIANCE_DICTIONARY } from '../data/dictionaryDefaults';
import {
  resolveFactoryZoneMatch,
  stripVietnameseDiacritics,
} from '../data/factoryZones';
import { createId } from '../data/presets';
import { ComplianceDictionary, PhraseRewriteRule } from '../types/dictionary';
import { FindingRow, StagingPhoto } from '../types/report';
import { stagingPhotoToCroppedImage } from './imageHelpers';

export interface ParsedNotepadEntry {
  index: number; // 0-based line index matching uploaded photo order
  rawLine: string;
  skip: boolean;
  category: string;
  area: string;
  details: string;
  rawDetails: string;
  matchedRuleName?: string;
  matchedCategoryKeyword?: string;
}

const NON_AREA_TRAILING_PARENS = new Set([
  'nếu có',
  'rách',
  'giữa',
  'trái',
  'phải',
  'cũ',
  'mới',
  'nữ',
  'nam',
  'tạm',
  'gấp',
]);

const CONTINUATION_TOKENS = new Set(['kế tiếp', 'ke tiep', 'tiếp', 'nt', 'như trên']);

const KNOWN_AREA_PREFIX_REGEX =
  /^(khu vực [^,:\n]+|nhà vệ sinh(?:\s*\([^)]+\))?|wc(?:\s*(?:nam|nữ))?|cắt\s+phối\s+hàng|xưởng\s+sản\s+xuất\s+\d+|xưởng\s+2(?:\s*[·\-]\s*tầng\s*2)?|xưởng\s+\S+|xuong\s+\S+|nhà ăn|bếp ăn|căn\s*tin(?:\s*(?:&|và)\s*may\s*mẫu)?|nhà\s+xe(?:\s*[·\-]?\s*tầng\s*\d+)?|văn\s+phòng(?:\s*tầng\s*\d+)?|đại\s+sảnh(?:\s*[·\-]\s*lễ\s*tân)?|phòng\s+y\s+tế|phòng\s+bảo\s+vệ|trạm\s+pccc|trạm\s+điện|x\.?\s*lý\s+nước(?:\s*thải)?|xử\s+lý\s+nước(?:\s*thải)?|máy\s+phát\s+điện(?:\s*[·\-]\s*kho\s*nhiên\s*liệu)?|đóng\s+gói(?:\s*\d+)?|tổ\s+lập\s+trình(?:\s*-\s*kho\s*máy)?|tổ\s+thay\s+thân|tổ\s+\S+|kho\s+[^,:\n]+|cổng(?:\s+[^,:\n]+)?)/i;

const EQUIPMENT_CONTINUATION_HINTS =
  /^(k để|không để|gỡ bỏ|dịch tv|dịch tiếng việt|kiểm định|nút điều khiển|\(giữa\))/i;

function capitalizeFirst(str: string): string {
  const trimmed = str.trim();
  if (!trimmed) return '';
  return trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
}

export function normalizeAreaName(
  rawArea: string,
  dictionary: ComplianceDictionary = DEFAULT_COMPLIANCE_DICTIONARY,
  factoryId?: string,
): string {
  const trimmed = rawArea.trim();
  if (!trimmed) return '';

  const factoryMatch = resolveFactoryZoneMatch(trimmed, factoryId);
  if (factoryMatch) {
    return factoryMatch.zone.name;
  }

  const lower = trimmed.toLowerCase();
  const stripped = stripVietnameseDiacritics(trimmed);

  for (const aliasRule of dictionary.areaAliases) {
    if (
      aliasRule.aliases.some(
        (a) => a.toLowerCase() === lower || stripVietnameseDiacritics(a) === stripped,
      )
    ) {
      return aliasRule.normalizedArea;
    }
  }
  return capitalizeFirst(trimmed);
}

export function inferCategoryWithReason(
  area: string,
  details: string,
  dictionary: ComplianceDictionary = DEFAULT_COMPLIANCE_DICTIONARY,
): { category: string; matchedKeyword?: string } {
  const combined = `${area} ${details}`.toLowerCase();

  for (const rule of dictionary.categoryRules) {
    if (
      rule.excludeKeywords &&
      rule.excludeKeywords.some((ex) => ex.trim() && combined.includes(ex.toLowerCase()))
    ) {
      continue;
    }
    const matched = rule.keywords.find(
      (kw) => kw.trim() && combined.includes(kw.toLowerCase()),
    );
    if (matched) {
      return { category: rule.category, matchedKeyword: matched };
    }
  }

  return { category: 'An toàn' };
}

function applyShorthandExpansionFallback(text: string): string {
  let out = text.trim();
  // Normalize "/k " or standalone " k " -> " không "
  out = out.replace(/\/k\s+/gi, ' / không ');
  out = out.replace(/(^|\s)k\s+/gi, '$1không ');
  out = out.replace(/\bTV\b/g, 'tiếng Việt');
  out = out.replace(/\s{2,}/g, ' ').trim();
  return capitalizeFirst(out);
}

export function matchPhraseRewriteRule(
  area: string,
  details: string,
  dictionary: ComplianceDictionary = DEFAULT_COMPLIANCE_DICTIONARY,
): { rule: PhraseRewriteRule; matchedPattern: string } | null {
  const detailLower = details.trim().toLowerCase();
  const combinedLower = `${area} ${details}`.trim().toLowerCase();

  // Flatten enabled rules and evaluate longest pattern first for deterministic specificity
  const candidates: { rule: PhraseRewriteRule; pattern: string }[] = [];
  for (const rule of dictionary.phraseRules) {
    if (!rule.enabled) continue;
    for (const pat of rule.patterns) {
      const p = pat.trim().toLowerCase();
      if (p) candidates.push({ rule, pattern: p });
    }
  }

  candidates.sort((a, b) => b.pattern.length - a.pattern.length);

  for (const cand of candidates) {
    if (detailLower.includes(cand.pattern) || combinedLower.includes(cand.pattern)) {
      return { rule: cand.rule, matchedPattern: cand.pattern };
    }
  }
  return null;
}

export function parseNotepadText(
  text: string,
  options: {
    stripLeadingNumbers?: boolean;
    rewriteToFormal?: boolean;
    dictionary?: ComplianceDictionary;
    factoryId?: string;
  } = {},
): ParsedNotepadEntry[] {
  const stripLeadingNumbers = options.stripLeadingNumbers ?? true;
  const rewriteToFormal = options.rewriteToFormal ?? true;
  const dictionary = options.dictionary ?? DEFAULT_COMPLIANCE_DICTIONARY;
  const factoryId = options.factoryId;

  const rawLines = text.replace(/\r\n/g, '\n').split('\n');
  while (rawLines.length > 0 && rawLines[rawLines.length - 1].trim() === '') {
    rawLines.pop();
  }

  let lastNonEmptyArea = '';
  let lastEquipmentSubject = '';

  return rawLines.map((rawLine, index) => {
    let line = rawLine.trim();

    if (stripLeadingNumbers) {
      line = line.replace(/^\d+\s*[\.\)\-:]\s*/, '').trim();
    }

    // Blank line or explicit "bỏ"
    if (!line || /^bỏ$/i.test(line)) {
      return {
        index,
        rawLine,
        skip: true,
        category: '',
        area: '',
        details: line || 'bỏ',
        rawDetails: line || 'bỏ',
      };
    }

    let area = '';
    let details = line;

    // 1. Check leading parentheses: "(tổ cắt) vệ sinh bình PCCC" or "(kế tiếp) bổ sung..."
    const leadingParenMatch = details.match(/^\(([^)]+)\)\s*(.+)$/);
    if (leadingParenMatch) {
      const tag = leadingParenMatch[1].trim();
      const rest = leadingParenMatch[2].trim();
      if (CONTINUATION_TOKENS.has(tag.toLowerCase())) {
        area = lastNonEmptyArea;
      } else if (NON_AREA_TRAILING_PARENS.has(tag.toLowerCase())) {
        // e.g. "(giữa) ..." keeps qualifier and checks equipment carry-over
        details = line;
      } else {
        area = normalizeAreaName(tag, dictionary, factoryId);
        details = rest;
      }
      if (!NON_AREA_TRAILING_PARENS.has(tag.toLowerCase())) {
        details = rest;
      }
    } else {
      // 2. Check trailing parentheses: "lấn lối exit (tổ cắt)"
      const trailingParenMatch = details.match(/^(.+?)\s*\(([^)]+)\)$/);
      if (trailingParenMatch) {
        const mainText = trailingParenMatch[1].trim();
        const tag = trailingParenMatch[2].trim();
        if (!NON_AREA_TRAILING_PARENS.has(tag.toLowerCase())) {
          if (CONTINUATION_TOKENS.has(tag.toLowerCase())) {
            area = lastNonEmptyArea;
          } else {
            area = normalizeAreaName(tag, dictionary, factoryId);
          }
          details = mainText;
        }
      }
    }

    // 3. Check known area prefixes: "nhà vệ sinh (nữ) ...", "Khu vực thay thân/tẩy hàng, ..."
    if (!area) {
      const prefixMatch = details.match(KNOWN_AREA_PREFIX_REGEX);
      if (prefixMatch) {
        const candidateArea = prefixMatch[1].trim();
        const afterPrefix = details.slice(prefixMatch[0].length).replace(/^[,\-:\s]+/, '').trim();
        if (afterPrefix.length > 0) {
          area = normalizeAreaName(candidateArea, dictionary, factoryId);
          details = afterPrefix;
        }
      }
    }

    // 4. Equipment/subject header detection & carry-over (e.g., "Nồi đun điện, ...")
    const equipmentCommaMatch = details.match(/^(Nồi đun điện)\s*[,:]\s*(.+)$/i);
    if (equipmentCommaMatch) {
      lastEquipmentSubject = 'Nồi đun điện';
      if (!area) {
        area = lastNonEmptyArea || 'Nồi đun điện';
      }
    } else if (!area && lastEquipmentSubject && EQUIPMENT_CONTINUATION_HINTS.test(details)) {
      area = lastNonEmptyArea || lastEquipmentSubject;
      if (!details.toLowerCase().includes(lastEquipmentSubject.toLowerCase())) {
        details = `${lastEquipmentSubject}, ${details}`;
      }
    } else if (area && !/nồi đun điện/i.test(details)) {
      lastEquipmentSubject = '';
    }

    if (area) {
      lastNonEmptyArea = area;
    }

    const rawDetails = capitalizeFirst(details);

    // 5. Phrase normalization / rewrite
    const ruleHit = rewriteToFormal
      ? matchPhraseRewriteRule(area, details, dictionary)
      : null;

    let finalDetails = rawDetails;
    let matchedRuleName: string | undefined;
    let category = '';
    let matchedCategoryKeyword: string | undefined;

    if (ruleHit) {
      finalDetails = ruleHit.rule.rewriteDetails;
      matchedRuleName = ruleHit.rule.name;
      if (!area && ruleHit.rule.defaultArea) {
        area = ruleHit.rule.defaultArea;
      }
      if (ruleHit.rule.defaultCategory) {
        category = ruleHit.rule.defaultCategory;
        matchedCategoryKeyword = ruleHit.matchedPattern;
      }
    } else if (rewriteToFormal) {
      finalDetails = applyShorthandExpansionFallback(details);
    }

    if (!category) {
      const inferred = inferCategoryWithReason(area, finalDetails, dictionary);
      category = inferred.category;
      matchedCategoryKeyword = inferred.matchedKeyword;
    }

    return {
      index,
      rawLine,
      skip: false,
      category,
      area,
      details: finalDetails,
      rawDetails,
      matchedRuleName,
      matchedCategoryKeyword,
    };
  });
}

export interface GroupedImportPreview {
  category: string;
  area: string;
  details: string;
  photoIndices: number[];
}

/**
 * Groups consecutive identical non-skipped entries up to 3 photos per FindingRow,
 * or keeps 1-to-1 when mergeConsecutiveDuplicates is false.
 */
export function buildGroupedFindingPreviews(
  entries: ParsedNotepadEntry[],
  mergeConsecutiveDuplicates: boolean,
): GroupedImportPreview[] {
  const groups: GroupedImportPreview[] = [];

  for (const entry of entries) {
    if (entry.skip) continue;

    const last = groups[groups.length - 1];
    const isSameAsLast =
      mergeConsecutiveDuplicates &&
      last &&
      last.photoIndices.length < 3 &&
      last.category.trim().toLowerCase() === entry.category.trim().toLowerCase() &&
      last.area.trim().toLowerCase() === entry.area.trim().toLowerCase() &&
      last.details.trim().toLowerCase() === entry.details.trim().toLowerCase();

    if (isSameAsLast) {
      last.photoIndices.push(entry.index);
    } else {
      groups.push({
        category: entry.category,
        area: entry.area,
        details: entry.details,
        photoIndices: [entry.index],
      });
    }
  }

  return groups;
}

export async function materializeFindingsFromEntries(
  entries: ParsedNotepadEntry[],
  photos: (StagingPhoto | null)[],
  mergeConsecutiveDuplicates: boolean,
): Promise<FindingRow[]> {
  const groups = buildGroupedFindingPreviews(entries, mergeConsecutiveDuplicates);
  const rows: FindingRow[] = [];

  for (const grp of groups) {
    const croppedImages = [];
    for (const photoIdx of grp.photoIndices) {
      const sourcePhoto = photos[photoIdx];
      if (sourcePhoto) {
        const cropped = await stagingPhotoToCroppedImage(sourcePhoto);
        croppedImages.push(cropped);
      }
    }

    rows.push({
      id: createId('row'),
      category: grp.category,
      area: grp.area,
      details: grp.details,
      owner: '',
      dueDate: '',
      images: croppedImages,
      notes: '',
    });
  }

  return rows;
}
