import { FACTORY_OPTIONS } from '../data/presets';
import { InspectionReportDraft, PersistedDriveSyncState } from '../types/report';
import { formatIsoToDdMmYyyy } from './dateHelpers';

const DB_NAME = 'factory_compliance_report_db';
const DB_VERSION = 2;
const STORE_NAME = 'drafts';
const PHOTO_BLOBS_STORE = 'photo_blobs';
const DRIVE_SYNC_META_STORE = 'drive_sync_meta';
const DRIVE_SYNC_META_KEY = 'drive_sync_state';
const ACTIVE_KEY = 'active_draft';
const EMERGENCY_LS_KEY = 'factory_compliance_emergency_draft_v1';

interface StoredPhotoBlobRecord {
  id: string;
  blob: Blob;
  mimeType: string;
  width: number;
  height: number;
  updatedAt: number;
}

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

let cachedDbPromise: Promise<IDBDatabase> | null = null;

function openDatabase(): Promise<IDBDatabase> {
  if (cachedDbPromise) return cachedDbPromise;
  cachedDbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
      if (!db.objectStoreNames.contains(PHOTO_BLOBS_STORE)) {
        db.createObjectStore(PHOTO_BLOBS_STORE, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(DRIVE_SYNC_META_STORE)) {
        db.createObjectStore(DRIVE_SYNC_META_STORE);
      }
    };
    request.onsuccess = () => {
      const db = request.result;
      db.onclose = () => {
        cachedDbPromise = null;
      };
      db.onversionchange = () => {
        db.close();
        cachedDbPromise = null;
      };
      resolve(db);
    };
    request.onerror = () => {
      cachedDbPromise = null;
      reject(request.error ?? new Error('Không thể mở IndexedDB'));
    };
  });
  return cachedDbPromise;
}

const EMERGENCY_LS_SAFE_IMAGE_CHARS = 3_400_000;
const FACTORY_SNAPSHOT_THROTTLE_MS = 5000;
const lastFactorySnapshotWriteById = new Map<string, number>();

function estimateFindingAndTourImageChars(draft: InspectionReportDraft): number {
  let chars = 0;
  for (const s of draft.sections) {
    for (const r of s.rows) {
      for (const im of r.images) {
        chars += im.dataUrl.length;
      }
    }
  }
  if (draft.tourComposer) {
    for (const im of draft.tourComposer.images) {
      chars += im.dataUrl.length;
    }
  }
  return chars;
}

function estimateTotalImageChars(
  draft: InspectionReportDraft,
  findingAndTourChars: number,
): number {
  let stagingChars = 0;
  for (const st of draft.stagingPhotos) {
    stagingChars += st.dataUrl.length;
  }
  return findingAndTourChars + stagingChars;
}

/**
 * Synchronous localStorage mirror so iOS Safari / Low Power Mode screen locks
 * cannot drop the latest edits if the process freezes before async IndexedDB finishes.
 */
export function writeEmergencyDraftSync(draft: InspectionReportDraft): void {
  const findingAndTourChars = estimateFindingAndTourImageChars(draft);
  const totalChars = estimateTotalImageChars(draft, findingAndTourChars);

  if (totalChars <= EMERGENCY_LS_SAFE_IMAGE_CHARS) {
    try {
      // 1. Try saving full draft first when image footprint is within localStorage budget
      localStorage.setItem(EMERGENCY_LS_KEY, JSON.stringify(draft));
      return;
    } catch {
      // Likely QuotaExceededError (~5MB localStorage limit on iOS)
    }
  }

  if (findingAndTourChars <= EMERGENCY_LS_SAFE_IMAGE_CHARS) {
    try {
      // 2. Retry without redundant stagingPhotos (keep all section finding images)
      const compact: InspectionReportDraft = {
        ...draft,
        stagingPhotos: [],
      };
      localStorage.setItem(EMERGENCY_LS_KEY, JSON.stringify(compact));
      return;
    } catch {
      // Still over 5MB quota
    }
  }

  try {
    // 3. Last-resort text-only mirror so descriptions, areas, notes never vanish
    const textOnly: InspectionReportDraft = {
      ...draft,
      stagingPhotos: [],
      sections: draft.sections.map((s) => ({
        ...s,
        rows: s.rows.map((r) => ({ ...r, images: [] })),
      })),
      tourComposer: draft.tourComposer
        ? { ...draft.tourComposer, images: [] }
        : undefined,
    };
    localStorage.setItem(EMERGENCY_LS_KEY, JSON.stringify(textOnly));
  } catch {
    // Ignore storage lock in restricted contexts
  }
}

