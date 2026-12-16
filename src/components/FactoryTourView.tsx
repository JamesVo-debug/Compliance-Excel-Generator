import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Crop,
  Download,
  MapPin,
  Mic,
  Plus,
  Save,
  Share,
  SlidersHorizontal,
  Sparkles,
  Square,
  Sun,
  Trash2,
  X,
} from 'lucide-react';
import {
  DT1_ZONE_GROUPS,
  isTightenedFactoryZones,
  resolveFactoryZoneMatch,
  searchFactoryZones,
} from '../data/factoryZones';
import { createId } from '../data/presets';
import { ComplianceDictionary } from '../types/dictionary';
import {
  CroppedImage,
  FindingRow,
  ReportSection,
  StagingPhoto,
  TourPendingComposer,
} from '../types/report';
import { formatTimestampTime } from '../utils/dateHelpers';
import {
  markPhotosSavedToAlbum,
  recordPhotosCapturedForReminder,
} from '../utils/albumReminder';
import {
  processCameraCaptureFile,
  saveImagesBatchToAlbum,
} from '../utils/imageHelpers';
import {
  expandComplianceNoteText,
  inferCategoryWithReason,
  normalizeAreaName,
} from '../utils/notepadParser';
import { getZoneToneStyleSet } from '../utils/reportColors';

interface FactoryTourViewProps {
  sections: ReportSection[];
  factoryId?: string;
  dictionary: ComplianceDictionary;
  composer: TourPendingComposer;
  lastSavedAt: number | null;
  saveError?: string | null;
  isExporting?: boolean;
  onExportExcel: () => void;
  onOpenClipboardBackup: () => void;
  onOpenEvacMap?: () => void;
  onUpdateComposer: (
    updater: (prev: TourPendingComposer) => TourPendingComposer,
    immediateSave?: boolean,
  ) => void;
  onUpdateSavedRow: (sectionId: string, rowId: string, patch: Partial<FindingRow>) => void;
  onCommitFinding: (
    sectionId: string,
    row: FindingRow,
    stagedSourcePhotos: StagingPhoto[],
  ) => void;
  onLearnCategory: (category: string) => void;
  onLearnArea: (area: string) => void;
  onEditComposerImage: (img: CroppedImage) => void;
  onEditSavedRowImage: (sectionId: string, rowId: string, img: CroppedImage) => void;
  onInspectSavedRowImage: (sectionId: string, row: FindingRow, imgIndex: number) => void;
  onDeleteSavedRow: (sectionId: string, rowId: string) => void;
}

interface BrowserSpeechRecognitionAlternative {
  transcript: string;
  confidence: number;
}

interface BrowserSpeechRecognitionResult {
  isFinal: boolean;
  length: number;
  [index: number]: BrowserSpeechRecognitionAlternative;
}

interface BrowserSpeechRecognitionEvent extends Event {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: BrowserSpeechRecognitionResult;
  };
}

interface BrowserSpeechRecognitionErrorEvent extends Event {
  error: string;
}

interface BrowserSpeechRecognition extends EventTarget {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  abort: () => void;
  onstart: ((ev: Event) => void) | null;
  onresult: ((ev: BrowserSpeechRecognitionEvent) => void) | null;
  onerror: ((ev: BrowserSpeechRecognitionErrorEvent) => void) | null;
  onend: ((ev: Event) => void) | null;
}

type SpeechRecognitionCtor = new () => BrowserSpeechRecognition;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

function appendSpeechTranscript(existing: string, spoken: string): string {
  const cleanSpoken = spoken.trim();
  if (!cleanSpoken) return existing;
  const cleanExisting = existing.trim();
  if (!cleanExisting) return cleanSpoken;
  if (/[;,\n]$/.test(cleanExisting)) {
    return cleanExisting.endsWith('\n')
      ? `${cleanExisting}${cleanSpoken}`
      : `${cleanExisting} ${cleanSpoken}`;
  }
  return `${cleanExisting}; ${cleanSpoken}`;
}

