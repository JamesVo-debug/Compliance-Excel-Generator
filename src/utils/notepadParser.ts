import { DEFAULT_COMPLIANCE_DICTIONARY } from '../data/dictionaryDefaults';
import {
  DT1_ZONES,
  isTightenedFactoryZones,
  resolveFactoryZoneMatch,
  stripVietnameseDiacritics,
} from '../data/factoryZones';
import { createId } from '../data/presets';
import { ComplianceDictionary, PhraseRewriteRule } from '../types/dictionary';
import { ChecklistItem, FindingRow, StagingPhoto } from '../types/report';
import { stagingPhotoToCroppedImage } from './imageHelpers';
import { extractOwnerAndDue, prepareNoteLines, PreparedNoteLine } from './notePrep';
import { logTechnical } from './techLog';

export type NotepadTargetType = 'finding' | 'checklist';

export interface ParsedNotepadEntry {
  index: number; // 0-based line index in notepad
  rawLine: string;
  skip: boolean;
  isAreaHeader?: boolean;
  targetType: NotepadTargetType;
  category: string;
  area: string;
  details: string;
  rawDetails: string;
  matchedRuleName?: string;
  matchedCategoryKeyword?: string;
  owner?: string;
  dueDate?: string;
  /** An empty line in the notes (as opposed to an explicit "bỏ"). */
  isBlank?: boolean;
  /** Split out of the previous note line, so it belongs to the same photo. */
  sharesPhoto?: boolean;
  /** The note named no area, so this one was carried over from the line above. */
  areaCarriedOver?: boolean;
  /** Marked with leading or trailing @ as an urgent pre-audit issue. */
  isPreAuditPriority?: boolean;
  /** Marked with leading ? as a question/reminder to verify (consumes no photo slot). */
  isQuestion?: boolean;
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

const FILLER_LEADING_PARENS = new Set([
  'for',
  'to',
  'the',
  'a',
  'an',
  'in',
  'on',
  'at',
  'note',
  'lưu ý',
]);

const CONTINUATION_TOKENS = new Set(['kế tiếp', 'ke tiep', 'tiếp', 'nt', 'như trên']);

const KNOWN_AREA_PREFIX_REGEX =
  /^(khu vực [^,:\n]+|nhà vệ sinh(?:\s*\([^)]+\))?|wc(?:\s*(?:nam|nữ))?|cắt\s+phối\s+hàng|cắt\s*\/\s*xả\s*vải|cutting\s*(?:&|and)\s*unravel\s*(?:area)?|cutting\s+area(?:\s+b)?|guard\s+post(?:\s*,\s*main\s+gate)?|main\s+gate|electrical\s+station|parking\s+area|water\s+treatment(?:\s+plant)?|machine(?:ry)?\s+warehouse|kitchen|hoàn\s+thành\s+\d+|packaging(?:\s+b)?|finished\s+(?:goods\s+)?warehouse|xưởng\s+may(?:\s+b)?(?:\s*,\s*f\d+)?|xưởng\s+sản\s+xuất\s+\d+|xưởng\s+2(?:\s*[·\-]\s*tầng\s*2)?|xưởng\s+\S+|xuong\s+\S+|nhà ăn|bếp ăn|căn\s*tin(?:\s*(?:&|và)\s*may\s*mẫu)?|nhà\s+xe(?:\s*[·\-]?\s*tầng\s*\d+)?|văn\s+phòng(?:\s*tầng\s*\d+)?|đại\s+sảnh(?:\s*[·\-]\s*lễ\s*tân)?|phòng\s+y\s+tế|phòng\s+bảo\s+vệ(?:\s*-\s*cổng\s+chính)?|trạm\s+pccc|trạm\s+điện|x\.?\s*lý\s+nước(?:\s*thải)?|xử\s+lý\s+nước(?:\s*thải)?|máy\s+phát\s+điện(?:\s*[·\-]\s*kho\s*nhiên\s*liệu)?|đóng\s+gói(?:\s*\d+)?|tổ\s+lập\s+trình(?:\s*-\s*kho\s*máy)?|tổ\s+thay\s+thân|tổ\s+phối\s+hàng|tổ\s+\S+|kho\s+[^,:\n]+|cổng(?:\s+[^,:\n]+)?)/i;

const EQUIPMENT_CONTINUATION_HINTS =
  /^(k để|không để|gỡ bỏ|dịch tv|dịch tiếng việt|kiểm định|nút điều khiển|\(giữa\))/i;

const MONTH_MAP: Record<string, string> = {
  jan: 'tháng 1',
  january: 'tháng 1',
  feb: 'tháng 2',
  february: 'tháng 2',
  mar: 'tháng 3',
  march: 'tháng 3',
  apr: 'tháng 4',
  april: 'tháng 4',
  may: 'tháng 5',
  jun: 'tháng 6',
  june: 'tháng 6',
  jul: 'tháng 7',
  july: 'tháng 7',
  aug: 'tháng 8',
  august: 'tháng 8',
  sep: 'tháng 9',
  sept: 'tháng 9',
  september: 'tháng 9',
  oct: 'tháng 10',
  october: 'tháng 10',
  nov: 'tháng 11',
  november: 'tháng 11',
  dec: 'tháng 12',
  december: 'tháng 12',
};

const LABEL_TRANSLATIONS: Record<string, string> = {
  'heat warning': 'Cảnh báo nhiệt',
  'hot surface': 'Bề mặt nóng',
  'push to open': 'Đẩy để mở',
  'pull to open': 'Kéo để mở',
  'nút dùng khẩn cấp': 'Nút dừng khẩn cấp',
  'nút dừng khẩn cấp': 'Nút dừng khẩn cấp',
  'ndkc': 'Nút dừng khẩn cấp',
  'emergency stop': 'Nút dừng khẩn cấp',
  'keep clear': 'Giữ thông thoáng',
  'keep closed': 'Luôn đóng cửa',
  'no entry': 'Không phận sự miễn vào',
  'authorized personnel only': 'Chỉ người có nhiệm vụ mới được vào',
  'high voltage': 'Cảnh báo điện cao thế',
  'caution': 'Chú ý',
  'danger': 'Nguy hiểm',
  'do not touch': 'Cấm chạm vào',
  'fire exit': 'Lối thoát hiểm',
  'no smoking': 'Cấm hút thuốc',
  'watch your step': 'Chú ý bước chân',
  'turn off when not in use': 'Tắt máy khi không sử dụng',
  'wear ear protection': 'Đeo bảo vệ tai',
  'wear safety glasses': 'Đeo kính bảo hộ',
  'wear mask': 'Đeo khẩu trang',
};

function capitalizeFirst(str: string): string {
  const trimmed = str.trim();
  if (!trimmed) return '';
  return trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
}

function isKnownAreaCandidate(
  tag: string,
  dictionary: ComplianceDictionary,
  factoryId?: string,
): boolean {
  const trimmed = tag.trim();
  if (!trimmed) return false;
  if (CONTINUATION_TOKENS.has(trimmed.toLowerCase())) return true;
  if (resolveFactoryZoneMatch(trimmed, factoryId)) return true;

  const lower = trimmed.toLowerCase();
  const stripped = stripVietnameseDiacritics(trimmed);
  for (const aliasRule of dictionary.areaAliases) {
    if (
      aliasRule.aliases.some(
        (a) => a.toLowerCase() === lower || stripVietnameseDiacritics(a) === stripped,
      )
    ) {
      return true;
    }
  }
  return /^(tổ|xưởng|xuong|kho|nhà|khu|phòng|trạm|cổng|wc)\b/i.test(trimmed);
}

const AREA_WORD = /^(?:tổ|to|xưởng|xuong|kho|nhà|nha|khu|phòng|phong|trạm|tram|cổng|cong|bếp|bep|căn|can|căng|cang|văn|van|đại|dai)\s/;

/** Finds the one known area a sentence mentions; null when there is none, or several to choose from. */
export function findAreaInText(
  text: string,
  dictionary: ComplianceDictionary,
  factoryId?: string,
): string | null {
  const lower = text.toLowerCase();
  // Notes typed without accents are compared without accents
  const plain = stripVietnameseDiacritics(text) === lower.trim();
  const names = [
    ...(isTightenedFactoryZones(factoryId) ? DT1_ZONES.flatMap((z) => [z.name, ...z.aliases]) : []),
    ...dictionary.areas,
    ...dictionary.areaAliases.flatMap((r) => r.aliases),
  ]
    .map((n) => (plain ? stripVietnameseDiacritics(n) : n.toLowerCase()))
    .filter((n) => AREA_WORD.test(n))
    .sort((a, b) => b.length - a.length);

  let rest = lower;
  const found = new Set<string>();
  for (const name of names) {
    let at = rest.indexOf(name);
    while (at >= 0) {
      const end = at + name.length;
      const isWhole =
        !/[\p{L}\d]/u.test(rest[at - 1] ?? ' ') && !/[\p{L}\d]/u.test(rest[end] ?? ' ');
      if (isWhole) {
        const area = normalizeAreaName(name, dictionary, factoryId);
        if (!rest.slice(0, at).trim()) return area;
        found.add(area);
        rest = rest.slice(0, at) + '\u0000'.repeat(name.length) + rest.slice(end);
      }
      at = rest.indexOf(name, end);
    }
  }
  return found.size === 1 ? [...found][0] : null;
}

