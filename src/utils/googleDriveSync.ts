import { getFactoryOption } from '../data/presets';
import {
  DriveTourFolderMeta,
  DriveUserInfo,
  InspectionReportDraft,
  PersistedDriveSyncState,
} from '../types/report';
import { formatIsoToDdMmYyyy } from './dateHelpers';
import { convertDataUrlToJpegBlob, dataUrlToBlob } from './imageHelpers';
import { getPhotoBlobFromIndexedDB, savePhotoBlobToIndexedDB } from './storage';

export const GOOGLE_DRIVE_CLIENT_ID =
  '716762442590-ln551v8k1d8g2lg6ma949f1v6qe8osii.apps.googleusercontent.com';
export const GOOGLE_DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
export const DRIVE_ROOT_FOLDER_NAME = 'KiemTraNhaXuong_Reports';
export const DRIVE_REPORT_JSON_FILENAME = 'report_data.json';
const TOKEN_EXPIRY_BUFFER_MS = 5 * 60 * 1000; // Refresh if <= 5 minutes remaining

interface GoogleTokenResponse {
  access_token?: string;
  expires_in?: number;
  scope?: string;
  error?: string;
  error_description?: string;
}

interface GoogleTokenClientError {
  type?: string;
  message?: string;
}

interface GoogleTokenClient {
  requestAccessToken: (overrideConfig?: { prompt?: string; hint?: string }) => void;
}

interface GoogleOAuth2Api {
  initTokenClient: (config: {
    client_id: string;
    scope: string;
    hint?: string;
    callback: (response: GoogleTokenResponse) => void;
    error_callback?: (error: GoogleTokenClientError) => void;
  }) => GoogleTokenClient;
  revoke?: (token: string, done?: () => void) => void;
  hasGrantedAllScopes?: (response: GoogleTokenResponse, ...scopes: string[]) => boolean;
}

declare global {
  interface Window {
    google?: {
      accounts?: {
        oauth2?: GoogleOAuth2Api;
      };
    };
  }
}

export class DriveAuthExpiredError extends Error {
  constructor(message = 'Phiên Google Drive đã hết hạn') {
    super(message);
    this.name = 'DriveAuthExpiredError';
  }
}

export class DriveOfflineError extends Error {
  constructor(message = 'Không có kết nối mạng để đồng bộ Google Drive') {
    super(message);
    this.name = 'DriveOfflineError';
  }
}

export class DriveApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = 'DriveApiError';
    this.status = status;
  }
}

// Keep OAuth access tokens exclusively in memory (never localStorage or sessionStorage)
let inMemoryAccessToken: string | null = null;
let inMemoryTokenExpiresAt = 0;
let tokenRequestInFlight: Promise<string> | null = null;

export function clearInMemoryDriveToken(): void {
  inMemoryAccessToken = null;
  inMemoryTokenExpiresAt = 0;
}

export function hasValidInMemoryDriveToken(bufferMs = TOKEN_EXPIRY_BUFFER_MS): boolean {
  return Boolean(inMemoryAccessToken) && Date.now() < inMemoryTokenExpiresAt - bufferMs;
}

export function getInMemoryDriveTokenExpiry(): number {
  return inMemoryTokenExpiresAt;
}

function getFactoryKeySlug(factoryId?: string): string {
  switch (factoryId) {
    case 'TI':
      return 'DucThanh1';
    case 'KL_A':
      return 'DucThanh2_A';
    case 'KL_B':
      return 'DucThanh2_B';
    case 'EB':
      return 'DucThanh3';
    default: {
      const opt = getFactoryOption(factoryId);
      return opt.id.replace(/[^a-zA-Z0-9_-]/g, '') || 'DucThanh1';
    }
  }
}

function getFactoryDriveFolderSuffix(factoryId?: string): string {
  switch (factoryId) {
    case 'TI':
      return 'DT1_TI';
    case 'KL_A':
      return 'DT2_KL(A)';
    case 'KL_B':
      return 'DT2_KL(B)';
    case 'EB':
      return 'DT3_EB';
    default: {
      const opt = getFactoryOption(factoryId);
      const cleanAlias = opt.filePrefix.replace(/[/\\]+/g, '_').trim();
      return cleanAlias ? `DT_${cleanAlias}` : 'DT1_TI';
    }
  }
}

