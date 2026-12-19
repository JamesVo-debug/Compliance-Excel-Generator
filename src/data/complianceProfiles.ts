import {
  ComplianceBoardDocStatus,
  ComplianceBoardLocation,
  ComplianceExportTheme,
  ComplianceFactoryProfile,
  ComplianceGroupId,
  CompliancePostingItem,
  ComplianceSourceType,
  ComplianceStateMap,
  ComplianceTaskType,
  RequiredBoardDoc,
} from '../types/compliance';

export const COMPLIANCE_SOURCE_META: Record<
  ComplianceSourceType,
  { label: string; shortLabel: string; className: string; excelFill: string; excelText: string }
> = {
  vn_law: {
    label: 'Pháp luật Việt Nam',
    shortLabel: 'Luật VN',
    className:
      'border-red-200 bg-red-50 text-red-800 dark:border-red-800/60 dark:bg-red-950/50 dark:text-red-300',
    excelFill: 'FFFEE2E2',
    excelText: 'FF991B1B',
  },
  careismatic: {
    label: 'Careismatic Brands',
    shortLabel: 'Careismatic',
    className:
      'border-teal-200 bg-teal-50 text-teal-800 dark:border-teal-800/60 dark:bg-teal-950/50 dark:text-teal-300',
    excelFill: 'FFCCFBF1',
    excelText: 'FF115E59',
  },
  disney: {
    label: 'The Walt Disney Company (ILS)',
    shortLabel: 'Disney',
    className:
      'border-blue-200 bg-blue-50 text-blue-800 dark:border-blue-800/60 dark:bg-blue-950/50 dark:text-blue-300',
    excelFill: 'FFDBEAFE',
    excelText: 'FF1E40AF',
  },
  wrap: {
    label: 'WRAP (12 Nguyên tắc)',
    shortLabel: 'WRAP',
    className:
      'border-indigo-200 bg-indigo-50 text-indigo-800 dark:border-indigo-800/60 dark:bg-indigo-950/50 dark:text-indigo-300',
    excelFill: 'FFE0E7FF',
    excelText: 'FF3730A3',
  },
  ctpat: {
    label: 'An ninh chuỗi cung ứng C-TPAT',
    shortLabel: 'C-TPAT',
    className:
      'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800/60 dark:bg-amber-950/50 dark:text-amber-300',
    excelFill: 'FFFEF3C7',
    excelText: 'FF92400E',
  },
  labs: {
    label: 'Chương trình An toàn LABS',
    shortLabel: 'LABS',
    className:
      'border-orange-200 bg-orange-50 text-orange-800 dark:border-orange-800/60 dark:bg-orange-950/50 dark:text-orange-300',
    excelFill: 'FFFFEDD5',
    excelText: 'FF9A3412',
  },
  internal: {
    label: 'Quy định nội bộ nhà máy',
    shortLabel: 'Nội bộ',
    className:
      'border-slate-200 bg-slate-100 text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300',
    excelFill: 'FFF1F5F9',
    excelText: 'FF334155',
  },
};

export const COMPLIANCE_BOARD_STATUS_META: Record<
  ComplianceBoardDocStatus,
  {
    label: string;
    shortLabel: string;
    className: string;
    excelFill: string;
    excelText: string;
    next: ComplianceBoardDocStatus;
  }
> = {
  ok: {
    label: 'Đạt (Đã niêm yết đủ)',
    shortLabel: 'Đạt',
    className:
      'border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300',
    excelFill: 'FFD1FAE5',
    excelText: 'FF065F46',
    next: 'missing',
  },
  missing: {
    label: 'Thiếu / Chưa dán',
    shortLabel: 'Thiếu',
    className:
      'border-red-300 bg-red-50 text-red-800 dark:border-red-700 dark:bg-red-950/50 dark:text-red-300',
    excelFill: 'FFFEE2E2',
    excelText: 'FF991B1B',
    next: 'needs_update',
  },
  needs_update: {
    label: 'Cần cập nhật / In lại',
    shortLabel: 'Cập nhật',
    className:
      'border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-700 dark:bg-amber-950/50 dark:text-amber-300',
    excelFill: 'FFFEF3C7',
    excelText: 'FF92400E',
    next: 'needs_translation',
  },
  needs_translation: {
    label: 'Cần dịch tiếng Việt',
    shortLabel: 'Cần dịch',
    className:
      'border-violet-300 bg-violet-50 text-violet-800 dark:border-violet-700 dark:bg-violet-950/50 dark:text-violet-300',
    excelFill: 'FFEDE9FE',
    excelText: 'FF5B21B6',
    next: 'not_applicable',
  },
  not_applicable: {
    label: 'Không áp dụng (K/A)',
    shortLabel: 'K/A',
    className:
      'border-slate-200 bg-slate-100 text-slate-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400',
    excelFill: 'FFF1F5F9',
    excelText: 'FF64748B',
    next: 'ok',
  },
};

export const COMPLIANCE_TASK_TYPE_META: Record<
  ComplianceTaskType,
  { label: string; shortLabel: string; className: string; excelFill: string; excelText: string }
> = {
  print: {
    label: 'In ấn / Niêm yết',
    shortLabel: 'In ấn',
    className:
      'border-blue-200 bg-blue-50 text-blue-800 dark:border-blue-800/60 dark:bg-blue-950/50 dark:text-blue-300',
    excelFill: 'FFDBEAFE',
    excelText: 'FF1E40AF',
  },
  translate: {
    label: 'Dịch thuật (TV)',
    shortLabel: 'Dịch TV',
    className:
      'border-violet-200 bg-violet-50 text-violet-800 dark:border-violet-800/60 dark:bg-violet-950/50 dark:text-violet-300',
    excelFill: 'FFEDE9FE',
    excelText: 'FF5B21B6',
  },
  update: {
    label: 'Cập nhật / Gia hạn',
    shortLabel: 'Cập nhật',
    className:
      'border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/50 dark:text-amber-300',
    excelFill: 'FFFEF3C7',
    excelText: 'FF92400E',
  },
  procure: {
    label: 'Mua sắm / Đặt làm',
    shortLabel: 'Mua sắm',
    className:
      'border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-800/60 dark:bg-rose-950/50 dark:text-rose-300',
    excelFill: 'FFFFE4E6',
    excelText: 'FF9F1239',
  },
  verify: {
    label: 'Rà soát / Bổ sung',
    shortLabel: 'Rà soát',
    className:
      'border-slate-200 bg-slate-100 text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300',
    excelFill: 'FFF1F5F9',
    excelText: 'FF334155',
  },
};

export const COMPLIANCE_LANGUAGE_LABELS: Record<RequiredBoardDoc['languageRequirement'], string> = {
  vi: 'Tiếng Việt',
  vi_en: 'Song ngữ (Việt + Anh)',
  en_and_vi_mandatory: 'Bắt buộc bản tiếng Việt (kèm bản gốc EN nếu có)',
};

/**
 * Full required posting list synthesized from:
 * - Vietnam Labor Code 2019 (45/2019/QH14) & Decree 145/2020/NĐ-CP
 * - OHS Law 2015 (84/2015/QH13), Chemical Law 2007 (06/2007/QH12), Fire Safety Law & TCVN 13456:2022
 * - Careismatic Brands LLC Code of Conduct for Suppliers
 * - The Walt Disney Company Supply Chain Code of Conduct & ILS Program Guide
 * - WRAP 12 Principles & Certificate of Compliance
 * - C-TPAT Security Manual & LABS Safety Hotline
 *
 * Feedback boxes in DT2 ONLY require "Quy trình khiếu nại".
 */