function expandAreaAbbreviations(rawArea: string): string {
  return rawArea
    .replace(/(^|\s)p\.\s*(?=[a-zà-ỹ])/gi, '$1phòng ')
    .replace(/\bkv\b/gi, 'khu vực')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

export function normalizeAreaName(
  rawArea: string,
  dictionary: ComplianceDictionary = DEFAULT_COMPLIANCE_DICTIONARY,
  factoryId?: string,
): string {
  const trimmed = rawArea.trim();
  if (!trimmed) return '';

  // Handle bidirectional area bridges like "(xưởng SX <-> Tổ lập trình)"
  if (/\s*(?:<->|↔)\s*/.test(trimmed)) {
    const parts = trimmed
      .split(/\s*(?:<->|↔)\s*/)
      .map((p) => normalizeAreaName(p, dictionary, factoryId))
      .filter(Boolean);
    if (parts.length >= 2) {
      return parts.join(' <-> ');
    }
  }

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

  const expanded = expandAreaAbbreviations(trimmed);
  if (expanded.toLowerCase() !== lower) {
    const expandedLower = expanded.toLowerCase();
    const expandedStripped = stripVietnameseDiacritics(expanded);
    const expandedFactoryMatch = resolveFactoryZoneMatch(expanded, factoryId);
    if (expandedFactoryMatch) return expandedFactoryMatch.zone.name;
    for (const aliasRule of dictionary.areaAliases) {
      if (
        aliasRule.aliases.some(
          (a) => a.toLowerCase() === expandedLower || stripVietnameseDiacritics(a) === expandedStripped,
        )
      ) {
        return aliasRule.normalizedArea;
      }
    }
  }

  return capitalizeFirst(expanded);
}

export function inferCategoryWithReason(
  area: string,
  details: string,
  dictionary: ComplianceDictionary = DEFAULT_COMPLIANCE_DICTIONARY,
): { category: string; matchedKeyword?: string } {
  const detailsLower = details.toLowerCase();
  const combined = `${area} ${details}`.toLowerCase();

  const matchIn = (text: string): { category: string; matchedKeyword?: string } | null => {
    for (const rule of dictionary.categoryRules) {
      if (
        rule.excludeKeywords &&
        rule.excludeKeywords.some((ex) => ex.trim() && combined.includes(ex.toLowerCase()))
      ) {
        continue;
      }
      const matched = rule.keywords.find(
        (kw) => kw.trim() && text.includes(kw.toLowerCase()),
      );
      if (matched) {
        return { category: rule.category, matchedKeyword: matched };
      }
    }
    return null;
  };

  // Check finding details first so a sub-area name (e.g. "Lối thoát hiểm nội bộ", "WC")
  // doesn't override an explicit Hành Chánh / An toàn issue inside that zone.
  return matchIn(detailsLower) ?? matchIn(combined) ?? { category: 'An toàn' };
}

function translateLabelText(raw: string): string {
  const clean = raw.trim();
  const mapped = LABEL_TRANSLATIONS[clean.toLowerCase()];
  if (mapped) return mapped;
  return clean;
}

const MONTH_BEFORE =
  /(?:\b(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)|tháng\s*\d{1,2})\s*(?:[,&+/-]|and)\s*$/i;

/**
 * This is a garment factory: "may" means sewing ("máy may", "Cắt & May") and an accent-free "sep"
 * means the boss. They are read as months only when the note is plainly about a date: "for May",
 * "May 2025", "April, May", or directly after a maintenance sheet. Otherwise they stay as typed.
 */
function isReallyAMonth(text: string, offset: number, word: string): boolean {
  const before = text.slice(0, offset);
  const after = text.slice(offset + word.length);
  if (/^[\s,/-]*20\d{2}\b/.test(after)) return true;
  if (!/^\s*(?:$|[,.;:)&+/-])/.test(after)) return false;
  if (/\b(?:for|in|of|since|until|month)\s+$/i.test(before)) return true;
  if (!/^[A-Z]/.test(word)) return false;
  return MONTH_BEFORE.test(before) || /\b(?:sheet|maint\.?)[\s,:]*(?:missing[\s,:]*)?$/i.test(before);
}

function normalizeMonthsInText(text: string): string {
  let out = text;
  // Combine "Nov & Dec", "Nov+Dec", "Nov / Dec", "Nov and Dec"
  out = out.replace(
    /\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s*(?:&|and|\+|\/|-)\s*(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\b/gi,
    (_, m1: string, m2: string) => {
      const v1 = MONTH_MAP[m1.toLowerCase()] || m1;
      const v2 = MONTH_MAP[m2.toLowerCase()] || m2;
      return `${v1} & ${v2}`;
    },
  );
  // Single English month tokens
  out = out.replace(
    /\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\b/gi,
    (m: string, _name: string, offset: number, whole: string) =>
      /^(?:may|sep)$/i.test(m) && !isReallyAMonth(whole, offset, m)
        ? m
        : MONTH_MAP[m.toLowerCase()] || m,
  );
  // "month (tháng 12)" -> "tháng 12"
  out = out.replace(/\bmonth\s*\(\s*(tháng\s*\d+)\s*\)/gi, '$1');
  // "for tháng 11" -> "tháng 11"
  out = out.replace(/\bfor\s+(tháng\s*\d+(?:\s*&\s*tháng\s*\d+)?)/gi, '$1');
  return out;
}

function preCleanNoteNoise(text: string): string {
  let out = text.trim();
  // Strip explanatory notes the user left in raw notepad
  out = out.replace(/\(\s*short for\b[^)]*\)/gi, '');
  out = out.replace(/\(\s*phieu kiem tra\s*\)/gi, '');
  out = out.replace(/\bbs\s*\(\s*bổ sung\s*\)/gi, 'bổ sung');
  // Common typos
  out = out.replace(/\bmising\b/gi, 'missing');
  out = out.replace(/\bcuttting\b/gi, 'cutting');
  out = out.replace(/\bpersonel\b/gi, 'personnel');
  out = out.replace(/\bclorine\b/gi, 'Chlorine');
  out = out.replace(/\bchauw\b/gi, 'chưa');
  out = out.replace(/giải quyest/gi, 'giải quyết');
  out = out.replace(/máy cắt thung\b/gi, 'máy cắt thun');
  out = out.replace(/\bneddle\b/gi, 'needle');
  out = out.replace(/\bcigarett\b/gi, 'cigarette');
  out = out.replace(/nút dùng khẩn cấp/gi, 'nút dừng khẩn cấp');
  out = out.replace(/máy cắt dòng/gi, 'máy cắt vòng');
  out = out.replace(/\s{2,}/g, ' ').trim();
  return out;
}

