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

function mergeBuiltInDictionaryDefaults(dict: ComplianceDictionary): ComplianceDictionary {
  const mergeUniqueStrings = (existing: string[], defaults: string[]) => {
    const seen = new Set(existing.map((s) => s.trim().toLowerCase()));
    const merged = [...existing];
    for (const item of defaults) {
      if (!seen.has(item.trim().toLowerCase())) {
        merged.push(item);
        seen.add(item.trim().toLowerCase());
      }
    }
    return merged;
  };

  const categoryRules = [...dict.categoryRules];
  for (const defRule of DEFAULT_COMPLIANCE_DICTIONARY.categoryRules) {
    const existingIdx = categoryRules.findIndex((r) => r.id === defRule.id);
    if (existingIdx === -1) {
      categoryRules.push(JSON.parse(JSON.stringify(defRule)) as typeof defRule);
    } else {
      const existingRule = categoryRules[existingIdx];
      categoryRules[existingIdx] = {
        ...existingRule,
        keywords: mergeUniqueStrings(existingRule.keywords, defRule.keywords),
        excludeKeywords:
          defRule.excludeKeywords || existingRule.excludeKeywords
            ? mergeUniqueStrings(
                existingRule.excludeKeywords ?? [],
                defRule.excludeKeywords ?? [],
              )
            : undefined,
      };
    }
  }

  const areaAliases = [...dict.areaAliases];
  for (const defAlias of DEFAULT_COMPLIANCE_DICTIONARY.areaAliases) {
    const existingIdx = areaAliases.findIndex((a) => a.id === defAlias.id);
    if (existingIdx === -1) {
      areaAliases.push(JSON.parse(JSON.stringify(defAlias)) as typeof defAlias);
    } else {
      areaAliases[existingIdx] = {
        ...areaAliases[existingIdx],
        aliases: mergeUniqueStrings(areaAliases[existingIdx].aliases, defAlias.aliases),
      };
    }
  }

  const existingRuleIds = new Set(dict.phraseRules.map((r) => r.id));
  const phraseRules = dict.phraseRules.map((rule) => {
    if (
      rule.id === 'rule_bo_sung_lich_may_phat_dien' &&
      rule.rewriteDetails === 'Bổ sung lịch chạy thử và kiểm tra máy phát điện'
    ) {
      const defRule = DEFAULT_COMPLIANCE_DICTIONARY.phraseRules.find(
        (r) => r.id === 'rule_bo_sung_lich_may_phat_dien',
      );
      if (defRule) {
        return {
          ...rule,
          name: defRule.name,
          rewriteDetails: defRule.rewriteDetails,
          defaultCategory: defRule.defaultCategory,
        };
      }
    }
    return rule;
  });
  for (const defPhrase of DEFAULT_COMPLIANCE_DICTIONARY.phraseRules) {
    if (!existingRuleIds.has(defPhrase.id)) {
      phraseRules.push(JSON.parse(JSON.stringify(defPhrase)) as typeof defPhrase);
    }
  }

  return {
    ...dict,
    categories: mergeUniqueStrings(dict.categories, DEFAULT_COMPLIANCE_DICTIONARY.categories),
    areas: mergeUniqueStrings(dict.areas, DEFAULT_COMPLIANCE_DICTIONARY.areas),
    categoryRules,
    areaAliases,
    phraseRules,
    detailTemplates: mergeUniqueStrings(
      dict.detailTemplates,
      DEFAULT_COMPLIANCE_DICTIONARY.detailTemplates,
    ),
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
    return mergeBuiltInDictionaryDefaults(normalizeVocabulary(parsed));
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