export function buildDriveTourKey(
  inspectionDateIso: string,
  factoryId?: string,
): string {
  const cleanDate = /^\d{4}-\d{2}-\d{2}$/.test(inspectionDateIso)
    ? inspectionDateIso
    : new Date().toISOString().slice(0, 10);
  const slug = getFactoryKeySlug(factoryId);
  return `${cleanDate}_${slug}`;
}

export function buildDriveTourFolderName(
  inspectionDateIso: string,
  factoryId?: string,
): string {
  const cleanIso = /^\d{4}-\d{2}-\d{2}$/.test(inspectionDateIso)
    ? inspectionDateIso
    : new Date().toISOString().slice(0, 10);
  const ddMmYyyy = formatIsoToDdMmYyyy(cleanIso);
  const suffix = getFactoryDriveFolderSuffix(factoryId);
  return `${ddMmYyyy}_${suffix}`;
}

export function sanitizeDriveFolderName(raw: string, fallback: string): string {
  const cleaned = raw
    .replace(/[/\\<>:"|?*\x00-\x1f]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120);
  return cleaned || fallback;
}

export function sanitizeDriveFilename(raw: string, fallback = 'photo'): string {
  const normalized = raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .replace(/^_+|_+$/g, '');
  const base = normalized.replace(/\.[^.]+$/, '').slice(0, 48) || fallback;
  return `${base}.jpg`;
}

export async function loadGoogleGsiScript(timeoutMs = 9000): Promise<GoogleOAuth2Api> {
  if (window.google?.accounts?.oauth2) {
    return window.google.accounts.oauth2;
  }

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    throw new DriveOfflineError();
  }

  const existing = document.querySelector<HTMLScriptElement>(
    'script[src^="https://accounts.google.com/gsi/client"]',
  );
  if (!existing) {
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    document.head.appendChild(script);
  }

  const startedAt = Date.now();
  while (Date.now() - startedAt < timeoutMs) {
    if (window.google?.accounts?.oauth2) {
      return window.google.accounts.oauth2;
    }
    await new Promise((r) => setTimeout(r, 120));
  }

  throw new DriveOfflineError(
    'Không tải được Google Identity Services. Kiểm tra kết nối mạng và thử lại.',
  );
}

/**
 * Requests an OAuth2 access token via Google Identity Services (client-side only).
 * - 'connect': interactive sign-in when user clicks "Kết nối Google Drive"
 * - 'reconnect': one-click reconnect when session expired after 60 mins
 * - 'silent': background renewal with prompt='' before API calls
 */
export async function requestDriveAccessToken(
  mode: 'connect' | 'reconnect' | 'silent',
  loginHint?: string,
): Promise<string> {
  if (tokenRequestInFlight) {
    return tokenRequestInFlight;
  }

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    throw new DriveOfflineError();
  }

  const run = (async (): Promise<string> => {
    const oauth2 = await loadGoogleGsiScript();

    return new Promise<string>((resolve, reject) => {
      let settled = false;
      const timeoutDuration = mode === 'silent' ? 7500 : 90000;
      const timer = window.setTimeout(() => {
        if (settled) return;
        settled = true;
        if (mode === 'silent') {
          clearInMemoryDriveToken();
          reject(new DriveAuthExpiredError('Không thể tự gia hạn phiên Google Drive'));
        } else {
          reject(new Error('Hết thời gian chờ đăng nhập Google Drive'));
        }
      }, timeoutDuration);

      const finishResolve = (token: string) => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        resolve(token);
      };

      const finishReject = (err: Error) => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        reject(err);
      };

      try {
        const client = oauth2.initTokenClient({
          client_id: GOOGLE_DRIVE_CLIENT_ID,
          scope: GOOGLE_DRIVE_SCOPE,
          ...(loginHint && mode !== 'connect' ? { hint: loginHint } : {}),
          callback: (resp: GoogleTokenResponse) => {
            if (resp.error || !resp.access_token) {
              clearInMemoryDriveToken();
              finishReject(
                new DriveAuthExpiredError(
                  resp.error_description || resp.error || 'Phiên Drive hết hạn',
                ),
              );
              return;
            }
            if (
              typeof oauth2.hasGrantedAllScopes === 'function' &&
              !oauth2.hasGrantedAllScopes(resp, GOOGLE_DRIVE_SCOPE)
            ) {
              clearInMemoryDriveToken();
              finishReject(
                new DriveAuthExpiredError('Vui lòng cho phép lưu báo cáo lên Google Drive'),
              );
              return;
            }
            const expiresInSec = Number(resp.expires_in) || 3600;
            inMemoryAccessToken = resp.access_token;
            inMemoryTokenExpiresAt = Date.now() + expiresInSec * 1000;
            finishResolve(resp.access_token);
          },
          error_callback: (err: GoogleTokenClientError) => {
            if (mode === 'silent') {
              clearInMemoryDriveToken();
              finishReject(
                new DriveAuthExpiredError(
                  err.message || 'Trình duyệt chặn tự gia hạn phiên Google Drive',
                ),
              );
            } else if (err.type === 'popup_closed') {
              finishReject(new Error('Bạn đã đóng cửa sổ đăng nhập Google'));
            } else if (err.type === 'popup_failed_to_open') {
              finishReject(
                new Error('Cửa sổ đăng nhập Google đang bị chặn. Vui lòng cho phép mở cửa sổ và thử lại'),
              );
            } else {
              finishReject(
                new DriveAuthExpiredError(err.message || 'Không thể kết nối Google Drive'),
              );
            }
          },
        });

        client.requestAccessToken({
          prompt: mode === 'silent' ? '' : mode === 'reconnect' ? '' : 'select_account',
          ...(loginHint && mode !== 'connect' ? { hint: loginHint } : {}),
        });
      } catch (err) {
        finishReject(
          err instanceof Error ? err : new DriveAuthExpiredError('Lỗi khởi tạo Google OAuth'),
        );
      }
    });
  })();

  tokenRequestInFlight = run;
  try {
    return await run;
  } finally {
    tokenRequestInFlight = null;
  }
}