function translateBilingualTokens(text: string): string {
  let out = text.trim();
  if (!out) return '';

  // Preserve & translate quoted labels first so their inner English doesn't get mangled
  const quotedStore: string[] = [];
  out = out.replace(/"([^"]+)"/g, (_, inner: string) => {
    const idx = quotedStore.length;
    quotedStore.push(`"${translateLabelText(inner)}"`);
    return `__QUOTE_${idx}__`;
  });

  // Also capture known unquoted label phrases followed by "label(s)", e.g. "Heat Warning label"
  const knownLabelPattern = Object.keys(LABEL_TRANSLATIONS)
    .sort((a, b) => b.length - a.length)
    .map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .join('|');
  out = out.replace(
    new RegExp(`\\b(${knownLabelPattern})\\s+labels?\\b`, 'gi'),
    (_, phrase: string) => {
      const idx = quotedStore.length;
      quotedStore.push(`nhãn tiếng Việt "${translateLabelText(phrase)}"`);
      return `__QUOTE_${idx}__`;
    },
  );

  // Months first
  out = normalizeMonthsInText(out);

  // Numbered fire extinguishers & PCCC abbreviations
  out = out.replace(/\b1st\s+B\.?PCCC\b/gi, 'Bình PCCC số 1');
  out = out.replace(/\b2nd\s+B\.?PCCC\b/gi, 'Bình PCCC số 2');
  out = out.replace(/\b3rd\s+B\.?PCCC\b/gi, 'Bình PCCC số 3');
  out = out.replace(/(\d+)x\s*\bb\.?pccc\b/gi, '$1 bình PCCC');
  out = out.replace(/\bB\.?PCCC\b|\bbpccc\b/gi, 'bình PCCC');
  out = out.replace(/\bx(\d+)\s+exit\s*(?:->|→)/gi, '$1 biển mũi tên chỉ dẫn lối thoát hiểm (exit)');
  out = out.replace(/(\d+)x\s+exit\s*(?:->|→)/gi, '$1 biển mũi tên chỉ dẫn lối thoát hiểm (exit)');
  out = out.replace(/\bexit\s*(?:->|→)/gi, 'biển mũi tên chỉ dẫn lối thoát hiểm (exit)');

  // Common Vietnamese/English shorthands
  out = out.replace(/\/k\s*phận sự cấm vào/gi, 'bảng "Không phận sự miễn vào"');
  out = out.replace(/k\s*phận sự\s*,?\s*cấm tắt mở/gi, 'bảng "Không phận sự miễn vào, cấm tự ý đóng/mở"');
  out = out.replace(/\/k\s+/gi, ' / không ');
  out = out.replace(/\bk\s+đc\b/gi, 'không được');
  out = out.replace(/\bđc\b/gi, 'được');
  out = out.replace(/(^|\s)k(?=\s*[?.,;!)]|$)/gi, '$1không');
  out = out.replace(/(^|\s)k\s+/gi, '$1không ');
  out = out.replace(/\bng\.\s*vận hành\b/gi, 'người vận hành');
  out = out.replace(/\bbs\b/gi, 'bổ sung');
  out = out.replace(/\bkv\b/gi, 'khu vực');
  out = out.replace(/(^|\s)p\.\s*(?=[a-zà-ỹ])/gi, '$1phòng ');
  out = out.replace(/\b12\s+WRAP\b/gi, '12 nguyên tắc WRAP');
  out = out.replace(/\bCOC\s+CBI\b/gi, 'quy tắc ứng xử COC CBI');
  out = out.replace(/\bTV\s+labels?\b/gi, 'nhãn hướng dẫn / cảnh báo tiếng Việt');
  out = out.replace(/\bTV\b/g, 'tiếng Việt');

  // Equipment & domain terms (longer phrases first)
  out = out.replace(/\bFire\s+Alarm\s*\(the break kind\)/gi, 'nút nhấn báo cháy (loại đập vỡ kính)');
  out = out.replace(/\bFire\s+Alarm\b/gi, 'chuông báo cháy');
  out = out.replace(/\bsmoke\s+detect(?:ors?)?\b/gi, 'đầu báo khói');
  out = out.replace(/(?<!đầu\s+)\bbáo khói\b/gi, 'đầu báo khói');
  out = out.replace(/\bsmoke\b/gi, 'đầu báo khói');
  out = out.replace(/\bgas\s+cylinder\b/gi, 'bình gas');
  out = out.replace(/\bmissing\s+chains\b/gi, 'thiếu dây xích cố định');
  out = out.replace(/\bgas\s+detector\b/gi, 'đầu dò khí gas');
  out = out.replace(/\b(?:doesn't|does\s+not)\s+work\b|\bnot\s+working\b/gi, 'không hoạt động');
  out = out.replace(/\bevac(?:uation)?\s+maps?\b/gi, 'sơ đồ thoát hiểm');
  out = out.replace(/\bB\.?PCCC\s+icons?\b/gi, 'biểu tượng bình PCCC');
  out = out.replace(/\b(?:boost\s*bar|push\s*bar|pushbar)\s*doors?\b/gi, 'cửa thoát hiểm thanh đẩy');
  out = out.replace(/\bpushbar\b/gi, 'cửa thoát hiểm thanh đẩy (Push bar)');
  out = out.replace(/\bsliding\s+doors?\b/gi, 'cửa lùa');
  out = out.replace(/\belectric(?:al)?\s+box(?:es)?\b/gi, 'tủ điện');
  out = out.replace(/\bmedical\s+box(?:es)?\b/gi, 'tủ y tế');
  out = out.replace(/\bmedical\s+checklist\b/gi, 'danh mục kiểm tra tủ y tế');
  out = out.replace(/\baudit\s+checklist\b/gi, 'danh mục kiểm tra đánh giá');
  out = out.replace(/\beye\s*wash(?:\s+stations?)?\b/gi, 'vòi rửa mắt');
  out = out.replace(/\bweak\s+water\s+pressure\b/gi, 'lưu lượng nước yếu');
  out = out.replace(/\blow\s+water\s+pressure\b/gi, 'áp lực nước yếu');
  out = out.replace(/\bwater\s+pressure\b/gi, 'áp lực nước');
  out = out.replace(/\bsteam\s+boiler\b/gi, 'nồi hơi');
  out = out.replace(/\bclose\s+by\b/gi, 'khu vực gần');
  out = out.replace(/\bmotorbikes?\b/gi, 'xe máy');
  out = out.replace(/\bracks?\b/gi, 'giá kệ');
  out = out.replace(/\bboxes\b/gi, 'thùng hàng');
  out = out.replace(/\bgarbage\s+bags?\b/gi, 'túi rác');
  out = out.replace(/\bentry\s*ways?\b/gi, 'lối đi vào');
  out = out.replace(/\bfabric\s+rolls?\b/gi, 'cuộn vải');
  out = out.replace(/\bexit\s+arrow\s+signs?\b/gi, 'biển mũi tên chỉ dẫn lối thoát hiểm (exit)');
  out = out.replace(/\bexit\s+signs?\b/gi, 'biển chỉ dẫn lối thoát hiểm (exit)');
  out = out.replace(/\bescape\s+route\s+tape\b/gi, 'băng keo vạch lối thoát hiểm');
  out = out.replace(/\blối\s+(?:escape|exit)\s+routes?\b/gi, 'lối thoát hiểm');
  out = out.replace(/\bescape\s+routes?\b/gi, 'lối thoát hiểm');
  out = out.replace(/\bexit\s+routes?\b/gi, 'lối thoát hiểm');
  out = out.replace(/\bin\s+compliance\s+(?:to|with)\s+c-?tpat\b/gi, 'để tuân thủ tiêu chuẩn C-TPAT');
  out = out.replace(/\bfor\s+each\s+room\b/gi, 'mỗi phòng');
  out = out.replace(/\b3[\s-]*ways?\b/gi, 'ngã ba');
  out = out.replace(/\bcorners?\b/gi, 'góc rẽ');
  out = out.replace(/\bfaded\b/gi, 'bị mờ');
  out = out.replace(/\bthe\s+lone\s+sewing\s+machine\b/gi, 'máy may đơn lẻ');
  out = out.replace(/\bsewing\s+machines?\b/gi, 'máy may');
  out = out.replace(/\bneedle\s+guards?\b/gi, 'bộ phận bảo vệ kim');
  out = out.replace(/\beye\s+guards?\b/gi, 'tấm chắn bảo vệ mắt');
  out = out.replace(/\bbroken\s+needles?\b/gi, 'kim gãy');
  out = out.replace(/\bmetal\s+detectors?\b/gi, 'máy dò kim');
  out = out.replace(/\bcutting\s*(?:&|and)\s*unravel\s+machines?\b/gi, 'máy cắt / xả vải');
  out = out.replace(/\bcutting\s*(?:&|and)\s*unravel\s+tables?\b/gi, 'bàn cắt / xả vải');
  out = out.replace(/\bmetal\s+gloves?\b/gi, 'găng tay chống cắt (kim loại)');
  out = out.replace(/\bhand\s+gloves?\b/gi, 'găng tay bảo hộ');
  out = out.replace(/\bblades\s+box\b/gi, 'hộp đựng lưỡi dao');
  out = out.replace(/\bsharp\s+tools\s+management\b/gi, 'quản lý dụng cụ sắc nhọn');
  out = out.replace(/\bknives|knifes\b/gi, 'dao');
  out = out.replace(/\bscissors\b/gi, 'kéo');
  out = out.replace(/\bname\s+tags?\b/gi, 'bảng tên người quản lý');
  out = out.replace(/\bindicator\b/gi, 'đồng hồ chỉ thị áp suất');
  out = out.replace(/\bhammer\b/gi, 'búa đập kính');
  out = out.replace(/\bcover\b/gi, 'nắp che / tấm chắn bảo vệ');
  out = out.replace(/\bthảm đứng\b/gi, 'thảm đứng chống mỏi');
  out = out.replace(/\bicons?\b/gi, 'biểu tượng');
  out = out.replace(/\bmanual\b/gi, 'hướng dẫn sử dụng (HDSD)');
  out = out.replace(
    /\bmaint\.?\s*sheet\b|\bmaint\.?\s*sh\b|\bmaintenance\s*sheet\b|\bmaintenance\b|\bmaint\.?/gi,
    'phiếu kiểm tra định kỳ',
  );
  out = out.replace(/\bgiấy\s*(?:KTDK|KT)\b/gi, 'phiếu kiểm tra định kỳ');
  out = out.replace(/\bphiếu\s*(?:KTDK|KT)\b/gi, 'phiếu kiểm tra');
  out = out.replace(/\b(?:KTDK|KT)\s+(\d{1,2})\b/g, 'phiếu kiểm tra định kỳ tháng $1');
  out = out.replace(/\bKTDK\b|\bKT\b/g, 'phiếu kiểm tra định kỳ');
  out = out.replace(/\bresponsible\s+personnel\b/gi, 'thông tin người phụ trách');
  out = out.replace(/\bwarning\b/gi, 'bảng cảnh báo');
  out = out.replace(
    /\b(?:translated|vietnamese|vn)\s+labels?\b/gi,
    'nhãn hướng dẫn / cảnh báo tiếng Việt',
  );
  out = out.replace(/\blabels?\b/gi, 'nhãn hướng dẫn / cảnh báo tiếng Việt');
  out = out.replace(/\block\b/gi, 'ổ khóa');
  out = out.replace(/\bupdate\b/gi, 'cập nhật');
  out = out.replace(/\bmissing\s*\/\s*not\s+yet\b/gi, 'bị thiếu / chưa thực hiện');
  out = out.replace(/\bnot\s+yet\b/gi, 'chưa thực hiện');
  out = out.replace(/\bmissing\b/gi, 'thiếu');
  out = out.replace(/\bneed(?:s)?\b/gi, 'cần');
  out = out.replace(/\bexpired\b/gi, 'đã hết hạn');

  // Restore quoted labels
  out = out.replace(/__QUOTE_(\d+)__/g, (_, idxStr: string) => quotedStore[Number(idxStr)] || '');
  out = out.replace(/\s{2,}/g, ' ').trim();
  return out;
}

function expandSingleClauseToVietnamese(
  area: string,
  clause: string,
  dictionary: ComplianceDictionary,
): { text: string; ruleHit?: { rule: PhraseRewriteRule; matchedPattern: string } } {
  const clean = preCleanNoteNoise(clause);
  if (!clean) return { text: '' };

  // 1. Structured full-clause patterns (higher precision than token replacement)
  const installMatch = clean.match(
    /^(?:B\.?PCCC|bình PCCC)\s*,\s*need\s+to\s+install\s+(\d+)\s*,\s*(\d+)\s+for\s+each\s+room$/i,
  );
  if (installMatch) {
    return {
      text: `Bình PCCC: cần lắp đặt thêm ${installMatch[1]} bình, mỗi phòng ${installMatch[2]} bình`,
    };
  }

  const updateManualYearMatch = clean.match(/^update\s+manual\s*\((\d{4})\)\s*to\s+recent$/i);
  if (updateManualYearMatch) {
    return {
      text: `Cập nhật tài liệu hướng dẫn sử dụng (HDSD) (${updateManualYearMatch[1]}) lên bản mới nhất`,
    };
  }
  if (/^update\s+manual\s+to\s+recent$/i.test(clean)) {
    return {
      text: 'Cập nhật tài liệu hướng dẫn sử dụng (HDSD) lên bản mới nhất',
    };
  }

  if (/^check\s+to\s+see\s+if\s+(?:the\s+)?medical\s+checklist\s+updated\s+yet\s+for\s+new\s+items$/i.test(clean)) {
    return {
      text: 'Kiểm tra danh mục kiểm tra tủ y tế đã cập nhật các hạng mục mới chưa',
    };
  }

  const replaceMatch = clean.match(/^replace\s+(.+?)\s+with\s+(.+)$/i);
  if (replaceMatch) {
    const fromItem = translateBilingualTokens(replaceMatch[1]);
    const toItem = translateBilingualTokens(replaceMatch[2]);
    return {
      text: `Thay thế ${fromItem} bằng ${toItem}`,
    };
  }

  if (/^bags\s+under\s+(.+?)\s+need\s+clean\s+up\s*\/\s*keep\s+empty$/i.test(clean)) {
    const m = clean.match(/^bags\s+under\s+(.+?)\s+need\s+clean\s+up\s*\/\s*keep\s+empty$/i)!;
    const target = translateBilingualTokens(m[1]);
    return {
      text: `Thu dọn và giữ trống khu vực bên dưới ${target} (không để túi/bao)`,
    };
  }

  if (/^no\s+standing\s+on\s+exit\s+route$/i.test(clean)) {
    return {
      text: 'Không đứng hoặc tập trung trên lối thoát hiểm',
    };
  }

  const sharpToolsMatch = clean.match(
    /^sharp\s+tools\s+management\s*(?:\([^)]*\))?\s*needs?\s+name\s+tags?$/i,
  );
  if (sharpToolsMatch) {
    return {
      text: 'Quản lý dụng cụ sắc nhọn (dao, kéo...): cần bổ sung bảng tên người quản lý',
    };
  }

  const lowerGuardMatch = clean.match(/^(.+?),\s*when\s+not\s+in\s+use,\s*lower\s+guard\s+down$/i);
  if (lowerGuardMatch) {
    const machine = translateBilingualTokens(lowerGuardMatch[1]);
    return {
      text: `${capitalizeFirst(machine)}: khi không sử dụng phải hạ tấm bảo vệ xuống`,
    };
  }

  const steamBoilerMatch = clean.match(
    /^steam\s+boiler,\s*close\s+by,\s*missing:\s*(.+)$/i,
  );
  if (steamBoilerMatch) {
    const items = steamBoilerMatch[1]
      .split(/\s*\/\s*/)
      .map((item) => translateBilingualTokens(item))
      .filter(Boolean);
    return {
      text: `Khu vực gần nồi hơi thiếu ${items.join(', ')}`,
    };
  }

  const blockingMatch = clean.match(/^(.+?)\s+blocking\s+(.+)$/i);
  if (blockingMatch) {
    const blocker = translateBilingualTokens(blockingMatch[1]);
    const target = translateBilingualTokens(blockingMatch[2]);
    return {
      text: `${capitalizeFirst(blocker)} để chắn / cản trở ${target}`,
    };
  }

  const expiredMatch = clean.match(
    /^(.+?)\s+maint\.?\s*sheet\s+expired\s*\(need\s+yearly\s+update\)$/i,
  );
  if (expiredMatch) {
    const subj = translateBilingualTokens(expiredMatch[1]);
    return {
      text: `Phiếu kiểm tra định kỳ ${subj} đã hết hạn (cần cập nhật hàng năm)`,
    };
  }

  const missingMaintPeriodMatch = clean.match(
    /^(?:(.+?)(?:\s*,\s*|\s+))?missing\s+(?:maint\.?\s*sheet|maint\.?\s*sh|maintenance\s*sheet|maintenance|maint\.?)\s*(?:,\s*|\s+)(?:(?:for|in|of|on)\s+)?((?:(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?|tháng\s*\d+|t\.?\s*\d{1,2}|q[1-4]|quý\s*\d)\b).*)$/i,
  );
  if (missingMaintPeriodMatch) {
    const subj = missingMaintPeriodMatch[1]
      ? translateBilingualTokens(missingMaintPeriodMatch[1])
      : '';
    const period = translateBilingualTokens(missingMaintPeriodMatch[2]);
    return {
      text: subj
        ? `${capitalizeFirst(subj)} chưa cập nhật phiếu kiểm tra định kỳ ${period}`
        : `Chưa cập nhật phiếu kiểm tra định kỳ ${period}`,
    };
  }

  const missingInFrontMatch = clean.match(/^missing\s+(.+?)\s+in\s+front\s+of\s+(.+)$/i);
  if (missingInFrontMatch) {
    const item = translateBilingualTokens(missingInFrontMatch[1]);
    const loc = translateBilingualTokens(missingInFrontMatch[2])
      .replace(/^main gate$/i, 'cổng chính');
    return {
      text: `Thiếu ${item} phía trước ${loc}`,
    };
  }

  const needLabelMatch = clean.match(/^(.+?)\s+needs?\s+(?:"([^"]+)"|([a-z0-9\s/-]+?))\s+labels?$/i);
  if (needLabelMatch) {
    const subj = translateBilingualTokens(needLabelMatch[1]);
    const rawLabel = (needLabelMatch[2] || needLabelMatch[3] || '').trim();
    if (/^(?:translated|vietnamese|vn)$/i.test(rawLabel)) {
      return {
        text: `${capitalizeFirst(subj)} cần bổ sung nhãn hướng dẫn / cảnh báo tiếng Việt`,
      };
    }
    const labelText = translateLabelText(rawLabel);
    return {
      text: `${capitalizeFirst(subj)} cần bổ sung nhãn tiếng Việt "${labelText}"`,
    };
  }

  const subjectlessNeedLabelMatch = clean.match(/^needs?\s+(?:"([^"]+)"|([a-z0-9\s/-]+?))\s+labels?$/i);
  if (subjectlessNeedLabelMatch) {
    const rawLabel = (subjectlessNeedLabelMatch[1] || subjectlessNeedLabelMatch[2] || '').trim();
    if (/^(?:translated|vietnamese|vn)$/i.test(rawLabel)) {
      return {
        text: 'Cần bổ sung nhãn hướng dẫn / cảnh báo tiếng Việt',
      };
    }
    const labelText = translateLabelText(rawLabel);
    return {
      text: `Cần bổ sung nhãn tiếng Việt "${labelText}"`,
    };
  }

  const translatedLabelMatch = clean.match(
    /^(.+?),\s*missing,\s*(?:translated|vietnamese|vn)?\s*labels?(?:\s+"([^"]+)")?$/i,
  );
  if (translatedLabelMatch) {
    const subj = translateBilingualTokens(translatedLabelMatch[1]);
    if (translatedLabelMatch[2]) {
      return {
        text: `${capitalizeFirst(subj)}: thiếu nhãn tiếng Việt "${translateLabelText(translatedLabelMatch[2])}"`,
      };
    }
    return {
      text: `${capitalizeFirst(subj)}: thiếu nhãn hướng dẫn / cảnh báo tiếng Việt`,
    };
  }

  const resignNovMatch = clean.match(/^phiếu thôi việc,\s*bổ sung\s+tháng\s+(\d+)$/i);
  if (resignNovMatch) {
    return {
      text: `Bổ sung phiếu thôi việc tháng ${resignNovMatch[1]}`,
    };
  }

  const changeLabelMatch = clean.match(
    /^(.+?),\s*change\s+labels?(?:\s*,\s*|\s+to\s+|\s+into\s+|\s+)(?:"([^"]+)"|(.+))$/i,
  );
  if (changeLabelMatch) {
    const subj = translateBilingualTokens(changeLabelMatch[1]);
    const rawTarget = (changeLabelMatch[2] || changeLabelMatch[3] || '').trim();
    const labelText = translateLabelText(rawTarget);
    return {
      text: `${capitalizeFirst(subj)}: thay đổi nhãn thành "${capitalizeFirst(labelText)}"`,
    };
  }

  const pctMachineMissingMatch = clean.match(
    /^(\d+%)\s+(sewing\s+machines?|máy may)\s*,\s*missing\s*,\s*(.+)$/i,
  );
  if (pctMachineMissingMatch) {
    const pct = pctMachineMissingMatch[1];
    const machine = translateBilingualTokens(pctMachineMissingMatch[2]);
    const missingItem = translateBilingualTokens(pctMachineMissingMatch[3]);
    return {
      text: `Khoảng ${pct} ${machine} thiếu ${missingItem}`,
    };
  }

  const sharpToolsListMatch = clean.match(
    /^lỗi chung\s*,\s*không quản lý vật nhọn\s*,\s*(.+)$/i,
  );
  if (sharpToolsListMatch) {
    const items = sharpToolsListMatch[1]
      .split(/\s*,\s*/)
      .map((s) => translateBilingualTokens(s))
      .filter(Boolean);
    return {
      text: `Lỗi chung: chưa quản lý vật nhọn (${items.join(', ')})`,
    };
  }

  const fadedMatch = clean.match(/^faded\s+(.+)$/i);
  if (fadedMatch) {
    const item = translateBilingualTokens(fadedMatch[1]);
    return {
      text: `${capitalizeFirst(item)} bị mờ, cần dán lại`,
    };
  }

  const subjectKtMatch = clean.match(/^(.+?),\s*(?:KTDK|KT)$/i);
  if (subjectKtMatch) {
    const subj = translateBilingualTokens(subjectKtMatch[1]);
    return {
      text: `${capitalizeFirst(subj)}: thiếu phiếu kiểm tra định kỳ`,
    };
  }

  // 2. Check dictionary PhraseRewriteRule only when pattern matches the whole clause closely
  const ruleHit = matchPhraseRewriteRule(area, clean, dictionary);
  if (ruleHit) {
    const lenRatio = ruleHit.matchedPattern.length / clean.length;
    if (lenRatio >= 0.72 || clean.toLowerCase().trim() === ruleHit.matchedPattern) {
      return { text: ruleHit.rule.rewriteDetails, ruleHit };
    }
  }

  // 3. Comma-structured pattern: "Subject, item(s), [month], status" or "Subject, missing, item"
  const commaParts = clean
    .split(/\s*,\s*/)
    .map((p) => p.trim())
    .filter(Boolean);

  if (commaParts.length >= 2) {
    const translatedParts = commaParts.map((p) => translateBilingualTokens(p));
    const lowerParts = commaParts.map((p) => p.toLowerCase());

    // e.g. "Fire alarm, missing" or "missing, lock"
    if (translatedParts.length === 2 && lowerParts[1] === 'missing') {
      return { text: `Thiếu ${translatedParts[0].toLowerCase()}` };
    }
    if (translatedParts.length === 2 && lowerParts[0] === 'missing') {
      return { text: `Thiếu ${translatedParts[1]}` };
    }

    // e.g. "Máy sấy, chưa, KT, thiếu tên máy trên giấy KT"
    if (
      translatedParts.length >= 3 &&
      lowerParts[1] === 'chưa' &&
      /^(?:kt|ktdk)$/i.test(lowerParts[2])
    ) {
      const subject = capitalizeFirst(translatedParts[0]);
      const rest = translatedParts.slice(3).join(', ');
      return {
        text: rest
          ? `${subject}: chưa kiểm tra định kỳ, ${rest}`
          : `${subject}: chưa kiểm tra định kỳ`,
      };
    }

    // e.g. "Thang máy, bổ sung, \"Không mở cửa khi vận hành\"" or "chuông báo cháy, update, KT 12"
    if (translatedParts.length >= 3 && /^(?:bs|bổ sung|update|cập nhật)$/i.test(lowerParts[1])) {
      const subject = capitalizeFirst(translatedParts[0]);
      const verb = /^(?:update|cập nhật)$/i.test(lowerParts[1]) ? 'cập nhật' : 'bổ sung';
      const rest = translatedParts.slice(2).join(', ');
      return { text: `${subject}: ${verb} ${rest}` };
    }

    // e.g. "Electrical box, missing, maintenance, Nov & Dec" -> behind on specific months
    if (
      translatedParts.length >= 4 &&
      lowerParts[1] === 'missing' &&
      /^(?:maint\.?\s*sheet|maint\.?\s*sh|maintenance\s*sheet|maintenance|maint\.?|ktdk|kt)$/i.test(
        lowerParts[2],
      )
    ) {
      const periodRaw = commaParts.slice(3).join(', ');
      if (
        /^(?:(?:for|in|of|on)\s+)?(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|tháng\s*\d+|t\.?\s*\d{1,2}|q[1-4]|quý\s*\d)/i.test(
          periodRaw,
        )
      ) {
        const subject = capitalizeFirst(translatedParts[0]);
        const period = translateBilingualTokens(periodRaw.replace(/^(?:for|in|of|on)\s+/i, ''));
        return {
          text: `${subject} chưa cập nhật phiếu kiểm tra định kỳ ${period}`,
        };
      }
    }

    // e.g. "Fire alarm, missing, KT" or "Boostbar door, missing, label"
    if (translatedParts.length >= 3 && lowerParts[1] === 'missing') {
      const subject = capitalizeFirst(translatedParts[0]);
      const missingItems = translatedParts.slice(2).join(', ');
      return { text: `${subject}: thiếu ${missingItems}` };
    }

    // e.g. "Máy hút chỉ, phiếu kiểm tra định kỳ, tháng 12, chưa thực hiện"
    const lastLower = lowerParts[lowerParts.length - 1];
    if (
      lastLower === 'not yet' ||
      lastLower === 'missing' ||
      lastLower === 'missing/not yet' ||
      lastLower === 'missing / not yet'
    ) {
      const subject = capitalizeFirst(translatedParts[0]);
      const middle = translatedParts.slice(1, -1);
      const statusVi =
        lastLower === 'not yet'
          ? 'chưa thực hiện'
          : lastLower === 'missing'
            ? 'còn thiếu'
            : 'bị thiếu / chưa thực hiện';
      if (middle.length === 1 && !/tháng/i.test(middle[0])) {
        return { text: `${subject}: ${statusVi} ${middle[0]}` };
      }
      return { text: `${subject}: ${middle.join(' ')} ${statusVi}` };
    }
  }

  // 4. Generic fallback token translation
  const fallback = translateBilingualTokens(clean)
    .replace(/\bmain gate\b/gi, 'cổng chính')
    .replace(/\s{2,}/g, ' ')
    .trim();

  return { text: capitalizeFirst(fallback) };
}

