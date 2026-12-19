import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  BookOpen,
  Building2,
  Camera,
  Check,
  CheckCircle2,
  ChevronDown,
  ClipboardCheck,
  ClipboardCopy,
  Download,
  Eye,
  FilePlus2,
  FileSpreadsheet,
  FileText,
  Filter,
  FolderArchive,
  GitMerge,
  Layers,
  MapPin,
  Menu,
  Moon,
  MoreVertical,
  Plus,
  Printer,
  RotateCcw,
  Save,
  Settings,
  ShieldCheck,
  Sparkles,
  Sun,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { AlbumSaveReminderBanner } from './components/AlbumSaveReminderBanner';
import { AppSplashScreen } from './components/AppSplashScreen';
import { BulkNotepadImportModal } from './components/BulkNotepadImportModal';
import { ChecklistView } from './components/ChecklistView';
import { ClipboardBackupModal } from './components/ClipboardBackupModal';
import { ColleagueMergeModal } from './components/ColleagueMergeModal';
import { ComplianceTeamView } from './components/ComplianceTeamView';
import { ConfirmModal } from './components/ConfirmModal';
import { DictionaryModal } from './components/DictionaryModal';
import {
  BatchOptimizedImageResult,
  Dt2BwBatchOptimizerModal,
} from './components/Dt2BwBatchOptimizerModal';
import { ExcelCarryOverModal } from './components/ExcelCarryOverModal';
import { ExcelLibraryView } from './components/ExcelLibraryView';
import { FactoryTourView } from './components/FactoryTourView';
import { FindingRowCard } from './components/FindingRowCard';
import { GoogleDriveSyncBadge } from './components/GoogleDriveSyncBadge';
import { ImageCropModal, ImageCropResult } from './components/ImageCropModal';
import { ImagePreviewModal } from './components/ImagePreviewModal';
import { OfflineIndicator } from './components/OfflineIndicator';
import { PhotoStagingTray } from './components/PhotoStagingTray';
import { PWAInstallButton } from './components/PWAInstallButton';
import { ExportResult } from './components/quick/DownloadStep';
import { QuickReportView } from './components/quick/QuickReportView';
import { SpreadsheetPreview } from './components/SpreadsheetPreview';
import { TechnicalDetails } from './components/TechnicalDetails';
import { collectAllDriveFileIds, useGoogleDriveSync } from './hooks/useGoogleDriveSync';
import { createDefaultChecklist } from './data/checklistDefaults';
import {
  DT1_EVAC_MAP_IMAGE_URL,
  DT1_ZONE_GROUPS,
  DT1_ZONES,
  findLegacyAreaMismatches,
  isTightenedFactoryZones,
  resolveFactoryZoneMatch,
} from './data/factoryZones';
import {
  createId,
  createInitialDraft,
  FACTORY_OPTIONS,
  getAreaPresetsForFactory,
  getDefaultReportLayoutModeForFactory,
  getEffectiveDt2PhotoOrientation,
  getEffectiveDt2Sheet2OrderMode,
  getEffectiveReportLayoutMode,
  getFactoryOption,
  isDt2LayoutMode,
  REPORT_LAYOUT_OPTIONS,
} from './data/presets';
import { getComplianceGroupForFactory } from './data/complianceProfiles';
import {
  ComplianceFactoryProfile,
  ComplianceGroupId,
  ComplianceStateMap,
} from './types/compliance';
import { ComplianceDictionary } from './types/dictionary';
import {
  countComplianceMatchesInDraft,
  extractComplianceTasksFromDrafts,
} from './utils/complianceClassifier';
import { loadComplianceState, saveComplianceState } from './utils/complianceStorage';
import {
  ActiveViewTab,
  ChecklistItem,
  CroppedImage,
  Dt2Sheet2OrderMode,
  FindingRow,
  InspectionReportDraft,
  PhotoContributor,
  ReportLayoutMode,
  ReportSection,
  StagingPhoto,
  TourPendingComposer,
} from './types/report';
import {
  addDaysToDdMmYyyy,
  formatIsoToDdMmYyyy,
  formatIsoToSheetTabName,
  formatTimestampTime,
  getTodayIsoDate,
  incrementTrailingNumberInText,
} from './utils/dateHelpers';
import { copyReportHtmlToClipboard } from './utils/clipboardExport';
import {
  downloadInspectionExcelWithResult,
  triggerExcelDownload,
} from './utils/excelExport';
import { ParsedExcelFinding, parseFindingsFromExcelFile } from './utils/excelImport';
import {
  formatImageBatchFeedback,
  ImageBatchReport,
  PhotoSortMode,
  processImageBatch,
  sortStagingPhotos,
} from './utils/imageHelpers';
import { computeSectionMergeSpans, groupRowsByCategoryAndArea } from './utils/mergeHelpers';
import {
  CrossRowImageMode,
  CrossRowImageSource,
  CrossRowImageTarget,
  transferImageBetweenRows,
} from './utils/imageTransfer';
import {
  loadDictionaryFromStorage,
  saveDictionaryToStorage,
} from './utils/dictionaryStorage';
import { normalizeAreaName } from './utils/notepadParser';
import { getZoneToneStyleSet } from './utils/reportColors';
import {
  convertLibraryFindingsToSections,
  deleteExcelLibraryItem,
  listExcelLibraryItems,
  SavedExcelLibraryItem,
  saveCurrentDraftToLibrary,
  saveExcelFileToLibrary,
} from './utils/libraryStorage';
import {
  deletePhotoBlobFromIndexedDB,
  FactoryDraftSummary,
  listFactoryDraftSummaries,
  loadDraftFromIndexedDB,
  loadFactoryDraftFromIndexedDB,
  saveDraftToIndexedDB,
  savePhotoBlobToIndexedDB,
  writeEmergencyDraftSync,
} from './utils/storage';
import { repairDraft } from './utils/draftRepair';
import { togglePreAuditPriority, withoutBlankRows } from './utils/quickReport';
import { friendlyError, logTechnical } from './utils/techLog';
import { ExportNotice } from './utils/workbookSafety';

interface CropSession {
  target: 'row' | 'tour_composer';
  sectionId: string;
  rowId: string;
  imageSrc: string;
  imageName: string;
  sourceId?: string;
  replaceImageId?: string;
}

interface UndoEntry {
  label: string;
  draft: InspectionReportDraft;
}

const ACTIVE_TAB_STORAGE_KEY = 'factory_report_active_tab_v2';
const PREVIOUS_TAB_STORAGE_KEY = 'factory_report_active_tab_v1';

function readStoredActiveTab(): ActiveViewTab {
  try {
    const val = localStorage.getItem(ACTIVE_TAB_STORAGE_KEY);
    if (
      val === 'quick' ||
      val === 'editor' ||
      val === 'tour' ||
      val === 'preview' ||
      val === 'checklist' ||
      val === 'library' ||
      val === 'compliance'
    ) {
      return val;
    }
    // People who walk the floor with their phone keep opening on that screen
    if (localStorage.getItem(PREVIOUS_TAB_STORAGE_KEY) === 'tour') return 'tour';
  } catch {
    // ignore storage access issues
  }
  return 'quick';
}

function createDefaultTourComposer(firstSectionId: string): TourPendingComposer {
  return {
    sectionId: firstSectionId,
    category: '',
    area: '',
    details: '',
    notes: '',
    autoRewrite: true,
    images: [],
    updatedAt: Date.now(),
  };
}

interface ConfirmState {
  isOpen: boolean;
  title: string;
  message: string;
  confirmLabel: string;
  danger?: boolean;
  onConfirm: () => void;
}