export const REQUIRED_BOARD_DOCS: RequiredBoardDoc[] = [
  // --- BRAND & CERTIFICATION POSTINGS ---
  {
    id: 'disney_coc_vi',
    title: 'Disney — Quy tắc ứng xử chuỗi cung ứng (Tiếng Việt)',
    englishTitle: 'Supply Chain Code of Conduct (Vietnamese)',
    sources: ['disney'],
    legalBasis: 'Disney ILS Program — Bắt buộc niêm yết bản tiếng địa phương nơi công nhân dễ tiếp cận mọi lúc',
    languageRequirement: 'en_and_vi_mandatory',
    boardKind: 'info_board',
    defaultRequired: true,
    renewalCycle: 'Khi Disney ban hành bản mới',
    actionHint: 'In màu/ép plastic bản dịch tiếng Việt chính thức từ cổng Disney ILS, dán nơi dễ nhìn.',
    dt2PhotoObservation: {
      status: 'seen_ok',
      note: 'Đã thấy trên cả 2 ảnh bảng thông tin DT2 (bản bìa xanh có hình chuột Mickey).',
    },
  },
  {
    id: 'disney_coc_en',
    title: 'Disney — Supply Chain Code of Conduct (Tiếng Anh)',
    englishTitle: 'Supply Chain Code of Conduct (English)',
    sources: ['disney'],
    legalBasis: 'Disney ILS Program (bản tham chiếu gốc)',
    languageRequirement: 'vi_en',
    boardKind: 'info_board',
    defaultRequired: true,
    renewalCycle: 'Khi Disney ban hành bản mới',
    actionHint: 'Kiểm tra ngày phát hành (ảnh đang là 10/11/2025) để đảm bảo dùng bản mới nhất.',
    dt2PhotoObservation: {
      status: 'seen_ok',
      note: 'Đã thấy ở ảnh bảng tin thứ 2 (phiên bản đề ngày 10/11/2025).',
    },
  },
  {
    id: 'disney_ils_guide',
    title: 'Disney — Hướng dẫn chương trình Tiêu chuẩn lao động quốc tế (ILS)',
    englishTitle: 'International Labor Standards Program Guide (Vietnamese)',
    sources: ['disney'],
    legalBasis: 'Disney ILS Program Guide',
    languageRequirement: 'vi',
    boardKind: 'info_board',
    defaultRequired: true,
    renewalCycle: 'Khi Disney cập nhật phiên bản',
    actionHint: 'Giữ nguyên bộ tài liệu đóng tập/ép plastic tiếng Việt trên bảng tin.',
    dt2PhotoObservation: {
      status: 'seen_ok',
      note: 'Đã thấy trên ảnh bảng tin thứ 1 (bìa đen trắng: "Quốc Tế Tiêu Chuẩn Lao Động — Hướng Dẫn Chương Trình").',
    },
  },
  {
    id: 'careismatic_coc_vi',
    title: 'Careismatic Brands — Quy tắc ứng xử (Bản tiếng Việt)',
    englishTitle: 'Careismatic Brands LLC Code of Conduct (Vietnamese)',
    sources: ['careismatic'],
    legalBasis: 'Careismatic Brands Supplier Code of Conduct — Phải truyền đạt bằng ngôn ngữ địa phương của công nhân',
    languageRequirement: 'en_and_vi_mandatory',
    boardKind: 'info_board',
    defaultRequired: true,
    renewalCycle: 'Khi Careismatic cập nhật',
    actionHint: 'Dịch sang tiếng Việt, in rõ ràng và treo cạnh bản tiếng Anh trên cả 6 bảng thông tin.',
    dt2PhotoObservation: {
      status: 'seen_issue',
      note: 'CẦN BỔ SUNG: Ảnh bảng tin thứ 1 mới chỉ thấy bản Careismatic COC tiếng Anh, chưa thấy bản tiếng Việt tách riêng/dễ đọc.',
    },
  },
  {
    id: 'careismatic_coc_en',
    title: 'Careismatic Brands — Code of Conduct (Tiếng Anh)',
    englishTitle: 'Careismatic Brands LLC Code of Conduct (English)',
    sources: ['careismatic'],
    legalBasis: 'Careismatic Brands Supplier Code of Conduct (bản gốc)',
    languageRequirement: 'vi_en',
    boardKind: 'info_board',
    defaultRequired: true,
    renewalCycle: 'Khi Careismatic cập nhật',
    actionHint: 'Lưu bản gốc tiếng Anh đầy đủ các trang, thay nếu rách hoặc phai màu.',
    dt2PhotoObservation: {
      status: 'seen_ok',
      note: 'Đã thấy trên ảnh bảng tin thứ 1 (bản in nhiều trang đóng ghim).',
    },
  },
  {
    id: 'wrap_12_principles',
    title: 'WRAP — 12 Nguyên tắc sản xuất có trách nhiệm (Tiếng Việt)',
    englishTitle: 'WRAP 12 Principles (Local Language Poster)',
    sources: ['wrap', 'careismatic'],
    legalBasis: 'Yêu cầu kiểm toán WRAP — Bắt buộc dán công khai 12 nguyên tắc bằng ngôn ngữ công nhân hiểu rõ',
    languageRequirement: 'en_and_vi_mandatory',
    boardKind: 'info_board',
    defaultRequired: true,
    renewalCycle: 'Thường xuyên / Khi rách mờ',
    actionHint: 'In áp-phích A3/A4 12 Nguyên tắc WRAP tiếng Việt, ép plastic và dán lên TẤT CẢ bảng tin.',
    dt2PhotoObservation: {
      status: 'not_seen',
      note: 'CHƯA THẤY TRÊN CẢ 2 ẢNH: Cần kiểm tra và in bổ sung 12 nguyên tắc WRAP tiếng Việt ngay.',
    },
  },
  {
    id: 'wrap_certificate',
    title: 'WRAP — Giấy chứng nhận tuân thủ (Certificate of Compliance)',
    englishTitle: 'WRAP Certificate of Compliance',
    sources: ['wrap', 'careismatic'],
    legalBasis: 'Quy định truyền thông công khai chứng nhận WRAP',
    languageRequirement: 'vi_en',
    boardKind: 'info_board',
    defaultRequired: true,
    renewalCycle: 'Theo kỳ hạn chứng nhận (hiện tại 17/04/2025 – 17/04/2027)',
    actionHint: 'Kiểm tra ngày hết hạn trên giấy chứng nhận (WRAP #18475). In màu rõ nét, ép plastic.',
    dt2PhotoObservation: {
      status: 'seen_ok',
      note: 'Đã thấy trên cả 2 ảnh (DucThanh 2, WRAP #18475, hiệu lực 17/04/2025 đến 17/04/2027).',
    },
  },
  {
    id: 'labs_hotline',
    title: 'LABS — Đường dây nóng an toàn nhà xưởng & PCCC',
    englishTitle: 'LABS Safety Grievance Hotline (1800 6342)',
    sources: ['labs', 'disney', 'careismatic'],
    legalBasis: 'Sáng kiến An toàn Công trình & Tính mạng (LABS) / Kênh phản ánh độc lập',
    languageRequirement: 'vi',
    boardKind: 'info_board',
    defaultRequired: true,
    renewalCycle: 'Kiểm tra mã QR & số tổng đài định kỳ',
    actionHint: 'Dán thẻ/poster hướng dẫn sử dụng LABS-Chat (1800 6342 / labs-chat.com) ở nơi dễ thấy.',
    dt2PhotoObservation: {
      status: 'seen_ok',
      note: 'Đã thấy nhãn LABS "An Toàn — 1800 6342" trên ảnh bảng tin thứ 2.',
    },
  },

  // --- VIETNAM LABOR LAW MANDATORY POSTINGS ---
  {
    id: 'vn_internal_labor_rules',
    title: 'Nội quy lao động',
    englishTitle: 'Internal Labor Regulations',
    sources: ['vn_law', 'wrap', 'careismatic', 'disney'],
    legalBasis: 'Khoản 4 Điều 118 Bộ luật Lao động 2019 (45/2019/QH14) & NĐ 145/2020/NĐ-CP',
    languageRequirement: 'vi',
    boardKind: 'info_board',
    defaultRequired: true,
    renewalCycle: 'Khi sửa đổi hoặc cập nhật luật mới',
    actionHint: 'Đóng tập bản đã đăng ký Sở LĐTBXH (hoặc bản hiệu lực mới nhất), niêm yết tại nơi làm việc.',
    dt2PhotoObservation: {
      status: 'seen_ok',
      note: 'Đã thấy trên ảnh bảng tin thứ 2 (tập bìa xanh lá: "Nội Quy Lao Động — Đức Thành 2").',
    },
  },
  {
    id: 'vn_cba',
    title: 'Thỏa ước lao động tập thể (TƯLĐTT)',
    englishTitle: 'Collective Bargaining Agreement (CBA)',
    sources: ['vn_law', 'wrap', 'disney'],
    legalBasis: 'Điểm c khoản 2 Điều 43, Điều 75 & 81 Nghị định 145/2020/NĐ-CP',
    languageRequirement: 'vi',
    boardKind: 'info_board',
    defaultRequired: true,
    renewalCycle: '1–3 năm theo thời hạn ký kết',
    actionHint: 'Niêm yết bản TƯLĐTT còn hiệu lực; kiểm tra ngày hết hạn để kịp gia hạn.',
    dt2PhotoObservation: {
      status: 'seen_ok',
      note: 'Đã thấy trên ảnh bảng tin thứ 2 (tập bìa xanh lá: "Thỏa Ước Lao Động Tập Thể").',
    },
  },
  {
    id: 'vn_wage_scale',
    title: 'Thang lương, bảng lương & định mức lao động',
    englishTitle: 'Wage Scale, Payroll Structure & Labor Norms',
    sources: ['vn_law', 'wrap', 'careismatic', 'disney'],
    legalBasis: 'Khoản 3 Điều 93 Bộ luật Lao động 2019 — Phải công bố công khai trước khi thực hiện',
    languageRequirement: 'vi',
    boardKind: 'info_board',
    defaultRequired: true,
    renewalCycle: 'Hàng năm / Khi điều chỉnh lương tối thiểu vùng',
    actionHint: 'In bản thang lương, bảng lương và định mức lao động mới nhất công bố trên bảng tin.',
    dt2PhotoObservation: {
      status: 'not_seen',
      note: 'CHƯA THẤY TRÊN ẢNH: Bắt buộc theo Điều 93 BLLĐ 2019, cần kiểm tra và niêm yết.',
    },
  },
  {
    id: 'vn_min_wage',
    title: 'Thông báo mức lương tối thiểu vùng & chính sách trả lương/tăng ca',
    englishTitle: 'Minimum Wage & Overtime Pay Notice',
    sources: ['vn_law', 'wrap', 'careismatic', 'disney'],
    legalBasis: 'Nghị định lương tối thiểu vùng hiện hành & Điều 98 Bộ luật Lao động 2019',
    languageRequirement: 'vi',
    boardKind: 'info_board',
    defaultRequired: true,
    renewalCycle: 'Mỗi khi Chính phủ điều chỉnh lương tối thiểu vùng',
    actionHint: 'In bảng tóm tắt lương tối thiểu vùng (Long Xuyên, An Giang) và hệ số lương tăng ca (150%/200%/300%).',
    dt2PhotoObservation: {
      status: 'not_seen',
      note: 'CHƯA THẤY TRÊN ẢNH: Nên dán công khai để phục vụ kiểm toán WRAP/Disney/Careismatic.',
    },
  },
  {
    id: 'vn_bonus_policy',
    title: 'Quy chế khen thưởng & xếp loại thưởng',
    englishTitle: 'Bonus & Reward Policy',
    sources: ['vn_law'],
    legalBasis: 'Điều 104 Bộ luật Lao động 2019 & Điều 43 Nghị định 145/2020/NĐ-CP',
    languageRequirement: 'vi',
    boardKind: 'info_board',
    defaultRequired: true,
    renewalCycle: 'Hàng năm (rà soát trước Tết)',
    actionHint: 'Kiểm tra phiên bản hiện tại — ảnh đang hiển thị bản áp dụng từ 01/01/2021 (03/DTHC-2021).',
    dt2PhotoObservation: {
      status: 'seen_issue',
      note: 'CẦN RÀ SOÁT CẬP NHẬT: Bản "Chính Sách Khen Thưởng" trên ảnh ghi số 03/DTHC-2021 (năm 2021) — kiểm tra có bản mới hơn chưa.',
    },
  },
  {
    id: 'vn_insurance_union',
    title: 'Công khai đóng BHXH, BHYT, BHTN & kinh phí công đoàn',
    englishTitle: 'Social Insurance & Trade Union Contribution Disclosure',
    sources: ['vn_law'],
    legalBasis: 'Điều 43 Nghị định 145/2020/NĐ-CP',
    languageRequirement: 'vi',
    boardKind: 'info_board',
    defaultRequired: true,
    renewalCycle: 'Hàng quý / Hàng năm',
    actionHint: 'Dán thông báo/tóm tắt tình hình trích nộp BHXH, BHYT, BHTN và kinh phí công đoàn định kỳ.',
    dt2PhotoObservation: {
      status: 'not_seen',
      note: 'CHƯA THẤY TRÊN ẢNH: Cần bổ sung thông báo công khai định kỳ từ nhân sự/kế toán.',
    },
  },
  {
    id: 'vn_working_hours',
    title: 'Thông báo giờ làm việc, nghỉ ngơi & lịch nghỉ lễ năm',
    englishTitle: 'Working Hours, Breaks & Annual Holiday Schedule',
    sources: ['vn_law', 'wrap', 'careismatic', 'disney'],
    legalBasis: 'Bộ luật Lao động 2019 & Quy chuẩn giờ làm việc tự nguyện (WRAP/Disney)',
    languageRequirement: 'vi',
    boardKind: 'info_board',
    defaultRequired: true,
    renewalCycle: 'Hàng năm (đầu năm dương lịch)',
    actionHint: 'In bảng giờ làm, giờ nghỉ trưa, giới hạn tăng ca và danh sách ngày nghỉ lễ năm hiện hành.',
    dt2PhotoObservation: {
      status: 'not_seen',
      note: 'CHƯA THẤY TRÊN ẢNH: Cần kiểm tra có nằm trong tập Nội quy lao động hay chưa.',
    },
  },
  {
    id: 'vn_harassment_discrimination',
    title: 'Chính sách chống quấy rối tình dục, không phân biệt đối xử & bảo vệ LĐ nữ',
    englishTitle: 'Anti-Harassment, Non-Discrimination & Female Worker Rights',
    sources: ['vn_law', 'wrap', 'careismatic', 'disney'],
    legalBasis: 'Nghị định 145/2020/NĐ-CP (bắt buộc quy định trong Nội quy LĐ) & WRAP/Disney/Careismatic',
    languageRequirement: 'vi',
    boardKind: 'info_board',
    defaultRequired: true,
    renewalCycle: 'Hàng năm',
    actionHint: 'Đảm bảo niêm yết tóm tắt rõ ràng hoặc đánh dấu trang tương ứng trong Chính sách TNXH.',
    dt2PhotoObservation: {
      status: 'not_seen',
      note: 'Kiểm tra xem đã tách tờ dán riêng hay chỉ nằm bên trong tập Chính sách TNXH.',
    },
  },

  // --- OHS, FIRE SAFETY & CHEMICAL COMPLIANCE ---
  {
    id: 'vn_ohs_rules',
    title: 'Nội quy An toàn vệ sinh lao động (ATVSLĐ)',
    englishTitle: 'Occupational Health & Safety Rules',
    sources: ['vn_law', 'wrap', 'careismatic', 'disney'],
    legalBasis: 'Luật An toàn, vệ sinh lao động số 84/2015/QH13',
    languageRequirement: 'vi',
    boardKind: 'info_board',
    defaultRequired: true,
    renewalCycle: 'Hàng năm / Khi thay đổi quy trình',
    actionHint: 'Niêm yết nội quy ATVSLĐ bằng vật liệu bền (mica/alu/ép plastic) tại cổng xưởng và bảng tin.',
    dt2PhotoObservation: {
      status: 'not_seen',
      note: 'CHƯA THẤY TRÊN 2 ẢNH BẢNG TIN: Có thể đã treo ở cổng xưởng, cần xác nhận đủ 6 điểm.',
    },
  },
  {
    id: 'vn_fire_evac',
    title: 'Nội quy PCCC, Tiêu lệnh chữa cháy & Sơ đồ thoát nạn (≥ 600×400mm)',
    englishTitle: 'Fire Safety Rules & Evacuation Map',
    sources: ['vn_law', 'wrap', 'disney'],
    legalBasis: 'Luật PCCC & TCVN 13456:2022 (bắt buộc sơ đồ ≥ 600×400mm với tầng > 1000m² hoặc ≥ 2 lối thoát)',
    languageRequirement: 'vi',
    boardKind: 'info_board',
    defaultRequired: true,
    renewalCycle: 'Khi thay đổi mặt bằng hoặc thiết bị PCCC',
    actionHint: 'Đảm bảo nội quy PCCC, tiêu lệnh chữa cháy và sơ đồ thoát nạn có mũi tên "Bạn đang ở đây".',
    dt2PhotoObservation: {
      status: 'not_seen',
      note: 'Kiểm tra treo gần bảng tin / hành lang từng xưởng (A & B).',
    },
  },
  {
    id: 'vn_msds_notice',
    title: 'Phiếu an toàn hóa chất (MSDS/SDS — 16 mục GHS tiếng Việt)',
    englishTitle: 'Safety Data Sheets (SDS/MSDS — GHS Vietnamese)',
    sources: ['vn_law', 'wrap', 'disney', 'careismatic'],
    legalBasis: 'Luật Hóa chất số 06/2007/QH12 — Bắt buộc đối với mọi hóa chất nguy hiểm tại nơi sử dụng',
    languageRequirement: 'vi',
    boardKind: 'info_board',
    defaultRequired: true,
    renewalCycle: 'Khi nhập hóa chất mới hoặc nhà cung cấp cập nhật',
    actionHint: 'Yêu cầu NCC cung cấp SDS mới nhất, dịch tiếng Việt đủ 16 mục GHS; treo tại kho/tổ dùng hóa chất.',
    dt2PhotoObservation: {
      status: 'not_seen',
      note: 'Treo trực tiếp tại kho/tổ dùng hóa chất — không bắt buộc dán trên cả 6 bảng thông tin (đặt K/A ở ma trận bảng tin).',
    },
  },

  // --- MANAGEMENT POLICIES & MAPS (OBSERVED ON DT2 BOARD) ---
  {
    id: 'policy_csr_2026',
    title: 'Chính sách Trách nhiệm xã hội (Social Responsibility Policy)',
    englishTitle: 'Social Responsibility Policy',
    sources: ['wrap', 'careismatic', 'disney', 'internal'],
    legalBasis: 'Hệ thống quản lý trách nhiệm xã hội nội bộ / Yêu cầu kiểm toán WRAP & Disney',
    languageRequirement: 'vi',
    boardKind: 'info_board',
    defaultRequired: true,
    renewalCycle: 'Hàng năm',
    actionHint: 'Kiểm tra năm hiệu lực và chữ ký Ban Giám Đốc trên bìa tài liệu.',
    dt2PhotoObservation: {
      status: 'seen_ok',
      note: 'Đã thấy bản "Chính Sách Trách Nhiệm Xã Hội 2026" (bìa vàng) trên ảnh bảng tin thứ 1.',
    },
  },
  {
    id: 'policy_environment_2026',
    title: 'Chính sách Môi trường (Environment Manual / Policy)',
    englishTitle: 'Environment Manual / Policy',
    sources: ['vn_law', 'wrap', 'internal'],
    legalBasis: 'Luật Bảo vệ môi trường 2020 & WRAP Principle 10 (Environment)',
    languageRequirement: 'vi',
    boardKind: 'info_board',
    defaultRequired: true,
    renewalCycle: 'Hàng năm',
    actionHint: 'Đảm bảo tất cả bảng tin chính đều treo bản năm hiện hành.',
    dt2PhotoObservation: {
      status: 'seen_ok',
      note: 'Đã thấy bản "Chính Sách Môi Trường / Environment Manual 2026" (bìa vàng) trên ảnh bảng tin thứ 1.',
    },
  },
  {
    id: 'policy_ctpat_2026',
    title: 'Chính sách An ninh C-TPAT (C-TPAT Security Manual)',
    englishTitle: 'C-TPAT Security Manual',
    sources: ['ctpat', 'wrap', 'internal'],
    legalBasis: 'Yêu cầu an ninh chuỗi cung ứng C-TPAT & WRAP Principle 12 (Security)',
    languageRequirement: 'vi',
    boardKind: 'info_board',
    defaultRequired: true,
    renewalCycle: 'Hàng năm',
    actionHint: 'Đặc biệt bắt buộc rõ ràng tại Cổng Bảo Vệ, Khu Xuất Hàng và bảng tin chính.',
    dt2PhotoObservation: {
      status: 'seen_ok',
      note: 'Đã thấy bản "Chính Sách An Ninh C-TPAT Manual 2026" (bìa vàng) trên ảnh bảng tin thứ 1.',
    },
  },
  {
    id: 'production_flowchart',
    title: 'Sơ đồ công đoạn sản xuất / quy trình may',
    englishTitle: 'Production Process Flowchart',
    sources: ['internal'],
    legalBasis: 'Tài liệu hướng dẫn kiểm soát chất lượng & an ninh khu vực sản xuất',
    languageRequirement: 'vi',
    boardKind: 'info_board',
    defaultRequired: true,
    renewalCycle: 'Khi thay đổi quy trình',
    actionHint: 'Kiểm tra tình trạng bản in, cập nhật nếu thay đổi bước kiểm tra/công đoạn.',
    dt2PhotoObservation: {
      status: 'seen_ok',
      note: 'Đã thấy "Sơ Đồ Công Đoạn May" trên ảnh bảng tin thứ 1.',
    },
  },
  {
    id: 'grievance_procedure',
    title: 'Quy trình khiếu nại & Cơ chế giải quyết góp ý (bảo mật, ẩn danh)',
    englishTitle: 'Grievance Mechanism & Anonymous Suggestion Box Procedure',
    sources: ['vn_law', 'wrap', 'careismatic', 'disney'],
    legalBasis: 'NĐ 145/2020/NĐ-CP + WRAP + Careismatic + Disney — Bắt buộc có kênh ẩn danh & cam kết không trả đũa',
    languageRequirement: 'vi',
    boardKind: 'info_board',
    defaultRequired: true,
    renewalCycle: 'Hàng năm / Khi đổi đầu mối nhận thư',
    actionHint: 'Niêm yết rõ người tiếp nhận, thời gian phản hồi, số điện thoại/email và cam kết bảo mật.',
    dt2PhotoObservation: {
      status: 'not_seen',
      note: 'Cần xác nhận đã dán trên đủ 6 bảng tin (và bắt buộc tại 3 thùng thư góp ý bên dưới).',
    },
  },

  // --- FEEDBACK BOX ONLY (DT2 RULE: ONLY "QUY TRÌNH KHIẾU NẠI") ---
  {
    id: 'feedback_grievance_only',
    title: 'Quy trình khiếu nại (dán tại thùng thư góp ý)',
    englishTitle: 'Grievance Procedure (Feedback Box Posting Only)',
    sources: ['vn_law', 'wrap', 'careismatic', 'disney'],
    legalBasis: 'Quy định riêng của DT2: Thùng thư góp ý CHỈ niêm yết "Quy trình khiếu nại"',
    languageRequirement: 'vi',
    boardKind: 'feedback_box',
    defaultRequired: true,
    renewalCycle: 'Kiểm tra định kỳ hàng tháng (chống rách/mờ)',
    actionHint: 'In bản tóm tắt Quy trình khiếu nại (có thông tin bảo mật, không trả đũa, lịch mở thùng), dán cạnh thùng thư.',
    dt2PhotoObservation: {
      status: 'not_seen',
      note: 'Áp dụng riêng cho 3 thùng thư góp ý DT2 (Xưởng B, Xưởng A - thang máy, Xưởng A - nhà vệ sinh).',
    },
  },
];