/**
 * Checks if the in-memory OAuth token is valid with >5 minutes left.
 * Attempts silent refresh (`prompt: ''`) if nearing or past 60-minute expiry.
 */
export async function ensureValidDriveAccessToken(
  loginHint?: string,
): Promise<string> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    throw new DriveOfflineError();
  }
  if (hasValidInMemoryDriveToken(TOKEN_EXPIRY_BUFFER_MS) && inMemoryAccessToken) {
    return inMemoryAccessToken;
  }
  return requestDriveAccessToken('silent', loginHint);
}

export function disconnectDriveToken(): void {
  const token = inMemoryAccessToken;
  clearInMemoryDriveToken();
  try {
    if (token && window.google?.accounts?.oauth2?.revoke) {
      window.google.accounts.oauth2.revoke(token, () => {});
    }
  } catch {
    // ignore revoke failures
  }
}

async function driveFetch(
  input: string,
  token: string,
  init: RequestInit = {},
): Promise<Response> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    throw new DriveOfflineError();
  }

  let res: Response;
  try {
    const headers = new Headers(init.headers);
    headers.set('Authorization', `Bearer ${token}`);
    res = await fetch(input, { ...init, headers });
  } catch {
    throw new DriveOfflineError();
  }

  if (res.status === 401) {
    clearInMemoryDriveToken();
    throw new DriveAuthExpiredError('Phiên Google Drive đã hết hạn (401)');
  }

  return res;
}

export async function fetchDriveUserProfile(token: string): Promise<DriveUserInfo | undefined> {
  const res = await driveFetch(
    'https://www.googleapis.com/drive/v3/about?fields=user(displayName,emailAddress,photoLink)',
    token,
  );
  if (!res.ok) return undefined;
  const data = (await res.json()) as { user?: DriveUserInfo };
  return data.user;
}

