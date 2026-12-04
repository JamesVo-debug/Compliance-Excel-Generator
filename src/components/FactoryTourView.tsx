import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Crop,
  MapPin,
  Mic,
  Plus,
  Share,
  SlidersHorizontal,
  Sparkles,
  Square,
  Sun,
  Trash2,
  X,
} from 'lucide-react';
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
import { processCameraCaptureFile } from '../utils/imageHelpers';
import {
  inferCategoryWithReason,
  matchPhraseRewriteRule,
  normalizeAreaName,
} from '../utils/notepadParser';

interface FactoryTourViewProps {
  sections: ReportSection[];
  dictionary: ComplianceDictionary;
  composer: TourPendingComposer;
  lastSavedAt: number | null;
  isExporting?: boolean;
  onExportExcel: () => void;
  onUpdateComposer: (
    updater: (prev: TourPendingComposer) => TourPendingComposer,
    immediateSave?: boolean,
  ) => void;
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
  dictionary,
  composer,
  lastSavedAt,
  isExporting = false,
  onExportExcel,
  onUpdateComposer,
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

  const [isProcessingPhoto, setIsProcessingPhoto] = useState(false);
  const [showAreaPicker, setShowAreaPicker] = useState(false);
  const [showOptionsDrawer, setShowOptionsDrawer] = useState(false);
  const [showSavedDrawer, setShowSavedDrawer] = useState(false);
  const [customCategoryInput, setCustomCategoryInput] = useState('');
  const [showCustomCategoryBox, setShowCustomCategoryBox] = useState(false);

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

  const quickAreaOptions = useMemo(() => {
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
  }, [sections, dictionary.areas]);

  const quickDefectChips = useMemo(() => {
    const items: { label: string; text: string; category?: string }[] = [];
    const seen = new Set<string>();
    for (const tpl of dictionary.detailTemplates) {
      const clean = tpl.trim();
      if (!clean || seen.has(clean.toLowerCase())) continue;
      seen.add(clean.toLowerCase());
      const inferred = inferCategoryWithReason(composer.area, clean, dictionary);
      items.push({
        label: clean.length > 36 ? `${clean.slice(0, 34)}…` : clean,
        text: clean,
        category: inferred.category,
      });
      if (items.length >= 8) break;
    }
    return items;
  }, [dictionary, composer.area]);

  const liveRewritePreview = useMemo(() => {
    const clean = composer.details.trim();
    if (!clean || !composer.autoRewrite) return null;
    const ruleHit = matchPhraseRewriteRule(composer.area, clean, dictionary);
    return ruleHit ? ruleHit.rule.rewriteDetails : null;
  }, [composer.area, composer.details, composer.autoRewrite, dictionary]);

  const handleCaptureFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const remainingSlots = Math.max(0, 3 - composer.images.length);
    if (remainingSlots === 0) return;

