import React, { useRef, useState } from 'react';
import {
  Download,
  Plus,
  RotateCcw,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { createId } from '../data/presets';
import {
  AreaAliasRule,
  CategoryInferenceRule,
  ComplianceDictionary,
  PhraseRewriteRule,
} from '../types/dictionary';
import { cloneDefaultDictionary, validateDictionary } from '../utils/dictionaryStorage';

import { isTightenedFactoryZones } from '../data/factoryZones';

interface DictionaryModalProps {
  isOpen: boolean;
  factoryId?: string;
  dictionary: ComplianceDictionary;
  onChangeDictionary: (next: ComplianceDictionary) => void;
  onNotify: (msg: string) => void;
  onClose: () => void;
}

type DictTab = 'phrases' | 'categories' | 'areas';

export const DictionaryModal: React.FC<DictionaryModalProps> = ({
  isOpen,
  factoryId,
  dictionary,
  onChangeDictionary,
  onNotify,
  onClose,
}) => {
  const [activeTab, setActiveTab] = useState<DictTab>('phrases');
  const [newAreaInput, setNewAreaInput] = useState('');
  const [newCategoryInput, setNewCategoryInput] = useState('');
  const importRef = useRef<HTMLInputElement | null>(null);

  if (!isOpen) return null;

  const handleExportDict = () => {
    const json = JSON.stringify(dictionary, null, 2);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'Tu_dien_kiem_tra_nha_xuong.json';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    onNotify('Đã xuất tệp Từ điển chuẩn hóa (.json)');
  };

  const handleImportDict = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';
    try {
      const parsed = JSON.parse(await file.text()) as unknown;
      if (!validateDictionary(parsed)) {
        onNotify('Tệp JSON không đúng cấu trúc Từ điển tuân thủ');
        return;
      }
      onChangeDictionary(parsed);
      onNotify('Đã nhập Từ điển chuẩn hóa mới');
    } catch {
      onNotify('Không thể đọc tệp từ điển JSON');
    }
  };

  const handleAddPhraseRule = () => {
    const newRule: PhraseRewriteRule = {
      id: createId('rule'),
      name: 'Quy tắc mới',
      patterns: ['từ khóa viết tắt'],
      rewriteDetails: 'Nội dung chuẩn hóa đầy đủ cho báo cáo',
      defaultCategory: dictionary.categories[0] ?? 'An toàn',
      enabled: true,
    };
    onChangeDictionary({
      ...dictionary,
      phraseRules: [newRule, ...dictionary.phraseRules],
    });
  };

  const handleUpdatePhraseRule = (id: string, patch: Partial<PhraseRewriteRule>) => {
    onChangeDictionary({
      ...dictionary,
      phraseRules: dictionary.phraseRules.map((r) =>
        r.id === id ? { ...r, ...patch } : r,
      ),
    });
  };

  const handleDeletePhraseRule = (id: string) => {
    onChangeDictionary({
      ...dictionary,
      phraseRules: dictionary.phraseRules.filter((r) => r.id !== id),
    });
  };

  const handleUpdateCategoryRule = (id: string, patch: Partial<CategoryInferenceRule>) => {
    onChangeDictionary({
      ...dictionary,
      categoryRules: dictionary.categoryRules.map((r) =>
        r.id === id ? { ...r, ...patch } : r,
      ),
    });
  };

  const handleAddCategory = () => {
    const trimmed = newCategoryInput.trim();
    if (!trimmed) return;
    const nextCats = dictionary.categories.includes(trimmed)
      ? dictionary.categories
      : [...dictionary.categories, trimmed];
    const hasRule = dictionary.categoryRules.some(
      (r) => r.category.toLowerCase() === trimmed.toLowerCase(),
    );
    const nextRules = hasRule
      ? dictionary.categoryRules
      : [
          ...dictionary.categoryRules,
          { id: createId('cat'), category: trimmed, keywords: [trimmed.toLowerCase()] },
        ];
    onChangeDictionary({
      ...dictionary,
      categories: nextCats,
      categoryRules: nextRules,
    });
    setNewCategoryInput('');
  };

  const handleAddAreaAlias = () => {
    const newRule: AreaAliasRule = {
      id: createId('area'),
      aliases: ['viết tắt khu vực'],
      normalizedArea: 'Tên khu vực chuẩn',
    };
    onChangeDictionary({
      ...dictionary,
      areaAliases: [newRule, ...dictionary.areaAliases],
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-2 backdrop-blur-[2px] sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Quản lý Từ điển chuẩn hóa & Tự điền"
    >
      <div className="flex max-h-[94dvh] w-full max-w-5xl flex-col overflow-hidden rounded-lg border border-slate-200 bg-white shadow-xl dark:border-slate-800 dark:bg-slate-900">
        {/* Header */}
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2.5 border-b border-slate-200 px-3.5 py-2.5 sm:gap-3 sm:px-5 sm:py-3.5 dark:border-slate-800">
          <div className="min-w-0 flex-1">
            <h2 className="text-sm font-semibold text-slate-900 sm:text-base dark:text-slate-100">
              Từ điển Chuẩn hóa &amp; Tự động điền
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Tùy chỉnh từ khóa nhận diện Phân loại, chuẩn hóa Khu vực và quy tắc viết lại ghi chú tốc ký · Tự lưu trên trình duyệt
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
            <input
              ref={importRef}
              type="file"
              accept=".json,application/json"
              className="hidden"
              onChange={(e) => void handleImportDict(e)}
            />
            <button
              type="button"
              onClick={() => importRef.current?.click()}
              className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              <Upload className="h-3.5 w-3.5" />
              Nhập .json
            </button>
            <button
              type="button"
              onClick={handleExportDict}
              className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              <Download className="h-3.5 w-3.5" />
              Xuất .json
            </button>
            <button
              type="button"
              onClick={() => {
                onChangeDictionary(cloneDefaultDictionary());
                onNotify('Đã khôi phục từ điển chuẩn hóa mặc định');
              }}
              className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Mặc định
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
              aria-label="Đóng"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Sub-navigation Tabs */}
        <div className="no-scrollbar flex shrink-0 items-center gap-5 overflow-x-auto border-b border-slate-200 bg-slate-50 px-3.5 text-xs font-medium sm:gap-6 sm:px-5 dark:border-slate-800 dark:bg-slate-950/60">
          <button
            type="button"
            onClick={() => setActiveTab('phrases')}
            className={`border-b-2 py-2.5 whitespace-nowrap ${
              activeTab === 'phrases'
                ? 'border-slate-900 font-semibold text-slate-900 dark:border-slate-100 dark:text-slate-100'
                : 'border-transparent text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
            }`}
          >
            Quy tắc chuẩn hóa câu ({dictionary.phraseRules.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('categories')}
            className={`border-b-2 py-2.5 whitespace-nowrap ${
              activeTab === 'categories'
                ? 'border-slate-900 font-semibold text-slate-900 dark:border-slate-100 dark:text-slate-100'
                : 'border-transparent text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
            }`}
          >
            Nhận diện Phân loại ({dictionary.categoryRules.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('areas')}
            className={`border-b-2 py-2.5 whitespace-nowrap ${
              activeTab === 'areas'
                ? 'border-slate-900 font-semibold text-slate-900 dark:border-slate-100 dark:text-slate-100'
                : 'border-transparent text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
            }`}
          >
            Khu vực &amp; Bí danh ({dictionary.areas.length})
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-3.5 sm:p-5">
          {activeTab === 'phrases' && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs text-slate-600 dark:text-slate-400">
                  Mỗi quy tắc khớp các cụm viết tắt (phân tách bằng dấu phẩy) và chuyển sang câu văn báo cáo chuẩn.
                </p>
                <button
                  type="button"
                  onClick={handleAddPhraseRule}
                  className="inline-flex shrink-0 items-center gap-1 rounded-md bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Thêm quy tắc câu
                </button>
              </div>

              <div className="overflow-x-auto rounded-md border border-slate-200 dark:border-slate-800">
                <table className="w-full min-w-[700px] border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-100 text-slate-700 dark:border-slate-800 dark:bg-slate-800/80 dark:text-slate-200">
                      <th className="w-12 px-2.5 py-2 text-center font-semibold">Bật</th>
                      <th className="w-40 px-2.5 py-2 font-semibold">Tên quy tắc</th>
                      <th className="w-56 px-2.5 py-2 font-semibold">Từ khóa / Viết tắt (dấu phẩy)</th>
                      <th className="px-2.5 py-2 font-semibold">Câu chuẩn báo cáo</th>
                      <th className="w-32 px-2.5 py-2 font-semibold">Phân loại</th>
                      <th className="w-10 px-2.5 py-2" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                    {dictionary.phraseRules.map((rule) => (
                      <tr key={rule.id} className="align-top">
                        <td className="px-2.5 py-2 text-center">
                          <input
                            type="checkbox"
                            checked={rule.enabled}
                            onChange={(e) =>
                              handleUpdatePhraseRule(rule.id, { enabled: e.target.checked })
                            }
                            className="rounded accent-slate-900 dark:accent-slate-100"
                          />
                        </td>
                        <td className="px-2 py-1.5">
                          <input
                            type="text"
                            value={rule.name}
                            onChange={(e) =>
                              handleUpdatePhraseRule(rule.id, { name: e.target.value })
                            }
                            className="w-full rounded border border-slate-200 bg-white px-2 py-1 text-xs font-medium text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                          />
                        </td>
                        <td className="px-2 py-1.5">
                          <input
                            type="text"
                            value={rule.patterns.join(', ')}
                            onChange={(e) =>
                              handleUpdatePhraseRule(rule.id, {
                                patterns: e.target.value
                                  .split(',')
                                  .map((p) => p.trim())
                                  .filter(Boolean),
                              })
                            }
                            className="font-mono-tabular w-full rounded border border-slate-200 bg-white px-2 py-1 text-xs text-slate-700 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
                          />
                        </td>
                        <td className="px-2 py-1.5">
                          <input
                            type="text"
                            value={rule.rewriteDetails}
                            onChange={(e) =>
                              handleUpdatePhraseRule(rule.id, {
                                rewriteDetails: e.target.value,
                              })
                            }
                            className="w-full rounded border border-slate-200 bg-white px-2 py-1 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                          />
                        </td>
                        <td className="px-2 py-1.5">
                          <select
                            value={rule.defaultCategory ?? ''}
                            onChange={(e) =>
                              handleUpdatePhraseRule(rule.id, {
                                defaultCategory: e.target.value || undefined,
                              })
                            }
                            className="w-full rounded border border-slate-200 bg-white px-2 py-1 text-xs text-slate-800 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                          >
                            <option value="">Tự suy luận</option>
                            {dictionary.categories.map((cat) => (
                              <option key={cat} value={cat}>
                                {cat}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="px-2 py-1.5 text-center">
                          <button
                            type="button"
                            onClick={() => handleDeletePhraseRule(rule.id)}
                            className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600 dark:text-slate-500 dark:hover:bg-red-950/50 dark:hover:text-red-400"
                            title="Xóa quy tắc"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {activeTab === 'categories' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-xs text-slate-600 dark:text-slate-400">
                  Hệ thống tự gán Phân loại dựa trên thứ tự ưu tiên từ trên xuống dưới.
                </p>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={newCategoryInput}
                    onChange={(e) => setNewCategoryInput(e.target.value)}
                    placeholder="Tên phân loại mới..."
                    className="rounded border border-slate-300 bg-white px-2.5 py-1 text-xs text-slate-900 placeholder:text-slate-400 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500"
                  />
                  <button
                    type="button"
                    onClick={handleAddCategory}
                    className="inline-flex items-center gap-1 rounded bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Thêm phân loại
                  </button>
                </div>
              </div>

              <div className="space-y-2.5">
                {dictionary.categoryRules.map((rule) => (
                  <div
                    key={rule.id}
                    className="grid grid-cols-1 gap-3 rounded-md border border-slate-200 bg-slate-50/50 p-3 md:grid-cols-12 dark:border-slate-800 dark:bg-slate-800/40"
                  >
                    <div className="md:col-span-3">
                      <label className="mb-1 block text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                        Phân loại
                      </label>
                      <input
                        type="text"
                        value={rule.category}
                        onChange={(e) =>
                          handleUpdateCategoryRule(rule.id, { category: e.target.value })
                        }
                        className="w-full rounded border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                      />
                    </div>
                    <div className="md:col-span-6">
                      <label className="mb-1 block text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                        Từ khóa nhận diện (phân tách dấu phẩy)
                      </label>
                      <input
                        type="text"
                        value={rule.keywords.join(', ')}
                        onChange={(e) =>
                          handleUpdateCategoryRule(rule.id, {
                            keywords: e.target.value
                              .split(',')
                              .map((k) => k.trim())
                              .filter(Boolean),
                          })
                        }
                        className="font-mono-tabular w-full rounded border border-slate-300 bg-white px-2.5 py-1 text-xs text-slate-800 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
                      />
                    </div>
                    <div className="md:col-span-3">
                      <label className="mb-1 block text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                        Ngoại trừ từ khóa (nếu có)
                      </label>
                      <input
                        type="text"
                        value={(rule.excludeKeywords ?? []).join(', ')}
                        onChange={(e) =>
                          handleUpdateCategoryRule(rule.id, {
                            excludeKeywords: e.target.value
                              .split(',')
                              .map((k) => k.trim())
                              .filter(Boolean),
                          })
                        }
                        placeholder="VD: vòi rửa mắt"
                        className="font-mono-tabular w-full rounded border border-slate-300 bg-white px-2.5 py-1 text-xs text-slate-700 placeholder:text-slate-400 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:placeholder:text-slate-500"
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {activeTab === 'areas' && (
            <div className="space-y-4">
              {isTightenedFactoryZones(factoryId) && (
                <div className="rounded-md border border-emerald-200 bg-emerald-50/70 px-3 py-2 text-xs text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-200">
                  <strong>Nhà máy Đức Thành 1 (TI)</strong> đang dùng danh sách{' '}
                  <strong>23 khu vực chuẩn theo Sơ đồ PCCC</strong> (đã tự động quy đổi{' '}
                  <span className="font-semibold">&quot;Xưởng 3&quot;, &quot;Tổ cắt&quot; → Cắt Phối Hàng</span>
                  ). Danh sách dưới đây áp dụng cho các nhà máy khác hoặc khi nhập dữ liệu ngoài sơ đồ.
                </div>
              )}
              <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
              {/* Area list */}
              <div className="space-y-3 lg:col-span-5">
                <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  Danh sách Khu vực gợi ý tự điền
                </h3>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={newAreaInput}
                    onChange={(e) => setNewAreaInput(e.target.value)}
                    placeholder="Thêm khu vực mới..."
                    className="flex-1 rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const val = newAreaInput.trim();
                      if (!val) return;
                      if (!dictionary.areas.includes(val)) {
                        onChangeDictionary({
                          ...dictionary,
                          areas: [...dictionary.areas, val],
                        });
                      }
                      setNewAreaInput('');
                    }}
                    className="rounded bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white"
                  >
                    Thêm
                  </button>
                </div>
                <div className="max-h-72 divide-y divide-slate-100 overflow-y-auto rounded-md border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
                  {dictionary.areas.map((area) => (
                    <div
                      key={area}
                      className="flex items-center justify-between px-3 py-1.5 text-xs text-slate-800 dark:text-slate-200"
                    >
                      <span>{area}</span>
                      <button
                        type="button"
                        onClick={() =>
                          onChangeDictionary({
                            ...dictionary,
                            areas: dictionary.areas.filter((a) => a !== area),
                          })
                        }
                        className="text-slate-400 hover:text-red-600 dark:text-slate-500 dark:hover:text-red-400"
                        title="Xóa khu vực"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              {/* Area normalization aliases */}
              <div className="space-y-3 lg:col-span-7">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    Chuẩn hóa tên Khu vực từ ghi chú tốc ký
                  </h3>
                  <button
                    type="button"
                    onClick={handleAddAreaAlias}
                    className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                  >
                    <Plus className="h-3 w-3" />
                    Thêm ánh xạ
                  </button>
                </div>
                <div className="space-y-2">
                  {dictionary.areaAliases.map((aliasRule) => (
                    <div
                      key={aliasRule.id}
                      className="flex flex-wrap items-center gap-2 rounded border border-slate-200 bg-slate-50 p-2 sm:flex-nowrap dark:border-slate-800 dark:bg-slate-800/50"
                    >
                      <input
                        type="text"
                        value={aliasRule.aliases.join(', ')}
                        onChange={(e) =>
                          onChangeDictionary({
                            ...dictionary,
                            areaAliases: dictionary.areaAliases.map((a) =>
                              a.id === aliasRule.id
                                ? {
                                    ...a,
                                    aliases: e.target.value
                                      .split(',')
                                      .map((v) => v.trim())
                                      .filter(Boolean),
                                  }
                                : a,
                            ),
                          })
                        }
                        placeholder="Từ khóa (nhà vệ sinh (nữ), nvs nữ...)"
                        className="font-mono-tabular min-w-[160px] flex-1 rounded border border-slate-300 bg-white px-2 py-1 text-xs text-slate-700 placeholder:text-slate-400 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:placeholder:text-slate-500"
                      />
                      <span className="text-xs text-slate-400 dark:text-slate-500">→</span>
                      <input
                        type="text"
                        value={aliasRule.normalizedArea}
                        onChange={(e) =>
                          onChangeDictionary({
                            ...dictionary,
                            areaAliases: dictionary.areaAliases.map((a) =>
                              a.id === aliasRule.id
                                ? { ...a, normalizedArea: e.target.value }
                                : a,
                            ),
                          })
                        }
                        placeholder="Tên khu vực chuẩn"
                        className="w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs font-semibold text-slate-900 placeholder:text-slate-400 sm:w-44 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          onChangeDictionary({
                            ...dictionary,
                            areaAliases: dictionary.areaAliases.filter(
                              (a) => a.id !== aliasRule.id,
                            ),
                          })
                        }
                        className="p-1 text-slate-400 hover:text-red-600 dark:text-slate-500 dark:hover:text-red-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
              </div>
            </div>
          )}
        </div>

        <div className="flex shrink-0 items-center justify-end border-t border-slate-200 bg-slate-50 px-3.5 py-2.5 sm:px-5 sm:py-3 dark:border-slate-800 dark:bg-slate-950/60">
          <button
            type="button"
            onClick={onClose}
            className="rounded-md bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white"
          >
            Xong
          </button>
        </div>
      </div>
    </div>
  );
};
