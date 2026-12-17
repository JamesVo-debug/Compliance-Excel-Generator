import React, { useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowLeftRight,
  ArrowRight,
  ArrowUp,
  BookmarkPlus,
  ChevronDown,
  ChevronRight,
  Copy,
  Crop,
  ImagePlus,
  Plus,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  DT1_ZONE_GROUPS,
  isTightenedFactoryZones,
  resolveFactoryZoneMatch,
  searchFactoryZones,
} from '../data/factoryZones';
import { ComplianceDictionary } from '../types/dictionary';
import { CroppedImage, FindingRow } from '../types/report';
import { addDaysToDdMmYyyy } from '../utils/dateHelpers';
import {
  CrossRowImageMode,
  CrossRowImageSource,
  CrossRowImageTarget,
} from '../utils/imageTransfer';
import { RowMergeMeta } from '../utils/mergeHelpers';
import {
  expandComplianceNoteText,
  inferCategoryWithReason,
  matchPhraseRewriteRule,
  normalizeAreaName,
} from '../utils/notepadParser';
import { getZoneToneStyleSet } from '../utils/reportColors';

export interface RowTransferTargetOption {
  sectionId: string;
  rowId: string;
  label: string;
  imageCount: number;
}

interface FindingRowCardProps {
  sectionId: string;
  factoryId?: string;
  row: FindingRow;
  rowIndex: number;
  totalRows: number;
  mergeMeta: RowMergeMeta;
  dictionary: ComplianceDictionary;
  inspectionDateIso?: string;
  hasOtherRows: boolean;
  getAllRowTargets: () => RowTransferTargetOption[];
  isSelected: boolean;
  onSelect: () => void;
  onChange: (patch: Partial<FindingRow>) => void;
  onCommitCategory: (category: string) => void;
  onLearnArea: (area: string) => void;
  onSaveToDictionary: (details: string, category: string, area: string) => void;
  onMoveUp: () => void;
  onMoveDown: () => void;
  onDuplicate: (mode: 'exact' | 'inc_to' | 'inc_may' | 'inc_binh') => void;
  onTogglePreAudit?: () => void;
  onDelete: () => void;
  onDropStagingPhoto: (stagingPhotoId: string) => void;
  onDropLocalFiles: (files: FileList) => void;
  onEditCroppedImage: (img: CroppedImage) => void;
  onInspectImage: (imgIndex: number) => void;
  onMoveImage: (imgIndex: number, dir: -1 | 1) => void;
  onRemoveImage: (imgId: string) => void;
  onTransferRowImage: (
    mode: CrossRowImageMode,
    source: CrossRowImageSource,
    target: CrossRowImageTarget,
  ) => void;
}