    const picked = Array.from(files).slice(0, remainingSlots);
    setIsProcessingPhoto(true);
    try {
      const addedCropped: CroppedImage[] = [];
      const addedStaged: StagingPhoto[] = [];
      for (const f of picked) {
        const pair = await processCameraCaptureFile(f);
        addedCropped.push(pair.croppedImage);
        addedStaged.push(pair.stagingPhoto);
      }
      stagedBatchRef.current = [...stagedBatchRef.current, ...addedStaged];

      onUpdateComposer(
        (prev) => ({
          ...prev,
          images: [...prev.images, ...addedCropped].slice(0, 3),
          updatedAt: Date.now(),
        }),
        true,
      );
    } finally {
      setIsProcessingPhoto(false);
    }
  };

  const handleRemoveComposerImage = (imgId: string) => {
    onUpdateComposer(
      (prev) => ({
        ...prev,
        images: prev.images.filter((im) => im.id !== imgId),
        updatedAt: Date.now(),
      }),
      true,
    );
  };

  const handleCommit = () => {
    if (!activeSection) return;
    if (isListening) {
      handleStopListening();
    }

    const normalizedArea = composer.area.trim()
      ? normalizeAreaName(composer.area.trim(), dictionary)
      : '';
    if (normalizedArea) {
      onLearnArea(normalizedArea);
    }

    let finalDetails = composer.details.trim();
    let finalCategory = composer.category.trim();

    if (composer.autoRewrite && finalDetails) {
      const ruleHit = matchPhraseRewriteRule(normalizedArea, finalDetails, dictionary);
      if (ruleHit) {
        finalDetails = ruleHit.rule.rewriteDetails;
        if (!finalCategory && ruleHit.rule.defaultCategory) {
          finalCategory = ruleHit.rule.defaultCategory;
        }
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

  const handleClearComposer = () => {
    if (isListening) {
      handleCancelListening();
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

  const recentRows = useMemo(() => {
    if (!activeSection) return [];
    return activeSection.rows
      .map((r, originalIdx) => ({ row: r, number: originalIdx + 1 }))
      .reverse();
  }, [activeSection]);

  const canSave = Boolean(
    composer.details.trim() || composer.images.length > 0,
  );
  const canClear = canSave || isListening;

  return (
    <div className="mx-auto flex min-h-[calc(100dvh-7.5rem)] max-w-lg flex-col justify-between gap-3 pb-2">
      {/* Hidden native camera & gallery pickers */}
      <input
        ref={cameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={(e) => {
          void handleCaptureFiles(e.target.files);
          e.target.value = '';
        }}
      />
      <input
        ref={galleryInputRef}
        type="file"
        multiple
        accept="image/*,.webp"
        className="hidden"
        onChange={(e) => {
          void handleCaptureFiles(e.target.files);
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
            onClick={handleClearComposer}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-600 transition-colors hover:bg-slate-100 disabled:opacity-35 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
            aria-label="Xóa nháp đang nhập"
            title="Xóa nháp hiện tại"
          >
            <X className="h-4 w-4" />
          </button>

          <div className="min-w-0 text-center">
            <h2 className="text-base font-bold tracking-tight text-slate-900 dark:text-slate-100">
              Ghi nhận lỗi
            </h2>
            {lastSavedAt && (
              <p className="font-mono-tabular text-[11px] text-slate-400 dark:text-slate-500">
                Đã lưu {formatTimestampTime(lastSavedAt)}
              </p>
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
              {(composer.category || composer.notes.trim() || keepScreenAwake) && (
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
              Lưu
            </button>
          </div>
        </div>

        {/* 2. Compact Photo Capture Strip */}
        <div className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-2.5 flex items-center justify-between">
            <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Hình ảnh ghi nhận
            </span>
            {isProcessingPhoto ? (
              <span className="text-xs font-medium text-emerald-600 dark:text-emerald-400">
                Đang nén ảnh...
              </span>
            ) : (
              <span className="font-mono-tabular text-xs text-slate-400 dark:text-slate-500">
                {composer.images.length}/3
              </span>
            )}
          </div>

          <div className="flex items-center gap-2.5 overflow-x-auto pb-0.5 no-scrollbar">
            {/* Primary 1-Tap Camera Button */}
            <button
              type="button"
              disabled={isProcessingPhoto || composer.images.length >= 3}
              onClick={() => cameraInputRef.current?.click()}
              className="flex h-20 w-20 shrink-0 flex-col items-center justify-center gap-1 rounded-xl border border-slate-200 bg-slate-100 text-slate-700 transition-colors hover:bg-slate-200 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
              aria-label="Chụp ảnh lỗi"
              title="Chụp ảnh hiện trường"
            >
              <Camera className="h-7 w-7" />
              <span className="text-[10px] font-semibold">Chụp</span>
            </button>

            {/* Attached Thumbnails (tap to Khoanh đỏ, X to remove) */}
            {composer.images.map((img, idx) => (
              <div
                key={img.id}
                className="relative h-20 w-20 shrink-0 overflow-hidden rounded-xl border border-slate-200 bg-slate-100 dark:border-slate-700 dark:bg-slate-950"
              >
                <img
                  src={img.dataUrl}
                  alt={`Ảnh ${idx + 1}`}
                  onClick={() => onEditComposerImage(img)}
                  className="h-full w-full cursor-pointer object-cover"
                  title="Chạm để khoanh đỏ / cắt ảnh"
                />
                <button
                  type="button"
                  onClick={() => handleRemoveComposerImage(img.id)}
                  className="absolute top-1 right-1 flex h-5 w-5 items-center justify-center rounded-full bg-slate-950/75 text-white hover:bg-red-600"
                  aria-label="Xóa ảnh"
                >
                  <X className="h-3 w-3" />
                </button>
                <button
                  type="button"
                  onClick={() => onEditComposerImage(img)}
                  className="absolute right-1 bottom-1 flex h-5 w-5 items-center justify-center rounded bg-slate-950/70 text-white"
                  aria-label="Khoanh đỏ ảnh"
                >
                  <Crop className="h-3 w-3" />
                </button>
              </div>
            ))}

            {/* Secondary Gallery "+" Tile */}
            {composer.images.length < 3 && (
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
        </div>

        {/* 3. Single Clean Sticky Area Pill */}
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xs dark:border-slate-800 dark:bg-slate-900">
          <button
            type="button"
            onClick={() => setShowAreaPicker((v) => !v)}
            className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/60"
          >
            <div className="flex min-w-0 items-center gap-2.5">
              <MapPin className="h-4 w-4 shrink-0 text-slate-400 dark:text-slate-500" />
              <span className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                {composer.area.trim() ? `Khu vực: ${composer.area}` : 'Chọn khu vực...'}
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
              <input
                type="text"
                value={composer.area}
                onChange={(e) =>
                  onUpdateComposer(
                    (prev) => ({
                      ...prev,
                      area: e.target.value,
                      updatedAt: Date.now(),
                    }),
                    false,
                  )
                }
                onBlur={() => {
                  const clean = composer.area.trim();
                  if (!clean) return;
                  const normalized = normalizeAreaName(clean, dictionary);
                  onLearnArea(normalized);
                  onUpdateComposer(
                    (prev) => ({ ...prev, area: normalized, updatedAt: Date.now() }),
                    true,
                  );
                }}
                placeholder="Nhập tên khu vực (VD: Tổ cắt, Xưởng may...)"
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-base text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none sm:text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              />
              <div className="flex flex-wrap gap-1.5">
                {quickAreaOptions.map((area) => {
                  const active = composer.area.trim().toLowerCase() === area.toLowerCase();
                  return (
                    <button
                      key={area}
                      type="button"
                      onClick={() => {
                        onUpdateComposer(
                          (prev) => ({ ...prev, area, updatedAt: Date.now() }),
                          true,
                        );
                        setShowAreaPicker(false);
                      }}
                      className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors ${
                        active
                          ? 'border-slate-900 bg-slate-900 text-white dark:border-slate-100 dark:bg-slate-100 dark:text-slate-900'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800'
                      }`}
                    >
                      {area}
                    </button>
                  );
                })}
              </div>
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
            value={composer.details}
            onChange={(e) =>
              onUpdateComposer(
                (prev) => ({
                  ...prev,
                  details: e.target.value,
                  updatedAt: Date.now(),
                }),
                false,
              )
            }
            onBlur={() =>
              onUpdateComposer((prev) => ({ ...prev, updatedAt: Date.now() }), true)
            }
            placeholder="Mô tả chi tiết lỗi..."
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

      {/* 5. Clean Bottom Utility Bar */}
      <div className="flex items-center justify-between border-t border-slate-200 pt-3 dark:border-slate-800">
        <button
          type="button"
          onClick={() => setShowSavedDrawer(true)}
          className="inline-flex items-center gap-2 rounded-xl px-2 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
        >
          <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
          <span>Đã lưu: {recentRows.length} lỗi</span>
        </button>

        <button
          type="button"
          disabled={isExporting}
          onClick={onExportExcel}
          className="inline-flex items-center gap-2 rounded-xl px-3 py-2 text-sm font-semibold text-slate-900 transition-colors hover:bg-slate-100 disabled:opacity-50 dark:text-slate-100 dark:hover:bg-slate-800"
        >
          <Share className="h-4 w-4" />
          <span>{isExporting ? 'Đang xuất...' : 'Xuất dữ liệu'}</span>
        </button>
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
                  dictionary.categories.includes(composer.category)
                    ? composer.category
                    : composer.category
                      ? '__custom__'
                      : ''
                }
                onChange={(e) => {
                  if (e.target.value === '__add_new__') {
                    setShowCustomCategoryBox(true);
                    return;
                  }
                  onUpdateComposer(
                    (prev) => ({
                      ...prev,
                      category: e.target.value,
                      updatedAt: Date.now(),
                    }),
                    true,
                  );
                }}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                <option value="">Tự đoán theo mô tả</option>
                {composer.category &&
                  !dictionary.categories.includes(composer.category) && (
                    <option value="__custom__">{composer.category}</option>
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
                        onUpdateComposer(
                          (prev) => ({ ...prev, category: val, updatedAt: Date.now() }),
                          true,
                        );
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
                value={composer.notes}
                onChange={(e) =>
                  onUpdateComposer(
                    (prev) => ({
                      ...prev,
                      notes: e.target.value,
                      updatedAt: Date.now(),
                    }),
                    false,
                  )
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
                        onUpdateComposer(
                          (prev) => ({
                            ...prev,
                            details: appendSpeechTranscript(prev.details, chip.text),
                            category: prev.category || chip.category || '',
                            updatedAt: Date.now(),
                          }),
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
            <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3 dark:border-slate-800">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  Đã ghi nhận trong {activeSection?.title || 'LỖI MỚI'} ({recentRows.length})
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Mới nhất hiển thị ở trên cùng
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowSavedDrawer(false)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                aria-label="Đóng"
              >
                <X className="h-4 w-4" />
              </button>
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
                    className="rounded-xl border border-slate-200 bg-slate-50/60 p-3 dark:border-slate-800 dark:bg-slate-950/50"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1 space-y-1">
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
                        </div>
                        <p className="text-sm leading-snug text-slate-900 dark:text-slate-100">
                          {row.details}
                        </p>
                        {row.notes && (
                          <p className="text-xs text-slate-500 dark:text-slate-400">
                            Ghi chú: {row.notes}
                          </p>
                        )}
                      </div>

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
