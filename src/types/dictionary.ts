export interface CategoryInferenceRule {
  id: string;
  category: string;
  keywords: string[];
  excludeKeywords?: string[];
}

export interface AreaAliasRule {
  id: string;
  aliases: string[];
  normalizedArea: string;
}

export interface PhraseRewriteRule {
  id: string;
  name: string;
  patterns: string[];
  rewriteDetails: string;
  defaultCategory?: string;
  defaultArea?: string;
  enabled: boolean;
}

export interface ComplianceDictionary {
  version: 1;
  categories: string[];
  areas: string[];
  categoryRules: CategoryInferenceRule[];
  areaAliases: AreaAliasRule[];
  phraseRules: PhraseRewriteRule[];
  detailTemplates: string[];
}
