import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CroppedImage,
  DriveSyncStatus,
  DriveUserInfo,
  InspectionReportDraft,
  PersistedDriveSyncState,
  StagingPhoto,
} from '../types/report';
import { formatTimestampTime } from '../utils/dateHelpers';
import {
  buildDriveTourFolderName,
  buildDriveTourKey,
  buildReportSyncPayload,
  deleteDriveFile,
  disconnectDriveToken,
  DriveAuthExpiredError,
  DriveOfflineError,
  ensureDriveFolders,
  ensureValidDriveAccessToken,
  fetchDriveUserProfile,
  getInMemoryDriveTokenExpiry,
  getPhotoJpegBlobForUpload,
  hasValidInMemoryDriveToken,
  requestDriveAccessToken,
  sanitizeDriveFolderName,
  uploadJpegPhotoToDrive,
  upsertReportJsonToDrive,
} from '../utils/googleDriveSync';
import {
  createDefaultDriveSyncState,
  loadDriveSyncMeta,
  saveDriveSyncMeta,
} from '../utils/storage';
import { friendlyError, logTechnical } from '../utils/techLog';

const REPORT_SYNC_DEBOUNCE_MS = 3500;
const TOKEN_PREEMPTIVE_REFRESH_MS = 4 * 60 * 1000;

interface PendingUploadTask {
  kind: 'cropped' | 'staging';
  id: string;
  sourceId?: string;
  dataUrl: string;
  width: number;
  height: number;
  fileName: string;
}

function collectPendingPhotoUploads(draft: InspectionReportDraft): PendingUploadTask[] {
  const stagingById = new Map<string, StagingPhoto>();
  for (const st of draft.stagingPhotos) {
    stagingById.set(st.id, st);
  }

  const tasks: PendingUploadTask[] = [];
  const queuedIds = new Set<string>();
  const uploadedSignatures = new Set<string>();

  const registerCropped = (
    im: CroppedImage,
    suggestedName: string,
  ) => {
    if (im.driveFileId) {
      if (im.sourceId) {
        uploadedSignatures.add(`${im.sourceId}:${im.dataUrl.length}`);
      }
      return;
    }
    if (im.sourceId) {
      const staged = stagingById.get(im.sourceId);
      if (staged?.driveFileId && staged.dataUrl === im.dataUrl) {
        return;
      }
      const sig = `${im.sourceId}:${im.dataUrl.length}`;
      if (uploadedSignatures.has(sig)) {
        return;
      }
      uploadedSignatures.add(sig);
    }
    if (queuedIds.has(im.id)) return;
    queuedIds.add(im.id);
    tasks.push({
      kind: 'cropped',
      id: im.id,
      sourceId: im.sourceId,
      dataUrl: im.dataUrl,
      width: im.width,
      height: im.height,
      fileName: suggestedName,
    });
  };

  for (const sec of draft.sections) {
    sec.rows.forEach((row, rowIdx) => {
      row.images.forEach((im, imIdx) => {
        const areaSlug = row.area.trim() || `Loi_${rowIdx + 1}`;
        registerCropped(im, `Loi${rowIdx + 1}_${areaSlug}_${imIdx + 1}.jpg`);
      });
    });
  }

  if (draft.tourComposer) {
    draft.tourComposer.images.forEach((im, imIdx) => {
      const areaSlug = draft.tourComposer?.area?.trim() || 'DiXuong';
      registerCropped(im, `NhapTam_${areaSlug}_${imIdx + 1}.jpg`);
    });
  }

  for (const st of draft.stagingPhotos) {
    if (st.driveFileId) continue;
    const sig = `${st.id}:${st.dataUrl.length}`;
    if (uploadedSignatures.has(sig)) continue;
    if (queuedIds.has(st.id)) continue;
    queuedIds.add(st.id);
    tasks.push({
      kind: 'staging',
      id: st.id,
      sourceId: st.id,
      dataUrl: st.dataUrl,
      width: st.width,
      height: st.height,
      fileName: st.name || `${st.id}.jpg`,
    });
  }

  return tasks;
}