const FindingRowCardComponent: React.FC<FindingRowCardProps> = ({
  sectionId,
  factoryId,
  row,
  rowIndex,
  totalRows,
  mergeMeta,
  dictionary,
  inspectionDateIso,
  hasOtherRows,
  getAllRowTargets,
  isSelected,
  onSelect,
  onChange,
  onCommitCategory,
  onLearnArea,
  onSaveToDictionary,
  onMoveUp,
  onMoveDown,
  onDuplicate,
  onTogglePreAudit,
  onDelete,
  onDropStagingPhoto,
  onDropLocalFiles,
  onEditCroppedImage,
  onInspectImage,
  onMoveImage,
  onRemoveImage,
  onTransferRowImage,
}) => {
  const localFileInputRef = useRef<HTMLInputElement | null>(null);
  const categoryInputRef = useRef<HTMLInputElement | null>(null);
  const areaInputRef = useRef<HTMLInputElement | null>(null);
  const initialCategoryOnFocusRef = useRef<string>('');
  const initialAreaOnFocusRef = useRef<string>('');

  const [isPhotoDragOver, setIsPhotoDragOver] = useState(false);
  const [showDuplicateMenu, setShowDuplicateMenu] = useState(false);
  const [focusedField, setFocusedField] = useState<'category' | 'area' | 'details' | null>(null);
  const [isTypingCategory, setIsTypingCategory] = useState(false);
  const [isTypingArea, setIsTypingArea] = useState(false);
  const [showTemplateMenu, setShowTemplateMenu] = useState(false);
  const [showSecondaryFields, setShowSecondaryFields] = useState<boolean>(() =>
    Boolean(row.owner.trim() || row.dueDate.trim() || row.notes.trim()),
  );
  const [pendingCrossDrop, setPendingCrossDrop] = useState<{
    source: CrossRowImageSource;
    sourceRowIndex: number;
    targetImgId?: string;
  } | null>(null);
  const [transferPickerImgId, setTransferPickerImgId] = useState<string | null>(null);
  const [transferTargetKey, setTransferTargetKey] = useState<string>('');

  // Live typeahead suggestions for Phân loại (show full list when opened via arrow/focus until typing)
  const categorySuggestions = useMemo(() => {
    const q = isTypingCategory ? row.category.trim().toLowerCase() : '';
    if (!q) return dictionary.categories;
    return dictionary.categories.filter((c) => c.toLowerCase().includes(q));
  }, [row.category, isTypingCategory, dictionary.categories]);

  const isNewCategoryTyped = useMemo(() => {
    const val = row.category.trim();
    if (!val) return false;
    return !dictionary.categories.some((c) => c.toLowerCase() === val.toLowerCase());
  }, [row.category, dictionary.categories]);

  const useTightenedDt1 = isTightenedFactoryZones(factoryId);

  // Live typeahead suggestions for Khu vực (tightened floor-grouped list for DT1, dictionary for others)
  const areaSuggestions = useMemo(() => {
    const q = isTypingArea ? row.area.trim() : '';

    if (useTightenedDt1) {
      return searchFactoryZones(q, factoryId).map(({ zone, matchedAlias }) => ({
        label: zone.name,
        mapCode: zone.mapCode,
        groupId: zone.groupId,
        subtitle: zone.subtitle,
        hint: q && matchedAlias ? matchedAlias : undefined,
      }));
    }

    const qLower = q.toLowerCase();
    const aliasMatches = dictionary.areaAliases
      .filter(
        (al) =>
          !qLower ||
          al.normalizedArea.toLowerCase().includes(qLower) ||
          al.aliases.some((a) => a.toLowerCase().includes(qLower)),
      )
      .map((al) => ({
        label: al.normalizedArea,
        mapCode: undefined as string | undefined,
        groupId: undefined as string | undefined,
        subtitle: undefined as string | undefined,
        hint: qLower ? al.aliases.find((a) => a.toLowerCase().includes(qLower)) : undefined,
      }));

    const merged: {
      label: string;
      mapCode?: string;
      groupId?: string;
      subtitle?: string;
      hint?: string;
    }[] = [...aliasMatches];
    for (const area of dictionary.areas) {
      if (!qLower || area.toLowerCase().includes(qLower)) {
        if (!merged.some((m) => m.label.toLowerCase() === area.toLowerCase())) {
          merged.push({ label: area });
        }
      }
    }
    return merged.slice(0, 16);
  }, [row.area, isTypingArea, dictionary.areas, dictionary.areaAliases, useTightenedDt1, factoryId]);

  const isNewAreaTyped = useMemo(() => {
    const val = row.area.trim();
    if (!val) return false;
    if (useTightenedDt1) {
      return !resolveFactoryZoneMatch(val, factoryId);
    }
    const normalized = normalizeAreaName(val, dictionary, factoryId);
    return (
      !dictionary.areas.some((a) => a.toLowerCase() === normalized.toLowerCase()) &&
      !dictionary.areaAliases.some(
        (al) =>
          al.normalizedArea.toLowerCase() === normalized.toLowerCase() ||
          al.aliases.some((x) => x.toLowerCase() === val.toLowerCase()),
      )
    );
  }, [row.area, dictionary, useTightenedDt1, factoryId]);

  // Live typeahead suggestions for Chi tiết (only computed when Chi tiết dropdown/menu is open)
  const detailSuggestions = useMemo(() => {
    if (focusedField !== 'details' && !showTemplateMenu) {
      return [];
    }
    const q = row.details.trim().toLowerCase();
    const items: {
      text: string;
      category?: string;
      sourceLabel: string;
    }[] = [];

    for (const rule of dictionary.phraseRules) {
      if (!rule.enabled) continue;
      const matchedPattern = q
        ? rule.patterns.find((p) => p.toLowerCase().includes(q) || q.includes(p.toLowerCase()))
        : undefined;
      const matchesRewrite = !q || rule.rewriteDetails.toLowerCase().includes(q);
      const matchesName = !q || rule.name.toLowerCase().includes(q);

      if (matchedPattern || matchesRewrite || matchesName) {
        items.push({
          text: rule.rewriteDetails,
          category: rule.defaultCategory,
          sourceLabel: matchedPattern
            ? `Khớp từ khóa "${matchedPattern}"`
            : `Quy tắc: ${rule.name}`,
        });
      }
    }

    for (const tpl of dictionary.detailTemplates) {
      if (!q || tpl.toLowerCase().includes(q)) {
        if (!items.some((i) => i.text.toLowerCase() === tpl.toLowerCase())) {
          const inferred = inferCategoryWithReason(row.area, tpl, dictionary);
          items.push({
            text: tpl,
            category: inferred.category,
            sourceLabel: inferred.matchedKeyword
              ? `Mẫu · từ khóa "${inferred.matchedKeyword}"`
              : 'Mẫu câu chuẩn',
          });
        }
      }
    }

    return items.slice(0, 8);
  }, [focusedField, showTemplateMenu, row.details, row.area, dictionary]);

  // Live rule/keyword inference hint for the currently typed text
  const liveInferenceHint = useMemo(() => {
    if (!row.details.trim() && !row.area.trim()) return null;
    const ruleMatch = matchPhraseRewriteRule(row.area, row.details, dictionary);
    const expanded = row.details.trim()
      ? expandComplianceNoteText(row.area, row.details, dictionary)
      : { details: '', ruleHit: null };
    const catMatch = inferCategoryWithReason(
      row.area,
      `${row.details} ${expanded.details}`,
      dictionary,
    );

    const candidateRewriteText = expanded.details || ruleMatch?.rule.rewriteDetails || '';
    const suggestedRewrite =
      candidateRewriteText &&
      candidateRewriteText.trim().toLowerCase() !== row.details.trim().toLowerCase()
        ? {
            details: candidateRewriteText,
            defaultCategory:
              expanded.ruleHit?.rule.defaultCategory || ruleMatch?.rule.defaultCategory,
          }
        : null;

    const suggestedCat =
      (suggestedRewrite?.defaultCategory || catMatch.category) !== row.category.trim()
        ? suggestedRewrite?.defaultCategory || catMatch.category
        : null;

    if (!suggestedRewrite && !suggestedCat && !catMatch.matchedKeyword) return null;

    return {
      suggestedRewrite,
      suggestedCat,
      matchedKeyword:
        expanded.ruleHit?.matchedPattern ||
        ruleMatch?.matchedPattern ||
        catMatch.matchedKeyword,
    };
  }, [row.area, row.details, row.category, dictionary]);

  const handlePhotoDragOver = (e: React.DragEvent) => {
    if (
      e.dataTransfer.types.includes('application/x-staging-photo-id') ||
      e.dataTransfer.types.includes('application/x-finding-image') ||
      e.dataTransfer.types.includes('Files')
    ) {
      e.preventDefault();
      e.dataTransfer.dropEffect =
        e.dataTransfer.types.includes('application/x-finding-image') ? 'move' : 'copy';
      setIsPhotoDragOver(true);
    }
  };

  const handleFindingImageDrop = (e: React.DragEvent, targetImgId?: string) => {
    const rawFindingImg = e.dataTransfer.getData('application/x-finding-image');
    if (!rawFindingImg) return false;

    e.preventDefault();
    e.stopPropagation();
    setIsPhotoDragOver(false);

    try {
      const parsed = JSON.parse(rawFindingImg) as {
        sectionId: string;
        rowId: string;
        imgId: string;
        rowIndex: number;
      };
      if (!parsed.rowId || !parsed.imgId) return true;

      if (parsed.rowId === row.id) {
        if (targetImgId && targetImgId !== parsed.imgId) {
          onTransferRowImage(
            'swap',
            { sectionId: parsed.sectionId, rowId: parsed.rowId, imgId: parsed.imgId },
            { sectionId, rowId: row.id, targetImgId },
          );
        }
        return true;
      }

      if (row.images.length === 0) {
        onTransferRowImage(
          'move',
          { sectionId: parsed.sectionId, rowId: parsed.rowId, imgId: parsed.imgId },
          { sectionId, rowId: row.id },
        );
        return true;
      }

      setTransferPickerImgId(null);
      setPendingCrossDrop({
        source: { sectionId: parsed.sectionId, rowId: parsed.rowId, imgId: parsed.imgId },
        sourceRowIndex: parsed.rowIndex,
        targetImgId,
      });
    } catch {
      // ignore invalid drag payload
    }
    return true;
  };

  const handlePhotoDrop = (e: React.DragEvent) => {
    if (handleFindingImageDrop(e)) return;

    e.preventDefault();
    setIsPhotoDragOver(false);
    const stagingId = e.dataTransfer.getData('application/x-staging-photo-id');
    if (stagingId) {
      onDropStagingPhoto(stagingId);
      return;
    }
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      onDropLocalFiles(e.dataTransfer.files);
    }
  };

  const otherRowTargets = useMemo(() => {
    if (!transferPickerImgId) return [];
    return getAllRowTargets().filter((t) => t.rowId !== row.id);
  }, [transferPickerImgId, getAllRowTargets, row.id]);

  const selectedTransferTarget = useMemo(() => {
    if (!transferPickerImgId || otherRowTargets.length === 0) return null;
    return (
      otherRowTargets.find((t) => `${t.sectionId}::${t.rowId}` === transferTargetKey) ??
      otherRowTargets[0]
    );
  }, [transferPickerImgId, otherRowTargets, transferTargetKey]);

  const canAddMoreImages = row.images.length < 3;
  const hasSecondaryContent = Boolean(row.owner.trim() || row.dueDate.trim() || row.notes.trim());

  return (
    <div
      onClick={onSelect}
      className={`rounded-lg border bg-white transition-colors dark:bg-slate-900 ${
        isSelected
          ? 'border-slate-900 ring-1 ring-slate-900/10 dark:border-slate-400 dark:ring-slate-400/20'
          : 'border-slate-200 hover:border-slate-300 dark:border-slate-800 dark:hover:border-slate-700'
      }`}
    >
      {/* Compact Card Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/70 px-3.5 py-1.5 dark:border-slate-800 dark:bg-slate-800/50">
        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
          <span className="font-mono-tabular font-semibold text-slate-900 dark:text-slate-100">
            #{rowIndex + 1}
          </span>
          {(mergeMeta.isMergedCategoryContinuation || mergeMeta.isMergedAreaContinuation) && (
            <>
              <span aria-hidden="true">·</span>
              <span className="text-xs text-slate-500 dark:text-slate-400">
                {mergeMeta.isMergedCategoryContinuation && mergeMeta.isMergedAreaContinuation
                  ? 'Gộp Phân loại & Khu vực'
                  : 'Gộp Phân loại'}
              </span>
            </>
          )}
          <span aria-hidden="true">·</span>
          <span className="font-mono-tabular text-xs">
            Ảnh {row.images.length}/3
          </span>
          {onTogglePreAudit && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onTogglePreAudit();
              }}
              aria-pressed={Boolean(row.isPreAuditPriority)}
              className={`rounded border px-1.5 py-0.5 text-[11px] font-semibold transition-colors ${
                row.isPreAuditPriority
                  ? 'border-red-300 bg-red-50 text-red-800 dark:border-red-700/70 dark:bg-red-950/60 dark:text-red-300'
                  : 'border-slate-200 bg-white text-slate-500 hover:border-slate-300 hover:text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
              title="Đánh dấu @ Trước ngày Audit (đồng bộ sang Danh mục kiểm tra)"
            >
              @ Trước Audit
            </button>
          )}
        </div>

        {/* Row Actions */}
        <div className="relative flex items-center gap-0.5">
          <button
            type="button"
            disabled={rowIndex === 0}
            onClick={(e) => {
              e.stopPropagation();
              onMoveUp();
            }}
            className="rounded p-1 text-slate-500 hover:bg-slate-200/70 hover:text-slate-900 disabled:opacity-30 dark:text-slate-400 dark:hover:bg-slate-700 dark:hover:text-slate-100"
            title="Di chuyển lên"
          >
            <ArrowUp className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            disabled={rowIndex === totalRows - 1}
            onClick={(e) => {
              e.stopPropagation();
              onMoveDown();
            }}
            className="rounded p-1 text-slate-500 hover:bg-slate-200/70 hover:text-slate-900 disabled:opacity-30 dark:text-slate-400 dark:hover:bg-slate-700 dark:hover:text-slate-100"
            title="Di chuyển xuống"
          >
            <ArrowDown className="h-3.5 w-3.5" />
          </button>

          <div className="relative">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setShowDuplicateMenu((v) => !v);
                setShowTemplateMenu(false);
              }}
              className="inline-flex items-center gap-1 rounded px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-200/70 dark:text-slate-200 dark:hover:bg-slate-700"
              title="Nhân bản dòng"
            >
              <Copy className="h-3 w-3" />
              Nhân bản
            </button>
            {showDuplicateMenu && (
              <div
                onClick={(e) => e.stopPropagation()}
                className="absolute right-0 z-20 mt-1 w-56 max-w-[calc(100vw-2rem)] rounded-md border border-slate-200 bg-white py-1 shadow-lg sm:w-60 dark:border-slate-700 dark:bg-slate-800"
              >
                <button
                  type="button"
                  onClick={() => {
                    onDuplicate('exact');
                    setShowDuplicateMenu(false);
                  }}
                  className="block w-full px-3 py-2 text-left text-xs text-slate-700 hover:bg-slate-100 sm:py-1.5 dark:text-slate-200 dark:hover:bg-slate-700"
                >
                  Nhân bản giữ nguyên nội dung
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onDuplicate('inc_to');
                    setShowDuplicateMenu(false);
                  }}
                  className="block w-full px-3 py-2 text-left text-xs text-slate-700 hover:bg-slate-100 sm:py-1.5 dark:text-slate-200 dark:hover:bg-slate-700"
                >
                  Nhân bản &amp; tăng số Tổ (+1)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onDuplicate('inc_may');
                    setShowDuplicateMenu(false);
                  }}
                  className="block w-full px-3 py-2 text-left text-xs text-slate-700 hover:bg-slate-100 sm:py-1.5 dark:text-slate-200 dark:hover:bg-slate-700"
                >
                  Nhân bản &amp; tăng số Máy (+1)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onDuplicate('inc_binh');
                    setShowDuplicateMenu(false);
                  }}
                  className="block w-full px-3 py-2 text-left text-xs text-slate-700 hover:bg-slate-100 sm:py-1.5 dark:text-slate-200 dark:hover:bg-slate-700"
                >
                  Nhân bản &amp; tăng số Bình PCCC (+1)
                </button>
              </div>
            )}
          </div>

          <span className="mx-1 h-4 w-px bg-slate-200 dark:bg-slate-700" aria-hidden="true" />

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onDelete();
            }}
            className="rounded p-1.5 text-slate-400 transition-colors hover:bg-red-50 hover:text-red-600 sm:p-1 dark:text-slate-500 dark:hover:bg-red-950/50 dark:hover:text-red-400"
            title="Xóa dòng lỗi này"
            aria-label="Xóa dòng lỗi này"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Compact Main Body */}
      <div className="grid grid-cols-1 gap-3 p-2.5 sm:p-3 xl:grid-cols-12">
        {/* Left: Core Fields + Typeahead Autofill */}
        <div className="flex flex-col gap-2 xl:col-span-6">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {/* Phân loại with Dropdown Arrow, Typeahead & Cascade */}
            <div className="relative">
              <label className="mb-1 block text-xs font-medium text-slate-500 dark:text-slate-400">
                Phân loại
              </label>
              <div className="relative flex items-center">
                <input
                  ref={categoryInputRef}
                  type="text"
                  value={row.category}
                  onFocus={() => {
                    initialCategoryOnFocusRef.current = row.category.trim();
                    setIsTypingCategory(false);
                    setFocusedField('category');
                  }}
                  onBlur={() => {
                    setTimeout(() => setFocusedField((f) => (f === 'category' ? null : f)), 150);
                    const val = row.category.trim();
                    if (val && val !== initialCategoryOnFocusRef.current) {
                      onCommitCategory(val);
                    }
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && row.category.trim()) {
                      e.preventDefault();
                      onCommitCategory(row.category.trim());
                      setFocusedField(null);
                      categoryInputRef.current?.blur();
                    }
                  }}
                  onChange={(e) => {
                    setIsTypingCategory(true);
                    setFocusedField('category');
                    onChange({ category: e.target.value });
                  }}
                  placeholder="Phân loại (PCCC, Hành Chánh...)"
                  aria-label="Phân loại"
                  className="w-full rounded border border-slate-300 bg-white py-1.5 pr-8 pl-2.5 text-base font-semibold text-slate-900 placeholder:font-normal placeholder:text-slate-400 focus:border-slate-900 focus:outline-none sm:py-1 sm:pr-7 sm:text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-slate-400"
                />
                <button
                  type="button"
                  tabIndex={-1}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    if (focusedField === 'category') {
                      setFocusedField(null);
                    } else {
                      initialCategoryOnFocusRef.current = row.category.trim();
                      setIsTypingCategory(false);
                      setFocusedField('category');
                      categoryInputRef.current?.focus();
                    }
                  }}
                  className="absolute top-1/2 right-1 -translate-y-1/2 rounded p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 sm:p-1 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                  aria-label="Mở danh sách Phân loại"
                >
                  <ChevronDown className="h-3.5 w-3.5" />
                </button>
              </div>
              {focusedField === 'category' &&
                (categorySuggestions.length > 0 || isNewCategoryTyped) && (
                  <div className="absolute left-0 z-20 mt-1 max-h-52 w-full overflow-y-auto rounded-md border border-slate-200 bg-white py-1 shadow-lg dark:border-slate-700 dark:bg-slate-800">
                    {categorySuggestions.map((cat) => (
                      <button
                        key={cat}
                        type="button"
                        onMouseDown={(e) => {
                          e.preventDefault();
                          initialCategoryOnFocusRef.current = cat;
                          onCommitCategory(cat);
                          setIsTypingCategory(false);
                          setFocusedField(null);
                        }}
                        className={`flex w-full items-center justify-between px-2.5 py-1.5 text-left text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-700 ${
                          row.category.trim() === cat
                            ? 'bg-slate-50 font-semibold text-slate-900 dark:bg-slate-700/70 dark:text-slate-100'
                            : 'text-slate-800 dark:text-slate-200'
                        }`}
                      >
                        <span>{cat}</span>
                      </button>
                    ))}
                    {isNewCategoryTyped && (
                      <button
                        type="button"
                        onMouseDown={(e) => {
                          e.preventDefault();
                          const val = row.category.trim();
                          initialCategoryOnFocusRef.current = val;
                          onCommitCategory(val);
                          setIsTypingCategory(false);
                          setFocusedField(null);
                        }}
                        className="flex w-full items-center gap-1 border-t border-slate-100 px-2.5 py-1.5 text-left text-xs font-semibold text-emerald-700 hover:bg-emerald-50 dark:border-slate-700 dark:text-emerald-400 dark:hover:bg-emerald-950/50"
                      >
                        <Plus className="h-3 w-3 shrink-0" />
                        <span>Thêm mới: &quot;{row.category.trim()}&quot;</span>
                      </button>
                    )}
                  </div>
                )}
            </div>

            {/* Khu vực with Dropdown Arrow, Typeahead & New Area Auto-Detect */}
            <div className="relative">
              <label className="mb-1 block text-xs font-medium text-slate-500 dark:text-slate-400">
                Khu vực
              </label>
              <div className="relative flex items-center">
                <input
                  ref={areaInputRef}
                  type="text"
                  value={row.area}
                  onFocus={() => {
                    initialAreaOnFocusRef.current = row.area.trim();
                    setIsTypingArea(false);
                    setFocusedField('area');
                  }}
                  onBlur={() => {
                    setTimeout(() => setFocusedField((f) => (f === 'area' ? null : f)), 150);
                    const rawVal = row.area.trim();
                    if (!rawVal) return;
                    const normalized = normalizeAreaName(rawVal, dictionary, factoryId);
                    if (normalized !== row.area) {
                      onChange({ area: normalized });
                    }
                    if (
                      normalized &&
                      normalized !== initialAreaOnFocusRef.current &&
                      !(useTightenedDt1 && resolveFactoryZoneMatch(normalized, factoryId))
                    ) {
                      onLearnArea(normalized);
                    }
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && row.area.trim()) {
                      e.preventDefault();
                      const normalized = normalizeAreaName(row.area.trim(), dictionary, factoryId);
                      onChange({ area: normalized });
                      if (!(useTightenedDt1 && resolveFactoryZoneMatch(normalized, factoryId))) {
                        onLearnArea(normalized);
                      }
                      setFocusedField(null);
                      areaInputRef.current?.blur();
                    }
                  }}
                  onChange={(e) => {
                    setIsTypingArea(true);
                    setFocusedField('area');
                    onChange({ area: e.target.value });
                  }}
                  placeholder={
                    useTightenedDt1
                      ? 'Chọn khu vực ĐT1 (VD: Cắt Phối Hàng / Xưởng 3...)'
                      : 'Khu vực (Tổ cắt, Nhà ăn...)'
                  }
                  aria-label="Khu vực"
                  className="w-full rounded border border-slate-300 bg-white py-1.5 pr-8 pl-2.5 text-base font-medium text-slate-900 placeholder:font-normal placeholder:text-slate-400 focus:border-slate-900 focus:outline-none sm:py-1 sm:pr-7 sm:text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-slate-400"
                />
                <button
                  type="button"
                  tabIndex={-1}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    if (focusedField === 'area') {
                      setFocusedField(null);
                    } else {
                      initialAreaOnFocusRef.current = row.area.trim();
                      setIsTypingArea(false);
                      setFocusedField('area');
                      areaInputRef.current?.focus();
                    }
                  }}
                  className="absolute top-1/2 right-1 -translate-y-1/2 rounded p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 sm:p-1 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                  aria-label="Mở danh sách Khu vực"
                >
                  <ChevronDown className="h-3.5 w-3.5" />
                </button>
              </div>
              {focusedField === 'area' && (areaSuggestions.length > 0 || isNewAreaTyped) && (
                <div className="absolute left-0 z-20 mt-1 max-h-72 w-full min-w-[260px] overflow-y-auto rounded-md border border-slate-200 bg-white py-1 shadow-lg dark:border-slate-700 dark:bg-slate-800">
                  {useTightenedDt1 && (!isTypingArea || !row.area.trim()) ? (
                    DT1_ZONE_GROUPS.map((group) => {
                      const groupTone = getZoneToneStyleSet(group.label, group.id);
                      return (
                        <div key={group.id} className="border-b border-slate-100 last:border-b-0 dark:border-slate-700/70">
                          <div className={`sticky top-0 flex items-center gap-1.5 bg-slate-50/95 px-2.5 py-1 text-xs font-bold tracking-wide uppercase backdrop-blur-xs dark:bg-slate-900/95 ${groupTone.groupHeaderText}`}>
                            <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${groupTone.groupHeaderDot}`} />
                            <span>{group.label}</span>
                          </div>
                          {group.zones.map((zone) => {
                            const isCurrent = row.area.trim().toLowerCase() === zone.name.toLowerCase();
                            const tone = getZoneToneStyleSet(zone.name, zone.groupId);
                            return (
                              <button
                                key={zone.name}
                                type="button"
                                onMouseDown={(e) => {
                                  e.preventDefault();
                                  initialAreaOnFocusRef.current = zone.name;
                                  onChange({ area: zone.name });
                                  setIsTypingArea(false);
                                  setFocusedField(null);
                                }}
                                className={`group/zone flex w-full items-center justify-between gap-2 px-2.5 py-1.5 text-left text-xs transition-colors ${
                                  isCurrent ? tone.dropdownActive : tone.dropdownIdle
                                }`}
                              >
                                <div className="flex min-w-0 items-center gap-1.5">
                                  <span
                                    className={`font-mono-tabular shrink-0 rounded px-1.5 py-0.5 text-xs font-bold transition-colors ${
                                      isCurrent ? tone.dropdownBadgeActive : tone.dropdownBadgeIdle
                                    }`}
                                  >
                                    {zone.mapCode}
                                  </span>
                                  <span className="truncate font-medium">{zone.name}</span>
                                </div>
                                {zone.subtitle && (
                                  <span className="shrink-0 text-xs text-slate-400 group-hover/zone:text-slate-600 dark:text-slate-400 dark:group-hover/zone:text-slate-200">
                                    {zone.subtitle}
                                  </span>
                                )}
                              </button>
                            );
                          })}
                        </div>
                      );
                    })
                  ) : (
                    areaSuggestions.map((item) => {
                      const isCurrent = row.area.trim().toLowerCase() === item.label.toLowerCase();
                      const tone = getZoneToneStyleSet(item.label, item.groupId);
                      return (
                        <button
                          key={item.label}
                          type="button"
                          onMouseDown={(e) => {
                            e.preventDefault();
                            initialAreaOnFocusRef.current = item.label;
                            onChange({ area: item.label });
                            setIsTypingArea(false);
                            setFocusedField(null);
                          }}
                          className={`group/zone flex w-full items-center justify-between gap-2 px-2.5 py-1.5 text-left text-xs transition-colors ${
                            isCurrent ? tone.dropdownActive : tone.dropdownIdle
                          }`}
                        >
                          <div className="flex min-w-0 items-center gap-1.5">
                            {item.mapCode && (
                              <span
                                className={`font-mono-tabular shrink-0 rounded px-1.5 py-0.5 text-xs font-bold transition-colors ${
                                  isCurrent ? tone.dropdownBadgeActive : tone.dropdownBadgeIdle
                                }`}
                              >
                                {item.mapCode}
                              </span>
                            )}
                            <span className="truncate font-medium">{item.label}</span>
                          </div>
                          {(item.hint || item.subtitle) && (
                            <span className="shrink-0 text-xs text-slate-400 group-hover/zone:text-slate-600 dark:text-slate-400 dark:group-hover/zone:text-slate-200">
                              {item.hint ? `khớp "${item.hint}"` : item.subtitle}
                            </span>
                          )}
                        </button>
                      );
                    })
                  )}
                  {isNewAreaTyped && (
                    <button
                      type="button"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        const val = normalizeAreaName(row.area.trim(), dictionary, factoryId);
                        initialAreaOnFocusRef.current = val;
                        onChange({ area: val });
                        onLearnArea(val);
                        setIsTypingArea(false);
                        setFocusedField(null);
                      }}
                      className="flex w-full items-center gap-1 border-t border-slate-100 px-2.5 py-1.5 text-left text-xs font-semibold text-emerald-700 hover:bg-emerald-50 dark:border-slate-700 dark:text-emerald-400 dark:hover:bg-emerald-950/50"
                    >
                      <Plus className="h-3 w-3 shrink-0" />
                      <span>
                        {useTightenedDt1
                          ? `Dùng tên ngoài sơ đồ ĐT1: "${row.area.trim()}"`
                          : `Thêm mới: "${row.area.trim()}"`}
                      </span>
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Chi tiết with Typeahead Autofill & Rule Match */}
          <div className="relative">
            <label className="mb-1 block text-xs font-medium text-slate-500 dark:text-slate-400">
              Chi tiết lỗi
            </label>
            <div className="flex items-start gap-1.5">
              <textarea
                rows={2}
                value={row.details}
                onFocus={() => setFocusedField('details')}
                onBlur={() => setTimeout(() => setFocusedField(null), 160)}
                onChange={(e) => onChange({ details: e.target.value })}
                placeholder="Gõ mô tả hoặc từ khóa viết tắt (VD: lấn lối exit, dịch HDSD, bình PCCC...)"
                aria-label="Chi tiết"
                className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-base leading-relaxed text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none sm:text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-slate-400"
              />
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setShowTemplateMenu((v) => !v);
                  setShowDuplicateMenu(false);
                }}
                className="shrink-0 rounded border border-slate-200 bg-slate-50 p-2 text-slate-600 hover:bg-slate-100 hover:text-slate-900 sm:p-1.5 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700 dark:hover:text-slate-100"
                title="Mẫu câu & Lưu vào từ điển"
              >
                <Sparkles className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
              </button>
            </div>

            {/* Typeahead Dropdown while typing in Chi tiết */}
            {(focusedField === 'details' || showTemplateMenu) && detailSuggestions.length > 0 && (
              <div
                onClick={(e) => e.stopPropagation()}
                className="mt-1 max-h-48 overflow-y-auto rounded-md border border-slate-200 bg-white p-1 shadow-md dark:border-slate-700 dark:bg-slate-800"
              >
                {row.details.trim().length > 2 && showTemplateMenu && (
                  <button
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      onSaveToDictionary(row.details, row.category, row.area);
                      setShowTemplateMenu(false);
                    }}
                    className="mb-1 flex w-full items-center gap-1.5 rounded border border-dashed border-slate-300 bg-slate-50 px-2.5 py-1.5 text-left text-xs font-semibold text-slate-800 hover:bg-slate-100 dark:border-slate-600 dark:bg-slate-900/60 dark:text-slate-200 dark:hover:bg-slate-700"
                  >
                    <BookmarkPlus className="h-3.5 w-3.5 text-slate-600 dark:text-slate-400" />
                    Lưu nội dung này làm mẫu trong Từ điển
                  </button>
                )}
                {detailSuggestions.map((item, i) => (
                  <button
                    key={`${item.text}_${i}`}
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      onChange({
                        details: item.text,
                        category: item.category || row.category,
                      });
                      setShowTemplateMenu(false);
                      setFocusedField(null);
                    }}
                    className="block w-full rounded px-2 py-1.5 text-left text-xs hover:bg-slate-100 dark:hover:bg-slate-700"
                  >
                    <div className="font-medium text-slate-900 dark:text-slate-100">{item.text}</div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      {item.sourceLabel}
                      {item.category ? ` · Phân loại: ${item.category}` : ''}
                    </div>
                  </button>
                ))}
              </div>
            )}

            {/* Quiet Live Autofill / Match Suggestion Bar */}
            {liveInferenceHint && (
              <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                {liveInferenceHint.matchedKeyword && (
                  <span>
                    Từ khóa khớp: <strong className="text-slate-700 dark:text-slate-200">{liveInferenceHint.matchedKeyword}</strong>
                  </span>
                )}
                {liveInferenceHint.suggestedRewrite && (
                  <button
                    type="button"
                    onClick={() =>
                      onChange({
                        details: liveInferenceHint.suggestedRewrite!.details,
                        category:
                          liveInferenceHint.suggestedRewrite!.defaultCategory ||
                          row.category,
                      })
                    }
                    className="font-semibold text-emerald-700 hover:underline dark:text-emerald-400"
                  >
                    Gợi ý: &quot;{liveInferenceHint.suggestedRewrite.details}&quot;
                  </button>
                )}
                {liveInferenceHint.suggestedCat && (
                  <button
                    type="button"
                    onClick={() => onCommitCategory(liveInferenceHint.suggestedCat!)}
                    className="font-semibold text-slate-800 hover:underline dark:text-slate-200"
                  >
                    Gán Phân loại → {liveInferenceHint.suggestedCat}
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Collapsible Optional Fields: Người thực hiện / Ngày hoàn thành / Ghi chú */}
          <div>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setShowSecondaryFields((v) => !v);
              }}
              className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
            >
              {showSecondaryFields ? (
                <ChevronDown className="h-3 w-3" />
              ) : (
                <ChevronRight className="h-3 w-3" />
              )}
              <span>
                Người thực hiện · Hạn hoàn thành · Ghi chú
                {!showSecondaryFields && hasSecondaryContent && ' (đang có nội dung)'}
              </span>
            </button>

            {showSecondaryFields && (
              <div className="mt-1.5 grid grid-cols-1 gap-2 rounded border border-slate-200 bg-slate-50/60 p-2 sm:grid-cols-3 dark:border-slate-700 dark:bg-slate-800/50">
                <input
                  type="text"
                  value={row.owner}
                  onChange={(e) => onChange({ owner: e.target.value })}
                  placeholder="Người thực hiện"
                  className="w-full rounded border border-slate-300 bg-white px-2 py-1.5 text-base text-slate-900 focus:border-slate-900 focus:outline-none sm:py-1 sm:text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-slate-400"
                />
                <div className="space-y-1">
                  <input
                    type="text"
                    value={row.dueDate}
                    onChange={(e) => onChange({ dueDate: e.target.value })}
                    placeholder="Ngày hoàn thành"
                    className="font-mono-tabular w-full rounded border border-slate-300 bg-white px-2 py-1.5 text-base text-slate-900 focus:border-slate-900 focus:outline-none sm:py-1 sm:text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-slate-400"
                  />
                  {inspectionDateIso && (
                    <div className="flex flex-wrap items-center gap-1">
                      {[3, 7, 14].map((days) => (
                        <button
                          key={days}
                          type="button"
                          onClick={() =>
                            onChange({ dueDate: addDaysToDdMmYyyy(inspectionDateIso, days) })
                          }
                          className="font-mono-tabular rounded border border-slate-200 bg-white px-1.5 py-0.5 text-xs font-medium text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
                        >
                          +{days} ngày
                        </button>
                      ))}
                    </div>
                  )}
                </div>
                <input
                  type="text"
                  value={row.notes}
                  onChange={(e) => onChange({ notes: e.target.value })}
                  placeholder="Ghi chú"
                  className="w-full rounded border border-slate-300 bg-white px-2 py-1.5 text-base text-slate-900 focus:border-slate-900 focus:outline-none sm:py-1 sm:text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-slate-400"
                />
              </div>
            )}
          </div>
        </div>

        {/* Right: Compact 3-Slot Photo Dropzone */}
        <div
          onDragOver={handlePhotoDragOver}
          onDragLeave={() => setIsPhotoDragOver(false)}
          onDrop={handlePhotoDrop}
          className={`flex flex-col rounded-md border p-2 transition-colors xl:col-span-6 ${
            isPhotoDragOver
              ? 'border-slate-900 bg-slate-100 dark:border-slate-300 dark:bg-slate-800'
              : 'border-slate-200 bg-slate-50/50 dark:border-slate-800 dark:bg-slate-800/40'
          }`}
        >
          <input
            ref={localFileInputRef}
            type="file"
            multiple
            accept="image/*,.webp,.heic,.heif"
            className="hidden"
            onChange={(e) => {
              if (e.target.files && e.target.files.length > 0) {
                onDropLocalFiles(e.target.files);
                e.target.value = '';
              }
            }}
          />

          {row.images.length === 0 ? (
            <div
              onClick={() => localFileInputRef.current?.click()}
              className="flex h-full min-h-[88px] cursor-pointer items-center justify-center gap-2 rounded border border-dashed border-slate-300 bg-white px-3 text-center transition-colors hover:border-slate-400 dark:border-slate-700 dark:bg-slate-900 dark:hover:border-slate-500"
            >
              <ImagePlus className="h-4 w-4 shrink-0 text-slate-400 dark:text-slate-500" />
              <span className="text-xs text-slate-500 dark:text-slate-400">
                Kéo ảnh vào đây hoặc bấm chọn ảnh (.heic, .jpg, .webp)
              </span>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {row.images.map((img, imgIdx) => (
                <div
                  key={img.id}
                  draggable
                  onDragStart={(e) => {
                    e.stopPropagation();
                    e.dataTransfer.effectAllowed = 'move';
                    e.dataTransfer.setData(
                      'application/x-finding-image',
                      JSON.stringify({
                        sectionId,
                        rowId: row.id,
                        imgId: img.id,
                        rowIndex,
                      }),
                    );
                  }}
                  onDragOver={(e) => {
                    if (e.dataTransfer.types.includes('application/x-finding-image')) {
                      e.preventDefault();
                    }
                  }}
                  onDrop={(e) => {
                    void handleFindingImageDrop(e, img.id);
                  }}
                  className="group relative flex flex-col overflow-hidden rounded border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900"
                >
                  <div
                    onClick={(e) => {
                      e.stopPropagation();
                      onInspectImage(imgIdx);
                    }}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        e.stopPropagation();
                        onInspectImage(imgIdx);
                      }
                    }}
                    className="flex h-24 cursor-zoom-in items-center justify-center bg-slate-100 p-0.5 dark:bg-slate-950"
                    title="Bấm xem kích thước lớn · Kéo ảnh sang dòng lỗi khác để chèn hoặc hoán đổi"
                  >
                    <img
                      src={img.dataUrl}
                      alt={`Ảnh lỗi ${imgIdx + 1}`}
                      loading="lazy"
                      decoding="async"
                      className="max-h-full w-full object-contain"
                    />
                  </div>
                  <div className="flex items-center justify-between border-t border-slate-100 bg-slate-50 px-1 py-0.5 dark:border-slate-800 dark:bg-slate-800">
                    <div className="flex items-center">
                      <button
                        type="button"
                        disabled={imgIdx === 0}
                        onClick={() => onMoveImage(imgIdx, -1)}
                        className="rounded p-1.5 text-slate-500 hover:bg-slate-200 disabled:opacity-30 sm:p-0.5 dark:text-slate-400 dark:hover:bg-slate-700"
                        title="Sang trái"
                      >
                        <ArrowLeft className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        disabled={imgIdx === row.images.length - 1}
                        onClick={() => onMoveImage(imgIdx, 1)}
                        className="rounded p-1.5 text-slate-500 hover:bg-slate-200 disabled:opacity-30 sm:p-0.5 dark:text-slate-400 dark:hover:bg-slate-700"
                        title="Sang phải"
                      >
                        <ArrowRight className="h-3 w-3" />
                      </button>
                    </div>
                    <div className="flex items-center">
                      {hasOtherRows && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setPendingCrossDrop(null);
                            if (transferPickerImgId === img.id) {
                              setTransferPickerImgId(null);
                            } else {
                              setTransferPickerImgId(img.id);
                              if (!transferTargetKey) {
                                const firstOther = getAllRowTargets().find(
                                  (t) => t.rowId !== row.id,
                                );
                                if (firstOther) {
                                  setTransferTargetKey(
                                    `${firstOther.sectionId}::${firstOther.rowId}`,
                                  );
                                }
                              }
                            }
                          }}
                          className={`rounded p-1.5 transition-colors sm:p-0.5 ${
                            transferPickerImgId === img.id
                              ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                              : 'text-slate-600 hover:bg-slate-200 dark:text-slate-300 dark:hover:bg-slate-700'
                          }`}
                          title="Chuyển, hoán đổi hoặc chèn đẩy ảnh sang dòng lỗi khác"
                        >
                          <ArrowLeftRight className="h-3 w-3" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onEditCroppedImage(img)}
                        className="rounded p-1.5 text-slate-700 hover:bg-slate-200 sm:p-0.5 dark:text-slate-200 dark:hover:bg-slate-700"
                        title="Cắt & Đánh dấu đỏ"
                      >
                        <Crop className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onRemoveImage(img.id)}
                        className="rounded p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600 sm:p-0.5 dark:text-slate-400 dark:hover:bg-red-950/50 dark:hover:text-red-400"
                        title="Xóa ảnh"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                </div>
              ))}

              {canAddMoreImages && (
                <button
                  type="button"
                  onClick={() => localFileInputRef.current?.click()}
                  className="flex h-full min-h-[88px] flex-col items-center justify-center rounded border border-dashed border-slate-300 bg-white/80 p-2 text-center text-slate-500 transition-colors hover:border-slate-400 hover:bg-white hover:text-slate-700 dark:border-slate-700 dark:bg-slate-900/70 dark:text-slate-400 dark:hover:border-slate-500 dark:hover:bg-slate-900 dark:hover:text-slate-200"
                >
                  <Plus className="mb-0.5 h-4 w-4" />
                  <span className="text-xs font-medium">Thêm ảnh</span>
                </button>
              )}
            </div>
          )}

          {/* Cross-Row Drop Resolution Bar (when dropping image onto a non-empty row) */}
          {pendingCrossDrop && (
            <div
              onClick={(e) => e.stopPropagation()}
              className="mt-2 rounded border border-slate-300 bg-white p-2 text-xs shadow-sm dark:border-slate-700 dark:bg-slate-900"
            >
              <div className="mb-1.5 font-medium text-slate-800 dark:text-slate-200">
                Đưa ảnh từ dòng <span className="font-mono-tabular font-semibold">#{pendingCrossDrop.sourceRowIndex + 1}</span> vào dòng <span className="font-mono-tabular font-semibold">#{rowIndex + 1}</span>:
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    onTransferRowImage('shift', pendingCrossDrop.source, {
                      sectionId,
                      rowId: row.id,
                    });
                    setPendingCrossDrop(null);
                  }}
                  className="rounded bg-slate-900 px-2.5 py-1 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white"
                >
                  Chèn vào #{rowIndex + 1} &amp; đẩy ảnh các dòng giữa
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onTransferRowImage('swap', pendingCrossDrop.source, {
                      sectionId,
                      rowId: row.id,
                      targetImgId: pendingCrossDrop.targetImgId,
                    });
                    setPendingCrossDrop(null);
                  }}
                  className="rounded border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                >
                  Hoán đổi 2 ảnh (#{pendingCrossDrop.sourceRowIndex + 1} ↔ #{rowIndex + 1})
                </button>
                {row.images.length < 3 && (
                  <button
                    type="button"
                    onClick={() => {
                      onTransferRowImage('move', pendingCrossDrop.source, {
                        sectionId,
                        rowId: row.id,
                      });
                      setPendingCrossDrop(null);
                    }}
                    className="rounded border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                  >
                    Thêm vào #{rowIndex + 1}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setPendingCrossDrop(null)}
                  className="ml-auto px-1.5 py-1 text-xs text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
                >
                  Hủy
                </button>
              </div>
            </div>
          )}

          {/* Quick Jump-to-Row Transfer Bar (for long-distance shifts like #9 -> #4 or #33 -> #2) */}
          {transferPickerImgId && selectedTransferTarget && (
            <div
              onClick={(e) => e.stopPropagation()}
              className="mt-2 space-y-1.5 rounded border border-slate-300 bg-white p-2 text-xs shadow-sm dark:border-slate-700 dark:bg-slate-900"
            >
              <div className="flex items-center justify-between gap-2">
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                  Chuyển ảnh sang dòng:
                </label>
                <button
                  type="button"
                  onClick={() => setTransferPickerImgId(null)}
                  className="text-xs text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
                >
                  Đóng
                </button>
              </div>
              <select
                value={`${selectedTransferTarget.sectionId}::${selectedTransferTarget.rowId}`}
                onChange={(e) => setTransferTargetKey(e.target.value)}
                className="w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs text-slate-900 focus:border-slate-900 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:border-slate-400"
              >
                {otherRowTargets.map((t) => (
                  <option key={`${t.sectionId}::${t.rowId}`} value={`${t.sectionId}::${t.rowId}`}>
                    {t.label} ({t.imageCount} ảnh)
                  </option>
                ))}
              </select>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    onTransferRowImage(
                      'shift',
                      { sectionId, rowId: row.id, imgId: transferPickerImgId },
                      {
                        sectionId: selectedTransferTarget.sectionId,
                        rowId: selectedTransferTarget.rowId,
                      },
                    );
                    setTransferPickerImgId(null);
                  }}
                  className="rounded bg-slate-900 px-2.5 py-1 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white"
                >
                  Chèn &amp; đẩy ảnh các dòng giữa
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onTransferRowImage(
                      'swap',
                      { sectionId, rowId: row.id, imgId: transferPickerImgId },
                      {
                        sectionId: selectedTransferTarget.sectionId,
                        rowId: selectedTransferTarget.rowId,
                      },
                    );
                    setTransferPickerImgId(null);
                  }}
                  className="rounded border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                >
                  Hoán đổi
                </button>
                {selectedTransferTarget.imageCount < 3 && (
                  <button
                    type="button"
                    onClick={() => {
                      onTransferRowImage(
                        'move',
                        { sectionId, rowId: row.id, imgId: transferPickerImgId },
                        {
                          sectionId: selectedTransferTarget.sectionId,
                          rowId: selectedTransferTarget.rowId,
                        },
                      );
                      setTransferPickerImgId(null);
                    }}
                    className="rounded border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                  >
                    Thêm vào dòng đích
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export const FindingRowCard = React.memo(
  FindingRowCardComponent,
  (prev, next) =>
    prev.sectionId === next.sectionId &&
    prev.factoryId === next.factoryId &&
    prev.row === next.row &&
    prev.rowIndex === next.rowIndex &&
    prev.totalRows === next.totalRows &&
    prev.isSelected === next.isSelected &&
    prev.inspectionDateIso === next.inspectionDateIso &&
    prev.dictionary === next.dictionary &&
    prev.hasOtherRows === next.hasOtherRows &&
    prev.mergeMeta.isMergedCategoryContinuation ===
      next.mergeMeta.isMergedCategoryContinuation &&
    prev.mergeMeta.isMergedAreaContinuation ===
      next.mergeMeta.isMergedAreaContinuation,
);

