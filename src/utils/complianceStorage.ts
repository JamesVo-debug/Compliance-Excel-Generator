import { createDefaultComplianceState } from '../data/complianceProfiles';
import {
  ComplianceFactoryProfile,
  ComplianceGroupId,
  CompliancePostingItem,
  ComplianceStateMap,
} from '../types/compliance';

const COMPLIANCE_STORAGE_KEY_V3 = 'factory_compliance_team_profiles_v3';
const COMPLIANCE_STORAGE_KEY_V2 = 'factory_compliance_team_profiles_v2';
const COMPLIANCE_STORAGE_KEY_V1 = 'factory_compliance_team_profiles_v1';

function sanitizePostings(raw: unknown): CompliancePostingItem[] | null {
  if (!Array.isArray(raw)) return null;
  const cleaned: CompliancePostingItem[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Partial<CompliancePostingItem>;
    const policyName = typeof obj.policyName === 'string' ? obj.policyName.trim() : '';
    const location = typeof obj.location === 'string' ? obj.location.trim() : '';
    if (!policyName || !location) continue;
    cleaned.push({
      id: typeof obj.id === 'string' && obj.id ? obj.id : `post_${cleaned.length + 1}`,
      policyName,
      location,
      note: typeof obj.note === 'string' && obj.note.trim() ? obj.note.trim() : undefined,
      needsCheck: Boolean(obj.needsCheck),
      origin: obj.origin === 'manual' || obj.origin === 'auto' ? obj.origin : 'baseline',
      sourceRowId: typeof obj.sourceRowId === 'string' ? obj.sourceRowId : undefined,
    });
  }
  return cleaned;
}

function mergeProfileWithDefault(
  saved: Partial<ComplianceFactoryProfile> | undefined,
  fallback: ComplianceFactoryProfile,
  options?: { resetPostingsAndNoise?: boolean },
): ComplianceFactoryProfile {
  if (!saved) return fallback;
  const reset = Boolean(options?.resetPostingsAndNoise);
  const savedPostings = reset ? null : sanitizePostings(saved.postings);
  const savedManual = Array.isArray(saved.manualTasks) ? saved.manualTasks : [];
  const filteredManual =
    reset && fallback.groupId === 'DT2'
      ? savedManual.filter((t) => t.origin !== 'board_audit')
      : savedManual;

  return {
    ...fallback,
    ...saved,
    groupId: fallback.groupId,
    factoryIds: fallback.factoryIds,
    rulesNote: reset ? fallback.rulesNote : saved.rulesNote ?? fallback.rulesNote,
    postings: savedPostings && savedPostings.length > 0 ? savedPostings : fallback.postings,
    boards: Array.isArray(saved.boards) && saved.boards.length > 0 ? saved.boards : fallback.boards,
    customIncludeKeywords: Array.isArray(saved.customIncludeKeywords)
      ? saved.customIncludeKeywords
      : [],
    customExcludeKeywords: Array.isArray(saved.customExcludeKeywords)
      ? saved.customExcludeKeywords
      : [],
    boardMatrix:
      reset && fallback.groupId === 'DT2'
        ? fallback.boardMatrix
        : saved.boardMatrix && typeof saved.boardMatrix === 'object'
          ? { ...fallback.boardMatrix, ...saved.boardMatrix }
          : fallback.boardMatrix,
    manualTasks: filteredManual,
    excludedRowIds: Array.isArray(saved.excludedRowIds) ? saved.excludedRowIds : [],
    autoTaskOverrides:
      saved.autoTaskOverrides && typeof saved.autoTaskOverrides === 'object'
        ? saved.autoTaskOverrides
        : {},
    exportTheme:
      saved.exportTheme === 'classic' ||
      saved.exportTheme === 'pastel' ||
      saved.exportTheme === 'matcha'
        ? saved.exportTheme
        : fallback.exportTheme,
    updatedAt: typeof saved.updatedAt === 'number' ? saved.updatedAt : fallback.updatedAt,
  };
}

export function loadComplianceState(): ComplianceStateMap {
  const defaults = createDefaultComplianceState();
  const groups: ComplianceGroupId[] = ['DT1', 'DT2', 'DT3'];

  try {
    const rawV3 = localStorage.getItem(COMPLIANCE_STORAGE_KEY_V3);
    if (rawV3) {
      const parsed = JSON.parse(rawV3) as Partial<ComplianceStateMap>;
      const result = { ...defaults };
      for (const g of groups) {
        result[g] = mergeProfileWithDefault(parsed?.[g], defaults[g]);
      }
      return result;
    }

    // Migrate from v2/v1: keep custom keywords, excludedRowIds, autoTaskOverrides, and exportTheme
    // while seeding the simplified senior-approved postings list.
    const rawLegacy =
      localStorage.getItem(COMPLIANCE_STORAGE_KEY_V2) ??
      localStorage.getItem(COMPLIANCE_STORAGE_KEY_V1);
    if (rawLegacy) {
      const parsed = JSON.parse(rawLegacy) as Partial<ComplianceStateMap>;
      const result = { ...defaults };
      for (const g of groups) {
        result[g] = mergeProfileWithDefault(parsed?.[g], defaults[g], {
          resetPostingsAndNoise: true,
        });
      }
      localStorage.setItem(COMPLIANCE_STORAGE_KEY_V3, JSON.stringify(result));
      return result;
    }

    return defaults;
  } catch {
    return defaults;
  }
}

export function saveComplianceState(state: ComplianceStateMap): void {
  try {
    localStorage.setItem(COMPLIANCE_STORAGE_KEY_V3, JSON.stringify(state));
  } catch {
    // ignore storage errors
  }
}