function escapeDriveQueryValue(val: string): string {
  return val.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

async function verifyDriveFolderExists(token: string, folderId: string): Promise<boolean> {
  const res = await driveFetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(folderId)}?fields=id,trashed`,
    token,
  );
  if (res.status === 404) return false;
  if (!res.ok) {
    throw new DriveApiError(res.status, `Lỗi kiểm tra thư mục Drive (${res.status})`);
  }
  const data = (await res.json()) as { id?: string; trashed?: boolean };
  return Boolean(data.id) && !data.trashed;
}

async function findDriveFileByName(
  token: string,
  name: string,
  parentId?: string,
  mimeType?: string,
): Promise<string | null> {
  const clauses = [
    `name='${escapeDriveQueryValue(name)}'`,
    'trashed=false',
    parentId ? `'${escapeDriveQueryValue(parentId)}' in parents` : `'root' in parents`,
  ];
  if (mimeType) {
    clauses.push(`mimeType='${escapeDriveQueryValue(mimeType)}'`);
  }
  const q = encodeURIComponent(clauses.join(' and '));
  const res = await driveFetch(
    `https://www.googleapis.com/drive/v3/files?q=${q}&spaces=drive&fields=files(id,name)&pageSize=5`,
    token,
  );
  if (!res.ok) {
    throw new DriveApiError(res.status, `Lỗi tìm kiếm trên Google Drive (${res.status})`);
  }
  const data = (await res.json()) as { files?: Array<{ id?: string; name?: string }> };
  return data.files?.[0]?.id ?? null;
}

async function createDriveFolder(
  token: string,
  name: string,
  parentId?: string,
): Promise<string> {
  const metadata: Record<string, unknown> = {
    name,
    mimeType: 'application/vnd.google-apps.folder',
  };
  if (parentId) {
    metadata.parents = [parentId];
  }
  const res = await driveFetch('https://www.googleapis.com/drive/v3/files?fields=id,name', token, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json; charset=UTF-8' },
    body: JSON.stringify(metadata),
  });
  if (!res.ok) {
    throw new DriveApiError(res.status, `Không thể tạo thư mục "${name}" trên Drive (${res.status})`);
  }
  const data = (await res.json()) as { id: string };
  return data.id;
}

async function findOrCreateDriveFolder(
  token: string,
  name: string,
  parentId?: string,
): Promise<string> {
  const existingId = await findDriveFileByName(
    token,
    name,
    parentId,
    'application/vnd.google-apps.folder',
  );
  if (existingId) return existingId;
  return createDriveFolder(token, name, parentId);
}