/**
 * Expands shorthand / mixed English-Vietnamese notes into 100% formal Vietnamese,
 * handling `+` combined clauses without dropping trailing conditions.
 */
export function expandComplianceNoteText(
  area: string,
  rawDetails: string,
  dictionary: ComplianceDictionary = DEFAULT_COMPLIANCE_DICTIONARY,
): { details: string; ruleHit: { rule: PhraseRewriteRule; matchedPattern: string } | null } {
  const clean = preCleanNoteNoise(rawDetails);
  if (!clean) return { details: '', ruleHit: null };

  // Try full-text phrase rewrite rule first when it closely covers the whole note (including explicit '+' rules)
  const fullRuleHit = matchPhraseRewriteRule(area, clean, dictionary);
  if (fullRuleHit) {
    const lenRatio = fullRuleHit.matchedPattern.length / clean.length;
    if (
      clean.toLowerCase() === fullRuleHit.matchedPattern ||
      (!clean.includes('+') && lenRatio >= 0.72) ||
      (clean.includes('+') && lenRatio >= 0.88)
    ) {
      return { details: fullRuleHit.rule.rewriteDetails, ruleHit: fullRuleHit };
    }
  }

  if (!clean.includes('+')) {
    const single = expandSingleClauseToVietnamese(area, clean, dictionary);
    return {
      details: single.text,
      ruleHit: single.ruleHit || null,
    };
  }

  // Handle `+` compounds: check whether `+` is inside a month range like "Nov+Dec" vs joining clauses
  // Normalize month "+" first so "Nov+Dec" does NOT get split as two separate defects
  const monthNormalized = normalizeMonthsInText(clean);
  if (!monthNormalized.includes('+')) {
    const single = expandSingleClauseToVietnamese(area, monthNormalized, dictionary);
    return {
      details: single.text,
      ruleHit: single.ruleHit || null,
    };
  }

  const rawSegments = monthNormalized
    // "+84…" is a phone number, not two notes joined with a plus
    .split(/\s*\+(?!\d{2})\s*/)
    .map((s) => s.trim())
    .filter(Boolean);

  if (rawSegments.length === 1) {
    const single = expandSingleClauseToVietnamese(area, rawSegments[0], dictionary);
    return { details: single.text, ruleHit: single.ruleHit || null };
  }

  // Pattern A: "Subject, Item1 + Item2, missing/not yet" (trailing shared status after last '+')
  const lastSeg = rawSegments[rawSegments.length - 1];
  const trailingStatusMatch = lastSeg.match(/^(.+?),\s*(missing(?:\s*\/\s*not\s+yet)?|not\s+yet)$/i);
  if (trailingStatusMatch && rawSegments[0].includes(',')) {
    const itemLast = translateBilingualTokens(trailingStatusMatch[1]);
    const statusRaw = trailingStatusMatch[2].toLowerCase();
    const statusText =
      statusRaw === 'not yet'
        ? 'thiếu / chưa có'
        : statusRaw === 'missing'
          ? 'thiếu'
          : 'bị thiếu / chưa thực hiện';

    const firstParts = rawSegments[0].split(/\s*,\s*/).map((s) => s.trim()).filter(Boolean);
    const subject = capitalizeFirst(translateBilingualTokens(firstParts[0]));
    const firstItem = firstParts.slice(1).map((s) => translateBilingualTokens(s)).join(', ');
    const middleItems = rawSegments
      .slice(1, -1)
      .map((s) => translateBilingualTokens(s))
      .filter(Boolean);
    const allItems = [firstItem, ...middleItems, itemLast].filter(Boolean);
    const joinedItems =
      allItems.length >= 2
        ? `${allItems.slice(0, -1).join(', ')} và ${allItems[allItems.length - 1]}`
        : allItems[0] || '';
    return {
      details: `${subject}: ${statusText} ${joinedItems}`,
      ruleHit: null,
    };
  }

  // Pattern B: "Subject, missing, Item1 + Item2" (leading missing in first segment)
  const firstLeadingMissing = rawSegments[0].match(/^(.+?),\s*missing,\s*(.+)$/i);
  if (firstLeadingMissing) {
    const subject = capitalizeFirst(translateBilingualTokens(firstLeadingMissing[1]));
    const firstItem = translateBilingualTokens(firstLeadingMissing[2]);
    const restItems = rawSegments
      .slice(1)
      .map((s) => translateBilingualTokens(s))
      .filter(Boolean);
    const allItems = [firstItem, ...restItems].filter(Boolean);
    const joinedItems =
      allItems.length >= 2
        ? `${allItems.slice(0, -1).join(', ')} và ${allItems[allItems.length - 1]}`
        : allItems[0] || '';
    return {
      details: `${subject}: thiếu ${joinedItems}`,
      ruleHit: null,
    };
  }

  // Pattern C: "máy cắt vòng, when not in use, lower guard down + missing, hand glove + KT"
  // Expand each segment independently and join naturally
  const expandedSegments: string[] = [];
  let firstRuleHit: { rule: PhraseRewriteRule; matchedPattern: string } | null = null;

  for (let i = 0; i < rawSegments.length; i++) {
    let seg = rawSegments[i];
    // Handle standalone "missing, X" inside a secondary segment
    const secMissingMatch = seg.match(/^missing,\s*(.+)$/i);
    if (secMissingMatch) {
      const nextPieces: string[] = [translateBilingualTokens(secMissingMatch[1])];
      // Merge subsequent short item-only segments (like "+ KT") into this missing list
      while (
        i + 1 < rawSegments.length &&
        !/[,:]/.test(rawSegments[i + 1]) &&
        !/^(?:need|thiếu|cần|vệ sinh|when|missing)/i.test(rawSegments[i + 1])
      ) {
        i += 1;
        nextPieces.push(translateBilingualTokens(rawSegments[i]));
      }
      const combinedMissing =
        nextPieces.length >= 2
          ? `${nextPieces.slice(0, -1).join(', ')} và ${nextPieces[nextPieces.length - 1]}`
          : nextPieces[0];
      expandedSegments.push(`thiếu ${combinedMissing}`);
      continue;
    }

    // Strip wrapping quotes if segment is already a complete Vietnamese action sentence
    if (/^"[^"]+"$/.test(seg)) {
      seg = seg.slice(1, -1).trim();
    }

    const res = expandSingleClauseToVietnamese(area, seg, dictionary);
    if (!firstRuleHit && res.ruleHit) firstRuleHit = res.ruleHit;
    if (res.text) {
      expandedSegments.push(
        i === 0 ? res.text : res.text.charAt(0).toLowerCase() + res.text.slice(1),
      );
    }
  }

  // Make comma-separated multi-item endings inside segment 0 look clean (replace ", " before last item with " và ")
  const formattedFirst = expandedSegments[0]
    ? expandedSegments[0].replace(
        /^(Bình PCCC thiếu [^,]+,\s*[^,]+),\s*([^,]+)$/i,
        '$1 và $2',
      )
    : '';
  const rest = expandedSegments.slice(1);
  const combined =
    rest.length > 0 ? `${formattedFirst}, đồng thời ${rest.join(', ')}` : formattedFirst;

  return {
    details: capitalizeFirst(combined),
    ruleHit: firstRuleHit,
  };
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
    inspectionDateIso?: string;
  } = {},
): ParsedNotepadEntry[] {
  const stripLeadingNumbers = options.stripLeadingNumbers ?? true;
  const rewriteToFormal = options.rewriteToFormal ?? true;
  const dictionary = options.dictionary ?? DEFAULT_COMPLIANCE_DICTIONARY;
  const factoryId = options.factoryId;

  const preparedLines = prepareNoteLines(text);

  let lastNonEmptyArea = '';
  let lastAreaIsHeading = false;
  let lastEquipmentSubject = '';

  const readLine = (prepared: PreparedNoteLine, index: number): ParsedNotepadEntry => {
    const rawLine = prepared.raw;
    let line = prepared.text;

    if (stripLeadingNumbers) {
      // The look-ahead keeps "3.5m dây" and "10:30" intact
      line = line.replace(/^\d{1,3}(?:\s*[.):](?!\d)\s*|\s+-\s*|\s*-\s+)/, '').trim();
    }

    // Blank line or explicit "bỏ"
    if (!line || /^bỏ$/i.test(line)) {
      return {
        index,
        rawLine,
        skip: true,
        isAreaHeader: false,
        targetType: 'finding',
        category: '',
        area: '',
        details: line || 'bỏ',
        rawDetails: line || 'bỏ',
        isBlank: !rawLine,
      };
    }

    // Standalone area header line (single or stacked): "(Guard post, main gate)", "(khu hoàn thành)(phòng hút ẩm)"
    if (/^(?:\([^)]+\)\s*)+:?\s*$/.test(line)) {
      const tags = Array.from(line.matchAll(/\(([^)]+)\)/g))
        .map((m) => m[1].trim())
        .filter(Boolean);
      const isNonAreaHeader =
        tags.length === 0 ||
        tags.some((tag) => {
          const tagLower = tag.toLowerCase();
          return (
            tagLower === 'bs' ||
            CONTINUATION_TOKENS.has(tagLower) ||
            NON_AREA_TRAILING_PARENS.has(tagLower) ||
            FILLER_LEADING_PARENS.has(tagLower)
          );
        });
      if (!isNonAreaHeader) {
        const normalizedParts: string[] = [];
        const seenLower = new Set<string>();
        for (const tag of tags) {
          const norm = normalizeAreaName(tag, dictionary, factoryId);
          const key = norm.toLowerCase();
          if (norm && !seenLower.has(key)) {
            seenLower.add(key);
            normalizedParts.push(norm);
          }
        }
        const headerArea = normalizedParts.join(' - ');
        if (headerArea) {
          lastNonEmptyArea = headerArea;
          lastAreaIsHeading = true;
          lastEquipmentSubject = '';
          return {
            index,
            rawLine,
            skip: true,
            isAreaHeader: true,
            targetType: 'finding',
            category: '',
            area: headerArea,
            details: headerArea,
            rawDetails: line,
          };
        }
      }
    }

    // Check leading or trailing "@" marker -> Pre-audit urgent issue (Checklist + optionally FindingRow)
    let targetType: NotepadTargetType = 'finding';
    let isPreAuditPriority = false;
    let isQuestion = false;
    let details = line;

    // Leading "?" marks a question/reminder to verify later (does not consume a photo slot)
    if (/^\?\s*\S/.test(details)) {
      isQuestion = true;
      details = details.replace(/^\?\s*/, '').trim();
      if (/^\d{1,2}(?:\s*,\s*\d{1,2})+\s+/.test(details)) {
        details = `tháng ${details}`;
      }
    }

    // Leading "+ (bs) ..." or "+ quy trình ..." means "Bổ sung ..."
    if (/^\+\s*(?:\(\s*bs\s*\)|bs)\s+/i.test(details)) {
      details = details.replace(/^\+\s*(?:\(\s*bs\s*\)|bs)\s+/i, 'bổ sung ');
    } else if (
      /^\+\s*(?!\d)(?:quy trình|bảng|biển|đèn|bình|hồ sơ|thông tin|hdsd|vạch|báo khói|ng\.?\s*vận hành|người vận hành|nút|nhãn|thảm|dây|ổ khóa|màn|nắp|cover)/i.test(
        details,
      )
    ) {
      details = details.replace(/^\+\s*/, 'bổ sung ');
    } else if (/^\(\s*bs\s*\)\s+/i.test(details)) {
      details = details.replace(/^\(\s*bs\s*\)\s+/i, 'bổ sung ');
    }

    const extractAtMarker = (input: string): { cleaned: string; found: boolean } => {
      let current = input.trim();
      let found = false;
      if (current.startsWith('@') && !/^@(?:SUM|AVERAGE|COUNT|MIN|MAX|IF)\b/i.test(current)) {
        found = true;
        current = current.slice(1).trim();
      }
      const trailingMatch = current.match(
        /(?:^|\s)@(?=\s*(?:[,;|]|$|(?:PIC|phụ\s*trách|người\s*(?:phụ\s*trách|thực\s*hiện|làm)|hạn|deadline)\b))/iu,
      );
      if (trailingMatch && trailingMatch.index !== undefined) {
        found = true;
        const before = current.slice(0, trailingMatch.index).trimEnd();
        const after = current
          .slice(trailingMatch.index + trailingMatch[0].length)
          .replace(/^\s*[,;|]\s*/, ', ')
          .trimStart();
        current = `${before}${after ? (before && !after.startsWith(',') ? ` ${after}` : after) : ''}`
          .replace(/\s{2,}/g, ' ')
          .replace(/^[,;\s]+|[,;\s]+$/g, '')
          .trim();
      } else if (/[^\s.@]@$/.test(current) && !/\S+@\S+\.\S+$/.test(current)) {
        found = true;
        current = current.slice(0, -1).trim();
      }
      return { cleaned: current, found };
    };

    const firstAt = extractAtMarker(details);
    if (firstAt.found) {
      targetType = 'checklist';
      isPreAuditPriority = true;
      details = firstAt.cleaned;
      if (!details) {
        return {
          index,
          rawLine,
          skip: true,
          isAreaHeader: false,
          targetType: 'checklist',
          isPreAuditPriority: true,
          category: '',
          area: '',
          details: '',
          rawDetails: line,
        };
      }
    }

    const assigned = extractOwnerAndDue(details, options.inspectionDateIso);
    details = assigned.text || details;

    // Catch any trailing "@" exposed after removing PIC / due date clauses
    const postOwnerAt = extractAtMarker(details);
    if (postOwnerAt.found) {
      targetType = 'checklist';
      isPreAuditPriority = true;
      details = postOwnerAt.cleaned || details;
    }

    let area = '';

    // 1. Check leading parentheses: "(tổ cắt) vệ sinh bình PCCC" or "(for) Fire Alarm..."
    const leadingParenMatch = details.match(/^\(([^)]+)\)\s*(.+)$/);
    if (leadingParenMatch) {
      const tag = leadingParenMatch[1].trim();
      const tagLower = tag.toLowerCase();
      const rest = leadingParenMatch[2].trim();
      if (FILLER_LEADING_PARENS.has(tagLower)) {
        // Filler tag like "(for)" — strip tag, keep inherited area
        details = rest;
      } else if (CONTINUATION_TOKENS.has(tagLower)) {
        area = lastNonEmptyArea;
        details = rest;
      } else if (NON_AREA_TRAILING_PARENS.has(tagLower)) {
        // e.g. "(giữa) ..." keeps qualifier and checks equipment carry-over
      } else {
        area = normalizeAreaName(tag, dictionary, factoryId);
        details = rest;
      }
    } else {
      // 2. Check trailing parentheses: "lấn lối exit (tổ cắt)"
      // Only treat as area if tag resolves to a known zone / area alias / explicit Vietnamese area prefix
      const trailingParenMatch = details.match(/^(.+?)\s*\(([^)]+)\)$/);
      if (trailingParenMatch) {
        const mainText = trailingParenMatch[1].trim();
        const tag = trailingParenMatch[2].trim();
        const tagLower = tag.toLowerCase();
        if (
          !NON_AREA_TRAILING_PARENS.has(tagLower) &&
          isKnownAreaCandidate(tag, dictionary, factoryId)
        ) {
          if (CONTINUATION_TOKENS.has(tagLower)) {
            area = lastNonEmptyArea;
          } else {
            area = normalizeAreaName(tag, dictionary, factoryId);
          }
          details = mainText;
        }
      }
    }

    // 3. Check known area prefixes: "nhà vệ sinh (nữ) ...", "cutting & unravel area, no standing..."
    if (!area) {
      const prefixMatch = details.match(KNOWN_AREA_PREFIX_REGEX);
      if (prefixMatch) {
        const candidateArea = prefixMatch[1].trim();
        const remainder = details.slice(prefixMatch[0].length);
        // Require explicit punctuation separator OR known Vietnamese multi-word area prefix
        const hasExplicitSeparator = /^\s*[,\-:]\s*/.test(remainder);
        const isVietnameseAreaPrefix =
          /^(khu vực|nhà vệ sinh|wc|cắt\s+phối\s+hàng|cắt\s*\/\s*xả\s*vải|xưởng|nhà ăn|bếp ăn|căn\s*tin|nhà\s+xe|văn\s+phòng|đại\s+sảnh|phòng|trạm|xử\s+lý\s+nước|đóng\s+gói|tổ|kho|cổng)/i.test(
            candidateArea,
          );
        const afterPrefix = remainder.replace(/^[,\-:\s]+/, '').trim();
        if (afterPrefix.length > 0 && (hasExplicitSeparator || isVietnameseAreaPrefix)) {
          area = normalizeAreaName(candidateArea, dictionary, factoryId);
          details = afterPrefix;
        }
      }
    }

    // "nền ướt ở nhà ăn", "kho vải dây điện hở": the wording stays as typed, only the area is read
    const mentionedArea = area ? null : findAreaInText(details, dictionary, factoryId);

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

    let areaCarriedOver = false;
    if (mentionedArea && !lastAreaIsHeading) {
      area = mentionedArea;
      lastNonEmptyArea = area;
    } else if (area) {
      if (area !== lastNonEmptyArea) lastAreaIsHeading = false;
      lastNonEmptyArea = area;
    } else if (lastNonEmptyArea) {
      area = lastNonEmptyArea;
      areaCarriedOver = !lastAreaIsHeading;
    }

    const rawDetails = capitalizeFirst(details);

    // 5. Phrase normalization / 100% Vietnamese shorthand expansion
    let finalDetails = rawDetails;
    let matchedRuleName: string | undefined;
    let category = '';
    let matchedCategoryKeyword: string | undefined;

    if (rewriteToFormal) {
      const expanded = expandComplianceNoteText(area, details, dictionary);
      finalDetails = expanded.details || rawDetails;
      if (expanded.ruleHit) {
        matchedRuleName = expanded.ruleHit.rule.name;
        if (!area && expanded.ruleHit.rule.defaultArea) {
          area = expanded.ruleHit.rule.defaultArea;
        }
        if (expanded.ruleHit.rule.defaultCategory) {
          category = expanded.ruleHit.rule.defaultCategory;
          matchedCategoryKeyword = expanded.ruleHit.matchedPattern;
        }
      } else if (finalDetails !== rawDetails) {
        matchedRuleName = 'Tự động dịch & mở rộng tốc ký';
      }
    }

    if (!category) {
      const inferred = inferCategoryWithReason(area, `${details} ${finalDetails}`, dictionary);
      category = inferred.category;
      matchedCategoryKeyword = inferred.matchedKeyword;
    }

    return {
      index,
      rawLine,
      skip: false,
      isAreaHeader: false,
      targetType,
      isPreAuditPriority,
      ...(isQuestion ? { isQuestion: true } : {}),
      category,
      area,
      details: finalDetails,
      rawDetails,
      matchedRuleName,
      matchedCategoryKeyword,
      owner: assigned.owner,
      dueDate: assigned.dueDate,
      areaCarriedOver,
      sharesPhoto: prepared.sharesPhoto,
    };
  };

  return preparedLines.map((prepared, index) => {
    try {
      return readLine(prepared, index);
    } catch (err) {
      // One odd line must never lose the rest of the notes: keep it exactly as typed.
      logTechnical('Đọc ghi chú', err, prepared.raw);
      return {
        index,
        rawLine: prepared.raw,
        skip: false,
        targetType: 'finding',
        category: '',
        area: lastNonEmptyArea,
        details: prepared.text,
        rawDetails: prepared.text,
        sharesPhoto: prepared.sharesPhoto,
      };
    }
  });
}