export const DT2_BOARDS: ComplianceBoardLocation[] = [
  // 6 Information Boards
  { id: 'dt2_board_info_a', name: 'Bảng Thông tin xưởng A', kind: 'info_board', factoryId: 'KL_A' },
  { id: 'dt2_board_finish_a', name: 'Hoàn thành A', kind: 'info_board', factoryId: 'KL_A' },
  { id: 'dt2_board_shipping', name: 'Xuất hàng', kind: 'info_board', factoryId: 'KL_A', note: 'Ưu tiên kiểm tra C-TPAT' },
  { id: 'dt2_board_info_b', name: 'Thông tin Xưởng B', kind: 'info_board', factoryId: 'KL_B' },
  { id: 'dt2_board_finish_b', name: 'Hoàn thành B', kind: 'info_board', factoryId: 'KL_B' },
  { id: 'dt2_board_guard', name: 'Bảo Vệ', kind: 'info_board', factoryId: 'shared', note: 'Ưu tiên C-TPAT, Nội quy ra vào & PCCC' },
  // 3 Feedback Boxes (ONLY "quy trình khiếu nại")
  { id: 'dt2_fb_b', name: 'Thùng thư góp ý xưởng B', kind: 'feedback_box', factoryId: 'KL_B', note: 'Chỉ dán Quy trình khiếu nại' },
  { id: 'dt2_fb_a_elevator', name: 'Thùng thư góp ý xưởng A - thang máy', kind: 'feedback_box', factoryId: 'KL_A', note: 'Chỉ dán Quy trình khiếu nại' },
  { id: 'dt2_fb_a_restroom', name: 'Thùng thư góp ý xưởng A - nhà vệ sinh', kind: 'feedback_box', factoryId: 'KL_A', note: 'Chỉ dán Quy trình khiếu nại' },
];