function readEmergencyDraftSync(): InspectionReportDraft | null {
  try {
    const raw = localStorage.getItem(EMERGENCY_LS_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as unknown;
    return validateImportedDraft(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function countDraftImages(d: InspectionReportDraft): number {
  return (
    d.sections.reduce(
      (acc, s) => acc + s.rows.reduce((ra, r) => ra + r.images.length, 0),
      0,
    ) + (d.tourComposer?.images.length ?? 0)
  );
}

export async function loadDraftFromIndexedDB(): Promise<InspectionReportDraft | null> {
  const emergency = readEmergencyDraftSync();
  let idbDraft: InspectionReportDraft | null = null;

  try {
    const db = await openDatabase();
    idbDraft = await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(ACTIVE_KEY);
      req.onsuccess = () => {
        const value = req.result as InspectionReportDraft | undefined;
        resolve(value ?? null);
      };
      req.onerror = () => reject(req.error ?? new Error('Không thể mở bản nháp'));
    });
  } catch {
    idbDraft = null;
  }

  if (!idbDraft) return emergency;
  if (!emergency) return idbDraft;

  // Prefer whichever snapshot has the newer updatedAt; if emergency was text-only fallback,
  // avoid throwing away IndexedDB images if findings count didn't change
  if ((emergency.updatedAt || 0) > (idbDraft.updatedAt || 0)) {
    const emergencyImgs = countDraftImages(emergency);
    const idbImgs = countDraftImages(idbDraft);
    if (emergencyImgs === 0 && idbImgs > 0) {
      const idbRowImageMap = new Map<string, typeof idbDraft.sections[0]['rows'][0]['images']>();
      for (const s of idbDraft.sections) {
        for (const r of s.rows) {
          if (r.images.length > 0) idbRowImageMap.set(r.id, r.images);
        }
      }
      return {
        ...emergency,
        stagingPhotos:
          emergency.stagingPhotos.length > 0
            ? emergency.stagingPhotos
            : idbDraft.stagingPhotos,
        sections: emergency.sections.map((s) => ({
          ...s,
          rows: s.rows.map((r) => ({
            ...r,
            images: r.images.length > 0 ? r.images : (idbRowImageMap.get(r.id) ?? []),
          })),
        })),
      };
    }
    return emergency;
  }

  return idbDraft;
}

export async function saveDraftToIndexedDB(
  draft: InspectionReportDraft,
  options?: { skipEmergencySync?: boolean; forceFactorySnapshot?: boolean },
): Promise<void> {
  if (!options?.skipEmergencySync) {
    writeEmergencyDraftSync(draft);
  }
  const db = await openDatabase();
  const facId = draft.factoryId || FACTORY_OPTIONS[0].id;
  const now = Date.now();
  const lastFactoryAt = lastFactorySnapshotWriteById.get(facId) ?? 0;
  const shouldWriteFactorySnapshot =
    Boolean(options?.forceFactorySnapshot) ||
    now - lastFactoryAt >= FACTORY_SNAPSHOT_THROTTLE_MS;

  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    store.put(draft, ACTIVE_KEY);
    if (shouldWriteFactorySnapshot) {
      // Also persist a dedicated per-factory snapshot (throttled during rapid typing)
      store.put(draft, factoryDraftKey(facId));
      lastFactorySnapshotWriteById.set(facId, now);
    }
    tx.oncomplete = () => {
      resolve();
    };
    tx.onerror = () => {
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
    });
  } catch {
    return [];
  }
}

