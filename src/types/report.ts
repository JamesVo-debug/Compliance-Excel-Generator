export interface CroppedImage {
  id: string;
  dataUrl: string;
  width: number;
  height: number;
  sourceId?: string;
}

export interface StagingPhoto {
  id: string;
  name: string;
  dataUrl: string;
  width: number;
  height: number;
  addedAt: number;
  lastModified?: number;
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

export interface InspectionReportDraft {
  version: 1;
  inspectionDateIso: string; // YYYY-MM-DD
  factoryId?: string; // e.g. 'TI' | 'KL_A' | 'KL_B' | 'EB'
  sections: ReportSection[];
  checklist: ChecklistItem[];
  stagingPhotos: StagingPhoto[];
  tourComposer?: TourPendingComposer;
  smartRowSizing?: boolean;
  updatedAt: number;
}

export type ActiveViewTab = 'editor' | 'tour' | 'preview' | 'checklist' | 'library';
