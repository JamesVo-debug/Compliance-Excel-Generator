import { DEFAULT_COMPLIANCE_DICTIONARY } from '../data/dictionaryDefaults';
import { ComplianceDictionary } from '../types/dictionary';

const DICT_STORAGE_KEY = 'factory_compliance_dictionary_v1';

export function cloneDefaultDictionary(): ComplianceDictionary {
  return JSON.parse(JSON.stringify(DEFAULT_COMPLIANCE_DICTIONARY)) as ComplianceDictionary;
}

function normalizeVocabulary(dict: ComplianceDictionary): ComplianceDictionary {
  const replaceHC = (val: string) => (val === 'Hành chính' ? 'Hành Chánh' : val);

  const categories = Array.from(new Set(dict.categories.map(replaceHC)));
  const categoryRules = dict.categoryRules.map((rule) => ({
    ...rule,
    category: replaceHC(rule.category),
  }));
  const phraseRules = dict.phraseRules.map((rule) => ({
    ...rule,
    defaultCategory: rule.defaultCategory ? replaceHC(rule.defaultCategory) : undefined,
  }));

  return {
    ...dict,
    categories,
    categoryRules,
    phraseRules,
  };
}

export function loadDictionaryFromStorage(): ComplianceDictionary {
  try {
    const raw = localStorage.getItem(DICT_STORAGE_KEY);
    if (!raw) return cloneDefaultDictionary();
    const parsed = JSON.parse(raw) as Partial<ComplianceDictionary>;
    if (!validateDictionary(parsed)) {
      return cloneDefaultDictionary();
    }
    return normalizeVocabulary(parsed);
  } catch {
    return cloneDefaultDictionary();
  }
}

export function saveDictionaryToStorage(dict: ComplianceDictionary): void {
  try {
    localStorage.setItem(DICT_STORAGE_KEY, JSON.stringify(dict));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

export function validateDictionary(raw: unknown): raw is ComplianceDictionary {
  if (!raw || typeof raw !== 'object') return false;
  const d = raw as Partial<ComplianceDictionary>;
  return (
    Array.isArray(d.categories) &&
    Array.isArray(d.areas) &&
    Array.isArray(d.categoryRules) &&
    Array.isArray(d.areaAliases) &&
    Array.isArray(d.phraseRules) &&
    Array.isArray(d.detailTemplates)
  );
}