export async function renameDriveFolder(
  token: string,
  folderId: string,
  newName: string,
): Promise<boolean> {
  const res = await driveFetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(folderId)}?fields=id,name`,
    token,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json; charset=UTF-8' },
      body: JSON.stringify({ name: newName }),
    },
  );
  if (res.status === 404) return false;
  if (!res.ok) {
    throw new DriveApiError(
      res.status,
      `Không thể đổi tên thư mục Drive thành "${newName}" (${res.status})`,
    );
  }
  return true;
}

/**
 * Ensures KiemTraNhaXuong_Reports/<dd.mm.yyyy_DT#_ALIAS or custom name> exists on Google Drive,
 * reusing previously cached IDs, renaming in-place if customized, and querying/creating when missing.
 */
export async function ensureDriveFolders(
  token: string,
  tourKey: string,
  folderName: string,
  meta: PersistedDriveSyncState,
): Promise<{
  rootFolderId: string;
  tourFolderMeta: DriveTourFolderMeta;
}> {
  const safeFolderName = sanitizeDriveFolderName(folderName, tourKey);
  let rootFolderId = meta.rootFolderId;
  if (rootFolderId) {
    const valid = await verifyDriveFolderExists(token, rootFolderId);
    if (!valid) rootFolderId = undefined;
  }
  if (!rootFolderId) {
    rootFolderId = await findOrCreateDriveFolder(token, DRIVE_ROOT_FOLDER_NAME);
  }

  const cachedTour: DriveTourFolderMeta | undefined = meta.tourFolders[tourKey];
  let tourFolderId: string | undefined = cachedTour?.tourFolderId;
  let reportJsonFileId: string | undefined = cachedTour?.reportJsonFileId;

  if (tourFolderId) {
    const valid = await verifyDriveFolderExists(token, tourFolderId);
    if (!valid) {
      tourFolderId = undefined;
      reportJsonFileId = undefined;
    } else if (cachedTour && cachedTour.folderName !== safeFolderName) {
      const renamed = await renameDriveFolder(token, tourFolderId, safeFolderName);
      if (!renamed) {
        tourFolderId = undefined;
        reportJsonFileId = undefined;
      }
    }
  }
  if (!tourFolderId) {
    tourFolderId = await findOrCreateDriveFolder(token, safeFolderName, rootFolderId);
  }

  return {
    rootFolderId,
    tourFolderMeta: {
      tourKey,
      folderName: safeFolderName,
      tourFolderId,
      reportJsonFileId,
      lastSyncedAt: cachedTour?.lastSyncedAt,
    },
  };
}

function buildMultipartBody(
  metadata: Record<string, unknown>,
  contentBlob: Blob,
  contentType: string,
): { body: Blob; boundary: string } {
  const boundary = `kiem_tra_nha_xuong_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  const metaHeader =
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${JSON.stringify(metadata)}\r\n` +
    `--${boundary}\r\n` +
    `Content-Type: ${contentType}\r\n\r\n`;
  const closing = `\r\n--${boundary}--`;
  const body = new Blob([metaHeader, contentBlob, closing], {
    type: `multipart/related; boundary=${boundary}`,
  });
  return { body, boundary };
}

/**
 * Reads the pre-compressed 1280px/0.80 .jpg Blob directly from IndexedDB `photo_blobs`,
 * falling back to converting draft dataUrl only if missing (zero double-compression for new photos).
 */
export async function getPhotoJpegBlobForUpload(
  photoId: string,
  dataUrlFallback: string,
  width = 0,
  height = 0,
): Promise<Blob> {
  const storedBlob = await getPhotoBlobFromIndexedDB(photoId);
  if (storedBlob && storedBlob.size > 0 && storedBlob.type === 'image/jpeg') {
    return storedBlob;
  }

  let jpegBlob: Blob;
  if (
    dataUrlFallback.startsWith('data:image/jpeg') ||
    dataUrlFallback.startsWith('data:image/jpg')
  ) {
    jpegBlob = dataUrlToBlob(dataUrlFallback);
  } else {
    jpegBlob = await convertDataUrlToJpegBlob(dataUrlFallback, 0.8);
  }

  // Backfill IndexedDB photo_blobs store so future uploads/exports have direct Blob access
  if (jpegBlob.size > 0) {
    void savePhotoBlobToIndexedDB(photoId, jpegBlob, width, height);
  }
  return jpegBlob;
}

export async function uploadJpegPhotoToDrive(
  token: string,
  folderId: string,
  fileName: string,
  jpegBlob: Blob,
): Promise<string> {
  const safeName = sanitizeDriveFilename(fileName, 'anh_hien_truong');
  const { body, boundary } = buildMultipartBody(
    {
      name: safeName,
      parents: [folderId],
    },
    jpegBlob,
    'image/jpeg',
  );

  const res = await driveFetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name',
    token,
    {
      method: 'POST',
      headers: {
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body,
    },
  );

  if (!res.ok) {
    throw new DriveApiError(res.status, `Lỗi tải ảnh "${safeName}" lên Drive (${res.status})`);
  }

  const data = (await res.json()) as { id: string };
  return data.id;
}

export async function deleteDriveFile(token: string, fileId: string): Promise<void> {
  const res = await driveFetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}`,
    token,
    { method: 'DELETE' },
  );
  if (res.status === 404) {
    // Already deleted on Drive
    return;
  }
  if (!res.ok) {
    throw new DriveApiError(res.status, `Không thể xóa tệp cũ trên Drive (${res.status})`);
  }
}

