import { InspectionReportDraft } from '../types/report';

const DB_NAME = 'factory_compliance_report_db';
const DB_VERSION = 1;
const STORE_NAME = 'drafts';
const ACTIVE_KEY = 'active_draft';

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Không thể mở IndexedDB'));
  });
}

export async function loadDraftFromIndexedDB(): Promise<InspectionReportDraft | null> {
  try {
    const db = await openDatabase();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(ACTIVE_KEY);
      req.onsuccess = () => {
        const value = req.result as InspectionReportDraft | undefined;
        resolve(value ?? null);
      };
      req.onerror = () => reject(req.error ?? new Error('Lỗi đọc bản nháp'));
      tx.oncomplete = () => db.close();
    });
  } catch {
    return null;
  }
}

export async function saveDraftToIndexedDB(draft: InspectionReportDraft): Promise<void> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    const req = store.put(draft, ACTIVE_KEY);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error ?? new Error('Lỗi lưu bản nháp'));
    tx.oncomplete = () => db.close();
  });
}

export async function clearDraftFromIndexedDB(): Promise<void> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    const req = store.delete(ACTIVE_KEY);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error ?? new Error('Lỗi xóa bản nháp'));
    tx.oncomplete = () => db.close();
  });
}

export function validateImportedDraft(raw: unknown): raw is InspectionReportDraft {
  if (!raw || typeof raw !== 'object') return false;
  const candidate = raw as Partial<InspectionReportDraft>;
  if (typeof candidate.inspectionDateIso !== 'string') return false;
  if (!Array.isArray(candidate.sections)) return false;
  if (!Array.isArray(candidate.checklist)) return false;
  return true;
}
