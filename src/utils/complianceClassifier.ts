import { stripVietnameseDiacritics } from '../data/factoryZones';
import {
  ComplianceClassificationResult,
  ComplianceFactoryProfile,
  ComplianceTaskItem,
  ComplianceTaskType,
} from '../types/compliance';
import { FindingRow, InspectionReportDraft } from '../types/report';
import { getFactoryOption } from '../data/presets';

/**
 * Operational / mechanical exclusions — strictly NOT assigned to the Compliance team.
 * Matches user's explicit rule:
 *   "maintenance schedule and machine check notes - also except for
 *    'nhân viên vận hành máy:', 'lịch kiểm tra định kỳ', 'phiếu kiểm tra', 'KT bPCC'"
 */
export const DEFAULT_EXCLUDE_PATTERNS: Array<{ label: string; normalized: string }> = [
  { label: 'nhân viên vận hành máy:', normalized: 'nhan vien van hanh may' },
  { label: 'người vận hành máy', normalized: 'nguoi van hanh may' },
  { label: 'lịch kiểm tra định kỳ', normalized: 'lich kiem tra dinh ky' },
  { label: 'phiếu kiểm tra', normalized: 'phieu kiem tra' },
  { label: 'KT bPCC', normalized: 'kt bpcc' },
  { label: 'KT PCCC', normalized: 'kt pccc' },
  { label: 'kiểm tra bình PCCC', normalized: 'kiem tra binh pccc' },
  { label: 'bình PCCC kiểm tra định kỳ', normalized: 'binh pccc kiem tra dinh ky' },
  { label: 'lịch bảo trì', normalized: 'lich bao tri' },
  { label: 'lịch bảo dưỡng', normalized: 'lich bao duong' },
  { label: 'maintenance schedule', normalized: 'maintenance schedule' },
  { label: 'machine check', normalized: 'machine check' },
  { label: 'kiểm tra máy định kỳ', normalized: 'kiem tra may dinh ky' },
];

/** Strong legal/compliance document keywords (normalized, diacritic-insensitive). */
const DOCUMENT_KEYWORDS: Array<{ label: string; pattern: RegExp }> = [
  { label: 'MSDS / SMSD', pattern: /\b(msds|smsd|sds)\b/i },
  { label: 'Phiếu an toàn hóa chất', pattern: /phieu an toan hoa chat/i },
  { label: 'COC / Code of Conduct', pattern: /\b(coc|code of conduct)\b/i },
  { label: 'Quy tắc ứng xử', pattern: /quy tac ung xu/i },
  { label: 'WRAP / 12 nguyên tắc', pattern: /\b(wrap|12 rules|12 nguyen tac|12 dieu)\b/i },
  { label: 'Disney / ILS', pattern: /\b(disney|ils)\b/i },
  { label: 'Careismatic', pattern: /careismatic/i },
  { label: 'C-TPAT', pattern: /\b(c-tpat|ctpat)\b/i },
  { label: 'LABS', pattern: /\blabs(-chat)?\b/i },
  { label: 'Policy / Chính sách', pattern: /\b(policy|policies|chinh sach)\b/i },
  { label: 'Manual / Sổ tay', pattern: /\b(manual|manuals|so tay)\b/i },
  { label: 'Nội quy', pattern: /noi quy/i },
  { label: 'Thỏa ước LĐTT', pattern: /(thoa uoc|tuldtt|\bcba\b)/i },
  { label: 'Thang/Bảng lương', pattern: /(thang luong|bang luong|dinh muc lao dong|luong toi thieu)/i },
  { label: 'Quy trình khiếu nại', pattern: /(quy trinh khieu nai|grievance|thung thu gop y|gop y)/i },
  { label: 'Bảng thông tin / Bảng tin', pattern: /(bang thong tin|bang tin|info board|bulletin board)/i },
  { label: 'Sơ đồ thoát nạn', pattern: /(so do thoat nan|so do thoat hiem|evacuation map)/i },
  { label: 'Sơ đồ công đoạn', pattern: /so do cong doan/i },
  { label: 'Tiêu lệnh chữa cháy', pattern: /tieu lenh chua chay/i },
  { label: 'Giấy chứng nhận / Certificate', pattern: /(giay chung nhan|chung nhan|chung chi|\bcert(ificate)?\b)/i },
  { label: 'Giấy phép / Hồ sơ pháp lý', pattern: /(giay phep|ho so phap ly|van ban phap luat|phap ly|compliance|tuan thu)/i },
  { label: 'Tài liệu / Quy chế', pattern: /(tai lieu|quy che|quy trinh|ban dich|huong dan)/i },
  { label: 'BHXH / Công đoàn', pattern: /(\bbhxh\b|\bbhyt\b|\bbhtn\b|kinh phi cong doan)/i },
];

