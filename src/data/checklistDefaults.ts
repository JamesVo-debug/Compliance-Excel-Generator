import { ChecklistItem } from '../types/report';

export const CHECKLIST_HEADER_TITLE = 'Những lỗi khắc phục khi có kiểm tra';
export const CHECKLIST_HEADER_NOTE =
  'Lưu ý: Những điểm này có thể khắc phục khi đến kiểm tra, tuy nhiên trong trường hợp bất khả kháng nếu có kiểm tra đột xuất, vui lòng thực hiện để đáp ứng yêu cầu kiểm tra:';

interface DefaultChecklistSeed {
  category: string;
  area: string;
  details: string;
  owner?: string;
  dueDate?: string;
  imageNote?: string;
  notes?: string;
}

const DEFAULT_CHECKLIST_SEED: DefaultChecklistSeed[] = [
  {
    category: 'Phân biệt đối xử',
    area: 'Cổng',
    details: 'Biển tuyển dụng không được phân biệt tuổi tác',
    imageNote: 'Cất tạm khi có kiểm tra',
  },
  {
    category: 'An toàn',
    area: 'Tất cả khu vực',
    details: 'Hàng hóa không được chất sát tường',
  },
  {
    category: 'Trước kiểm tra',
    area: 'PCCC',
    details: 'Vệ sinh tất cả tủ PCCC, Bình PCCC',
  },
  {
    category: '',
    area: 'Điện',
    details: 'Vệ sinh tất cả tủ điện, phải có găng tay, thảm cách điện đầy đủ',
  },
  {
    category: '',
    area: 'Toàn bộ khu vực',
    details: 'Vệ sinh sạch sẽ các khu vực làm việc',
  },
  {
    category: 'Trong ngày kiểm tra',
    area: 'Chung',
    details: 'Tất cả lao động phải đeo khẩu trang',
  },
  {
    category: '',
    area: 'Chung',
    details:
      'Tất cả lao động phải mang bảng tên, bảng tên phải có hình, người làm trong khu đóng gói phải có bảng tên C-TPAT',
  },
  {
    category: '',
    area: 'Chung',
    details: 'Kiểm tra tất cả sổ sách không được để ngày chủ nhật',
  },
  {
    category: '',
    area: 'Chung',
    details: 'Tất cả cầu thang không được để hàng bên dưới',
  },
  {
    category: '',
    area: 'Chung',
    details: 'Đội PCCC cơ sở phải có nhận diện (áo con ong hoặc băng quấn tay)',
  },
  {
    category: '',
    area: 'Chung',
    details: 'Đội sơ cấp cứu phải có nhận diện (băng quấn tay có chữ thập)',
  },
  {
    category: '',
    area: 'Ủi, Đóng gói, QC',
    details: 'Công nhân đứng làm việc phải có thảm chống mỏi',
  },
  {
    category: '',
    area: 'Đóng gói',
    details: 'Khu đóng gói phải kiểm soát ra vào C-TPAT',
  },
  {
    category: '',
    area: 'Toilet, vòi rửa tay',
    details: 'Bổ sung giấy, xà phòng rửa tay',
  },
  {
    category: '',
    area: 'Lối exit',
    details: 'Tất cả lối exit phải thông thoáng',
  },
  {
    category: '',
    area: 'Xưởng may',
    details: 'Tuân thủ quy định cột kéo nhấp, hạ bảo vệ kim, bảo vệ mắt, càng bảo vệ máy dập nút',
  },
  {
    category: '',
    area: 'Xưởng may',
    details: 'Chỗ ngồi công nhân phải có lối thoát',
  },
  {
    category: '',
    area: 'Xưởng may',
    details: 'Công nhân đóng nút phải có nút bịt tai, đeo kính',
  },
  {
    category: '',
    area: 'Kho vải',
    details: 'Phải kiểm soát ra vào khu vực C-TPAT',
  },
  {
    category: '',
    area: 'Kho vải',
    details: 'Vải không được chất cao hơn vạch giới hạn, phải cách đầu sprinkler 50cm trở lên',
  },
  {
    category: '',
    area: 'Kho vải',
    details: 'Dao cắt phải quản lý không để lung tung',
  },
  {
    category: 'Tổ cắt',
    area: 'Tổ cắt',
    details: 'Thợ cắt phải mang bao tay sắt',
  },
  {
    category: '',
    area: 'Tổ cắt',
    details: 'Dao cắt phải quản lý, không để lung tung',
  },
  {
    category: '',
    area: 'Tổ cắt',
    details: 'Dẹp các chai xịt máy ép keo, hóa chất không nằm trong danh mục sử dụng',
  },
  {
    category: '',
    area: 'Kho chỉ, phụ liệu',
    details: 'Phải kiểm soát ra vào khu vực C-TPAT',
  },
  {
    category: '',
    area: 'Kho thành phẩm',
    details: 'Phải kiểm soát ra vào khu vực C-TPAT',
  },
  {
    category: '',
    area: 'Tủ y tế',
    details: 'Tất cả tủ y tế phải có thuốc và không được hết hạn',
  },
  {
    category: '',
    area: 'Tủ y tế',
    details: 'Nhân viên y tế mặc áo blouse',
  },
  {
    category: '',
    area: 'Bếp ăn',
    details: 'Phải có mẫu lưu thức ăn, sổ lưu mẫu thức ăn được ghi chép đầy đủ',
  },
];

export const PRE_AUDIT_BADGE_TEXT = '[TRƯỚC NGÀY AUDIT]';

export interface PreparedChecklistItem {
  item: ChecklistItem;
  resolvedCategory: string;
  isPreAuditPriority: boolean;
}

export function createDefaultChecklist(): ChecklistItem[] {
  return DEFAULT_CHECKLIST_SEED.map((item, index) => ({
    id: `chk_${index + 1}_${Math.random().toString(36).slice(2, 7)}`,
    category: item.category,
    area: item.area,
    details: item.details,
    owner: item.owner ?? '',
    dueDate: item.dueDate ?? '',
    imageNote: item.imageNote ?? '',
    notes: item.notes ?? '',
    included: false,
    isPreAuditPriority: false,
  }));
}

/**
 * Resolves inherited categories across the full checklist BEFORE filtering to `included === true`,
 * then pins `isPreAuditPriority` items (e.g. from `@` notes) to the top for export & preview.
 */
export function prepareChecklistItemsForExport(
  items: ChecklistItem[],
): PreparedChecklistItem[] {
  let lastCategory = '';
  const enriched: PreparedChecklistItem[] = items.map((item) => {
    const trimmedCat = item.category.trim();
    if (trimmedCat) {
      lastCategory = trimmedCat;
    }
    return {
      item,
      resolvedCategory: trimmedCat || lastCategory,
      isPreAuditPriority: Boolean(item.isPreAuditPriority),
    };
  });

  const includedOnly = enriched.filter((entry) => Boolean(entry.item.included));
  const priorityItems = includedOnly.filter((entry) => entry.isPreAuditPriority);
  const standardItems = includedOnly.filter((entry) => !entry.isPreAuditPriority);
  return [...priorityItems, ...standardItems];
}
