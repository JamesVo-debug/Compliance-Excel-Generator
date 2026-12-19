import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ClipboardCopy,
  Download,
  Flag,
  LayoutList,
  MapPin,
  Plus,
  RotateCcw,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  COMPLIANCE_EXPORT_THEME_ORDER,
  COMPLIANCE_EXPORT_THEMES,
  createDt2BaselinePostings,
} from '../data/complianceProfiles';
import { createId } from '../data/presets';
import {
  ComplianceExportTheme,
  ComplianceFactoryProfile,
  ComplianceGroupId,
  CompliancePostingItem,
  ComplianceStateMap,
} from '../types/compliance';
import { InspectionReportDraft } from '../types/report';
import {
  classifyFindingForCompliance,
  DEFAULT_EXCLUDE_PATTERNS,
  extractComplianceTasksFromDrafts,
} from '../utils/complianceClassifier';
import {
  buildComplianceClipboardText,
  downloadComplianceExcel,
  getComplianceExcelFilename,
  groupPostingsByArea,
  groupPostingsByPolicy,
} from '../utils/complianceExcelExport';
import { formatIsoToDdMmYyyy } from '../utils/dateHelpers';

interface ComplianceTeamViewProps {
  complianceState: ComplianceStateMap;
  activeGroupId: ComplianceGroupId;
  onChangeGroupId: (groupId: ComplianceGroupId) => void;
  onUpdateProfile: (
    groupId: ComplianceGroupId,
    updater: (prev: ComplianceFactoryProfile) => ComplianceFactoryProfile,
  ) => void;
  factoryDraftsById: Record<string, InspectionReportDraft | null>;
  reportDateIso: string;
  onNotify: (message: string, tone?: 'success' | 'info' | 'error') => void;
}

type SubTab = 'quantity' | 'area' | 'rules';

const GROUP_ORDER: ComplianceGroupId[] = ['DT2', 'DT1', 'DT3'];
const CHECK_AGAIN_NOTE = 'Check lại xem có chưa rồi bổ sung';

