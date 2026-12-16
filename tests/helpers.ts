import { FindingRow, InspectionReportDraft, ReportLayoutMode } from '../src/types/report';

/** 1×1 JPEG */
export const JPEG =
  'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=';

export const photo = (id: string, dataUrl = JPEG) => ({ id, dataUrl, width: 800, height: 600 });

export const row = (over: Partial<FindingRow> = {}): FindingRow => ({
  id: 'r1',
  category: 'An toàn',
  area: 'Kho vải',
  details: 'Dây điện hở, cần bọc lại an toàn',
  owner: '',
  dueDate: '',
  images: [],
  notes: '',
  ...over,
});

export const draftOf = (rows: FindingRow[], layout: ReportLayoutMode = 'ops'): InspectionReportDraft => ({
  version: 1,
  inspectionDateIso: '2026-12-16',
  factoryId: 'TI',
  sections: [{ id: 's1', title: 'LỖI MỚI', rows }],
  checklist: [],
  stagingPhotos: [],
  reportLayoutMode: layout,
  updatedAt: 1,
});