/**
 * Computes the photo slot index (0-based into StagingPhotos) for each parsed entry.
 * Standalone `(Area)` headers never consume a photo slot.
 * By default, `@` checklist lines also do not consume a photo slot unless `checklistConsumesPhoto` is true.
 */
export function computeEntryPhotoSlotMap(
  entries: ParsedNotepadEntry[],
  checklistConsumesPhoto: boolean = false,
  blankLinesConsumePhoto: boolean = true,
): Map<number, number | null> {
  const map = new Map<number, number | null>();
  let nextSlot = 0;
  let lastSlot: number | null = null;

  for (const entry of entries) {
    if (entry.isAreaHeader || entry.isQuestion) {
      map.set(entry.index, null);
      continue;
    }
    if (entry.targetType === 'checklist' && !checklistConsumesPhoto) {
      map.set(entry.index, null);
      continue;
    }
    if (entry.isBlank && !blankLinesConsumePhoto) {
      map.set(entry.index, null);
      continue;
    }
    if (entry.sharesPhoto && lastSlot !== null) {
      map.set(entry.index, lastSlot);
      continue;
    }
    map.set(entry.index, nextSlot);
    lastSlot = nextSlot;
    nextSlot += 1;
  }

  return map;
}

export interface GroupedImportPreview {
  category: string;
  area: string;
  details: string;
  photoIndices: number[];
  owner: string;
  dueDate: string;
  sourceNote: string;
  areaCarriedOver?: boolean;
  isPreAuditPriority?: boolean;
  isQuestion?: boolean;
  entryIndices?: number[];
}

