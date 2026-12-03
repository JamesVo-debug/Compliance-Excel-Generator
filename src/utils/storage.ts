import { FACTORY_OPTIONS } from '../data/presets';
import { InspectionReportDraft } from '../types/report';

const DB_NAME = 'factory_compliance_report_db';
const DB_VERSION = 1;
const STORE_NAME = 'drafts';
const ACTIVE_KEY = 'active_draft';

function factoryDraftKey(factoryId: string): string {
  return `factory_draft_${factoryId}`;
}

export interface FactoryDraftSummary {
  factoryId: string;
  label: string;
  inspectionDateIso: string;
  findingCount: number;
  photoCount: number;
  updatedAt: number;
}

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
  const facId = draft.factoryId || FACTORY_OPTIONS[0].id;
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    store.put(draft, ACTIVE_KEY);
    // Also persist a dedicated per-factory snapshot unless it's untouched sample data
    if (!draft.isSample) {
      store.put(draft, factoryDraftKey(facId));
    }
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error ?? new Error('Lỗi lưu bản nháp'));
    };
  });
}

export async function loadFactoryDraftFromIndexedDB(
  factoryId: string,
): Promise<InspectionReportDraft | null> {
  try {
    const db = await openDatabase();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(factoryDraftKey(factoryId));
      req.onsuccess = () => {
        const value = req.result as InspectionReportDraft | undefined;
        resolve(value ?? null);
      };
      req.onerror = () => reject(req.error ?? new Error('Lỗi đọc bản nháp nhà máy'));
      tx.oncomplete = () => db.close();
    });
  } catch {
    return null;
  }
}

export async function listFactoryDraftSummaries(): Promise<FactoryDraftSummary[]> {
  try {
    const db = await openDatabase();
    return await new Promise((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const summaries: FactoryDraftSummary[] = [];
      let pending = FACTORY_OPTIONS.length;

      for (const fac of FACTORY_OPTIONS) {
        const req = store.get(factoryDraftKey(fac.id));
        req.onsuccess = () => {
          const d = req.result as InspectionReportDraft | undefined;
          if (d && Array.isArray(d.sections)) {
            const findingCount = d.sections.reduce((acc, s) => acc + s.rows.length, 0);
            const photoCount = d.sections.reduce(
              (acc, s) => acc + s.rows.reduce((ra, r) => ra + r.images.length, 0),
              0,
            );
            summaries.push({
              factoryId: fac.id,
              label: fac.label,
              inspectionDateIso: d.inspectionDateIso,
              findingCount,
              photoCount,
              updatedAt: d.updatedAt || 0,
            });
          }
          pending -= 1;
          if (pending === 0) {
            summaries.sort((a, b) => b.updatedAt - a.updatedAt);
            resolve(summaries);
          }
        };
        req.onerror = () => {
          pending -= 1;
          if (pending === 0) {
            summaries.sort((a, b) => b.updatedAt - a.updatedAt);
            resolve(summaries);
          }
        };
      }
      tx.oncomplete = () => db.close();
    });
  } catch {
    return [];
  }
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