export async function clearDraftFromIndexedDB(): Promise<void> {
  try {
    localStorage.removeItem(EMERGENCY_LS_KEY);
  } catch {
    // ignore
  }
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    const req = store.delete(ACTIVE_KEY);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error ?? new Error('Lỗi xóa bản nháp'));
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

/**
 * Serializes the active draft into a compact JSON string for Clipboard backup.
 * Deduplicates staging photos whose dataUrl is already stored inside finding rows
 * to cut clipboard payload size roughly in half without losing any report photos.
 */
export function buildClipboardBackupJson(
  draft: InspectionReportDraft,
  options?: { textOnly?: boolean },
): {
  json: string;
  sizeBytes: number;
  issueCount: number;
  imageCount: number;
} {
  const issueCount = draft.sections.reduce((acc, s) => acc + s.rows.length, 0);

  if (options?.textOnly) {
    const lite: InspectionReportDraft = {
      ...draft,
      stagingPhotos: [],
      sections: draft.sections.map((s) => ({
        ...s,
        rows: s.rows.map((r) => ({ ...r, images: [] })),
      })),
      tourComposer: draft.tourComposer
        ? { ...draft.tourComposer, images: [] }
        : undefined,
    };
    const json = JSON.stringify(lite);
    return {
      json,
      sizeBytes: new Blob([json]).size,
      issueCount,
      imageCount: 0,
    };
  }

  const usedSourceIds = new Set<string>();
  let imageCount = 0;
  for (const s of draft.sections) {
    for (const r of s.rows) {
      imageCount += r.images.length;
      for (const im of r.images) {
        if (im.sourceId) usedSourceIds.add(im.sourceId);
      }
    }
  }
  if (draft.tourComposer) {
    imageCount += draft.tourComposer.images.length;
    for (const im of draft.tourComposer.images) {
      if (im.sourceId) usedSourceIds.add(im.sourceId);
    }
  }

  // Keep only staging photos that aren't already duplicated inside rows/composer
  const unattachedStaging = draft.stagingPhotos.filter(
    (st) => !usedSourceIds.has(st.id),
  );

  const payload: InspectionReportDraft = {
    ...draft,
    stagingPhotos: unattachedStaging,
  };
  const json = JSON.stringify(payload);
  return {
    json,
    sizeBytes: new Blob([json]).size,
    issueCount,
    imageCount,
  };
}

export function parseClipboardBackupJson(rawText: string): {
  draft: InspectionReportDraft;
  issueCount: number;
  imageCount: number;
} | null {
  const trimmed = rawText.trim();
  if (!trimmed) return null;
  try {
    const parsed = JSON.parse(trimmed) as unknown;
    if (!validateImportedDraft(parsed)) return null;
    const cleaned = {
      ...parsed,
      stagingPhotos: Array.isArray(parsed.stagingPhotos) ? parsed.stagingPhotos : [],
      updatedAt: Date.now(),
    } as InspectionReportDraft & { isSample?: boolean };
    delete cleaned.isSample;

    const issueCount = cleaned.sections.reduce((acc, s) => acc + s.rows.length, 0);
    const imageCount = countDraftImages(cleaned);
    return { draft: cleaned, issueCount, imageCount };
  } catch {
    return null;
  }
}