/** Action keywords indicating printing, updating, translating, or procurement of documents. */
const ACTION_KEYWORDS: Array<{ label: string; type: ComplianceTaskType; pattern: RegExp }> = [
  { label: 'Dịch tiếng Việt', type: 'translate', pattern: /(dich\s*(tv|tieng viet|sang tieng viet)?|ban dich|translate|translation|chua co ban tieng viet|chi co tieng anh)/i },
  { label: 'Mua sắm / Đặt làm', type: 'procure', pattern: /(mua sam|mua them|dat mua|dat lam|procure|procurement|trang bi moi)/i },
  { label: 'Cập nhật / Hết hạn', type: 'update', pattern: /(cap nhat|update|updated|het han|expired|ban moi|phien ban moi|sua doi|gia han|doi sang)/i },
  { label: 'In ấn / Niêm yết', type: 'print', pattern: /(in lai|in an|can in|chua in|in bo sung|ep plastic|ep mica|niem yet|treo lai|dan lai|chua treo|chua dan|thieu bang|mat bang|rach|phai mau|mo chu)/i },
  { label: 'Thiếu / Bổ sung hồ sơ', type: 'verify', pattern: /(thieu ho so|thieu chung tu|thieu giay to|bo sung ho so|bo sung tai lieu|bo sung ban|thieu tai lieu|thieu policy|thieu coc|thieu msds|thieu smsd|thieu sds)/i },
];

/** Generic document-adjacent nouns (paired with an action verb to avoid false positives). */
const SECONDARY_DOC_NOUN = /(hoa chat|huong dan|bang|so do|bieu mau|poster|ap phich|nhan dan|tem nhan|giay to|ho so|thong bao|luat|quy dinh|chinh sach|manual|policy)/i;