export function applyDt2PhotoAssumptionMatrix(): Record<
  string,
  Record<string, ComplianceBoardDocStatus>
> {
  const matrix: Record<string, Record<string, ComplianceBoardDocStatus>> = {};
  for (const board of DT2_BOARDS) {
    matrix[board.id] = {};
    if (board.kind === 'feedback_box') {
      matrix[board.id].feedback_grievance_only = 'missing';
      continue;
    }
    for (const doc of REQUIRED_BOARD_DOCS) {
      if (doc.boardKind !== 'info_board') continue;
      if (doc.id === 'careismatic_coc_vi') {
        matrix[board.id][doc.id] = 'needs_translation';
      } else if (doc.id === 'vn_bonus_policy') {
        matrix[board.id][doc.id] = 'needs_update';
      } else if (doc.id === 'vn_msds_notice') {
        // SDS belongs at chemical storage/use areas, not every bulletin board
        matrix[board.id][doc.id] = 'not_applicable';
      } else if (doc.dt2PhotoObservation?.status === 'seen_ok') {
        // Blanket assumption: all 6 DT2 info boards mirror the 2 attached photos
        matrix[board.id][doc.id] = 'ok';
      } else {
        matrix[board.id][doc.id] = 'missing';
      }
    }
  }
  return matrix;
}

