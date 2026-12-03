import { InspectionReportDraft, ReportSection } from '../types/report';
import { createDefaultChecklist } from './checklistDefaults';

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
  'Kho bán thành phẩm',
  'Kho thành phẩm',
  'Phối hàng',
  'Đóng gói',
  'Ủi, Đóng gói, QC',
  'Bếp ăn',
  'Cổng',
];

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

export function createSampleSections(): ReportSection[] {
  return [
    {
      id: createId('sec'),
      title: 'LỖI MỚI',
      rows: [
        {
          id: createId('row'),
          category: 'Hành Chánh',
          area: 'Nhà xe',
          details: 'Bình PCCC 21 kiểm tra định kỳ trước ngày',
          owner: '',
          dueDate: '',
          images: [],
          notes: '',
        },
        {
          id: createId('row'),
          category: 'Hành Chánh',
          area: 'Nhà xe',
          details: 'Bình PCCC 20 không có phiếu kiểm tra định kỳ',
          owner: '',
          dueDate: '',
          images: [],
          notes: '',
        },
        {
          id: createId('row'),
          category: 'Hành Chánh',
          area: 'Kho rác nguy hại',
          details: 'Vệ sinh và dọn dẹp lại kho rác',
          owner: '',
          dueDate: '',
          images: [],
          notes: '',
        },
        {
          id: createId('row'),
          category: 'Hành Chánh',
          area: 'Xưởng 2',
          details: 'Bổ sung thông tin người vận hành cho thang nâng hàng',
          owner: '',
          dueDate: '',
          images: [],
          notes: '',
        },
      ],
    },
  ];
}

export function createInitialDraft(todayIso: string, withSampleRows = true): InspectionReportDraft {
  return {
    version: 1,
    inspectionDateIso: todayIso,
    factoryId: FACTORY_OPTIONS[0].id,
    isSample: withSampleRows,
    sections: withSampleRows
      ? createSampleSections()
      : [
          {
            id: createId('sec'),
            title: 'LỖI MỚI',
            rows: [
              {
                id: createId('row'),
                category: '',
                area: '',
                details: '',
                owner: '',
                dueDate: '',
                images: [],
                notes: '',
              },
            ],
          },
        ],
    checklist: createDefaultChecklist(),
    stagingPhotos: [],
    updatedAt: Date.now(),
  };
}
