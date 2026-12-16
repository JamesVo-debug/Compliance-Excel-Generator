export interface CroppedImage {
  id: string;
  dataUrl: string;
  width: number;
  height: number;
  sourceId?: string;
  driveFileId?: string;
  driveUploadedAt?: number;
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
  updatedAt: number;
}

export type ActiveViewTab = 'editor' | 'tour' | 'preview' | 'checklist' | 'library';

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
