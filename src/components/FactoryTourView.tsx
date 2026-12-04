import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Crop,
  ImagePlus,
  MapPin,
  Mic,
  Plus,
  RotateCcw,
  ShieldCheck,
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
import { estimateDataUrlKb, processCameraCaptureFile } from '../utils/imageHelpers';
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
  const [customCategoryInput, setCustomCategoryInput] = useState('');
  const [showCustomCategoryBox, setShowCustomCategoryBox] = useState(false);
  const [showOptionalNotes, setShowOptionalNotes] = useState(false);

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
        'Trình duyệt này chưa hỗ trợ nhận diện giọng nói trực tiếp. Hãy mở bằng Chrome/Safari hoặc dùng nút mic trên bàn phím.',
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
          setSpeechError('Chưa cấp quyền Micro. Hãy cho phép quyền Micro trong cài đặt trình duyệt.');
        } else if (event.error === 'no-speech') {
          setSpeechError('Không nghe thấy giọng nói. Hãy thử bấm Đọc mic lại và nói gần micro hơn.');
        } else if (event.error === 'network') {
          setSpeechError('Nhận diện giọng nói cần kết nối mạng hoặc gói ngôn ngữ ngoại tuyến trên máy.');
        } else {
          setSpeechError(`Không thể nhận diện giọng nói (${event.error}).`);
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

  // Combine dictionary areas + areas recently used in this report so 1-tap switching is effortless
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

  // Quick-tap defect phrases for noisy floor walks where typing is slow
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
      if (items.length >= 10) break;
    }
    return items;
  }, [dictionary, composer.area]);

  // Live rewrite / category inference preview while walking
  const liveSuggestion = useMemo(() => {
    const clean = composer.details.trim();
    if (!clean) return null;
    const ruleHit = matchPhraseRewriteRule(composer.area, clean, dictionary);
    const catHit = inferCategoryWithReason(composer.area, clean, dictionary);
    return {
      rewrittenText: ruleHit ? ruleHit.rule.rewriteDetails : null,
      inferredCategory: ruleHit?.rule.defaultCategory || catHit.category,
      matchedKeyword: ruleHit?.matchedPattern || catHit.matchedKeyword,
    };
  }, [composer.area, composer.details, dictionary]);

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
        true, // Flush immediately to IndexedDB before user locks screen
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
    setShowOptionalNotes(false);
  };

  const handleClearComposer = () => {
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

  return (
    <div className="mx-auto max-w-2xl space-y-4 pb-12">
      {/* iOS Lock-Screen Survival, JPG Compatibility & Wake Lock Status Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50/90 px-3.5 py-2.5 text-xs text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-200">
        <div className="flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
          <span>
            <strong>Chế độ Đi Xưởng</strong> · Ảnh tự nén <strong>.jpg</strong> (chuẩn Zalo/Outlook) &amp; lưu ngay vào máy
          </span>
        </div>
        <div className="flex items-center gap-2">
          {supportsWakeLock && (
            <button
              type="button"
              onClick={() => setKeepScreenAwake((v) => !v)}
              className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[11px] font-semibold transition-colors ${
                keepScreenAwake
                  ? 'border-amber-400 bg-amber-100 text-amber-900 dark:border-amber-700 dark:bg-amber-900/60 dark:text-amber-200'
                  : 'border-emerald-300 bg-white/80 text-emerald-800 hover:bg-white dark:border-emerald-800 dark:bg-slate-900 dark:text-emerald-300'
              }`}
              title="Giữ màn hình không tự tắt khi đi kiểm tra xưởng"
            >
              <Sun className="h-3 w-3" />
              {keepScreenAwake ? 'Đang giữ sáng' : 'Giữ sáng màn hình'}
            </button>
          )}
          {lastSavedAt && (
            <span className="font-mono-tabular text-[11px] font-semibold text-emerald-800 dark:text-emerald-300">
              Đã lưu {formatTimestampTime(lastSavedAt)}
            </span>
          )}
        </div>
      </div>

      {/* Main One-Thumb Capture Card */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs dark:border-slate-800 dark:bg-slate-900">
        {/* Section + Sticky Category & Area Bar */}
        <div className="space-y-3 border-b border-slate-200 bg-slate-50/80 p-3.5 sm:p-4 dark:border-slate-800 dark:bg-slate-950/60">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
              Vị trí hiện tại (tự giữ nguyên cho ảnh tiếp theo)
            </span>
            {sections.length > 1 && (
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
                aria-label="Chọn mục lưu lỗi"
                className="rounded border border-slate-300 bg-white px-2 py-1 text-xs font-semibold text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              >
                {sections.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.title || 'LỖI MỚI'}
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {/* Phân loại dropdown + custom add */}
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                Phân loại
              </label>
              <div className="flex items-center gap-1.5">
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
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-base font-semibold text-slate-900 focus:border-slate-900 focus:outline-none sm:text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:focus:border-slate-400"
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
              </div>

              {showCustomCategoryBox && (
                <div className="mt-1.5 flex items-center gap-1.5">
                  <input
                    type="text"
                    value={customCategoryInput}
                    onChange={(e) => setCustomCategoryInput(e.target.value)}
                    placeholder="Tên phân loại mới"
                    className="flex-1 rounded border border-slate-300 bg-white px-2.5 py-1.5 text-base text-slate-900 sm:text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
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
                    className="rounded bg-slate-900 px-2.5 py-1.5 text-xs font-semibold text-white dark:bg-slate-100 dark:text-slate-900"
                  >
                    Lưu
                  </button>
                </div>
              )}
            </div>

            {/* Khu vực sticky input + quick chips */}
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                Khu vực
              </label>
              <div className="relative flex items-center">
                <MapPin className="pointer-events-none absolute left-2.5 h-4 w-4 text-slate-400" />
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
                  placeholder="VD: Tổ cắt, Xưởng may..."
                  className="w-full rounded-lg border border-slate-300 bg-white py-2 pr-3 pl-8 text-base font-medium text-slate-900 placeholder:font-normal placeholder:text-slate-400 focus:border-slate-900 focus:outline-none sm:text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-slate-400"
                />
              </div>
            </div>
          </div>

          {/* 1-Tap Quick Area Strip */}
          <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-0.5">
            {quickAreaOptions.map((area) => {
              const active = composer.area.trim().toLowerCase() === area.toLowerCase();
              return (
                <button
                  key={area}
                  type="button"
                  onClick={() =>
                    onUpdateComposer(
                      (prev) => ({ ...prev, area, updatedAt: Date.now() }),
                      true,
                    )
                  }
                  className={`shrink-0 rounded-md border px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors ${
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

        {/* Camera Capture + Attached WebP Thumbnails */}
        <div className="space-y-4 p-3.5 sm:p-4">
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

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <button
              type="button"
              disabled={isProcessingPhoto || composer.images.length >= 3}
              onClick={() => cameraInputRef.current?.click()}
              className="flex min-h-[54px] items-center justify-center gap-2.5 rounded-xl bg-slate-900 px-4 py-3 text-sm font-semibold text-white shadow-xs transition-colors hover:bg-slate-800 disabled:opacity-50 sm:col-span-2 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white"
            >
              <Camera className="h-5 w-5 shrink-0" />
              <span>
                {isProcessingPhoto
                  ? 'Đang nén ảnh .jpg...'
                  : composer.images.length >= 3
                    ? 'Đã đủ 3/3 ảnh cho lỗi này'
                    : `Chụp ảnh lỗi (${composer.images.length}/3)`}
              </span>
            </button>

            <button
              type="button"
              disabled={isProcessingPhoto || composer.images.length >= 3}
              onClick={() => galleryInputRef.current?.click()}
              className="flex min-h-[54px] items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-3 py-3 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
            >
              <ImagePlus className="h-4 w-4 shrink-0" />
              <span>Thư viện ảnh</span>
            </button>
          </div>

          {composer.images.length > 0 && (
            <div className="grid grid-cols-3 gap-2">
              {composer.images.map((img, idx) => (
                <div
                  key={img.id}
                  className="overflow-hidden rounded-lg border border-slate-200 bg-slate-50 dark:border-slate-700 dark:bg-slate-950"
                >
                  <div className="relative aspect-[4/3] bg-slate-100 dark:bg-slate-900">
                    <img
                      src={img.dataUrl}
                      alt={`Ảnh vừa chụp ${idx + 1}`}
                      className="h-full w-full object-cover"
                    />
                    <span className="font-mono-tabular absolute bottom-1 left-1 rounded bg-slate-950/75 px-1.5 py-0.5 text-[10px] font-medium text-white">
                      {estimateDataUrlKb(img.dataUrl)} KB
                    </span>
                  </div>
                  <div className="flex items-center justify-between border-t border-slate-200 bg-white px-1.5 py-1 dark:border-slate-800 dark:bg-slate-900">
                    <button
                      type="button"
                      onClick={() => onEditComposerImage(img)}
                      className="inline-flex items-center gap-1 rounded px-1.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                    >
                      <Crop className="h-3 w-3" />
                      Khoanh đỏ
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRemoveComposerImage(img.id)}
                      className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/50 dark:hover:text-red-400"
                      aria-label="Xóa ảnh vừa chụp"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Details Input + Native Speech-to-Text + Quick Phrases */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label
                htmlFor="tour-details"
                className="text-xs font-semibold text-slate-800 dark:text-slate-200"
              >
                Mô tả lỗi (nhập phím, đọc mic hoặc chạm mẫu)
              </label>
              <label className="flex cursor-pointer items-center gap-1.5 text-[11px] text-slate-600 dark:text-slate-400">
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
                  className="rounded accent-slate-900 dark:accent-slate-100"
                />
                <span>Tự chuẩn hóa câu</span>
              </label>
            </div>

            {/* Speech-to-Text Controls Bar */}
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 dark:border-slate-800 dark:bg-slate-950/70">
              <div className="flex flex-wrap items-center gap-2">
                {!isListening ? (
                  <button
                    type="button"
                    onClick={handleStartListening}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white shadow-2xs transition-colors hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white"
                  >
                    <Mic className="h-3.5 w-3.5" />
                    <span>Đọc mic (Bắt đầu)</span>
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={handleStopListening}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white shadow-2xs transition-colors hover:bg-emerald-700"
                    >
                      <Square className="h-3 w-3 fill-current" />
                      <span>Dừng &amp; Chèn</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleCancelListening}
                      className="inline-flex items-center gap-1 rounded-lg border border-red-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-red-600 hover:bg-red-50 dark:border-red-900/60 dark:bg-slate-900 dark:text-red-400 dark:hover:bg-red-950/40"
                    >
                      <X className="h-3.5 w-3.5" />
                      <span>Hủy</span>
                    </button>
                  </>
                )}

                <select
                  value={speechLang}
                  disabled={isListening}
                  onChange={(e) => setSpeechLang(e.target.value as 'vi-VN' | 'en-US')}
                  aria-label="Ngôn ngữ nhận diện giọng nói"
                  className="rounded-md border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                >
                  <option value="vi-VN">Tiếng Việt (vi-VN)</option>
                  <option value="en-US">English (en-US)</option>
                </select>
              </div>

              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                Đọc nhiều lần tự nối bằng dấu <strong>;</strong>
              </span>
            </div>

            {isListening && (
              <div
                role="status"
                aria-live="polite"
                className="rounded-lg border border-red-200 bg-red-50/90 px-3 py-2.5 text-xs text-red-900 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-200"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 font-semibold">
                    <span className="relative flex h-2.5 w-2.5">
                      <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-red-500 opacity-75" />
                      <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-red-600" />
                    </span>
                    <span>Đang nghe ({speechLang === 'vi-VN' ? 'Tiếng Việt' : 'English'})...</span>
                  </div>
                  <span className="text-[11px] opacity-80">
                    Bấm Dừng &amp; Chèn để lưu hoặc Hủy để bỏ
                  </span>
                </div>
                <p className="mt-1.5 min-h-[1.25rem] rounded bg-white/80 px-2.5 py-1.5 text-xs text-slate-800 dark:bg-slate-900/80 dark:text-slate-100">
                  {liveTranscript || 'Hãy nói nội dung lỗi cần ghi nhận...'}
                </p>
              </div>
            )}

            {speechError && (
              <div className="flex items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200">
                <span>{speechError}</span>
                <button
                  type="button"
                  onClick={() => setSpeechError(null)}
                  className="rounded p-0.5 hover:bg-amber-100 dark:hover:bg-amber-900/60"
                  aria-label="Đóng thông báo lỗi micro"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            <textarea
              id="tour-details"
              rows={3}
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
              placeholder="VD: lấn lối exit, dây điện quấn băng keo, bình PCCC 21..."
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-base leading-relaxed text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-slate-400"
            />

            {liveSuggestion && (
              <div className="flex flex-wrap items-center gap-2 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px] text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300">
                <Sparkles className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                {composer.autoRewrite && liveSuggestion.rewrittenText ? (
                  <span>
                    Chuẩn hóa khi lưu:{' '}
                    <strong className="text-slate-900 dark:text-slate-100">
                      {liveSuggestion.rewrittenText}
                    </strong>
                  </span>
                ) : (
                  <span>
                    Gợi ý phân loại:{' '}
                    <strong className="text-slate-900 dark:text-slate-100">
                      {composer.category || liveSuggestion.inferredCategory}
                    </strong>
                  </span>
                )}
              </div>
            )}

            {/* Quick 1-Tap Defect Phrases */}
            <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pt-0.5 pb-1">
              {quickDefectChips.map((chip, idx) => (
                <button
                  key={`${chip.text}_${idx}`}
                  type="button"
                  onClick={() =>
                    onUpdateComposer(
                      (prev) => ({
                        ...prev,
                        details: chip.text,
                        category: prev.category || chip.category || '',
                        updatedAt: Date.now(),
                      }),
                      true,
                    )
                  }
                  className="shrink-0 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-700 hover:border-slate-300 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                >
                  + {chip.label}
                </button>
              ))}
            </div>
          </div>

          {/* Collapsible Notes */}
          <div>
            <button
              type="button"
              onClick={() => setShowOptionalNotes((v) => !v)}
              className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
            >
              {showOptionalNotes ? (
                <ChevronUp className="h-3.5 w-3.5" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5" />
              )}
              Ghi chú thêm (không bắt buộc)
            </button>
            {showOptionalNotes && (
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
                className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-base text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none sm:text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            )}
          </div>

          {/* Bottom Save CTA */}
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              disabled={!canSave || isProcessingPhoto}
              onClick={handleCommit}
              className="flex min-h-[52px] flex-1 items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-3 text-sm font-bold text-white shadow-xs transition-colors hover:bg-emerald-700 disabled:bg-slate-300 disabled:text-slate-500 dark:disabled:bg-slate-800 dark:disabled:text-slate-500"
            >
              <CheckCircle2 className="h-5 w-5 shrink-0" />
              <span>Lưu lỗi này &amp; Chụp tiếp</span>
            </button>
            {canSave && (
              <button
                type="button"
                onClick={handleClearComposer}
                className="flex min-h-[52px] items-center justify-center rounded-xl border border-slate-300 bg-white px-3.5 text-xs font-semibold text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
                title="Xóa nháp đang chụp dở"
              >
                <RotateCcw className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Recently Saved Findings in This Section */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between px-1">
          <h3 className="text-xs font-bold tracking-wide text-slate-700 uppercase dark:text-slate-300">
            Đã ghi nhận trong {activeSection?.title || 'LỖI MỚI'} ({recentRows.length})
          </h3>
          <span className="text-[11px] text-slate-500 dark:text-slate-400">
            Mới nhất ở trên cùng
          </span>
        </div>

        {recentRows.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-300 bg-white px-4 py-8 text-center text-xs text-slate-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400">
            Chưa có lỗi nào được lưu. Bấm <strong>Chụp ảnh lỗi</strong> ở trên để bắt đầu đi xưởng.
          </div>
        ) : (
          <div className="space-y-2.5">
            {recentRows.map(({ row, number }) => (
              <div
                key={row.id}
                className="rounded-xl border border-slate-200 bg-white p-3 shadow-2xs dark:border-slate-800 dark:bg-slate-900"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5 text-xs">
                      <span className="font-mono-tabular font-bold text-slate-900 dark:text-slate-100">
                        #{number}
                      </span>
                      {row.category && (
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-semibold text-slate-800 dark:bg-slate-800 dark:text-slate-200">
                          {row.category}
                        </span>
                      )}
                      {row.area && (
                        <span className="font-medium text-slate-700 dark:text-slate-300">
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
                          onClick={() =>
                            activeSection &&
                            onInspectSavedRowImage(activeSection.id, row, imIdx)
                          }
                          className="h-20 w-24 cursor-zoom-in object-cover"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            activeSection &&
                            onEditSavedRowImage(activeSection.id, row.id, im)
                          }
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
            ))}
          </div>
        )}
      </div>

      {/* Helpful footer tip */}
      <p className="flex items-center justify-center gap-1.5 text-center text-[11px] text-slate-400 dark:text-slate-500">
        <Plus className="h-3 w-3" />
        Về văn phòng có thể chuyển sang tab Biên bản kiểm tra để điền hạn hoàn thành &amp; xuất Excel.
      </p>
    </div>
  );
};