export async function shareOrDownloadJsonDraft(
  draft: InspectionReportDraft,
): Promise<'shared' | 'downloaded'> {
  const json = JSON.stringify(draft, null, 2);
  const filename = `Factory_tour_${formatIsoToDdMmYyyy(draft.inspectionDateIso)}_backup.json`;
  const blob = new Blob([json], { type: 'application/json' });
  const file = new File([blob], filename, { type: 'application/json' });

  if (
    typeof navigator !== 'undefined' &&
    typeof navigator.share === 'function' &&
    typeof navigator.canShare === 'function' &&
    navigator.canShare({ files: [file] })
  ) {
    try {
      await navigator.share({
        files: [file],
        title: filename,
      });
      return 'shared';
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        throw err;
      }
    }
  }

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return 'downloaded';
}

export async function savePhotoBlobToIndexedDB(
  id: string,
  blob: Blob,
  width = 0,
  height = 0,
): Promise<void> {
  try {
    const db = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(PHOTO_BLOBS_STORE, 'readwrite');
      const store = tx.objectStore(PHOTO_BLOBS_STORE);
      const record: StoredPhotoBlobRecord = {
        id,
        blob,
        mimeType: blob.type || 'image/jpeg',
        width,
        height,
        updatedAt: Date.now(),
      };
      store.put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Lỗi lưu Blob ảnh'));
    });
  } catch {
    // Non-fatal fallback: dataUrl remains inside draft
  }
}

export async function getPhotoBlobFromIndexedDB(id: string): Promise<Blob | null> {
  try {
    const db = await openDatabase();
    return await new Promise<Blob | null>((resolve) => {
      const tx = db.transaction(PHOTO_BLOBS_STORE, 'readonly');
      const store = tx.objectStore(PHOTO_BLOBS_STORE);
      const req = store.get(id);
      req.onsuccess = () => {
        const rec = req.result as StoredPhotoBlobRecord | undefined;
        resolve(rec?.blob ?? null);
      };
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

export async function deletePhotoBlobFromIndexedDB(id: string): Promise<void> {
  try {
    const db = await openDatabase();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(PHOTO_BLOBS_STORE, 'readwrite');
      const store = tx.objectStore(PHOTO_BLOBS_STORE);
      store.delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // Ignore cleanup errors
  }
}

export function createDefaultDriveSyncState(): PersistedDriveSyncState {
  return {
    isConnected: false,
    tourFolders: {},
    customFolderNames: {},
    pendingDeletedFileIds: [],
    reportDirtyByTourKey: {},
  };
}

export async function loadDriveSyncMeta(): Promise<PersistedDriveSyncState> {
  try {
    const db = await openDatabase();
    const raw = await new Promise<PersistedDriveSyncState | null>((resolve) => {
      const tx = db.transaction(DRIVE_SYNC_META_STORE, 'readonly');
      const store = tx.objectStore(DRIVE_SYNC_META_STORE);
      const req = store.get(DRIVE_SYNC_META_KEY);
      req.onsuccess = () => {
        resolve((req.result as PersistedDriveSyncState | undefined) ?? null);
      };
      req.onerror = () => resolve(null);
    });
    if (!raw) return createDefaultDriveSyncState();
    return {
      isConnected: Boolean(raw.isConnected),
      user: raw.user,
      rootFolderId: raw.rootFolderId,
      tourFolders: raw.tourFolders ?? {},
      customFolderNames: raw.customFolderNames ?? {},
      pendingDeletedFileIds: Array.isArray(raw.pendingDeletedFileIds)
        ? raw.pendingDeletedFileIds
        : [],
      reportDirtyByTourKey: raw.reportDirtyByTourKey ?? {},
      lastSyncedAt: raw.lastSyncedAt,
    };
  } catch {
    return createDefaultDriveSyncState();
  }
}

export async function saveDriveSyncMeta(state: PersistedDriveSyncState): Promise<void> {
  try {
    const db = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(DRIVE_SYNC_META_STORE, 'readwrite');
      const store = tx.objectStore(DRIVE_SYNC_META_STORE);
      store.put(state, DRIVE_SYNC_META_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Lỗi lưu trạng thái Google Drive'));
    });
  } catch {
    // Non-fatal
  }
}