function buildStarterBoards(prefix: string): ComplianceBoardLocation[] {
  return [
    { id: `${prefix}_board_main`, name: 'Bảng thông tin chính (mẫu)', kind: 'info_board', factoryId: prefix === 'dt1' ? 'TI' : 'EB' },
    { id: `${prefix}_board_finish`, name: 'Khu vực Hoàn thành / Đóng gói (mẫu)', kind: 'info_board', factoryId: prefix === 'dt1' ? 'TI' : 'EB' },
    { id: `${prefix}_board_guard`, name: 'Cổng Bảo vệ (mẫu)', kind: 'info_board', factoryId: prefix === 'dt1' ? 'TI' : 'EB' },
    { id: `${prefix}_fb_main`, name: 'Thùng thư góp ý chính (mẫu)', kind: 'feedback_box', factoryId: prefix === 'dt1' ? 'TI' : 'EB', note: 'Tùy chỉnh tài liệu theo quy định riêng của xưởng' },
  ];
}

function buildEmptyMatrix(boards: ComplianceBoardLocation[]): Record<string, Record<string, ComplianceBoardDocStatus>> {
  const matrix: Record<string, Record<string, ComplianceBoardDocStatus>> = {};
  for (const board of boards) {
    matrix[board.id] = {};
    for (const doc of REQUIRED_BOARD_DOCS) {
      if (doc.boardKind === board.kind) {
        matrix[board.id][doc.id] = 'missing';
      }
    }
  }
  return matrix;
}