/**
 * Groups consecutive identical non-skipped finding entries up to 3 photos per FindingRow,
 * or keeps 1-to-1 when mergeConsecutiveDuplicates is false.
 */
export function buildGroupedFindingPreviews(
  entries: ParsedNotepadEntry[],
  mergeConsecutiveDuplicates: boolean,
  checklistConsumesPhoto: boolean = false,
  blankLinesConsumePhoto: boolean = true,
  includeChecklistInFindings: boolean = false,
): GroupedImportPreview[] {
  const photoMap = computeEntryPhotoSlotMap(
    entries,
    checklistConsumesPhoto,
    blankLinesConsumePhoto,
  );
  const groups: GroupedImportPreview[] = [];

  for (const entry of entries) {
    if (entry.skip) continue;
    if (entry.targetType === 'checklist' && !includeChecklistInFindings) continue;

    const photoSlot = photoMap.get(entry.index);
    const entryPriority = Boolean(entry.isPreAuditPriority || entry.targetType === 'checklist');
    const last = groups[groups.length - 1];
    const isSameAsLast =
      mergeConsecutiveDuplicates &&
      last &&
      last.photoIndices.length < 3 &&
      last.category.trim().toLowerCase() === entry.category.trim().toLowerCase() &&
      last.area.trim().toLowerCase() === entry.area.trim().toLowerCase() &&
      last.details.trim().toLowerCase() === entry.details.trim().toLowerCase() &&
      last.owner === (entry.owner ?? '') &&
      last.dueDate === (entry.dueDate ?? '');

    if (isSameAsLast) {
      if (photoSlot !== null && photoSlot !== undefined) {
        last.photoIndices.push(photoSlot);
      }
      if (entryPriority) last.isPreAuditPriority = true;
      last.entryIndices = [...(last.entryIndices ?? []), entry.index];
    } else {
      groups.push({
        category: entry.category,
        area: entry.area,
        details: entry.details,
        photoIndices: photoSlot !== null && photoSlot !== undefined ? [photoSlot] : [],
        owner: entry.owner ?? '',
        dueDate: entry.dueDate ?? '',
        sourceNote: entry.rawLine,
        areaCarriedOver: entry.areaCarriedOver,
        ...(entryPriority ? { isPreAuditPriority: true } : {}),
        ...(entry.isQuestion ? { isQuestion: true } : {}),
        entryIndices: [entry.index],
      });
    }
  }

  return groups;
}

