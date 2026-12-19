/** Set only when a photo looks hard to read; absent means nothing was noticed. */
export type PhotoConcern = 'dark' | 'bright' | 'blurry' | 'small';

export type PhotoContributor = 'self' | 'colleague';

export interface CroppedImage {
  id: string;
  dataUrl: string;
  width: number;
  height: number;
  sourceId?: string;
  driveFileId?: string;
  driveUploadedAt?: number;
  concern?: PhotoConcern;
  contributor?: PhotoContributor;
  dHash?: string;
}

export interface StagingPhoto {
  id: string;
  name: string;
  dataUrl: string;
  width: number;
  height: number;
  addedAt: number;
  lastModified?: number;
  driveFileId?: string;
  driveUploadedAt?: number;
  concern?: PhotoConcern;
  contributor?: PhotoContributor;
  dHash?: string;
}

export interface FindingRow {
  id: string;
  category: string; // Col A: Phân loại
  area: string; // Col B: Khu vực
  details: string; // Col C: Chi tiết
  owner: string; // Col D: Người thực hiện
  dueDate: string; // Col E: Ngày hoàn thành
  images: CroppedImage[]; // Col F: Hình ảnh (0..3)
  notes: string; // Col G: Ghi chú
  sourceNote?: string; // What was typed before the wording was tidied up
  areaFromAbove?: string; // Area carried over from the previous note, until someone changes it
  isPreAuditPriority?: boolean; // Marked with @: appears in both FindingRows and Checklist [TRƯỚC NGÀY AUDIT]
  isQuestion?: boolean; // Marked with ?: question/reminder to double-check, consumes no photo slot
  contributor?: PhotoContributor;
}

export interface ReportSection {
  id: string;
  title: string; // e.g. 'LỖI MỚI'
  rows: FindingRow[];
}

export interface ChecklistItem {
  id: string;
  category: string; // Col A: Phân loại
  area: string; // Col B: Khu vực
  details: string; // Col C: Chi tiết
  owner: string; // Col D: Người thực hiện
  dueDate: string; // Col E: Ngày hoàn thành
  imageNote: string; // Col F: Hình ảnh / Cách xử lý
  notes: string; // Col G: Ghi chú
  included?: boolean; // Auditor toggle: include in exported Excel / Email
  isPreAuditPriority?: boolean; // Pin to top of Sheet 3 with [TRƯỚC NGÀY AUDIT] badge
  linkedRowId?: string; // Optional FindingRow id kept in sync with this pre-audit checklist item
}

export interface TourPendingComposer {
  sectionId: string;
  category: string;
  area: string;
  details: string;
  notes: string;
  autoRewrite: boolean;
  images: CroppedImage[];
  updatedAt: number;
}

export type ReportLayoutMode = 'ops' | 'classic' | 'dt2_field' | 'dt2_modern';
export type Dt2PhotoOrientation = 'portrait' | 'landscape';
export type Dt2Sheet2OrderMode = 'auto_area' | 'sequential';

export interface InspectionReportDraft {
  version: 1;
  inspectionDateIso: string; // YYYY-MM-DD
  factoryId?: string; // e.g. 'TI' | 'KL_A' | 'KL_B' | 'EB'
  sections: ReportSection[];
  checklist: ChecklistItem[];
  stagingPhotos: StagingPhoto[];
  tourComposer?: TourPendingComposer;
  smartRowSizing?: boolean;
  reportLayoutMode?: ReportLayoutMode;
  groupByAreaInExport?: boolean;
  dt2PhotoOrientation?: Dt2PhotoOrientation;
  dt2Sheet2OrderMode?: Dt2Sheet2OrderMode;
  dt2InkSaverImages?: boolean;
  /** Notes typed in step 1 that have not been turned into rows yet */
  quickNotes?: string;
  /** Notes received from colleague (e.g. Zalo) in step 1 */
  colleagueNotes?: string;
  /** Review questions the user already answered "Đúng rồi" to */
  reviewedFlags?: string[];
  /** Adds the "Tổng hợp" and "Danh sách để lọc" pages (on unless set to false) */
  includeSummarySheets?: boolean;
  updatedAt: number;
}

export type ActiveViewTab =
  | 'quick'
  | 'editor'
  | 'tour'
  | 'preview'
  | 'checklist'
  | 'library'
  | 'compliance';

export type DriveSyncStatus =
  | 'disconnected'
  | 'syncing'
  | 'synced'
  | 'offline_queued'
  | 'token_expired';

export interface DriveUserInfo {
  displayName?: string;
  emailAddress?: string;
  photoLink?: string;
}

export interface DriveTourFolderMeta {
  tourKey: string;
  folderName: string;
  tourFolderId: string;
  reportJsonFileId?: string;
  lastSyncedAt?: number;
}

export interface PersistedDriveSyncState {
  isConnected: boolean;
  user?: DriveUserInfo;
  rootFolderId?: string;
  tourFolders: Record<string, DriveTourFolderMeta>;
  customFolderNames?: Record<string, string>;
  pendingDeletedFileIds: string[];
  reportDirtyByTourKey: Record<string, boolean>;
  lastSyncedAt?: number;
}