export const ComplianceTeamView: React.FC<ComplianceTeamViewProps> = ({
  complianceState,
  activeGroupId,
  onChangeGroupId,
  onUpdateProfile,
  factoryDraftsById,
  reportDateIso,
  onNotify,
}) => {
  const [subTab, setSubTab] = useState<SubTab>('quantity');
  const [isExporting, setIsExporting] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [onlyNeedsCheck, setOnlyNeedsCheck] = useState(false);

  // Add posting form state
  const [isAdding, setIsAdding] = useState(false);
  const [newPolicyName, setNewPolicyName] = useState('');
  const [newLocation, setNewLocation] = useState('');
  const [newNote, setNewNote] = useState('');
  const [newNeedsCheck, setNewNeedsCheck] = useState(false);

  // Rules tab state
  const [newIncludeKw, setNewIncludeKw] = useState('');
  const [newExcludeKw, setNewExcludeKw] = useState('');
  const [testerInput, setTesterInput] = useState('');

  const profile = complianceState[activeGroupId];
  const activeThemeId: ComplianceExportTheme = profile.exportTheme ?? 'classic';
  const activeTheme = COMPLIANCE_EXPORT_THEMES[activeThemeId];

  const relevantDraftEntries = useMemo(() => {
    return profile.factoryIds
      .map((facId) => ({ factoryId: facId, draft: factoryDraftsById[facId] ?? null }))
      .filter((entry): entry is { factoryId: string; draft: InspectionReportDraft } =>
        Boolean(entry.draft),
      );
  }, [profile.factoryIds, factoryDraftsById]);

  // Auto-pulled legal document findings from operational drafts (DT2 merges KL_A + KL_B)
  const autoTasks = useMemo(
    () => extractComplianceTasksFromDrafts(relevantDraftEntries, profile),
    [relevantDraftEntries, profile],
  );

  const autoPostings = useMemo<CompliancePostingItem[]>(() => {
    return autoTasks
      .filter((t) => !t.done)
      .map((t) => {
        const overrideNote = t.sourceRowId
          ? profile.autoTaskOverrides[t.sourceRowId]?.notes
          : undefined;
        return {
          id: `auto_post_${t.sourceRowId ?? t.id}`,
          policyName: t.details.trim(),
          location: t.area.trim() || '(Chưa ghi khu vực)',
          note: (overrideNote ?? t.notes ?? '').trim() || CHECK_AGAIN_NOTE,
          needsCheck: true,
          origin: 'auto' as const,
          sourceRowId: t.sourceRowId,
        };
      });
  }, [autoTasks, profile.autoTaskOverrides]);

  const effectivePostings = useMemo<CompliancePostingItem[]>(() => {
    return [...(profile.postings ?? []), ...autoPostings];
  }, [profile.postings, autoPostings]);

  const filteredPostings = useMemo(() => {
    const q = searchQuery.trim().toLocaleLowerCase('vi');
    return effectivePostings.filter((item) => {
      if (onlyNeedsCheck && !item.needsCheck) return false;
      if (!q) return true;
      return (
        item.policyName.toLocaleLowerCase('vi').includes(q) ||
        item.location.toLocaleLowerCase('vi').includes(q) ||
        (item.note ?? '').toLocaleLowerCase('vi').includes(q)
      );
    });
  }, [effectivePostings, searchQuery, onlyNeedsCheck]);

  const allPolicyGroups = useMemo(
    () => groupPostingsByPolicy(effectivePostings),
    [effectivePostings],
  );
  const policyGroups = useMemo(
    () => groupPostingsByPolicy(filteredPostings),
    [filteredPostings],
  );
  const areaGroups = useMemo(
    () => groupPostingsByArea(filteredPostings),
    [filteredPostings],
  );

  const needsCheckCount = useMemo(
    () => effectivePostings.filter((p) => p.needsCheck).length,
    [effectivePostings],
  );

  const existingPolicyNames = useMemo(
    () => Array.from(new Set((profile.postings ?? []).map((p) => p.policyName))),
    [profile.postings],
  );
  const existingLocations = useMemo(
    () =>
      Array.from(new Set((profile.postings ?? []).map((p) => p.location))).sort((a, b) =>
        a.localeCompare(b, 'vi'),
      ),
    [profile.postings],
  );

  const testerResult = useMemo(() => {
    if (!testerInput.trim()) return null;
    return classifyFindingForCompliance({ details: testerInput }, profile);
  }, [testerInput, profile]);

  const handleSelectExportTheme = (themeId: ComplianceExportTheme) => {
    onUpdateProfile(activeGroupId, (prev) => ({
      ...prev,
      exportTheme: themeId,
      updatedAt: Date.now(),
    }));
  };

  const handleAddPosting = (e: React.FormEvent) => {
    e.preventDefault();
    const policy = newPolicyName.trim();
    const loc = newLocation.trim();
    if (!policy || !loc) {
      onNotify('Vui lòng nhập đầy đủ tên chính sách và khu vực dán.', 'error');
      return;
    }
    const noteText = newNote.trim() || (newNeedsCheck ? CHECK_AGAIN_NOTE : undefined);
    const entry: CompliancePostingItem = {
      id: createId('post'),
      policyName: policy,
      location: loc,
      note: noteText,
      needsCheck: newNeedsCheck,
      origin: 'manual',
    };
    onUpdateProfile(activeGroupId, (prev) => ({
      ...prev,
      postings: [...(prev.postings ?? []), entry],
      updatedAt: Date.now(),
    }));
    setNewPolicyName('');
    setNewLocation('');
    setNewNote('');
    setNewNeedsCheck(false);
    setIsAdding(false);
    onNotify('Đã thêm mục mới vào báo cáo.', 'success');
  };

  const handleOpenAddForArea = (location: string) => {
    setNewLocation(location);
    setNewPolicyName('');
    setNewNote('');
    setNewNeedsCheck(false);
    setIsAdding(true);
  };

  const handleToggleNeedsCheck = (item: CompliancePostingItem) => {
    if (item.origin === 'auto' && item.sourceRowId) {
      // Promote auto-detected item to manual/persisted state? Keep simple: hide or keep check flag.
      onNotify('Mục tự động từ báo cáo kiểm tra luôn được đánh dấu kiểm tra lại.', 'info');
      return;
    }
    onUpdateProfile(activeGroupId, (prev) => ({
      ...prev,
      postings: (prev.postings ?? []).map((p) => {
        if (p.id !== item.id) return p;
        const nextCheck = !p.needsCheck;
        const nextNote = nextCheck
          ? p.note?.trim() || CHECK_AGAIN_NOTE
          : p.note === CHECK_AGAIN_NOTE
            ? undefined
            : p.note;
        return { ...p, needsCheck: nextCheck, note: nextNote };
      }),
      updatedAt: Date.now(),
    }));
  };

  const handleUpdateNote = (item: CompliancePostingItem, noteValue: string) => {
    if (item.origin === 'auto' && item.sourceRowId) {
      const rowId = item.sourceRowId;
      onUpdateProfile(activeGroupId, (prev) => ({
        ...prev,
        autoTaskOverrides: {
          ...prev.autoTaskOverrides,
          [rowId]: {
            ...prev.autoTaskOverrides[rowId],
            notes: noteValue,
          },
        },
        updatedAt: Date.now(),
      }));
      return;
    }
    onUpdateProfile(activeGroupId, (prev) => ({
      ...prev,
      postings: (prev.postings ?? []).map((p) =>
        p.id === item.id ? { ...p, note: noteValue.trim() || undefined } : p,
      ),
      updatedAt: Date.now(),
    }));
  };

  const handleDeletePosting = (item: CompliancePostingItem) => {
    if (item.origin === 'auto' && item.sourceRowId) {
      const rowId = item.sourceRowId;
      onUpdateProfile(activeGroupId, (prev) => ({
        ...prev,
        excludedRowIds: Array.from(new Set([...prev.excludedRowIds, rowId])),
        updatedAt: Date.now(),
      }));
      onNotify('Đã ẩn mục tự động này (có thể khôi phục trong mục Từ khóa lọc).', 'info');
      return;
    }
    onUpdateProfile(activeGroupId, (prev) => ({
      ...prev,
      postings: (prev.postings ?? []).filter((p) => p.id !== item.id),
      updatedAt: Date.now(),
    }));
    onNotify('Đã xóa dòng khỏi danh sách.', 'info');
  };

  const handleResetDt2Baseline = () => {
    onUpdateProfile('DT2', (prev) => ({
      ...prev,
      postings: createDt2BaselinePostings(),
      updatedAt: Date.now(),
    }));
    onNotify('Đã đặt lại danh sách mẫu DT2 theo bảng chuẩn 2 sheet.', 'success');
  };

  const handleExportExcel = async () => {
    if (isExporting) return;
    setIsExporting(true);
    try {
      const { filename } = await downloadComplianceExcel(
        profile,
        effectivePostings,
        reportDateIso,
      );
      onNotify(`Đã tải ${filename}`, 'success');
    } catch {
      onNotify('Không thể xuất file Excel Compliance. Vui lòng thử lại.', 'error');
    } finally {
      setIsExporting(false);
    }
  };

  const handleCopySummary = async () => {
    const text = buildComplianceClipboardText(profile, effectivePostings, reportDateIso);
    try {
      await navigator.clipboard.writeText(text);
      onNotify('Đã sao chép nội dung tóm tắt để gửi Zalo.', 'success');
    } catch {
      onNotify('Không thể truy cập bộ nhớ tạm.', 'error');
    }
  };

  const handleAddKeyword = (kind: 'include' | 'exclude') => {
    const raw = (kind === 'include' ? newIncludeKw : newExcludeKw).trim();
    if (!raw) return;
    onUpdateProfile(activeGroupId, (prev) => {
      const field = kind === 'include' ? 'customIncludeKeywords' : 'customExcludeKeywords';
      if (prev[field].some((k) => k.toLowerCase() === raw.toLowerCase())) return prev;
      return { ...prev, [field]: [...prev[field], raw], updatedAt: Date.now() };
    });
    if (kind === 'include') setNewIncludeKw('');
    else setNewExcludeKw('');
  };

  const handleRemoveKeyword = (kind: 'include' | 'exclude', kw: string) => {
    onUpdateProfile(activeGroupId, (prev) => {
      const field = kind === 'include' ? 'customIncludeKeywords' : 'customExcludeKeywords';
      return { ...prev, [field]: prev[field].filter((k) => k !== kw), updatedAt: Date.now() };
    });
  };

  const handleRestoreExcluded = () => {
    onUpdateProfile(activeGroupId, (prev) => ({
      ...prev,
      excludedRowIds: [],
      updatedAt: Date.now(),
    }));
    onNotify('Đã khôi phục tất cả mục tự động đã ẩn.', 'success');
  };

  const excelFilenamePreview = getComplianceExcelFilename(profile, reportDateIso);

  return (
    <div className="space-y-4">
      {/* Compact Header */}
      <div
        className={`rounded-xl border p-4 shadow-xs transition-colors sm:p-5 ${activeTheme.uiBannerClass}`}
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900">
                <ShieldCheck className="h-4.5 w-4.5" />
              </span>
              <h2 className="text-lg font-bold text-slate-900 sm:text-xl dark:text-slate-100">
                {activeTheme.excelTitlePrefix}Compliance — {profile.shortLabel}
              </h2>
              <span className="text-xs text-slate-500 dark:text-slate-400">
                {formatIsoToDdMmYyyy(reportDateIso)}
              </span>
            </div>
            <p className="mt-1 max-w-2xl text-xs text-slate-600 sm:text-sm dark:text-slate-300">
              Báo cáo nội bộ gồm đúng 2 sheet: <strong>So luong</strong> và{' '}
              <strong>Phan loai theo khu vuc</strong>. Số lượng được tự đếm theo danh sách khu vực
              dán.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleCopySummary()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 sm:text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              <ClipboardCopy className="h-4 w-4" />
              <span>Copy Zalo</span>
            </button>
            <button
              type="button"
              onClick={() => void handleExportExcel()}
              disabled={isExporting}
              title={excelFilenamePreview}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold shadow-xs transition-colors disabled:opacity-60 sm:text-sm ${activeTheme.uiButtonClass}`}
            >
              <Download className="h-4 w-4" />
              <span>{isExporting ? 'Đang xuất...' : 'Xuất Excel'}</span>
            </button>
          </div>
        </div>

        {/* Team Switcher + Theme Selector */}
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-slate-200/70 pt-3 dark:border-slate-800">
          <div className="flex flex-wrap items-center gap-2">
            {GROUP_ORDER.map((gid) => {
              const g = complianceState[gid];
              const active = gid === activeGroupId;
              return (
                <button
                  key={gid}
                  type="button"
                  onClick={() => {
                    onChangeGroupId(gid);
                    setIsAdding(false);
                  }}
                  className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors sm:text-sm ${
                    active
                      ? 'border-slate-900 bg-slate-900 text-white dark:border-slate-100 dark:bg-slate-100 dark:text-slate-900'
                      : 'border-slate-200 bg-white/80 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                  }`}
                >
                  {g.shortLabel}
                  {!g.isDetailedProfile && <span className="ml-1 font-normal opacity-70">(mẫu)</span>}
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 dark:text-slate-400">
              <Sparkles className="h-3.5 w-3.5" />
              <span>Giao diện file:</span>
            </span>
            {COMPLIANCE_EXPORT_THEME_ORDER.map((tid) => {
              const t = COMPLIANCE_EXPORT_THEMES[tid];
              const selected = activeThemeId === tid;
              return (
                <button
                  key={tid}
                  type="button"
                  onClick={() => handleSelectExportTheme(tid)}
                  title={t.description}
                  className={`rounded-lg border px-2.5 py-1 text-xs font-semibold transition-colors ${
                    selected
                      ? t.uiActiveClass
                      : 'border-slate-200 bg-white/80 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                  }`}
                >
                  {t.chipLabel}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Compact 3-Metric Strip */}
      <div className="grid grid-cols-3 gap-2.5">
        <div className="rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 dark:border-slate-800 dark:bg-slate-900">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
            Chính sách
          </div>
          <div className="font-mono-tabular mt-0.5 text-xl font-bold text-slate-900 dark:text-slate-100">
            {allPolicyGroups.length}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 dark:border-slate-800 dark:bg-slate-900">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
            Vị trí dán
          </div>
          <div className="font-mono-tabular mt-0.5 text-xl font-bold text-slate-900 dark:text-slate-100">
            {effectivePostings.length}
          </div>
        </div>
        <button
          type="button"
          onClick={() => setOnlyNeedsCheck((v) => !v)}
          className={`rounded-xl border px-3.5 py-2.5 text-left transition-colors ${
            onlyNeedsCheck
              ? 'border-yellow-500 bg-yellow-100 dark:border-yellow-500 dark:bg-yellow-950/60'
              : 'border-yellow-300 bg-yellow-50/70 hover:bg-yellow-100/80 dark:border-yellow-800/70 dark:bg-yellow-950/25'
          }`}
        >
          <div className="text-[11px] font-semibold uppercase tracking-wide text-yellow-900 dark:text-yellow-300">
            Cần kiểm tra
          </div>
          <div className="font-mono-tabular mt-0.5 text-xl font-bold text-yellow-950 dark:text-yellow-200">
            {needsCheckCount}
          </div>
        </button>
      </div>

      {/* Sub-tabs */}
      <div className="flex flex-wrap items-center gap-1 rounded-xl border border-slate-200 bg-white p-1.5 dark:border-slate-800 dark:bg-slate-900">
        {[
          {
            id: 'quantity' as const,
            label: 'Số lượng',
            icon: LayoutList,
            count: allPolicyGroups.length,
          },
          {
            id: 'area' as const,
            label: 'Theo khu vực',
            icon: MapPin,
            count: existingLocations.length,
          },
          {
            id: 'rules' as const,
            label: 'Từ khóa lọc',
            icon: SlidersHorizontal,
            count: profile.customIncludeKeywords.length + profile.customExcludeKeywords.length,
          },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = subTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSubTab(tab.id)}
              className={`flex flex-1 items-center justify-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold transition-colors sm:flex-none sm:text-sm ${
                active
                  ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800'
              }`}
            >
              <Icon className="h-4 w-4 shrink-0" />
              <span className="truncate">{tab.label}</span>
              <span
                className={`font-mono-tabular rounded px-1.5 py-0.5 text-[11px] font-bold ${
                  active
                    ? 'bg-white/20 text-current dark:bg-slate-900/20'
                    : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                }`}
              >
                {tab.count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Shared Toolbar for Sheet 1 & Sheet 2 views */}
      {(subTab === 'quantity' || subTab === 'area') && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="relative min-w-[200px] flex-1 max-w-sm">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Tìm chính sách hoặc khu vực dán..."
                className="w-full rounded-lg border border-slate-300 bg-white py-1.5 pr-8 pl-8 text-xs text-slate-800 focus:border-slate-500 focus:outline-none sm:text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Xóa tìm kiếm"
                  className="absolute top-1/2 right-2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {onlyNeedsCheck && (
                <button
                  type="button"
                  onClick={() => setOnlyNeedsCheck(false)}
                  className="inline-flex items-center gap-1 rounded-lg border border-yellow-400 bg-yellow-100 px-2.5 py-1.5 text-xs font-semibold text-yellow-950"
                >
                  <span>Đang lọc: tô vàng</span>
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
              {activeGroupId === 'DT2' && (
                <button
                  type="button"
                  onClick={handleResetDt2Baseline}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>Đặt lại mẫu DT2</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setIsAdding((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 sm:text-sm dark:bg-slate-100 dark:text-slate-900"
              >
                {isAdding ? <X className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
                <span>{isAdding ? 'Đóng' : 'Thêm mục'}</span>
              </button>
            </div>
          </div>

          {isAdding && (
            <form
              onSubmit={handleAddPosting}
              className="grid gap-3 rounded-xl border border-slate-300 bg-slate-50 p-4 sm:grid-cols-2 lg:grid-cols-[1.2fr_1.2fr_1fr_auto] dark:border-slate-700 dark:bg-slate-900/80"
            >
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                  Tên chính sách
                </label>
                <input
                  required
                  list="compliance-policy-suggestions"
                  value={newPolicyName}
                  onChange={(e) => setNewPolicyName(e.target.value)}
                  placeholder="Ví dụ: MSDS nhớt castrol"
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                />
                <datalist id="compliance-policy-suggestions">
                  {existingPolicyNames.map((name) => (
                    <option key={name} value={name} />
                  ))}
                </datalist>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                  Khu vực dán
                </label>
                <input
                  required
                  list="compliance-location-suggestions"
                  value={newLocation}
                  onChange={(e) => setNewLocation(e.target.value)}
                  placeholder="Ví dụ: Bảng thông tin xưởng A"
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                />
                <datalist id="compliance-location-suggestions">
                  {existingLocations.map((loc) => (
                    <option key={loc} value={loc} />
                  ))}
                </datalist>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                  Ghi chú
                </label>
                <input
                  value={newNote}
                  onChange={(e) => setNewNote(e.target.value)}
                  placeholder={newNeedsCheck ? CHECK_AGAIN_NOTE : 'Tùy chọn...'}
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
              <div className="flex flex-col justify-end gap-2">
                <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-slate-300">
                  <input
                    type="checkbox"
                    checked={newNeedsCheck}
                    onChange={(e) => setNewNeedsCheck(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 accent-yellow-500"
                  />
                  <span>Tô vàng kiểm tra</span>
                </label>
                <button
                  type="submit"
                  className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800"
                >
                  Thêm
                </button>
              </div>
            </form>
          )}
        </div>
      )}

      {/* ================================================================== */}
      {/* SUB-TAB 1: SỐ LƯỢNG (MIRRORS EXCEL SHEET "So luong")               */}
      {/* ================================================================== */}
      {subTab === 'quantity' && (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
          {policyGroups.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
              Không tìm thấy mục nào phù hợp bộ lọc hiện tại.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-300 bg-slate-100 text-xs font-bold text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100">
                    <th className="w-[34%] border-r border-slate-200 px-3 py-2.5 dark:border-slate-700">
                      Tên chính sách
                    </th>
                    <th className="w-[10%] border-r border-slate-200 px-2 py-2.5 text-center dark:border-slate-700">
                      Số lượng
                    </th>
                    <th className="px-3 py-2.5">Khu vực dán</th>
                    <th className="w-[120px] px-2 py-2.5 text-right">Thao tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {policyGroups.map((group) =>
                    group.items.map((item, idx) => {
                      const isFirst = idx === 0;
                      const yellowBg = item.needsCheck
                        ? 'bg-yellow-100/85 dark:bg-yellow-900/30'
                        : '';
                      const groupYellowBg = group.allNeedsCheck
                        ? 'bg-yellow-100/85 dark:bg-yellow-900/30'
                        : '';
                      return (
                        <tr
                          key={item.id}
                          className={`border-b border-slate-200/80 dark:border-slate-800 ${
                            item.origin === 'auto' ? 'italic' : ''
                          }`}
                        >
                          {isFirst && (
                            <td
                              rowSpan={group.items.length}
                              className={`border-r border-slate-200 px-3 py-2 align-middle font-semibold text-slate-900 dark:border-slate-700 dark:text-slate-100 ${groupYellowBg}`}
                            >
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span>{group.policyName}</span>
                                {item.origin === 'auto' && (
                                  <span className="rounded border border-blue-300 bg-blue-50 px-1.5 py-0.5 text-[10px] font-semibold not-italic text-blue-800 dark:border-blue-800 dark:bg-blue-950/60 dark:text-blue-200">
                                    Từ báo cáo kiểm tra
                                  </span>
                                )}
                              </div>
                            </td>
                          )}
                          {isFirst && (
                            <td
                              rowSpan={group.items.length}
                              className={`font-mono-tabular border-r border-slate-200 px-2 py-2 text-center align-middle text-base font-bold text-slate-900 dark:border-slate-700 dark:text-slate-100 ${groupYellowBg}`}
                            >
                              {group.count}
                            </td>
                          )}
                          <td
                            className={`px-3 py-2 text-slate-800 dark:text-slate-200 ${yellowBg}`}
                          >
                            <div>{item.location}</div>
                            {item.note && (
                              <div className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
                                {item.note}
                              </div>
                            )}
                          </td>
                          <td className={`px-2 py-1.5 text-right whitespace-nowrap ${yellowBg}`}>
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => handleToggleNeedsCheck(item)}
                                title={
                                  item.needsCheck
                                    ? 'Bỏ đánh dấu kiểm tra lại'
                                    : 'Đánh dấu tô vàng kiểm tra lại'
                                }
                                className={`rounded-md p-1.5 transition-colors ${
                                  item.needsCheck
                                    ? 'bg-yellow-300 text-yellow-950 hover:bg-yellow-400'
                                    : 'text-slate-400 hover:bg-yellow-100 hover:text-yellow-800'
                                }`}
                              >
                                <Flag className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeletePosting(item)}
                                title={item.origin === 'auto' ? 'Ẩn mục tự động' : 'Xóa dòng'}
                                className="rounded-md p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40 dark:hover:text-red-400"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    }),
                  )}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* ================================================================== */}
      {/* SUB-TAB 2: THEO KHU VỰC (MIRRORS EXCEL SHEET "Phan loai...")       */}
      {/* ================================================================== */}
      {subTab === 'area' && (
        <div className="space-y-3">
          {areaGroups.length === 0 ? (
            <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
              Không tìm thấy khu vực nào phù hợp bộ lọc hiện tại.
            </div>
          ) : (
            areaGroups.map((group) => (
              <section
                key={group.location}
                className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-4 py-2.5 dark:border-slate-800 dark:bg-slate-800/60">
                  <div className="flex items-center gap-2">
                    <MapPin className="h-4 w-4 text-slate-500" />
                    <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                      {group.location}
                    </h3>
                    <span className="font-mono-tabular rounded bg-slate-200/80 px-1.5 py-0.5 text-xs font-bold text-slate-700 dark:bg-slate-700 dark:text-slate-200">
                      {group.items.length}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleOpenAddForArea(group.location)}
                    className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200"
                  >
                    <Plus className="h-3 w-3" />
                    <span>Thêm chính sách</span>
                  </button>
                </div>

                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {group.items.map((item) => (
                    <div
                      key={item.id}
                      className={`flex flex-wrap items-center gap-2 px-4 py-2.5 sm:flex-nowrap ${
                        item.needsCheck ? 'bg-yellow-100/80 dark:bg-yellow-900/25' : ''
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-sm font-medium text-slate-900 dark:text-slate-100">
                            {item.policyName}
                          </span>
                          {item.origin === 'auto' && (
                            <span className="rounded border border-blue-300 bg-blue-50 px-1.5 py-0.5 text-[10px] font-semibold text-blue-800 dark:border-blue-800 dark:bg-blue-950/60 dark:text-blue-200">
                              Tự động
                            </span>
                          )}
                        </div>
                        <input
                          value={item.note ?? ''}
                          onChange={(e) => handleUpdateNote(item, e.target.value)}
                          placeholder="Ghi chú (tùy chọn)..."
                          className="mt-1 w-full rounded border border-transparent bg-transparent px-1.5 py-0.5 text-xs text-slate-700 hover:border-slate-300 focus:border-slate-400 focus:bg-white focus:outline-none dark:text-slate-300 dark:focus:bg-slate-800"
                        />
                      </div>

                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          onClick={() => handleToggleNeedsCheck(item)}
                          title={
                            item.needsCheck
                              ? 'Bỏ đánh dấu kiểm tra lại'
                              : 'Đánh dấu tô vàng kiểm tra lại'
                          }
                          className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs font-medium transition-colors ${
                            item.needsCheck
                              ? 'border-yellow-500 bg-yellow-300 text-yellow-950 hover:bg-yellow-400'
                              : 'border-slate-200 bg-white text-slate-600 hover:bg-yellow-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                          }`}
                        >
                          <Flag className="h-3 w-3" />
                          <span className="hidden sm:inline">
                            {item.needsCheck ? 'Cần kiểm tra' : 'Đánh dấu'}
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeletePosting(item)}
                          aria-label="Xóa"
                          className="rounded-md p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40 dark:hover:text-red-400"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            ))
          )}
        </div>
      )}

      {/* ================================================================== */}
      {/* SUB-TAB 3: TỪ KHÓA LỌC TỰ ĐỘNG                                     */}
      {/* ================================================================== */}
      {subTab === 'rules' && (
        <div className="space-y-4">
          {profile.excludedRowIds.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm dark:border-slate-800 dark:bg-slate-900">
              <span className="text-slate-700 dark:text-slate-300">
                Đang ẩn <strong>{profile.excludedRowIds.length}</strong> mục tự động từ báo cáo kiểm
                tra.
              </span>
              <button
                type="button"
                onClick={handleRestoreExcluded}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Khôi phục tất cả</span>
              </button>
            </div>
          )}

          <div className="grid gap-4 lg:grid-cols-2">
            {/* Default Exclusions */}
            <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
              <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-slate-100">
                <AlertTriangle className="h-4 w-4 text-amber-600" />
                <span>Ngoại lệ mặc định (không đưa vào báo cáo Compliance)</span>
              </div>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Các ghi chú bảo trì máy và kiểm tra thiết bị thuộc bộ phận Cơ điện / Vận hành sẽ
                luôn được lọc bỏ tự động.
              </p>
              <div className="mt-3 flex flex-wrap gap-1.5">
                {DEFAULT_EXCLUDE_PATTERNS.map((ex) => (
                  <span
                    key={ex.normalized}
                    className="rounded-md border border-amber-200 bg-amber-50 px-2 py-1 text-xs font-medium text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-200"
                  >
                    {ex.label}
                  </span>
                ))}
              </div>
            </div>

            {/* Live Tester */}
            <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
              <div className="text-sm font-bold text-slate-900 dark:text-slate-100">
                Kiểm tra nhanh câu ghi chú
              </div>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Nhập thử một ghi chú kiểm tra xưởng để xem có được tự động chuyển sang báo cáo
                Compliance hay không.
              </p>
              <input
                value={testerInput}
                onChange={(e) => setTesterInput(e.target.value)}
                placeholder='Ví dụ: "Thiếu MSDS nhớt castrol" hoặc "KT bPCC"'
                className="mt-3 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
              />
              {testerResult && (
                <div
                  className={`mt-2.5 rounded-lg border px-3 py-2 text-xs font-medium ${
                    testerResult.excluded
                      ? 'border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200'
                      : testerResult.matched
                        ? 'border-emerald-300 bg-emerald-50 text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200'
                        : 'border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                  }`}
                >
                  {testerResult.excluded
                    ? `Loại trừ: ${testerResult.excludeReason}`
                    : testerResult.matched
                      ? `Tự động thêm vào Compliance (từ khóa: ${testerResult.matchedKeywords.join(', ')})`
                      : 'Không khớp từ khóa hồ sơ pháp lý.'}
                </div>
              )}
            </div>
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            {/* Custom Include Keywords */}
            <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                Từ khóa bổ sung riêng cho {profile.shortLabel}
              </h3>
              <div className="mt-2 flex gap-2">
                <input
                  value={newIncludeKw}
                  onChange={(e) => setNewIncludeKw(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddKeyword('include');
                    }
                  }}
                  placeholder="Thêm từ khóa nhận diện..."
                  className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-800"
                />
                <button
                  type="button"
                  onClick={() => handleAddKeyword('include')}
                  className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white dark:bg-slate-100 dark:text-slate-900"
                >
                  Thêm
                </button>
              </div>
              <div className="mt-2.5 flex flex-wrap gap-1.5">
                {profile.customIncludeKeywords.length === 0 ? (
                  <span className="text-xs text-slate-400">Chưa có từ khóa bổ sung.</span>
                ) : (
                  profile.customIncludeKeywords.map((kw) => (
                    <span
                      key={kw}
                      className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2 py-1 text-xs text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200"
                    >
                      <span>{kw}</span>
                      <button
                        type="button"
                        onClick={() => handleRemoveKeyword('include', kw)}
                        aria-label={`Xóa ${kw}`}
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </span>
                  ))
                )}
              </div>
            </div>

            {/* Custom Exclude Keywords */}
            <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                Từ khóa loại trừ riêng cho {profile.shortLabel}
              </h3>
              <div className="mt-2 flex gap-2">
                <input
                  value={newExcludeKw}
                  onChange={(e) => setNewExcludeKw(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddKeyword('exclude');
                    }
                  }}
                  placeholder="Thêm từ khóa bỏ qua..."
                  className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-800"
                />
                <button
                  type="button"
                  onClick={() => handleAddKeyword('exclude')}
                  className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white dark:bg-slate-100 dark:text-slate-900"
                >
                  Thêm
                </button>
              </div>
              <div className="mt-2.5 flex flex-wrap gap-1.5">
                {profile.customExcludeKeywords.length === 0 ? (
                  <span className="text-xs text-slate-400">Chưa có từ khóa loại trừ riêng.</span>
                ) : (
                  profile.customExcludeKeywords.map((kw) => (
                    <span
                      key={kw}
                      className="inline-flex items-center gap-1 rounded-md border border-red-200 bg-red-50 px-2 py-1 text-xs text-red-900 dark:border-red-800 dark:bg-red-950/40 dark:text-red-200"
                    >
                      <span>{kw}</span>
                      <button
                        type="button"
                        onClick={() => handleRemoveKeyword('exclude', kw)}
                        aria-label={`Xóa ${kw}`}
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </span>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