/**
 * Formats a concise human-readable location summary without repeating the factory name.
 */
export function formatShortBoardLocations(
  boards: ComplianceBoardLocation[],
  allBoardsOfKind: ComplianceBoardLocation[],
  kind: ComplianceBoardLocation['kind'],
): string {
  if (boards.length === allBoardsOfKind.length) {
    return kind === 'feedback_box'
      ? `Cả ${boards.length} thùng thư góp ý`
      : `Cả ${boards.length} bảng tin`;
  }
  return boards.map((b) => b.name.replace(/^Bảng\s+/i, '').replace(/^Thùng thư góp ý\s+/i, '')).join(', ');
}

const CHECK_AGAIN_NOTE = 'Check lại xem có chưa rồi bổ sung';

/**
 * Exact DT2 baseline postings transcribed from the senior's internal Excel template
 * ("So luong" + "Phan loai theo khu vuc").
 * Note: "MSDS nhớt castrol" has 6 distinct locations; quantity is always auto-counted.
 */
export function createDt2BaselinePostings(): CompliancePostingItem[] {
  const entries: Array<[string, string, boolean?]> = [
    // Chính sách an ninh (7)
    ['Chính sách an ninh', 'Bảng thông tin xưởng A'],
    ['Chính sách an ninh', 'Bảng thông tin hoàn thành xưởng A'],
    ['Chính sách an ninh', 'Khu vực xuất hàng'],
    ['Chính sách an ninh', 'Bảng thông tin xưởng B'],
    ['Chính sách an ninh', 'Bảng thông tin hoàn thành xưởng B'],
    ['Chính sách an ninh', 'Bảo vệ cổng chính'],
    ['Chính sách an ninh', 'Bảo vệ cổng phụ'],
    // Chính sách môi trường (2)
    ['Chính sách môi trường', 'Bảng thông tin xưởng A'],
    ['Chính sách môi trường', 'Bảng thông tin xưởng B'],
    // Chính sách trách nhiệm xã hội (2)
    ['Chính sách trách nhiệm xã hội', 'Bảng thông tin xưởng A'],
    ['Chính sách trách nhiệm xã hội', 'Bảng thông tin xưởng B'],
    // Quy trình khiếu nại khiếu kiện (3)
    ['Quy trình khiếu nại khiếu kiện', 'Thùng thư góp ý xưởng B'],
    ['Quy trình khiếu nại khiếu kiện', 'Thùng thư góp ý xưởng A (gần thang máy)'],
    ['Quy trình khiếu nại khiếu kiện', 'Thùng thư góp ý xưởng A (toilet trên lầu)'],
    // Quy trình xử lý rác thải nguy hại (1)
    ['Quy trình xử lý rác thải nguy hại', 'Kho rác nguy hại'],
    // MSDS dầu diesel (3)
    ['MSDS dầu diesel', 'Khu vực máy phát điện - máy bơm pccc xưởng B'],
    ['MSDS dầu diesel', 'Khu vực trữ dầu - máy phát điện xưởng A'],
    ['MSDS dầu diesel', 'Khu vực máy bơm pccc xưởng A'],
    // MSDS nhớt castrol (6)
    ['MSDS nhớt castrol', 'Khu vực máy phát điện - máy bơm pccc xưởng B'],
    ['MSDS nhớt castrol', 'Khu vực trữ dầu - máy phát điện xưởng A'],
    ['MSDS nhớt castrol', 'Máy nén khí xưởng B'],
    ['MSDS nhớt castrol', 'Máy nén khí nhà xe'],
    ['MSDS nhớt castrol', 'Máy nén khí tổ cắt xưởng A'],
    ['MSDS nhớt castrol', 'Máy nén khí tổ cơ A'],
    // MSDS gas (1)
    ['MSDS gas', 'Khu vực trữ gas'],
    // Quy trình khắc phục rò rỉ gas (1)
    ['Quy trình khắc phục rò rỉ gas', 'Khu vực trữ gas'],
    // MSDS Ô Mô (3)
    ['MSDS Ô Mô', 'Khu vực giặt xưởng A'],
    ['MSDS Ô Mô', 'Khu vực giặt xưởng B'],
    ['MSDS Ô Mô', 'Phòng labs - kho vải'],
    // Quy chế tính lương (2)
    ['Quy chế tính lương', 'Bảng thông tin xưởng A'],
    ['Quy chế tính lương', 'Bảng thông tin xưởng B'],
    // Quy trình khắc phục sự cố tràn dầu (2)
    ['Quy trình khắc phục sự cố tràn dầu', 'Khu vực trữ dầu - máy phát điện xưởng A'],
    ['Quy trình khắc phục sự cố tràn dầu', 'Khu vực máy phát điện - máy bơm pccc xưởng B'],
    // Brand / certification items to double-check & supplement (yellow highlight in senior's sheet)
    ['COC CBI', 'Bảng thông tin hoàn thành xưởng A', true],
    ['COC Disney', 'Bảng thông tin hoàn thành xưởng A', true],
    ['COC CBI', 'Bảng thông tin hoàn thành xưởng B', true],
    ['COC Disney', 'Bảng thông tin hoàn thành xưởng B', true],
    ['COC CBI', 'Bảng thông tin xưởng A', true],
    ['COC Disney', 'Bảng thông tin xưởng A', true],
    ['12 nguyên tắc WRAP', 'Bảng thông tin xưởng A', true],
    ['Chứng chỉ WRAP', 'Bảng thông tin xưởng A', true],
    ['Disney FAMA', 'Bảng thông tin xưởng A', true],
    ['COC CBI', 'Bảng thông tin xưởng B', true],
    ['COC Disney', 'Bảng thông tin xưởng B', true],
    ['12 nguyên tắc WRAP', 'Bảng thông tin xưởng B', true],
    ['Chứng chỉ WRAP', 'Bảng thông tin xưởng B', true],
    ['Disney FAMA', 'Bảng thông tin xưởng B', true],
  ];

  return entries.map(([policyName, location, needsCheck], idx) => ({
    id: `dt2_post_${idx + 1}`,
    policyName,
    location,
    note: needsCheck ? CHECK_AGAIN_NOTE : undefined,
    needsCheck: Boolean(needsCheck),
    origin: 'baseline' as const,
  }));
}

export function createStarterPostings(prefix: string): CompliancePostingItem[] {
  return [
    {
      id: `${prefix}_post_1`,
      policyName: 'Chính sách an ninh',
      location: 'Bảng thông tin chính',
      origin: 'baseline',
    },
    {
      id: `${prefix}_post_2`,
      policyName: 'Chính sách môi trường',
      location: 'Bảng thông tin chính',
      origin: 'baseline',
    },
    {
      id: `${prefix}_post_3`,
      policyName: 'Quy trình khiếu nại khiếu kiện',
      location: 'Thùng thư góp ý chính',
      origin: 'baseline',
    },
  ];
}