export const FactoryTourView: React.FC<FactoryTourViewProps> = ({
  sections,
  factoryId,
  dictionary,
  composer,
  lastSavedAt,
  saveError = null,
  isExporting = false,
  onExportExcel,
  onOpenClipboardBackup,
  onOpenEvacMap,
  onUpdateComposer,
  onUpdateSavedRow,
  onCommitFinding,
  onLearnCategory,
  onLearnArea,
  onEditComposerImage,
  onEditSavedRowImage,
  onInspectSavedRowImage,
  onDeleteSavedRow,
}) => {
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const galleryInputRef = useRef<HTMLInputElement | null>(null);
  const stagedBatchRef = useRef<StagingPhoto[]>([]);

  const [editingRowId, setEditingRowId] = useState<string | null>(null);
  const [isProcessingPhoto, setIsProcessingPhoto] = useState(false);
  const [showAreaPicker, setShowAreaPicker] = useState(false);
  const [isFilteringAreaChips, setIsFilteringAreaChips] = useState(false);
  const [showOptionsDrawer, setShowOptionsDrawer] = useState(false);
  const [showSavedDrawer, setShowSavedDrawer] = useState(false);
  const [customCategoryInput, setCustomCategoryInput] = useState('');
  const [showCustomCategoryBox, setShowCustomCategoryBox] = useState(false);

  const [photoBackupNotice, setPhotoBackupNotice] = useState<string | null>(null);
  const [isSavingAlbum, setIsSavingAlbum] = useState(false);

  // Strict deliberate swipe navigation state (anti-sweaty-hand / anti-scroll)
  const swipeTouchRef = useRef<{
    startX: number;
    startY: number;
    lastX: number;
    maxYDrift: number;
    startTime: number;
    isCancelled: boolean;
  } | null>(null);
  const [swipeHint, setSwipeHint] = useState<{
    direction: 'prev' | 'next';
    ready: boolean;
  } | null>(null);

  // Native Speech-to-Text state (default: Vietnamese)
  const speechCtor = useMemo(() => getSpeechRecognitionCtor(), []);
  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null);
  const isSpeechCancelledRef = useRef(false);
  const sessionFinalRef = useRef('');
  const sessionInterimRef = useRef('');
  const [isListening, setIsListening] = useState(false);
  const [speechLang, setSpeechLang] = useState<'vi-VN' | 'en-US'>('vi-VN');
  const [liveTranscript, setLiveTranscript] = useState('');
  const [speechError, setSpeechError] = useState<string | null>(null);

  // Screen Wake Lock for factory walk
  const supportsWakeLock =
    typeof navigator !== 'undefined' && 'wakeLock' in navigator;
  const [keepScreenAwake, setKeepScreenAwake] = useState(false);
  const wakeLockSentinelRef = useRef<{ release: () => Promise<void> } | null>(null);

  useEffect(() => {
    if (!supportsWakeLock || !keepScreenAwake) {
      if (wakeLockSentinelRef.current) {
        void wakeLockSentinelRef.current.release().catch(() => {});
        wakeLockSentinelRef.current = null;
      }
      return;
    }

    let cancelled = false;
    const requestLock = async () => {
      try {
        const wl = (
          navigator as unknown as {
            wakeLock?: { request: (type: 'screen') => Promise<{ release: () => Promise<void> }> };
          }
        ).wakeLock;
        if (!wl || cancelled) return;
        const sentinel = await wl.request('screen');
        if (cancelled) {
          void sentinel.release().catch(() => {});
          return;
        }
        wakeLockSentinelRef.current = sentinel;
      } catch {
        // Silently ignore if iOS/battery saver denies wake lock
      }
    };

    void requestLock();
    const handleVisibility = () => {
      if (document.visibilityState === 'visible' && keepScreenAwake) {
        void requestLock();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', handleVisibility);
      if (wakeLockSentinelRef.current) {
        void wakeLockSentinelRef.current.release().catch(() => {});
        wakeLockSentinelRef.current = null;
      }
    };
  }, [keepScreenAwake, supportsWakeLock]);

  useEffect(() => {
    return () => {
      if (recognitionRef.current) {
        isSpeechCancelledRef.current = true;
        try {
          recognitionRef.current.abort();
        } catch {
          // ignore
        }
        recognitionRef.current = null;
      }
    };
  }, []);

  const handleStartListening = () => {
    if (!speechCtor) {
      setSpeechError(
        'Trình duyệt chưa hỗ trợ nhận diện giọng nói trực tiếp. Hãy mở bằng Safari/Chrome hoặc dùng mic trên bàn phím.',
      );
      return;
    }
    if (isListening) return;

    setSpeechError(null);
    isSpeechCancelledRef.current = false;
    sessionFinalRef.current = '';
    sessionInterimRef.current = '';
    setLiveTranscript('');

    try {
      const recognition = new speechCtor();
      recognition.lang = speechLang;
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.maxAlternatives = 1;

      recognition.onstart = () => {
        setIsListening(true);
      };

      recognition.onresult = (event) => {
        let finalText = '';
        let interimText = '';
        for (let i = 0; i < event.results.length; i += 1) {
          const result = event.results[i];
          const text = result[0]?.transcript?.trim() ?? '';
          if (!text) continue;
          if (result.isFinal) {
            finalText += (finalText ? ' ' : '') + text;
          } else {
            interimText += (interimText ? ' ' : '') + text;
          }
        }
        sessionFinalRef.current = finalText;
        sessionInterimRef.current = interimText;
        setLiveTranscript([finalText, interimText].filter(Boolean).join(' '));
      };

      recognition.onerror = (event) => {
        if (event.error === 'aborted' && isSpeechCancelledRef.current) {
          return;
        }
        if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
          setSpeechError('Chưa cấp quyền Micro. Hãy cho phép quyền Micro trong trình duyệt.');
        } else if (event.error === 'no-speech') {
          setSpeechError('Không nghe thấy giọng nói. Hãy bấm mic và nói gần hơn.');
        } else if (event.error === 'network') {
          setSpeechError('Nhận diện giọng nói cần kết nối mạng hoặc gói ngôn ngữ ngoại tuyến.');
        } else {
          setSpeechError(`Lỗi nhận diện giọng nói (${event.error}).`);
        }
      };

      recognition.onend = () => {
        recognitionRef.current = null;
        setIsListening(false);
        if (!isSpeechCancelledRef.current) {
          const captured = [sessionFinalRef.current.trim(), sessionInterimRef.current.trim()]
            .filter(Boolean)
            .join(' ')
            .trim();
          if (captured) {
            const targetRow = editingRowRef.current;
            const targetSec = activeSectionRef.current;
            if (targetRow && targetSec) {
              onUpdateSavedRow(targetSec.id, targetRow.id, {
                details: appendSpeechTranscript(targetRow.details, captured),
              });
            } else {
              onUpdateComposer(
                (prev) => ({
                  ...prev,
                  details: appendSpeechTranscript(prev.details, captured),
                  updatedAt: Date.now(),
                }),
                true,
              );
            }
          }
        }
        sessionFinalRef.current = '';
        sessionInterimRef.current = '';
        setLiveTranscript('');
      };

      recognitionRef.current = recognition;
      setIsListening(true);
      recognition.start();
    } catch {
      recognitionRef.current = null;
      setIsListening(false);
      setSpeechError('Không thể khởi động Micro trên thiết bị này.');
    }
  };

  const handleStopListening = () => {
    if (!recognitionRef.current) {
      setIsListening(false);
      return;
    }
    isSpeechCancelledRef.current = false;
    try {
      recognitionRef.current.stop();
    } catch {
      setIsListening(false);
    }
  };

  const handleCancelListening = () => {
    isSpeechCancelledRef.current = true;
    sessionFinalRef.current = '';
    sessionInterimRef.current = '';
    setLiveTranscript('');
    setSpeechError(null);
    setIsListening(false);
    if (recognitionRef.current) {
      try {
        recognitionRef.current.abort();
      } catch {
        // ignore
      }
      recognitionRef.current = null;
    }
  };

  const activeSection = useMemo(
    () => sections.find((s) => s.id === composer.sectionId) ?? sections[0],
    [sections, composer.sectionId],
  );

  const savedRows = activeSection?.rows ?? [];
  const savedRowsCount = savedRows.length;
  const editingIdx = useMemo(() => {
    if (!editingRowId) return -1;
    return savedRows.findIndex((r) => r.id === editingRowId);
  }, [editingRowId, savedRows]);

  const editingRow = editingIdx >= 0 ? savedRows[editingIdx] : null;

  useEffect(() => {
    if (editingRowId && editingIdx === -1) {
      setEditingRowId(null);
    }
  }, [editingRowId, editingIdx]);

  // Refs so SpeechRecognition onend callback always sees the latest target row/section
  const activeSectionRef = useRef(activeSection);
  activeSectionRef.current = activeSection;
  const editingRowRef = useRef(editingRow);
  editingRowRef.current = editingRow;

  const activeCategory = editingRow ? editingRow.category : composer.category;
  const activeArea = editingRow ? editingRow.area : composer.area;
  const activeDetails = editingRow ? editingRow.details : composer.details;
  const activeNotes = editingRow ? editingRow.notes : composer.notes;
  const activeImages = editingRow ? editingRow.images : composer.images;

  const updateActiveIssueFields = (
    patch: Partial<Pick<FindingRow, 'category' | 'area' | 'details' | 'notes' | 'images'>>,
    immediateSave = true,
  ) => {
    if (editingRow && activeSection) {
      onUpdateSavedRow(activeSection.id, editingRow.id, patch);
    } else {
      onUpdateComposer(
        (prev) => ({
          ...prev,
          ...patch,
          updatedAt: Date.now(),
        }),
        immediateSave,
      );
    }
  };

  const useTightenedDt1 = isTightenedFactoryZones(factoryId);

  const dt1FilteredZones = useMemo(() => {
    if (!useTightenedDt1) return [];
    const q = isFilteringAreaChips ? activeArea.trim() : '';
    return q ? searchFactoryZones(q, factoryId) : [];
  }, [useTightenedDt1, isFilteringAreaChips, activeArea, factoryId]);

  const quickAreaOptions = useMemo(() => {
    if (useTightenedDt1) {
      return [];
    }
    const seen = new Set<string>();
    const list: string[] = [];
    for (const sec of sections) {
      for (let i = sec.rows.length - 1; i >= 0; i -= 1) {
        const a = sec.rows[i].area.trim();
        if (a && !seen.has(a.toLowerCase())) {
          seen.add(a.toLowerCase());
          list.push(a);
        }
      }
    }
    for (const preset of dictionary.areas) {
      if (!seen.has(preset.toLowerCase())) {
        seen.add(preset.toLowerCase());
        list.push(preset);
      }
    }
    return list.slice(0, 14);
  }, [sections, dictionary.areas, useTightenedDt1]);

  const quickDefectChips = useMemo(() => {
    const items: { label: string; text: string; category?: string }[] = [];
    const seen = new Set<string>();
    for (const tpl of dictionary.detailTemplates) {
      const clean = tpl.trim();
      if (!clean || seen.has(clean.toLowerCase())) continue;
      seen.add(clean.toLowerCase());
      const inferred = inferCategoryWithReason(activeArea, clean, dictionary);
      items.push({
        label: clean.length > 36 ? `${clean.slice(0, 34)}…` : clean,
        text: clean,
        category: inferred.category,
      });
      if (items.length >= 8) break;
    }
    return items;
  }, [dictionary, activeArea]);

  const liveRewritePreview = useMemo(() => {
    const clean = activeDetails.trim();
    if (!clean || !composer.autoRewrite || editingRow) return null;
    const expanded = expandComplianceNoteText(activeArea, clean, dictionary);
    if (!expanded.details) return null;
    if (expanded.ruleHit) return expanded.details;
    return expanded.details.toLowerCase() !== clean.toLowerCase() ? expanded.details : null;
  }, [activeArea, activeDetails, composer.autoRewrite, editingRow, dictionary]);

  const handleCaptureFiles = async (
    files: FileList | null,
    source: 'camera' | 'gallery',
  ) => {
    if (!files || files.length === 0) return;
    const remainingSlots = Math.max(0, 3 - activeImages.length);
    if (remainingSlots === 0) return;

    const picked = Array.from(files).slice(0, remainingSlots);
    setPhotoBackupNotice(null);
    setIsProcessingPhoto(true);
    try {
      const addedCropped: CroppedImage[] = [];
      const addedStaged: StagingPhoto[] = [];
      const failedNames: string[] = [];
      for (const f of picked) {
        try {
          const pair = await processCameraCaptureFile(f);
          addedCropped.push(pair.croppedImage);
          addedStaged.push(pair.stagingPhoto);
        } catch {
          failedNames.push(f.name || 'ảnh');
        }
      }
      if (addedCropped.length > 0) {
        if (editingRow && activeSection) {
          onUpdateSavedRow(activeSection.id, editingRow.id, {
            images: [...editingRow.images, ...addedCropped].slice(0, 3),
          });
        } else {
          stagedBatchRef.current = [...stagedBatchRef.current, ...addedStaged];
          onUpdateComposer(
            (prev) => ({
              ...prev,
              images: [...prev.images, ...addedCropped].slice(0, 3),
              updatedAt: Date.now(),
            }),
            true,
          );
        }
        if (source === 'camera') {
          recordPhotosCapturedForReminder(addedCropped.length);
        }
      }
      if (failedNames.length > 0) {
        setPhotoBackupNotice(
          `Không thể đọc ${failedNames.length} ảnh (${failedNames.slice(0, 2).join(', ')}). Vui lòng thử chọn lại ảnh khác.`,
        );
      }
    } finally {
      setIsProcessingPhoto(false);
    }
  };

  const handleSaveImagesToAlbum = async (
    items: Array<{ dataUrl: string; filenameBase?: string }>,
  ) => {
    if (items.length === 0 || isSavingAlbum) return;
    setIsSavingAlbum(true);
    setPhotoBackupNotice(null);
    try {
      const result = await saveImagesBatchToAlbum(items);
      markPhotosSavedToAlbum();
      setPhotoBackupNotice(
        result.mode === 'shared'
          ? `Đã mở menu Chia sẻ cho ${result.count} ảnh — chọn "Lưu hình ảnh" để cất thẳng vào Album.`
          : `Đã tải ${result.count} ảnh (.jpg) vào thư mục Tải về trên máy.`,
      );
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') return;
      setPhotoBackupNotice('Không thể xuất ảnh vào Album lúc này.');
    } finally {
      setIsSavingAlbum(false);
    }
  };

  const handleRemoveActiveImage = (imgId: string) => {
    updateActiveIssueFields(
      { images: activeImages.filter((im) => im.id !== imgId) },
      true,
    );
  };

  const handleCommit = () => {
    if (!activeSection) return;
    if (isListening) {
      handleStopListening();
    }

    if (editingRow) {
      // Finalize normalization/category if needed and switch to a fresh Lỗi mới
      const normalizedArea = editingRow.area.trim()
        ? normalizeAreaName(editingRow.area.trim(), dictionary, factoryId)
        : '';
      if (normalizedArea && normalizedArea !== editingRow.area) {
        if (!(useTightenedDt1 && resolveFactoryZoneMatch(normalizedArea, factoryId))) {
          onLearnArea(normalizedArea);
        }
        onUpdateSavedRow(activeSection.id, editingRow.id, { area: normalizedArea });
      }
      setEditingRowId(null);
      setShowAreaPicker(false);
      setIsFilteringAreaChips(false);
      return;
    }

    const normalizedArea = composer.area.trim()
      ? normalizeAreaName(composer.area.trim(), dictionary, factoryId)
      : '';
    if (
      normalizedArea &&
      !(useTightenedDt1 && resolveFactoryZoneMatch(normalizedArea, factoryId))
    ) {
      onLearnArea(normalizedArea);
    }

    let finalDetails = composer.details.trim();
    let finalCategory = composer.category.trim();

    if (composer.autoRewrite && finalDetails) {
      const expanded = expandComplianceNoteText(normalizedArea, finalDetails, dictionary);
      if (expanded.details) {
        finalDetails = expanded.details;
      }
      if (!finalCategory && expanded.ruleHit?.rule.defaultCategory) {
        finalCategory = expanded.ruleHit.rule.defaultCategory;
      }
    }

    if (!finalCategory && (finalDetails || normalizedArea)) {
      finalCategory = inferCategoryWithReason(normalizedArea, finalDetails, dictionary).category;
    }

    if (finalCategory) {
      onLearnCategory(finalCategory);
    }

    if (!finalDetails && composer.images.length === 0) {
      return;
    }

    const row: FindingRow = {
      id: createId('row'),
      category: finalCategory,
      area: normalizedArea,
      details: finalDetails || '(Chờ bổ sung mô tả khi về bàn)',
      owner: '',
      dueDate: '',
      images: composer.images,
      notes: composer.notes.trim(),
    };

    const usedStaged = stagedBatchRef.current.filter((st) =>
      composer.images.some((im) => im.sourceId === st.id),
    );
    stagedBatchRef.current = [];

    onCommitFinding(activeSection.id, row, usedStaged);
    setShowAreaPicker(false);
  };

  const handleClearOrExitEdit = () => {
    if (isListening) {
      handleCancelListening();
    }
    if (editingRow) {
      setEditingRowId(null);
      setShowAreaPicker(false);
      return;
    }
    stagedBatchRef.current = [];
    onUpdateComposer(
      (prev) => ({
        ...prev,
        details: '',
        notes: '',
        images: [],
        updatedAt: Date.now(),
      }),
      true,
    );
  };

  const canGoPrev = editingRow ? editingIdx > 0 : savedRowsCount > 0;
  const canGoNext = editingRow !== null;

  const handleGoPrevIssue = () => {
    if (!canGoPrev || savedRowsCount === 0) return;
    if (isListening) handleStopListening();
    setShowAreaPicker(false);
    if (!editingRow) {
      setEditingRowId(savedRows[savedRowsCount - 1].id);
    } else if (editingIdx > 0) {
      setEditingRowId(savedRows[editingIdx - 1].id);
    }
  };

  const handleGoNextIssue = () => {
    if (!canGoNext) return;
    if (isListening) handleStopListening();
    setShowAreaPicker(false);
    if (editingIdx >= 0 && editingIdx < savedRowsCount - 1) {
      setEditingRowId(savedRows[editingIdx + 1].id);
    } else {
      setEditingRowId(null);
    }
  };

  const handleSwitchToNewComposer = () => {
    if (isListening) handleStopListening();
    setShowAreaPicker(false);
    setEditingRowId(null);
  };

  const recentRows = useMemo(() => {
    if (!activeSection) return [];
    return activeSection.rows
      .map((r, originalIdx) => ({ row: r, number: originalIdx + 1 }))
      .reverse();
  }, [activeSection]);

  const canSave = editingRow
    ? true
    : Boolean(composer.details.trim() || composer.images.length > 0);
  const canClear = editingRow ? true : canSave || isListening;

  const isSwipeBlockedTarget = (target: EventTarget | null): boolean => {
    if (!(target instanceof Element)) return false;
    return Boolean(
      target.closest(
        'textarea, input, select, button, a, label, [contenteditable="true"], [data-no-swipe="true"]',
      ),
    );
  };

  const resetSwipeTracking = () => {
    swipeTouchRef.current = null;
    setSwipeHint(null);
  };

  const handleContainerTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length !== 1) {
      resetSwipeTracking();
      return;
    }
    if (
      isListening ||
      showOptionsDrawer ||
      showSavedDrawer ||
      showAreaPicker ||
      isProcessingPhoto
    ) {
      resetSwipeTracking();
      return;
    }
    if (isSwipeBlockedTarget(e.target)) {
      resetSwipeTracking();
      return;
    }
    const touch = e.touches[0];
    // Avoid fighting iOS Safari system edge back/forward swipe
    if (touch.clientX < 18 || touch.clientX > window.innerWidth - 18) {
      resetSwipeTracking();
      return;
    }
    swipeTouchRef.current = {
      startX: touch.clientX,
      startY: touch.clientY,
      lastX: touch.clientX,
      maxYDrift: 0,
      startTime: performance.now(),
      isCancelled: false,
    };
    setSwipeHint(null);
  };

  const handleContainerTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    const tracker = swipeTouchRef.current;
    if (!tracker || tracker.isCancelled) return;
    if (e.touches.length !== 1) {
      tracker.isCancelled = true;
      setSwipeHint(null);
      return;
    }
    const touch = e.touches[0];
    const dy = Math.abs(touch.clientY - tracker.startY);
    if (dy > tracker.maxYDrift) {
      tracker.maxYDrift = dy;
    }
    // Cancel immediately if vertical drift suggests scrolling or clumsy hand tilt
    if (tracker.maxYDrift > 44) {
      tracker.isCancelled = true;
      setSwipeHint(null);
      return;
    }

    tracker.lastX = touch.clientX;
    const dx = touch.clientX - tracker.startX;
    const absDx = Math.abs(dx);
    const minSwipeDistance = Math.max(110, Math.round(window.innerWidth * 0.28));

    if (absDx >= 56 && absDx >= tracker.maxYDrift * 2.2) {
      const direction: 'prev' | 'next' = dx > 0 ? 'prev' : 'next';
      const allowed = direction === 'prev' ? canGoPrev : canGoNext;
      if (!allowed) {
        setSwipeHint(null);
        return;
      }
      const ready =
        absDx >= minSwipeDistance && absDx >= tracker.maxYDrift * 2.4;
      setSwipeHint((prev) =>
        prev && prev.direction === direction && prev.ready === ready
          ? prev
          : { direction, ready },
      );
    } else if (swipeHint) {
      setSwipeHint(null);
    }
  };

  const handleContainerTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    const tracker = swipeTouchRef.current;
    swipeTouchRef.current = null;
    setSwipeHint(null);

    if (!tracker || tracker.isCancelled) return;
    if (
      isListening ||
      showOptionsDrawer ||
      showSavedDrawer ||
      showAreaPicker ||
      isProcessingPhoto
    ) {
      return;
    }

    const endTouch = e.changedTouches[0];
    const finalX = endTouch ? endTouch.clientX : tracker.lastX;
    const finalY = endTouch ? endTouch.clientY : tracker.startY;
    const maxY = Math.max(tracker.maxYDrift, Math.abs(finalY - tracker.startY));
    const dx = finalX - tracker.startX;
    const absDx = Math.abs(dx);
    const elapsedMs = performance.now() - tracker.startTime;
    const velocityPxPerMs = elapsedMs > 0 ? absDx / elapsedMs : 0;
    const minSwipeDistance = Math.max(110, Math.round(window.innerWidth * 0.28));

    const isDeliberateSwipe =
      elapsedMs >= 80 &&
      elapsedMs <= 680 &&
      maxY <= 44 &&
      absDx >= minSwipeDistance &&
      absDx >= maxY * 2.4 &&
      velocityPxPerMs >= 0.28;

    if (!isDeliberateSwipe) return;

    if (dx > 0 && canGoPrev) {
      handleGoPrevIssue();
    } else if (dx < 0 && canGoNext) {
      handleGoNextIssue();
    }
  };

  return (
    <div
      onTouchStart={handleContainerTouchStart}
      onTouchMove={handleContainerTouchMove}
      onTouchEnd={handleContainerTouchEnd}
      onTouchCancel={resetSwipeTracking}
      className="mx-auto flex max-w-lg flex-col gap-3 pb-20"
    >
      {swipeHint && (
        <div className="pointer-events-none fixed inset-x-0 top-16 z-40 flex justify-center px-4">
          <div
            className={`inline-flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-xs font-semibold shadow-md backdrop-blur-sm transition-colors ${
              swipeHint.ready
                ? 'border-emerald-500 bg-emerald-600/95 text-white'
                : 'border-slate-300 bg-white/95 text-slate-700 dark:border-slate-700 dark:bg-slate-900/95 dark:text-slate-200'
            }`}
          >
            {swipeHint.direction === 'prev' ? (
              <>
                <ChevronLeft className="h-3.5 w-3.5" />
                <span>
                  {swipeHint.ready
                    ? 'Thả tay để quay lại lỗi trước'
                    : 'Vuốt mạnh hơn để quay lại lỗi trước'}
                </span>
              </>
            ) : (
              <>
                <span>
                  {swipeHint.ready
                    ? editingRow && editingIdx === savedRowsCount - 1
                      ? 'Thả tay để sang tạo lỗi mới'
                      : 'Thả tay để sang lỗi tiếp theo'
                    : 'Vuốt mạnh hơn để sang lỗi tiếp theo'}
                </span>
                <ChevronRight className="h-3.5 w-3.5" />
              </>
            )}
          </div>
        </div>
      )}
      {/* Hidden native camera & gallery pickers */}
      <input
        ref={cameraInputRef}
        type="file"
        accept="image/*,.webp,.heic,.heif"
        capture="environment"
        className="hidden"
        onChange={(e) => {
          void handleCaptureFiles(e.target.files, 'camera');
          e.target.value = '';
        }}
      />
      <input
        ref={galleryInputRef}
        type="file"
        multiple
        accept="image/*,.webp,.heic,.heif"
        className="hidden"
        onChange={(e) => {
          void handleCaptureFiles(e.target.files, 'gallery');
          e.target.value = '';
        }}
      />

      {/* Focused Main Capture Stack */}
      <div className="space-y-3">
        {/* 1. Minimal Action Header: [✕]   Ghi nhận lỗi   [⚙] [Lưu] */}
        <div className="flex items-center justify-between gap-2 px-0.5 pt-0.5">
          <button
            type="button"
            disabled={!canClear}
            onClick={handleClearOrExitEdit}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-600 transition-colors hover:bg-slate-100 disabled:opacity-35 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
            aria-label={editingRow ? 'Quay lại tạo lỗi mới' : 'Xóa nháp đang nhập'}
            title={editingRow ? 'Quay lại tạo lỗi mới' : 'Xóa nháp hiện tại'}
          >
            <X className="h-4 w-4" />
          </button>

          <div className="min-w-0 text-center">
            <h2 className="text-base font-bold tracking-tight text-slate-900 dark:text-slate-100">
              {editingRow ? `Bổ sung lỗi #${editingIdx + 1}` : 'Ghi nhận lỗi'}
            </h2>
            {saveError ? (
              <p className="text-[11px] font-medium text-red-600 dark:text-red-400">
                {saveError}
              </p>
            ) : (
              lastSavedAt && (
                <p className="font-mono-tabular text-[11px] text-slate-400 dark:text-slate-500">
                  Đã lưu {formatTimestampTime(lastSavedAt)}
                </p>
              )
            )}
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={() => setShowOptionsDrawer(true)}
              className="relative flex h-10 w-10 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-600 transition-colors hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
              aria-label="Tùy chọn nâng cao"
              title="Phân loại, Ghi chú, Giữ sáng màn hình"
            >
              <SlidersHorizontal className="h-4 w-4" />
              {(activeCategory || activeNotes.trim() || keepScreenAwake) && (
                <span className="absolute top-2 right-2 h-2 w-2 rounded-full bg-emerald-500" />
              )}
            </button>

            <button
              type="button"
              disabled={!canSave || isProcessingPhoto}
              onClick={handleCommit}
              className={`inline-flex h-10 items-center justify-center rounded-full px-5 text-sm font-bold transition-colors ${
                canSave && !isProcessingPhoto
                  ? 'bg-emerald-600 text-white shadow-xs hover:bg-emerald-700'
                  : 'bg-slate-200 text-slate-400 dark:bg-slate-800 dark:text-slate-500'
              }`}
            >
              {editingRow ? 'Xong' : 'Lưu'}
            </button>
          </div>
        </div>

        {/* 1.5. Round Arrow Navigation Bar between Saved Issues & New Composer */}
        <div className="flex items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-white px-2.5 py-1.5 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
          <button
            type="button"
            disabled={!canGoPrev}
            onClick={handleGoPrevIssue}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-slate-200 bg-slate-50 text-slate-700 transition-colors hover:bg-slate-100 disabled:opacity-30 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            aria-label="Xem lại lỗi trước"
            title="Quay lại lỗi trước để bổ sung"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>

          <div className="flex min-w-0 flex-1 items-center justify-center gap-2 text-center">
            {editingRow ? (
              <>
                <span className="font-mono-tabular truncate rounded-full bg-amber-50 px-2.5 py-0.5 text-xs font-bold text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                  Lỗi #{editingIdx + 1} / {savedRowsCount}
                </span>
                <button
                  type="button"
                  onClick={handleSwitchToNewComposer}
                  className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-emerald-600 px-2.5 py-0.5 text-[11px] font-bold text-white hover:bg-emerald-700"
                >
                  <Plus className="h-3 w-3" />
                  Mới
                </button>
              </>
            ) : (
              <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                Lỗi mới{' '}
                <span className="font-mono-tabular font-normal text-slate-400 dark:text-slate-500">
                  ({savedRowsCount > 0 ? `đã lưu ${savedRowsCount}` : 'chưa có lỗi'})
                </span>
              </span>
            )}
          </div>

          <button
            type="button"
            disabled={!canGoNext}
            onClick={handleGoNextIssue}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-slate-200 bg-slate-50 text-slate-700 transition-colors hover:bg-slate-100 disabled:opacity-30 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            aria-label="Lỗi tiếp theo"
            title={
              editingRow && editingIdx === savedRowsCount - 1
                ? 'Sang tạo lỗi mới'
                : 'Lỗi tiếp theo'
            }
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>

        {/* 2. Compact Photo Capture Strip */}
        <div className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-2.5 flex items-center justify-between gap-2">
            <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Hình ảnh ghi nhận
            </span>
            <div className="flex items-center gap-2">
              {activeImages.length > 0 && !isProcessingPhoto && (
                <button
                  type="button"
                  disabled={isSavingAlbum}
                  onClick={() =>
                    void handleSaveImagesToAlbum(
                      activeImages.map((im, i) => ({
                        dataUrl: im.dataUrl,
                        filenameBase: `KiemTra_${activeArea || 'HienTruong'}_${i + 1}`,
                      })),
                    )
                  }
                  className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-100 disabled:opacity-50 dark:border-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-300"
                  title="Lưu ảnh đang chụp vào Album ảnh điện thoại"
                >
                  <Download className="h-3 w-3" />
                  <span>{isSavingAlbum ? 'Đang lưu...' : 'Lưu Album'}</span>
                </button>
              )}
              {isProcessingPhoto ? (
                <span className="text-xs font-medium text-emerald-600 dark:text-emerald-400">
                  Đang nén ảnh...
                </span>
              ) : (
                <span className="font-mono-tabular text-xs text-slate-400 dark:text-slate-500">
                  {activeImages.length}/3
                </span>
              )}
            </div>
          </div>

          <div
            data-no-swipe="true"
            className="flex items-center gap-2.5 overflow-x-auto pb-0.5 no-scrollbar"
          >
            {/* Primary 1-Tap Camera Button */}
            <button
              type="button"
              disabled={isProcessingPhoto || activeImages.length >= 3}
              onClick={() => cameraInputRef.current?.click()}
              className="flex h-20 w-20 shrink-0 flex-col items-center justify-center gap-1 rounded-xl border border-slate-200 bg-slate-100 text-slate-700 transition-colors hover:bg-slate-200 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
              aria-label="Chụp ảnh lỗi"
              title="Chụp ảnh hiện trường"
            >
              <Camera className="h-7 w-7" />
              <span className="text-[10px] font-semibold">Chụp</span>
            </button>

            {/* Attached Thumbnails (tap to Khoanh đỏ, X to remove) */}
            {activeImages.map((img, idx) => (
              <div
                key={img.id}
                className="relative h-20 w-20 shrink-0 overflow-hidden rounded-xl border border-slate-200 bg-slate-100 dark:border-slate-700 dark:bg-slate-950"
              >
                <img
                  src={img.dataUrl}
                  alt={`Ảnh ${idx + 1}`}
                  onClick={() => {
                    if (editingRow && activeSection) {
                      onEditSavedRowImage(activeSection.id, editingRow.id, img);
                    } else {
                      onEditComposerImage(img);
                    }
                  }}
                  className="h-full w-full cursor-pointer object-cover"
                  title="Chạm để khoanh đỏ / cắt ảnh"
                />
                <button
                  type="button"
                  onClick={() => handleRemoveActiveImage(img.id)}
                  className="absolute top-1 right-1 flex h-5 w-5 items-center justify-center rounded-full bg-slate-950/75 text-white hover:bg-red-600"
                  aria-label="Xóa ảnh"
                >
                  <X className="h-3 w-3" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (editingRow && activeSection) {
                      onEditSavedRowImage(activeSection.id, editingRow.id, img);
                    } else {
                      onEditComposerImage(img);
                    }
                  }}
                  className="absolute right-1 bottom-1 flex h-5 w-5 items-center justify-center rounded bg-slate-950/70 text-white"
                  aria-label="Khoanh đỏ ảnh"
                >
                  <Crop className="h-3 w-3" />
                </button>
              </div>
            ))}

            {/* Secondary Gallery "+" Tile */}
            {activeImages.length < 3 && (
              <button
                type="button"
                disabled={isProcessingPhoto}
                onClick={() => galleryInputRef.current?.click()}
                className="flex h-20 w-16 shrink-0 flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-slate-300 bg-slate-50 text-slate-500 transition-colors hover:bg-slate-100 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-950/50 dark:text-slate-400 dark:hover:bg-slate-800"
                aria-label="Chọn từ thư viện ảnh"
                title="Chọn ảnh từ máy"
              >
                <Plus className="h-5 w-5" />
                <span className="text-[10px] font-medium">Thư viện</span>
              </button>
            )}
          </div>

          {photoBackupNotice && (
            <div className="mt-2 flex items-start justify-between gap-2 rounded-lg bg-slate-50 px-2.5 py-1.5 text-[11px] text-slate-600 dark:bg-slate-950/60 dark:text-slate-300">
              <span>{photoBackupNotice}</span>
              <button
                type="button"
                onClick={() => setPhotoBackupNotice(null)}
                className="shrink-0 rounded p-0.5 text-slate-400 hover:text-slate-600"
                aria-label="Đóng thông báo"
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          )}
        </div>

        {/* 3. Single Clean Sticky Area Pill */}
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xs dark:border-slate-800 dark:bg-slate-900">
          <button
            type="button"
            onClick={() => {
              setIsFilteringAreaChips(false);
              setShowAreaPicker((v) => !v);
            }}
            className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/60"
          >
            <div className="flex min-w-0 items-center gap-2.5">
              <MapPin className="h-4 w-4 shrink-0 text-slate-400 dark:text-slate-500" />
              <span className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                {activeArea.trim() ? `Khu vực: ${activeArea}` : 'Chọn khu vực...'}
              </span>
            </div>
            {showAreaPicker ? (
              <ChevronUp className="h-4 w-4 shrink-0 text-slate-400" />
            ) : (
              <ChevronDown className="h-4 w-4 shrink-0 text-slate-400" />
            )}
          </button>

          {showAreaPicker && (
            <div className="space-y-2.5 border-t border-slate-100 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/50">
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={activeArea}
                  onChange={(e) => {
                    setIsFilteringAreaChips(true);
                    updateActiveIssueFields({ area: e.target.value }, false);
                  }}
                  onBlur={() => {
                    const clean = activeArea.trim();
                    if (!clean) return;
                    const normalized = normalizeAreaName(clean, dictionary, factoryId);
                    if (!(useTightenedDt1 && resolveFactoryZoneMatch(normalized, factoryId))) {
                      onLearnArea(normalized);
                    }
                    updateActiveIssueFields({ area: normalized }, true);
                  }}
                  placeholder={
                    useTightenedDt1
                      ? 'Tìm / nhập khu vực ĐT1 (VD: Cắt Phối Hàng / Xưởng 3...)'
                      : 'Nhập tên khu vực (VD: Tổ cắt, Xưởng may...)'
                  }
                  className="min-w-0 flex-1 rounded-xl border border-slate-300 bg-white px-3 py-2 text-base text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none sm:text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
                {activeArea.trim() && (
                  <button
                    type="button"
                    onClick={() => {
                      setIsFilteringAreaChips(false);
                      updateActiveIssueFields({ area: '' }, true);
                    }}
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:hover:bg-slate-800"
                    title="Xóa lọc để xem toàn bộ khu vực"
                    aria-label="Xóa khu vực đang chọn"
                  >
                    <X className="h-4 w-4" />
                  </button>
                )}
              </div>

              {useTightenedDt1 ? (
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                    <span>Danh sách khu vực Đức Thành 1 (Xưởng 3 = Cắt Phối Hàng)</span>
                    {onOpenEvacMap && (
                      <button
                        type="button"
                        onClick={onOpenEvacMap}
                        className="shrink-0 font-semibold text-emerald-700 hover:underline dark:text-emerald-400"
                      >
                        Xem sơ đồ ĐT1
                      </button>
                    )}
                  </div>

                  {isFilteringAreaChips && activeArea.trim() ? (
                    <div className="flex flex-wrap gap-1.5">
                      {dt1FilteredZones.length === 0 ? (
                        <span className="text-xs text-slate-500 dark:text-slate-400">
                          Không khớp khu vực chuẩn ĐT1 — vẫn có thể giữ nguyên tên tự nhập.
                        </span>
                      ) : (
                        dt1FilteredZones.map(({ zone, matchedAlias }) => {
                          const active =
                            activeArea.trim().toLowerCase() === zone.name.toLowerCase();
                          const tone = getZoneToneStyleSet(zone.name, zone.groupId);
                          return (
                            <button
                              key={zone.name}
                              type="button"
                              onClick={() => {
                                updateActiveIssueFields({ area: zone.name }, true);
                                setIsFilteringAreaChips(false);
                                setShowAreaPicker(false);
                              }}
                              className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors ${
                                active ? tone.chipActive : tone.chipIdle
                              }`}
                            >
                              <span
                                className={`font-mono-tabular text-[10px] font-bold ${
                                  active ? tone.chipBadgeActive : tone.chipBadgeIdle
                                }`}
                              >
                                {zone.mapCode}
                              </span>
                              <span>{zone.name}</span>
                              {matchedAlias && (
                                <span className="text-[10px] opacity-75">
                                  ({matchedAlias})
                                </span>
                              )}
                            </button>
                          );
                        })
                      )}
                    </div>
                  ) : (
                    <div className="max-h-64 space-y-2 overflow-y-auto pr-0.5">
                      {DT1_ZONE_GROUPS.map((group) => {
                        const groupTone = getZoneToneStyleSet(group.label, group.id);
                        return (
                          <div key={group.id} className="space-y-1">
                            <div className={`flex items-center gap-1.5 text-[10px] font-bold tracking-wide uppercase ${groupTone.groupHeaderText}`}>
                              <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${groupTone.groupHeaderDot}`} />
                              <span>{group.label}</span>
                            </div>
                            <div className="flex flex-wrap gap-1.5">
                              {group.zones.map((zone) => {
                                const active =
                                  activeArea.trim().toLowerCase() === zone.name.toLowerCase();
                                const tone = getZoneToneStyleSet(zone.name, zone.groupId);
                                return (
                                  <button
                                    key={zone.name}
                                    type="button"
                                    onClick={() => {
                                      updateActiveIssueFields({ area: zone.name }, true);
                                      setIsFilteringAreaChips(false);
                                      setShowAreaPicker(false);
                                    }}
                                    className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-xs font-medium transition-colors ${
                                      active ? tone.chipActive : tone.chipIdle
                                    }`}
                                  >
                                    <span
                                      className={`font-mono-tabular text-[10px] font-bold ${
                                        active ? tone.chipBadgeActive : tone.chipBadgeIdle
                                      }`}
                                    >
                                      {zone.mapCode}
                                    </span>
                                    <span>{zone.name}</span>
                                    {zone.name === 'Cắt Phối Hàng' && (
                                      <span className="text-[10px] opacity-70">(X3)</span>
                                    )}
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {quickAreaOptions.map((area) => {
                    const active = activeArea.trim().toLowerCase() === area.toLowerCase();
                    const tone = getZoneToneStyleSet(area);
                    return (
                      <button
                        key={area}
                        type="button"
                        onClick={() => {
                          updateActiveIssueFields({ area }, true);
                          setShowAreaPicker(false);
                        }}
                        className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors ${
                          active ? tone.chipActive : tone.chipIdle
                        }`}
                      >
                        {area}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>

        {/* 4. Clean Description Card with Embedded Floating Mic Button */}
        <div className="relative overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xs dark:border-slate-800 dark:bg-slate-900">
          {isListening && (
            <div
              role="status"
              aria-live="polite"
              className="border-b border-red-200 bg-red-50/90 px-3.5 py-2.5 dark:border-red-900/60 dark:bg-red-950/40"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-red-700 dark:text-red-300">
                  <span className="relative flex h-2.5 w-2.5">
                    <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-red-500 opacity-75" />
                    <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-red-600" />
                  </span>
                  <span>Đang nghe ({speechLang === 'vi-VN' ? 'Tiếng Việt' : 'EN'})...</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={handleCancelListening}
                    className="rounded-lg border border-red-300 bg-white px-2.5 py-1 text-xs font-semibold text-red-600 hover:bg-red-50 dark:border-red-900 dark:bg-slate-900 dark:text-red-400"
                  >
                    Hủy
                  </button>
                  <button
                    type="button"
                    onClick={handleStopListening}
                    className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-emerald-700"
                  >
                    <Square className="h-2.5 w-2.5 fill-current" />
                    Dừng
                  </button>
                </div>
              </div>
              <p className="mt-1.5 text-xs text-slate-700 dark:text-slate-200">
                {liveTranscript || 'Hãy nói nội dung lỗi... (tự nối bằng dấu ;)'}
              </p>
            </div>
          )}

          {speechError && (
            <div className="flex items-center justify-between gap-2 border-b border-amber-200 bg-amber-50 px-3.5 py-2 text-xs text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200">
              <span>{speechError}</span>
              <button
                type="button"
                onClick={() => setSpeechError(null)}
                className="rounded p-0.5 hover:bg-amber-100 dark:hover:bg-amber-900"
                aria-label="Đóng thông báo"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          <textarea
            id="tour-details"
            rows={5}
            value={activeDetails}
            onChange={(e) =>
              updateActiveIssueFields({ details: e.target.value }, false)
            }
            onBlur={() => {
              if (!editingRow) {
                onUpdateComposer((prev) => ({ ...prev, updatedAt: Date.now() }), true);
              }
            }}
            placeholder={
              editingRow
                ? 'Nhập hoặc bấm Mic để bổ sung thêm thông tin cho lỗi này...'
                : 'Mô tả chi tiết lỗi...'
            }
            className="min-h-[168px] w-full resize-none bg-transparent px-4 pt-3.5 pr-16 pb-14 text-base leading-relaxed text-slate-900 placeholder:text-slate-400 focus:outline-none dark:text-slate-100 dark:placeholder:text-slate-500"
          />

          {/* Subtle bottom-left live rewrite hint (only if matched) */}
          {liveRewritePreview && (
            <div className="pointer-events-none absolute right-16 bottom-3 left-4 flex items-center gap-1.5 truncate text-[11px] text-emerald-700 dark:text-emerald-400">
              <Sparkles className="h-3 w-3 shrink-0" />
              <span className="truncate">Chuẩn hóa: {liveRewritePreview}</span>
            </div>
          )}

          {/* Embedded Floating Mic Start/Stop Button */}
          <button
            type="button"
            onClick={isListening ? handleStopListening : handleStartListening}
            className={`absolute right-3 bottom-3 flex h-11 w-11 items-center justify-center rounded-full shadow-sm transition-all ${
              isListening
                ? 'bg-red-600 text-white ring-4 ring-red-500/25 hover:bg-red-700'
                : 'bg-slate-900 text-white hover:bg-slate-800 dark:bg-slate-700 dark:text-white dark:hover:bg-slate-600'
            }`}
            aria-label={isListening ? 'Dừng ghi âm và chèn văn bản' : 'Đọc mô tả bằng giọng nói'}
            title={isListening ? 'Dừng & Chèn (;)' : 'Đọc mô tả (Tiếng Việt)'}
          >
            {isListening ? (
              <Square className="h-4 w-4 fill-current" />
            ) : (
              <Mic className="h-5 w-5" />
            )}
          </button>
        </div>
      </div>

      {/* 5. Slim Docked Bottom Utility Bar with Oversized Raised Round Save Button */}
      <div
        data-no-swipe="true"
        className="fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-md dark:border-slate-800 dark:bg-slate-900/95"
      >
        <div className="relative mx-auto flex h-11 max-w-lg items-center justify-between px-4">
          <button
            type="button"
            onClick={() => setShowSavedDrawer(true)}
            className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 sm:text-sm dark:text-slate-300 dark:hover:bg-slate-800"
          >
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
            <span>Đã lưu: {recentRows.length}</span>
          </button>

          <button
            type="button"
            onClick={onOpenClipboardBackup}
            className="absolute -top-9 left-1/2 flex h-[72px] w-[72px] -translate-x-1/2 flex-col items-center justify-center gap-0.5 rounded-full border-2 border-slate-900 bg-slate-900 text-white shadow-lg ring-4 ring-slate-50 transition-transform hover:scale-105 active:scale-95 dark:border-emerald-400/80 dark:bg-emerald-600 dark:text-white dark:ring-slate-950"
            title="Quick Save / Load tiến độ (chống mất dữ liệu khi tắt app)"
            aria-label="Save tiến độ (Quick Save / Load)"
          >
            <Save className="h-6 w-6" />
            <span className="text-[11px] leading-none font-bold tracking-wide">
              Save
            </span>
          </button>

          <button
            type="button"
            disabled={isExporting}
            onClick={onExportExcel}
            className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-semibold text-slate-900 transition-colors hover:bg-slate-100 disabled:opacity-50 sm:text-sm dark:text-slate-100 dark:hover:bg-slate-800"
          >
            <Share className="h-4 w-4 shrink-0" />
            <span>{isExporting ? 'Đang xuất...' : 'Xuất Excel'}</span>
          </button>
        </div>
      </div>

      {/* Options Sheet (Category, Section, Notes, Mic Lang, Wake Lock, Quick Phrases) */}
      {showOptionsDrawer && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/60 p-0 backdrop-blur-[1px] sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Tùy chọn ghi nhận lỗi"
          onClick={() => setShowOptionsDrawer(false)}
        >
          <div
            className="max-h-[85dvh] w-full max-w-md space-y-4 overflow-y-auto rounded-t-2xl border border-slate-200 bg-white p-5 shadow-xl sm:rounded-2xl dark:border-slate-700 dark:bg-slate-900"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                Tùy chọn ghi nhận
              </h3>
              <button
                type="button"
                onClick={() => setShowOptionsDrawer(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                aria-label="Đóng"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {sections.length > 1 && (
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-400">
                  Mục lưu lỗi
                </label>
                <select
                  value={activeSection?.id ?? ''}
                  onChange={(e) =>
                    onUpdateComposer(
                      (prev) => ({
                        ...prev,
                        sectionId: e.target.value,
                        updatedAt: Date.now(),
                      }),
                      true,
                    )
                  }
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                >
                  {sections.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.title || 'LỖI MỚI'}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-400">
                Phân loại (mặc định tự đoán theo mô tả)
              </label>
              <select
                value={
                  dictionary.categories.includes(activeCategory)
                    ? activeCategory
                    : activeCategory
                      ? '__custom__'
                      : ''
                }
                onChange={(e) => {
                  if (e.target.value === '__add_new__') {
                    setShowCustomCategoryBox(true);
                    return;
                  }
                  updateActiveIssueFields({ category: e.target.value }, true);
                }}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                <option value="">Tự đoán theo mô tả</option>
                {activeCategory &&
                  !dictionary.categories.includes(activeCategory) && (
                    <option value="__custom__">{activeCategory}</option>
                  )}
                {dictionary.categories.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
                <option value="__add_new__">+ Thêm phân loại mới...</option>
              </select>

              {showCustomCategoryBox && (
                <div className="mt-2 flex items-center gap-1.5">
                  <input
                    type="text"
                    value={customCategoryInput}
                    onChange={(e) => setCustomCategoryInput(e.target.value)}
                    placeholder="Tên phân loại mới"
                    className="flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const val = customCategoryInput.trim();
                      if (val) {
                        onLearnCategory(val);
                        updateActiveIssueFields({ category: val }, true);
                      }
                      setCustomCategoryInput('');
                      setShowCustomCategoryBox(false);
                    }}
                    className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white dark:bg-slate-100 dark:text-slate-900"
                  >
                    Lưu
                  </button>
                </div>
              )}
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-400">
                Ghi chú thêm
              </label>
              <input
                type="text"
                value={activeNotes}
                onChange={(e) =>
                  updateActiveIssueFields({ notes: e.target.value }, false)
                }
                placeholder="Ghi chú nhắc việc hoặc trao đổi với tổ trưởng..."
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-400">
                  Ngôn ngữ Mic
                </label>
                <select
                  value={speechLang}
                  onChange={(e) => setSpeechLang(e.target.value as 'vi-VN' | 'en-US')}
                  className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-xs font-medium text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                >
                  <option value="vi-VN">Tiếng Việt (vi-VN)</option>
                  <option value="en-US">English (en-US)</option>
                </select>
              </div>

              {supportsWakeLock && (
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-400">
                    Màn hình khi đi xưởng
                  </label>
                  <button
                    type="button"
                    onClick={() => setKeepScreenAwake((v) => !v)}
                    className={`flex w-full items-center justify-center gap-1.5 rounded-xl border px-2.5 py-2 text-xs font-semibold transition-colors ${
                      keepScreenAwake
                        ? 'border-amber-400 bg-amber-50 text-amber-900 dark:border-amber-700 dark:bg-amber-950/60 dark:text-amber-200'
                        : 'border-slate-300 bg-white text-slate-700 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200'
                    }`}
                  >
                    <Sun className="h-3.5 w-3.5" />
                    {keepScreenAwake ? 'Đang giữ sáng' : 'Giữ sáng màn hình'}
                  </button>
                </div>
              )}
            </div>

            <label className="flex cursor-pointer items-center justify-between rounded-xl border border-slate-200 px-3 py-2.5 text-xs font-medium text-slate-700 dark:border-slate-800 dark:text-slate-300">
              <span>Tự chuẩn hóa câu khi bấm Lưu</span>
              <input
                type="checkbox"
                checked={composer.autoRewrite}
                onChange={(e) =>
                  onUpdateComposer(
                    (prev) => ({
                      ...prev,
                      autoRewrite: e.target.checked,
                      updatedAt: Date.now(),
                    }),
                    true,
                  )
                }
                className="h-4 w-4 rounded accent-slate-900 dark:accent-slate-100"
              />
            </label>

            {quickDefectChips.length > 0 && (
              <div>
                <div className="mb-1.5 text-xs font-semibold text-slate-600 dark:text-slate-400">
                  Chạm nhanh mẫu lỗi
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {quickDefectChips.map((chip, idx) => (
                    <button
                      key={`${chip.text}_${idx}`}
                      type="button"
                      onClick={() => {
                        updateActiveIssueFields(
                          {
                            details: appendSpeechTranscript(activeDetails, chip.text),
                            category: activeCategory || chip.category || '',
                          },
                          true,
                        );
                        setShowOptionsDrawer(false);
                      }}
                      className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                    >
                      + {chip.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="border-t border-slate-100 pt-3 text-center text-[11px] text-slate-400 dark:border-slate-800 dark:text-slate-500">
              Phát triển bởi <span className="font-medium text-slate-600 dark:text-slate-300">Tân Võ</span> ·{' '}
              <a
                href="mailto:James.vo@dtuniforms.com"
                className="hover:text-slate-700 hover:underline dark:hover:text-slate-300"
              >
                James.vo@dtuniforms.com
              </a>
            </div>
          </div>
        </div>
      )}

      {/* Saved Findings Sheet */}
      {showSavedDrawer && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/60 p-0 backdrop-blur-[1px] sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Danh sách lỗi đã lưu"
          onClick={() => setShowSavedDrawer(false)}
        >
          <div
            className="flex max-h-[82dvh] w-full max-w-lg flex-col rounded-t-2xl border border-slate-200 bg-white shadow-xl sm:rounded-2xl dark:border-slate-700 dark:bg-slate-900"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2 border-b border-slate-200 px-4 py-3 dark:border-slate-800">
              <div className="min-w-0">
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  Đã ghi nhận trong {activeSection?.title || 'LỖI MỚI'} ({recentRows.length})
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Mới nhất hiển thị ở trên cùng
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                {recentRows.some((r) => r.row.images.length > 0) && (
                  <button
                    type="button"
                    disabled={isSavingAlbum}
                    onClick={() => {
                      const allImages = recentRows.flatMap(({ row, number }) =>
                        row.images.map((im, idx) => ({
                          dataUrl: im.dataUrl,
                          filenameBase: `Loi_${number}_${row.area || 'KiemTra'}_${idx + 1}`,
                        })),
                      );
                      void handleSaveImagesToAlbum(allImages);
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-100 disabled:opacity-50 dark:border-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-300"
                    title="Lưu toàn bộ ảnh đã chụp trong buổi đi xưởng vào Album điện thoại"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>Lưu tất cả ảnh</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setShowSavedDrawer(false)}
                  className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                  aria-label="Đóng"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="flex-1 space-y-2.5 overflow-y-auto p-4">
              {recentRows.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-300 px-4 py-10 text-center text-xs text-slate-500 dark:border-slate-700 dark:text-slate-400">
                  Chưa có lỗi nào được lưu.
                </div>
              ) : (
                recentRows.map(({ row, number }) => (
                  <div
                    key={row.id}
                    className={`rounded-xl border p-3 ${
                      editingRowId === row.id
                        ? 'border-amber-400 bg-amber-50/70 dark:border-amber-700 dark:bg-amber-950/30'
                        : 'border-slate-200 bg-slate-50/60 dark:border-slate-800 dark:bg-slate-950/50'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingRowId(row.id);
                          setShowSavedDrawer(false);
                        }}
                        className="min-w-0 flex-1 space-y-1 text-left"
                        title="Chạm để quay lại xem và bổ sung lỗi này"
                      >
                        <div className="flex flex-wrap items-center gap-1.5 text-xs">
                          <span className="font-mono-tabular font-bold text-slate-900 dark:text-slate-100">
                            #{number}
                          </span>
                          {row.category && (
                            <span className="rounded bg-white px-1.5 py-0.5 text-[11px] font-semibold text-slate-800 dark:bg-slate-800 dark:text-slate-200">
                              {row.category}
                            </span>
                          )}
                          {row.area && (
                            <span className="font-medium text-slate-600 dark:text-slate-300">
                              · {row.area}
                            </span>
                          )}
                          <span className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                            Chạm để sửa/bổ sung
                          </span>
                        </div>
                        <p className="text-sm leading-snug text-slate-900 dark:text-slate-100">
                          {row.details}
                        </p>
                        {row.notes && (
                          <p className="text-xs text-slate-500 dark:text-slate-400">
                            Ghi chú: {row.notes}
                          </p>
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={() => activeSection && onDeleteSavedRow(activeSection.id, row.id)}
                        className="shrink-0 rounded-md p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/50 dark:hover:text-red-400"
                        title="Xóa dòng lỗi này"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>

                    {row.images.length > 0 && (
                      <div className="mt-2.5 flex flex-wrap items-center gap-2">
                        {row.images.map((im, imIdx) => (
                          <div
                            key={im.id}
                            className="relative overflow-hidden rounded-lg border border-slate-200 bg-slate-100 dark:border-slate-700 dark:bg-slate-950"
                          >
                            <img
                              src={im.dataUrl}
                              alt={`Ảnh #${number}-${imIdx + 1}`}
                              onClick={() => {
                                if (!activeSection) return;
                                setShowSavedDrawer(false);
                                onInspectSavedRowImage(activeSection.id, row, imIdx);
                              }}
                              className="h-16 w-20 cursor-zoom-in object-cover"
                            />
                            <button
                              type="button"
                              onClick={() => {
                                if (!activeSection) return;
                                setShowSavedDrawer(false);
                                onEditSavedRowImage(activeSection.id, row.id, im);
                              }}
                              className="absolute right-1 bottom-1 rounded bg-slate-950/75 p-1 text-white hover:bg-slate-900"
                              title="Cắt & Khoanh đỏ"
                            >
                              <Crop className="h-3 w-3" />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