export function buildReportSyncPayload(
  draft: InspectionReportDraft,
  tourMeta: DriveTourFolderMeta,
): Record<string, unknown> {
  const factory = getFactoryOption(draft.factoryId);
  return {
    schemaVersion: 1,
    app: 'Kiểm Tra Nhà Xưởng',
    tourKey: tourMeta.tourKey,
    driveFolderName: tourMeta.folderName,
    inspectionDateIso: draft.inspectionDateIso,
    factoryId: factory.id,
    factoryLabel: factory.label,
    smartRowSizing: Boolean(draft.smartRowSizing),
    updatedAt: draft.updatedAt,
    syncedAt: Date.now(),
    sections: draft.sections.map((sec) => ({
      id: sec.id,
      title: sec.title,
      rows: sec.rows.map((row) => ({
        id: row.id,
        category: row.category,
        area: row.area,
        details: row.details,
        owner: row.owner,
        dueDate: row.dueDate,
        notes: row.notes,
        images: row.images.map((im) => ({
          id: im.id,
          width: im.width,
          height: im.height,
          sourceId: im.sourceId,
          driveFileId: im.driveFileId,
          driveUploadedAt: im.driveUploadedAt,
        })),
      })),
    })),
    checklist: draft.checklist,
    stagingPhotos: draft.stagingPhotos.map((st) => ({
      id: st.id,
      name: st.name,
      width: st.width,
      height: st.height,
      addedAt: st.addedAt,
      lastModified: st.lastModified,
      driveFileId: st.driveFileId,
      driveUploadedAt: st.driveUploadedAt,
    })),
  };
}

/**
 * Updates `report_data.json` inside `folderId` via PATCH (`uploadType=multipart`)
 * when `existingFileId` is known (avoiding duplicate files), or creates it once via POST.
 */
export async function upsertReportJsonToDrive(
  token: string,
  folderId: string,
  existingFileId: string | undefined,
  payloadObj: Record<string, unknown>,
): Promise<string> {
  const jsonBlob = new Blob([JSON.stringify(payloadObj, null, 2)], {
    type: 'application/json; charset=UTF-8',
  });

  let targetFileId = existingFileId;
  if (!targetFileId) {
    targetFileId =
      (await findDriveFileByName(token, DRIVE_REPORT_JSON_FILENAME, folderId)) ?? undefined;
  }

  if (targetFileId) {
    const { body, boundary } = buildMultipartBody(
      { name: DRIVE_REPORT_JSON_FILENAME },
      jsonBlob,
      'application/json; charset=UTF-8',
    );
    const patchRes = await driveFetch(
      `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(targetFileId)}?uploadType=multipart&fields=id,modifiedTime`,
      token,
      {
        method: 'PATCH',
        headers: {
          'Content-Type': `multipart/related; boundary=${boundary}`,
        },
        body,
      },
    );

    if (patchRes.ok) {
      const data = (await patchRes.json()) as { id: string };
      return data.id;
    }

    // If the user deleted report_data.json directly from Google Drive, recreate cleanly
    if (patchRes.status !== 404) {
      throw new DriveApiError(
        patchRes.status,
        `Lỗi cập nhật report_data.json (${patchRes.status})`,
      );
    }
  }

  const { body, boundary } = buildMultipartBody(
    {
      name: DRIVE_REPORT_JSON_FILENAME,
      parents: [folderId],
    },
    jsonBlob,
    'application/json; charset=UTF-8',
  );
  const postRes = await driveFetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,modifiedTime',
    token,
    {
      method: 'POST',
      headers: {
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body,
    },
  );
  if (!postRes.ok) {
    throw new DriveApiError(
      postRes.status,
      `Không thể tạo report_data.json trên Drive (${postRes.status})`,
    );
  }
  const data = (await postRes.json()) as { id: string };
  return data.id;
}