function normalizeText(input: string): string {
  return stripVietnameseDiacritics(input || '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function defaultActionSuggestion(type: ComplianceTaskType): string {
  switch (type) {
    case 'translate':
      return 'Dịch tài liệu sang tiếng Việt, rà soát và in bổ sung.';
    case 'procure':
      return 'Lập yêu cầu mua sắm / đặt in ấn theo chuẩn.';
    case 'update':
      return 'Cập nhật phiên bản mới nhất, xin phê duyệt và thay thế bản cũ.';
    case 'print':
      return 'In rõ nét (ép plastic/mica nếu cần) và niêm yết đúng vị trí.';
    case 'verify':
    default:
      return 'Rà soát hồ sơ pháp lý liên quan và bổ sung theo yêu cầu.';
  }
}

function detectTaskType(norm: string): ComplianceTaskType {
  for (const act of ACTION_KEYWORDS) {
    if (act.pattern.test(norm)) return act.type;
  }
  return 'verify';
}

export function classifyFindingForCompliance(
  input: {
    category?: string;
    area?: string;
    details?: string;
    notes?: string;
  },
  profile?: Pick<ComplianceFactoryProfile, 'customExcludeKeywords' | 'customIncludeKeywords'>,
): ComplianceClassificationResult {
  const rawCombined = [input.category, input.area, input.details, input.notes]
    .filter(Boolean)
    .join(' · ');
  const norm = normalizeText(rawCombined);

  if (!norm) {
    return { matched: false, excluded: false, matchedKeywords: [] };
  }

  // 1. Check strict exclusions FIRST (ops / mechanical team tasks)
  for (const ex of DEFAULT_EXCLUDE_PATTERNS) {
    if (norm.includes(ex.normalized)) {
      return {
        matched: false,
        excluded: true,
        excludeReason: `Ngoại lệ (đội Cơ điện/Vận hành): "${ex.label}"`,
        matchedKeywords: [],
      };
    }
  }

  if (profile?.customExcludeKeywords?.length) {
    for (const kw of profile.customExcludeKeywords) {
      const clean = normalizeText(kw);
      if (clean && norm.includes(clean)) {
        return {
          matched: false,
          excluded: true,
          excludeReason: `Ngoại lệ tùy chỉnh: "${kw}"`,
          matchedKeywords: [],
        };
      }
    }
  }

  // 2. Check custom include keywords for this specific DT
  const matchedKeywords: string[] = [];
  if (profile?.customIncludeKeywords?.length) {
    for (const kw of profile.customIncludeKeywords) {
      const clean = normalizeText(kw);
      if (clean && norm.includes(clean)) {
        matchedKeywords.push(kw.trim());
      }
    }
  }

  // 3. Match strong legal/compliance document keywords
  for (const docKw of DOCUMENT_KEYWORDS) {
    if (docKw.pattern.test(norm)) {
      matchedKeywords.push(docKw.label);
    }
  }

  // 4. Match action keywords (only auto-trigger if paired with a document keyword/noun OR strong standalone action)
  const matchedActions: Array<{ label: string; type: ComplianceTaskType }> = [];
  for (const act of ACTION_KEYWORDS) {
    if (act.pattern.test(norm)) {
      matchedActions.push({ label: act.label, type: act.type });
    }
  }

  const hasStrongAction = matchedActions.some(
    (a) => a.type === 'translate' || a.type === 'verify',
  );
  const hasDocNoun = SECONDARY_DOC_NOUN.test(norm);

  if (matchedKeywords.length > 0 || (matchedActions.length > 0 && (hasDocNoun || hasStrongAction))) {
    // Also attach matched action labels for transparency
    for (const a of matchedActions) {
      if (!matchedKeywords.includes(a.label)) {
        matchedKeywords.push(a.label);
      }
    }
    const taskType = matchedActions[0]?.type ?? detectTaskType(norm);
    return {
      matched: true,
      excluded: false,
      taskType,
      matchedKeywords: Array.from(new Set(matchedKeywords)),
      suggestedAction: defaultActionSuggestion(taskType),
    };
  }

  return { matched: false, excluded: false, matchedKeywords: [] };
}

export function extractComplianceTasksFromDrafts(
  drafts: Array<{ factoryId: string; draft: InspectionReportDraft }>,
  profile: ComplianceFactoryProfile,
): ComplianceTaskItem[] {
  const excludedSet = new Set(profile.excludedRowIds);
  const results: ComplianceTaskItem[] = [];

  for (const { factoryId, draft } of drafts) {
    const factoryLabel = getFactoryOption(factoryId).label;
    for (const section of draft.sections) {
      for (const row of section.rows) {
        if (!row.details.trim() && !row.notes.trim()) continue;
        if (excludedSet.has(row.id)) continue;

        const cls = classifyFindingForCompliance(row, profile);
        if (!cls.matched) continue;

        const override = profile.autoTaskOverrides[row.id];
        const taskType = override?.taskType ?? cls.taskType ?? 'verify';
        results.push({
          id: `auto_${factoryId}_${row.id}`,
          groupId: profile.groupId,
          factoryId,
          factoryLabel,
          sourceRowId: row.id,
          origin: 'auto',
          taskType,
          category: row.category || 'Tuân thủ / Hồ sơ',
          area: row.area || '(Chưa ghi khu vực)',
          details: row.details.trim(),
          actionRequired:
            override?.actionRequired ?? cls.suggestedAction ?? defaultActionSuggestion(taskType),
          dueDate: override?.dueDate ?? row.dueDate ?? '',
          owner: override?.owner ?? 'BP Tuân thủ (Compliance)',
          done: Boolean(override?.done),
          matchedKeywords: cls.matchedKeywords,
          notes: override?.notes ?? row.notes ?? '',
          createdAt: draft.updatedAt || Date.now(),
          updatedAt: draft.updatedAt || Date.now(),
        });
      }
    }
  }

  return results;
}

export function countComplianceMatchesInDraft(
  draft: InspectionReportDraft,
  profile: ComplianceFactoryProfile,
): number {
  const excludedSet = new Set(profile.excludedRowIds);
  let count = 0;
  for (const section of draft.sections) {
    for (const row of section.rows) {
      if (!row.details.trim() && !row.notes.trim()) continue;
      if (excludedSet.has(row.id)) continue;
      if (classifyFindingForCompliance(row, profile).matched) {
        count += 1;
      }
    }
  }
  return count;
}

export function summarizeFindingComplianceHint(
  row: Pick<FindingRow, 'category' | 'area' | 'details' | 'notes'>,
  profile?: Pick<ComplianceFactoryProfile, 'customExcludeKeywords' | 'customIncludeKeywords'>,
): ComplianceClassificationResult {
  return classifyFindingForCompliance(row, profile);
}
