import { createId, getFactoryOption } from '../data/presets';
import { InspectionReportDraft, ReportSection } from '../types/report';
import { formatIsoToDdMmYyyy, formatIsoToSheetTabName } from './dateHelpers';
import {
  buildInspectionWorkbook,
  getInspectionExcelFilename,
  triggerExcelDownload,
} from './excelExport';
import {
  ParsedExcelFinding,
  ParsedExcelWorkbookResult,
  parseFindingsFromExcelBuffer,
} from './excelImport';

const LIBRARY_DB_NAME = 'factory_compliance_library_db';
const LIBRARY_DB_VERSION = 1;
const LIBRARY_STORE_NAME = 'excel_files';

export type ExcelLibrarySource = 'imported' | 'exported';

export interface SavedExcelLibraryItem {
  id: string;
  fileName: string;
  source: ExcelLibrarySource;
  sheetName: string;
  factoryId?: string;
  factoryLabel?: string;
  inspectionDateText?: string;
  inspectionDateIso?: string;
  findingCount: number;
  imageCount: number;
  fileSizeBytes: number;
  savedAt: number;
  fileBuffer: ArrayBuffer;
  findings: ParsedExcelFinding[];
}

function openLibraryDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(LIBRARY_DB_NAME, LIBRARY_DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(LIBRARY_STORE_NAME)) {
        db.createObjectStore(LIBRARY_STORE_NAME, { keyPath: 'id' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error ?? new Error('Không thể mở IndexedDB Thư viện Excel'));
  });
}

export async function listExcelLibraryItems(): Promise<SavedExcelLibraryItem[]> {
  try {
    const db = await openLibraryDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(LIBRARY_STORE_NAME, 'readonly');
      const store = tx.objectStore(LIBRARY_STORE_NAME);
      const req = store.getAll();
      req.onsuccess = () => {
        const items = (req.result as SavedExcelLibraryItem[] | undefined) ?? [];
        items.sort((a, b) => b.savedAt - a.savedAt);
        resolve(items);
      };
      req.onerror = () => reject(req.error ?? new Error('Lỗi đọc danh sách Thư viện Excel'));
      tx.oncomplete = () => db.close();
    });
  } catch {
    return [];
  }
}

export async function saveExcelBufferToLibrary(params: {
  fileName: string;
  buffer: ArrayBuffer;
  source: ExcelLibrarySource;
  parsed?: ParsedExcelWorkbookResult;
  overrideMeta?: {
    factoryId?: string;
    factoryLabel?: string;
    inspectionDateText?: string;
    inspectionDateIso?: string;
  };
}): Promise<SavedExcelLibraryItem> {
  const safeBuffer = params.buffer.slice(0);
  const parsed = params.parsed ?? (await parseFindingsFromExcelBuffer(safeBuffer));
  const existing = await listExcelLibraryItems();

  const duplicate = existing.find((item) => {
    if (params.source === 'exported') {
      return item.source === 'exported' && item.fileName === params.fileName;
    }
    return (
      item.source === 'imported' &&
      item.fileName === params.fileName &&
      item.fileSizeBytes === safeBuffer.byteLength
    );
  });

  const item: SavedExcelLibraryItem = {
    id: duplicate?.id ?? createId('lib'),
    fileName: params.fileName,
    source: params.source,
    sheetName: parsed.sheetName,
    factoryId: params.overrideMeta?.factoryId ?? parsed.factoryId,
    factoryLabel: params.overrideMeta?.factoryLabel ?? parsed.factoryLabel,
    inspectionDateText: params.overrideMeta?.inspectionDateText ?? parsed.inspectionDateText,
    inspectionDateIso: params.overrideMeta?.inspectionDateIso ?? parsed.inspectionDateIso,
    findingCount: parsed.findings.length,
    imageCount: parsed.totalImagesImported,
    fileSizeBytes: safeBuffer.byteLength,
    savedAt: Date.now(),
    fileBuffer: safeBuffer,
    findings: parsed.findings,
  };

  const db = await openLibraryDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(LIBRARY_STORE_NAME, 'readwrite');
    const store = tx.objectStore(LIBRARY_STORE_NAME);
    store.put(item);
    tx.oncomplete = () => {
      db.close();
      resolve(item);
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error ?? new Error('Không thể lưu file vào Thư viện Excel'));
    };
  });
}