export async function materializeFindingsFromEntries(
  entries: ParsedNotepadEntry[],
  photos: (StagingPhoto | null)[],
  mergeConsecutiveDuplicates: boolean,
  checklistConsumesPhoto: boolean = false,
  blankLinesConsumePhoto: boolean = true,
  includeChecklistInFindings: boolean = false,
): Promise<FindingRow[]> {
  const groups = buildGroupedFindingPreviews(
    entries,
    mergeConsecutiveDuplicates,
    checklistConsumesPhoto,
    blankLinesConsumePhoto,
    includeChecklistInFindings,
  );
  const rows: FindingRow[] = [];

  for (const grp of groups) {
    const croppedImages = [];
    for (const photoIdx of grp.photoIndices) {
      const sourcePhoto = photos[photoIdx];
      if (sourcePhoto) {
        try {
          croppedImages.push(await stagingPhotoToCroppedImage(sourcePhoto));
        } catch (err) {
          logTechnical('Ghép ảnh vào dòng', err, sourcePhoto.name);
        }
      }
    }

    rows.push({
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
    });
  }

  return rows;
}

export function materializeChecklistItemsFromEntries(
  entries: ParsedNotepadEntry[],
  linkedRowsByEntryIndex?: Map<number, FindingRow>,
): ChecklistItem[] {
  return entries
    .filter((entry) => !entry.skip && entry.targetType === 'checklist')
    .map((entry) => {
      const linkedRow = linkedRowsByEntryIndex?.get(entry.index);
      const photoCount = linkedRow?.images.length ?? 0;
      return {
        id: createId('chk'),
        category: entry.category,
        // Checklist lines stand alone, so an area is only used when it was written
        area: entry.areaCarriedOver ? '' : entry.area,
        details: entry.details,
        owner: entry.owner ?? '',
        dueDate: entry.dueDate ?? '',
        imageNote: photoCount > 0 ? `Đã đính kèm ${photoCount} ảnh ở bảng lỗi` : '',
        notes: '',
        included: true,
        isPreAuditPriority: true,
        ...(linkedRow ? { linkedRowId: linkedRow.id } : {}),
      };
    });
}