/**
 * Computes a stable content fingerprint excluding Drive sync metadata (`driveFileId`,
 * `driveUploadedAt`) and `updatedAt` so patching Drive IDs onto photos doesn't re-dirty.
 */
function computeReportContentFingerprint(draft: InspectionReportDraft): string {
  return JSON.stringify({
    inspectionDateIso: draft.inspectionDateIso,
    factoryId: draft.factoryId ?? '',
    smartRowSizing: Boolean(draft.smartRowSizing),
    sections: draft.sections.map((s) => ({
      id: s.id,
      title: s.title,
      rows: s.rows.map((r) => ({
        id: r.id,
        category: r.category,
        area: r.area,
        details: r.details,
        owner: r.owner,
        dueDate: r.dueDate,
        notes: r.notes,
        images: r.images.map((im) => `${im.id}:${im.width}x${im.height}:${im.dataUrl.length}`),
      })),
    })),
    checklist: draft.checklist,
    stagingPhotoIds: draft.stagingPhotos.map((p) => `${p.id}:${p.dataUrl.length}`),
    tourComposer: draft.tourComposer
      ? {
          sectionId: draft.tourComposer.sectionId,
          category: draft.tourComposer.category,
          area: draft.tourComposer.area,
          details: draft.tourComposer.details,
          notes: draft.tourComposer.notes,
          images: draft.tourComposer.images.map((im) => `${im.id}:${im.dataUrl.length}`),
        }
      : null,
  });
}

function applyUploadedDriveIdToDraft(
  prev: InspectionReportDraft,
  task: PendingUploadTask,
  driveFileId: string,
  uploadedAt: number,
): InspectionReportDraft {
  const matchesTask = (im: CroppedImage) =>
    im.id === task.id ||
    (task.sourceId &&
      im.sourceId === task.sourceId &&
      im.dataUrl.length === task.dataUrl.length &&
      im.dataUrl === task.dataUrl);

  const matchesStaging = (st: StagingPhoto) =>
    st.id === task.id ||
    (task.sourceId &&
      st.id === task.sourceId &&
      st.dataUrl.length === task.dataUrl.length &&
      st.dataUrl === task.dataUrl);

  return {
    ...prev,
    sections: prev.sections.map((sec) => ({
      ...sec,
      rows: sec.rows.map((row) => ({
        ...row,
        images: row.images.map((im) =>
          matchesTask(im) && !im.driveFileId
            ? { ...im, driveFileId, driveUploadedAt: uploadedAt }
            : im,
        ),
      })),
    })),
    stagingPhotos: prev.stagingPhotos.map((st) =>
      matchesStaging(st) && !st.driveFileId
        ? { ...st, driveFileId, driveUploadedAt: uploadedAt }
        : st,
    ),
    tourComposer: prev.tourComposer
      ? {
          ...prev.tourComposer,
          images: prev.tourComposer.images.map((im) =>
            matchesTask(im) && !im.driveFileId
              ? { ...im, driveFileId, driveUploadedAt: uploadedAt }
              : im,
          ),
        }
      : undefined,
  };
}

export function collectAllDriveFileIds(draft: InspectionReportDraft): Set<string> {
  const ids = new Set<string>();
  for (const sec of draft.sections) {
    for (const row of sec.rows) {
      for (const im of row.images) {
        if (im.driveFileId) ids.add(im.driveFileId);
      }
    }
  }
  for (const st of draft.stagingPhotos) {
    if (st.driveFileId) ids.add(st.driveFileId);
  }
  for (const im of draft.tourComposer?.images ?? []) {
    if (im.driveFileId) ids.add(im.driveFileId);
  }
  return ids;
}

interface UseGoogleDriveSyncOptions {
  draft: InspectionReportDraft;
  setDraft: React.Dispatch<React.SetStateAction<InspectionReportDraft>>;
  isLoaded: boolean;
  flushDraftNow: (targetDraft: InspectionReportDraft) => void;
  onNotify?: (msg: string) => void;
}

