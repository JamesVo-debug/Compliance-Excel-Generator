import React, { useMemo, useState } from 'react';
import {
  ArrowRightCircle,
  CheckSquare,
  Pin,
  Plus,
  RotateCcw,
  Search,
  Square,
  Trash2,
} from 'lucide-react';
import {
  CHECKLIST_HEADER_NOTE,
  CHECKLIST_HEADER_TITLE,
  PRE_AUDIT_BADGE_TEXT,
} from '../data/checklistDefaults';
import { ChecklistItem } from '../types/report';

interface ChecklistViewProps {
  items: ChecklistItem[];
  onUpdateItem: (id: string, patch: Partial<ChecklistItem>) => void;
  onBulkSetIncluded: (ids: string[], included: boolean) => void;
  onAddItem: () => void;
  onDeleteItem: (id: string) => void;
  onPromoteToReport: (item: ChecklistItem, resolvedCategory: string) => void;
  onRequestResetDefaults: () => void;
}

type InclusionFilter = 'all' | 'included' | 'priority';

export const ChecklistView: React.FC<ChecklistViewProps> = ({
  items,
  onUpdateItem,
  onBulkSetIncluded,
  onAddItem,
  onDeleteItem,
  onPromoteToReport,
  onRequestResetDefaults,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [inclusionFilter, setInclusionFilter] = useState<InclusionFilter>('all');

  // Resolve inherited category BEFORE filtering/pinning so child rows never lose their category
  const enrichedItems = useMemo(() => {
    let lastCat = '';
    const mapped = items.map((item) => {
      if (item.category.trim()) {
        lastCat = item.category.trim();
      }
      return {
        item,
        resolvedCategory: item.category.trim() || lastCat,
      };
    });

    // Pin [TRƯỚC NGÀY AUDIT] items to the top while keeping relative order within each group
    const priority = mapped.filter((e) => Boolean(e.item.isPreAuditPriority));
    const regular = mapped.filter((e) => !e.item.isPreAuditPriority);
    return [...priority, ...regular];
  }, [items]);

  const distinctCategories = useMemo(() => {
    const set = new Set<string>();
    for (const entry of enrichedItems) {
      if (entry.resolvedCategory) set.add(entry.resolvedCategory);
    }
    return Array.from(set);
  }, [enrichedItems]);

  const includedCount = useMemo(
    () => items.filter((item) => Boolean(item.included)).length,
    [items],
  );

  const priorityIncludedCount = useMemo(
    () => items.filter((item) => Boolean(item.included) && Boolean(item.isPreAuditPriority)).length,
    [items],
  );

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return enrichedItems.filter(({ item, resolvedCategory }) => {
      if (inclusionFilter === 'included' && !item.included) return false;
      if (inclusionFilter === 'priority' && !item.isPreAuditPriority) return false;
      if (categoryFilter !== 'ALL' && resolvedCategory !== categoryFilter) {
        return false;
      }
      if (!q) return true;
      return (
        item.category.toLowerCase().includes(q) ||
        resolvedCategory.toLowerCase().includes(q) ||
        item.area.toLowerCase().includes(q) ||
        item.details.toLowerCase().includes(q) ||
        item.imageNote.toLowerCase().includes(q) ||
        item.notes.toLowerCase().includes(q)
      );
    });
  }, [enrichedItems, searchQuery, categoryFilter, inclusionFilter]);

  const visibleIds = useMemo(() => filteredItems.map((e) => e.item.id), [filteredItems]);
  const allVisibleIncluded =
    visibleIds.length > 0 && filteredItems.every((e) => Boolean(e.item.included));

  return (
    <div className="space-y-4">
      {/* Header Banner + Auditor Selection Status */}
      <div className="rounded-lg border border-amber-300 bg-[#FFF59D] px-3.5 py-3 text-slate-900 sm:px-5 sm:py-3.5 dark:border-amber-400/60 dark:bg-amber-200/95">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-slate-900">{CHECKLIST_HEADER_TITLE}</h2>
            <p className="mt-1 text-xs leading-relaxed text-slate-800">{CHECKLIST_HEADER_NOTE}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs font-semibold">
            <span className="font-mono-tabular rounded border border-emerald-700/25 bg-emerald-50 px-2.5 py-1 text-emerald-900">
              Đưa vào báo cáo: {includedCount}/{items.length} mục
            </span>
            {priorityIncludedCount > 0 && (
              <span className="font-mono-tabular rounded border border-red-700/30 bg-red-50 px-2.5 py-1 text-red-800">
                {PRE_AUDIT_BADGE_TEXT}: {priorityIncludedCount}
              </span>
            )}
          </div>
        </div>
        <p className="mt-2 text-[11px] font-medium text-slate-800/85">
          Tick chọn các mục cần đưa vào Sheet &quot;Lỗi khắc phục khi kiểm tra&quot; khi xuất Excel/Email. Các dòng nhập từ <code className="font-mono-tabular font-bold">@</code> được tự động chọn và ghim lên đầu với nhãn <span className="font-bold text-red-700">{PRE_AUDIT_BADGE_TEXT}</span>.
        </p>
      </div>

      {/* Filter & Actions Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-lg border border-slate-200 bg-white px-3 py-2.5 sm:gap-3 sm:px-4 sm:py-3 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto sm:gap-2.5">
          <div className="relative w-full sm:w-auto">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400 dark:text-slate-500" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Tìm khu vực, nội dung kiểm tra..."
              className="w-full rounded-md border border-slate-300 bg-white py-1.5 pr-3 pl-8 text-base text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none sm:w-56 sm:text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-slate-400"
            />
          </div>

          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-800 focus:border-slate-900 focus:outline-none sm:w-auto sm:text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:border-slate-400"
          >
            <option value="ALL">Tất cả phân loại ({items.length})</option>
            {distinctCategories.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>

          <div className="flex flex-wrap items-center gap-1 rounded-md border border-slate-200 bg-slate-50 p-0.5 dark:border-slate-700 dark:bg-slate-950">
            <button
              type="button"
              onClick={() => setInclusionFilter('all')}
              className={`whitespace-nowrap rounded px-2.5 py-1 text-xs font-medium transition-colors ${
                inclusionFilter === 'all'
                  ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                  : 'text-slate-600 hover:bg-slate-200/60 dark:text-slate-300 dark:hover:bg-slate-800'
              }`}
            >
              Tất cả ({items.length})
            </button>
            <button
              type="button"
              onClick={() => setInclusionFilter('included')}
              className={`whitespace-nowrap rounded px-2.5 py-1 text-xs font-medium transition-colors ${
                inclusionFilter === 'included'
                  ? 'bg-emerald-700 text-white dark:bg-emerald-500 dark:text-slate-950'
                  : 'text-slate-600 hover:bg-slate-200/60 dark:text-slate-300 dark:hover:bg-slate-800'
              }`}
            >
              Đã chọn xuất ({includedCount})
            </button>
            <button
              type="button"
              onClick={() => setInclusionFilter('priority')}
              className={`whitespace-nowrap rounded px-2.5 py-1 text-xs font-medium transition-colors ${
                inclusionFilter === 'priority'
                  ? 'bg-red-600 text-white'
                  : 'text-slate-600 hover:bg-slate-200/60 dark:text-slate-300 dark:hover:bg-slate-800'
              }`}
            >
              Trước Audit (@)
            </button>
          </div>
        </div>

        <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
          <button
            type="button"
            disabled={visibleIds.length === 0}
            onClick={() => onBulkSetIncluded(visibleIds, !allVisibleIncluded)}
            className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border border-slate-300 bg-white px-2.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40 sm:py-1.5 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
          >
            {allVisibleIncluded ? (
              <>
                <Square className="h-3.5 w-3.5" />
                Bỏ chọn đang lọc
              </>
            ) : (
              <>
                <CheckSquare className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                Chọn tất cả đang lọc
              </>
            )}
          </button>
          <button
            type="button"
            onClick={onRequestResetDefaults}
            className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 sm:py-1.5 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Khôi phục danh sách gốc
          </button>
          <button
            type="button"
            onClick={onAddItem}
            className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md bg-slate-900 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-800 sm:py-1.5 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white"
          >
            <Plus className="h-3.5 w-3.5" />
            Thêm mục kiểm tra
          </button>
        </div>
      </div>

      {/* Checklist Editable Table */}
      <div className="border-b border-slate-200 px-1 text-[11px] text-slate-500 md:hidden dark:border-slate-800 dark:text-slate-400">
        Vuốt ngang bảng bên dưới để tick chọn xuất báo cáo và chỉnh sửa nội dung.
      </div>
      <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <table className="w-full min-w-[1140px] border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-100 text-slate-700 dark:border-slate-800 dark:bg-slate-800/80 dark:text-slate-200">
              <th className="w-20 px-3 py-2.5 text-center font-semibold">Xuất BC</th>
              <th className="w-28 px-2 py-2.5 text-center font-semibold">Ghim @</th>
              <th className="w-36 px-3 py-2.5 font-semibold">Phân loại</th>
              <th className="w-36 px-3 py-2.5 font-semibold">Khu vực</th>
              <th className="min-w-[270px] px-3 py-2.5 font-semibold">Chi tiết</th>
              <th className="w-32 px-3 py-2.5 font-semibold">Người thực hiện</th>
              <th className="w-28 px-3 py-2.5 font-semibold">Ngày HT</th>
              <th className="w-40 px-3 py-2.5 font-semibold">Hình ảnh / Xử lý</th>
              <th className="w-32 px-3 py-2.5 font-semibold">Ghi chú</th>
              <th className="w-40 px-3 py-2.5 text-right font-semibold">Thao tác</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
            {filteredItems.length === 0 ? (
              <tr>
                <td colSpan={10} className="px-4 py-10 text-center text-sm text-slate-500 dark:text-slate-400">
                  Không tìm thấy mục nào phù hợp với bộ lọc hiện tại.
                </td>
              </tr>
            ) : (
              filteredItems.map(({ item, resolvedCategory }, idx) => {
                const isIncluded = Boolean(item.included);
                const isPriority = Boolean(item.isPreAuditPriority);

                return (
                  <tr
                    key={item.id}
                    className={`align-top transition-colors ${
                      isPriority && isIncluded
                        ? 'bg-red-50/45 hover:bg-red-50/75 dark:bg-red-950/20 dark:hover:bg-red-950/30'
                        : isIncluded
                          ? 'bg-emerald-50/40 hover:bg-emerald-50/70 dark:bg-emerald-950/15 dark:hover:bg-emerald-950/25'
                          : 'opacity-75 hover:bg-slate-50/80 hover:opacity-100 dark:hover:bg-slate-800/50'
                    }`}
                  >
                    <td className="px-2 py-2.5 text-center">
                      <label className="inline-flex cursor-pointer flex-col items-center gap-1">
                        <input
                          type="checkbox"
                          checked={isIncluded}
                          onChange={(e) =>
                            onUpdateItem(item.id, { included: e.target.checked })
                          }
                          className="h-4 w-4 rounded accent-emerald-600 dark:accent-emerald-400"
                          aria-label={`Đưa mục ${idx + 1} vào báo cáo`}
                        />
                        <span className="font-mono-tabular text-[10px] text-slate-400 dark:text-slate-500">
                          #{idx + 1}
                        </span>
                      </label>
                    </td>
                    <td className="px-2 py-2.5 text-center">
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateItem(item.id, {
                            isPreAuditPriority: !isPriority,
                            included: !isPriority ? true : item.included,
                          })
                        }
                        title={
                          isPriority
                            ? 'Đang ghim lên đầu Sheet 3 với nhãn [TRƯỚC NGÀY AUDIT] — bấm để bỏ ghim'
                            : 'Ghim lên đầu Sheet 3 với nhãn [TRƯỚC NGÀY AUDIT]'
                        }
                        className={`inline-flex items-center gap-1 whitespace-nowrap rounded border px-2 py-1 text-[10px] font-bold transition-colors ${
                          isPriority
                            ? 'border-red-600 bg-red-600 text-white'
                            : 'border-slate-200 bg-white text-slate-500 hover:border-red-300 hover:text-red-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400 dark:hover:border-red-500/60 dark:hover:text-red-300'
                        }`}
                      >
                        <Pin className="h-3 w-3" />
                        {isPriority ? 'TRƯỚC AUDIT' : 'Ghim @'}
                      </button>
                    </td>
                    <td className="px-2 py-2">
                      <input
                        type="text"
                        value={item.category}
                        onChange={(e) => onUpdateItem(item.id, { category: e.target.value })}
                        placeholder={resolvedCategory ? `(${resolvedCategory})` : 'Phân loại'}
                        className="w-full rounded border border-transparent bg-transparent px-2 py-1 font-semibold text-slate-900 placeholder:font-normal placeholder:text-slate-400 hover:border-slate-200 focus:border-slate-400 focus:bg-white focus:outline-none dark:text-slate-100 dark:placeholder:text-slate-500 dark:hover:border-slate-700 dark:focus:border-slate-500 dark:focus:bg-slate-950"
                      />
                    </td>
                    <td className="px-2 py-2">
                      <input
                        type="text"
                        value={item.area}
                        onChange={(e) => onUpdateItem(item.id, { area: e.target.value })}
                        placeholder="Khu vực"
                        className="w-full rounded border border-transparent bg-transparent px-2 py-1 text-slate-800 placeholder:text-slate-400 hover:border-slate-200 focus:border-slate-400 focus:bg-white focus:outline-none dark:text-slate-200 dark:placeholder:text-slate-500 dark:hover:border-slate-700 dark:focus:border-slate-500 dark:focus:bg-slate-950"
                      />
                    </td>
                    <td className="px-2 py-2">
                      {isPriority && (
                        <div className="mb-1 px-2">
                          <span className="inline-block rounded bg-red-600 px-1.5 py-0.5 text-[10px] font-bold tracking-wide text-white">
                            {PRE_AUDIT_BADGE_TEXT}
                          </span>
                        </div>
                      )}
                      <textarea
                        rows={2}
                        value={item.details}
                        onChange={(e) => onUpdateItem(item.id, { details: e.target.value })}
                        placeholder="Chi tiết yêu cầu..."
                        className="w-full resize-y rounded border border-transparent bg-transparent px-2 py-1 leading-relaxed text-slate-900 placeholder:text-slate-400 hover:border-slate-200 focus:border-slate-400 focus:bg-white focus:outline-none dark:text-slate-100 dark:placeholder:text-slate-500 dark:hover:border-slate-700 dark:focus:border-slate-500 dark:focus:bg-slate-950"
                      />
                    </td>
                    <td className="px-2 py-2">
                      <input
                        type="text"
                        value={item.owner}
                        onChange={(e) => onUpdateItem(item.id, { owner: e.target.value })}
                        placeholder="-"
                        className="w-full rounded border border-transparent bg-transparent px-2 py-1 text-slate-700 placeholder:text-slate-400 hover:border-slate-200 focus:border-slate-400 focus:bg-white focus:outline-none dark:text-slate-300 dark:placeholder:text-slate-600 dark:hover:border-slate-700 dark:focus:border-slate-500 dark:focus:bg-slate-950"
                      />
                    </td>
                    <td className="px-2 py-2">
                      <input
                        type="text"
                        value={item.dueDate}
                        onChange={(e) => onUpdateItem(item.id, { dueDate: e.target.value })}
                        placeholder="-"
                        className="font-mono-tabular w-full rounded border border-transparent bg-transparent px-2 py-1 text-slate-700 placeholder:text-slate-400 hover:border-slate-200 focus:border-slate-400 focus:bg-white focus:outline-none dark:text-slate-300 dark:placeholder:text-slate-600 dark:hover:border-slate-700 dark:focus:border-slate-500 dark:focus:bg-slate-950"
                      />
                    </td>
                    <td className="px-2 py-2">
                      <input
                        type="text"
                        value={item.imageNote}
                        onChange={(e) => onUpdateItem(item.id, { imageNote: e.target.value })}
                        placeholder="-"
                        className="w-full rounded border border-transparent bg-transparent px-2 py-1 text-slate-700 placeholder:text-slate-400 hover:border-slate-200 focus:border-slate-400 focus:bg-white focus:outline-none dark:text-slate-300 dark:placeholder:text-slate-600 dark:hover:border-slate-700 dark:focus:border-slate-500 dark:focus:bg-slate-950"
                      />
                    </td>
                    <td className="px-2 py-2">
                      <input
                        type="text"
                        value={item.notes}
                        onChange={(e) => onUpdateItem(item.id, { notes: e.target.value })}
                        placeholder="-"
                        className="w-full rounded border border-transparent bg-transparent px-2 py-1 text-slate-700 placeholder:text-slate-400 hover:border-slate-200 focus:border-slate-400 focus:bg-white focus:outline-none dark:text-slate-300 dark:placeholder:text-slate-600 dark:hover:border-slate-700 dark:focus:border-slate-500 dark:focus:bg-slate-950"
                      />
                    </td>
                    <td className="px-3 py-2 text-right">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => onPromoteToReport(item, resolvedCategory)}
                          className="inline-flex items-center gap-1 whitespace-nowrap rounded border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-800 transition-colors hover:border-slate-900 hover:bg-slate-900 hover:text-white dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-slate-100 dark:hover:bg-slate-100 dark:hover:text-slate-900"
                          title="Sao chép lỗi này sang Biên bản kiểm tra chính"
                        >
                          <ArrowRightCircle className="h-3.5 w-3.5" />
                          Chuyển vào biên bản
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteItem(item.id)}
                          className="rounded p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600 dark:text-slate-500 dark:hover:bg-red-950/50 dark:hover:text-red-400"
                          title="Xóa dòng"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};