export function createDefaultComplianceState(): ComplianceStateMap {
  const now = Date.now();
  const dt1Boards = buildStarterBoards('dt1');
  const dt3Boards = buildStarterBoards('dt3');
  return {
    DT2: {
      groupId: 'DT2',
      label: 'Đức Thành 2 (A & B)',
      shortLabel: 'DT2 (A & B)',
      filePrefix: 'DT2',
      factoryIds: ['KL_A', 'KL_B'],
      isDetailedProfile: true,
      rulesNote:
        'Báo cáo nội bộ gọn nhẹ gồm đúng 2 sheet: "So luong" và "Phan loai theo khu vuc". Số lượng tự đếm theo số khu vực dán. Các mục tô vàng là mục cần kiểm tra lại và bổ sung.',
      postings: createDt2BaselinePostings(),
      boards: DT2_BOARDS.map((b) => ({ ...b })),
      customIncludeKeywords: [],
      customExcludeKeywords: [],
      boardMatrix: applyDt2PhotoAssumptionMatrix(),
      manualTasks: [],
      excludedRowIds: [],
      autoTaskOverrides: {},
      updatedAt: now,
    },
    DT1: {
      groupId: 'DT1',
      label: 'Đức Thành 1 (TI)',
      shortLabel: 'DT1 (TI)',
      filePrefix: 'TI',
      factoryIds: ['TI'],
      isDetailedProfile: false,
      rulesNote:
        'Bản mẫu cho DT1 (TI). Có thể thêm/sửa danh sách chính sách và khu vực dán theo thực tế nhà máy.',
      postings: createStarterPostings('dt1'),
      boards: dt1Boards,
      customIncludeKeywords: [],
      customExcludeKeywords: [],
      boardMatrix: buildEmptyMatrix(dt1Boards),
      manualTasks: [],
      excludedRowIds: [],
      autoTaskOverrides: {},
      updatedAt: now,
    },
    DT3: {
      groupId: 'DT3',
      label: 'Đức Thành 3 (EB)',
      shortLabel: 'DT3 (EB)',
      filePrefix: 'EB',
      factoryIds: ['EB'],
      isDetailedProfile: false,
      rulesNote:
        'Bản mẫu cho DT3 (EB). Có thể thêm/sửa danh sách chính sách và khu vực dán theo thực tế nhà máy.',
      postings: createStarterPostings('dt3'),
      boards: dt3Boards,
      customIncludeKeywords: [],
      customExcludeKeywords: [],
      boardMatrix: buildEmptyMatrix(dt3Boards),
      manualTasks: [],
      excludedRowIds: [],
      autoTaskOverrides: {},
      updatedAt: now,
    },
  };
}

export function getComplianceGroupForFactory(factoryId?: string): ComplianceGroupId {
  if (factoryId === 'KL_A' || factoryId === 'KL_B') return 'DT2';
  if (factoryId === 'EB') return 'DT3';
  return 'DT1';
}

export function getDocsForBoardKind(kind: ComplianceBoardLocation['kind']): RequiredBoardDoc[] {
  return REQUIRED_BOARD_DOCS.filter((d) => d.boardKind === kind);
}

export interface ComplianceExportThemeConfig {
  id: ComplianceExportTheme;
  label: string;
  chipLabel: string;
  description: string;
  checkboxEmpty: string;
  checkboxDone: string;
  excelTitlePrefix: string;
  excelCheerLine: string;
  excelFooterLine: string;
  zaloHeaderSuffix: string;
  zaloFooterLine: string;
  uiActiveClass: string;
  uiBannerClass: string;
  uiButtonClass: string;
  palette: {
    titleFill: string;
    titleText: string;
    subFill: string;
    subText: string;
    headerFill: string;
    headerText: string;
    fbHeaderFill: string;
    borderColor: string;
    headerBorderColor: string;
    bodyText: string;
    zebraFill: string;
    doneBannerFill: string;
    doneBannerText: string;
    section: Record<
      ComplianceTaskType,
      { bannerFill: string; bannerText: string; badgeFill: string; badgeText: string; heading: string; shortLabel: string }
    >;
    status: Record<ComplianceBoardDocStatus, { fill: string; text: string }>;
  };
}

