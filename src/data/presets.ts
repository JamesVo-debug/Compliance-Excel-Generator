import {
  Dt2PhotoOrientation,
  Dt2Sheet2OrderMode,
  InspectionReportDraft,
  ReportLayoutMode,
} from '../types/report';
import { createDefaultChecklist } from './checklistDefaults';
import { getFactoryZoneNames, isTightenedFactoryZones } from './factoryZones';

export interface FactoryOption {
  id: string;
  label: string;
  filePrefix: string;
}

export const FACTORY_OPTIONS: FactoryOption[] = [
  { id: 'TI', label: 'Đức Thành 1 (TI)', filePrefix: 'TI' },
  { id: 'KL_A', label: 'Đức Thành 2 (KL) (A)', filePrefix: 'KL(A)' },
  { id: 'KL_B', label: 'Đức Thành 2 (KL) (B)', filePrefix: 'KL(B)' },
  { id: 'EB', label: 'Đức Thành 3 (EB)', filePrefix: 'EB' },
];

export function getFactoryOption(factoryId?: string): FactoryOption {
  return FACTORY_OPTIONS.find((f) => f.id === factoryId) ?? FACTORY_OPTIONS[0];
}

export interface ReportLayoutOption {
  id: ReportLayoutMode;
  label: string;
  shortLabel: string;
  description: string;
}

export const REPORT_LAYOUT_OPTIONS: ReportLayoutOption[] = [
  {
    id: 'ops',
    label: 'Bố cục Vận hành (DT1 · Mặc định)',
    shortLabel: 'Vận hành (DT1)',
    description: 'Căn giữa chữ, tô màu cụm Khu vực & ảnh lớn trong bảng tổng hợp',
  },
  {
    id: 'dt2_field',
    label: 'In A4 Ảnh lớn (DT2 · Chuẩn cũ)',
    shortLabel: 'DT2 · Chuẩn cũ (A4)',
    description: 'Trang 1 Tóm tắt phân màu nhóm Khu vực + mỗi lỗi 1 trang A4 ảnh lớn tiết kiệm mực',
  },
  {
    id: 'dt2_modern',
    label: 'DT2 Hiện đại · Audit Pro (Mới)',
    shortLabel: 'DT2 · Hiện đại (Audit Pro)',
    description: 'Bảng điều khiển hiện đại, thẻ ảnh A4 kiểu Dossier sắc nét & ghim [TRƯỚC NGÀY AUDIT]',
  },
  {
    id: 'classic',
    label: 'Bố cục Chuẩn cũ',
    shortLabel: 'Chuẩn cũ',
    description: 'Bảng truyền thống căn trái, không tô màu nền',
  },
];

export function isDt2LayoutMode(mode: ReportLayoutMode): boolean {
  return mode === 'dt2_field' || mode === 'dt2_modern';
}

export function getDefaultReportLayoutModeForFactory(
  factoryId?: string,
): ReportLayoutMode {
  if (factoryId === 'KL_B') return 'dt2_field';
  return 'ops';
}

export function getEffectiveReportLayoutMode(draft: {
  factoryId?: string;
  reportLayoutMode?: ReportLayoutMode;
}): ReportLayoutMode {
  if (draft.reportLayoutMode) return draft.reportLayoutMode;
  return getDefaultReportLayoutModeForFactory(draft.factoryId);
}

export function getEffectiveDt2PhotoOrientation(draft: {
  dt2PhotoOrientation?: Dt2PhotoOrientation;
}): Dt2PhotoOrientation {
  return draft.dt2PhotoOrientation ?? 'portrait';
}

export function getEffectiveDt2Sheet2OrderMode(draft: {
  dt2Sheet2OrderMode?: Dt2Sheet2OrderMode;
  groupByAreaInExport?: boolean;
}): Dt2Sheet2OrderMode {
  if (draft.dt2Sheet2OrderMode === 'sequential' || draft.dt2Sheet2OrderMode === 'auto_area') {
    return draft.dt2Sheet2OrderMode;
  }
  return (draft.groupByAreaInExport ?? true) ? 'auto_area' : 'sequential';
}

export const CATEGORY_PRESETS: string[] = [
  'Hành Chánh',
  'IT',
  'An toàn',
  'PCCC',
  'Điện',
  'C-TPAT',
  'Vệ sinh',
  'Y tế',
];

export const AREA_PRESETS: string[] = [
  'Nhà xe',
  'Kho rác nguy hại',
  'Xưởng 2',
  'Xưởng may',
  'Tổ cắt',
  'Kho vải',
  'Kho chỉ',
  'Kho máy',
  'Kho bán thành phẩm',
  'Kho thành phẩm',
  'Phối hàng',
  'Đóng gói',
  'Ủi, Đóng gói, QC',
  'Bếp ăn',
  'Cổng',
];

export function getAreaPresetsForFactory(factoryId?: string): string[] {
  if (isTightenedFactoryZones(factoryId)) {
    return getFactoryZoneNames(factoryId);
  }
  return AREA_PRESETS;
}

export interface FindingTemplate {
  label: string;
  category: string;
  area?: string;
  details: string;
}

export const FINDING_TEMPLATES: FindingTemplate[] = [
  {
    label: 'Bình PCCC kiểm tra định kỳ',
    category: 'Hành Chánh',
    area: 'Nhà xe',
    details: 'Bình PCCC [số] kiểm tra định kỳ trước ngày',
  },
  {
    label: 'Bình PCCC thiếu phiếu',
    category: 'Hành Chánh',
    area: 'Nhà xe',
    details: 'Bình PCCC [số] không có phiếu kiểm tra định kỳ',
  },
  {
    label: 'Chuông báo cháy / Ổn áp định kỳ',
    category: 'Điện',
    area: 'Xưởng may',
    details: 'Ổn áp / Chuông báo cháy chưa kiểm tra định kỳ T.[tháng]',
  },
  {
    label: 'Dây điện quấn băng keo',
    category: 'Điện',
    area: 'Xưởng may',
    details: 'Tổ [số]: Máy [số] dây điện quấn băng keo không an toàn',
  },
  {
    label: 'Thiếu bảo vệ kim / mắt / dập nút',
    category: 'An toàn',
    area: 'Xưởng may',
    details: 'Tổ [số]: Máy [số] chưa hạ bảo vệ kim / thiếu bảo vệ mắt',
  },
  {
    label: 'Hàng hóa chắn lối thoát / tủ PCCC',
    category: 'PCCC',
    area: 'Kho vải',
    details: 'Hàng hóa chất chắn lối đi / trước tủ PCCC, đề nghị di dời thông thoáng',
  },
  {
    label: 'Vệ sinh & sắp xếp khu vực',
    category: 'Hành Chánh',
    area: 'Kho rác nguy hại',
    details: 'Vệ sinh và dọn dẹp lại khu vực ngăn nắp',
  },
  {
    label: 'Thiếu thông tin người vận hành',
    category: 'An toàn',
    area: 'Xưởng 2',
    details: 'Bổ sung thông tin người vận hành cho thiết bị / thang nâng hàng',
  },
];

export function createId(prefix = 'id'): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export function createInitialDraft(todayIso: string): InspectionReportDraft {
  return {
    version: 1,
    inspectionDateIso: todayIso,
    factoryId: FACTORY_OPTIONS[0].id,
    sections: [
      {
        id: createId('sec'),
        title: 'LỖI MỚI',
        rows: [],
      },
    ],
    checklist: createDefaultChecklist(),
    stagingPhotos: [],
    updatedAt: Date.now(),
  };
}