export interface GoogleDriveSyncHandle {
  status: DriveSyncStatus;
  user?: DriveUserInfo;
  lastSyncedAt?: number;
  lastSyncedLabel?: string;
  pendingCount: number;
  tourFolderName: string;
  defaultTourFolderName: string;
  isCustomFolderName: boolean;
  rootFolderName: string;
  errorMessage: string | null;
  connectOrReconnect: () => Promise<void>;
  syncNow: () => Promise<void>;
  disconnect: () => void;
  setCustomFolderName: (folderName: string) => void;
  resetCustomFolderName: () => void;
  queuePhotoDeletions: (driveIds: string[]) => void;
  unqueuePhotoDeletions: (driveIds: string[]) => string[];
}

export function useGoogleDriveSync({
  draft,
  setDraft,
  isLoaded,
  flushDraftNow,
  onNotify,
}: UseGoogleDriveSyncOptions): GoogleDriveSyncHandle {
  const [meta, setMeta] = useState<PersistedDriveSyncState>(() =>
    createDefaultDriveSyncState(),
  );
  const [metaLoaded, setMetaLoaded] = useState(false);
  const [status, setStatus] = useState<DriveSyncStatus>('disconnected');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator === 'undefined' ? true : navigator.onLine,
  );

  const metaRef = useRef<PersistedDriveSyncState>(meta);
  metaRef.current = meta;
  const draftRef = useRef<InspectionReportDraft>(draft);
  draftRef.current = draft;
  const syncInFlightRef = useRef<Promise<void> | null>(null);
  const rerunRequestedRef = useRef(false);
  const debounceTimerRef = useRef<number | null>(null);
  const tokenRefreshTimerRef = useRef<number | null>(null);
  const lastFingerprintByTourRef = useRef<Record<string, string>>({});

  const tourKey = useMemo(
    () => buildDriveTourKey(draft.inspectionDateIso, draft.factoryId),
    [draft.inspectionDateIso, draft.factoryId],
  );
  const defaultTourFolderName = useMemo(
    () => buildDriveTourFolderName(draft.inspectionDateIso, draft.factoryId),
    [draft.inspectionDateIso, draft.factoryId],
  );
  const customFolderOverride = meta.customFolderNames?.[tourKey]?.trim() || '';
  const tourFolderName = customFolderOverride || defaultTourFolderName;
  const isCustomFolderName = Boolean(customFolderOverride);

  const updateMeta = useCallback(
    (updater: (prev: PersistedDriveSyncState) => PersistedDriveSyncState) => {
      setMeta((prev) => {
        const next = updater(prev);
        metaRef.current = next;
        void saveDriveSyncMeta(next);
        return next;
      });
    },
    [],
  );

  const pendingUploads = useMemo(
    () => (meta.isConnected ? collectPendingPhotoUploads(draft) : []),
    [meta.isConnected, draft],
  );

  const pendingCount = useMemo(() => {
    if (!meta.isConnected) return 0;
    const isDirty = Boolean(meta.reportDirtyByTourKey[tourKey]);
    return (
      pendingUploads.length +
      meta.pendingDeletedFileIds.length +
      (isDirty ? 1 : 0)
    );
  }, [
    meta.isConnected,
    meta.reportDirtyByTourKey,
    meta.pendingDeletedFileIds.length,
    pendingUploads.length,
    tourKey,
  ]);

  // Load persisted Drive sync state from IndexedDB on mount
  useEffect(() => {
    let active = true;
    loadDriveSyncMeta().then((loaded) => {
      if (!active) return;
      metaRef.current = loaded;
      setMeta(loaded);
      setMetaLoaded(true);

      if (!loaded.isConnected) {
        setStatus('disconnected');
      } else if (typeof navigator !== 'undefined' && !navigator.onLine) {
        setStatus('offline_queued');
      } else if (hasValidInMemoryDriveToken(0)) {
        setStatus('synced');
      } else if (
        loaded.lastSyncedAt &&
        Date.now() - loaded.lastSyncedAt > 55 * 60 * 1000
      ) {
        setStatus('token_expired');
      } else {
        setStatus('synced');
      }
    });
    return () => {
      active = false;
    };
  }, []);

  const scheduleTokenRenewalCheck = useCallback(() => {
    if (tokenRefreshTimerRef.current) {
      window.clearTimeout(tokenRefreshTimerRef.current);
      tokenRefreshTimerRef.current = null;
    }
    if (!metaRef.current.isConnected) return;
    const expiresAt = getInMemoryDriveTokenExpiry();
    if (!expiresAt) return;
    const delay = Math.max(10_000, expiresAt - Date.now() - TOKEN_PREEMPTIVE_REFRESH_MS);
    tokenRefreshTimerRef.current = window.setTimeout(() => {
      if (!metaRef.current.isConnected) return;
      if (typeof navigator !== 'undefined' && !navigator.onLine) return;
      requestDriveAccessToken('silent', metaRef.current.user?.emailAddress)
        .then(() => {
          scheduleTokenRenewalCheck();
        })
        .catch((err) => {
          if (err instanceof DriveAuthExpiredError) {
            setStatus('token_expired');
          }
        });
    }, delay);
  }, []);

  useEffect(() => {
    return () => {
      if (debounceTimerRef.current) {
        window.clearTimeout(debounceTimerRef.current);
      }
      if (tokenRefreshTimerRef.current) {
        window.clearTimeout(tokenRefreshTimerRef.current);
      }
    };
  }, []);

  const runSync = useCallback(
    async (providedToken?: string): Promise<void> => {
      if (!metaRef.current.isConnected) return;

      if (syncInFlightRef.current) {
        rerunRequestedRef.current = true;
        return syncInFlightRef.current;
      }

      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        setStatus('offline_queued');
        return;
      }

      const execute = async () => {
        setStatus('syncing');
        setErrorMessage(null);

        try {
          const token =
            providedToken ||
            (await ensureValidDriveAccessToken(metaRef.current.user?.emailAddress));
          scheduleTokenRenewalCheck();

          const currentDraft = draftRef.current;
          const activeTourKey = buildDriveTourKey(
            currentDraft.inspectionDateIso,
            currentDraft.factoryId,
          );
          const defaultFolderName = buildDriveTourFolderName(
            currentDraft.inspectionDateIso,
            currentDraft.factoryId,
          );
          const activeFolderName =
            metaRef.current.customFolderNames?.[activeTourKey]?.trim() ||
            defaultFolderName;

          const { rootFolderId, tourFolderMeta } = await ensureDriveFolders(
            token,
            activeTourKey,
            activeFolderName,
            metaRef.current,
          );

          updateMeta((prev) => ({
            ...prev,
            rootFolderId,
            tourFolders: {
              ...prev.tourFolders,
              [activeTourKey]: tourFolderMeta,
            },
          }));

          // 1. Delete explicitly removed photos on Drive
          const toDelete = [...metaRef.current.pendingDeletedFileIds];
          if (toDelete.length > 0) {
            for (const fileId of toDelete) {
              await deleteDriveFile(token, fileId);
              updateMeta((prev) => ({
                ...prev,
                pendingDeletedFileIds: prev.pendingDeletedFileIds.filter(
                  (id) => id !== fileId,
                ),
              }));
            }
          }

          // 2. Upload each new compressed .jpg photo once & store returned driveFileId
          const tasks = collectPendingPhotoUploads(draftRef.current);
          let uploadedAnyPhoto = false;
          for (const task of tasks) {
            // Re-check latest draft in case user deleted the photo mid-sync
            const stillPresent =
              draftRef.current.sections.some((s) =>
                s.rows.some((r) => r.images.some((im) => im.id === task.id)),
              ) ||
              draftRef.current.stagingPhotos.some((st) => st.id === task.id) ||
              Boolean(
                draftRef.current.tourComposer?.images.some((im) => im.id === task.id),
              );
            if (!stillPresent) continue;

            const jpegBlob = await getPhotoJpegBlobForUpload(
              task.id,
              task.dataUrl,
              task.width,
              task.height,
            );
            const driveFileId = await uploadJpegPhotoToDrive(
              token,
              tourFolderMeta.tourFolderId,
              task.fileName,
              jpegBlob,
            );
            const uploadedAt = Date.now();
            uploadedAnyPhoto = true;

            setDraft((prev) => {
              const patched = applyUploadedDriveIdToDraft(
                prev,
                task,
                driveFileId,
                uploadedAt,
              );
              draftRef.current = patched;
              flushDraftNow(patched);
              return patched;
            });
          }

          // 3. Patch (or create once) report_data.json inside tour folder
          const latestMeta = metaRef.current;
          const shouldUploadJson =
            uploadedAnyPhoto ||
            Boolean(latestMeta.reportDirtyByTourKey[activeTourKey]) ||
            !latestMeta.tourFolders[activeTourKey]?.reportJsonFileId;

          if (shouldUploadJson) {
            const payload = buildReportSyncPayload(draftRef.current, tourFolderMeta);
            const reportJsonFileId = await upsertReportJsonToDrive(
              token,
              tourFolderMeta.tourFolderId,
              latestMeta.tourFolders[activeTourKey]?.reportJsonFileId,
              payload,
            );
            const now = Date.now();
            updateMeta((prev) => ({
              ...prev,
              lastSyncedAt: now,
              reportDirtyByTourKey: {
                ...prev.reportDirtyByTourKey,
                [activeTourKey]: false,
              },
              tourFolders: {
                ...prev.tourFolders,
                [activeTourKey]: {
                  ...(prev.tourFolders[activeTourKey] ?? tourFolderMeta),
                  tourFolderId: tourFolderMeta.tourFolderId,
                  reportJsonFileId,
                  lastSyncedAt: now,
                },
              },
            }));
          } else {
            const now = Date.now();
            updateMeta((prev) => ({
              ...prev,
              lastSyncedAt: prev.lastSyncedAt ?? now,
            }));
          }

          setStatus('synced');
          setErrorMessage(null);
        } catch (err) {
          if (err instanceof DriveAuthExpiredError) {
            setStatus('token_expired');
            logTechnical('Google Drive', err);
            setErrorMessage('Vui lòng kết nối lại Google Drive');
          } else if (err instanceof DriveOfflineError) {
            setStatus('offline_queued');
          } else {
            const msg = friendlyError(
              'Google Drive',
              err,
              'Chưa lưu lên Google Drive được. Báo cáo vẫn ở trên máy này',
            );
            setErrorMessage(msg);
            setStatus(
              typeof navigator !== 'undefined' && !navigator.onLine
                ? 'offline_queued'
                : 'synced',
            );
            if (typeof navigator === 'undefined' || navigator.onLine) {
              onNotify?.(msg);
            }
          }
        }
      };

      const promise = execute().finally(() => {
        syncInFlightRef.current = null;
        if (rerunRequestedRef.current) {
          rerunRequestedRef.current = false;
          if (metaRef.current.isConnected && (typeof navigator === 'undefined' || navigator.onLine)) {
            void runSync();
          }
        }
      });

      syncInFlightRef.current = promise;
      return promise;
    },
    [flushDraftNow, onNotify, scheduleTokenRenewalCheck, setDraft, updateMeta],
  );

  // Track draft content changes -> mark dirty & debounce Drive sync (3.5s)
  useEffect(() => {
    if (!isLoaded || !metaLoaded) return;
    if (!metaRef.current.isConnected) return;

    const fingerprint = computeReportContentFingerprint(draft);
    const prevFingerprint = lastFingerprintByTourRef.current[tourKey];
    lastFingerprintByTourRef.current[tourKey] = fingerprint;

    if (prevFingerprint === undefined) {
      // Initial baseline hydration: sync only if already connected + online and something is pending
      const hasPending =
        pendingUploads.length > 0 ||
        metaRef.current.pendingDeletedFileIds.length > 0 ||
        Boolean(metaRef.current.reportDirtyByTourKey[tourKey]);
      if (hasPending) {
        if (!isOnline) {
          setStatus('offline_queued');
        } else {
          if (debounceTimerRef.current) window.clearTimeout(debounceTimerRef.current);
          debounceTimerRef.current = window.setTimeout(() => {
            void runSync();
          }, 1500);
        }
      }
      return;
    }

    if (prevFingerprint === fingerprint) {
      return;
    }

    if (!metaRef.current.reportDirtyByTourKey[tourKey]) {
      updateMeta((prev) => ({
        ...prev,
        reportDirtyByTourKey: {
          ...prev.reportDirtyByTourKey,
          [tourKey]: true,
        },
      }));
    }

    if (!isOnline) {
      setStatus('offline_queued');
      return;
    }

    if (debounceTimerRef.current) {
      window.clearTimeout(debounceTimerRef.current);
    }
    debounceTimerRef.current = window.setTimeout(() => {
      void runSync();
    }, REPORT_SYNC_DEBOUNCE_MS);
  }, [draft, isLoaded, metaLoaded, tourKey, isOnline, pendingUploads.length, runSync, updateMeta]);

  // Listen to browser online/offline & visibilitychange to auto-resume queued uploads
  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true);
      if (!metaRef.current.isConnected) return;
      void runSync();
    };
    const handleOffline = () => {
      setIsOnline(false);
      if (metaRef.current.isConnected) {
        setStatus('offline_queued');
      }
    };
    const handleVisibility = () => {
      if (document.visibilityState !== 'visible') return;
      if (!metaRef.current.isConnected || !navigator.onLine) return;
      const activeKey = buildDriveTourKey(
        draftRef.current.inspectionDateIso,
        draftRef.current.factoryId,
      );
      const hasPending =
        collectPendingPhotoUploads(draftRef.current).length > 0 ||
        metaRef.current.pendingDeletedFileIds.length > 0 ||
        Boolean(metaRef.current.reportDirtyByTourKey[activeKey]);
      if (hasPending) {
        void runSync();
      }
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [runSync]);

  const connectOrReconnect = useCallback(async () => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      onNotify?.('Đang ngoại tuyến — dữ liệu vẫn an toàn trên máy, kết nối mạng để đồng bộ Drive');
      if (metaRef.current.isConnected) {
        setStatus('offline_queued');
      }
      return;
    }

    const mode = metaRef.current.isConnected ? 'reconnect' : 'connect';
    try {
      setStatus('syncing');
      const token = await requestDriveAccessToken(
        mode,
        mode === 'reconnect' ? metaRef.current.user?.emailAddress : undefined,
      );
      const profile = await fetchDriveUserProfile(token).catch(() => undefined);

      updateMeta((prev) => ({
        ...prev,
        isConnected: true,
        user: profile ?? prev.user,
        reportDirtyByTourKey: {
          ...prev.reportDirtyByTourKey,
          [tourKey]: true,
        },
      }));

      scheduleTokenRenewalCheck();
      await runSync(token);
      onNotify?.(
        mode === 'connect'
          ? 'Đã kết nối Google Drive — bắt đầu tự động sao lưu báo cáo & ảnh'
          : 'Đã kết nối lại phiên Google Drive',
      );
    } catch (err) {
      if (metaRef.current.isConnected) {
        setStatus(
          typeof navigator !== 'undefined' && !navigator.onLine
            ? 'offline_queued'
            : 'token_expired',
        );
      } else {
        setStatus('disconnected');
      }
      onNotify?.(friendlyError('Google Drive', err, 'Chưa kết nối được Google Drive'));
    }
  }, [onNotify, runSync, scheduleTokenRenewalCheck, tourKey, updateMeta]);

  const syncNow = useCallback(async () => {
    if (!metaRef.current.isConnected) {
      await connectOrReconnect();
      return;
    }
    if (debounceTimerRef.current) {
      window.clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    updateMeta((prev) => ({
      ...prev,
      reportDirtyByTourKey: {
        ...prev.reportDirtyByTourKey,
        [tourKey]: true,
      },
    }));
    await runSync();
  }, [connectOrReconnect, runSync, tourKey, updateMeta]);

  const disconnect = useCallback(() => {
    if (debounceTimerRef.current) {
      window.clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    if (tokenRefreshTimerRef.current) {
      window.clearTimeout(tokenRefreshTimerRef.current);
      tokenRefreshTimerRef.current = null;
    }
    disconnectDriveToken();
    updateMeta((prev) => ({
      ...prev,
      isConnected: false,
    }));
    setStatus('disconnected');
    setErrorMessage(null);
    onNotify?.('Đã ngắt kết nối Google Drive (dữ liệu trên máy vẫn được giữ nguyên)');
  }, [onNotify, updateMeta]);

  const queuePhotoDeletions = useCallback(
    (driveIds: string[]) => {
      const clean = Array.from(new Set(driveIds.filter(Boolean)));
      if (clean.length === 0 || !metaRef.current.isConnected) return;
      updateMeta((prev) => {
        const merged = Array.from(
          new Set([...prev.pendingDeletedFileIds, ...clean]),
        );
        return {
          ...prev,
          pendingDeletedFileIds: merged,
          reportDirtyByTourKey: {
            ...prev.reportDirtyByTourKey,
            [tourKey]: true,
          },
        };
      });
    },
    [tourKey, updateMeta],
  );

  const unqueuePhotoDeletions = useCallback(
    (driveIds: string[]): string[] => {
      if (driveIds.length === 0) return [];
      const set = new Set(driveIds);
      const stillPending = new Set(metaRef.current.pendingDeletedFileIds);
      const alreadyDeleted: string[] = [];
      for (const id of set) {
        if (!stillPending.has(id)) {
          alreadyDeleted.push(id);
        }
      }
      updateMeta((prev) => ({
        ...prev,
        pendingDeletedFileIds: prev.pendingDeletedFileIds.filter((id) => !set.has(id)),
      }));
      return alreadyDeleted;
    },
    [updateMeta],
  );

  const setCustomFolderName = useCallback(
    (rawName: string) => {
      const sanitized = sanitizeDriveFolderName(rawName, defaultTourFolderName);
      const isSameAsDefault = sanitized === defaultTourFolderName;
      updateMeta((prev) => {
        const nextCustomMap = { ...(prev.customFolderNames ?? {}) };
        if (isSameAsDefault) {
          delete nextCustomMap[tourKey];
        } else {
          nextCustomMap[tourKey] = sanitized;
        }
        return {
          ...prev,
          customFolderNames: nextCustomMap,
          reportDirtyByTourKey: {
            ...prev.reportDirtyByTourKey,
            [tourKey]: true,
          },
        };
      });
      onNotify?.(`Đã đặt tên thư mục Drive: ${sanitized}`);
      if (metaRef.current.isConnected && (typeof navigator === 'undefined' || navigator.onLine)) {
        void runSync();
      }
    },
    [defaultTourFolderName, onNotify, runSync, tourKey, updateMeta],
  );

  const resetCustomFolderName = useCallback(() => {
    updateMeta((prev) => {
      const nextCustomMap = { ...(prev.customFolderNames ?? {}) };
      delete nextCustomMap[tourKey];
      return {
        ...prev,
        customFolderNames: nextCustomMap,
        reportDirtyByTourKey: {
          ...prev.reportDirtyByTourKey,
          [tourKey]: true,
        },
      };
    });
    onNotify?.(`Đã khôi phục tên thư mục mặc định: ${defaultTourFolderName}`);
    if (metaRef.current.isConnected && (typeof navigator === 'undefined' || navigator.onLine)) {
      void runSync();
    }
  }, [defaultTourFolderName, onNotify, runSync, tourKey, updateMeta]);

  const lastSyncedLabel = useMemo(() => {
    if (!meta.lastSyncedAt) return undefined;
    return formatTimestampTime(meta.lastSyncedAt).slice(0, 5);
  }, [meta.lastSyncedAt]);

  return {
    status,
    user: meta.user,
    lastSyncedAt: meta.lastSyncedAt,
    lastSyncedLabel,
    pendingCount,
    tourFolderName,
    defaultTourFolderName,
    isCustomFolderName,
    rootFolderName: 'KiemTraNhaXuong_Reports',
    errorMessage,
    connectOrReconnect,
    syncNow,
    disconnect,
    setCustomFolderName,
    resetCustomFolderName,
    queuePhotoDeletions,
    unqueuePhotoDeletions,
  };
}