export async function saveExcelFileToLibrary(
  file: File,
  parsed?: ParsedExcelWorkbookResult,
): Promise<SavedExcelLibraryItem> {
  const buffer = await file.arrayBuffer();
  return saveExcelBufferToLibrary({
    fileName: file.name,
    buffer,
    source: 'imported',
    parsed,
  });
}

export async function saveCurrentDraftToLibrary(
  draft: InspectionReportDraft,
  precomputed?: { filename: string; buffer: ArrayBuffer },
  source: ExcelLibrarySource = 'exported',
): Promise<SavedExcelLibraryItem> {
  const filename = precomputed?.filename ?? getInspectionExcelFilename(draft);
  const buffer = precomputed?.buffer ?? (await buildInspectionWorkbook(draft));
  const factoryOpt = getFactoryOption(draft.factoryId);
  const totalImages = draft.sections.reduce(
    (acc, sec) => acc + sec.rows.reduce((ra, r) => ra + r.images.length, 0),
    0,
  );
  const findings: ParsedExcelFinding[] = [];
  let rowIdx = 4;
  for (const sec of draft.sections) {
    rowIdx += 1;
    for (const r of sec.rows) {
      findings.push({
        id: createId('xls'),
        sectionTitle: sec.title.trim() || 'LỖI MỚI',
        excelRowNumber: rowIdx,
        row: r,
      });
      rowIdx += 1;
    }
  }

  return saveExcelBufferToLibrary({
    fileName: filename,
    buffer,
    source,
    parsed: {
      sheetName: formatIsoToSheetTabName(draft.inspectionDateIso),
      factoryId: factoryOpt.id,
      factoryLabel: factoryOpt.label,
      inspectionDateText: formatIsoToDdMmYyyy(draft.inspectionDateIso),
      inspectionDateIso: draft.inspectionDateIso,
      findings,
      totalImagesImported: totalImages,
    },
    overrideMeta: {
      factoryId: factoryOpt.id,
      factoryLabel: factoryOpt.label,
      inspectionDateText: formatIsoToDdMmYyyy(draft.inspectionDateIso),
      inspectionDateIso: draft.inspectionDateIso,
    },
  });
}

export async function deleteExcelLibraryItem(id: string): Promise<void> {
  const db = await openLibraryDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(LIBRARY_STORE_NAME, 'readwrite');
    const store = tx.objectStore(LIBRARY_STORE_NAME);
    store.delete(id);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error ?? new Error('Lỗi xóa file khỏi Thư viện'));
    };
  });
}

export function downloadLibraryExcelItem(item: SavedExcelLibraryItem): void {
  triggerExcelDownload(item.fileBuffer, item.fileName);
}

export function convertLibraryFindingsToSections(
  findings: ParsedExcelFinding[],
): ReportSection[] {
  if (findings.length === 0) {
    return [{ id: createId('sec'), title: 'LỖI MỚI', rows: [] }];
  }
  const sectionsByName = new Map<string, ReportSection>();
  for (const f of findings) {
    const title = f.sectionTitle.trim() || 'LỖI MỚI';
    let sec = sectionsByName.get(title);
    if (!sec) {
      sec = { id: createId('sec'), title, rows: [] };
      sectionsByName.set(title, sec);
    }
    sec.rows.push({
      ...f.row,
      id: createId('row'),
      images: f.row.images.map((im) => ({ ...im, id: createId('img') })),
    });
  }
  return Array.from(sectionsByName.values());
}