export const COMPLIANCE_EXPORT_THEMES: Record<ComplianceExportTheme, ComplianceExportThemeConfig> = {
  classic: {
    id: 'classic',
    label: 'Chuẩn gọn',
    chipLabel: 'Chuẩn gọn',
    description: 'Tối giản, dễ đọc, tiết kiệm mực in',
    checkboxEmpty: '☐',
    checkboxDone: '☑',
    excelTitlePrefix: '',
    excelCheerLine: '',
    excelFooterLine: '',
    zaloHeaderSuffix: '',
    zaloFooterLine: '',
    uiActiveClass:
      'border-slate-900 bg-slate-900 text-white dark:border-slate-100 dark:bg-slate-100 dark:text-slate-900',
    uiBannerClass:
      'border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900',
    uiButtonClass:
      'bg-emerald-700 text-white hover:bg-emerald-800 dark:bg-emerald-600 dark:hover:bg-emerald-500',
    palette: {
      titleFill: 'FF0F172A',
      titleText: 'FFFFFFFF',
      subFill: 'FFF1F5F9',
      subText: 'FF1E293B',
      headerFill: 'FF1E293B',
      headerText: 'FFFFFFFF',
      fbHeaderFill: 'FF0F766E',
      borderColor: 'FFCBD5E1',
      headerBorderColor: 'FF334155',
      bodyText: 'FF1E293B',
      zebraFill: 'FFFFFFFF',
      doneBannerFill: 'FFD1FAE5',
      doneBannerText: 'FF065F46',
      section: {
        print: { bannerFill: 'FFDBEAFE', bannerText: 'FF1E3A8A', badgeFill: 'FFDBEAFE', badgeText: 'FF1E40AF', heading: 'IN NGAY (Có sẵn — bấm in và dán là xong)', shortLabel: 'In ngay' },
        translate: { bannerFill: 'FFEDE9FE', bannerText: 'FF4C1D95', badgeFill: 'FFEDE9FE', badgeText: 'FF5B21B6', heading: 'CẦN DỊCH TIẾNG VIỆT (Dịch xong rồi in)', shortLabel: 'Dịch TV' },
        update: { bannerFill: 'FFFEF3C7', bannerText: 'FF78350F', badgeFill: 'FFFEF3C7', badgeText: 'FF92400E', heading: 'CẦN CẬP NHẬT / KIỂM TRA BẢN MỚI', shortLabel: 'Cập nhật' },
        procure: { bannerFill: 'FFFFE4E6', bannerText: 'FF881337', badgeFill: 'FFFFE4E6', badgeText: 'FF9F1239', heading: 'CẦN MUA SẮM / ĐẶT LÀM', shortLabel: 'Mua sắm' },
        verify: { bannerFill: 'FFF1F5F9', bannerText: 'FF334155', badgeFill: 'FFF1F5F9', badgeText: 'FF334155', heading: 'KIỂM TRA LẠI HỒ SƠ', shortLabel: 'Kiểm tra' },
      },
      status: {
        ok: { fill: 'FFD1FAE5', text: 'FF065F46' },
        missing: { fill: 'FFFEE2E2', text: 'FF991B1B' },
        needs_update: { fill: 'FFFEF3C7', text: 'FF92400E' },
        needs_translation: { fill: 'FFEDE9FE', text: 'FF5B21B6' },
        not_applicable: { fill: 'FFF1F5F9', text: 'FF64748B' },
      },
    },
  },
  pastel: {
    id: 'pastel',
    label: 'Kẹo ngọt',
    chipLabel: '✿ Kẹo ngọt',
    description: 'Hồng phấn - kem - tím lavender dịu mắt',
    checkboxEmpty: '♡',
    checkboxDone: '♥',
    excelTitlePrefix: '✿ ',
    excelCheerLine: '',
    excelFooterLine: '✿ Bảng theo dõi nội bộ — Bộ phận Tuân thủ',
    zaloHeaderSuffix: ' ✿',
    zaloFooterLine: '',
    uiActiveClass:
      'border-pink-400 bg-pink-100 text-pink-900 dark:border-pink-500/70 dark:bg-pink-950/60 dark:text-pink-200',
    uiBannerClass:
      'border-pink-200 bg-pink-50/60 dark:border-pink-900/50 dark:bg-pink-950/20',
    uiButtonClass:
      'bg-pink-500 text-white hover:bg-pink-600 dark:bg-pink-600 dark:hover:bg-pink-500',
    palette: {
      titleFill: 'FFF9A8D4', // soft sakura pink
      titleText: 'FF5A183B', // deep berry for crisp contrast
      subFill: 'FFFFF1F5',   // blush cream
      subText: 'FF7A2E52',
      headerFill: 'FFDDD6FE', // soft lavender
      headerText: 'FF3B2473',
      fbHeaderFill: 'FF99F6E4', // mint milk
      borderColor: 'FFF3CFE0',  // gentle rose-gray
      headerBorderColor: 'FFC4B5FD',
      bodyText: 'FF4A2537',
      zebraFill: 'FFFFFAFC',
      doneBannerFill: 'FFD1FAE5',
      doneBannerText: 'FF14532D',
      section: {
        print: { bannerFill: 'FFDBEAFE', bannerText: 'FF1E3A8A', badgeFill: 'FFE0F2FE', badgeText: 'FF0C4A6E', heading: '✿ IN NGAY (Có sẵn bản in)', shortLabel: 'In ngay' },
        translate: { bannerFill: 'FFF3E8FF', bannerText: 'FF581C87', badgeFill: 'FFEDE9FE', badgeText: 'FF4C1D95', heading: '✎ CẦN DỊCH TIẾNG VIỆT', shortLabel: 'Dịch TV' },
        update: { bannerFill: 'FFFEF9C3', bannerText: 'FF713F12', badgeFill: 'FFFEF3C7', badgeText: 'FF78350F', heading: '↻ CẬP NHẬT / RÀ SOÁT BẢN MỚI', shortLabel: 'Cập nhật' },
        procure: { bannerFill: 'FFFFE4E6', bannerText: 'FF881337', badgeFill: 'FFFCE7F3', badgeText: 'FF831843', heading: '✦ MUA SẮM / ĐẶT LÀM', shortLabel: 'Mua sắm' },
        verify: { bannerFill: 'FFF1F5F9', bannerText: 'FF334155', badgeFill: 'FFF8FAFC', badgeText: 'FF475569', heading: '○ KIỂM TRA LẠI', shortLabel: 'Kiểm tra' },
      },
      status: {
        ok: { fill: 'FFD9F99D', text: 'FF365314' }, // soft melon mint
        missing: { fill: 'FFFECDD3', text: 'FF881337' }, // strawberry milk
        needs_update: { fill: 'FFFEF08A', text: 'FF713F12' }, // butter cream
        needs_translation: { fill: 'FFE9D5FF', text: 'FF581C87' }, // taro milk
        not_applicable: { fill: 'FFF5F3F7', text: 'FF78716C' },
      },
    },
  },
  matcha: {
    id: 'matcha',
    label: 'Matcha',
    chipLabel: '☘ Matcha',
    description: 'Xanh trà sữa - kem yến mạch dịu nhẹ',
    checkboxEmpty: '○',
    checkboxDone: '●',
    excelTitlePrefix: '☘ ',
    excelCheerLine: '',
    excelFooterLine: '☘ Bảng theo dõi nội bộ — Bộ phận Tuân thủ',
    zaloHeaderSuffix: ' ☘',
    zaloFooterLine: '',
    uiActiveClass:
      'border-emerald-400 bg-emerald-100 text-emerald-950 dark:border-emerald-600/70 dark:bg-emerald-950/60 dark:text-emerald-200',
    uiBannerClass:
      'border-emerald-200 bg-emerald-50/50 dark:border-emerald-900/50 dark:bg-emerald-950/20',
    uiButtonClass:
      'bg-teal-600 text-white hover:bg-teal-700 dark:bg-teal-600 dark:hover:bg-teal-500',
    palette: {
      titleFill: 'FFA7D7B8', // matcha latte green
      titleText: 'FF1B4332', // deep forest tea
      subFill: 'FFF7F5EE',   // warm oat milk
      subText: 'FF3A5A40',
      headerFill: 'FFD8E8D8', // soft sage
      headerText: 'FF1E3A2F',
      fbHeaderFill: 'FFE9DCC9', // warm caramel cream
      borderColor: 'FFD4DFD2',
      headerBorderColor: 'FFA3BFA6',
      bodyText: 'FF2F3E34',
      zebraFill: 'FFFCFCF8',
      doneBannerFill: 'FFD8F3DC',
      doneBannerText: 'FF1B4332',
      section: {
        print: { bannerFill: 'FFDCEEE5', bannerText: 'FF1B4332', badgeFill: 'FFE6F4EC', badgeText: 'FF214E3D', heading: '☘ IN NGAY (Có sẵn bản in)', shortLabel: 'In ngay' },
        translate: { bannerFill: 'FFEDE9E0', bannerText: 'FF4A3F35', badgeFill: 'FFF5EFE6', badgeText: 'FF5C4B3B', heading: '✎ CẦN DỊCH TIẾNG VIỆT', shortLabel: 'Dịch TV' },
        update: { bannerFill: 'FFFAEDCD', bannerText: 'FF6C4A1D', badgeFill: 'FFFEFAE0', badgeText: 'FF6C4A1D', heading: '↻ CẬP NHẬT / RÀ SOÁT BẢN MỚI', shortLabel: 'Cập nhật' },
        procure: { bannerFill: 'FFFADCD5', bannerText: 'FF7A2E25', badgeFill: 'FFFCE8E3', badgeText: 'FF7A2E25', heading: '✦ MUA SẮM / ĐẶT LÀM', shortLabel: 'Mua sắm' },
        verify: { bannerFill: 'FFECEFE9', bannerText: 'FF3F4E44', badgeFill: 'FFF4F6F2', badgeText: 'FF4A5A50', heading: '○ KIỂM TRA LẠI', shortLabel: 'Kiểm tra' },
      },
      status: {
        ok: { fill: 'FFCBE8C7', text: 'FF1B4332' },
        missing: { fill: 'FFFAD2CC', text: 'FF7A241E' },
        needs_update: { fill: 'FFFAE8B4', text: 'FF6B4811' },
        needs_translation: { fill: 'FFE8DEC8', text: 'FF4F3E28' },
        not_applicable: { fill: 'FFF2F1EC', text: 'FF73736B' },
      },
    },
  },
};

export const COMPLIANCE_EXPORT_THEME_ORDER: ComplianceExportTheme[] = [
  'classic',
  'pastel',
  'matcha',
];

