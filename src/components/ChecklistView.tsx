import React, { useMemo, useState } from 'react';
import { ArrowRightCircle, Plus, RotateCcw, Search, Trash2 } from 'lucide-react';
import { CHECKLIST_HEADER_NOTE, CHECKLIST_HEADER_TITLE } from '../data/checklistDefaults';
import { ChecklistItem } from '../types/report';

interface ChecklistViewProps {
  items: ChecklistItem[];
  onUpdateItem: (id: string, patch: Partial<ChecklistItem>) => void;
  onAddItem: () => void;
  onDeleteItem: (id: string) => void;
  onPromoteToReport: (item: ChecklistItem, resolvedCategory: string) => void;
  onRequestResetDefaults: () => void;
}

export const ChecklistView: React.FC<ChecklistViewProps> = ({
  items,
  onUpdateItem,
  onAddItem,
  onDeleteItem,
  onPromoteToReport,
  onRequestResetDefaults,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');

  // Resolve inherited category for rows where Col A was left blank under a group header
  const enrichedItems = useMemo(() => {
    let lastCat = '';
    return items.map((item) => {
      if (item.category.trim()) {
        lastCat = item.category.trim();
      }
      return {
        item,
        resolvedCategory: item.category.trim() || lastCat,
      };
    });
  }, [items]);

  const distinctCategories = useMemo(() => {
    const set = new Set<string>();
    for (const entry of enrichedItems) {
      if (entry.resolvedCategory) set.add(entry.resolvedCategory);
    }
    return Array.from(set);
  }, [enrichedItems]);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return enrichedItems.filter(({ item, resolvedCategory }) => {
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
  }, [enrichedItems, searchQuery, categoryFilter]);

  return (
    <div className="space-y-4">
      {/* Yellow Excel Sheet 2 Instruction Banner */}
      <div className="rounded-lg border border-amber-300 bg-[#FFF59D] px-3.5 py-3 text-slate-900 sm:px-5 sm:py-3.5 dark:border-amber-400/60 dark:bg-amber-200/95">
        <h2 className="text-sm font-bold text-slate-900">{CHECKLIST_HEADER_TITLE}</h2>
        <p className="mt-1 text-xs leading-relaxed text-slate-800">{CHECKLIST_HEADER_NOTE}</p>
      </div>

      {/* Filter & Actions Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-lg border border-slate-200 bg-white px-3 py-2.5 sm:gap-3 sm:px-4 sm:py-3 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex w-full flex-wrap items-center gap-2.5 sm:w-auto sm:gap-3">
          <div className="relative w-full sm:w-auto">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400 dark:text-slate-500" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Tìm khu vực, nội dung kiểm tra..."
              className="w-full rounded-md border border-slate-300 bg-white py-1.5 pr-3 pl-8 text-base text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none sm:w-64 sm:text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-slate-400"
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
        </div>

        <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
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
        Vuốt ngang bảng bên dưới để xem và chỉnh sửa đầy đủ các cột.
      </div>
      <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <table className="w-full min-w-[1060px] border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-100 text-slate-700 dark:border-slate-800 dark:bg-slate-800/80 dark:text-slate-200">
              <th className="w-10 px-3 py-2.5 text-center font-semibold">#</th>
              <th className="w-40 px-3 py-2.5 font-semibold">Phân loại</th>
              <th className="w-40 px-3 py-2.5 font-semibold">Khu vực</th>
              <th className="min-w-[280px] px-3 py-2.5 font-semibold">Chi tiết</th>
              <th className="w-32 px-3 py-2.5 font-semibold">Người thực hiện</th>
              <th className="w-32 px-3 py-2.5 font-semibold">Ngày hoàn thành</th>
              <th className="w-44 px-3 py-2.5 font-semibold">Hình ảnh / Xử lý</th>
              <th className="w-36 px-3 py-2.5 font-semibold">Ghi chú</th>
              <th className="w-40 px-3 py-2.5 text-right font-semibold">Thao tác</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
            {filteredItems.length === 0 ? (
              <tr>
                <td colSpan={9} className="px-4 py-10 text-center text-sm text-slate-500 dark:text-slate-400">
                  Không tìm thấy mục nào phù hợp với bộ lọc hiện tại.
                </td>
              </tr>
            ) : (
              filteredItems.map(({ item, resolvedCategory }, idx) => (
                <tr key={item.id} className="align-top transition-colors hover:bg-slate-50/80 dark:hover:bg-slate-800/50">
                  <td className="font-mono-tabular px-3 py-2.5 text-center text-slate-400 dark:text-slate-500">
                    {idx + 1}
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
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};
