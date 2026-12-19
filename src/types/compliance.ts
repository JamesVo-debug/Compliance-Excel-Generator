export type ComplianceGroupId = 'DT1' | 'DT2' | 'DT3';

export type ComplianceSourceType =
  | 'vn_law'
  | 'careismatic'
  | 'disney'
  | 'wrap'
  | 'ctpat'
  | 'labs'
  | 'internal';

export type ComplianceBoardDocStatus =
  | 'ok'
  | 'missing'
  | 'needs_update'
  | 'needs_translation'
  | 'not_applicable';

export type ComplianceBoardKind = 'info_board' | 'feedback_box';

export type ComplianceLanguageReq = 'vi' | 'vi_en' | 'en_and_vi_mandatory';

export type ComplianceTaskType = 'print' | 'translate' | 'update' | 'procure' | 'verify';

export type ComplianceTaskOrigin = 'auto' | 'manual' | 'board_audit';

export type ComplianceExportTheme = 'classic' | 'pastel' | 'matcha';

export interface ComplianceBoardLocation {
  id: string;
  name: string;
  kind: ComplianceBoardKind;
  factoryId?: string; // e.g., 'KL_A' | 'KL_B' | 'shared'
  note?: string;
}

export interface RequiredBoardDoc {
  id: string;
  title: string;
  englishTitle?: string;
  sources: ComplianceSourceType[];
  legalBasis: string;
  languageRequirement: ComplianceLanguageReq;
  boardKind: ComplianceBoardKind;
  defaultRequired: boolean;
  renewalCycle: string;
  actionHint: string;
  /** Cross-check observation from DT2's attached info board photos */
  dt2PhotoObservation?: {
    status: 'seen_ok' | 'seen_issue' | 'not_seen';
    note: string;
  };
}

export interface ComplianceTaskItem {
  id: string;
  groupId: ComplianceGroupId;
  factoryId?: string;
  factoryLabel: string;
  sourceRowId?: string;
  sourceBoardId?: string;
  sourceDocId?: string;
  sourceBoardIds?: string[];
  /** Exact number of copies to print/prepare (e.g. 6 for 6 DT2 boards, 3 for 3 feedback boxes) */
  copiesCount?: number;
  origin: ComplianceTaskOrigin;
  taskType: ComplianceTaskType;
  category: string;
  area: string;
  details: string;
  actionRequired: string;
  dueDate: string;
  owner: string;
  done: boolean;
  matchedKeywords?: string[];
  notes: string;
  createdAt: number;
  updatedAt: number;
}

/**
 * Single (policy, location) posting entry — the single source of truth that drives both
 * Excel tabs: "So luong" (grouped by policyName) and "Phan loai theo khu vuc" (grouped by location).
 */
export interface CompliancePostingItem {
  id: string;
  policyName: string;
  location: string;
  note?: string;
  /** Yellow-highlighted rows ("Check lại xem có chưa rồi bổ sung") */
  needsCheck?: boolean;
  origin: 'baseline' | 'manual' | 'auto';
  sourceRowId?: string;
}

export interface ComplianceFactoryProfile {
  groupId: ComplianceGroupId;
  label: string;
  shortLabel: string;
  filePrefix: string;
  factoryIds: string[];
  isDetailedProfile: boolean;
  rulesNote: string;
  /** Simplified internal posting list (single source of truth for both Excel sheets) */
  postings: CompliancePostingItem[];
  boards: ComplianceBoardLocation[];
  customIncludeKeywords: string[];
  customExcludeKeywords: string[];
  /** boardId -> docId -> status */
  boardMatrix: Record<string, Record<string, ComplianceBoardDocStatus>>;
  manualTasks: ComplianceTaskItem[];
  /** Row IDs from operational reports that were manually removed from Compliance */
  excludedRowIds: string[];
  /** Auto-detected row IDs marked done or edited by user */
  autoTaskOverrides: Record<
    string,
    Partial<Pick<ComplianceTaskItem, 'done' | 'actionRequired' | 'dueDate' | 'owner' | 'taskType' | 'notes'>>
  >;
  /** Export & display mood theme for stress relief on internal reports */
  exportTheme?: ComplianceExportTheme;
  updatedAt: number;
}

export interface ComplianceClassificationResult {
  matched: boolean;
  excluded: boolean;
  excludeReason?: string;
  taskType?: ComplianceTaskType;
  matchedKeywords: string[];
  suggestedAction?: string;
}

export type ComplianceStateMap = Record<ComplianceGroupId, ComplianceFactoryProfile>;