export default function App() {
  const [draft, setDraft] = useState<InspectionReportDraft>(() =>
    createInitialDraft(getTodayIsoDate()),
  );
  const [isLoaded, setIsLoaded] = useState(false);
  const [activeTab, setActiveTab] = useState<ActiveViewTab>(() => readStoredActiveTab());
  const [isNavDrawerOpen, setIsNavDrawerOpen] = useState(false);
  const [selectedRowId, setSelectedRowId] = useState<string | null>(null);
  const [lastSavedAt, setLastSavedAt] = useState<number | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [isExporting, setIsExporting] = useState(false);
  const [isCopyingClipboard, setIsCopyingClipboard] = useState(false);
  const [showSettingsMenu, setShowSettingsMenu] = useState(false);
  const [showMoreActionsMenu, setShowMoreActionsMenu] = useState(false);
  const [factorySummaries, setFactorySummaries] = useState<FactoryDraftSummary[]>([]);
  const [complianceState, setComplianceState] = useState<ComplianceStateMap>(() =>
    loadComplianceState(),
  );
  const [activeComplianceGroupId, setActiveComplianceGroupId] = useState<ComplianceGroupId>('DT2');
  const [savedFactoryDrafts, setSavedFactoryDrafts] = useState<
    Record<string, InspectionReportDraft | null>
  >({});
  const [libraryItems, setLibraryItems] = useState<SavedExcelLibraryItem[]>([]);
  const [isLibraryLoading, setIsLibraryLoading] = useState(true);
  const [isSavingLibrary, setIsSavingLibrary] = useState(false);
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    try {
      return localStorage.getItem('factory_report_theme_v1') === 'dark' ? 'dark' : 'light';
    } catch {
      return 'light';
    }
  });
  const [cropSession, setCropSession] = useState<CropSession | null>(null);
  const [inspectSession, setInspectSession] = useState<{
    sectionId: string;
    row: FindingRow;
    initialIndex: number;
  } | null>(null);
  const [isBulkImportOpen, setIsBulkImportOpen] = useState(false);
  const [isCarryOverOpen, setIsCarryOverOpen] = useState(false);
  const [isColleagueMergeOpen, setIsColleagueMergeOpen] = useState(false);
  const [isDictionaryOpen, setIsDictionaryOpen] = useState(false);
  const [isClipboardBackupOpen, setIsClipboardBackupOpen] = useState(false);
  const [isBatchBwModalOpen, setIsBatchBwModalOpen] = useState(false);
  const [bwPreviewRequestToken, setBwPreviewRequestToken] = useState(0);
  const [isEvacMapOpen, setIsEvacMapOpen] = useState(false);
  const [areaFilter, setAreaFilter] = useState<string>('__all__');
  const [pinnedFilterRowIds, setPinnedFilterRowIds] = useState<Set<string>>(
    () => new Set(),
  );
  const changeAreaFilter = useCallback((nextFilter: string) => {
    setAreaFilter(nextFilter);
    setPinnedFilterRowIds((prev) => (prev.size === 0 ? prev : new Set()));
  }, []);
  const [undoStack, setUndoStack] = useState<UndoEntry[]>([]);
  const [toastCanUndo, setToastCanUndo] = useState(false);
  const [bulkFillSectionId, setBulkFillSectionId] = useState<string | null>(null);
  const [bulkFillCategory, setBulkFillCategory] = useState<string>('__all__');
  const [bulkFillOwner, setBulkFillOwner] = useState<string>('');
  const [bulkFillDueDate, setBulkFillDueDate] = useState<string>('');
  const [bulkFillOnlyEmpty, setBulkFillOnlyEmpty] = useState<boolean>(true);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    try {
      localStorage.setItem('factory_report_theme_v1', theme);
    } catch {
      // ignore storage failure
    }
  }, [theme]);

  useEffect(() => {
    try {
      localStorage.setItem(ACTIVE_TAB_STORAGE_KEY, activeTab);
    } catch {
      // ignore storage failure
    }
  }, [activeTab]);

  useEffect(() => {
    saveComplianceState(complianceState);
  }, [complianceState]);

  // Load saved drafts for all factories so DT2 Compliance merges DT2 (A) & DT2 (B) automatically
  useEffect(() => {
    if (!isLoaded) return;
    let cancelled = false;
    const loadAllFactoryDrafts = async () => {
      const entries = await Promise.all(
        FACTORY_OPTIONS.map(async (f) => {
          const loaded = await loadFactoryDraftFromIndexedDB(f.id);
          return [f.id, loaded] as const;
        }),
      );
      if (cancelled) return;
      const map: Record<string, InspectionReportDraft | null> = {};
      for (const [id, d] of entries) map[id] = d;
      setSavedFactoryDrafts(map);
    };
    void loadAllFactoryDrafts();
    return () => {
      cancelled = true;
    };
  }, [isLoaded, activeTab, draft.factoryId]);

  const handleUpdateComplianceProfile = useCallback(
    (
      groupId: ComplianceGroupId,
      updater: (prev: ComplianceFactoryProfile) => ComplianceFactoryProfile,
    ) => {
      setComplianceState((prev) => ({
        ...prev,
        [groupId]: updater(prev[groupId]),
      }));
    },
    [],
  );

  // Merge live in-memory draft on top of saved IndexedDB drafts for instant zero-lag updates
  const liveFactoryDraftsById = useMemo(() => {
    const activeFacId = draft.factoryId ?? FACTORY_OPTIONS[0].id;
    return {
      ...savedFactoryDrafts,
      [activeFacId]: draft,
    };
  }, [savedFactoryDrafts, draft]);

  const currentFactoryComplianceGroup = getComplianceGroupForFactory(draft.factoryId);
  const currentDraftComplianceMatchCount = useMemo(
    () =>
      countComplianceMatchesInDraft(
        draft,
        complianceState[currentFactoryComplianceGroup],
      ),
    [draft, complianceState, currentFactoryComplianceGroup],
  );

  const activeCompliancePendingCount = useMemo(() => {
    const prof = complianceState[activeComplianceGroupId];
    const entries = prof.factoryIds
      .map((facId) => ({ factoryId: facId, draft: liveFactoryDraftsById[facId] ?? null }))
      .filter((e): e is { factoryId: string; draft: InspectionReportDraft } => Boolean(e.draft));
    const auto = extractComplianceTasksFromDrafts(entries, prof);
    const pendingAuto = auto.filter((t) => !t.done).length;
    const pendingManual = prof.manualTasks.filter((t) => !t.done).length;
    return pendingAuto + pendingManual;
  }, [complianceState, activeComplianceGroupId, liveFactoryDraftsById]);

  const [autoCascadeCategory, setAutoCascadeCategory] = useState(true);
  const [dictionary, setDictionary] = useState<ComplianceDictionary>(() =>
    loadDictionaryFromStorage(),
  );
  const [uploadProgress, setUploadProgress] = useState<{ done: number; total: number } | null>(
    null,
  );
  const [failedPhotoFiles, setFailedPhotoFiles] = useState<File[]>([]);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [confirmState, setConfirmState] = useState<ConfirmState>({
    isOpen: false,
    title: '',
    message: '',
    confirmLabel: 'Xác nhận',
    onConfirm: () => {},
  });

  const jsonInputRef = useRef<HTMLInputElement | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const latestDraftRef = useRef<InspectionReportDraft>(draft);
  latestDraftRef.current = draft;
  const areaFilterRef = useRef<string>(areaFilter);
  areaFilterRef.current = areaFilter;
  const autoCascadeCategoryRef = useRef<boolean>(autoCascadeCategory);
  autoCascadeCategoryRef.current = autoCascadeCategory;

  const showToast = useCallback((msg: string, options?: { canUndo?: boolean; durationMs?: number }) => {
    setToastMessage(msg);
    setToastCanUndo(Boolean(options?.canUndo));
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
    const ms = options?.durationMs ?? (options?.canUndo ? 5200 : 3600);
    toastTimerRef.current = window.setTimeout(() => {
      setToastMessage(null);
      setToastCanUndo(false);
    }, ms);
  }, []);

  const pushUndo = useCallback((label: string, snapshot: InspectionReportDraft) => {
    setUndoStack((prev) => [{ label, draft: snapshot }, ...prev].slice(0, 15));
  }, []);

  const flushDraftNow = useCallback(
    (
      targetDraft: InspectionReportDraft,
      options?: { forceFactorySnapshot?: boolean },
    ) => {
      const payload: InspectionReportDraft = {
        ...targetDraft,
        updatedAt: Date.now(),
      };
      writeEmergencyDraftSync(payload);
      saveDraftToIndexedDB(payload, {
        skipEmergencySync: true,
        forceFactorySnapshot: options?.forceFactorySnapshot,
      })
        .then(() => {
          setLastSavedAt(payload.updatedAt);
          setSaveError(null);
        })
        .catch((err) => {
          logTechnical('Lưu báo cáo', err);
          setSaveError('Chưa lưu được trên máy này');
        });
    },
    [],
  );

  const driveSync = useGoogleDriveSync({
    draft,
    setDraft,
    isLoaded,
    flushDraftNow,
    onNotify: showToast,
  });
  const driveSyncRef = useRef(driveSync);
  driveSyncRef.current = driveSync;

  const collectRemovedDriveIds = useCallback(
    (before: InspectionReportDraft, after: InspectionReportDraft): string[] => {
      const beforeIds = collectAllDriveFileIds(before);
      const afterIds = collectAllDriveFileIds(after);
      const removed: string[] = [];
      beforeIds.forEach((id) => {
        if (!afterIds.has(id)) removed.push(id);
      });
      return removed;
    },
    [],
  );

  const handleUndo = useCallback(() => {
    setUndoStack((prev) => {
      if (prev.length === 0) return prev;
      const [latest, ...rest] = prev;
      const restoredIds = Array.from(collectAllDriveFileIds(latest.draft));
      const alreadyDeletedOnDrive = new Set(
        driveSync.unqueuePhotoDeletions(restoredIds),
      );
      const restoredDraft: InspectionReportDraft =
        alreadyDeletedOnDrive.size > 0
          ? {
              ...latest.draft,
              sections: latest.draft.sections.map((s) => ({
                ...s,
                rows: s.rows.map((r) => ({
                  ...r,
                  images: r.images.map((im) =>
                    im.driveFileId && alreadyDeletedOnDrive.has(im.driveFileId)
                      ? { ...im, driveFileId: undefined, driveUploadedAt: undefined }
                      : im,
                  ),
                })),
              })),
              stagingPhotos: latest.draft.stagingPhotos.map((st) =>
                st.driveFileId && alreadyDeletedOnDrive.has(st.driveFileId)
                  ? { ...st, driveFileId: undefined, driveUploadedAt: undefined }
                  : st,
              ),
            }
          : latest.draft;
      setDraft(restoredDraft);
      flushDraftNow(restoredDraft);
      showToast(`Đã hoàn tác: ${latest.label}`, { durationMs: 2600 });
      return rest;
    });
  }, [driveSync, flushDraftNow, showToast]);

  /** One path for every edit in the quick report: undo step, cloud clean-up, then the change. */
  const handleQuickApply = useCallback(
    (
      label: string | null,
      update: (current: InspectionReportDraft) => InspectionReportDraft,
    ) => {
      const before = latestDraftRef.current;
      const after = update(before);
      if (after === before) return;
      if (label) pushUndo(label, before);
      const removedDriveIds = collectRemovedDriveIds(before, after);
      if (removedDriveIds.length > 0) {
        driveSyncRef.current.queuePhotoDeletions(removedDriveIds);
      }
      latestDraftRef.current = after;
      setDraft(after);
    },
    [collectRemovedDriveIds, pushUndo],
  );

  const handleUpdateDictionary = useCallback((next: ComplianceDictionary) => {
    setDictionary(next);
    saveDictionaryToStorage(next);
  }, []);

  const handleSaveRowToDictionary = useCallback(
    (details: string, category: string, area: string) => {
      const cleanDetails = details.trim();
      if (!cleanDetails) return;
      const cleanCat = category.trim();
      const cleanArea = area.trim();

      setDictionary((prev) => {
        const nextTemplates = prev.detailTemplates.includes(cleanDetails)
          ? prev.detailTemplates
          : [cleanDetails, ...prev.detailTemplates];
        const nextAreas =
          cleanArea && !prev.areas.includes(cleanArea)
            ? [...prev.areas, cleanArea]
            : prev.areas;
        const nextCats =
          cleanCat && !prev.categories.includes(cleanCat)
            ? [...prev.categories, cleanCat]
            : prev.categories;
        const nextDict: ComplianceDictionary = {
          ...prev,
          detailTemplates: nextTemplates,
          areas: nextAreas,
          categories: nextCats,
        };
        saveDictionaryToStorage(nextDict);
        return nextDict;
      });
      showToast('Đã lưu mẫu câu');
    },
    [showToast],
  );

  const handleLearnCategory = useCallback(
    (categoryName: string) => {
      const clean = categoryName.trim();
      if (!clean) return;
      setDictionary((prev) => {
        if (prev.categories.some((c) => c.toLowerCase() === clean.toLowerCase())) {
          return prev;
        }
        const nextDict: ComplianceDictionary = {
          ...prev,
          categories: [...prev.categories, clean],
        };
        saveDictionaryToStorage(nextDict);
        showToast(`Đã thêm Phân loại mới: "${clean}"`);
        return nextDict;
      });
    },
    [showToast],
  );

  const handleLearnArea = useCallback(
    (areaName: string) => {
      const clean = areaName.trim();
      if (!clean) return;
      setDictionary((prev) => {
        const exists =
          prev.areas.some((a) => a.toLowerCase() === clean.toLowerCase()) ||
          prev.areaAliases.some(
            (al) => al.normalizedArea.toLowerCase() === clean.toLowerCase(),
          );
        if (exists) return prev;
        const nextDict: ComplianceDictionary = {
          ...prev,
          areas: [...prev.areas, clean],
        };
        saveDictionaryToStorage(nextDict);
        showToast(`Đã thêm Khu vực mới: "${clean}"`);
        return nextDict;
      });
    },
    [showToast],
  );

  const refreshLibrary = useCallback(async () => {
    try {
      const items = await listExcelLibraryItems();
      setLibraryItems(items);
    } finally {
      setIsLibraryLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshLibrary();
  }, [refreshLibrary]);

  // Close navigation drawer on Escape key
  useEffect(() => {
    if (!isNavDrawerOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsNavDrawerOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isNavDrawerOpen]);

  // Load persisted draft from IndexedDB on mount
  useEffect(() => {
    let active = true;
    loadDraftFromIndexedDB().then((saved) => {
      if (!active) return;
      const legacySaved = saved as (InspectionReportDraft & { isSample?: boolean }) | null;
      if (legacySaved && !legacySaved.isSample) {
        const { isSample: _removedSampleFlag, ...cleanSaved } = legacySaved;
        const normalizedSaved: InspectionReportDraft = {
          ...cleanSaved,
          sections: cleanSaved.sections.map((sec) => ({
            ...sec,
            rows: sec.rows.map((r) => ({
              ...r,
              category: r.category === 'Hành chính' ? 'Hành Chánh' : r.category,
            })),
          })),
        };
        setDraft(normalizedSaved);
        setLastSavedAt(cleanSaved.updatedAt);
        const firstRow = normalizedSaved.sections[0]?.rows[0];
        if (firstRow) setSelectedRowId(firstRow.id);
      } else {
        const initial = createInitialDraft(getTodayIsoDate());
        setDraft(initial);
        setSelectedRowId(null);
      }
      setIsLoaded(true);
    });
    return () => {
      active = false;
    };
  }, []);

  // Debounced auto-save + immediate synchronous/IndexedDB flush when iOS Safari backgrounds/locks screen
  useEffect(() => {
    if (!isLoaded) return;
    const timer = window.setTimeout(() => {
      flushDraftNow(draft);
    }, 700);
    return () => window.clearTimeout(timer);
  }, [draft, isLoaded, flushDraftNow]);

  useEffect(() => {
    if (!isLoaded) return;
    const flushOnHide = () => {
      flushDraftNow(latestDraftRef.current, { forceFactorySnapshot: true });
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        flushOnHide();
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('pagehide', flushOnHide);
    window.addEventListener('blur', flushOnHide);
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('pagehide', flushOnHide);
      window.removeEventListener('blur', flushOnHide);
    };
  }, [isLoaded, flushDraftNow]);

  // Global Ctrl+Z / Cmd+Z Undo shortcut when not typing inside form fields or modals
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== 'z' || e.shiftKey) return;
      if (
        cropSession ||
        inspectSession ||
        isBulkImportOpen ||
        isCarryOverOpen ||
        isColleagueMergeOpen ||
        isDictionaryOpen ||
        isClipboardBackupOpen ||
        confirmState.isOpen
      ) {
        return;
      }
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        target?.isContentEditable
      ) {
        return;
      }
      if (undoStack.length > 0) {
        e.preventDefault();
        handleUndo();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    undoStack.length,
    handleUndo,
    cropSession,
    inspectSession,
    isBulkImportOpen,
    isCarryOverOpen,
    isColleagueMergeOpen,
    isDictionaryOpen,
    isClipboardBackupOpen,
    confirmState.isOpen,
  ]);

  // Batch photo ingestion (supports 70+ .heic/.webp/.jpg/.png files smoothly)
  const handleStageFiles = useCallback(
    async (
      files: FileList | File[],
      options?: { contributor?: PhotoContributor; preserveOrder?: boolean },
    ): Promise<StagingPhoto[]> => {
      const fileArray = Array.from(files);
      if (fileArray.length === 0) return [];

      setUploadProgress({ done: 0, total: fileArray.length });
      let batchReport: ImageBatchReport | null = null;
      const converted = await processImageBatch(
        fileArray,
        (done, total) => {
          setUploadProgress({ done, total });
        },
        (report) => {
          batchReport = report;
        },
        options,
      );
      setUploadProgress(null);

      setFailedPhotoFiles((batchReport as ImageBatchReport | null)?.retryFiles ?? []);

      if (converted.length > 0) {
        const current = latestDraftRef.current;
        const next: InspectionReportDraft = {
          ...current,
          stagingPhotos: [...current.stagingPhotos, ...converted],
        };
        latestDraftRef.current = next;
        setDraft(next);
        flushDraftNow(next);
      }

      const feedback = batchReport
        ? formatImageBatchFeedback(batchReport, 'Khay ảnh')
        : converted.length > 0
          ? { message: `Đã thêm ${converted.length} ảnh vào Khay ảnh`, hasIssues: false }
          : null;

      // The quick report shows the count and any photo it could not open right on the page
      if (feedback && activeTab !== 'quick') {
        showToast(feedback.message, {
          durationMs: feedback.hasIssues ? 6000 : 3600,
        });
      }

      return converted;
    },
    [showToast, flushDraftNow, activeTab],
  );

  const handleSortStagingPhotos = useCallback((mode: PhotoSortMode) => {
    setDraft((prev) => ({
      ...prev,
      stagingPhotos: sortStagingPhotos(prev.stagingPhotos, mode),
    }));
  }, []);

  const handleMoveStagingPhoto = useCallback((index: number, dir: -1 | 1) => {
    setDraft((prev) => {
      const next = [...prev.stagingPhotos];
      const target = index + dir;
      if (target < 0 || target >= next.length) return prev;
      const [moved] = next.splice(index, 1);
      next.splice(target, 0, moved);
      return { ...prev, stagingPhotos: next };
    });
  }, []);

  const handleReorderStagingPhoto = useCallback(
    (fromIndex: number, toIndex: number, mode: 'insert' | 'swap') => {
      setDraft((prev) => {
        const len = prev.stagingPhotos.length;
        if (
          fromIndex === toIndex ||
          fromIndex < 0 ||
          fromIndex >= len ||
          toIndex < 0 ||
          toIndex >= len
        ) {
          return prev;
        }
        const next = [...prev.stagingPhotos];
        if (mode === 'swap') {
          const temp = next[fromIndex];
          next[fromIndex] = next[toIndex];
          next[toIndex] = temp;
        } else {
          const [moved] = next.splice(fromIndex, 1);
          next.splice(toIndex, 0, moved);
        }
        return { ...prev, stagingPhotos: next };
      });
    },
    [],
  );

  const handleDeleteAllIssues = useCallback(() => {
    setConfirmState({
      isOpen: true,
      title: 'Xóa tất cả dòng lỗi?',
      message:
        'Ảnh trong Khay ảnh và Danh mục kiểm tra vẫn được giữ nguyên.',
      confirmLabel: 'Xóa tất cả lỗi',
      danger: true,
      onConfirm: () => {
        const prevSnapshot = latestDraftRef.current;
        pushUndo('Xóa tất cả dòng lỗi', prevSnapshot);
        const nextDraft: InspectionReportDraft = {
          ...prevSnapshot,
          sections:
            prevSnapshot.sections.length > 0
              ? [{ ...prevSnapshot.sections[0], rows: [] }]
              : [{ id: createId('sec'), title: 'LỖI MỚI', rows: [] }],
        };
        const removedDriveIds = collectRemovedDriveIds(prevSnapshot, nextDraft);
        if (removedDriveIds.length > 0) {
          driveSync.queuePhotoDeletions(removedDriveIds);
        }
        setDraft(nextDraft);
        flushDraftNow(nextDraft);
        setSelectedRowId(null);
        setConfirmState((prev) => ({ ...prev, isOpen: false }));
        showToast('Đã xóa tất cả dòng lỗi', { canUndo: true });
      },
    });
  }, [collectRemovedDriveIds, driveSync, pushUndo, flushDraftNow, showToast]);

  const handleBulkImportRows = useCallback(
    (
      targetSectionId: string,
      rows: FindingRow[],
      replaceExisting: boolean,
      checklistItems: ChecklistItem[] = [],
    ) => {
      if (rows.length === 0 && checklistItems.length === 0) return;
      pushUndo('Nhập ghi chú', latestDraftRef.current);
      setDraft((prev) => {
        let nextSections = prev.sections;
        if (rows.length > 0) {
          const hasTarget = prev.sections.some((s) => s.id === targetSectionId);
          nextSections = !hasTarget
            ? [
                ...prev.sections,
                { id: createId('sec'), title: 'LỖI MỚI', rows },
              ]
            : prev.sections.map((s) =>
                s.id === targetSectionId
                  ? { ...s, rows: replaceExisting ? rows : [...s.rows, ...rows] }
                  : s,
              );
        }
        const nextChecklist =
          checklistItems.length > 0
            ? [...checklistItems, ...prev.checklist]
            : prev.checklist;

        const next: InspectionReportDraft = {
          ...prev,
          sections: nextSections,
          checklist: nextChecklist,
        };
        flushDraftNow(next);
        return next;
      });
      if (rows.length > 0) {
        setSelectedRowId(rows[0].id);
      }
      if (rows.length > 0 && checklistItems.length > 0) {
        showToast(`Đã thêm ${rows.length} lỗi và ${checklistItems.length} mục kiểm tra`, { canUndo: true });
      } else if (checklistItems.length > 0) {
        showToast(`Đã thêm ${checklistItems.length} mục vào Danh mục kiểm tra`, { canUndo: true });
      } else {
        showToast(`Đã thêm ${rows.length} lỗi`, { canUndo: true });
      }
    },
    [showToast, flushDraftNow, pushUndo],
  );

  const handleImportCarryOverRows = useCallback(
    (
      targetMode: { type: 'existing'; sectionId: string } | { type: 'new_carryover' },
      rows: FindingRow[],
    ) => {
      if (rows.length === 0) return;
      pushUndo('Thêm lỗi tồn đọng', latestDraftRef.current);
      setDraft((prev) => {
        let nextSections: ReportSection[];
        if (targetMode.type === 'new_carryover') {
          nextSections = [
            ...prev.sections,
            { id: createId('sec'), title: 'LỖI TỒN ĐỌNG', rows },
          ];
        } else {
          nextSections = prev.sections.map((s) =>
            s.id === targetMode.sectionId ? { ...s, rows: [...s.rows, ...rows] } : s,
          );
        }
        const next: InspectionReportDraft = {
          ...prev,
          sections: nextSections,
        };
        flushDraftNow(next);
        return next;
      });
      setSelectedRowId(rows[0].id);
      showToast(`Đã thêm ${rows.length} lỗi tồn đọng`, { canUndo: true });
    },
    [flushDraftNow, pushUndo, showToast],
  );

  const activeTourComposer: TourPendingComposer = useMemo(() => {
    const firstSecId = draft.sections[0]?.id ?? '';
    const existing = draft.tourComposer;
    if (!existing) return createDefaultTourComposer(firstSecId);
    const hasSection = draft.sections.some((s) => s.id === existing.sectionId);
    return hasSection ? existing : { ...existing, sectionId: firstSecId };
  }, [draft.sections, draft.tourComposer]);

  const handleUpdateTourComposer = useCallback(
    (
      updater: (prev: TourPendingComposer) => TourPendingComposer,
      immediateSave = false,
    ) => {
      const prevSnapshot = latestDraftRef.current;
      const firstSecId = prevSnapshot.sections[0]?.id ?? '';
      const base = prevSnapshot.tourComposer ?? createDefaultTourComposer(firstSecId);
      const updated = updater(base);
      const nextDraft: InspectionReportDraft = {
        ...prevSnapshot,
        tourComposer: updated,
      };
      const removedDriveIds = collectRemovedDriveIds(prevSnapshot, nextDraft);
      if (removedDriveIds.length > 0) {
        driveSync.queuePhotoDeletions(removedDriveIds);
      }
      setDraft(nextDraft);
      if (immediateSave) {
        flushDraftNow(nextDraft);
      }
    },
    [collectRemovedDriveIds, driveSync, flushDraftNow],
  );

  const handleCommitTourFinding = useCallback(
    (sectionId: string, row: FindingRow, stagedSourcePhotos: StagingPhoto[]) => {
      setDraft((prev) => {
        const hasSec = prev.sections.some((s) => s.id === sectionId);
        const targetSecId = hasSec ? sectionId : prev.sections[0]?.id;
        const nextSections = targetSecId
          ? prev.sections.map((s) =>
              s.id === targetSecId ? { ...s, rows: [...s.rows, row] } : s,
            )
          : [{ id: createId('sec'), title: 'LỖI MỚI', rows: [row] }];

        const prevComposer =
          prev.tourComposer ?? createDefaultTourComposer(nextSections[0]?.id ?? '');

        const next: InspectionReportDraft = {
          ...prev,
          sections: nextSections,
          stagingPhotos:
            stagedSourcePhotos.length > 0
              ? [...prev.stagingPhotos, ...stagedSourcePhotos]
              : prev.stagingPhotos,
          tourComposer: {
            ...prevComposer,
            details: '',
            notes: '',
            images: [],
            updatedAt: Date.now(),
          },
        };
        flushDraftNow(next);
        return next;
      });
      setSelectedRowId(row.id);
      showToast('Đã lưu lỗi & ảnh — an toàn khóa màn hình');
    },
    [flushDraftNow, showToast],
  );

  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      const imageFiles: File[] = [];
      for (const item of Array.from(items)) {
        if (item.type.startsWith('image/')) {
          const f = item.getAsFile();
          if (f) imageFiles.push(f);
        }
      }
      if (imageFiles.length > 0) {
        e.preventDefault();
        void handleStageFiles(imageFiles);
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [handleStageFiles]);

  // Usage counts per staging photo
  const photoUsageCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const sec of draft.sections) {
      for (const row of sec.rows) {
        for (const img of row.images) {
          if (img.sourceId) {
            counts[img.sourceId] = (counts[img.sourceId] ?? 0) + 1;
          }
        }
      }
    }
    return counts;
  }, [draft.sections]);

  const totalFindings = useMemo(
    () => draft.sections.reduce((acc, s) => acc + s.rows.length, 0),
    [draft.sections],
  );

  const totalPhotosAttached = useMemo(
    () =>
      draft.sections.reduce(
        (acc, s) => acc + s.rows.reduce((rAcc, r) => rAcc + r.images.length, 0),
        0,
      ),
    [draft.sections],
  );

  // Locate selected row's sectionId
  const selectedTarget = useMemo(() => {
    if (selectedRowId) {
      for (const sec of draft.sections) {
        const found = sec.rows.find((r) => r.id === selectedRowId);
        if (found) return { sectionId: sec.id, row: found };
      }
    }
    const firstSec = draft.sections[0];
    const firstRow = firstSec?.rows[0];
    if (firstSec && firstRow) {
      return { sectionId: firstSec.id, row: firstRow };
    }
    return null;
  }, [draft.sections, selectedRowId]);
  const selectedTargetRef = useRef(selectedTarget);
  selectedTargetRef.current = selectedTarget;

  // Section operations
  const handleAddSection = () => {
    const newRowId = createId('row');
    const newSec: ReportSection = {
      id: createId('sec'),
      title: 'LỖI TỒN ĐỌNG',
      rows: [
        {
          id: newRowId,
          category: '',
          area: '',
          details: '',
          owner: '',
          dueDate: '',
          images: [],
          notes: '',
        },
      ],
    };
    setDraft((prev) => ({ ...prev, sections: [...prev.sections, newSec] }));
    setSelectedRowId(newRowId);
  };

  const handleUpdateSectionTitle = (sectionId: string, title: string) => {
    setDraft((prev) => ({
      ...prev,
      sections: prev.sections.map((s) => (s.id === sectionId ? { ...s, title } : s)),
    }));
  };

  const handleMoveSection = (secIdx: number, dir: -1 | 1) => {
    setDraft((prev) => {
      const next = [...prev.sections];
      const targetIdx = secIdx + dir;
      if (targetIdx < 0 || targetIdx >= next.length) return prev;
      const [moved] = next.splice(secIdx, 1);
      next.splice(targetIdx, 0, moved);
      return { ...prev, sections: next };
    });
  };

  const handleDeleteSection = (sectionId: string) => {
    const sec = draft.sections.find((s) => s.id === sectionId);
    if (!sec) return;
    setConfirmState({
      isOpen: true,
      title: 'Xóa mục kiểm tra',
      message: `Bạn có chắc muốn xóa mục "${sec.title || 'Chưa đặt tên'}" cùng ${sec.rows.length} dòng lỗi bên trong?`,
      confirmLabel: 'Xóa mục',
      danger: true,
      onConfirm: () => {
        const prevSnapshot = latestDraftRef.current;
        pushUndo(`Xóa mục "${sec.title || 'Mục'}"`, prevSnapshot);
        const nextDraft: InspectionReportDraft = {
          ...prevSnapshot,
          sections: prevSnapshot.sections.filter((s) => s.id !== sectionId),
        };
        const removedDriveIds = collectRemovedDriveIds(prevSnapshot, nextDraft);
        if (removedDriveIds.length > 0) {
          driveSync.queuePhotoDeletions(removedDriveIds);
        }
        setDraft(nextDraft);
        setConfirmState((prev) => ({ ...prev, isOpen: false }));
        showToast(`Đã xóa mục "${sec.title || 'Mục'}"`, { canUndo: true });
      },
    });
  };

  const handleGroupSectionRows = (sectionId: string) => {
    pushUndo('Gom các lỗi cùng Khu vực', latestDraftRef.current);
    setDraft((prev) => ({
      ...prev,
      sections: prev.sections.map((s) =>
        s.id === sectionId ? { ...s, rows: groupRowsByCategoryAndArea(s.rows) } : s,
      ),
    }));
    showToast('Đã sắp xếp các lỗi cùng Khu vực đứng cạnh nhau để gộp ô & tô màu gọn gàng', {
      canUndo: true,
    });
  };

  const handleApplyBulkSectionFill = (sectionId: string) => {
    const cleanOwner = bulkFillOwner.trim();
    const cleanDue = bulkFillDueDate.trim();
    if (!cleanOwner && !cleanDue) {
      showToast('Hãy nhập Người thực hiện hoặc Ngày hoàn thành cần điền');
      return;
    }

    let updatedCount = 0;
    pushUndo('Điền nhanh người và ngày', latestDraftRef.current);
    setDraft((prev) => ({
      ...prev,
      sections: prev.sections.map((s) => {
        if (s.id !== sectionId) return s;
        return {
          ...s,
          rows: s.rows.map((r) => {
            const matchesCat =
              bulkFillCategory === '__all__' ||
              r.category.trim().toLowerCase() === bulkFillCategory.trim().toLowerCase();
            if (!matchesCat) return r;

            const nextOwner =
              cleanOwner && (!bulkFillOnlyEmpty || !r.owner.trim())
                ? cleanOwner
                : r.owner;
            const nextDue =
              cleanDue && (!bulkFillOnlyEmpty || !r.dueDate.trim())
                ? cleanDue
                : r.dueDate;
            if (nextOwner !== r.owner || nextDue !== r.dueDate) {
              updatedCount += 1;
              return { ...r, owner: nextOwner, dueDate: nextDue };
            }
            return r;
          }),
        };
      }),
    }));
    setBulkFillSectionId(null);
    showToast(
      updatedCount > 0
        ? `Đã điền cho ${updatedCount} dòng lỗi`
        : 'Không có dòng phù hợp để cập nhật (thử bỏ chọn "Chỉ điền ô trống")',
      { canUndo: updatedCount > 0 },
    );
  };

  // Finding row operations
  const handleAddRowToSection = (sectionId: string) => {
    const targetSection = draft.sections.find((s) => s.id === sectionId);
    const lastRowCategory =
      autoCascadeCategory && targetSection && targetSection.rows.length > 0
        ? targetSection.rows[targetSection.rows.length - 1].category
        : '';

    const prefillArea =
      areaFilter !== '__all__' && areaFilter !== '__empty__' ? areaFilter : '';

    const newRow: FindingRow = {
      id: createId('row'),
      category: lastRowCategory,
      area: prefillArea,
      details: '',
      owner: '',
      dueDate: '',
      images: [],
      notes: '',
    };
    setDraft((prev) => ({
      ...prev,
      sections: prev.sections.map((s) =>
        s.id === sectionId ? { ...s, rows: [...s.rows, newRow] } : s,
      ),
    }));
    setSelectedRowId(newRow.id);
  };

  const handleUpdateRow = useCallback(
    (sectionId: string, rowId: string, patch: Partial<FindingRow>) => {
      if (areaFilterRef.current !== '__all__' && 'area' in patch) {
        setPinnedFilterRowIds((prev) => {
          if (prev.has(rowId)) return prev;
          const next = new Set(prev);
          next.add(rowId);
          return next;
        });
      }
      setDraft((prev) => ({
        ...prev,
        sections: prev.sections.map((s) =>
          s.id === sectionId
            ? {
                ...s,
                rows: s.rows.map((r) => (r.id === rowId ? { ...r, ...patch } : r)),
              }
            : s,
        ),
      }));
    },
    [],
  );

  const handleCommitRowCategory = useCallback(
    (sectionId: string, rowId: string, categoryValue: string) => {
      const cleanCategory = categoryValue.trim();
      if (!cleanCategory) return;

      handleLearnCategory(cleanCategory);
      const shouldCascade = autoCascadeCategoryRef.current;

      setDraft((prev) => ({
        ...prev,
        sections: prev.sections.map((s) => {
          if (s.id !== sectionId) return s;
          const startIdx = s.rows.findIndex((r) => r.id === rowId);
          if (startIdx === -1) return s;
          return {
            ...s,
            rows: s.rows.map((r, idx) => {
              if (idx === startIdx) {
                return { ...r, category: cleanCategory };
              }
              if (shouldCascade && idx > startIdx) {
                return { ...r, category: cleanCategory };
              }
              return r;
            }),
          };
        }),
      }));
    },
    [handleLearnCategory],
  );

  const handleMoveRow = useCallback(
    (sectionId: string, rowIdx: number, dir: -1 | 1) => {
      setDraft((prev) => ({
        ...prev,
        sections: prev.sections.map((s) => {
          if (s.id !== sectionId) return s;
          const nextRows = [...s.rows];
          const targetIdx = rowIdx + dir;
          if (targetIdx < 0 || targetIdx >= nextRows.length) return s;
          const [moved] = nextRows.splice(rowIdx, 1);
          nextRows.splice(targetIdx, 0, moved);
          return { ...s, rows: nextRows };
        }),
      }));
    },
    [],
  );

  const handleDuplicateRow = useCallback(
    (
      sectionId: string,
      rowIdx: number,
      mode: 'exact' | 'inc_to' | 'inc_may' | 'inc_binh',
    ) => {
      const sec = latestDraftRef.current.sections.find((s) => s.id === sectionId);
      const source = sec?.rows[rowIdx];
      if (!source) return;

      let nextDetails = source.details;
      if (mode === 'inc_to') nextDetails = incrementTrailingNumberInText(source.details, 'to');
      if (mode === 'inc_may') nextDetails = incrementTrailingNumberInText(source.details, 'may');
      if (mode === 'inc_binh') nextDetails = incrementTrailingNumberInText(source.details, 'binh');

      const cloned: FindingRow = {
        ...source,
        id: createId('row'),
        details: nextDetails,
        images: [], // Fresh row ready for new defect photos
      };

      setDraft((prev) => ({
        ...prev,
        sections: prev.sections.map((s) => {
          if (s.id !== sectionId) return s;
          const nextRows = [...s.rows];
          nextRows.splice(rowIdx + 1, 0, cloned);
          return { ...s, rows: nextRows };
        }),
      }));
      setSelectedRowId(cloned.id);
      showToast('Đã nhân bản dòng lỗi');
    },
    [showToast],
  );

  const handleDeleteRow = useCallback(
    (sectionId: string, rowId: string) => {
      const prevSnapshot = latestDraftRef.current;
      pushUndo('Xóa 1 dòng lỗi', prevSnapshot);
      const nextDraft: InspectionReportDraft = {
        ...prevSnapshot,
        sections: prevSnapshot.sections.map((s) =>
          s.id === sectionId ? { ...s, rows: s.rows.filter((r) => r.id !== rowId) } : s,
        ),
      };
      const removedDriveIds = collectRemovedDriveIds(prevSnapshot, nextDraft);
      if (removedDriveIds.length > 0) {
        driveSyncRef.current.queuePhotoDeletions(removedDriveIds);
      }
      setDraft(nextDraft);
      showToast('Đã xóa 1 dòng lỗi', { canUndo: true });
    },
    [collectRemovedDriveIds, pushUndo, showToast],
  );

  // Image attachment & Crop Modal triggers
  const openCropForStagingPhoto = useCallback(
    (sectionId: string, row: FindingRow, photo: StagingPhoto) => {
      if (row.images.length >= 3) {
        showToast('Mỗi dòng tối đa 3 ảnh minh chứng');
        return;
      }
      setCropSession({
        target: 'row',
        sectionId,
        rowId: row.id,
        imageSrc: photo.dataUrl,
        imageName: photo.name,
        sourceId: photo.id,
      });
    },
    [showToast],
  );

  const handleDropLocalFilesOnRow = useCallback(
    async (sectionId: string, row: FindingRow, files: FileList) => {
      if (row.images.length >= 3) {
        showToast('Mỗi dòng tối đa 3 ảnh minh chứng');
        return;
      }
      const staged = await handleStageFiles(files);
      if (staged.length > 0) {
        openCropForStagingPhoto(sectionId, row, staged[0]);
      }
    },
    [handleStageFiles, openCropForStagingPhoto, showToast],
  );

  const handleEditExistingCroppedImage = useCallback(
    (sectionId: string, rowId: string, img: CroppedImage) => {
      const sourcePhoto = img.sourceId
        ? latestDraftRef.current.stagingPhotos.find((p) => p.id === img.sourceId)
        : undefined;

      setCropSession({
        target: 'row',
        sectionId,
        rowId,
        imageSrc: sourcePhoto ? sourcePhoto.dataUrl : img.dataUrl,
        imageName: sourcePhoto ? sourcePhoto.name : 'Chỉnh sửa ảnh đã gắn',
        sourceId: img.sourceId,
        replaceImageId: img.id,
      });
    },
    [],
  );

  const handleEditTourComposerImage = (img: CroppedImage) => {
    const sourcePhoto = img.sourceId
      ? draft.stagingPhotos.find((p) => p.id === img.sourceId)
      : undefined;

    setCropSession({
      target: 'tour_composer',
      sectionId: '',
      rowId: '',
      imageSrc: sourcePhoto ? sourcePhoto.dataUrl : img.dataUrl,
      imageName: sourcePhoto ? sourcePhoto.name : 'Khoanh đỏ ảnh vừa chụp',
      sourceId: img.sourceId,
      replaceImageId: img.id,
    });
  };

  const handleConfirmCrop = (result: ImageCropResult) => {
    if (!cropSession) return;
    const { target, sectionId, rowId, sourceId, replaceImageId } = cropSession;
    const prevSnapshot = latestDraftRef.current;

    if (target === 'tour_composer') {
      const targetId = replaceImageId;
      if (targetId && result.blob) {
        void savePhotoBlobToIndexedDB(targetId, result.blob, result.width, result.height);
      }
      const prevComposer =
        prevSnapshot.tourComposer ?? createDefaultTourComposer(prevSnapshot.sections[0]?.id ?? '');
      const nextDraft: InspectionReportDraft = {
        ...prevSnapshot,
        tourComposer: {
          ...prevComposer,
          images: prevComposer.images.map((im) =>
            im.id === replaceImageId
              ? {
                  ...im,
                  dataUrl: result.dataUrl,
                  width: result.width,
                  height: result.height,
                  concern: undefined,
                  driveFileId: undefined,
                  driveUploadedAt: undefined,
                }
              : im,
          ),
          updatedAt: Date.now(),
        },
      };
      const removedDriveIds = collectRemovedDriveIds(prevSnapshot, nextDraft);
      if (removedDriveIds.length > 0) {
        driveSync.queuePhotoDeletions(removedDriveIds);
      }
      setDraft(nextDraft);
      flushDraftNow(nextDraft);
      setCropSession(null);
      return;
    }

    const newImgId = replaceImageId ?? createId('img');
    if (result.blob) {
      void savePhotoBlobToIndexedDB(newImgId, result.blob, result.width, result.height);
    }

    const nextDraft: InspectionReportDraft = {
      ...prevSnapshot,
      sections: prevSnapshot.sections.map((s) => {
        if (s.id !== sectionId) return s;
        return {
          ...s,
          rows: s.rows.map((r) => {
            if (r.id !== rowId) return r;
            if (replaceImageId) {
              return {
                ...r,
                images: r.images.map((im) =>
                  im.id === replaceImageId
                    ? {
                        ...im,
                        dataUrl: result.dataUrl,
                        width: result.width,
                        height: result.height,
                        concern: undefined,
                        driveFileId: undefined,
                        driveUploadedAt: undefined,
                      }
                    : im,
                ),
              };
            }
            if (r.images.length >= 3) return r;
            const added: CroppedImage = {
              id: newImgId,
              dataUrl: result.dataUrl,
              width: result.width,
              height: result.height,
              sourceId,
            };
            return { ...r, images: [...r.images, added] };
          }),
        };
      }),
    };

    const removedDriveIds = collectRemovedDriveIds(prevSnapshot, nextDraft);
    if (removedDriveIds.length > 0) {
      driveSync.queuePhotoDeletions(removedDriveIds);
    }
    setDraft(nextDraft);
    flushDraftNow(nextDraft);
    setCropSession(null);
  };

  const handleApplyBatchBwImages = useCallback(
    (
      updates: Map<string, BatchOptimizedImageResult>,
      options: { disableDuplicateExportFilter: boolean },
    ) => {
      if (updates.size === 0) return;
      const prevSnapshot = latestDraftRef.current;
      pushUndo('Làm rõ ảnh để in đen trắng', prevSnapshot);

      updates.forEach((updated, imageId) => {
        void savePhotoBlobToIndexedDB(imageId, updated.blob, updated.width, updated.height);
      });

      const nextDraft: InspectionReportDraft = {
        ...prevSnapshot,
        ...(options.disableDuplicateExportFilter ? { dt2InkSaverImages: false } : {}),
        sections: prevSnapshot.sections.map((s) => ({
          ...s,
          rows: s.rows.map((r) => ({
            ...r,
            images: r.images.map((im) => {
              const updated = updates.get(im.id);
              if (!updated) return im;
              return {
                ...im,
                dataUrl: updated.dataUrl,
                width: updated.width,
                height: updated.height,
                driveFileId: undefined,
                driveUploadedAt: undefined,
              };
            }),
          })),
        })),
      };

      setDraft(nextDraft);
      flushDraftNow(nextDraft);
      showToast(`Đã làm rõ ${updates.size} ảnh để in đen trắng`, { canUndo: true });
    },
    [flushDraftNow, pushUndo, showToast],
  );

  const handleMoveRowImage = useCallback(
    (sectionId: string, rowId: string, imgIdx: number, dir: -1 | 1) => {
      setDraft((prev) => ({
        ...prev,
        sections: prev.sections.map((s) => {
          if (s.id !== sectionId) return s;
          return {
            ...s,
            rows: s.rows.map((r) => {
              if (r.id !== rowId) return r;
              const nextImgs = [...r.images];
              const targetIdx = imgIdx + dir;
              if (targetIdx < 0 || targetIdx >= nextImgs.length) return r;
              const [moved] = nextImgs.splice(imgIdx, 1);
              nextImgs.splice(targetIdx, 0, moved);
              return { ...r, images: nextImgs };
            }),
          };
        }),
      }));
    },
    [],
  );

  const handleRemoveRowImage = useCallback(
    (sectionId: string, rowId: string, imgId: string) => {
      const prevSnapshot = latestDraftRef.current;
      pushUndo('Xóa 1 ảnh trong dòng lỗi', prevSnapshot);
      const nextDraft: InspectionReportDraft = {
        ...prevSnapshot,
        sections: prevSnapshot.sections.map((s) => {
          if (s.id !== sectionId) return s;
          return {
            ...s,
            rows: s.rows.map((r) =>
              r.id === rowId ? { ...r, images: r.images.filter((im) => im.id !== imgId) } : r,
            ),
          };
        }),
      };
      const removedDriveIds = collectRemovedDriveIds(prevSnapshot, nextDraft);
      if (removedDriveIds.length > 0) {
        driveSyncRef.current.queuePhotoDeletions(removedDriveIds);
      }
      void deletePhotoBlobFromIndexedDB(imgId);
      setDraft(nextDraft);
      showToast('Đã xóa 1 ảnh lỗi', { canUndo: true });
    },
    [collectRemovedDriveIds, pushUndo, showToast],
  );

  const handleTransferRowImage = useCallback(
    (
      mode: CrossRowImageMode,
      source: CrossRowImageSource,
      target: CrossRowImageTarget,
    ) => {
      let feedbackToast = '';
      setDraft((prev) => {
        const res = transferImageBetweenRows(prev.sections, mode, source, target);
        if (!res.changed) {
          if (res.error) {
            feedbackToast = res.error;
          }
          return prev;
        }
        if (mode === 'shift') {
          feedbackToast = 'Đã chèn ảnh và tự động đẩy thứ tự ảnh các dòng liền kề';
        } else if (mode === 'swap') {
          feedbackToast = 'Đã hoán đổi ảnh giữa 2 dòng lỗi';
        } else {
          feedbackToast = 'Đã chuyển ảnh sang dòng lỗi mới';
        }
        return { ...prev, sections: res.sections };
      });
      if (feedbackToast) {
        showToast(feedbackToast);
      }
    },
    [showToast],
  );

  const getAllRowTargets = useCallback(() => {
    const sections = latestDraftRef.current.sections;
    const list: { sectionId: string; rowId: string; label: string; imageCount: number }[] = [];
    for (const sec of sections) {
      sec.rows.forEach((r, idx) => {
        const prefix = sections.length > 1 ? `[${sec.title || 'Mục'}] ` : '';
        const areaText = r.area.trim() || 'Chưa rõ khu vực';
        const detailPreview = r.details.trim().slice(0, 32);
        list.push({
          sectionId: sec.id,
          rowId: r.id,
          label: `${prefix}#${idx + 1} · ${areaText}${detailPreview ? ` — ${detailPreview}` : ''}`,
          imageCount: r.images.length,
        });
      });
    }
    return list;
  }, []);

  // Checklist operations (Sheet 2)
  const handleUpdateChecklistItem = (id: string, patch: Partial<ChecklistItem>) => {
    setDraft((prev) => ({
      ...prev,
      checklist: prev.checklist.map((item) => (item.id === id ? { ...item, ...patch } : item)),
    }));
  };

  const handleAddChecklistItem = () => {
    const newItem: ChecklistItem = {
      id: createId('chk'),
      category: '',
      area: '',
      details: '',
      owner: '',
      dueDate: '',
      imageNote: '',
      notes: '',
      included: true,
      isPreAuditPriority: false,
    };
    setDraft((prev) => ({ ...prev, checklist: [newItem, ...prev.checklist] }));
  };

  const handleBulkSetChecklistIncluded = (ids: string[], included: boolean) => {
    const idSet = new Set(ids);
    setDraft((prev) => {
      const nextDraft: InspectionReportDraft = {
        ...prev,
        checklist: prev.checklist.map((item) =>
          idSet.has(item.id) ? { ...item, included } : item,
        ),
      };
      flushDraftNow(nextDraft);
      return nextDraft;
    });
  };

  const handleDeleteChecklistItem = (id: string) => {
    setDraft((prev) => ({
      ...prev,
      checklist: prev.checklist.filter((item) => item.id !== id),
    }));
  };

  const handlePromoteChecklistToReport = (item: ChecklistItem, resolvedCategory: string) => {
    const newRow: FindingRow = {
      id: createId('row'),
      category: resolvedCategory || item.category,
      area: item.area,
      details: item.details,
      owner: item.owner,
      dueDate: item.dueDate,
      images: [],
      notes: item.notes || (item.imageNote ? `Ghi chú kiểm tra: ${item.imageNote}` : ''),
    };

    setDraft((prev) => {
      if (prev.sections.length === 0) {
        return {
          ...prev,
          sections: [{ id: createId('sec'), title: 'LỖI MỚI', rows: [newRow] }],
        };
      }
      const nextSections = [...prev.sections];
      nextSections[0] = {
        ...nextSections[0],
        rows: [...nextSections[0].rows, newRow],
      };
      return { ...prev, sections: nextSections };
    });

    setSelectedRowId(newRow.id);
    setActiveTab('editor');
    showToast(`Đã thêm "${item.area || 'mục kiểm tra'}" vào báo cáo`);
  };

  const handleResetChecklistDefaults = () => {
    setConfirmState({
      isOpen: true,
      title: 'Dùng lại Danh mục kiểm tra ban đầu?',
      message:
        'Danh mục sẽ trở về 29 mục ban đầu, thay cho các chỉnh sửa của bạn.',
      confirmLabel: 'Khôi phục',
      danger: true,
      onConfirm: () => {
        setDraft((prev) => ({ ...prev, checklist: createDefaultChecklist() }));
        setConfirmState((prev) => ({ ...prev, isOpen: false }));
        showToast('Đã khôi phục 29 mục mặc định');
      },
    });
  };

  // JSON Draft Export / Import & Reset
  const handleExportJsonDraft = () => {
    const json = JSON.stringify(draft, null, 2);
    const blob = new Blob([json], { type: 'application/json' });
    const filename = `Factory_tour_${formatIsoToDdMmYyyy(draft.inspectionDateIso)}_draft.json`;
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast(`Đã tải ${filename}`);
  };

  const handleImportJsonFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';
    try {
      const text = await file.text();
      const opened = repairDraft(JSON.parse(text));
      if (!opened) {
        showToast('Tệp này không phải bản sao lưu báo cáo');
        return;
      }
      pushUndo('Mở bản sao lưu', latestDraftRef.current);
      setDraft(opened);
      setSelectedRowId(opened.sections[0]?.rows[0]?.id ?? null);
      showToast('Đã mở bản sao lưu', { canUndo: true });
    } catch (err) {
      showToast(friendlyError('Mở bản sao lưu', err, 'Chưa mở được tệp này'));
    }
  };

  const handleSwitchFactoryDraft = async (factoryId: string) => {
    setShowSettingsMenu(false);
    changeAreaFilter('__all__');
    flushDraftNow(latestDraftRef.current, { forceFactorySnapshot: true });
    const saved = await loadFactoryDraftFromIndexedDB(factoryId);
    const targetFac = getFactoryOption(factoryId);
    if (saved) {
      pushUndo(`Chuyển sang hồ sơ ${targetFac.label}`, latestDraftRef.current);
      setDraft(saved);
      setSelectedRowId(saved.sections[0]?.rows[0]?.id ?? null);
      showToast(`Đã mở bản nháp của ${targetFac.label}`, { canUndo: true });
    } else {
      setDraft((prev) => ({ ...prev, factoryId }));
      showToast(`Đã chuyển nhà máy sang ${targetFac.label}`);
    }
  };

  const handleResetNewReport = () => {
    setConfirmState({
      isOpen: true,
      title: 'Bắt đầu báo cáo mới?',
      message:
        'Báo cáo hiện tại sẽ được dọn trống. Danh mục kiểm tra vẫn giữ nguyên. Có thể bấm Hoàn tác ngay sau đó.',
      confirmLabel: 'Báo cáo mới',
      danger: true,
      onConfirm: () => {
        const prevSnapshot = latestDraftRef.current;
        pushUndo('Báo cáo mới', prevSnapshot);
        const fresh = createInitialDraft(prevSnapshot.inspectionDateIso);
        fresh.factoryId = prevSnapshot.factoryId ?? FACTORY_OPTIONS[0].id;
        fresh.checklist = prevSnapshot.checklist;
        const removedDriveIds = collectRemovedDriveIds(prevSnapshot, fresh);
        if (removedDriveIds.length > 0) {
          driveSync.queuePhotoDeletions(removedDriveIds);
        }
        setDraft(fresh);
        flushDraftNow(fresh);
        setSelectedRowId(fresh.sections[0]?.rows[0]?.id ?? null);
        setConfirmState((prev) => ({ ...prev, isOpen: false }));
        showToast('Đã sẵn sàng cho báo cáo mới', { canUndo: true });
      },
    });
  };

  const runWithCompletenessCheck = useCallback(
    (actionLabel: string, proceed: () => void) => {
      const emptyRowsCount = draft.sections.reduce(
        (acc, s) =>
          acc + s.rows.filter((r) => !r.details.trim() && r.images.length === 0).length,
        0,
      );
      const unusedPhotosCount = draft.stagingPhotos.filter(
        (p) => !photoUsageCounts[p.id],
      ).length;

      if (emptyRowsCount === 0 && unusedPhotosCount === 0) {
        proceed();
        return;
      }

      const warnings: string[] = [];
      if (emptyRowsCount > 0) {
        warnings.push(`${emptyRowsCount} dòng trống`);
      }
      if (unusedPhotosCount > 0) {
        warnings.push(`${unusedPhotosCount} ảnh chưa dùng`);
      }

      setConfirmState({
        isOpen: true,
        title: 'Báo cáo còn mục cần xem',
        message: `Còn ${warnings.join(' và ')}.`,
        confirmLabel: `Vẫn ${actionLabel}`,
        danger: false,
        onConfirm: () => {
          setConfirmState((prev) => ({ ...prev, isOpen: false }));
          proceed();
        },
      });
    },
    [draft.sections, draft.stagingPhotos, photoUsageCounts],
  );

  const handleQuickExport = async (
    customName: string,
    onProgress: (message: string) => void,
  ): Promise<ExportResult | null> => {
    setIsExporting(true);
    const notices: ExportNotice[] = [];
    try {
      const report = withoutBlankRows(latestDraftRef.current);
      const { filename, buffer } = await downloadInspectionExcelWithResult(report, {
        customName,
        onProgress,
        onNotice: (notice) => notices.push(notice),
      });
      saveCurrentDraftToLibrary(report, { filename, buffer }, 'exported')
        .then(refreshLibrary)
        .catch((err) => logTechnical('Lưu vào Báo cáo đã lưu', err));
      return { filename, buffer, notices };
    } catch (err) {
      logTechnical('Tạo file Excel', err);
      return null;
    } finally {
      setIsExporting(false);
    }
  };

  const performExportExcel = async () => {
    const result = await handleQuickExport('', () => {});
    if (!result) {
      showToast('Chưa tạo được file Excel. Dữ liệu vẫn còn nguyên, vui lòng thử lại');
      return;
    }
    const skipped = result.notices.filter((n) => n.kind === 'photo-skipped').length;
    showToast(
      skipped > 0
        ? `Đã tải ${result.filename}. Có ${skipped} dòng thiếu ảnh`
        : `Đã tải ${result.filename}`,
    );
  };

  const handleExportExcel = () => {
    runWithCompletenessCheck('tải Excel', () => {
      void performExportExcel();
    });
  };

  const handleDownloadZaloDiagnostic = async () => {
    setIsExporting(true);
    try {
      const { buildZaloDiagnosticWorkbook } = await import('./utils/zaloDiagnosticExport');
      const buffer = await buildZaloDiagnosticWorkbook();
      const filename = 'Zalo_Preview_Diagnostic_Test.xlsx';
      triggerExcelDownload(buffer, filename);
      showToast(`Đã tải ${filename}`, {
        durationMs: 5500,
      });
    } catch (err) {
      showToast(friendlyError('Tạo file thử Zalo', err, 'Chưa tạo được file thử'));
    } finally {
      setIsExporting(false);
    }
  };

  // Excel Library operations
  const handleUploadExcelToLibrary = async (files: FileList) => {
    let savedCount = 0;
    let failedCount = 0;
    for (const file of Array.from(files)) {
      try {
        const parsed = await parseFindingsFromExcelFile(file);
        await saveExcelFileToLibrary(file, parsed);
        savedCount += 1;
      } catch (err) {
        logTechnical('Đọc file Excel', err, file.name);
        failedCount += 1;
      }
    }
    await refreshLibrary();
    if (savedCount > 0 && failedCount === 0) {
      showToast(`Đã lưu ${savedCount} báo cáo`);
    } else if (savedCount > 0) {
      showToast(`Đã lưu ${savedCount} báo cáo, ${failedCount} file chưa mở được`);
    } else {
      showToast('Chưa mở được file Excel này');
    }
  };

  const handleSaveCurrentDraftToLibrary = async () => {
    setIsSavingLibrary(true);
    try {
      const saved = await saveCurrentDraftToLibrary(draft, undefined, 'exported');
      await refreshLibrary();
      showToast(`Đã lưu "${saved.fileName}"`);
    } catch (err) {
      showToast(friendlyError('Lưu báo cáo', err, 'Chưa lưu được, vui lòng thử lại'));
    } finally {
      setIsSavingLibrary(false);
    }
  };

  const handleLibraryImportCarryOver = (
    item: SavedExcelLibraryItem,
    selectedRows: ParsedExcelFinding['row'][],
  ) => {
    if (selectedRows.length === 0) return;
    const clonedRows: FindingRow[] = selectedRows.map((r) => ({
      ...r,
      id: createId('row'),
      images: r.images.map((im) => ({ ...im, id: createId('img') })),
    }));
    const existingCarryOver = draft.sections.find((s) =>
      s.title.toLowerCase().includes('tồn đọng'),
    );
    handleImportCarryOverRows(
      existingCarryOver
        ? { type: 'existing', sectionId: existingCarryOver.id }
        : { type: 'new_carryover' },
      clonedRows,
    );
    setActiveTab('editor');
  };

  const handleLibraryOpenAsDraft = (item: SavedExcelLibraryItem) => {
    setConfirmState({
      isOpen: true,
      title: 'Mở báo cáo này để sửa?',
      message: `"${item.fileName}" (${item.findingCount} lỗi) sẽ thay cho báo cáo đang làm. Có thể bấm Hoàn tác ngay sau đó.`,
      confirmLabel: 'Mở báo cáo',
      danger: false,
      onConfirm: () => {
        pushUndo(`Mở file ${item.fileName}`, latestDraftRef.current);
        const restoredSections = convertLibraryFindingsToSections(item.findings);
        const nextDraft: InspectionReportDraft = {
          ...latestDraftRef.current,
          inspectionDateIso: item.inspectionDateIso ?? latestDraftRef.current.inspectionDateIso,
          factoryId: item.factoryId ?? latestDraftRef.current.factoryId,
          sections: restoredSections,
          updatedAt: Date.now(),
        };
        setDraft(nextDraft);
        flushDraftNow(nextDraft);
        setSelectedRowId(restoredSections[0]?.rows[0]?.id ?? null);
        setConfirmState((prev) => ({ ...prev, isOpen: false }));
        setActiveTab('editor');
        showToast(`Đã mở "${item.fileName}"`, { canUndo: true });
      },
    });
  };

  const handleDeleteLibraryItem = (item: SavedExcelLibraryItem) => {
    setConfirmState({
      isOpen: true,
      title: 'Xóa báo cáo đã lưu?',
      message: `"${item.fileName}" sẽ được xóa khỏi máy này.`,
      confirmLabel: 'Xóa',
      danger: true,
      onConfirm: () => {
        void deleteExcelLibraryItem(item.id).then(() => {
          void refreshLibrary();
          setConfirmState((prev) => ({ ...prev, isOpen: false }));
          showToast(`Đã xóa "${item.fileName}"`);
        });
      },
    });
  };

  const performCopyHtml = useCallback(
    async (sheet: 'sheet1' | 'sheet2' | 'sheet3' = 'sheet1') => {
      setIsCopyingClipboard(true);
      try {
        await copyReportHtmlToClipboard(draft, sheet);
        showToast('Đã chép bảng. Mở email và dán vào');
      } catch (err) {
        showToast(friendlyError('Chép bảng', err, 'Chưa chép được bảng, vui lòng thử lại'));
      } finally {
        setIsCopyingClipboard(false);
      }
    },
    [draft, showToast],
  );

  const handleCopyHtml = useCallback(
    (sheet: 'sheet1' | 'sheet2' | 'sheet3' = 'sheet1') => {
      const effectiveMode = getEffectiveReportLayoutMode(draft);
      const isChecklistSheet = isDt2LayoutMode(effectiveMode)
        ? sheet === 'sheet3'
        : sheet === 'sheet2';
      if (isChecklistSheet) {
        void performCopyHtml(sheet);
        return;
      }
      runWithCompletenessCheck('chép bảng', () => {
        void performCopyHtml(sheet);
      });
    },
    [draft, runWithCompletenessCheck, performCopyHtml],
  );

  const handleToggleSmartRowSizing = useCallback(() => {
    setDraft((prev) => {
      const nextVal = !prev.smartRowSizing;
      const nextDraft: InspectionReportDraft = {
        ...prev,
        smartRowSizing: nextVal,
      };
      flushDraftNow(nextDraft);
      showToast(
        nextVal
          ? 'Chiều cao dòng sẽ vừa với nội dung'
          : 'Các dòng sẽ cao bằng nhau',
      );
      return nextDraft;
    });
  }, [flushDraftNow, showToast]);

  const handleSelectReportLayoutMode = useCallback(
    (nextMode: ReportLayoutMode) => {
      setDraft((prev) => {
        const nextDraft: InspectionReportDraft = {
          ...prev,
          reportLayoutMode: nextMode,
        };
        flushDraftNow(nextDraft);
        const label =
          REPORT_LAYOUT_OPTIONS.find((opt) => opt.id === nextMode)?.label ?? nextMode;
        showToast(`Kiểu trình bày: ${label}`);
        return nextDraft;
      });
    },
    [flushDraftNow, showToast],
  );

  const handleToggleGroupByAreaInExport = useCallback(() => {
    setDraft((prev) => {
      const currentEffective =
        prev.groupByAreaInExport ?? getEffectiveReportLayoutMode(prev) !== 'classic';
      const nextVal = !currentEffective;
      const nextDraft: InspectionReportDraft = {
        ...prev,
        groupByAreaInExport: nextVal,
      };
      flushDraftNow(nextDraft);
      showToast(
        nextVal
          ? 'Các lỗi cùng khu vực sẽ nằm cạnh nhau'
          : 'Giữ đúng thứ tự bạn đã xếp',
      );
      return nextDraft;
    });
  }, [flushDraftNow, showToast]);

  const handleToggleDt2PhotoOrientation = useCallback(() => {
    setDraft((prev) => {
      const current = getEffectiveDt2PhotoOrientation(prev);
      const nextOrientation = current === 'portrait' ? 'landscape' : 'portrait';
      const nextDraft: InspectionReportDraft = {
        ...prev,
        dt2PhotoOrientation: nextOrientation,
      };
      flushDraftNow(nextDraft);
      showToast(
        nextOrientation === 'portrait'
          ? 'Trang ảnh: A4 dọc'
          : 'Trang ảnh: A4 ngang',
      );
      return nextDraft;
    });
  }, [flushDraftNow, showToast]);

  const handleSetDt2Sheet2OrderMode = useCallback(
    (nextMode: Dt2Sheet2OrderMode) => {
      setDraft((prev) => {
        const nextDraft: InspectionReportDraft = {
          ...prev,
          dt2Sheet2OrderMode: nextMode,
        };
        flushDraftNow(nextDraft);
        showToast(
          nextMode === 'sequential'
            ? 'Trang ảnh theo đúng thứ tự bảng tóm tắt'
            : 'Trang ảnh cùng khu vực sẽ nằm cạnh nhau',
        );
        return nextDraft;
      });
    },
    [flushDraftNow, showToast],
  );

  const handleToggleDt2InkSaverImages = useCallback(() => {
    setDraft((prev) => {
      const nextVal = !prev.dt2InkSaverImages;
      const nextDraft: InspectionReportDraft = {
        ...prev,
        dt2InkSaverImages: nextVal,
      };
      flushDraftNow(nextDraft);
      showToast(
        nextVal
          ? 'Ảnh sẽ sáng và rõ hơn khi in đen trắng'
          : 'Ảnh giữ nguyên khi in',
      );
      return nextDraft;
    });
  }, [flushDraftNow, showToast]);

  const sheet1TabName = formatIsoToSheetTabName(draft.inspectionDateIso);
  const formattedDdMmYyyy = formatIsoToDdMmYyyy(draft.inspectionDateIso);
  const selectedFactory = getFactoryOption(draft.factoryId);
  const isDt1Tightened = isTightenedFactoryZones(selectedFactory.id);

  const editorAreaStats = useMemo(() => {
    const counts = new Map<string, number>();
    let emptyCount = 0;
    for (const sec of draft.sections) {
      for (const row of sec.rows) {
        const clean = row.area.trim();
        if (!clean) {
          emptyCount += 1;
        } else {
          counts.set(clean, (counts.get(clean) ?? 0) + 1);
        }
      }
    }
    const activeAreas = Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([name, count]) => ({ name, count }));

    const dt1CanonicalLower = new Set(DT1_ZONES.map((z) => z.name.toLowerCase()));
    const extraAreasForDt1 = activeAreas.filter(
      (a) => !dt1CanonicalLower.has(a.name.toLowerCase()),
    );

    return {
      counts,
      emptyCount,
      activeAreas,
      extraAreasForDt1,
    };
  }, [draft.sections]);

  const legacyDt1AreaInfo = useMemo(
    () => findLegacyAreaMismatches(draft.sections, selectedFactory.id),
    [draft.sections, selectedFactory.id],
  );

  const handleNormalizeAllDt1Areas = () => {
    if (!isDt1Tightened || legacyDt1AreaInfo.count === 0) return;
    pushUndo('Đổi tên khu vực theo sơ đồ', latestDraftRef.current);
    let changed = 0;
    setDraft((prev) => ({
      ...prev,
      sections: prev.sections.map((s) => ({
        ...s,
        rows: s.rows.map((r) => {
          const clean = r.area.trim();
          if (!clean) return r;
          const match = resolveFactoryZoneMatch(clean, 'TI');
          if (match && match.zone.name !== clean) {
            changed += 1;
            return { ...r, area: match.zone.name };
          }
          const normalized = normalizeAreaName(clean, dictionary, 'TI');
          if (normalized !== clean) {
            changed += 1;
            return { ...r, area: normalized };
          }
          return r;
        }),
      })),
    }));
    changeAreaFilter('__all__');
    showToast(`Đã đổi tên khu vực ở ${changed} dòng`, { canUndo: true });
  };

  const handleChangeFactory = useCallback(
    (factoryId: string) => {
      setAreaFilter('__all__');
      handleQuickApply(null, (d) => ({
        ...d,
        factoryId,
        reportLayoutMode: getDefaultReportLayoutModeForFactory(factoryId),
      }));
    },
    [handleQuickApply],
  );

  const handleOpenQuickPhoto = useCallback((rowId: string, initialIndex: number) => {
    for (const section of latestDraftRef.current.sections) {
      const row = section.rows.find((r) => r.id === rowId);
      if (row) setInspectSession({ sectionId: section.id, row, initialIndex });
    }
  }, []);

  const activeViewLabel: Record<ActiveViewTab, string> = {
    quick: 'Làm báo cáo',
    editor: 'Soạn chi tiết',
    tour: 'Đi xưởng',
    preview: 'Xem bản in',
    checklist: 'Danh mục kiểm tra',
    library: 'Báo cáo đã lưu',
    compliance: 'Phòng Tuân thủ (Compliance)',
  };

  const exportFilenamePreview = `${selectedFactory.filePrefix}_Factory Tour_${formattedDdMmYyyy}.xlsx`;

  return (
    <div className="min-h-dvh overflow-x-clip bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      <AppSplashScreen isDataReady={isLoaded} />
      <input
        ref={jsonInputRef}
        type="file"
        accept=".json,application/json"
        aria-label="Mở bản sao lưu"
        className="hidden"
        onChange={(e) => void handleImportJsonFile(e)}
      />

      {/* Compact Top Bar: Hamburger Menu Button + Brand/Active View + Grouped Export Actions + More Menu */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="mx-auto flex h-14 max-w-[1440px] items-center justify-between gap-2 px-3 sm:gap-3 sm:px-6">
          <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
            <button
              type="button"
              onClick={() => setIsNavDrawerOpen(true)}
              className="inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-3 text-base font-semibold text-slate-800 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
              aria-label="Mở menu"
            >
              <Menu className="h-5 w-5" />
              <span className="hidden sm:inline">Menu</span>
            </button>

            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="truncate text-base font-bold tracking-tight text-slate-900 sm:text-lg dark:text-slate-100">
                  Kiểm Tra Nhà Xưởng
                </span>
                <span className="hidden rounded bg-slate-100 px-2 py-0.5 text-sm font-semibold text-slate-700 md:inline-block dark:bg-slate-800 dark:text-slate-200">
                  {activeViewLabel[activeTab]}
                </span>
              </div>
              <div className="truncate text-sm font-medium text-slate-600 md:hidden dark:text-slate-300">
                {activeViewLabel[activeTab]}
              </div>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            {activeTab === 'quick' && (
              <span
                role="status"
                className={`hidden items-center gap-1.5 text-sm font-medium sm:inline-flex ${
                  saveError ? 'text-red-700 dark:text-red-300' : 'text-emerald-800 dark:text-emerald-300'
                }`}
              >
                {saveError ??
                  (lastSavedAt && (
                    <>
                      <Check className="h-4 w-4" />
                      Đã lưu lúc {formatTimestampTime(lastSavedAt).slice(0, 5)}
                    </>
                  ))}
              </span>
            )}
            <GoogleDriveSyncBadge
              status={driveSync.status}
              user={driveSync.user}
              lastSyncedLabel={driveSync.lastSyncedLabel}
              pendingCount={driveSync.pendingCount}
              tourFolderName={driveSync.tourFolderName}
              defaultTourFolderName={driveSync.defaultTourFolderName}
              isCustomFolderName={driveSync.isCustomFolderName}
              rootFolderName={driveSync.rootFolderName}
              errorMessage={driveSync.errorMessage}
              onConnectOrReconnect={() => void driveSync.connectOrReconnect()}
              onSyncNow={() => void driveSync.syncNow()}
              onDisconnect={driveSync.disconnect}
              onSetFolderName={driveSync.setCustomFolderName}
              onResetFolderName={driveSync.resetCustomFolderName}
            />

            {activeTab !== 'tour' && activeTab !== 'quick' && (
              <button
                type="button"
                disabled={isCopyingClipboard}
                onClick={() => void handleCopyHtml('sheet1')}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2 py-1.5 text-xs font-medium whitespace-nowrap text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-60 sm:px-3 sm:py-2 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                title="Chép bảng để dán vào email"
              >
                <ClipboardCopy className="h-3.5 w-3.5" />
                <span className="hidden lg:inline">
                  {isCopyingClipboard ? 'Đang chép' : 'Chép vào email'}
                </span>
                <span className="hidden sm:inline lg:hidden">
                  {isCopyingClipboard ? 'Đang chép' : 'Chép'}
                </span>
              </button>
            )}

            {activeTab !== 'quick' && (
            <button
              type="button"
              disabled={isExporting}
              onClick={() => void handleExportExcel()}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-md bg-slate-900 px-2.5 py-1.5 text-xs font-semibold whitespace-nowrap text-white transition-colors hover:bg-slate-800 disabled:opacity-60 sm:gap-2 sm:px-4 sm:py-2 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white"
              title={exportFilenamePreview}
            >
              <Download className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">
                {isExporting ? 'Đang tạo file' : 'Tải Excel'}
              </span>
              <span className="sm:hidden">
                {isExporting ? 'Đang tạo' : 'Excel'}
              </span>
            </button>
            )}

            {activeTab !== 'tour' && activeTab !== 'quick' && (
              <div className="relative">
                <button
                  type="button"
                  onClick={() => {
                    setShowSettingsMenu(false);
                    setShowMoreActionsMenu((prev) => !prev);
                  }}
                  className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 sm:h-9 sm:w-9 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700 dark:hover:text-slate-100"
                  aria-label="Thao tác khác"
                  title="Thao tác khác"
                >
                  <MoreVertical className="h-4 w-4" />
                </button>
                {showMoreActionsMenu && (
                  <>
                    <div
                      className="fixed inset-0 z-20"
                      onClick={() => setShowMoreActionsMenu(false)}
                    />
                    <div className="absolute right-0 z-30 mt-1.5 w-60 max-w-[calc(100vw-1.5rem)] rounded-md border border-slate-200 bg-white py-1 shadow-lg dark:border-slate-700 dark:bg-slate-900">
                      <div className="border-b border-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-400 dark:border-slate-800 dark:text-slate-500">
                        Tên file
                      </div>
                      <div className="border-b border-slate-100 px-3 py-2 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
                        <div className="truncate font-medium text-slate-700 dark:text-slate-200">
                          {exportFilenamePreview}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setShowMoreActionsMenu(false);
                          handleResetNewReport();
                        }}
                        className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs font-medium text-red-700 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/40"
                      >
                        <FilePlus2 className="h-3.5 w-3.5 shrink-0" />
                        <span>Báo cáo mới</span>
                      </button>
                      {totalFindings > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            setShowMoreActionsMenu(false);
                            handleDeleteAllIssues();
                          }}
                          className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs font-medium text-red-700 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/40"
                        >
                          <Trash2 className="h-3.5 w-3.5 shrink-0" />
                          <span>Xóa tất cả lỗi ({totalFindings})</span>
                        </button>
                      )}
                    </div>
                  </>
                )}
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Slide-out Vertical Side Drawer Menu */}
      {isNavDrawerOpen && (
        <div
          className="fixed inset-0 z-40 bg-slate-950/50 backdrop-blur-[1px] transition-opacity"
          onClick={() => setIsNavDrawerOpen(false)}
          aria-hidden="true"
        />
      )}
      <aside
        aria-label="Menu điều hướng chính"
        className={`fixed inset-y-0 left-0 z-50 flex w-72 max-w-[85vw] flex-col border-r border-slate-200 bg-white shadow-2xl transition-transform duration-200 ease-out dark:border-slate-800 dark:bg-slate-900 ${
          isNavDrawerOpen ? 'translate-x-0' : '-translate-x-full pointer-events-none invisible shadow-none'
        }`}
      >
        <div className="flex h-14 shrink-0 items-center justify-between border-b border-slate-200 px-4 dark:border-slate-800">
          <div>
            <div className="text-sm font-bold text-slate-900 dark:text-slate-100">
              Kiểm Tra Nhà Xưởng
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400">
              Chọn việc cần làm
            </div>
          </div>
          <button
            type="button"
            onClick={() => setIsNavDrawerOpen(false)}
            className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
            aria-label="Đóng menu"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <nav className="flex-1 space-y-1 overflow-y-auto p-3">
          {[
            {
              id: 'quick' as const,
              label: 'Làm báo cáo',
              icon: FileSpreadsheet,
              badge: totalFindings > 0 ? `${totalFindings} lỗi` : undefined,
            },
            {
              id: 'tour' as const,
              label: 'Đi xưởng',
              icon: Camera,
              accent: 'emerald' as const,
            },
            {
              id: 'editor' as const,
              label: 'Soạn chi tiết',
              icon: FileText,
            },
            {
              id: 'preview' as const,
              label: 'Xem bản in',
              icon: Eye,
            },
            {
              id: 'checklist' as const,
              label: 'Danh mục kiểm tra',
              icon: ClipboardCheck,
              badge: `${draft.checklist.length}`,
            },
            {
              id: 'library' as const,
              label: 'Báo cáo đã lưu',
              icon: FolderArchive,
              badge: `${libraryItems.length}`,
            },
            {
              id: 'compliance' as const,
              label: 'Báo cáo Compliance',
              icon: ShieldCheck,
              badge:
                activeCompliancePendingCount > 0
                  ? `${activeCompliancePendingCount}`
                  : undefined,
            },
          ].map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setActiveTab(item.id);
                  setIsNavDrawerOpen(false);
                }}
                className={`flex w-full items-center justify-between gap-2.5 rounded-lg px-3 py-3 text-left text-base font-medium transition-colors ${
                  isActive
                    ? item.accent === 'emerald'
                      ? 'bg-emerald-50 font-semibold text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                      : 'bg-slate-900 font-semibold text-white dark:bg-slate-100 dark:text-slate-900'
                    : 'text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800'
                }`}
              >
                <span className="flex min-w-0 items-center gap-2.5">
                  <Icon
                    className={`h-4 w-4 shrink-0 ${
                      !isActive && item.accent === 'emerald'
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : ''
                    }`}
                  />
                  <span className="truncate">{item.label}</span>
                </span>
                {item.badge !== undefined && (
                  <span
                    className={`font-mono-tabular shrink-0 rounded px-1.5 py-0.5 text-xs font-semibold ${
                      isActive
                        ? 'bg-white/20 text-current dark:bg-slate-900/20'
                        : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                    }`}
                  >
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}

          <div className="my-3 border-t border-slate-200 pt-3 dark:border-slate-800">
            <div className="px-3 pb-1.5 text-xs font-semibold tracking-wide text-slate-400 uppercase dark:text-slate-500">
              Công cụ khác
            </div>
            <button
              type="button"
              onClick={() => {
                setIsNavDrawerOpen(false);
                setIsCarryOverOpen(true);
              }}
              className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-left text-base font-medium text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <FileSpreadsheet className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
              <span>Lấy lỗi từ báo cáo cũ</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setIsNavDrawerOpen(false);
                setIsColleagueMergeOpen(true);
              }}
              className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-left text-base font-medium text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <GitMerge className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
              <span>Gộp báo cáo đồng nghiệp</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setIsNavDrawerOpen(false);
                setIsClipboardBackupOpen(true);
              }}
              className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-left text-base font-medium text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <Save className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
              <span>Sao lưu và mở lại</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setIsNavDrawerOpen(false);
                setIsDictionaryOpen(true);
              }}
              className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-left text-base font-medium text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <BookOpen className="h-4 w-4 shrink-0 text-slate-500 dark:text-slate-400" />
              <span>Từ ngữ thường dùng</span>
            </button>
            <button
              type="button"
              onClick={() => setTheme((prev) => (prev === 'light' ? 'dark' : 'light'))}
              className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-left text-base font-medium text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              {theme === 'light' ? (
                <>
                  <Moon className="h-4 w-4 shrink-0 text-slate-500" />
                  <span>Nền tối</span>
                </>
              ) : (
                <>
                  <Sun className="h-4 w-4 shrink-0 text-amber-400" />
                  <span>Nền sáng</span>
                </>
              )}
            </button>
          </div>
        </nav>

        <div className="shrink-0 border-t border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
          <div>
            Phát triển bởi <span className="font-semibold text-slate-700 dark:text-slate-200">Tân Võ</span>
          </div>
          <a
            href="mailto:James.vo@dtuniforms.com"
            className="hover:text-slate-800 hover:underline dark:hover:text-slate-200"
          >
            James.vo@dtuniforms.com
          </a>
        </div>
      </aside>

      {/* Secondary Workspace Toolbar (hidden in minimal Factory Walk mode) */}
      {activeTab !== 'tour' && activeTab !== 'quick' && (
        <div className="border-b border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
          <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-2.5 px-3 py-2.5 sm:gap-4 sm:px-6">
            {/* Date, Factory & Calm Auto-Save Status */}
            <div className="flex w-full flex-wrap items-center gap-2.5 sm:w-auto sm:gap-4">
              <div className="flex min-w-0 flex-1 items-center gap-2 sm:flex-none">
                <label
                  htmlFor="inspection-date"
                  className="text-xs font-semibold whitespace-nowrap text-slate-700 dark:text-slate-300"
                >
                  Ngày:
                </label>
                <input
                  id="inspection-date"
                  type="date"
                  value={draft.inspectionDateIso}
                  onChange={(e) => {
                    if (e.target.value) {
                      setDraft((prev) => ({ ...prev, inspectionDateIso: e.target.value }));
                    }
                  }}
                  className="font-mono-tabular min-w-0 flex-1 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm font-medium text-slate-900 focus:border-slate-900 focus:outline-none sm:flex-none sm:py-1 sm:text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:focus:border-slate-400"
                />
              </div>

              <div className="flex min-w-0 flex-1 items-center gap-2 sm:flex-none">
                <label
                  htmlFor="factory-selector"
                  className="text-xs font-semibold whitespace-nowrap text-slate-700 dark:text-slate-300"
                >
                  Nhà máy:
                </label>
                <select
                  id="factory-selector"
                  value={selectedFactory.id}
                  onChange={(e) => handleChangeFactory(e.target.value)}
                  className="min-w-0 flex-1 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm font-medium text-slate-900 focus:border-slate-900 focus:outline-none sm:flex-none sm:py-1 sm:text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:focus:border-slate-400"
                >
                  {FACTORY_OPTIONS.map((fac) => (
                    <option key={fac.id} value={fac.id}>
                      {fac.label}
                    </option>
                  ))}
                </select>
              </div>

              {lastSavedAt && !saveError && (
                <span
                  className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 sm:text-xs dark:text-emerald-400"
                  title={exportFilenamePreview}
                >
                  <Check className="h-3.5 w-3.5 shrink-0" />
                  <span className="font-mono-tabular">
                    Đã lưu lúc {formatTimestampTime(lastSavedAt).slice(0, 5)}
                  </span>
                </span>
              )}
              {saveError && (
                <span className="text-xs font-medium text-red-600 sm:text-xs dark:text-red-400">
                  {saveError}
                </span>
              )}
            </div>

            {/* Compact Theme Icon + PWA Install + Settings Menu */}
            <div className="flex w-full items-center justify-end gap-1.5 sm:w-auto sm:gap-2">
              <PWAInstallButton />

              {/* Compact Theme Icon Button */}
              <button
                type="button"
                onClick={() => setTheme((prev) => (prev === 'light' ? 'dark' : 'light'))}
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-slate-300 bg-white text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                title={theme === 'light' ? 'Chuyển sang giao diện tối' : 'Chuyển sang giao diện sáng'}
                aria-label={theme === 'light' ? 'Chuyển sang giao diện tối' : 'Chuyển sang giao diện sáng'}
              >
                {theme === 'light' ? (
                  <Moon className="h-4 w-4" />
                ) : (
                  <Sun className="h-4 w-4 text-amber-400" />
                )}
              </button>

              {/* Settings / Advanced Menu */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => {
                    setShowMoreActionsMenu(false);
                    setShowSettingsMenu((prev) => {
                      const next = !prev;
                      if (next) {
                        void listFactoryDraftSummaries().then(setFactorySummaries);
                      }
                      return next;
                    });
                  }}
                  className="inline-flex h-8 items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 text-xs font-medium whitespace-nowrap text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                  title="Cài đặt"
                >
                  <Settings className="h-3.5 w-3.5" />
                  <span>Cài đặt</span>
                  <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
                </button>
                {showSettingsMenu && (
                  <>
                    <div
                      className="fixed inset-0 z-20"
                      onClick={() => setShowSettingsMenu(false)}
                    />
                    <div className="absolute right-0 z-30 mt-1 max-h-[75vh] w-76 max-w-[calc(100vw-1.5rem)] overflow-y-auto rounded-md border border-slate-200 bg-white py-1 shadow-lg dark:border-slate-700 dark:bg-slate-900">
                      <div className="border-b border-slate-200 pb-1 dark:border-slate-800">
                        <div className="px-3 py-1.5 text-xs font-semibold text-slate-400 dark:text-slate-500">
                          Cách trình bày báo cáo
                        </div>
                        <label
                          className="flex cursor-pointer items-start gap-2.5 px-3 py-2 hover:bg-slate-50 dark:hover:bg-slate-800"
                          title="Khi chọn Phân loại ở một dòng, tự động áp dụng xuống các dòng bên dưới cho đến khi đổi sang Phân loại khác"
                        >
                          <input
                            type="checkbox"
                            checked={autoCascadeCategory}
                            onChange={(e) => setAutoCascadeCategory(e.target.checked)}
                            className="mt-0.5 rounded accent-slate-900 dark:accent-slate-200"
                          />
                          <div>
                            <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                              Điền tiếp phân loại
                            </div>
                            <div className="text-xs text-slate-500 dark:text-slate-400">
                              Chọn một lần, áp dụng cho các dòng bên dưới
                            </div>
                          </div>
                        </label>
                        <div className="border-t border-slate-100 px-3 py-2 dark:border-slate-800">
                          <label
                            htmlFor="settings-report-layout"
                            className="block text-xs font-semibold text-slate-900 dark:text-slate-100"
                          >
                            Kiểu trình bày
                          </label>
                          <select
                            id="settings-report-layout"
                            value={getEffectiveReportLayoutMode(draft)}
                            onChange={(e) =>
                              handleSelectReportLayoutMode(e.target.value as ReportLayoutMode)
                            }
                            className="mt-1.5 w-full rounded border border-slate-300 bg-white px-2 py-1.5 text-xs font-medium text-slate-900 focus:border-slate-900 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                          >
                            {REPORT_LAYOUT_OPTIONS.map((opt) => (
                              <option key={opt.id} value={opt.id}>
                                {opt.label}
                              </option>
                            ))}
                          </select>
                          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                            {REPORT_LAYOUT_OPTIONS.find(
                              (opt) => opt.id === getEffectiveReportLayoutMode(draft),
                            )?.description ?? ''}
                          </div>
                        </div>
                        <label
                          className="flex cursor-pointer items-start gap-2.5 border-t border-slate-100 px-3 py-2 hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800"
                          title="Tự động xếp các lỗi cùng Khu vực đứng cạnh nhau để gộp ô & tô màu theo từng cụm khu vực khi Xem trước và xuất Excel"
                        >
                          <input
                            type="checkbox"
                            checked={
                              draft.groupByAreaInExport ??
                              getEffectiveReportLayoutMode(draft) !== 'classic'
                            }
                            onChange={handleToggleGroupByAreaInExport}
                            className="mt-0.5 rounded accent-violet-600 dark:accent-violet-400"
                          />
                          <div>
                            <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                              Gom lỗi cùng khu vực
                            </div>
                            <div className="text-xs text-slate-500 dark:text-slate-400">
                              Các lỗi cùng khu vực nằm cạnh nhau
                            </div>
                          </div>
                        </label>
                        <label
                          className="flex cursor-pointer items-start gap-2.5 border-t border-slate-100 px-3 py-2 hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800"
                          title="Tự thu gọn dòng không có ảnh và co giãn vừa khít nội dung khi Xem trước & xuất Excel"
                        >
                          <input
                            type="checkbox"
                            checked={Boolean(draft.smartRowSizing)}
                            onChange={handleToggleSmartRowSizing}
                            className="mt-0.5 rounded accent-emerald-600 dark:accent-emerald-400"
                          />
                          <div>
                            <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                              Chiều cao dòng vừa nội dung
                            </div>
                            <div className="text-xs text-slate-500 dark:text-slate-400">
                              Dòng không có ảnh sẽ gọn lại
                            </div>
                          </div>
                        </label>
                        {isDt2LayoutMode(getEffectiveReportLayoutMode(draft)) && (
                          <>
                            <div className="border-t border-slate-100 px-3 py-2 dark:border-slate-800">
                              <label
                                htmlFor="settings-dt2-orientation"
                                className="block text-xs font-semibold text-slate-900 dark:text-slate-100"
                              >
                                Khổ giấy trang ảnh
                              </label>
                              <select
                                id="settings-dt2-orientation"
                                value={getEffectiveDt2PhotoOrientation(draft)}
                                onChange={(e) => {
                                  const nextOri = e.target.value as 'portrait' | 'landscape';
                                  setDraft((prev) => {
                                    const nextDraft: InspectionReportDraft = {
                                      ...prev,
                                      dt2PhotoOrientation: nextOri,
                                    };
                                    flushDraftNow(nextDraft);
                                    return nextDraft;
                                  });
                                }}
                                className="mt-1.5 w-full rounded border border-slate-300 bg-white px-2 py-1.5 text-xs font-medium text-slate-900 focus:border-slate-900 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                              >
                                <option value="portrait">A4 dọc</option>
                                <option value="landscape">A4 ngang</option>
                              </select>
                            </div>
                            <div className="border-t border-slate-100 px-3 py-2 dark:border-slate-800">
                              <label
                                htmlFor="settings-dt2-sheet2-order"
                                className="block text-xs font-semibold text-slate-900 dark:text-slate-100"
                              >
                                Thứ tự trang ảnh
                              </label>
                              <select
                                id="settings-dt2-sheet2-order"
                                value={getEffectiveDt2Sheet2OrderMode(draft)}
                                onChange={(e) =>
                                  handleSetDt2Sheet2OrderMode(e.target.value as Dt2Sheet2OrderMode)
                                }
                                className="mt-1.5 w-full rounded border border-slate-300 bg-white px-2 py-1.5 text-xs font-medium text-slate-900 focus:border-slate-900 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                              >
                                <option value="auto_area">
                                  Gom cùng khu vực
                                </option>
                                <option value="sequential">
                                  Theo thứ tự bảng tóm tắt
                                </option>
                              </select>
                            </div>
                            <label
                              className="flex cursor-pointer items-start gap-2.5 border-t border-slate-100 px-3 py-2 hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800"
                              title="Ảnh sáng và rõ hơn khi in đen trắng"
                            >
                              <input
                                type="checkbox"
                                checked={Boolean(draft.dt2InkSaverImages)}
                                onChange={handleToggleDt2InkSaverImages}
                                className="mt-0.5 rounded accent-amber-600 dark:accent-amber-400"
                              />
                              <div>
                                <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                                  Làm rõ ảnh để in đen trắng
                                </div>
                                <div className="text-xs text-slate-500 dark:text-slate-400">
                                  Ảnh sáng và rõ hơn trên giấy
                                </div>
                              </div>
                            </label>
                          </>
                        )}
                      </div>

                      {factorySummaries.length > 0 && (
                        <div className="border-b border-slate-200 pb-1 dark:border-slate-800">
                          <div className="px-3 py-1.5 text-xs font-semibold text-slate-400 dark:text-slate-500">
                            Hồ sơ các nhà máy đã lưu
                          </div>
                          {factorySummaries.map((fac) => (
                            <button
                              key={fac.factoryId}
                              type="button"
                              onClick={() => void handleSwitchFactoryDraft(fac.factoryId)}
                              className={`flex w-full items-start gap-2.5 px-3 py-2 text-left hover:bg-slate-50 dark:hover:bg-slate-800 ${
                                fac.factoryId === selectedFactory.id
                                  ? 'bg-slate-50 dark:bg-slate-800/70'
                                  : ''
                              }`}
                            >
                              <Building2 className="mt-0.5 h-4 w-4 shrink-0 text-slate-500 dark:text-slate-400" />
                              <div className="min-w-0 flex-1">
                                <div className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                                  {fac.label}
                                </div>
                                <div className="font-mono-tabular text-xs text-slate-500 dark:text-slate-400">
                                  {formatIsoToDdMmYyyy(fac.inspectionDateIso)} · {fac.findingCount} lỗi · {fac.photoCount} ảnh
                                </div>
                              </div>
                            </button>
                          ))}
                        </div>
                      )}

                      <div className="border-b border-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-400 dark:border-slate-800 dark:text-slate-500">
                        Công cụ khác
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setShowSettingsMenu(false);
                          setIsCarryOverOpen(true);
                        }}
                        className="flex w-full items-start gap-2.5 px-3 py-2 text-left hover:bg-slate-50 dark:hover:bg-slate-800"
                      >
                        <FileSpreadsheet className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                        <div>
                          <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                            Lấy lỗi từ báo cáo cũ
                          </div>
                          <div className="text-xs text-slate-500 dark:text-slate-400">
                            Mang lỗi chưa xong sang báo cáo này
                          </div>
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setShowSettingsMenu(false);
                          setIsDictionaryOpen(true);
                        }}
                        className="flex w-full items-start gap-2.5 border-t border-slate-100 px-3 py-2 text-left hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800"
                      >
                        <BookOpen className="mt-0.5 h-4 w-4 shrink-0 text-slate-600 dark:text-slate-300" />
                        <div>
                          <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                            Từ ngữ thường dùng
                          </div>
                          <div className="text-xs text-slate-500 dark:text-slate-400">
                            Từ viết tắt và câu mẫu
                          </div>
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setShowSettingsMenu(false);
                          setIsClipboardBackupOpen(true);
                        }}
                        className="flex w-full items-start gap-2.5 border-t border-slate-100 px-3 py-2 text-left hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800"
                      >
                        <Save className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                        <div>
                          <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                            Sao lưu và mở lại
                          </div>
                          <div className="text-xs text-slate-500 dark:text-slate-400">
                            Giữ một bản của báo cáo đang làm
                          </div>
                        </div>
                      </button>
                      <div className="border-t border-slate-100 px-3 py-2 text-xs text-slate-400 dark:border-slate-800 dark:text-slate-500">
                        <div>Phát triển bởi <span className="font-medium text-slate-600 dark:text-slate-300">Tân Võ</span></div>
                        <a
                          href="mailto:James.vo@dtuniforms.com"
                          className="hover:text-slate-700 hover:underline dark:hover:text-slate-300"
                        >
                          James.vo@dtuniforms.com
                        </a>
                      </div>
                    </div>
                  </>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Main Workspace */}
      <main
        className={
          activeTab === 'preview' || activeTab === 'quick'
            ? 'mx-auto max-w-[1640px] px-2 py-2.5 sm:px-5 sm:py-4'
            : activeTab === 'tour'
              ? 'mx-auto max-w-[1440px] px-3 pt-2.5 pb-0 sm:px-6 sm:pt-4'
              : 'mx-auto max-w-[1440px] px-3 py-4 sm:px-6 sm:py-5'
        }
      >
        {activeTab === 'editor' && (
          <div className="flex flex-col items-start gap-4 sm:gap-5 lg:flex-row">
            {/* Left Sidebar: Photo Staging Tray */}
            <PhotoStagingTray
              photos={draft.stagingPhotos}
              usageCounts={photoUsageCounts}
              hasSelectedRow={Boolean(selectedTarget)}
              uploadProgress={uploadProgress}
              onUploadFiles={(files) => void handleStageFiles(files)}
              onSortPhotos={handleSortStagingPhotos}
              onMovePhoto={handleMoveStagingPhoto}
              onReorderPhoto={handleReorderStagingPhoto}
              onAttachPhotoToSelected={(photo) => {
                const target = selectedTargetRef.current;
                if (!target) return;
                openCropForStagingPhoto(target.sectionId, target.row, photo);
              }}
              onRemovePhoto={(photoId) => {
                const prevSnapshot = latestDraftRef.current;
                pushUndo('Xóa ảnh khỏi Khay ảnh', prevSnapshot);
                const nextDraft: InspectionReportDraft = {
                  ...prevSnapshot,
                  stagingPhotos: prevSnapshot.stagingPhotos.filter((p) => p.id !== photoId),
                };
                const removedDriveIds = collectRemovedDriveIds(prevSnapshot, nextDraft);
                if (removedDriveIds.length > 0) {
                  driveSyncRef.current.queuePhotoDeletions(removedDriveIds);
                }
                void deletePhotoBlobFromIndexedDB(photoId);
                setDraft(nextDraft);
                showToast('Đã xóa ảnh khỏi Khay ảnh', { canUndo: true });
              }}
              onClearAllPhotos={() =>
                setConfirmState({
                  isOpen: true,
                  title: 'Xóa ảnh trong Khay ảnh?',
                  message:
                    'Ảnh đã gắn vào dòng lỗi vẫn giữ nguyên.',
                  confirmLabel: 'Xóa khay ảnh',
                  danger: true,
                  onConfirm: () => {
                    const prevSnapshot = latestDraftRef.current;
                    pushUndo('Xóa toàn bộ Khay ảnh', prevSnapshot);
                    const nextDraft: InspectionReportDraft = {
                      ...prevSnapshot,
                      stagingPhotos: [],
                    };
                    const removedDriveIds = collectRemovedDriveIds(prevSnapshot, nextDraft);
                    if (removedDriveIds.length > 0) {
                      driveSyncRef.current.queuePhotoDeletions(removedDriveIds);
                    }
                    setDraft(nextDraft);
                    setConfirmState((prev) => ({ ...prev, isOpen: false }));
                    showToast('Đã xóa toàn bộ ảnh trong Khay ảnh', { canUndo: true });
                  },
                })
              }
            />

            {/* Right Main Composer */}
            <div className="w-full min-w-0 flex-1 space-y-4">
              {/* Composer Top Summary + Calm Outline Utility Buttons */}
              <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-lg border border-slate-200 bg-white px-3 py-2.5 sm:gap-3 sm:px-4 dark:border-slate-800 dark:bg-slate-900">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-600 dark:text-slate-400">
                  <span className="font-semibold text-slate-900 dark:text-slate-100">BÁO CÁO KIỂM TRA NHÀ XƯỞNG</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono-tabular">{draft.sections.length} nhóm</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono-tabular">{totalFindings} dòng lỗi</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono-tabular">{totalPhotosAttached} ảnh minh chứng</span>
                </div>

                <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
                  <button
                    type="button"
                    onClick={() => setIsBulkImportOpen(true)}
                    className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium whitespace-nowrap text-slate-800 transition-colors hover:bg-slate-50 sm:py-1.5 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
                    title="Dán ghi chú từ Zalo, mỗi lỗi một dòng"
                  >
                    <FileText className="h-3.5 w-3.5 text-slate-600 dark:text-slate-300" />
                    Nhập ghi chú
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsCarryOverOpen(true)}
                    className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium whitespace-nowrap text-slate-800 transition-colors hover:bg-slate-50 sm:py-1.5 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
                    title="Mang lỗi chưa xong từ báo cáo trước"
                  >
                    <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                    Lấy lỗi từ báo cáo cũ
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsColleagueMergeOpen(true)}
                    className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium whitespace-nowrap text-slate-800 transition-colors hover:bg-slate-50 sm:py-1.5 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
                    title="Gộp báo cáo của đồng nghiệp vào báo cáo này"
                  >
                    <GitMerge className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                    Gộp từ đồng nghiệp
                  </button>
                  <button
                    type="button"
                    onClick={handleAddSection}
                    className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium whitespace-nowrap text-slate-800 transition-colors hover:bg-slate-50 sm:py-1.5 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
                    title="Tạo thêm nhóm khu vực mới (VD: LỖI TỒN ĐỌNG, KHO VẢI...)"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Thêm nhóm khu vực
                  </button>
                </div>
              </div>

              {/* DT2 (B) B&W Printing Utility Bar */}
              {selectedFactory.id === 'KL_B' && (
                <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-lg border border-slate-200 bg-white px-3 py-2 sm:px-4 dark:border-slate-800 dark:bg-slate-900">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-600 dark:text-slate-400">
                    <Printer className="h-3.5 w-3.5 shrink-0 text-slate-700 dark:text-slate-300" />
                    <span className="font-semibold text-slate-900 dark:text-slate-100">
                      Công cụ in Đen–Trắng · ĐT2 (B)
                    </span>
                    <span className="hidden sm:inline" aria-hidden="true">·</span>
                    <span className="hidden text-slate-500 sm:inline dark:text-slate-400">
                      Tối ưu độ tương phản ảnh &amp; xem trước bản in trước khi xuất Excel
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setIsBatchBwModalOpen(true)}
                      className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold whitespace-nowrap text-slate-800 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
                      title="Làm rõ tất cả ảnh để in đen trắng"
                    >
                      <Sparkles className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />
                      <span>Làm rõ ảnh hàng loạt ({totalPhotosAttached})</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setBwPreviewRequestToken((prev) => prev + 1);
                        setActiveTab('preview');
                      }}
                      className="inline-flex items-center gap-1.5 rounded-md bg-slate-900 px-3 py-1.5 text-xs font-semibold whitespace-nowrap text-white transition-colors hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white"
                      title="Mở màn hình xuất Excel ở chế độ mô phỏng bản in Đen–Trắng"
                    >
                      <Printer className="h-3.5 w-3.5" />
                      <span>Xem bản in Đen–Trắng (Excel)</span>
                    </button>
                  </div>
                </div>
              )}

              {/* Zone / Area Filter & DT1 Map Bar */}
              <div className="flex flex-col gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 sm:px-4 dark:border-slate-800 dark:bg-slate-900">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600 dark:text-slate-300">
                      <Filter className="h-3.5 w-3.5 text-slate-400" />
                      Lọc Khu vực{isDt1Tightened ? ' (ĐT1)' : ''}:
                    </span>

                    <select
                      aria-label="Lọc theo khu vực"
                      value={areaFilter}
                      onChange={(e) => changeAreaFilter(e.target.value)}
                      className="max-w-full min-w-[200px] rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-900 focus:border-slate-900 focus:outline-none sm:py-1 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    >
                      <option value="__all__">
                        Tất cả khu vực ({totalFindings} dòng)
                      </option>
                      {(editorAreaStats.emptyCount > 0 || areaFilter === '__empty__') && (
                        <option value="__empty__">
                          (Chưa chọn khu vực) · {editorAreaStats.emptyCount} dòng
                        </option>
                      )}

                      {isDt1Tightened ? (
                        <>
                          {DT1_ZONE_GROUPS.map((group) => (
                            <optgroup key={group.id} label={group.label}>
                              {group.zones.map((zone) => {
                                const cnt = editorAreaStats.counts.get(zone.name) ?? 0;
                                const x3Hint = zone.name === 'Cắt Phối Hàng' ? ' · Xưởng 3' : '';
                                return (
                                  <option key={zone.name} value={zone.name}>
                                    {zone.mapCode} {zone.name}
                                    {x3Hint}
                                    {cnt > 0 ? ` (${cnt})` : ''}
                                  </option>
                                );
                              })}
                            </optgroup>
                          ))}
                          {editorAreaStats.extraAreasForDt1.length > 0 && (
                            <optgroup label="Khu vực khác đang có trong biên bản">
                              {editorAreaStats.extraAreasForDt1.map((item) => (
                                <option key={item.name} value={item.name}>
                                  {item.name} ({item.count})
                                </option>
                              ))}
                            </optgroup>
                          )}
                        </>
                      ) : (
                        <>
                          {editorAreaStats.activeAreas.map((item) => (
                            <option key={item.name} value={item.name}>
                              {item.name} ({item.count})
                            </option>
                          ))}
                          {getAreaPresetsForFactory(selectedFactory.id)
                            .filter(
                              (p) =>
                                !editorAreaStats.activeAreas.some(
                                  (a) => a.name.toLowerCase() === p.toLowerCase(),
                                ),
                            )
                            .map((preset) => (
                              <option key={preset} value={preset}>
                                {preset}
                              </option>
                            ))}
                        </>
                      )}
                    </select>

                    {areaFilter !== '__all__' && pinnedFilterRowIds.size > 0 && (
                      <button
                        type="button"
                        onClick={() => setPinnedFilterRowIds(new Set())}
                        className="inline-flex items-center gap-1 rounded border border-emerald-300 bg-emerald-50 px-2 py-1 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300 dark:hover:bg-emerald-900/50"
                        title="Ẩn các dòng vừa gán xong khu vực khỏi danh sách đang lọc"
                      >
                        <Filter className="h-3 w-3" />
                        Ẩn {pinnedFilterRowIds.size} dòng đã đổi khu vực
                      </button>
                    )}

                    {areaFilter !== '__all__' && (
                      <button
                        type="button"
                        onClick={() => changeAreaFilter('__all__')}
                        className="inline-flex items-center gap-1 rounded border border-slate-300 bg-slate-100 px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-200 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                      >
                        <X className="h-3 w-3" />
                        Bỏ lọc
                      </button>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {isDt1Tightened && legacyDt1AreaInfo.count > 0 && (
                      <button
                        type="button"
                        onClick={handleNormalizeAllDt1Areas}
                        className="inline-flex items-center gap-1 rounded-md border border-amber-300 bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-800 hover:bg-amber-100 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-300 dark:hover:bg-amber-900/50"
                        title={`Chuyển đổi tên cũ sang chuẩn sơ đồ ĐT1: ${legacyDt1AreaInfo.examples.join(', ')}`}
                      >
                        <Sparkles className="h-3 w-3" />
                        Đổi {legacyDt1AreaInfo.count} tên khu vực theo sơ đồ
                      </button>
                    )}

                    {isDt1Tightened && (
                      <button
                        type="button"
                        onClick={() => setIsEvacMapOpen(true)}
                        className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                        title="Xem sơ đồ tổng thể nhà máy Đức Thành 1 (TI) · Xưởng 3 = Cắt Phối Hàng"
                      >
                        <MapPin className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />
                        Sơ đồ ĐT1
                      </button>
                    )}
                  </div>
                </div>

                {/* Quick Filter Chips for Active Areas */}
                {editorAreaStats.activeAreas.length > 0 && (
                  <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-0.5">
                    <button
                      type="button"
                      onClick={() => changeAreaFilter('__all__')}
                      className={`shrink-0 rounded border px-2 py-0.5 text-xs font-medium transition-colors ${
                        areaFilter === '__all__'
                          ? 'border-slate-900 bg-slate-900 text-white dark:border-slate-100 dark:bg-slate-100 dark:text-slate-900'
                          : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
                      }`}
                    >
                      Tất cả ({totalFindings})
                    </button>
                    {editorAreaStats.activeAreas.map((item) => {
                      const isActive =
                        areaFilter !== '__all__' &&
                        areaFilter !== '__empty__' &&
                        areaFilter.toLowerCase() === item.name.toLowerCase();
                      const dt1GroupId = isDt1Tightened
                        ? resolveFactoryZoneMatch(item.name, selectedFactory.id)?.zone.groupId
                        : undefined;
                      const tone = getZoneToneStyleSet(item.name, dt1GroupId);
                      return (
                        <button
                          key={item.name}
                          type="button"
                          onClick={() =>
                            changeAreaFilter(isActive ? '__all__' : item.name)
                          }
                          className={`shrink-0 rounded border px-2 py-0.5 text-xs font-medium transition-colors ${
                            isActive ? tone.chipActive : tone.chipIdle
                          }`}
                        >
                          {item.name} ({item.count})
                        </button>
                      );
                    })}
                    {editorAreaStats.emptyCount > 0 && (
                      <button
                        type="button"
                        onClick={() =>
                          changeAreaFilter(
                            areaFilter === '__empty__' ? '__all__' : '__empty__',
                          )
                        }
                        className={`shrink-0 rounded border px-2 py-0.5 text-xs font-medium transition-colors ${
                          areaFilter === '__empty__'
                            ? 'border-amber-600 bg-amber-600 text-white'
                            : 'border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-300'
                        }`}
                      >
                        Chưa chọn ({editorAreaStats.emptyCount})
                      </button>
                    )}
                  </div>
                )}
              </div>

              {/* Sections */}
              {draft.sections.length === 0 ? (
                <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-slate-300 bg-white py-14 text-center dark:border-slate-700 dark:bg-slate-900">
                  <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                    Biên bản hiện chưa có nhóm khu vực nào.
                  </p>
                  <button
                    type="button"
                    onClick={handleAddSection}
                    className="mt-3 inline-flex items-center gap-1.5 rounded-md bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Thêm nhóm khu vực LỖI MỚI
                  </button>
                </div>
              ) : (
                draft.sections.map((section, secIdx) => {
                  const mergeSpans = computeSectionMergeSpans(section.rows);
                  return (
                    <section key={section.id} className="space-y-3">
                      {/* Section Header Banner */}
                      <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-lg border border-slate-300 bg-slate-100 px-3 py-2.5 sm:gap-3 sm:px-4 dark:border-slate-800 dark:bg-slate-900">
                        <div className="flex min-w-0 flex-1 items-center gap-2">
                          <input
                            type="text"
                            value={section.title}
                            onChange={(e) =>
                              handleUpdateSectionTitle(section.id, e.target.value)
                            }
                            placeholder="Tên nhóm khu vực (VD: LỖI MỚI)"
                            className="min-w-0 flex-1 rounded border border-transparent bg-transparent px-2 py-1 text-base font-bold text-slate-900 hover:border-slate-300 focus:border-slate-500 focus:bg-white focus:outline-none sm:max-w-sm sm:text-sm dark:text-slate-100 dark:hover:border-slate-700 dark:focus:border-slate-500 dark:focus:bg-slate-800"
                          />
                          <span className="font-mono-tabular shrink-0 text-xs text-slate-500 dark:text-slate-400">
                            ({section.rows.length} dòng)
                          </span>
                        </div>

                        <div className="flex w-full flex-wrap items-center gap-1.5 sm:w-auto">
                          {section.rows.length > 0 && (
                            <button
                              type="button"
                              onClick={() => {
                                if (bulkFillSectionId === section.id) {
                                  setBulkFillSectionId(null);
                                } else {
                                  setBulkFillSectionId(section.id);
                                  setBulkFillCategory('__all__');
                                }
                              }}
                              className={`inline-flex items-center gap-1 rounded border px-2.5 py-1.5 text-xs font-medium whitespace-nowrap sm:py-1 ${
                                bulkFillSectionId === section.id
                                  ? 'border-slate-900 bg-slate-900 text-white dark:border-slate-100 dark:bg-slate-100 dark:text-slate-900'
                                  : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700'
                              }`}
                              title="Điền hàng loạt Người thực hiện & Ngày hoàn thành cho nhóm này"
                            >
                              <Users className="h-3.5 w-3.5" />
                              Điền người và ngày
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => handleGroupSectionRows(section.id)}
                            className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium whitespace-nowrap text-slate-700 hover:bg-slate-50 sm:py-1 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                            title="Sắp xếp các dòng cùng Khu vực đứng cạnh nhau (và cùng Phân loại) để tự động gộp ô gọn đẹp"
                          >
                            <Layers className="h-3.5 w-3.5" />
                            Gom theo Khu vực
                          </button>

                          <button
                            type="button"
                            onClick={() => handleAddRowToSection(section.id)}
                            className="inline-flex items-center gap-1 rounded bg-slate-900 px-3 py-1.5 text-xs font-semibold whitespace-nowrap text-white shadow-2xs hover:bg-slate-800 sm:py-1 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white"
                          >
                            <Plus className="h-3.5 w-3.5" />
                            Thêm dòng lỗi
                          </button>

                          <button
                            type="button"
                            disabled={secIdx === 0}
                            onClick={() => handleMoveSection(secIdx, -1)}
                            className="rounded p-1.5 text-slate-500 hover:bg-slate-200 disabled:opacity-30 dark:text-slate-400 dark:hover:bg-slate-800"
                            title="Chuyển mục lên"
                          >
                            <ArrowUp className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={secIdx === draft.sections.length - 1}
                            onClick={() => handleMoveSection(secIdx, 1)}
                            className="rounded p-1.5 text-slate-500 hover:bg-slate-200 disabled:opacity-30 dark:text-slate-400 dark:hover:bg-slate-800"
                            title="Chuyển mục xuống"
                          >
                            <ArrowDown className="h-3.5 w-3.5" />
                          </button>

                          {draft.sections.length > 1 && (
                            <button
                              type="button"
                              onClick={() => handleDeleteSection(section.id)}
                              className="rounded p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40 dark:hover:text-red-400"
                              title="Xóa mục này"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </div>

                      {/* Section Bulk PIC & Deadline Fill Bar */}
                      {bulkFillSectionId === section.id && section.rows.length > 0 && (
                        <div className="flex flex-wrap items-end gap-2.5 rounded-lg border border-slate-300 bg-white p-3 text-xs shadow-2xs dark:border-slate-700 dark:bg-slate-900">
                          <div>
                            <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-400">
                              Áp dụng cho:
                            </label>
                            <select
                              value={bulkFillCategory}
                              onChange={(e) => setBulkFillCategory(e.target.value)}
                              className="rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                            >
                              <option value="__all__">
                                Tất cả ({section.rows.length} dòng)
                              </option>
                              {Array.from(
                                new Set(
                                  section.rows
                                    .map((r) => r.category.trim())
                                    .filter(Boolean),
                                ),
                              ).map((cat) => (
                                <option key={cat} value={cat}>
                                  Chỉ phân loại: {cat}
                                </option>
                              ))}
                            </select>
                          </div>

                          <div className="min-w-[150px] flex-1">
                            <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-400">
                              Người thực hiện
                            </label>
                            <input
                              type="text"
                              value={bulkFillOwner}
                              onChange={(e) => setBulkFillOwner(e.target.value)}
                              placeholder="VD: Anh Tuấn / Tổ cơ điện"
                              className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                            />
                          </div>

                          <div className="min-w-[200px]">
                            <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-400">
                              Ngày hoàn thành
                            </label>
                            <div className="flex flex-wrap items-center gap-1.5">
                              <input
                                type="text"
                                value={bulkFillDueDate}
                                onChange={(e) => setBulkFillDueDate(e.target.value)}
                                placeholder="DD.MM.YYYY"
                                className="font-mono-tabular w-28 rounded border border-slate-300 bg-white px-2 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                              />
                              {[3, 7, 14].map((days) => (
                                <button
                                  key={days}
                                  type="button"
                                  onClick={() =>
                                    setBulkFillDueDate(
                                      addDaysToDdMmYyyy(draft.inspectionDateIso, days),
                                    )
                                  }
                                  className="font-mono-tabular rounded border border-slate-200 bg-slate-50 px-2 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                                >
                                  +{days}d
                                </button>
                              ))}
                            </div>
                          </div>

                          <label className="flex cursor-pointer items-center gap-1.5 py-1.5 text-xs text-slate-600 dark:text-slate-300">
                            <input
                              type="checkbox"
                              checked={bulkFillOnlyEmpty}
                              onChange={(e) => setBulkFillOnlyEmpty(e.target.checked)}
                              className="rounded accent-slate-900 dark:accent-slate-100"
                            />
                            <span>Chỉ điền ô trống</span>
                          </label>

                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleApplyBulkSectionFill(section.id)}
                              className="rounded-md bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white"
                            >
                              Áp dụng
                            </button>
                            <button
                              type="button"
                              onClick={() => setBulkFillSectionId(null)}
                              className="rounded-md border border-slate-300 px-2.5 py-1.5 text-xs text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                            >
                              Đóng
                            </button>
                          </div>
                        </div>
                      )}

                      {/* Rows inside Section */}
                      {section.rows.length === 0 ? (
                        <div className="rounded-lg border border-dashed border-slate-300 bg-white py-8 text-center dark:border-slate-700 dark:bg-slate-900">
                          <p className="text-xs text-slate-500 dark:text-slate-400">
                            Chưa có dòng lỗi nào trong mục này.
                          </p>
                          <button
                            type="button"
                            onClick={() => handleAddRowToSection(section.id)}
                            className="mt-2 inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                          >
                            <Plus className="h-3.5 w-3.5" />
                            Thêm dòng đầu tiên
                          </button>
                        </div>
                      ) : (
                        (() => {
                          const visibleEntries = section.rows
                            .map((row, actualIdx) => ({ row, actualIdx }))
                            .filter(({ row }) => {
                              if (areaFilter === '__all__') return true;
                              if (pinnedFilterRowIds.has(row.id)) return true;
                              const clean = row.area.trim();
                              if (areaFilter === '__empty__') return !clean;
                              return clean.toLowerCase() === areaFilter.toLowerCase();
                            });

                          if (visibleEntries.length === 0) {
                            return (
                              <div className="rounded-lg border border-dashed border-slate-300 bg-white px-4 py-6 text-center dark:border-slate-700 dark:bg-slate-900">
                                <p className="text-xs text-slate-500 dark:text-slate-400">
                                  Không có dòng lỗi nào trong mục này thuộc khu vực đang lọc.
                                </p>
                                <div className="mt-2.5 flex flex-wrap items-center justify-center gap-2">
                                  <button
                                    type="button"
                                    onClick={() => handleAddRowToSection(section.id)}
                                    className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                                  >
                                    <Plus className="h-3.5 w-3.5" />
                                    Thêm lỗi tại {areaFilter === '__empty__' ? 'mục này' : areaFilter}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => changeAreaFilter('__all__')}
                                    className="rounded border border-transparent px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
                                  >
                                    Hiện tất cả khu vực
                                  </button>
                                </div>
                              </div>
                            );
                          }

                          return (
                            <div className="space-y-2.5">
                              {visibleEntries.map(({ row, actualIdx }) => (
                                <FindingRowCard
                                  key={row.id}
                                  sectionId={section.id}
                                  factoryId={selectedFactory.id}
                                  row={row}
                                  rowIndex={actualIdx}
                                  totalRows={section.rows.length}
                                  mergeMeta={mergeSpans[actualIdx]}
                                  dictionary={dictionary}
                                  inspectionDateIso={draft.inspectionDateIso}
                                  hasOtherRows={totalFindings > 1}
                                  getAllRowTargets={getAllRowTargets}
                                  isSelected={selectedTarget?.row.id === row.id}
                                  onSelect={() => setSelectedRowId(row.id)}
                                  onChange={(patch) =>
                                    handleUpdateRow(section.id, row.id, patch)
                                  }
                                  onCommitCategory={(catVal) =>
                                    handleCommitRowCategory(section.id, row.id, catVal)
                                  }
                                  onLearnArea={handleLearnArea}
                                  onSaveToDictionary={handleSaveRowToDictionary}
                                  onMoveUp={() => handleMoveRow(section.id, actualIdx, -1)}
                                  onMoveDown={() => handleMoveRow(section.id, actualIdx, 1)}
                                  onDuplicate={(mode) =>
                                    handleDuplicateRow(section.id, actualIdx, mode)
                                  }
                                  onTogglePreAudit={() =>
                                    handleQuickApply(
                                      row.isPreAuditPriority ? 'Bỏ đánh dấu @ Trước Audit' : 'Đánh dấu @ Trước Audit',
                                      togglePreAuditPriority(row.id),
                                    )
                                  }
                                  onDelete={() => handleDeleteRow(section.id, row.id)}
                                  onDropStagingPhoto={(photoId) => {
                                    const found = latestDraftRef.current.stagingPhotos.find(
                                      (p) => p.id === photoId,
                                    );
                                    if (found) {
                                      openCropForStagingPhoto(section.id, row, found);
                                    }
                                  }}
                                  onDropLocalFiles={(files) =>
                                    void handleDropLocalFilesOnRow(section.id, row, files)
                                  }
                                  onEditCroppedImage={(img) =>
                                    handleEditExistingCroppedImage(section.id, row.id, img)
                                  }
                                  onInspectImage={(imgIdx) =>
                                    setInspectSession({
                                      sectionId: section.id,
                                      row,
                                      initialIndex: imgIdx,
                                    })
                                  }
                                  onMoveImage={(imgIdx, dir) =>
                                    handleMoveRowImage(section.id, row.id, imgIdx, dir)
                                  }
                                  onRemoveImage={(imgId) =>
                                    handleRemoveRowImage(section.id, row.id, imgId)
                                  }
                                  onTransferRowImage={handleTransferRowImage}
                                />
                              ))}
                            </div>
                          );
                        })()
                      )}
                    </section>
                  );
                })
              )}
            </div>
          </div>
        )}

        {activeTab === 'quick' && isLoaded && (
          <QuickReportView
            draft={draft}
            dictionary={dictionary}
            uploadProgress={uploadProgress}
            failedPhotos={failedPhotoFiles}
            isCopying={isCopyingClipboard}
            undoLabel={undoStack[0]?.label ?? null}
            onApply={handleQuickApply}
            onUndo={handleUndo}
            onNotify={showToast}
            onStageFiles={handleStageFiles}
            onDismissFailed={() => setFailedPhotoFiles([])}
            onChangeFactory={handleChangeFactory}
            onChangeLayout={(reportLayoutMode) =>
              handleQuickApply(null, (d) => ({ ...d, reportLayoutMode }))
            }
            onOpenPhoto={handleOpenQuickPhoto}
            onExport={handleQuickExport}
            onOpenPreview={() => setActiveTab('preview')}
            onCopyForEmail={() => void performCopyHtml('sheet1')}
            onNewReport={handleResetNewReport}
            complianceMatchCount={currentDraftComplianceMatchCount}
            onOpenCompliance={() => {
              setActiveComplianceGroupId(currentFactoryComplianceGroup);
              setActiveTab('compliance');
            }}
          />
        )}

        {activeTab === 'tour' && (
          <FactoryTourView
            sections={draft.sections}
            factoryId={selectedFactory.id}
            dictionary={dictionary}
            composer={activeTourComposer}
            lastSavedAt={lastSavedAt}
            saveError={saveError}
            isExporting={isExporting}
            onExportExcel={() => void handleExportExcel()}
            onOpenClipboardBackup={() => setIsClipboardBackupOpen(true)}
            onOpenEvacMap={
              isDt1Tightened ? () => setIsEvacMapOpen(true) : undefined
            }
            onUpdateComposer={handleUpdateTourComposer}
            onUpdateSavedRow={(sectionId, rowId, patch) => {
              const prevSnapshot = latestDraftRef.current;
              const next: InspectionReportDraft = {
                ...prevSnapshot,
                sections: prevSnapshot.sections.map((s) =>
                  s.id === sectionId
                    ? {
                        ...s,
                        rows: s.rows.map((r) => (r.id === rowId ? { ...r, ...patch } : r)),
                      }
                    : s,
                ),
              };
              const removedDriveIds = collectRemovedDriveIds(prevSnapshot, next);
              if (removedDriveIds.length > 0) {
                driveSync.queuePhotoDeletions(removedDriveIds);
              }
              setDraft(next);
              flushDraftNow(next);
            }}
            onCommitFinding={handleCommitTourFinding}
            onLearnCategory={handleLearnCategory}
            onLearnArea={handleLearnArea}
            onEditComposerImage={handleEditTourComposerImage}
            onEditSavedRowImage={handleEditExistingCroppedImage}
            onInspectSavedRowImage={(secId, r, imgIdx) =>
              setInspectSession({ sectionId: secId, row: r, initialIndex: imgIdx })
            }
            onDeleteSavedRow={handleDeleteRow}
          />
        )}

        {activeTab === 'preview' && (
          <SpreadsheetPreview
            draft={draft}
            isCopyingClipboard={isCopyingClipboard}
            isExporting={isExporting}
            bwPrintPreviewRequestToken={bwPreviewRequestToken}
            onCopyHtml={(sheet) => handleCopyHtml(sheet)}
            onExportExcel={() => void handleExportExcel()}
            onOpenBatchBwOptimizer={() => setIsBatchBwModalOpen(true)}
            onToggleSmartRowSizing={handleToggleSmartRowSizing}
            onSelectReportLayoutMode={handleSelectReportLayoutMode}
            onToggleGroupByAreaInExport={handleToggleGroupByAreaInExport}
            onToggleDt2PhotoOrientation={handleToggleDt2PhotoOrientation}
            onSetDt2Sheet2OrderMode={handleSetDt2Sheet2OrderMode}
            onToggleDt2InkSaverImages={handleToggleDt2InkSaverImages}
          />
        )}

        {activeTab === 'checklist' && (
          <ChecklistView
            items={draft.checklist}
            onUpdateItem={handleUpdateChecklistItem}
            onAddItem={handleAddChecklistItem}
            onBulkSetIncluded={handleBulkSetChecklistIncluded}
            onDeleteItem={handleDeleteChecklistItem}
            onPromoteToReport={handlePromoteChecklistToReport}
            onRequestResetDefaults={handleResetChecklistDefaults}
          />
        )}

        {activeTab === 'library' && (
          <ExcelLibraryView
            items={libraryItems}
            isLoading={isLibraryLoading}
            isSavingCurrent={isSavingLibrary}
            currentReportFindingCount={totalFindings}
            onUploadExcelFiles={handleUploadExcelToLibrary}
            onSaveCurrentToLibrary={handleSaveCurrentDraftToLibrary}
            onImportFindingsAsCarryOver={handleLibraryImportCarryOver}
            onOpenAsDraft={handleLibraryOpenAsDraft}
            onDeleteItem={handleDeleteLibraryItem}
          />
        )}

        {activeTab === 'compliance' && (
          <ComplianceTeamView
            complianceState={complianceState}
            activeGroupId={activeComplianceGroupId}
            onChangeGroupId={setActiveComplianceGroupId}
            onUpdateProfile={handleUpdateComplianceProfile}
            factoryDraftsById={liveFactoryDraftsById}
            reportDateIso={draft.inspectionDateIso}
            onNotify={(msg) => showToast(msg)}
          />
        )}

        {activeTab !== 'tour' && (
          <TechnicalDetails
            draft={draft}
            onExportSave={handleExportJsonDraft}
            onImportSave={() => jsonInputRef.current?.click()}
            onZaloTest={() => void handleDownloadZaloDiagnostic()}
          />
        )}

        {activeTab !== 'tour' && (
          <footer className="mt-8 border-t border-slate-200/70 pt-4 pb-2 text-center text-xs text-slate-400 dark:border-slate-800/70 dark:text-slate-500">
            Công cụ kiểm tra nhà xưởng · Xây dựng bởi{' '}
            <span className="font-medium text-slate-600 dark:text-slate-300">Tân Võ</span>{' '}
            (<a
              href="mailto:James.vo@dtuniforms.com"
              className="hover:text-slate-700 hover:underline dark:hover:text-slate-300"
            >
              James.vo@dtuniforms.com
            </a>)
          </footer>
        )}
      </main>

      {/* Clipboard / File JSON Quick Backup & Restore Modal */}
      <ClipboardBackupModal
        isOpen={isClipboardBackupOpen}
        draft={draft}
        onRestoreDraft={(restored) => {
          pushUndo('Mở bản sao lưu', latestDraftRef.current);
          setDraft(restored);
          flushDraftNow(restored);
          setSelectedRowId(restored.sections[0]?.rows[0]?.id ?? null);
          showToast('Đã mở bản sao lưu', { canUndo: true });
        }}
        onClose={() => setIsClipboardBackupOpen(false)}
      />

      {/* Excel Carry-Over Import Modal */}
      <ExcelCarryOverModal
        isOpen={isCarryOverOpen}
        sections={draft.sections}
        onImportCarryOver={handleImportCarryOverRows}
        onLibraryUpdated={() => void refreshLibrary()}
        onClose={() => setIsCarryOverOpen(false)}
      />

      {/* Colleague Report Merge & Smart Duplicate Resolver Modal */}
      <ColleagueMergeModal
        isOpen={isColleagueMergeOpen}
        currentDraft={draft}
        onApplyMerge={({ nextDraft, summaryMessage }) => {
          pushUndo('Gộp báo cáo từ đồng nghiệp', latestDraftRef.current);
          setDraft(nextDraft);
          flushDraftNow(nextDraft);
          showToast(summaryMessage, { canUndo: true });
        }}
        onClose={() => setIsColleagueMergeOpen(false)}
      />

      {/* Bulk Notepad + Photo Import Modal */}
      <BulkNotepadImportModal
        isOpen={isBulkImportOpen}
        factoryId={selectedFactory.id}
        stagingPhotos={draft.stagingPhotos}
        sections={draft.sections}
        dictionary={dictionary}
        onOpenDictionary={() => setIsDictionaryOpen(true)}
        onAddStagingPhotos={(newPhotos) =>
          setDraft((prev) => ({
            ...prev,
            stagingPhotos: [...prev.stagingPhotos, ...newPhotos],
          }))
        }
        onSyncStagingPhotosOrder={(orderedPhotos) =>
          setDraft((prev) => ({
            ...prev,
            stagingPhotos: orderedPhotos,
          }))
        }
        onImportRows={handleBulkImportRows}
        onClose={() => setIsBulkImportOpen(false)}
      />

      {/* Dictionary Manager Modal */}
      <DictionaryModal
        isOpen={isDictionaryOpen}
        factoryId={selectedFactory.id}
        dictionary={dictionary}
        onChangeDictionary={handleUpdateDictionary}
        onNotify={showToast}
        onClose={() => setIsDictionaryOpen(false)}
      />

      {/* DT2 (B) Batch B&W Print Photo Optimizer Modal */}
      <Dt2BwBatchOptimizerModal
        isOpen={isBatchBwModalOpen}
        draft={draft}
        onApplyBatch={handleApplyBatchBwImages}
        onClose={() => setIsBatchBwModalOpen(false)}
      />

      {/* DT1 Evacuation Site Map Lightbox */}
      {isEvacMapOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/85 p-2 backdrop-blur-xs sm:p-5"
          role="dialog"
          aria-modal="true"
          aria-label="Sơ đồ tổng thể Đức Thành 1 (TI)"
          onClick={() => setIsEvacMapOpen(false)}
        >
          <div
            className="flex max-h-[92dvh] w-full max-w-6xl flex-col overflow-hidden rounded-xl border border-slate-700 bg-slate-900 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3 border-b border-slate-800 px-4 py-2.5 text-white">
              <div className="min-w-0">
                <h3 className="truncate text-sm font-bold">
                  Sơ đồ tổng thể Đức Thành 1 (TI)
                </h3>
                <p className="truncate text-xs text-slate-400">
                  #1 Xưởng Sản Xuất 1 · #2 Cắt Phối Hàng (hay gọi: Xưởng 3) · #21 Căn Tin &amp; May Mẫu · #22 Xưởng 2 · Tầng 2
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsEvacMapOpen(false)}
                className="rounded-lg p-1.5 text-slate-300 hover:bg-slate-800 hover:text-white"
                aria-label="Đóng sơ đồ"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="flex-1 overflow-auto bg-slate-950 p-2 sm:p-4">
              <img
                src={DT1_EVAC_MAP_IMAGE_URL}
                alt="Sơ đồ tổng thể thoát hiểm PCCC - Đức Thành 1 (TI)"
                decoding="async"
                className="mx-auto max-h-[78dvh] w-auto rounded object-contain"
              />
            </div>
          </div>
        </div>
      )}

      {/* Full-Screen Image Lightbox Preview */}
      <ImagePreviewModal
        isOpen={Boolean(inspectSession)}
        images={inspectSession?.row.images ?? []}
        initialIndex={inspectSession?.initialIndex ?? 0}
        stagingPhotos={draft.stagingPhotos}
        issueTitle={[
          inspectSession?.row.category,
          inspectSession?.row.area,
          inspectSession?.row.details,
        ]
          .filter(Boolean)
          .join(' · ')}
        onClose={() => setInspectSession(null)}
        onEditImage={(img) => {
          if (!inspectSession) return;
          handleEditExistingCroppedImage(
            inspectSession.sectionId,
            inspectSession.row.id,
            img,
          );
        }}
      />

      {/* Crop & Defect Annotation Modal */}
      <ImageCropModal
        isOpen={Boolean(cropSession)}
        imageSrc={cropSession?.imageSrc ?? ''}
        imageName={cropSession?.imageName}
        onCancel={() => setCropSession(null)}
        onConfirm={handleConfirmCrop}
      />

      {/* In-app Confirmation Modal */}
      <ConfirmModal
        isOpen={confirmState.isOpen}
        title={confirmState.title}
        message={confirmState.message}
        confirmLabel={confirmState.confirmLabel}
        danger={confirmState.danger}
        onConfirm={confirmState.onConfirm}
        onCancel={() => setConfirmState((prev) => ({ ...prev, isOpen: false }))}
      />

      {/* Toast Notification with 5s Hoàn tác (Undo) */}
      {toastMessage && (
        <div
          role="status"
          className={`fixed right-3 left-3 z-40 flex items-center justify-between gap-3 rounded-xl border border-slate-700 bg-slate-900 px-4 py-3 text-base font-medium text-white shadow-lg sm:right-6 sm:left-auto ${
            activeTab === 'quick' ? 'bottom-24' : 'bottom-4 sm:bottom-6'
          }`}
        >
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
            <span>{toastMessage}</span>
          </div>
          {toastCanUndo && undoStack.length > 0 && (
            <button
              type="button"
              onClick={handleUndo}
              className="inline-flex shrink-0 items-center gap-1 min-h-10 rounded-lg bg-white/15 px-3 text-base font-bold text-amber-300 hover:bg-white/25"
            >
              <RotateCcw className="h-3 w-3" />
              Hoàn tác
            </button>
          )}
        </div>
      )}
      <AlbumSaveReminderBanner
        draft={draft}
        activeTab={activeTab}
        isBlockedByModal={Boolean(
          cropSession ||
            inspectSession ||
            isBulkImportOpen ||
            isDictionaryOpen ||
            isCarryOverOpen ||
            isColleagueMergeOpen ||
            isClipboardBackupOpen ||
            isEvacMapOpen ||
            confirmState.isOpen,
        )}
        onNotify={(msg) => showToast(msg)}
      />
      <OfflineIndicator />
    </div>
  );
}
